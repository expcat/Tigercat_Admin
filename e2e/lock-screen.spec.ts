import { expect, test } from '@playwright/test';
import { fillOtp, loginAsAdmin } from './fixtures/a11y';

test.describe('锁屏', () => {
  test('头像下拉锁定后错误 PIN 提示，正确 PIN 解锁且保持路由与多标签', async ({
    page,
  }, testInfo) => {
    await loginAsAdmin(page, testInfo);

    await page.goto('/#/settings');
    await expect(page).toHaveURL(/#\/settings$/);
    await expect(page.getByTestId('shell-tags-view')).toBeVisible();
    await expect(page.getByTestId('shell-tag-settings')).toHaveAttribute(
      'data-active',
      'true',
    );

    await page.locator('.p2-header-user-btn').click();
    await page.getByText('锁定屏幕', { exact: true }).click();

    const overlay = page.getByTestId('shell-lock-screen');
    await expect(overlay).toBeVisible();
    await expect(overlay.getByText('已锁定 · 输入 PIN 解锁')).toBeVisible();
    await expect(overlay.getByText('演示 PIN：123456')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(overlay).toBeVisible();
    await expect(page).toHaveURL(/#\/settings$/);

    await fillOtp(page, '000000', 'shell-lock-pin-otp');
    await expect(page.getByTestId('shell-lock-error')).toBeVisible();
    await expect(page.getByText('PIN 错误，请重试')).toBeVisible();
    await expect(overlay).toBeVisible();

    await fillOtp(page, '123456', 'shell-lock-pin-otp');
    await expect(overlay).toHaveCount(0);
    await expect(page).toHaveURL(/#\/settings$/);
    await expect(page.getByTestId('shell-tags-view')).toBeVisible();
    await expect(page.getByTestId('shell-tag-home')).toBeVisible();
    await expect(page.getByTestId('shell-tag-settings')).toHaveAttribute(
      'data-active',
      'true',
    );
    await expect(page.getByText('系统设置').first()).toBeVisible();
  });
});
