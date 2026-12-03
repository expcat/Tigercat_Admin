import type { Page, Route } from '@playwright/test';
import { expect, test, uniqueSuffix } from './fixtures/auth';

async function openManualChild(page: Page, key: string, path: string) {
  await page.route('**/api/menus/schema', route => route.fulfill({
    json: { success: true, data: { items: [
      { key: 'home', label: '仪表盘', path: '/dashboard' },
      { key: 'projects', label: '项目列表', path: '/projects' },
      { key: 'manual', label: '手册', path: '/manual', children: [
        { key, label: '手册示例', path, iframeSrc: '/vite.svg' },
      ] },
      { key: 'duplicate', label: '重复路径', path },
    ], bottomItems: [] } },
  }));
  await page.goto('/menus');
  const sidebar = page.getByRole('complementary', { name: '侧栏' });
  await sidebar.getByText('手册', { exact: true }).click();
  await sidebar.getByText('手册示例', { exact: true }).click();
  await expect(page).toHaveURL(path);
  await expect(page.locator('iframe[title="手册示例"]')).toHaveAttribute('src', '/vite.svg');
}

test.describe('菜单管理轻页', () => {
  test.beforeEach(async ({ loginAsAdmin }) => {
    await loginAsAdmin();
  });

  test('带路径的父菜单下可从侧栏打开子页面', async ({ page }) => {
    await openManualChild(page, 'example', '/help');
  });

  test('刷新子页面后仍显示实时菜单的嵌入页', async ({ page }) => {
    await openManualChild(page, 'example', '/help');
    await page.reload();
    await expect(page).toHaveURL('/help');
    await expect(page.locator('iframe[title="手册示例"]')).toHaveAttribute('src', '/vite.svg');
  });

  test('菜单请求待返时先显示首页，返回后切到同一 URL 的实时嵌入页', async ({ page }) => {
    let pendingMenu!: Route;
    await page.route('**/api/menus/schema', route => { pendingMenu = route; });
    const url = '/dashboard?section=a&section=b#manual';
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => Boolean(pendingMenu)).toBe(true);
    await expect(page.getByText('欢迎回来，admin！', { exact: true })).toBeVisible({ timeout: 10_000 });
    await pendingMenu.fulfill({ json: { success: true, data: { items: [
      { key: 'manual', label: '手册', path: '/dashboard', iframeSrc: '/vite.svg' },
    ], bottomItems: [] } } });
    await expect(page.locator('iframe[title="手册"]')).toHaveAttribute('src', '/vite.svg');
    await expect(page).toHaveURL(url);
  });

  test('注册 dashboard 子菜单后仍可返回仪表盘', async ({ page }, testInfo) => {
    await openManualChild(page, 'dashboard', '/projects/1001');
    const sidebar = page.getByRole('complementary', { name: '侧栏' });
    await sidebar.getByText('仪表盘', { exact: true }).click();
    await expect(page).toHaveURL('/dashboard');
    await expect(page.getByText('欢迎回来，admin！', { exact: true })).toBeVisible();
    // Vue 项目卡片按路由名打开详情，侧栏则按同一 URL 打开嵌入页。
    if (testInfo.project.name === 'vue') {
      await sidebar.getByText('项目列表', { exact: true }).click();
      await page.getByTestId('project-card-1001').click();
      await expect(page).toHaveURL('/projects/1001');
      await expect(page.getByText('项目概要', { exact: true })).toBeVisible();
    }
  });

  test('菜单迁址后直开旧地址进入 404', async ({ page }) => {
    await page.route('**/api/menus/schema', route => route.fulfill({
      json: { success: true, data: { items: [
        { key: 'help', label: '帮助新址', path: '/manual/help' },
      ], bottomItems: [] } },
    }));
    await page.goto('/help');
    await expect(page).toHaveURL('/404');
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible();
  });

  test('编辑菜单后立即从侧栏打开嵌入页会显示新标题', async ({ page }) => {
    const manual = { key: 'manual', label: '旧版手册', path: '/manual', iframeSrc: '/vite.svg' };
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/menus/schema', async route => {
      if (manual.label === '新版手册') await hold;
      await route.fulfill({ json: { success: true, data: { items: [manual], bottomItems: [] } } });
    });
    await page.route('**/api/menus/nodes/manual', route => {
      manual.label = route.request().postDataJSON().label;
      return route.fulfill({ json: { success: true, data: manual } });
    });
    await page.goto('/menus');
    await page.getByRole('tree', { name: '菜单树' }).getByText('旧版手册').click();
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '编辑菜单节点' });
    await dialog.getByPlaceholder('请输入显示名').fill('新版手册');
    const refresh = page.waitForRequest('**/api/menus/schema');
    await dialog.getByRole('button', { name: '确定' }).click();
    await refresh;
    const sidebar = page.getByRole('complementary', { name: '侧栏' });
    await sidebar.getByText('旧版手册', { exact: true }).click();
    release();
    await expect(sidebar.getByText('新版手册', { exact: true })).toBeVisible();
    await expect(page).toHaveURL('/manual');
    await expect(page.locator('iframe[title="新版手册"]')).toHaveAttribute('src', '/vite.svg');
  });

  test('可打开页面、创建节点并按角色预览', async ({ page }) => {
    await page.goto('/menus');
    await expect(page.getByText('菜单管理', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('tree', { name: '菜单树' })).toBeVisible();
    await expect(page.getByRole('button', { name: '新增节点' })).toBeVisible();

    const key = `n${uniqueSuffix()}`.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const label = `预览节点${key.slice(-4)}`;

    await page.getByRole('button', { name: '新增节点' }).click();
    const dialog = page.getByRole('dialog', { name: '新增菜单节点' });
    await expect(dialog).toBeVisible();
    await dialog.getByPlaceholder('例如 reports').fill(key);
    await dialog.getByPlaceholder('请输入显示名').fill(label);
    await dialog.getByRole('button', { name: '确定' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('tree', { name: '菜单树' }).getByText(label)).toBeVisible();

    const previewSelect = page.getByRole('combobox').filter({ hasText: /选择角色预览/ });
    if (await previewSelect.count() === 0) {
      await page.getByText('选择角色预览').click();
    } else {
      await previewSelect.first().click();
    }
    const viewer = page.getByRole('option', { name: 'Viewer' });
    await expect(viewer).toBeVisible();
    await viewer.click();
    await expect(page.getByText(/条路由记录/)).toBeVisible();

    await page.getByRole('tree', { name: '菜单树' }).getByText(label).click();
    await page.getByRole('button', { name: '删除' }).click();
    const confirm = page.getByRole('tooltip').or(page.getByRole('dialog')).filter({
      hasText: '确认删除菜单节点',
    });
    if (await confirm.first().isVisible().catch(() => false)) {
      await confirm.first().getByRole('button', { name: '删除' }).click();
    }
  });
});
