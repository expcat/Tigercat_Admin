import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { suppressOnboardingTour } from './a11y';

export const SESSION_KEY = 'tigercat.admin.session';

/** 生成 e2e 测试数据使用的唯一后缀，避免并发或重复运行时冲突。 */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** 将任意字符串转义为可安全用于 RegExp 的文本。 */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 打开表格行的「操作」菜单并点击指定菜单项，最多重试 3 次。 */
export async function clickRowMenuItem(
  page: Page,
  row: Locator,
  name: string,
): Promise<void> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt++) {
    const trigger = row.getByRole('button', { name: '操作' });
    await expect(trigger).toBeVisible({ timeout: 2000 });
    try {
      await trigger.click({ timeout: 2000 });
    } catch {
      await trigger.evaluate((element) => (element as HTMLElement).click());
    }

    const item = page.getByRole('menuitem', { name });

    try {
      await expect(item).toBeVisible({ timeout: 2000 });
      try {
        await item.click({ timeout: 2000 });
      } catch {
        const clicked = await page.evaluate((menuName) => {
          const menuItems = Array.from(
            document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
          );
          const current = menuItems.find((element) =>
            element.textContent?.trim().includes(menuName),
          );
          current?.click();
          return Boolean(current);
        }, name);
        if (!clicked) {
          throw new Error(`未找到菜单项：${name}`);
        }
      }
      return;
    } catch (error) {
      lastError = error;
      await page.keyboard.press('Escape').catch(() => {});
    }
  }

  throw lastError;
}

/** 用当前会话删除测试上传的媒体，删除失败时忽略。 */
export async function deleteTestMedia(page: Page, id: number): Promise<void> {
  await page.evaluate(
    async ({ key, id }) => {
      const session = JSON.parse(window.localStorage.getItem(key) || 'null') as
        | { token?: string }
        | null;
      if (!session?.token) return;

      await fetch(`/api/media/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.token}` },
      }).catch(() => undefined);
    },
    { key: SESSION_KEY, id },
  );
}

type AuthFixtures = {
  loginAsAdmin: () => Promise<void>;
  logout: () => Promise<void>;
  expectSessionStored: () => Promise<void>;
};

export const test = base.extend<AuthFixtures>({
  page: async ({ page }, use) => {
    await suppressOnboardingTour(page);
    await use(page);
  },
  loginAsAdmin: async ({ page }, use) => {
    await use(async () => {
      await page.goto('/login');
      const usernameInput = page.getByRole('textbox', { name: '用户名' });
      const passwordInput = page.getByRole('textbox', { name: '密码' });

      await usernameInput.fill('admin');
      await expect(usernameInput).toHaveValue('admin');
      await passwordInput.fill('admin123');
      await expect(passwordInput).toHaveValue('admin123');
      await page.getByRole('button', { name: '登录' }).click();
      await expect(page).toHaveURL('/dashboard');
    });
  },
  logout: async ({ page }, use) => {
    await use(async () => {
      await page.getByRole('banner').getByRole('button', { name: 'admin', exact: true }).click();
      await page.getByText('退出登录').click();
      await expect(page).toHaveURL(/\/login$/);
    });
  },
  expectSessionStored: async ({ page }, use) => {
    await use(async () => {
      await expect
        .poll(async () =>
          page.evaluate((key) => window.localStorage.getItem(key), SESSION_KEY),
        )
        .not.toBeNull();
    });
  },
});

export { expect };
