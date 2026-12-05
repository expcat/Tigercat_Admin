import { expect, test } from '@playwright/test';
import { suppressOnboardingTour } from './fixtures/a11y';
import type { Page } from '@playwright/test';

async function login(page: Page, account: 'admin' | 'demo') {
  await suppressOnboardingTour(page);
  await page.goto('/#/login');
  await page.getByPlaceholder('请输入用户名').fill(account);
  await page.getByPlaceholder('请输入密码').fill(account === 'admin' ? 'admin123' : 'demo');
  await page.getByRole('button', { name: '登录' }).click();
  if (account === 'demo') {
    // demo 账号开启两步验证：输入 6 位演示验证码后才会进入会话。
    await expect(page.getByRole('heading', { name: '两步验证' })).toBeVisible();
    const slots = page.getByTestId('auth-otp-input').locator('input:not([type="hidden"])');
    for (const digit of ['1', '2', '3', '4', '5', '6']) {
      await slots.nth(Number(digit) - 1).fill(digit);
    }
    await expect(page.getByRole('button', { name: '验证', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: '验证', exact: true }).click();
  }
  await expect(page).toHaveURL(/#\/dashboard$/);
}

async function openFirstExceptionPage(page: Page) {
  await page.route('https://prior.invalid/', route => route.fulfill({ contentType: 'text/html', body: '前一站点' }));
  await page.goto('https://prior.invalid/');
  await page.goto('/#/403');
}

test.describe('异常页与路由健壮性', () => {
  test('未知路径重定向到 404，倒计时结束后自动返回首页', async ({ page }) => {
    await login(page, 'admin');

    await page.goto('/#/not-an-existing-route');
    await expect(page).toHaveURL(/#\/404$/);
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible();
    // 用角色定位，避免与倒计时标题「即将自动返回首页」产生文本包含歧义。
    await expect(page.getByRole('button', { name: '返回首页' })).toBeVisible();
    await expect(page.getByRole('button', { name: '返回上一页' })).toBeVisible();
    await expect(page.getByText('没有可返回的历史记录')).toHaveCount(0);

    // Countdown 自动跳转（5 秒），给足余量。
    await expect(page).toHaveURL(/#\/dashboard$/, { timeout: 12_000 });
  });

  test('无权限直访受保护路由重定向到 403，可手动返回首页', async ({ page }) => {
    await login(page, 'demo');

    await page.goto('/#/users');
    await expect(page).toHaveURL(/#\/403$/);
    await expect(page.getByText('无权访问')).toBeVisible();
    await expect(page.locator('#app, #root').first()).not.toBeEmpty();

    await page.getByRole('button', { name: '返回首页' }).click();
    await expect(page).toHaveURL(/#\/dashboard$/);

    await page.goto('/#/roles');
    await expect(page).toHaveURL(/#\/403$/);
    await expect(page.getByText('无权访问')).toBeVisible();

    await page.goto('/#/files');
    await expect(page).toHaveURL(/#\/403$/);
    await expect(page.getByText('无权访问')).toBeVisible();
  });

  test('404 返回首页按钮可键盘触发，有历史时返回上一页', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/#/settings');
    await expect(page).toHaveURL(/#\/settings$/);

    await page.goto('/#/not-an-existing-route');
    await expect(page).toHaveURL(/#\/404$/);
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible();
    await expect(page.getByText('没有可返回的历史记录')).toHaveCount(0);

    const back = page.getByRole('button', { name: '返回上一页' });
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/settings$/);

    await page.goto('/#/not-an-existing-route');
    await expect(page).toHaveURL(/#\/404$/);
    const home = page.getByRole('button', { name: '返回首页' });
    await home.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/dashboard$/);
  });

  test('首条异常页手动改 hash 后退，再点返回上一页仍留在站内', async ({ page }) => {
    await openFirstExceptionPage(page);
    const empty = page.getByText('没有可返回的历史记录');
    const back = page.getByRole('button', { name: '返回上一页' });
    await expect(empty).toBeVisible();

    await page.evaluate(() => { location.hash = '/login'; });
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
    await page.goBack();
    await expect(empty).toBeVisible();
    await back.click();
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  });

  test('首条异常页经站内跳转和后退，再改 hash 仍可退回首条', async ({ page }) => {
    await openFirstExceptionPage(page);
    const empty = page.getByText('没有可返回的历史记录');
    const back = page.getByRole('button', { name: '返回上一页' });
    await expect(empty).toBeVisible();
    await back.click();
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
    await page.goBack();
    await expect(empty).toBeVisible();
    await page.evaluate(() => { location.hash = '/500'; });
    await expect(page.getByRole('heading', { name: '服务异常' })).toBeVisible();
    await expect(empty).toHaveCount(0);
    await back.click();
    await expect(page).toHaveURL(/#\/403$/);
    await expect(empty).toBeVisible();
  });

  test('403 与 500 异常页可独立访问', async ({ page }) => {
    await page.goto('/#/403');
    await expect(page.getByText('无权访问')).toBeVisible();
    await expect(page.getByRole('button', { name: '返回首页' })).toBeVisible();

    await page.goto('/#/500');
    await expect(page.getByText('服务异常')).toBeVisible();
    await expect(page.getByRole('button', { name: '返回上一页' })).toBeVisible();
  });
});
