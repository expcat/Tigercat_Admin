import { defineConfig } from '@playwright/test';
import { shellProjects } from './e2e/playwright-projects';

const host = '127.0.0.1';
const reactPreviewPort = 55174;
const vuePreviewPort = 55173;

export default defineConfig({
  testDir: './e2e',
  testMatch: /demo-static\.spec\.ts|exception-routes\.spec\.ts|auth-flows\.spec\.ts|tags-view\.spec\.ts|lock-screen\.spec\.ts|shell-watermark-theme\.spec\.ts|viewport-a11y\.spec\.ts|overlay-focus\.spec\.ts/,
  fullyParallel: false,
  // 静态预览只读，MockApi 数据隔离在各浏览器上下文的 sessionStorage。
  workers: 2,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: [
    {
      command: `pnpm --filter tigercat-admin-react exec cross-env VITE_TIGERCAT_DEMO=true VITE_TIGERCAT_ROUTER_MODE=hash VITE_TIGERCAT_BASE_PATH=/ vite preview --host ${host} --port ${reactPreviewPort} --strictPort`,
      url: `http://${host}:${reactPreviewPort}/`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `pnpm --filter tigercat-admin-vue exec cross-env VITE_TIGERCAT_DEMO=true VITE_TIGERCAT_ROUTER_MODE=hash VITE_TIGERCAT_BASE_PATH=/ vite preview --host ${host} --port ${vuePreviewPort} --strictPort`,
      url: `http://${host}:${vuePreviewPort}/`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: shellProjects({
    reactName: 'react-demo',
    vueName: 'vue-demo',
    reactBaseURL: `http://${host}:${reactPreviewPort}`,
    vueBaseURL: `http://${host}:${vuePreviewPort}`,
  }),
});
