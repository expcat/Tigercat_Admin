import { defineConfig } from '@playwright/test';
import { shellProjects } from './e2e/playwright-projects';
import { host, reactPort, vuePort } from './e2e/server-control';

export default defineConfig({
  testDir: './e2e',
  // hash 路由 + MockApi 专用用例只在 demo 配置运行，主套件为 history 路由 + 真实后端。
  // 显示与焦点回归已由生产构建的 demo 套件覆盖，不在真实 API 套件重复运行。
  testIgnore: /demo-static\.spec\.ts|exception-routes\.spec\.ts|auth-flows\.spec\.ts|tags-view\.spec\.ts|lock-screen\.spec\.ts|shell-watermark-theme\.spec\.ts|viewport-a11y\.spec\.ts|overlay-focus\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  expect: {
    timeout: 10_000,
  },
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: shellProjects({
    reactName: 'react',
    vueName: 'vue',
    reactBaseURL: `http://${host}:${reactPort}`,
    vueBaseURL: `http://${host}:${vuePort}`,
  }),
});
