import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';

export const host = '127.0.0.1';
export const apiPort = 55137;
export const reactPort = 54174;
export const vuePort = 54173;

const repoRoot = path.resolve(__dirname, '..');

type ManagedServer = {
  name: string;
  pid: number;
};

// 本进程启动的服务器只记在内存里。Playwright 每次运行都先清空 test-results/，
// 并发的另一次运行会删掉写在那里的状态文件，teardown 就找不到要停的进程。
let startedServers: ManagedServer[] = [];

type ServerDefinition = {
  name: string;
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
  readyUrl: string;
};

function pnpmDefinitionArgs(args: string[]): Pick<ServerDefinition, 'command' | 'args'> {
  return process.platform === 'win32'
    ? { command: 'cmd.exe', args: ['/d', '/s', '/c', 'pnpm', ...args] }
    : { command: 'pnpm', args };
}

export function getManagedServers(): ServerDefinition[] {
  return [
    {
      name: 'api',
      command: 'dotnet',
      args: [
        'run',
        '--project',
        'Tigercat.Admin.Api/Tigercat.Admin.Api.csproj',
        '--no-launch-profile',
      ],
      readyUrl: `http://${host}:${apiPort}/api/health`,
      env: {
        ...process.env,
        ASPNETCORE_ENVIRONMENT: 'Development',
        ASPNETCORE_URLS: `http://${host}:${apiPort}`,
        Infrastructure__UseInMemory: 'true',
        Database__Provider: 'InMemory',
      },
    },
    {
      name: 'react',
      ...pnpmDefinitionArgs([
        '--filter',
        'tigercat-admin-react',
        'exec',
        'vite',
        '--host',
        host,
        '--port',
        String(reactPort),
        '--strictPort',
      ]),
      readyUrl: `http://${host}:${reactPort}/`,
      env: {
        ...process.env,
        VITE_API_URL: `http://${host}:${apiPort}`,
      },
    },
    {
      name: 'vue',
      ...pnpmDefinitionArgs([
        '--filter',
        'tigercat-admin-vue',
        'exec',
        'vite',
        '--host',
        host,
        '--port',
        String(vuePort),
        '--strictPort',
      ]),
      readyUrl: `http://${host}:${vuePort}/`,
      env: {
        ...process.env,
        VITE_API_URL: `http://${host}:${apiPort}`,
      },
    },
  ];
}

export async function startManagedServers(): Promise<void> {
  try {
    for (const definition of getManagedServers()) {
      await assertPortAvailable(definition.name, Number(new URL(definition.readyUrl).port));
      const child = spawn(definition.command, definition.args, {
        cwd: repoRoot,
        env: definition.env,
        detached: process.platform !== 'win32',
        stdio: 'ignore',
      });

      // spawn 失败（ENOENT、EAGAIN 等）时 Node 返回没有 pid 的对象，并在下一 tick 发出 error。
      // 在读 pid 之前接住它，否则清理过程中未处理的 error 事件会终止运行器。
      const spawnError = new Promise<Error>((resolve) => {
        child.once('error', resolve);
      });

      if (!child.pid) {
        const error = await spawnError;
        throw new Error(`Failed to start ${definition.name} server: ${error.message}`);
      }

      child.unref();
      startedServers.push({ name: definition.name, pid: child.pid });
      await waitForHttpOk(definition.readyUrl, 120_000, child);
    }
  } catch (error) {
    await stopManagedServers();
    throw error;
  }
}

export async function stopManagedServers(): Promise<void> {
  const failures: string[] = [];

  for (const server of [...startedServers].reverse()) {
    try {
      await stopManagedServer(server);
    } catch (error) {
      failures.push(`${server.name} (pid ${server.pid}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  startedServers = [];

  if (failures.length > 0) {
    throw new Error(`Managed server cleanup failed: ${failures.join('; ')}`);
  }
}

async function stopManagedServer(server: ManagedServer): Promise<void> {
  if (process.platform === 'win32') {
    await killWindowsProcessTree(server.pid);
  } else {
    signalPosixProcessGroup(server.pid, 'SIGTERM');
    if (!(await waitForProcessTreeExit(server.pid, 5_000))) {
      signalPosixProcessGroup(server.pid, 'SIGKILL');
    }
  }

  if (!(await waitForProcessTreeExit(server.pid, 5_000))) {
    throw new Error('process tree is still running after SIGKILL');
  }
}

function signalPosixProcessGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === 'ESRCH') return;
    throw new Error(`signalPosixProcessGroup signal=${signal} pid=${pid} pgid=${pid} code=${code}: ${message}`, { cause: error });
  }
}

function processTreeIsRunning(pid: number): boolean {
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, 0);
    return true;
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === 'ESRCH') return false;
    // Darwin can transiently report EPERM while an unreaped member remains
    // after SIGTERM. The group has not been confirmed gone, so keep polling.
    if (code === 'EPERM') return true;
    const pgid = process.platform === 'win32' ? 'n/a' : pid;
    throw new Error(`processTreeIsRunning signal=0 pid=${pid} pgid=${pgid} code=${code}: ${message}`, { cause: error });
  }
}

async function waitForProcessTreeExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (!processTreeIsRunning(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return !processTreeIsRunning(pid);
}

async function killWindowsProcessTree(pid: number): Promise<void> {
  await new Promise<void>((resolve) => {
    const child = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
    });
    child.on('exit', () => resolve());
    child.on('error', () => resolve());
  });
}

async function waitForHttpOk(url: string, timeoutMs: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let processError: Error | undefined;
  child.on('error', (error) => { processError = error; });

  while (Date.now() < deadline) {
    if (processError) throw new Error(`Failed to start server for ${url}: ${processError.message}`);
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Server for ${url} exited before becoming ready (code ${child.exitCode}, signal ${child.signalCode}).`);
    }

    try {
      const response = await fetch(url, { redirect: 'manual' });
      if (response.ok && child.exitCode === null && child.signalCode === null && !processError) {
        return;
      }
    } catch {
      // Ignore until timeout.
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for server: ${url}`);
}

async function assertPortAvailable(name: string, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (error) => {
      reject(new Error(`Cannot start ${name}: ${host}:${port} is unavailable (${error.message}).`));
    });
    probe.listen({ host, port }, () => {
      probe.close(() => resolve());
    });
  });
}
