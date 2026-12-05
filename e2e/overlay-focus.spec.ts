import { expect, test } from '@playwright/test';
import {
  appPath,
  expectAppNotEmptyShell,
  expectFocused,
  fillOtp,
  loginAsAdmin,
  logoutFromHeader,
} from './fixtures/a11y';

test.describe('弹层焦点恢复', () => {
  test('展开组后收缩侧栏保持弹层关闭，Enter / Escape 保留焦点', async ({ page }, testInfo) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, '移动导航没有收缩按钮');
    await loginAsAdmin(page, testInfo);
    const sidebar = page.getByRole('complementary', { name: '侧栏' });
    const system = sidebar.getByRole('menuitem', { name: '系统管理', exact: true })
      .or(sidebar.getByRole('button', { name: '系统管理', exact: true }));
    const inlineUser = sidebar.getByText('用户管理', { exact: true });
    if (!(await inlineUser.isVisible())) await system.click();
    await expect(inlineUser).toBeVisible();

    await page.getByRole('button', { name: '收起菜单', exact: true }).click();
    const expand = page.getByRole('button', { name: '展开菜单', exact: true });
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    const popup = page.getByRole('menu', { name: '系统管理', exact: true });
    await expect(popup).toBeHidden();

    await system.focus();
    await page.keyboard.press('Enter');
    await expect(popup).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    await expectFocused(system);
    await expand.click();
    await expect(inlineUser).toBeVisible();
  });

  test('新增用户空提交显示字段错误并聚焦首个错误字段', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/users'));
    const trigger = page.getByRole('button', { name: '新增用户' });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '新增用户' });
    const username = dialog.getByPlaceholder('请输入用户名');
    const password = dialog.getByPlaceholder('请输入密码');
    await dialog.getByRole('button', { name: '确定', exact: true }).click();
    await expect(username).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expectFocused(username);
    await username.fill('visual-validation');
    await password.fill('123');
    await dialog.getByRole('button', { name: '确定', exact: true }).click();
    await expect(dialog.getByText('密码长度不能少于 6 位', { exact: true })).toBeVisible();
    await expectFocused(password);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectFocused(trigger);
  });

  test('Spotlight Esc 关闭后焦点回到打开前的触发器', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);

    const trigger = page.getByTestId('shell-theme-config-trigger');
    await trigger.focus();
    await expectFocused(trigger);

    await page.keyboard.press('Control+k');
    const search = page.getByPlaceholder('搜索页面或操作，按回车执行');
    await expect(search).toBeVisible();
    await expectFocused(search);

    await page.keyboard.press('Escape');
    await expect(search).toBeHidden();
    await expectFocused(trigger);
  });

  test('通知 Popover Esc 关闭后焦点回到铃铛', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);

    const bell = page.locator('[data-tour="notification-bell"]');
    await bell.click();
    const viewAll = page.getByRole('button', { name: '查看全部通知' });
    await expect(viewAll).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(viewAll).toBeHidden();
    await expectFocused(bell);
  });

  test('主题 Drawer Esc 关闭后焦点回到调色板按钮', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);

    const trigger = page.getByTestId('shell-theme-config-trigger');
    await trigger.click();
    const drawer = page.getByTestId('shell-theme-config-drawer');
    await expect(drawer).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expectFocused(trigger);
  });

  test('锁屏正确 PIN 解锁后焦点回到账户按钮', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);

    const accountTrigger = page.locator('.p2-header-user-btn');
    await accountTrigger.click();
    await page.getByText('锁定屏幕', { exact: true }).click();

    const overlay = page.getByTestId('shell-lock-screen');
    await expect(overlay).toBeVisible();
    await fillOtp(page, '123456', 'shell-lock-pin-otp');
    await expect(overlay).toHaveCount(0);
    await expectFocused(accountTrigger);
  });
});

async function expectCreateDrawerEscRestoresFocus(
  page: import('@playwright/test').Page,
  testInfo: import('@playwright/test').TestInfo,
  path: string,
  triggerName: string,
  fieldPlaceholder: string,
) {
  await page.goto(appPath(testInfo, path));
  const trigger = page.getByRole('button', { name: triggerName });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const field = page.getByPlaceholder(fieldPlaceholder);
  await expect(field).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(field).toBeHidden();
  await expectFocused(trigger);
}

/** Restore the trigger or a control in its input chrome, never an unrelated page control. */
async function expectFocusReturnedToPage(
  trigger: import('@playwright/test').Locator,
): Promise<void> {
  await expect
    .poll(async () =>
      trigger.evaluate((element) => {
        const active = document.activeElement;
        if (!active || active === document.body || active === document.documentElement) return false;
        if (active === element || element.contains(active)) {
          return true;
        }
        const chrome = element.closest('[data-tiger-chrome]');
        if (chrome && chrome.contains(active)) return true;
        return false;
      }),
    )
    .toBe(true);
}

async function expectEscClosesOverlay(
  page: import('@playwright/test').Page,
  trigger: import('@playwright/test').Locator,
  overlay: import('@playwright/test').Locator,
  options: { restoreTrigger?: boolean } = {},
) {
  await trigger.scrollIntoViewIfNeeded();
  await trigger.evaluate((element) => {
    if (element instanceof HTMLElement) element.blur();
  });
  await trigger.click();
  await expect(overlay).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  if (options.restoreTrigger) {
    await expectFocused(trigger);
  } else {
    await expectFocusReturnedToPage(trigger);
  }
}

async function expectOutsideClickClosesOverlay(
  page: import('@playwright/test').Page,
  trigger: import('@playwright/test').Locator,
  overlay: import('@playwright/test').Locator,
) {
  await trigger.scrollIntoViewIfNeeded();
  await trigger.evaluate((element) => {
    if (element instanceof HTMLElement) element.blur();
  });
  await trigger.click();
  await expect(overlay).toBeVisible();
  await overlay.click({ trial: true });
  // Modal pickers make the background inert; the banner's far edge stays outside the picker.
  const outsideBox = await page.getByRole('banner').boundingBox();
  if (!outsideBox) throw new Error('Outside target is not visible');
  await page.mouse.click(outsideBox.x + outsideBox.width - 8, outsideBox.y + outsideBox.height / 2);
  await expect(overlay).toBeHidden();
}

test.describe('页面 Drawer 焦点恢复', () => {
  test('工单 / 日历 / 任务新建 Drawer Esc 后焦点回到触发器', async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await loginAsAdmin(page, testInfo);
    await expectCreateDrawerEscRestoresFocus(
      page,
      testInfo,
      '/tickets',
      '新建工单',
      '简要描述问题或需求',
    );
    await expectCreateDrawerEscRestoresFocus(
      page,
      testInfo,
      '/calendar',
      '新建事件',
      '例如：迭代评审会',
    );
    await expectCreateDrawerEscRestoresFocus(
      page,
      testInfo,
      '/jobs',
      '新建任务',
      '例如：每日对账批处理',
    );
  });

  test('帮助 FAQ Collapse 可键盘展开，报表 Segmented 可切换', async ({
    page,
  }, testInfo) => {
    await loginAsAdmin(page, testInfo);

    await page.goto(appPath(testInfo, '/help'));
    await expect(page.getByText('帮助中心').first()).toBeVisible();
    const permissionFaq = page.getByRole('button', {
      name: '为什么某些菜单看不到？',
    });
    await permissionFaq.scrollIntoViewIfNeeded();
    await permissionFaq.focus();
    await expectFocused(permissionFaq);
    await page.keyboard.press('Enter');
    await expect(
      page.getByText('左侧菜单会根据角色权限码过滤'),
    ).toBeVisible();

    await page.goto(appPath(testInfo, '/reports'));
    await expect(page.getByText('报表打印').first()).toBeVisible();
    const range = page.getByRole('radio', { name: '近 90 天', exact: true });
    await range.focus();
    await page.keyboard.press('Space');
    await expect(page.locator('[data-section="trend"]')).toHaveCount(90);
  });

  test('大数据页键盘排序提交、取消与焦点释放', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/performance'));
    await expect(page.getByText('大数据演示').first()).toBeVisible();
    await page.getByText('自由拖拽', { exact: true }).click();
    const restore = page.getByRole('button', { name: '恢复顺序' });
    await expect(restore).toBeVisible();
    await restore.focus();
    await expectFocused(restore);
    const card = page.locator('[data-drag-id="queue-1"]');
    await card.focus();
    await card.press('Space');
    await card.press('ArrowDown');
    await card.press('Escape');
    await expect(page.getByText('已取消排序，顺序未改变', { exact: true })).toBeVisible();
    await expect(card).toHaveAttribute('data-drag-index', '0');
    await expectFocused(card);
    await card.press('Enter');
    await card.press('ArrowDown');
    await card.press('Enter');
    await expect(card).toHaveAttribute('data-drag-index', '1');
    await expectFocused(card);
    await expect(page.locator('[data-dragging]')).toHaveCount(0);
    await card.press('Space');
    await card.press('Tab');
    await expect(page.locator('[data-dragging]')).toHaveCount(0);
    await restore.click();
    await expect(card).toHaveAttribute('data-drag-index', '0');
  });
});

async function expectEscClosesNestedOverlay(
  page: import('@playwright/test').Page,
  trigger: import('@playwright/test').Locator,
  overlay: import('@playwright/test').Locator,
  parent: import('@playwright/test').Locator,
) {
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  await expect(overlay).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  await expect(parent).toBeVisible();
  await expectFocusReturnedToPage(trigger);
}

test.describe('日历 / 导入 / 任务剩余弹层', () => {
  test('/calendar 新建事件 Drawer 内 DatePicker / TimePicker Esc 关闭浮层且不关掉 Drawer', async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/calendar'));
    const trigger = page.getByRole('button', { name: '新建事件' });
    await expect(trigger).toBeVisible();
    await trigger.click();

    const drawer = page.getByRole('dialog', { name: '新建事件' });
    await expect(drawer).toBeVisible();
    const titleField = page.getByPlaceholder('例如：迭代评审会');
    await expect(titleField).toBeVisible();

    const dateTrigger = drawer.getByRole('button', { name: '打开日历' });
    const datePanel = page.locator('[data-tiger="datepicker-panel"]');
    await expectEscClosesNestedOverlay(page, dateTrigger, datePanel, drawer);

    const timeTrigger = drawer.getByRole('button', { name: '打开开始时间选择器' });
    const timePanel = page.locator('[data-tiger="timepicker-panel"]');
    await expectEscClosesNestedOverlay(page, timeTrigger, timePanel, drawer);

    await titleField.focus();
    await page.keyboard.press('Escape');
    await expect(titleField).toBeHidden();
    await expectFocused(trigger);
  });

  test('/calendar 首次与再次打开新建事件均聚焦标题', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/calendar'));
    const trigger = page.getByRole('button', { name: '新建事件' });
    const title = page.getByRole('textbox', { name: '日程标题' });
    for (let opening = 0; opening < 2; opening++) {
      await trigger.click();
      await expect(title).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
  });

  test('/calendar 无效时间草稿拒绝提交并聚焦无效控件', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/calendar'));
    await page.getByRole('button', { name: '新建事件' }).click();
    const drawer = page.getByRole('dialog', { name: '新建事件' });
    const titleInput = drawer.getByPlaceholder('例如：迭代评审会');
    await titleInput.fill('无效草稿回归');
    const startInput = drawer.getByPlaceholder('请选择开始时间');
    await startInput.fill('99:99');
    await titleInput.click();
    await expect(startInput).toHaveAttribute('aria-invalid', 'true');
    let createRequests = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/calendar/events') {
        createRequests += 1;
      }
    });

    await drawer.getByRole('button', { name: '创建事件' }).click();

    await expect(drawer.getByRole('alert')).toContainText('请填写有效时间');
    await expectFocused(startInput);
    expect(createRequests).toBe(0);
  });

  test('/tickets 确认关闭工单 Drawer Esc 后焦点回到触发器', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/tickets'));
    await expect(page.getByText('工单中心').first()).toBeVisible();

    const trigger = page.getByRole('button', { name: '关闭工单', exact: true });
    await expect(trigger).toBeVisible();
    await trigger.click();
    const confirm = page.getByRole('button', { name: '确认关闭', exact: true });
    await expect(confirm).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expectFocused(trigger);
  });

  test('/import 映射 Select 关闭与取消后焦点恢复', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/import'));
    const file = page.getByLabel('选择 UTF-8 CSV 文件');
    await file.setInputFiles({ name: 'focus.csv', mimeType: 'text/csv', buffer: Buffer.from('username,password\nfocus_user,secret42') });
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await expectFocused(page.getByRole('heading', { name: '映射字段', exact: true }));
    const select = page.getByRole('combobox', { name: '用户名（必填）' });
    const options = page.getByRole('listbox');
    await expectEscClosesOverlay(page, select, options);
    await expectOutsideClickClosesOverlay(page, select, options);
    await page.getByRole('button', { name: '取消导入', exact: true }).click();
    await expect(file).toBeVisible();
    await expectFocused(file);
    await expect(page.getByRole('button', { name: '下一步', exact: true })).toBeDisabled();
  });

  test('/jobs 新建任务 Drawer 内 CronEditor 可见且 Esc 关闭 Drawer', async ({
    page,
  }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/jobs'));
    const trigger = page.getByRole('button', { name: '新建任务' });
    await expect(trigger).toBeVisible();
    await trigger.click();

    const drawer = page.getByRole('dialog', { name: '新建任务' });
    await expect(drawer).toBeVisible();
    const field = page.getByPlaceholder('例如：每日对账批处理');
    await expect(field).toBeVisible();
    const cron = drawer.locator('[data-tiger-croneditor]');
    await expect(cron).toBeVisible();
    await expect(cron.locator('input').first()).toBeVisible();
    await expect(cron.locator('select').first()).toBeVisible();

    await field.focus();
    await page.keyboard.press('Escape');
    await expect(field).toBeHidden();
    await expectFocused(trigger);
  });
});

test.describe('个人中心 / 数据分析浮层焦点', () => {
  test('/profile Tabs 方向键切换，DatePicker / TimePicker Esc 与外部点击关闭', async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/profile'));
    await expect(page.getByRole('heading', { name: '个人中心', exact: true })).toBeVisible();

    const basicTab = page.getByRole('tab', { name: '基本资料' });
    await basicTab.focus();
    await expectFocused(basicTab);
    await page.keyboard.press('ArrowRight');
    const securityTab = page.getByRole('tab', { name: '安全设置' });
    await expect(securityTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('两步验证').first()).toBeVisible();

    await page.getByRole('tab', { name: '偏好' }).click();
    await expect(page.getByText('主题色').first()).toBeVisible();

    const dateTrigger = page.getByRole('button', { name: '打开日历' });
    const datePanel = page.locator('[data-tiger="datepicker-panel"]');
    await expectEscClosesOverlay(page, dateTrigger, datePanel);
    await expectOutsideClickClosesOverlay(
      page,
      dateTrigger,
      datePanel,
    );

    const timeTrigger = page.getByRole('button', { name: '打开时间选择器' });
    const timePanel = page.locator('[data-tiger="timepicker-panel"]');
    await expectEscClosesOverlay(page, timeTrigger, timePanel);
    await expectOutsideClickClosesOverlay(
      page,
      timeTrigger,
      timePanel,
    );
  });

  test('/analytics DatePicker 区间浮层 Esc 与外部点击关闭', async ({ page }, testInfo) => {
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/analytics'));
    await expect(page.getByText('数据分析').first()).toBeVisible();

    const dateTrigger = page.getByRole('button', { name: '打开日历' });
    const datePanel = page.locator('[data-tiger="datepicker-panel"]');
    await expectEscClosesOverlay(page, dateTrigger, datePanel);
    await expectOutsideClickClosesOverlay(
      page,
      dateTrigger,
      datePanel,
    );
  });
});

test.describe('内容编辑 / 媒体图库浮层焦点', () => {
  test('/content AutoComplete / TreeSelect / Cascader Esc 与外部点击关闭', async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/content'));
    await expect(page.getByText('内容编辑').first()).toBeVisible();

    const titleInput = page.getByPlaceholder('请输入内容标题');
    const autoCompleteDropdown = page.locator('[data-tiger-autocomplete-dropdown]');
    await expectEscClosesOverlay(page, titleInput, autoCompleteDropdown);
    await expectOutsideClickClosesOverlay(page, titleInput, autoCompleteDropdown);

    const treeTrigger = page.getByRole('combobox').filter({ hasText: /^前端$/ });
    const treeDropdown = page.locator('[data-tiger-treeselect-dropdown]');
    await expectEscClosesOverlay(page, treeTrigger, treeDropdown);
    await expect(treeTrigger).toHaveAttribute('aria-expanded', 'false');
    await expectOutsideClickClosesOverlay(page, treeTrigger, treeDropdown);

    const cascaderTrigger = page.getByRole('combobox').filter({ hasText: '文档 / 指南' });
    const cascaderDropdown = page.locator('[data-tiger-cascader-dropdown]');
    await expectEscClosesOverlay(page, cascaderTrigger, cascaderDropdown);
    await expectOutsideClickClosesOverlay(page, cascaderTrigger, cascaderDropdown);
  });

  test('/gallery ImagePreview 与标注裁剪 Drawer Esc 后焦点回到触发器', async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await loginAsAdmin(page, testInfo);
    await page.goto(appPath(testInfo, '/gallery'));
    await expect(page.getByText('媒体图库').first()).toBeVisible();
    await expect(page.getByText('产品概览').first()).toBeVisible();

    const preview = page.locator('[data-tiger-image-preview]');
    const viewButton = page.getByRole('button', { name: '查看' }).first();
    await expectEscClosesOverlay(page, viewButton, preview, { restoreTrigger: true });

    const slideshow = page.getByRole('button', { name: '幻灯片预览' });
    await expectEscClosesOverlay(page, slideshow, preview, { restoreTrigger: true });

    const annotate = page.getByRole('button', { name: '标注' }).first();
    const annotateDrawer = page.getByRole('dialog', { name: '图片标注' });
    await expectEscClosesOverlay(page, annotate, annotateDrawer, { restoreTrigger: true });

    const crop = page.getByRole('button', { name: '裁剪' }).first();
    const cropDrawer = page.getByRole('dialog', { name: '图片裁剪' });
    await expectEscClosesOverlay(page, crop, cropDrawer, { restoreTrigger: true });
  });
});

test.describe('Vue overlay 与异常页回归', () => {
  test('登录后 404 / 403 再回用户页再退出，应用根不是空 ConfigProvider', async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await loginAsAdmin(page, testInfo);
    await expectAppNotEmptyShell(page);

    await page.goto(appPath(testInfo, '/users'));
    await expect(page.getByText('用户管理').first()).toBeVisible();
    await expect(page.getByTestId('shell-tags-view')).toBeVisible();
    await expectAppNotEmptyShell(page);

    await page.goto(appPath(testInfo, '/404'));
    await expect(page).toHaveURL(/\/404$/);
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible();
    await expectAppNotEmptyShell(page);

    await page.goto(appPath(testInfo, '/403'));
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText('无权访问')).toBeVisible();
    await expectAppNotEmptyShell(page);

    await page.goto(appPath(testInfo, '/users'));
    await expect(page).toHaveURL(/\/users$/);
    await expect(page.getByText('用户管理').first()).toBeVisible();
    await expect(page.getByTestId('shell-tags-view')).toBeVisible();
    await expectAppNotEmptyShell(page);

    await logoutFromHeader(page, testInfo);
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
    await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
    await expectAppNotEmptyShell(page);
  });
});
