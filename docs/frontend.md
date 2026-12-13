# 前端与 Tigercat UI 指南

本文是 Tigercat 前端模式的单一事实来源，服务两条文档线：维护本仓库时，它是 React / Vue 双端的权威指南；以本仓库为蓝本创建新项目时，由 [guide/new-project.md](guide/new-project.md) 按章节引用本文，不另行复写。接口字段与返回结构以 [api.md](api.md) 为准，运行、部署和验证命令以 [operations.md](operations.md) 为准。尚未开发的增强见 [Roadmap](../Roadmap.md)。

## LLM 读取顺序

按任务进入本专题：

```text
维护本仓库：  docs/llm.md -> docs/frontend.md -> docs/api.md
创建新项目：  docs/guide/new-project.md -> docs/frontend.md（按引用章节） -> docs/guide/backend.md
```

实现时遵循：

- 先复用现有 shell、页面结构、`utils` 类型和 API 封装，再新增页面逻辑。
- React 与 Vue 双端保持页面顺序、业务状态、函数命名、权限语义和交互路径一致。
- 优先使用 Tigercat UI 组件；只有布局 glue、页面片段或明确组件缺口才写少量自定义样式。
- 新组件、页面、工具函数在两端使用同名业务概念，避免一端发明另一套命名。
- 移动端、暗色模式、弹层焦点、菜单关闭、空状态和错误提示都视为功能的一部分。

## 技术基线

| 项目 | React | Vue |
| ---- | ----- | --- |
| 目录 | `Tigercat.Admin.React` | `Tigercat.Admin.Vue` |
| 入口 | `src/main.tsx`、`src/App.tsx` | `src/main.ts`、`src/App.vue`、`src/router/index.ts` |
| 页面 | `src/pages/*.tsx` | `src/pages/*.vue` |
| 布局 | `src/components/MainLayout.tsx` | `src/components/MainLayout.vue` |
| 工具 | `src/utils/*.ts` / `*.tsx` | `src/utils/*.ts` |
| UI 包 | `@expcat/tigercat-react` | `@expcat/tigercat-vue` |
| 共享类型 | `@expcat/tigercat-core` | `@expcat/tigercat-core` |

Tailwind CSS v4 样式入口必须保留 Tigercat modern 预设插件和组件 source 扫描。3.0 没有 `@expcat/tigercat-core/tailwind/modern`；modern 预设由本地插件调用 `createTigercatPlugin({ preset: modernTheme })`，运行时再由 `ConfigProvider theme="modern"` 写到文档根：

```css
@import "tailwindcss";
@plugin "./tigercat-modern-plugin.js";
@source "../node_modules/@expcat/tigercat-react/dist/**/*.{js,mjs}";
@source "../node_modules/@expcat/tigercat-core/dist/**/*.{js,mjs}";
```

`@plugin` 加载的 Tigercat 3.0.3 插件已声明按类生效的 dark 变体，`dark:` 工具类跟随根节点 `.dark`，与 `.dark` token 块、`index.html` 内联脚本和 `utils/theme.ts` 的 `applyTheme` 切换保持一致。Tailwind v4 不读取 `tailwind.config.js`，Admin 不再手写变体声明。

```js
import { createTigercatPlugin } from '@expcat/tigercat-core/tailwind'
import { modernTheme } from '@expcat/tigercat-core'

export default createTigercatPlugin({ preset: modernTheme })
```

Vue 端将 `@expcat/tigercat-react` 替换为 `@expcat/tigercat-vue`。根 `ConfigProvider` 传 `theme="modern"`，`colorScheme` 用 `utils/theme.ts` 解析出的 `light` / `dark`（跟随系统时先算出有效方案，再交给 ConfigProvider）。ConfigProvider 把预设 token 写进 `<head>` 里的 `<style data-tiger-theme-style>`（选择器 `[data-tiger-theme-scope]`），应用样式表里对同名 token 的声明压不过它，只有 `<html>` 上的行内自定义属性可以。因此 `applyTheme` 负责 `.compact`、用户主色，并在暗色下行内写入 7 个表面与文字 token：`--tiger-surface` `#172033`、`--tiger-surface-muted` `#243044`、`--tiger-surface-raised` `#2c3a52`、`--tiger-border` `#6b7c93`、`--tiger-border-strong` `#8494aa`、`--tiger-text` `#f0f6fc`、`--tiger-text-secondary` `#a8b3c1`；浅色下移除这些行内值，沿用预设。双端 `utils/theme.ts` 内容必须一致。暗色主色取 `deriveDarkVariant(prefs.primaryColor).light`，保存的偏好仍是原主色；默认蓝在暗色下为 `#75b3ff`。Vue 在根 `onMounted` 中再次 `applyTheme`，确保刷新后用户主色不会被子级 ConfigProvider 的 mounted 写回覆盖。

登录、找回密码页局部使用靛色，注册及注册成功页使用紫色。四类页面的既有祖先节点用 `light-dark()` 成对设置 `--tiger-primary` / `--tiger-primary-foreground`，并配对 hover、disabled 与 focus-ring：浅色为深主色配白字，暗色为浅主色配深字。函数使用根主题继承的 `color-scheme`，同时覆盖填充按钮、主色文字入口和描边按钮；只改白字无法修复暗色文字 / 描边的对比度。系统主题切换与各类主色消费者一起验证，不另加逐控件配色补丁。

## App Shell 蓝图

`AppShell` 当前组合 Sidebar / Header / Breadcrumb / Tabs，但未提供标签关闭、持久化、移动 Drawer 和锁屏接口。当前 Shell 已承担动态菜单与权限，继续使用现有组合，避免增加一层适配。侧栏收缩交给 `Menu collapsed`，不再用 `.menu-collapsed` 覆盖组件内的宽度、内边距、图标和标签隐藏；`!min-w-0` 仅约束应用 flex 容器。

受保护页面统一使用后台 shell：

- 外层：`Layout` 横向布局，左侧 `MainSidebar`，右侧 `MainHeader + TagsView + Content`。Vue 根 `RouterView` 必须包在真实 DOM 节点里（不要直接作为 `ConfigProvider` `contents` 根的兄弟被 overlay-host 插入），否则离开 Shell 进 403/404 时 Vue `insertBefore` 会把页面卸空。回归见 [e2e/overlay-focus.spec.ts](../e2e/overlay-focus.spec.ts)：登录 → `/users` → `/404` → `/403` → 再回 `/users` → 退出，断言应用根不是空 ConfigProvider。同文件还覆盖 `/profile` DatePicker / TimePicker / Tabs、`/analytics` DatePicker、`/content` AutoComplete / TreeSelect / Cascader、`/gallery` ImagePreview 与标注裁剪 Drawer、`/calendar` 新建事件 Drawer 内 DatePicker / TimePicker、`/tickets` 确认关闭 Drawer、`/import` 字段映射 Select、`/jobs` 新建任务 Drawer 内 CronEditor 的 Esc / 外部点击关闭与焦点。
- 桌面侧栏：宽 `240px`，折叠宽 `64px`，使用 `Sidebar`、`Menu`、`SubMenu`、`MenuItem`。
- 桌面侧栏主菜单保持 `mode="inline"`；折叠态继续传 `collapsed` 并开启 `popupPortal`。展开态 `expandedKeys` 与折叠态 `popupOpenKeys` 分开控制，切换模式清空 popup 状态，避免收缩本身打开二级菜单；重新展开恢复原分组。底部按钮按状态提供「展开菜单 / 收起菜单」及 `aria-expanded`。
- 移动侧栏：使用 `Drawer placement="left"`，宽 `240px`，遮罩可点击关闭；Esc 关闭为 Drawer 内置行为（经 `onClose/@close` 回调），不要再手动监听 keydown。`destroyOnClose` 会等关场过渡后再卸载；焦点恢复用 `onAfterClose` / `@after-close`。不要再传已删除的 `destroyOnCloseAfterLeave` / `onAfterLeave` / `@after-leave`。
- Header：使用 `Header`、`Breadcrumb`、`Button`、`Dropdown`、`Avatar`、`Tag`、`Icon`，保持单行、最小高度 64px。桌面显示面包屑，低于 `lg` 显示当前页标题；全屏入口从 `lg` 起显示，演示标记、账号名从 `xl` 起显示。包含侧栏开关、主题配置、客服、帮助与反馈、通知和账号菜单；账号菜单保留主题切换、修改密码、锁定屏幕和退出。全屏使用浏览器 Fullscreen API。
- 侧栏菜单：展开态开启 `Menu searchable`（`searchPlaceholder="搜索菜单"`）；折叠到 64px 时关闭搜索，避免挤占迷你栏。登录后 `GET /api/menus/schema` 拉 `MenuSchemaNode` 树，经 `filterMenuByPermission` 与 `menuSchemaToMenuItems` 喂给现有 `Menu`（不要自写第二套菜单渲染）。失败时回退 `shell-navigation` 里的打包 schema。游客态（包括注销后）没有 Authorization 时直接使用打包树，不请求受保护的菜单接口；SPA 登录成功（无整页刷新）必须 `resetShellMenuSchema` 再拉一次 live schema，否则 iframeSrc-only 等节点会一直缺到整页刷新。壳主要业务路由是 mixed：`schemaToRouteRecords` + `utils/page-map` 懒加载页面（Vue 菜单路由名统一为 `menu:<key>`，静态路由使用独立名称。`router/index.ts` 初始绑定打包树，已登录用户可先看到无需额外权限的首页。其他受保护导航对同一次菜单请求最多等 5 秒，再按当时的路由检查权限。菜单注册改变路由表时，Vue 按当前地址（导航中用目标地址，含查询参数和片段）重新匹配。匹配记录变化时重新导航并检查权限。尚未识别的地址保留到菜单返回，仍无匹配才进入 404。例如菜单把 `/projects/1001` 绑定到嵌入页时，菜单同步后从侧栏打开该地址，两端都显示 iframe。从项目卡片打开时，Vue 按路由名显示「项目概要」，React 按 URL 显示菜单 iframe。React 按 live schema 渲染 `<Route>` 元素，不要再包一层非 Route 组件，否则 React Router 7 会拒绝）。导航走 schema `path`（`getShellNavigatePath`），不要把 `path` 写成 `MenuItem.href`（hash 演示路由会整页跳走）。游客 / 403·404·500 / `projects/:id` / `approvals/:id` / `files/:id` / `import/:id` 仍是静态路由。无 pageMap 但有安全 `iframeSrc` 的节点走通用嵌入页。菜单管理轻页在系统管理下（`/menus`，`menu:view`），对 schema 做 CRUD，并用角色权限做过滤预览。 底栏允许为空，直接使用接口返回的菜单树。父子节点的路径分别挂在 Shell 下，路径重复时按菜单遍历顺序取首条。嵌入地址校验见 [动态菜单 API](api/menus.md)。
- 中台演示：协作下「审批中心」`/approvals`（待办 / 已办 / 抄送 / 我发起的）+ `/approvals/:id` + 「流程设计」`/workflow-designer`。详情 IA、Designer Inspector、库/应用分工与 Do-NOT 见下文「审批工作流」。发起审批弹层用 `SchemaForm`，不要再手写一套 FormItem。工单详情仍用 Timeline + ActionBar，动作写回工单 `PUT`；完整实例状态机以审批中心为准（2.5.0：`tasks` / 加签 / 退回 / 撤回）。不要接 Flowable/Camunda，也不要自写第二套 Timeline / Menu。
- 页脚：`Content` 滚动区内、页面主体之后渲染 `Footer`（`ShellFooter`），随内容滚动，不占固定视口高度。
- 路由进度：受保护路由切换时用 `LoadingBar.start()` / `LoadingBar.finish()` 驱动顶部进度条（失败或取消导航也要 `finish`）；根节点挂载 `#tiger-loading-bar-container-root`，由 `LoadingBar` 把 `LoadingBarContainer` 挂进去（子路径 `/LoadingBar` 与 `/LoadingBarContainer` 分开）。React 在现有 Router history 的 push / replace 与浏览器历史事件中启动进度条，并在页面落地后结束；命令式调用放入 `queueMicrotask`，避免在 layout effect 中触发组件库的 `flushSync`。页面渲染错误由路由错误边界显示错误与重试，不用持续加载代替失败状态。React 的懒加载回退统一放在 `Routes` 外层的稳定 `Suspense`，`key={location.pathname}` 只用于内层 `RouteErrorBoundary`，导航期间保留旧页面并按路由重置新页面状态；游客页与独立异常页共用这一边界。旧页面保留期间 `useLocation()` 和由它推出的 `activeMenu` 仍指向正在离开的页面，所以 `MainLayout` 在点击页签时先比较 Router history 的真实地址（`UNSAFE_NavigationContext` 的 `navigator.location`）：两者不一致说明切换尚未落地，此时按页签的目标路径与真实地址判断是否跳转，不用 `activeMenu`。否则切到别的页签后马上点回原页签，这次点击会被当成「已在当前页」丢掉，页面停在中间那一页。Vue 的 `route` 没有这段滞后，不需要这一步。游客页与独立异常页不显示。
- 命令面板：`Spotlight` 显式开启 `hotkey`（React `hotkey`，Vue `:hotkey="true"`），绑定 ⌘K / Ctrl+K；不要再在 App 里叠一层 keydown 开关，否则受控 `open` 会被两次 toggle 抵消。打开后输入框获得焦点，Esc 关闭并恢复原焦点。
- 多标签（tags-view）：受保护 Shell 在 Header 与 Content 之间显示标签条（`TagsView`）。打开受保护路由即生成标签；标题复用 `getShellPageTitle`，路由映射复用 `resolveShellPageKey`（先精确查 `SHELL_ROUTE_TO_MENU` 的 path，再按前缀映射，使 `/projects/:id` 仍高亮列表菜单 `projects`）。侧栏跳转走 `getShellNavigatePath`（schema `path`，缺失时回退 `SHELL_MENU_ROUTES`）。仪表盘（`home`）固定在最前且不可关闭；关闭当前时跳到相邻标签，关尽后回到仪表盘。刷新后从 `sessionStorage` 键 `tigercat-admin:tags-view` 恢复（损坏/缺失 JSON 时回退为仅仪表盘）。游客页与 `/403` `/404` `/500` 不套 `MainLayout`，因此不显示标签条。面包屑仍由 `MainHeader` + `getShellBreadcrumbItems` 负责，不要在标签条重复实现。标签条固定 48px；当前标签在路由、标签集合或容器宽度变化后沿用 `scrollIntoView` 定位，ResizeObserver 在卸载时清理。标签本身用 Enter / Space 切换；关闭按钮保留原生键盘事件，关闭后焦点回到当前标签，避免父标签拦截关闭动作。页签是自绘的 `span[role=tab]`（32px 高、小圆角），不使用 `Tag`：当前页签为主色浅底加主色字，其余为次要文字色，悬停用 `--p2-hover-fill`；关闭按钮 20×20，悬停底比页签悬停更深，在当前与非当前页签上都看得见。
- 锁屏：头像下拉「锁定屏幕」打开全屏遮罩（`LockScreen`），覆盖侧栏、标签条与内容；含当前用户 `Avatar`、`Statistic` 实时时钟、`NumberKeyboard` PIN 输入。演示 PIN 固定 `123456`（与登录 OTP 相同）。锁定时 Tab 只在遮罩内可聚焦控件间循环；正确 PIN 关闭遮罩、留在当前路由并把焦点还给账户按钮；错误 PIN 提示后清空输入；Esc / ⌘K 不能绕过 PIN。锁定标记写入 `sessionStorage` 键 `tigercat-admin:lock-screen`。不进左侧菜单。
- 浏览器全屏：Header 使用官方 `/FullscreenButton`，保留 `shell-fullscreen-toggle` 测试入口和 `lg` 显示断点；`labels.enterAriaLabel` / `exitAriaLabel` 为「进入全屏 / 退出全屏」。状态和 `fullscreenchange` 订阅由组件管理，`onError` / `@error` 用 `Message.error` 显示「全屏切换失败，请重试」。
- 全局水印：`/settings` 的 `theme.watermark` 开关控制是否在 Header 下方内容区（多标签条 + 页面出口）叠一层 Tigercat `Watermark`。水印文案为两行数组：当前用户名、当天日期 `YYYY-MM-DD`（如 `admin` / `2026-08-23`）。开关立即生效，写入 `localStorage` 键 `tigercat-admin:watermark`（无新 API 端点）。关闭时不渲染 Shell `Watermark`；内容编辑页 / 报表页的页内水印演示保持独立。覆盖层外框是 `absolute inset-0` 且 `pointer-events: none`；`Watermark` 本身保持 `relative h-full w-full`（组件总会加上 `relative`，不要把 `absolute` 写在 Watermark 上，否则与组件 class 冲突后高度为 0）。锁屏遮罩仍覆盖水印层。
- 主题配置抽屉：Header 通知铃铛旁的调色板按钮打开右侧 `Drawer`。控件接 `utils/theme.ts`：`Segmented` 切换 light / dark / system，`ColorSwatch` 选 `COLOR_PRESETS` 主色，带「紧凑密度」可访问名称的 `Switch` 控制 `compactMode`。变更立即 `saveThemePreferences` + `applyTheme`（含根节点 `.dark` 与 `.compact`），并同步 `ConfigProvider` 的 `theme="modern"` 与解析后的 `colorScheme`。头像下拉「主题模式」循环切换仍保留。不进左侧菜单。
- 消息铃铛：双端使用官方 `/NotificationBell`，`items` 传最近五条，自定义原生 `trigger` 保留中文可访问名、40px Header 布局与 `data-tour`，角标仍按完整加载结果统计未读数。`onOpenChange` / `@update:open` 负责受控打开和打开刷新，`onItemClick`、`onItemReadChange`、`onMarkAllRead`、`onViewAll` 分别接 toast、单项已读持久化、固定全部分组的批量已读和通知中心导航；单项与批量写共用防重入锁。加载错误和演示模式 15 秒轮询提示经 `footer` / `#footer` 渲染。挂载、打开与通知变更造成的重叠读取会 abort 上一次请求，已中止的过期响应不写回列表。库负责打开后聚焦首个启用控件，Esc 关闭后焦点无落点时回到触发器。
- 消息铃铛 toast：点击面板内单条通知时用 `notification.*({ title, description, actions, onCardClick })`。`actions` 渲染一个「查看」按钮，跳转 `/notifications` 并关闭 toast（`closeOnClick: true`）；`onCardClick({ close })` 让卡片非交互区域执行同一导航并显式 `close()`，按钮点击不会重复触发卡片回调，键盘路径仍走「查看」按钮。
- 回到顶部：`BackTop` 的 `target` 指向 `#main-content-scroll`（页面滚在 `Content` 而非 `window`）。容器滚动时显式传 `position="fixed"`、`placement="bottom-right"`、`offset={24}`（Vue `:offset="24"`），滚动超过 240px 后显示。不要再用 `!fixed !bottom-*` 覆盖内置 sticky 类。
- 客服入口：全部尺寸统一放在 Header（React `chatDock` prop、Vue `chat-dock` slot），`ChatDock` 传 `floating={false}` / `:floating="false"`、`size="sm"`；非浮动时渲染 `Button variant="ghost"` 加 `p2-header-icon-btn`（不是 `FloatButton`），按钮为 40px，保留 Drawer、消息逻辑和未读 `Badge`。顶栏的全屏、主题、客服、帮助、通知五个图标按钮共用 `p2-header-icon-btn`：40×40、无边框、悬停与展开态用 `--p2-hover-fill`；数字角标是 `standalone` 的 `Badge` 加 `p2-header-badge`，挂在按钮右上角，不压图标。`ShellQuickActions` 同样放在 Header；帮助与反馈 Dropdown 从 `sm` 起显示，帮助中心跳 `/help`。窄屏可通过侧栏或命令面板进入帮助中心。返回顶部独立放右下角，绑定主区滚动，滚动超过 240px 后显示，并提供「回到顶部」可访问名称。
- Content：以 `as="main"`、`id="main-content-scroll"`、`tabIndex={-1}` / `:tabindex="-1"` 输出主内容地标，Header 显式 `role="banner"`。传 `padding={false}` / `:padding="false"` 关闭组件默认内边距，再使用 `min-h-0 overflow-auto p-4 pb-20 md:p-6 md:pb-20`，避免默认 `p-6` 盖掉移动端间距。路径变化将主区滚动位置立即重置为左上角；Shell 捕获「跳到主内容」链接点击，阻止默认 hash 导航并聚焦主区，避免覆盖 Demo hash 路由。审批壳内部桌面 `h-full min-h-0` 钉底，窄屏 `min-h-full` 随主区滚动。
- 访客页：登录、注册、忘记密码与注册成功使用居中 Guest shell，不进入后台布局；表单卡片用 `Card variant="transparent"`（v1.2.39+），不再用 `className` 手写透明/无边框/无阴影样式。由于 transparent 变体仍保留组件 size 内边距，Guest 页继续保留 `className="p-0"` / `class="p-0"`。左侧品牌面板用 `p2-guest-panel-auth`（登录、忘记密码）和 `p2-guest-panel-join`（注册、注册成功），暗色下换成同色系的深色渐变，让页面的浅主色按钮成为最亮的强调。表单在 `max-width: 639px` 时标签在上（`labelPosition="top"`），其余宽度在左。忘记密码页的步骤条在卡片内，「返回登录」是主色链接；四个访客页双端的结构和间距保持一致。

路由与菜单（下表为本仓库示例；新项目按 [guide/new-project.md](guide/new-project.md) 复制结构、替换条目）：

| 菜单 key | 路径 | 页面 | 权限 |
| -------- | ---- | ---- | ---- |
| `home` | `/dashboard` | 仪表盘 | `dashboard:view` |
| `workspace` | `/workspace` | 我的工作台 | 登录；各块沿用资源权限 |
| `analytics` | `/analytics` | 数据分析（分组「数据分析」） | 无入口权限 |
| `monitor` | `/monitor` | 实时监控（分组「数据分析」） | 无入口权限 |
| `projects` | `/projects` | 项目列表（分组「项目」） | 无入口权限 |
| — | `/projects/:id` | 项目详情（动态参数 `id`，不进侧栏；列表菜单保持高亮） | 无入口权限 |
| `tickets` | `/tickets` | 工单中心（分组「协作」） | 无入口权限 |
| `approvals` | `/approvals` | 审批中心（分组「协作」） | 无入口权限 |
| — | `/approvals/:id` | 审批详情（动态参数 `id`，不进侧栏；列表菜单保持高亮） | 无入口权限 |
| `workflowDesigner` | `/workflow-designer` | 流程设计（分组「协作」） | 无入口权限 |
| `import` | `/import` | 用户 CSV 导入（分组「运维」） | `user:create` |
| — | `/import/:id` | 导入结果（列表菜单保持高亮） | `user:create` |
| `performance` | `/performance` | 大数据演示（分组「运维」） | 无入口权限 |
| `users` | `/users` | 用户管理 | `user:view` |
| `roles` | `/roles` | 角色管理 | `role:view` |
| `menus` | `/menus` | 菜单管理（分组「系统管理」） | `menu:view` |
| `permissionDemo` | `/permission-demo` | 按钮权限演示（分组「系统管理」） | 无入口权限 |
| `settings` | `/settings` | 系统设置 | 无入口权限 |
| `files` | `/files` | 文件管理 | `media:view` |
| `notifications` | `/notifications` | 通知中心 | 无入口权限 |
| `tasks` | `/tasks` | 任务面板 | 无入口权限 |
| `audit` | `/audit-logs` | 审计日志 | 页面校验 `audit:view` |
| `about` | `/about` | 关于 | 无入口权限 |
| `profile` | `/profile` | 个人中心（头像下拉进入，不在左侧菜单） | 无入口权限 |
| — | `/403` `/404` `/500` | 异常页（公共独立布局，不进菜单） | 无（独立兜底页） |
| — | `/login` `/register` `/forgot-password` `/register-success` | 游客认证页（Guest shell，不进菜单） | 无（游客路由） |

React 通过 `ProtectedRoute` / `GuestRoute` / `PermissionRoute` 和 `react-router-dom` 管路由；Vue 通过 `vue-router`、`ProtectedShell`、`GuestShell` 与路由 meta `requiresPermission` 守卫管理。业务页 path / permission 来自 schema 记录（`home` 仍不把 `dashboard:view` 写成路由守卫，以免权限接口失败时仪表盘进不去）。未知路径统一重定向 `/404`；已登录但缺少入口权限（`/users` 需 `user:view`、`/roles` 需 `role:view`、`/menus` 需 `menu:view`、`/files` 需 `media:view`）重定向 `/403`，权限加载完成前守卫保持加载态避免误判。带有效会话（token 非空）打开游客页时也先等权限加载完成，再决定跳回原页还是显示表单：Vue 守卫 `await permission.load`，React `GuestRoute` 记住进入地址时的会话 token，权限未加载完成且未失败时显示「加载中...」，登录成功流程里会话是后来写入的，表单保持不动。Vue 的 `App.vue` 在首次导航完成前也显示「加载中...」。刷新后都从 `SESSION_KEY` 读取会话并加载权限；MockApi 演示账号 `demo` 为只读权限（无 `user:view`/`role:view`/`menu:view`/`media:view`），用于演示 403 场景。项目详情与审批详情都是动态参数路由：双端参数名均为 `id`（React `useParams().id`，Vue `useRoute().params.id`）；未知 id 渲染页内空态，不跳出 Shell。审批详情高亮侧栏 `approvals`。

## 视觉与布局规则

- 主色、背景、文本、边框、阴影优先使用 Tigercat token：`--tiger-primary`、`--tiger-bg-page`、`--tiger-bg-card`、`--tiger-bg-hover`、`--tiger-text`、`--tiger-text-secondary`、`--tiger-border`。
- 页面分三层，写在双端全局 CSS 的 `:root` / `.dark`：页面底 `--tiger-bg-page`（浅 `#f1f5f9`，暗 `#0b1220`）、卡片 `--tiger-bg-card`（浅 `#ffffff`，暗 `#172033`）、次级底 `--tiger-bg-hover`（浅 `#f8fafc`，暗 `#243044`）。这三个是 Admin 的别名，预设里没有，所以普通声明即可生效。暗色越高的层越亮。Tigercat `Content` 自带 `surface-muted` 底，由 `#main-content-scroll` 改为 `--tiger-bg-page`。
- 主内容区的默认卡片（`.tiger-card-variant-default`）统一带 `--p2-card-shadow`，卡片里的卡片不带；`hoverable` 卡片悬停时仍换成组件的大阴影并上移。悬停底统一用 `--p2-hover-fill`（文字色的 6%，暗色 8%），侧栏项、顶栏图标按钮、账号触发器、未激活页签和可点列表行共用，必须弱于选中态的主色浅底。
- 描边按钮（`outline` 与危险描边）由全局规则改为 1px 边。同一区域重复出现的次要动作（行内编辑、刷新、查看、详情）用 `variant="ghost"`，必要时加 `size="sm"`；`DataExport` 的导出按钮没有变体属性，保持描边。
- 结构分隔线和容器外框使用 `--tiger-border` 的 30% 混色；输入控件（含只读输入框）仍保留上游默认边界。上游用全强度边框画的结构外框由全局 CSS 收成 30%：Alert（改为各自语义色的 30%）、ActivityFeed 条目、Calendar 外框、编辑器工具栏底边、工单 Splitter 分隔条、任务看板的列与卡片、审批详情壳、通知中心验证卡，以及工单列表项和日历日程行。Menu 的选中背景由共享 Core 样式负责，不通过全局 token 降低全部控件的对比度；侧栏只在 `#main-sidebar` 下把展开态的菜单项改成左右各收 8px 的圆角条、14px 字号、40px 最小行高，折叠后弹出的子菜单保持组件默认。
- 页面级辅助类可复用 `p2-text-primary`、`p2-muted-panel`、`p2-icon-chip`、`p2-action-tile`、`p2-checkbox-row`、`p2-modal-scroll`。`p2-action-tile` 是卡片内的次级底色块，静止无描边，悬停才出现主色边和浅主色底。静态指标和页头不添加放大、旋转、浮起或无限闪烁动画。
- 双端全局 CSS（React `src/index.css`、Vue `src/style.css`）除 `@source` 一行外必须逐字相同。覆盖 Tigercat 默认外观的规则集中在文件后半部分，按 Shell、数据页、系统管理页、协作页分段。要压过组件自带工具类的规则写在 `@layer` 之外：层外规则优先于 `utilities` 层，不需要 `!important`；写进 `@layer components` 的规则无论特异性多高都会输给工具类。视觉覆盖里唯一的 `!important` 是 ActivityFeed 的时间线锚点变量，因为组件把它写成行内样式。对应的上游缺口见 [上游组件需求](tigercat-upstream-requirements.md) 第 3 节，上游落地后删除覆盖。
- 页面第一块通常使用本地 `PageHeader`（`src/components/PageHeader`，官方 `PageHeader` 的薄包装，调用面是 `title` / `subtitle` / `icon` / `tags`，另有可选的 `extra`（Vue `#extra`）放页面主操作：`sm` 起与标题同行靠右，更窄时单独一行；用户页和角色页用它放导出与新增）：40px 图标芯片与标题同排，说明在下方，h1 只包含标题；移动标题 20px，`sm` 起 24px。说明映射到官方 `subTitle`（Vue `:sub-title`）。右侧标签只在 `sm` 以上显示，页头容器不裁切标签；`tags` 使用 `{ label, variant }`，`variant` 取 Tigercat `Tag` 支持的 `default` / `primary` / `success` / `warning` / `danger` / `info`。业务页继续写 `import PageHeader from '../components/PageHeader'`（React 具名导入保持现有风格）。
- `Tag` 只使用 `variant` 表达状态，不使用 `color`；历史颜色名映射为 `green -> success`、`red/rose -> danger`、`orange -> warning`、`blue -> primary`、`gray -> default`、`purple -> info`。
- `Button` 不使用 `color`：主色用 `variant`（`primary` / `secondary` / `outline` / `ghost` / `link`，默认 `primary`），危险/删除操作改用布尔属性 `danger`（与 `variant` 叠加，如 `variant="ghost" danger`）。
- 指标区使用 `MetricGrid` + `MetricCard`。四列组在移动端显示两列、`lg` 起四列；三列组在移动端单列、`sm` 起三列。装饰图标在移动端隐藏，数值按 `value ?? badge` 独立显示，未读数字不会随图标消失。
- 卡片内含 `Progress` 等自定义内容的指标也可以只用 `MetricGrid columns={4}`（Vue `:columns="4"`）排布卡片。整行筛选的 `Segmented` 在 `sm` 以下用 `size="sm"`，`sm` 起恢复默认尺寸：页面用 `window.matchMedia('(max-width: 639px)')` 初始化并在组件卸载时移除 `change` 监听。Gallery 相册切换与 Reports 时间范围按此规则在 375px 下完整显示标签。
- `sm` 以下两列排布的指标卡，数值行字号降一档。Analytics 的 KPI 在 `Statistic` 根节点透传 `max-sm:[&>div:last-child]:text-xl`（React 用 `className`，Vue 用 `class`），640px 以下数值行为 20px，`sm` 起没有任何覆盖，恢复组件默认字号。换行行为保持组件默认，更长的数值在卡片内换行。不要只加 `whitespace-nowrap` 硬撑默认字号，也不要为此改 `MetricGrid`、`Statistic` 的默认类名。
- 页面操作说明使用 `PageActionPanel`，提示或说明用 `MutedPanel`，图表无数据用 `ChartEmptyState`。`PageActionPanel` 默认在 `lg` 让说明与操作同排；多组动作或整行筛选使用 `stacked`，由实际操作区分组并负责窄屏换行。
- 弹层内容长时使用 `p2-modal-scroll`，确认类操作优先用 Tigercat `Modal`、`Popconfirm`、`Message`。
- 日期 / 时间 / 树选择层一次 Escape 后隐藏并恢复原触发输入或同一输入控件中的按钮；嵌套 Drawer 保留父层。验收同时看可见状态、aria-expanded 与 activeElement，不接受焦点落到 BODY。
- 日历页「新建事件」Drawer 双端分别通过 `initialFocus` / `initial-focus` 聚焦日程标题。Tigercat React 3.0.3 在对话框 DOM 挂载后解析选择器，首次与再次打开均生效，React 不再使用 `requestAnimationFrame` 手动聚焦。`e2e/overlay-focus.spec.ts` 的 `/calendar` 用例验证首次与再次打开时标题获焦、Esc 关闭和焦点恢复。
- Switch 必须由 FormItem 标签关联，或提供与可见标题一致的 aria-label；任务列表名称包含任务名。不要把旁边的独立 Text 当作已经关联的标签。
- 仪表盘统计加载失败时，「重试统计」位于错误提示与公告之间。趋势卡正文先放标题和范围选择器，低于 640px 时上下排列，其余宽度同排。用户状态饼图高 192px，宽度使用组件默认值。趋势图低于 640px 使用 xTicks=3，桌面保留原密度；刻度减少只影响显示，不裁掉数据或导出内容。
- 表格工具栏、批量操作、列开关和导出字段必须保证移动端可换行、不遮挡、不溢出。
- 工单详情标题组在低于 `lg` 时占整行并允许换行，状态标签与标题相邻；操作区另起一行，保留既有吸底操作栏。
- 数据导入在低于 640px 时使用 `FormWizard orientation="vertical"`，其余尺寸使用横向步骤；沿用组件 API，视口监听随卸载清理。
- `ActivityFeed` 在低于 `sm` 时将时间排在标题下方；标题与标签允许换行。监控、审计和日历直接消费上游共享布局。
- Performance 移动日志按既有 48px 虚拟行高排两行：级别和时间在上，消息在下；不靠行内容撑高虚拟列表。
- `WorkflowDesigner` 摘要标题和类型标签允许换行，长标题不挤压标签；画布宽度不足时仍在自身容器内横向滚动。
- 暗色模式通过根节点 `.dark` 和 Tigercat token 生效，`dark:` 工具类同样按这个类生效（见「技术基线」的插件 dark 变体），不在页面内写孤立深色配色。
- 多标签条固定 48px 高，在当前标签、打开列表或容器宽度变化后，将 `[data-active="true"]` 用 `scrollIntoView({ block: 'nearest', inline: 'nearest' })` 滚入可见区域；ResizeObserver 随组件卸载清理。Tabs 溢出菜单文案读取 `locale.tabs.moreTabs`，由 `appLocale` 中的官方 `zhCN` 提供「更多」；单个实例可用 `labels.moreTabs` 覆盖。
- 个人中心头像角标明确 `standalone={false}` / `:standalone="false"`，让 Avatar 作为 Badge 子内容显示。项目卡片本身承接点击与键盘导航，页脚仅显示「查看详情 →」，避免在可操作卡片内部嵌套 Button；Upload 已有按钮触发器时，其子内容也只放文本/图标。

## 组件选择矩阵

| 页面/区域 | 主要 Tigercat 组件 | 关键交互 |
| --------- | ------------------ | -------- |
| Shell | `Layout`、`Content`、`Header`、`Footer`、`Sidebar`、`Drawer`、`Menu`、`Breadcrumb`、`Dropdown`、`Avatar`、`Tag`、`Statistic`、`NumberKeyboard`、`Watermark`、`ColorSwatch`、`Segmented`、`Switch`、`LoadingBar`、`LoadingBarContainer`、`Icon` | 折叠菜单、展开态菜单搜索、移动抽屉、主题切换、账号菜单、内容区全屏、页脚版权条、多标签条（打开/关闭当前·其他·全部、sessionStorage 恢复）、锁屏全屏遮罩（头像下拉锁定，demo PIN 解锁）、全局内容水印（`/settings` 开关，用户名 + 日期）、主题配置抽屉（外观 / 主色 / 紧凑密度，接 `utils/theme.ts`）、受保护路由切换顶部 LoadingBar（落地或失败后消失） |
| Shell 全局挂件 | `Spotlight`、`Tour`、`FloatButton`/`FloatButtonGroup`、`BackTop`、`Badge`、`Popover`、`Drawer`、`ChatWindow`、`Notification` | 命令面板 ⌘K、首登引导、右下快捷动作/回到顶部、消息铃铛（toast 用 `actions` 渲染一个「查看」动作）、在线客服坞（`ChatDock` 发送仍走 `POST /api/chat/messages`，已登录时连 `/hubs/chat` 收完整列表 fan-out；Mock/无 WS 时只 REST。不要把 hub 事件当成 `Message` toast） |
| 登录/注册 | `Card`、`Form`、`FormItem`、`Input`、`Button`、`Message` | 官方 rules 校验、首个无效字段焦点、Enter 提交、防重复提交、失败重试、离页取消请求与安全返回 |
| 仪表盘 | `Alert`、`Card`、`Text`、`Tag`、`Select`、`Statistic`、`Loading`、`Empty`、`LineChart`、`BarChart`、`PieChart`、`Marquee`、`DataExport`、`Row`/`Col` | 概览与趋势独立请求、取消旧请求、错误重试、图表空状态、按权限快捷跳转（用户 / 角色 / 系统设置 / 日志分别按目标页数据接口的 `user:view` / `role:view` / `setting:view` / `audit:view` 过滤）、统计区上方公告示例跑马灯（文档流，不遮挡指标卡片）、概览区按 `trendDays` 导出当前统计与趋势（`GET /api/export/overview` Blob，不用页面 JSON.stringify）、系统信息栅格 |
| 用户管理 | `DataTableWithToolbar`、`Avatar`、`Button`、`ContextMenu`、`Input`、`Modal`、`Form`、`Select`、`Tag`、`Checkbox`、`CropUpload` | 服务端分页搜索、排序、列显隐、按账号保存命名筛选视图、批量状态失败保留确认与选择、头像裁剪（`accept` 限 PNG、JPEG、GIF、WebP、SVG，提示列出这五种格式与 2 MB 上限）、角色选择、窄屏卡片模式（勾选行后才显示批量动作）、行右键菜单（编辑 / 启停 / 删除，权限不足隐藏或禁用）、页头 `extra` 里的 `导出` / `新增用户` 按钮 |
| 角色管理 | `DataTableWithToolbar`、`Tree`、`Checkbox`、`Modal`、`Popconfirm`、`Select`、`Tag` | 权限树、角色用户配置、导出字段、删除确认、窄屏卡片模式、页头 `extra` 里的 `导出` / `新增角色` 按钮 |
| 菜单管理 | `Tree`、`Menu`、`Card`、`Modal`、`Form`、`Select`、`Switch`、`Popconfirm`、`Empty` | schema 树 CRUD（`/api/menus/schema` + `/api/menus/nodes`）、按角色 `filterMenuByPermission` 预览、`schemaToRouteRecords` 计数；schema 读取失败隐藏菜单树并提供重试，切换角色取消旧请求，失败可重试且不显示成功预览。不要自写第二套菜单渲染 |
| 按钮权限 | `Button`、`Card`、`Tag`、`Text` | `/permission-demo` 演示按钮级隐藏：React `PermissionGuard`（含 fallback / `mode="any"|"all"`），Vue `v-permission` / `v-permission.any` 与 `usePermission` fallback。点击只 toast |
| 系统设置 | `Card`、`Input`、`InputNumber`、`ColorPicker`、`Segmented`、`Switch`、`Modal`、`Collapse`/`CollapsePanel`、`Skeleton` | 分组设置（Collapse 手风琴，默认全部展开）、加载骨架与失败重试、原生文件选择与可取消 Logo 上传、草稿 / 已保存值、保存确认与失败重试、恢复默认值仅改草稿、全局内容水印开关（`theme.watermark` 是独立渲染的本机开关，不是服务端设置项，不在 `SETTING_CONTROLS` 里，本机立即生效）。ColorPicker 触发器/面板文案走 `appText.colorPicker`（「选择颜色」等），不要包一层假文案 |
| 文件管理 | `FileManager`、`SplitButton`、`ContextMenu`、`Button`、`Select`、`Tag`、`Modal`、`Message` | 上传（`SplitButton` 主按钮上传、菜单选择文件）、类型筛选、选择、普通删除、强制删除、文件行右键菜单（预览 / 打开 / 删除，删除仍走确认与 `media:delete`） |
| 通知中心 | `NotificationCenter`、`Badge`、`Statistic`、`Card`、`Button`、`notification` | 全局共享通知与已读状态；列表加载前 100 条，统计标明范围及服务端 total；已读/批量写需 `notification:edit`，成功后更新视图，失败明确提示可重试，批量已读的成功提示用响应里的 `message`（「已标记 N 条通知为已读」）；站内跳转复用目标页 `taskId` / `eventId` 定位；创建/广播 `POST /api/notifications`（`notification:create`）使用自定义 Modal 页脚，失败留草稿、提交中禁止关闭。铃铛点单条时 `notification.*({ actions, onCardClick })`，「查看」动作与卡片非交互区域都进入 `/notifications` 并关闭 toast。未读圆点静止，只保留未读总数徽标一处脉冲：`index.css` / `style.css` 关掉 `[data-tiger-notification-center] span[aria-hidden="true"].animate-pulse` 的动画，`prefers-reduced-motion: reduce` 下通知中心的脉冲全部停止 |
| 我的工作台 | `Card`、`Button`、`Text`、语义化列表 / 链接 | 四块独立加载 / 空态 / 重试，真实权限与身份范围；详见 [我的工作台](#我的工作台) |
| 任务面板 | `TaskBoard`、`Statistic`、`Card`、`Input`、`Tag`、`Modal`、`notification` | 拖拽流转、WIP 限制、详情、完成确认 |
| 审计日志 | `Tabs`/`TabPane`、`Pagination`、`ActivityFeed`、`Timeline`、`Input`、`Select`、`Statistic`、`Empty`、`Modal`、`DataExport`、`CheckboxGroup`、`Code` | 自动筛选、服务端分页与越界恢复、活动分组视图与事件时间线用 `Tabs` 切换且只挂载当前页签、`eventId` 独立定位及失败重试、JSON 预览（`Code copyable`，不要手写 `<pre>`）、`DataExport` 导出 csv/json/xlsx（带当前筛选与字段勾选，`GET /api/audit-logs/export` Blob，权限 `audit:export`）、保留清理 |
| 个人中心 | `Tabs`/`TabPane`、`Descriptions`、`Avatar`、`Badge`、`Statistic`、`Rate`、`Signature`、`InputOTP`、`MaskInput`、`ColorSwatch`、`Radio`/`RadioGroup`、`Slider`、`DatePicker`、`TimePicker`、`Textarea`、`Switch`、`Divider`、`Space`、`Timeline`、`List`、`Row`/`Col`、`Icon` | 会话资料只读视图、明确标注的示例统计；2FA 状态读取 / 重试、确认启用 / 取消 / 关闭；手机号、签名、偏好与设备历史明确为演示 |
| 数据分析 | `Segmented`、`DatePicker`、`ButtonGroup`、`Statistic`、`Progress`、`Skeleton`、`Tabs`/`TabPane`、`AreaChart`、`PieChart`（环形用 `innerRadiusRatio`）、`FunnelChart`、`GaugeChart`、`HeatmapChart`、`RadarChart`、`ScatterChart`、`TreeMapChart`、`SunburstChart`、`OrgChart`、`ChartCanvas`/`ChartAxis`/`ChartGrid`/`ChartSeries`/`ChartLegend`/`ChartTooltip`、`Table`、`Pagination` | 明示示例数据；预设和自定义区间联动示例规模、KPI 进度、核心趋势直出、其余图表按主题 Tabs 收纳且只挂载当前页签、组织分布、图表基元自定义、明细分页与窄屏 Card；系统统计报表入口 |
| 实时监控 | `Segmented`、`Statistic`、`GaugeChart`、`AreaChart`、`LineChart`、`ActivityFeed`、`Progress`、`Tag`、`Badge` | 优先 SignalR `/hubs/monitor` 按 2s / 3s / 5s（默认 3s）推送同一份 snapshot JSON；暂停后停止推送；连接失败或 Mock 演示回退轮询 `GET /api/monitor/snapshot`；状态标签：已暂停 `warning`，连接失败 `danger`（轮询快照失败，或 SignalR 重连后重新订阅失败），其余 `success`；CPU/内存/磁盘水位、QPS/延迟滚动窗口、节点状态、事件流封顶 |
| 项目列表 | `Card`、`Statistic`、`Tag`、`Avatar`/`AvatarGroup`、`Progress`、`Input`、`Segmented`、`Pagination`、`Empty`、`Row`/`Col` | 卡片网格（`Row`/`Col` 响应式 span）、名称/负责人/编号搜索、状态分段筛选（规划中/进行中/已暂停/已完成）、分页、点击卡片或「查看详情」进入 `/projects/:id`；列表筛选/分页接 `GET /api/projects` |
| 项目详情 | `Descriptions`、`Steps`/`StepsItem`、`Tabs`/`TabPane`、`Anchor`/`AnchorLink`、`Timeline`、`CommentThread`、`Empty`、`Progress`、`Avatar`/`AvatarGroup` | 动态路由 `:id`、概览/成员/动态；Anchor 点击取消默认导航后切 Tab，`getCurrentAnchor` 同步目录状态，保留链接焦点与路由，不用 key 重建。未知 id 空态仍保持列表菜单高亮；详情接 `GET /api/projects/{id}`，讨论接 `GET /api/comments?targetType=project` |
| 工单中心 | `Splitter`、`Resizable`、`Steps`/`StepsItem`、`WorkflowTimeline`/`WorkflowActionBar`、`ChatWindow`、`CommentThread`、`Mentions`、`Descriptions`、`Rate`、`Badge`、`Tag`、`Popover`、`Drawer`、`Textarea`、`RadioGroup`/`Radio`、`Input`、`Divider` | 宽屏主从 Splitter 左右 28% / 72%，详情内滚与操作钉底；窄屏列表 / 详情顺序排列，随主区滚动，Descriptions 使用 vertical 布局，操作条保持源码顺序、粘在主区底部并换行。辅助卡片纵向排列，时间按词换行。宽屏对话区 `Resizable` 竖向调高，ChatWindow 填满并内部滚动，`textarea` `resize-none` 避免与底手柄冲突；窄屏去掉 Resizable，对话窗口保留 280px 高度，详情正文不再套固定高度滚动区。工单生命周期、展示用审批时间线（步骤由工单状态派生）、对话、内部 @ 协作、附件未接入说明、关闭确认、新建工单；列表/详情/关闭/对话接 `/api/tickets`，内部备注接 `/api/comments?targetType=ticket`。列表每页 50 条，`?ticket=ID` 独立读取详情，不依赖当前筛选；切换目标取消旧读取并清空旧详情，404 / 403 / 临时故障页内反馈。备注独立加载与重试，读取期间禁添加，写入期间 ChatWindow / Mentions 禁编辑；新建及关闭提交锁定并保留失败草稿；新建预检按实际提交的值计长（标题 trim 后 1–120 字，描述 trim 后不超过 2000 字），与服务端一致。关闭确认绑定打开时的工单，切换路由目标会作废旧确认。ActionBar 同意/驳回写回工单状态，转交/评论写回一条对话（不改状态），转交接入选人并记录实际意见，驳回意见追加到对话，撤销禁用；状态筛选选中文字使用主色前景 token；完整待办实例见审批中心。窄屏覆盖见 `e2e/viewport-a11y.spec.ts` |
| 审批中心 | `DataTableWithToolbar`、`Segmented`、`WorkflowDetailShell`、`Tabs`/`TabPane`、`WorkflowViewer`、`WorkflowTimeline`/`WorkflowActionBar`、`AssigneePicker`、`Modal`、`SchemaForm`、`Tag` | 四条列表车道、演示身份 switcher、发起审批。详情：`WorkflowDetailShell`（字段权限 SchemaForm + 默认「审批进度」Timeline / 「流程结构」Viewer + sticky 全量 ActionBar）。发起弹层用 `SchemaForm`（`showActions={false}`，页脚提交调 `validate()`）。同意/拒绝/转交/加签/退回/撤回/评论写回 `/api/approvals/{id}/actions`；同一份 `steps`，不要第二套 Timeline。无 BPM。详情窄屏单列 `min-w-0`，底栏 wrap 不横向溢出（`e2e/viewport-a11y.spec.ts` `@mobile`） |
| 流程设计 | `WorkflowDesigner`、`WorkflowViewer`、`Card`、`Button`、`Alert` | `/workflow-designer` 使用摘要卡画布和右侧 Inspector 四 Tab（审批人 / 操作按钮 / 表单权限 / 高级；标题/类型在面板顶部）。传发起 `schema` 给字段权限矩阵。保存/发布前 `validateWorkflowDesigner`，阻塞项进 Alert + Message。页面按钮和画布内发布共用同一保存逻辑。默认种子是请假/采购：条件分支 + 会签 + 抄送，金额在发起与财务节点可编。会签人写 `actors[]` / `approverPolicy`，不要把人名做成 `children`。预览 Viewer 绑定同一份 `steps`。不写回引擎，不是 BPMN。`min-w-0` + 横向滚 |
| 团队日历 | `Calendar`、`Countdown`、`Statistic`、`Badge`、`Popover`、`Tag`、`List`、`Drawer`、`DatePicker`、`TimePicker`、`RadioGroup`/`Radio`、`Input` | 月视图 `events` + React `dateCellRender` / Vue `#dateCell` 在格子内标色点和数量；点击日期看右侧当日详情与即将到来列表、新建事件。不要自绘第二套格内事件层。可见月与即将到来接 `GET /api/calendar/events`，Drawer 创建接 `POST /api/calendar/events`；无即将到来事件时显示空值，不生成演示倒计时 |
| 内容编辑 | `Segmented`、`RichTextEditor`、`MarkdownEditor`、`CodeEditor`、`Watermark`、`Switch`、`Space`、`TreeSelect`、`Cascader`、`TagsInput`、`Mentions`、`Result`、`Tag`、`AutoComplete` | 编辑器三态切换、标题 `AutoComplete`（`allowFreeInput`，可输入未列出的标题）、草稿水印、分类树/栏目级联、`TagsInput` 多标签、@ 协作者、附件上传、立即发布开关、发布成功结果页；挂载加载种子文章 `a1`，保存草稿 / 发布接 `PUT /api/content/articles/{id}`，刷新后从接口恢复。附件通过原生文件选择调用媒体 API 上传，或分页选择已有媒体，并随文章保存为引用；失败队列可重试、移除可取消，迟到响应不追加附件。协作者备注仍为本页参考。加载失败禁保存，保存期间锁定编辑；立即发布关闭时执行保存草稿。工具条「加粗 / 斜体」等走 `appText.richTextEditor` / `markdownEditor`，不要自绘一套工具条 |
| 媒体图库 | `Carousel`、`ImageGroup`、`Image`、`ImagePreview`、`ImageAnnotation`、`ImageCropper`、`Masonry`、`AspectRatio`、`ImageCompare`、`Segmented`、`Skeleton`、`Empty`、`Tag`、`Drawer` | 精选轮播、相册切换、瀑布流网格（封面用 `Image lazy` 与静态占位）、固定比例封面、版本前后对比、网格灯箱预览、大图查看（缩放/旋转/导航）、矩形/椭圆/多边形/自由画笔标注、16:9 裁剪。保留示例相册，新增真实“已保存”相册与服务端分页；标注按媒体 ID 保存和恢复，裁剪上传 `CropResult.blob`、解码验证实际尺寸，失败保留抽屉与草稿。刷新骨架屏、加载失败重试、空相册空态 |
| 定时任务 | `CronEditor`、`InputNumber`（`controlsPosition="both"`）、`InputGroup`/`InputGroupAddon`、`NumberKeyboard`、`Gantt`、`Switch`、`Progress`、`Steps`/`StepsItem`、`Badge`、`Tag`、`Drawer`、原生 `Table` | 任务配置新建 / 编辑 / 启停接 `/api/jobs`；Cron、并发数校验，超时与批量条数保留展示字符串契约；状态、进度、运行阶段与 Gantt 窗口均明确标为示例，无真实执行器 |
| 数据导入 | `FormWizard`、原生文件选择、`Select`、`Table`、`Progress`、`Alert` | `/import` 三步：读取真实 UTF-8 CSV → 映射用户名 / 密码 / 可选字段 → API 校验预览并创建任务；`/import/:id` 展示真实进度、逐行结果与失败行下载。菜单、路由与 API 均要求 `user:create`。最近任务 ID 存 sessionStorage，结果页直访和刷新恢复；契约见 [用户 CSV 导入](api/import.md) |
| 大数据演示 | `VirtualList`、`VirtualTable`、`useDrag`、`TaskBoard`、`Tabs`/`TabPane`、`Tag`、`Card` | 万级日志流虚拟滚动、万行多列表格（stickyHeader + 固定行高）、`useDrag` 自由排序、泳道看板（`TaskBoard` 泳道，区别于任务面板那套后端任务流）；键盘移动卡片后恢复到该卡片的焦点；数据页面内生成 |
| 帮助中心 | `Input`、`Button`、`Anchor`/`AnchorLink`、`ScrollSpy`、`Affix`、`Collapse`/`CollapsePanel`、`Code`、`Kbd`、`Link`、`ScrollArea`、`Highlight`、`Card` | 本地 15 篇使用指南按标题 / 摘要搜索，每批显示 5 篇；搜索重置批次，提供无结果与清空搜索。文章指向现有路由，入口沿用权限判断。章节锚点绑定 `#main-content-scroll`，FAQ 答案用 `ScrollArea maxHeight=240`；Code 自带复制成功 / 失败反馈。反馈按钮明确为演示。 |
| 报表打印 | `PrintLayout`、`Watermark`、`Segmented`、原生表格、`DataExport` | 当前系统概览 + UTC 用户创建趋势；近 1 / 7 / 30 / 90 天切换、刷新与重试；固定 A4 白纸、表头跨页重复；调用 `PrintLayoutInstance.print()` 隔离 Shell；CSV / JSON / XLSX 均走 `GET /api/export/overview` |
| 异常页 | `Result`、`Countdown`、`Button`、`Empty` | 403/404/500 独立居中布局、返回首页/上一页、404 倒计时自动回首页；路由复用时重置倒计时并重新判断历史；无权限路由重定向 `/403` |
| 嵌入页 | `Alert`、`Button`、`Empty`、原生 `iframe` | 安全地址检查、加载提示、15s 等待提示、重载 / 新窗口恢复、空地址提示；保留 sandbox 与 no-referrer |
| 登录流程增强 | `Steps`、`Input`、`MaskInput`、`InputOTP`、`Countdown`、`Alert`、`Result`、`Button` | 忘记密码填写验证信息 → 新密码 → 完成，验证码随最终请求校验；账号两步验证通过才写会话，60s 后重新请求登录获取 challenge；注册结果页手动 / 倒计时回登录并保留原目标 |
| 关于 | `Alert`、`Card`、`Text`、`Tag`、`Button`、`CopyButton`、`NavigationMenu`/`NavigationMenuList`/`NavigationMenuItem`/`NavigationMenuLink` | API 服务版本原样取 `/api/info`，UI 包版本由 Vite 读取实际安装的框架包 `package.json`，注入 `VITE_TIGERCAT_UI_VERSION`，关于页、复制文本、页脚和流程设计徽标共用该值；关闭错误提示保留连接失败状态，重新连接期间禁重复操作、离页取消请求。CopyButton 复制当前服务信息并保留成功 / 失败反馈。分区菜单命名为「关于分区」，三个链接直接定位服务信息 / 特性 / 技术栈；ArrowLeft / ArrowRight / Home / End 切换焦点，Enter 定位后保留链接焦点与 hash 路由。 |

项目、任务与日历的业务类型集中在双端 `src/utils/types.ts`。项目筛选与分页保存在 URL，详情返回保留 query 并恢复原卡片焦点；详情与讨论独立加载，区分 404、权限和临时故障。列表与统计分别重试，头像文字按 API 背景色选择高对比的黑色或白色。项目状态 `Segmented` 使用 `size="sm"`，在 375px 下完整显示五个标签，并以「项目状态」命名。项目总数取服务端 `total`，状态数量与进度均值标明前 200 条样本范围，剩余天数按本机当天的日历日计算。

任务面板从 `utils/lazyTigercat` 懒加载 `TaskBoard`；列表只取当前筛选前 200 条，显示服务端总数及统计 / WIP 的范围。`task:view` 控制读取，`task:create` 控制新增，`task:edit` 控制流转与完成；写入期间禁用五个筛选控件，防止旧筛选请求覆盖新条件。Vue 添加卡片事件也按权限与忙碌状态绑定，避免仅传监听器就显示新增按钮。跨列状态写入后端，同列卡片排序与列顺序仅是当前视图的临时排列。跨列写入后的刷新保留现有列，并按卡片 ID 恢复焦点。详情独立按 `taskId` 查询，切换目标取消旧请求并清旧数据；完成弹层使用自定义 footer，失败保持打开，关闭后恢复触发器焦点。Vue 弹层退出期间仍可能渲染 Text 插槽，插槽读取可空详情时需使用可选链，避免关闭时读取已清空对象。负责人是字符串包含匹配，现有模型没有可信的联系人 ID 映射，因此保留 Input，不强接 `AssigneePicker`。五个泳道的标题、说明和 WIP 上限来自双端 `utils/task-board.ts`；`TaskBoard` 列头的说明列最宽 120px、字号 12px，说明不超过 10 个全角字符才能完整显示（现有文案最长 8 个）。

日历默认打开当天，分别跟踪可见面板、所选日期和月 / 年视图；面板移焦或翻月不提前修改所选日期，查询覆盖实际 42 格（含相邻月日期）及今天起 90 天。事件详情以可聚焦按钮点击打开 Popover。共享日程不含 owner / timezone，按填写日期时间显示；倒计时按浏览器时区计算，本机不存在的时间不参与倒计时并保留原始展示与提示，时钟每分钟刷新今日和即将到来。创建使用原生 form 提交及 `Button type="submit"`，控件已有 `aria-invalid` 草稿错误时直接拒绝提交并聚焦该控件，同时检查标题、有效日期、同一天内结束晚于开始和地点长度；错误保留草稿，提交中防重复与关闭，取消不写入。Drawer 打开聚焦标题，DatePicker / TimePicker 的 Esc 先关闭子浮层，抽屉关闭恢复触发按钮；两个时间输入及类型单选组均有对应可访问名称。

组件一律使用 PascalCase 子路径导入，不要从包根 barrel 拉组件（会拖进 `vendor-ui`）：

```ts
import { Button } from '@expcat/tigercat-react/Button';
import { Layout } from '@expcat/tigercat-react/Layout';
import { Content } from '@expcat/tigercat-react/Content';
import { TaskBoard } from '@expcat/tigercat-react/TaskBoard';
import { NotificationCenter } from '@expcat/tigercat-react/NotificationCenter';
import { FileManager } from '@expcat/tigercat-react/FileManager';
import { ActivityFeed } from '@expcat/tigercat-react/ActivityFeed';
import { Timeline } from '@expcat/tigercat-react/Timeline';
import { WorkflowTimeline } from '@expcat/tigercat-react/WorkflowTimeline';
import { WorkflowViewer } from '@expcat/tigercat-react/WorkflowViewer';
import { WorkflowDesigner } from '@expcat/tigercat-react/WorkflowDesigner';
import { SchemaForm } from '@expcat/tigercat-react/SchemaForm';
import { Upload } from '@expcat/tigercat-react/Upload';
import { CropUpload } from '@expcat/tigercat-react/CropUpload';
import { ColorPicker } from '@expcat/tigercat-react/ColorPicker';
import { VirtualList } from '@expcat/tigercat-react/VirtualList';
import { VirtualTable } from '@expcat/tigercat-react/VirtualTable';
import { useDrag } from '@expcat/tigercat-react/useDrag';
import { Message } from '@expcat/tigercat-react/Message';
import { FullscreenButton } from '@expcat/tigercat-react/FullscreenButton';
import { notification } from '@expcat/tigercat-react/notification';
import { LoadingBar } from '@expcat/tigercat-react/LoadingBar';
import { LoadingBarContainer } from '@expcat/tigercat-react/LoadingBarContainer';
import { ContextMenu, ContextMenuItem, ContextMenuMenu, ContextMenuSub } from '@expcat/tigercat-react/ContextMenu';
import { SplitButton } from '@expcat/tigercat-react/SplitButton';
import { NavigationMenu } from '@expcat/tigercat-react/NavigationMenu';
import { PageHeader } from '@expcat/tigercat-react/PageHeader';
import { Kbd } from '@expcat/tigercat-react/Kbd';
import { Masonry } from '@expcat/tigercat-react/Masonry';
import { AspectRatio } from '@expcat/tigercat-react/AspectRatio';
import { ImageCompare } from '@expcat/tigercat-react/ImageCompare';
import { ScrollArea } from '@expcat/tigercat-react/ScrollArea';
import { Highlight } from '@expcat/tigercat-react/Highlight';
import { AutoComplete } from '@expcat/tigercat-react/AutoComplete';
import { Footer } from '@expcat/tigercat-react/Footer';
import { Icon } from '@expcat/tigercat-react/Icon';
import { Row } from '@expcat/tigercat-react/Row';
import { Col } from '@expcat/tigercat-react/Col';
import { Skeleton } from '@expcat/tigercat-react/Skeleton';
import { Marquee } from '@expcat/tigercat-react/Marquee';
import { DataExport } from '@expcat/tigercat-react/DataExport';
import { CheckboxGroup } from '@expcat/tigercat-react/CheckboxGroup';
import { Checkbox } from '@expcat/tigercat-react/Checkbox';
```

Vue 端将包名替换为 `@expcat/tigercat-vue/...`。拖拽演示走 hook 子路径 `/useDrag`：React 用 `getDragItemProps`，Vue 用 `getDragItemAttrs`（上游另有 `/Drag` render-prop 组件，本项目未使用）。命令式 `notification` 已公开小写子路径 `/notification`，两端一律从该子路径导入，避免包根 barrel 把无关重组件带入 Shell。`Message` 用 `/Message`。

同文件族可从父路径一起导入（`Dropdown`/`DropdownMenu`/`DropdownItem`、`Menu`/`MenuItem`/`SubMenu`、`Tabs`/`TabPane`、`Steps`/`StepsItem`、`ContextMenu*`、`NavigationMenu*`、`WorkflowTimeline`/`WorkflowActionBar`）。`WorkflowViewer` 是独立入口 `@expcat/tigercat-react/WorkflowViewer`，`WorkflowDesigner` 是 `@expcat/tigercat-react/WorkflowDesigner`，`SchemaForm` 是 `@expcat/tigercat-react/SchemaForm`（Vue 换包名）。`FormItem`、`AvatarGroup`、`RadioGroup` 是独立入口，不要从 `Form`/`Avatar`/`Radio` 再导出。

页面已按路由 `lazy` / `() => import(...)` 拆包。图表、编辑器、裁剪/标注、Gantt、任务面板的 TaskBoard 再按交互边界懒加载：双端从 `src/utils/lazyTigercat` 引入（React `lazy` + `Suspense`，Vue `defineAsyncComponent`）。仪表盘 / 监控 / 数据分析懒加载图表；内容页只加载当前编辑器；图库裁剪/标注在抽屉打开后加载；用户头像 `CropUpload` 在编辑弹层出现后加载；定时任务 `Gantt` 随页面异步加载。不要把这些重入口静态写进 Shell。Vite `manualChunks` 只把**静态可达**的 `@expcat/tigercat-*` 放进 `vendor-ui`，避免把懒加载模块打回同一 chunk。

Vue 的 SVG 内部基元 `ChartAxis` / `ChartGrid` / `ChartSeries` 是同步导出的例外：异步解析会丢失 SVG 命名空间，产生存在于 DOM 却不可见的图表；`ChartCanvas` 和其余重组件仍懒加载。`ChartSeries` 只提供系列容器，实际线条/数据点必须在 children / slot 中绘制。Analytics 用 polyline + circle，按 `ChartCanvas` 的 `resolvedSizeChange` 更新横轴比例尺，外层给 `h-60`；底轴传 `y={innerH}` / `:y="innerH"`，不要用会被组件覆盖的 transform 移轴。

文案只加载 `zhCN`：`import { zhCN } from '@expcat/tigercat-core/locales/zh-CN'`，再与 `appText` overlay 合成 `appLocale`。日期文案在 `locale.datePicker`，没有 `datepicker-locales` 入口。

`DataExport` 3.0 默认提供 `xlsx` / `csv` / `markdown`，单个 `formats` 值渲染按钮。报表 / 审计 / 仪表盘需要服务端 CSV / JSON / XLSX，使用 `customExport={() => onExport(format)}`（Vue `:custom-export="() => onExport(format)"`）直接调用 API 下载 Blob，绕过客户端序列化；`columns` 仍用业务字段，`dataSource` 传空数组。每种 API 格式保留一颗 `formats=['xlsx']` 按钮并用 `labels.xlsxText` 命名，真实格式由闭包决定。JSON 是应用 API 格式，不是组件原生格式。`onExport` / `@export` 只在导出完成后通知；不要再通过 `cellFormatter` 抛异常转入 `onError`。字段勾选走 `CheckboxGroup`。用户 / 角色页现有导出弹层不改。

带认证头的 Blob 导出收到 401 时，与 JSON 请求一样发出 `tigercat:session-expired`，由 App Shell 清理会话并转登录页；不要只显示导出错误而保留失效会话。

Analytics 的 KPI 区用 `MetricGrid` 四列模式包现有的 `Card` + `Statistic` + `Progress`，375px 下两列。KPI 的 `Statistic` 在 `sm` 以下把数值行降到 `text-xl`，375px 下「近 90 天」的「1,458,000元」保持单行，规则见「视觉与布局规则」。KPI 之后「访问趋势」整行直出，其余图表用 `Tabs` 按「流量 / 转化 / 分布 / 其他」四组收纳，开启 `destroyInactiveTabPane`（Vue `destroy-inactive-tab-pane`），只挂载当前页签的图表；页签标签保持两字，375px 下不进入页签溢出菜单。OrgChart 3.0.3 忽略 `responsive`，图宽由布局决定（本页为 784），卡片整行放置，外层用 `@container` 配合 `@max-[784px]:block` 在容器窄于图宽时显示横滚提示，滚动限制在 `overflow-x-auto` 容器内。渠道饼图中心显示 `100%` 与「渠道占比」，不把随区间缩放的演示权重标为访问量。HeatmapChart 3.0.3 的默认 RGB 插值只接受十六进制颜色，页面需读取当前根节点 `--tiger-bg-hover` / `--tiger-primary` 的解析值，并随主题 class / style 变化刷新。

### 页面中的布局与图表约定

- 审计导出字段的 `CheckboxGroup` 显式 `orientation="horizontal"`，允许横排换行。Reports 的 A4 纸保持固定宽度，宿主 Card 用 `overflow-x-auto print:overflow-visible`，手机可在纸张区域内横滚。`p2-print-paper` 在该区域固定浅色文本、边框与表面 token，确保暗色 Shell 中的白纸仍可读。
- Reports 的整行操作区按「区间 / 刷新」「打印」「导出」分组。Tasks 使用整行筛选，超期与阻塞数值通过 `MetricCard.value` 直接显示，最近动作使用 compact `MutedPanel`。
- Home 三个图表高度为 192，加载与空态同步使用 `h-48`；Monitor 仪表高度为 200、`padding` 为 8、`showTicks` 关闭：GaugeChart 不能隐藏指针或移动数值，高度不足时数值会压住轴心。Monitor 的演示与采样说明并入页头和刷新控制，Analytics 的固定示例范围并入页头，不再重复显示独立说明段。
- Monitor 保留 20 个滚动数据点，但横轴只显示首、中、末三个时刻、纵轴 `yTicks=3`，并开启 hover。资源百分比用 `Progress variant` 表达健康色；不要用 `status="success"`，该状态会把进度强制完成为 100%。
- Tasks 筛选控件窄屏全宽、`sm` 起用定宽；日期输入提供「开始日期」/「结束日期」可访问名称。完成任务先阻止 Modal 默认关闭，写回后的状态仍留在详情供用户确认。
- Performance 自由排序在 `useDrag` 的 `onDrop` 回调中调用 `reorder` 并写回队列，直接保留组件的 item / zone bindings。不要在父级 DOM drop 冒泡后再读拖动状态：卡片 binding 已先执行 drop 并清空状态，父级此时无法重排。hook 回调也覆盖触摸指针提交。
- 用户表格外的 `ContextMenu` 使用 `asChild` / `as-child`，避免默认内联容器收缩表格；用户 / 角色的「操作」Dropdown 不再叠加重复 Tooltip，Esc 一次关闭当前菜单。
- 新增用户以 `FormItem.error` 显示用户名 / 密码错误，提交失败聚焦首个无效字段，编辑对应字段时清除错误。Vue 的无效或失败 `onOk` 返回 `false`，避免 Modal 默认关闭；取消后恢复新增入口。
- Home 页头说明是固定文案；`/api/home` 仍会请求，只用于失败提示。总用户数的说明行写「启用 X / 停用 Y」。用户状态饼图不在扇区内画标签（`showLabels={false}`），靠图例读数。所选区间没有新增用户时显示空态「近 N 日没有新用户」，不画一条贴底的折线。
- 字母头像显式传 `bgColor="primary"` 和 `textColor="primaryForeground"`（用户表、个人中心）：Avatar 的子内容不会套用默认文字色，暗色下会变成浅底浅字。权限树和菜单树开 `showLine`。
- 用户页和角色页的「服务端分页」说明放在视图面板或表格卡片里，不单独占一行；导出与新增在页头 `extra`。
- 审计的事件时间线每条三行：标题、说明、等宽字体的事件类型。`ActivityFeed`（监控、审计、日历）条目是无阴影的平铺行，上下内边距 8px，悬停不位移。
- Analytics 的核心趋势面积图用 `curve="monotone"`。Jobs 的 Gantt 传 `showProgress={false}`：时间窗是示例，不表达进度。
- Workspace 的条目链接为主色、无下划线；每块标题右侧的刷新 / 重试是 `ghost sm`。Reports 的「刷新报表」、Jobs 的行内编辑、Gallery 卡片上的查看 / 标注 / 裁剪 / 媒体详情、Tasks 的「详情」同样是 ghost。
- Tasks 详情里的「当前状态」显示泳道标题（`getTaskStatusLabel`），不显示枚举值；「任务流转验证」卡片用 `variant="transparent"`。看板的分层由 `.p2-task-board` 负责：浅色下列是次级底、卡片是白底，暗色下列是卡片色、卡片再亮一层。
- 工单详情的「工单信息」不再套卡片：`Descriptions` 无边框，标签透明底加次要文字色，各段之间用分隔线。`Splitter` 分隔条保留 8px 的拖动区，只画居中的 1px 线，悬停、聚焦和拖动时变主色。
- 内容编辑器没有外框。草稿水印从工具栏下方开始铺，位置由 CSS 锚点定位算出（`.p2-content-watermark` 配合工具栏的 `anchor-name`）；不支持锚点定位的浏览器里水印照旧覆盖整个编辑器。
- 项目卡片是 `hoverable`，悬停上移并换大阴影，过渡只作用于阴影和位移，`prefers-reduced-motion` 下关闭。文件详情的图片预览区是次级底加 30% 边框。
- 账号菜单的「退出登录」用 `--tiger-error`。锁屏遮罩固定为 `#0f172a` 的 92%，不随主题变浅。命令面板只给已在 Icon 注册表里的图标名传 `icon`。

### 定时任务与大数据演示

Jobs 的公共 `Job` / `JobForm` / 创建更新类型放在双端 `utils/types.ts`，请求与表单校验放在 `utils/jobs.ts`。API、MockApi 与打包菜单的 Jobs 节点要求 `job:view`，因此菜单和动态路由使用同一权限；新建、编辑和启停控件要求 `job:edit`，无权限时隐藏且不发送写请求。列表请求取消前次读取，加载 / 空 / 错误状态同时覆盖列表与 Gantt；失败可重试。启停先更新勾选值，失败还原原配置；创建 / 编辑先应用写入响应，再刷新列表，刷新失败仍保留已保存值。页面以写入锁阻止重复提交与并行启停，提交期间禁用字段、取消、Esc 和遮罩关闭；保存失败保留 Drawer 与草稿。名称、并发数和 Cron 校验失败聚焦实际输入，表单支持 Enter 提交。

Cron 使用 `CronEditor` 的 `onValidate` / `@validate` 和 Core `validateCronExpression`，不复制解析器。组件允许空值，页面额外要求非空、最长 64 字；并发数为空时保留 `null`，要求 1–20 的整数。3.0.3 的值、范围起止和步长草稿参与组件校验，非整数或空草稿显示本地化字段错误，数值输入失焦时发出校验事件，页面直接使用事件里的 `valid` 拦截提交。CronEditor 以 `defaultValue` 保留未完成草稿与错误；每次打开新建 / 编辑递增组件 key，取消后重开从默认值 / 已保存配置重建子字段。`0 0 31 2 *` 等不存在的日期组合判为无效。timeout / batchSize 只检查 16 字长度，不强加数值契约，见 [Jobs API](api/jobs.md)。

Performance 数据仅在页面内存生成，刷新重置。`VirtualList` 12,000 条、420px 视口与 48px 固定行高；`VirtualTable` 10,000 行、480px 内部视口、48px 固定行高及 sticky 表头，单元格用 `whitespace-nowrap` 避免窄屏换行触发库的行高保护而关闭虚拟化，窄屏在表格内横滚。两者与 Gantt / TaskBoard 一起通过 `lazyTigercat` 的子路径懒加载。自由排序继续使用现有 `useDrag`，页面只补可聚焦卡片及 Space / Enter 的 `startDrag` / `drop`，方向键与 Esc 交原 bindings；Tab、失焦或切换页内 Tab 时取消排序，状态通过 `role="status"` 宣告。卡片 `touch-none` 让触摸指针交给组件处理，提交仍由 `onDrop` 调用 `reorder`，不另建拖拽实现。实体触屏验收见 [收尾清单](roadmap-followups.md)。

### 帮助与关于

双端 `HelpPage` 的静态文章使用 `types.ts` 中 `HelpArticle`，按标题和摘要即时筛选，`visibleCount` 以 5 篇递增；无远程文章接口或模拟延迟。目录提供用户筛选视图、媒体详情 `/files/:id`、CSV 导入结果 `/import/:id`、定时任务 `/jobs` 等现有入口说明；参数详情由对应列表 / 创建结果进入，不捏造固定 ID。受保护文章的「打开」链接由 `usePermission` 控制，权限码与各自的路由守卫一致（`/users` 为 `user:view`，`/files` 为 `media:view`，`/import` 为 `user:create`，`/jobs` 为 `job:view`）。缺权时保留标题和摘要，并显示所需权限。`GET /api/jobs` 同样要求 `job:view`。Anchor / ScrollSpy 的 `getContainer` 与 Affix 的 target 都指向主内容滚动区，锚点不替换 hash 路由。快捷键说明仅包含已实现的命令面板和原生键盘操作。

FAQ 以实际存储为准：Mock 业务写入在当前标签页 `sessionStorage`，刷新可恢复、活动导入可续跑；关闭标签页或清理会话存储后重置。反馈入口是可键盘操作的 Button，提示尚未发送；不宣称有反馈服务。Code 已有复制结果和读屏反馈，保持原组件；About 新增服务信息复制直接使用 `/CopyButton`，不再手写剪贴板状态。

`AboutPage` 的 `InfoResponse` 放双端 `types.ts`。连接状态由 `loading` 与成功获取的 `info` 派生，错误 Alert 仅控制提示；失败不展示默认服务版本，也不把 UI 包版本覆盖为服务版本。页面列出现有能力及权限允许的文件 / 导入 / 报表 / 帮助 / 工作台入口。「关于分区」复用 NavigationMenu 的 List / Item / Link，三个链接直接定位服务信息 / 特性 / 技术栈；ArrowLeft / ArrowRight / Home / End 切换焦点，Enter 在 Shell 主滚动区定位，保留链接焦点与 hash 路由。

### 我的工作台

双端 `WorkspacePage` 位于 `/workspace`，由真实 API / MockApi / 打包菜单 schema 的 `workspace` 节点及 `page-map` 懒加载接入。侧栏、面包屑、标签页和命令面板沿用现有 schema 机制；默认首页仍为 `/dashboard`。帮助中心提供使用指南，关于页提供入口。

页面使用 `Card`、`Button`、`Text` 与语义化链接 / 列表；桌面两列，窄屏单列，颜色沿用主题 token。`utils/workspace.ts` 分别读取四个数据域，各块独立加载、失败、空态和重试，不设聚合接口。每块最多显示 5 条，同时展示对应范围内的完整总数；审批身份不可确认时不展示计数。切换账号、权限或离开页面取消旧请求并清空旧数据；审批演示身份和通知变更事件只刷新对应块。每块标题右侧按钮的可见文案只有「刷新」，失败时为「重试」；区块名通过 `aria-label` 并入无障碍名称（如「刷新用户名匹配的待办」），用例按完整名称定位。

| 区块 | 数据范围与权限 | 目标 |
| ---- | -------------- | ---- |
| 用户名匹配的待办 | `task:view`；当前用户名精确匹配负责人文本，排除 `done`；明确没有账号分派关系，筛选和分页契约见 [任务 API](api/tasks.md) | `/tasks?taskId=ID` 独立详情 |
| 全局未读通知 | `notification:view`；共享通知与共享已读状态，`unread=true`；打开目标不修改已读状态 | 安全站内 `linkUrl`；缺少目标权限时只展示文字；无安全目标回通知中心 |
| 团队近期日程 | 登录；本机今天起 30 天内尚未开始的共享日程，无个人归属 | `/calendar?date=YYYY-MM-DD&eventId=ID`，选择对应月 / 日期并聚焦、展开原 Popover；非法日期或缺失事件页内提示 |
| 演示审批待办 | 登录；先用真实通讯录核对独立演示身份的 ID / username，匹配后才读取 `todo`；不可确认时说明原因并提供审批中心入口，不冒充当前账号统计 | `/approvals/:id` |

无任务 / 通知读取权限时不发对应请求，保留权限说明；Header 通知铃铛同样按 `notification:view` 挂载。工作台不增加审批、日历或个人工作台权限码。页脚入口打开现有业务页，任务面板仍保留自己的筛选行为。

通知目标 `/jobs` 与 `/import` 分别按 `job:view` 与 `user:create` 降级为文本。审批卡每次刷新固定一个演示身份快照，通讯录核验与待办请求使用该同一值，避免其他标签页切换身份后混用标题和数据。

### 表格使用约定（v1.2.44+）

- **窄屏卡片模式**：用户/角色页的 `DataTableWithToolbar` 启用 `responsiveMode="card"` + `cardBreakpoint="md"`（Vue 为 `responsive-mode="card"` + `card-breakpoint="md"`），与 Shell 左侧菜单隐藏断点 `(max-width: 767px)` 对齐；低于 `md` 时表格渲染为堆叠卡片。列级配置：`id` → `hideInCard: true`（卡片省略）、`username`/`name` → `cardTitle: true`（卡片标题），其余列保持原顺序（可用 `cardPriority` 调整权重）。卡片模式下行选择、列 `render`、分页均可用，`fixed` 固定列配置自动失效。`v1.2.39` 起卡片增强为上游内置，无需页面适配：展开/收起、全选、排序文案走 locale；存在 `sortable` 列时卡片列表上方自动渲染排序 `Select`；行选择为主题 `Checkbox`/`Radio` 并带「全选」控件；空状态走 `Empty` 组件渲染 `emptyText`。需要深度定制时可用 `cardClassName` / `renderCard`（本项目暂未使用）。
- **卡片排列**：`v1.2.44` 起 Card 模式支持网格排列。常规数据工作台先用默认顺序 + `hideInCard` / `cardTitle` / `cardPriority`；需要二维排布时优先在列配置里使用 `cardGrid`；需要跨页面复用或集中覆盖时使用表级 `cardLayout`（React prop 为 `cardLayout`，Vue 为 `:card-layout`）。`cardGrid` 与 `cardLayout` 都支持 `colSpan`（1-12）、`rowSpan`（1-6）、`hideLabel`、`labelPosition: 'left' | 'top'`；列级 `cardGrid` 双端都写在 `columns` 内，表级 `cardLayout` 通过 `key` 指向目标列。用户/角色页已用表级 `cardLayout` 在窄屏卡片中启用紧凑信息行：字段全宽、标签和值左右排列，操作区整行展示并隐藏字段标签。
- **移动端密度**：用户页的保存视图在低于 `md` 时用原生 `details/summary` 默认收起，桌面保持展开；用户/角色页的 `p2-table-toolbar-stack` 同时约束工具栏、分页与卡片文字动作的移动触控目标，不另建移动表格。用户页在低于 `md`（`(max-width: 767px)`）且未勾选任何行时不传 `toolbar.bulkActions`，组件不渲染「已选择 N 项」计数和批量按钮；勾选至少一行后出现，取消全部选择后消失。`md` 起始终传 `bulkActions`，零选择时按钮由 `DataTableWithToolbar` 按 `selectedCount === 0` 禁用。
- **表格文案**：Table / DataTableWithToolbar 文案统一走 ConfigProvider locale 的 `table` 分节。双端 `src/utils/tigercatText.ts` 导出 `appLocale`（官方 `zhCN` + `appText` overlay），根节点 `ConfigProvider locale={appLocale}`。不要把 `defineText` overlay 单独当完整语言包（v2.1.3 缺键回落 en-US）。卡片排序 Select 的占位与空列表走 locale `select.placeholder` / `emptyText`（「请选择」/「暂无选项」），不要在 Users / Tasks 页硬编码覆盖。页面级覆盖业务文案用 `emptyText`（如「暂无用户数据」）或 `labels` prop；不要再在 toolbar 上硬编码 `searchButtonText` / `bulkActionsLabel` 通用文案，业务化的 `searchPlaceholder`（如「搜索用户名或显示名...」）保留在页面。
- **锁定列背景与表格工作台**：3.0.3 的表格只读 `--tiger-table-*`，缺省回落到 `--tiger-surface` / `--tiger-surface-muted`，不读 `--tiger-component-table-*`。`striped + fixed` 单元格是不透明的 `color-mix(...)`，普通单元格没有背景。表格直接放在页面底色上时两者对不上，所以用户页和角色页用页面类 `p2-table-toolbar-stack` 在 `md` 以上把工具栏、表格和分页包成一张 `surface` 底的卡片（30% 边框、`--p2-card-shadow`、`overflow` 保持 `visible`，不裁切列设置、行菜单和焦点环），透明单元格透出的颜色就等于锁定列的底色；`md` 以下表格已是卡片模式，不再套外框。同一个类下表头不转大写、不加字距；未锁定列的锁按钮默认透明，表头悬停或获得焦点时显示，已锁定列的按钮始终可见。不使用 `[style*="position: sticky"]` 全局覆盖，也不设置全局 `--tiger-table-*`。需要进一步定制时使用列级 `fixedClassName` / `fixedHeaderClassName`。固定列位置用逻辑边 `start` / `end`，不要写 `left` / `right`。
- **页签焦点环**：Tigercat `Tabs` 的 tablist 自带 `overflow` 裁切，页签向外画的焦点环会被裁掉。双端全局样式（React `src/index.css`、Vue `src/style.css`）用 `[role="tab"][data-tiger-tabs-id]:focus-visible` 把页签焦点环改为 2px `--tiger-focus-ring` 内描边（`outline-offset: -2px`）并去掉外环。`data-tiger-tabs-id` 是 `Tabs` 页签自带的属性，规则只作用于使用 `Tabs` 的页面（Analytics、ApprovalDetail、AuditLogs、Performance、Profile、ProjectDetail）。Shell 的 `TagsView` 页签、`TimePicker` 范围头部的页签和 `WorkflowDesigner` 检查面板的页签没有被裁切，不匹配这条规则，保留各自的焦点环。
- **列显隐面板**：用户/角色页在 `DataTableWithToolbar` 的 `toolbar` 中启用 `showColumnSettings: true`，并使用 Table 受控隐藏列能力保存状态：React 传 `hiddenColumnKeys` + `onHiddenColumnKeysChange`，Vue 传 `:hidden-column-keys` + `@hidden-column-keys-change`。不要再自建 `Popover + Checkbox` 列显隐面板，也不要在页面侧过滤 `columns`；隐藏列由上游 Table 统一处理，sessionStorage 仍保存 `hiddenColumnKeys`。
- **搜索/筛选/分页（v2.1.3）**：搜索、筛选、批量动作回调写在 `toolbar` 上（React `toolbar.onSearchChange` / `onSearch` / `onFiltersChange` / `onBulkAction`；Vue 仍可用 `@search-change` / `@search` / `@filters-change` / `@bulk-action`）。Vue `DataTableWithToolbar` 会同时调用 toolbar 回调并 emit 同名事件，用户/角色页只绑 toolbar 的 `onSearchChange` / `onSearch`，不要再叠 `@search-change` / `@search`，否则 `handleSearch` 会触发两次。筛选/批量动作 Vue 继续用 `@filters-change` / `@bulk-action`（toolbar 上未再写一份）。用户/角色页是服务端分页，必须同时设置 `toolbar.searchMode: 'remote'` 和 `pagination.remote: true`；前者控制工具栏搜索，后者避免 Table 再次切页 / 排序 / 过滤服务端结果。`onPageChange` / `onPageSizeChange` 与 Table 同签名：`({ current, pageSize })`；改页尺寸只发 `onPageSizeChange`。

用户 / 角色页搜索使用 300ms 防抖；查询变化立即取消旧请求，切页、改每页条数、排序和筛选会清掉待执行搜索。只接收最新请求的结果，失败清空旧列表并提供页内重试；删除末页最后一项后自动回到有效页。

Reports 预览行与概览导出的 `section/key/label/value` 一一对应，天数仅过滤 UTC 用户创建趋势，概览保持当前累计值。使用 `PrintLayoutInstance.print()` 克隆报表与样式到打印 iframe，避免 `window.print()` 输出 Shell；原生表格保留语义 `thead`，长表按浏览器打印分页。PrintLayout 的 iframe 可能采用浏览器默认表格字色，报表区域的原生表格须显式读取浅纸文本 token；打印样式仅在报表克隆为 body 直接子节点时将 html/body 固定白底，避免暗色背景污染整张 A4。Watermark 通过 `font.color` 固定浅纸水印颜色。数据变更后应刷新预览，导出会按相同条件重新查询。

AuditLogs 的事件视图用 `Tabs` 在「活动分组视图」（`ActivityFeed`，默认）与「事件时间线」（`Timeline`）之间切换，开启 `destroyInactiveTabPane`（Vue `destroy-inactive-tab-pane`），同一批事件只挂载当前页签，页头标签跟随当前视图。列表 effect / watch 只依赖权限、查询、页码与目标事件；保留策略加载和清理忙碌状态不触发重复查询。保留天数校验 1–3650 整数，策略读取失败禁用保存及预览；清理使用自定义 Modal footer，失败保留弹层和错误，关闭恢复到「预览清理」按钮。详情选择包含当前页全部事件，目标事件详情独立于筛选结果。

用户导入沿用原生文件选择方案和现有请求工具，严格 UTF-8 解码后向预览 / 创建接口提交 JSON CSV。`FormWizard showActions=false`，页面负责下一步、上一步、取消和提交；忙碌时禁重复提交，取消清空文件与映射并恢复文件输入焦点。步骤切换聚焦本步标题，映射 Select 支持键盘、Esc 和外部关闭。预览与结果表每页 10 行、行号固定在 `start`、`responsiveMode="card"` / `cardBreakpoint="md"`，状态 render 接收整条 record。结果轮询失败停止并提供重试；403 / 404 清空旧结果，临时错误保留已加载进度；路由切换取消请求和计时器。原 CSV 不写浏览器持久存储，预览 / 结果不显示密码，失败下载密码列为空。

## React / Vue 映射

| 语义 | React | Vue |
| ---- | ----- | --- |
| 样式属性 | `className` | `class` 或组件要求的 `class-name` |
| 受控值 | `value` + `onChange` | `:model-value` + `@update:model-value` 或 `v-model`（Input / Switch / RadioGroup / Slider / 编辑器族走默认 `v-model`，不要 `v-model:checked` / `v-model:value`） |
| 弹层开关 | `open` + `onOpenChange` / `onClose` | `:open` + `@update:open` / `@close`（不要 `visible` / `onVisibleChange`） |
| 事件命名 | camelCase props | kebab-case emits |
| 权限包装 | `PermissionGuard` / `usePermission` | `v-permission` / `usePermission` |
| 路由跳转 | `useNavigate()` | `useRouter().push()` |
| 派生状态 | `useMemo` | `computed` |
| 副作用 | `useEffect` | `watch` / lifecycle hooks |

## 数据、权限与状态

- API 调用统一走双端 `src/utils/request.ts` 的 `apiRequest`。用 `json` 传需要序列化的值，请求层会补上 `application/json`；用 `body` 传文本、表单或二进制内容。两者均保留调用方指定的请求头。
- 静态演示模式由 `VITE_TIGERCAT_DEMO=true` 启用，Header 的 `DemoScenarioSwitch` 紧挨「演示模式」徽标，只在演示构建渲染。场景选择器是 `size="sm"`、`clearable` 为 false 的 `Select`（「关闭」本身是一个选项），用 `!w-36` 固定宽度：Tigercat `Select` 根类自带 `w-full`，同优先级的 `w-36` 会被盖掉，选择器占满操作区并把徽标挤成竖排。双端以 `sessionStorage` 键 `tigercat-admin:demo-scenario` 保存 `off` / `slow` / `fail-once` / `empty-lists`，缺省为 `off`；慢响应等待 800ms，失败一次返回 503 后自动回到 `off`，空列表只清空用户、审计、通知、工单和项目五个 GET 列表，不影响菜单、权限或登录。通知在演示模式每 15 秒再拉取一次；API 模式不渲染场景开关，也不启动这趟轮询。
- 会话存在 `SESSION_KEY`，认证头由 `getAuthHeaders()` 或等价工具生成。Monitor / Chat 实时连接用 `utils/realtime.ts`（`@microsoft/signalr` 动态导入），token 走 `getSessionToken()`；演示模式（`VITE_TIGERCAT_DEMO`）不连 hub。
- 主动退出发起 `POST /api/auth/logout`，并立即清本地会话、回登录页，不等待服务端响应；改密成功按服务端撤销语义回登录页。带认证头的 401 事件携带请求 token，Shell 只清理仍对应该 token 的会话；旧密码错误与主动退出的 401 作为当前操作错误处理。其他标签页删除会话时本标签退出，替换会话时本标签同步身份并重新加载权限与菜单。
- API 返回结构使用 `ApiResponse<T>`；分页列表使用 `PagedResult<T>`。
- 权限列表从 `/api/auth/permissions` 加载，菜单和按钮按权限隐藏。权限上下文分别用 `loaded` / `loading` / `error` 表示已加载、请求中和最近一次失败；失败时显示错误与重试入口，不把它当作正常缺权。按钮级演示在 `/permission-demo`：React 用 `PermissionGuard` / `usePermission`，Vue 用 `v-permission` / `usePermission`。不要新增 Tigercat 权限组件，也不要自写第二套权限指令。
- .NET 权限从当前 EF 授权读取；角色变更后刷新页面可重新加载菜单和路由权限。禁用 / 删除、改密和密码重置使旧 token 失效；新 Hub 连接拒绝失效会话，撤销也会断开既有 Monitor / Chat 连接，见 [认证专题](api/auth.md#用户状态会话与权限变化)。
- 用户、角色、文件、审计等数据工作台复用 `utils/workbench.ts`，以 sessionStorage 保留查询、排序、选中行、隐藏列和导出状态；每次保存先按同一个键更新当前页面会话的内存快照，再写入存储。即使存储写入失败，后续勾选与删除仍使用最新快照；整页刷新从存储恢复。用户页临时状态以当前会话 `username` 隔离，不读取旧的公共 users 键。
- 用户页命名筛选视图另存 localStorage，键为 `tigercat.admin.workbench.users.<encodeURIComponent(username)>.views`，只在当前浏览器当前账号内生效。保存关键字、状态、排序、每页条数、隐藏列；不保存页码、选择或导出。输入同名保存会替换原快照，另起名称保存为新视图，删除视图保留当前筛选。修改后显示「已修改」，需再次保存；切换 / 重新载入活动视图时恢复已保存快照、回到第 1 页并清空选择。没有活动视图时仍沿用临时工作台返回恢复行为。
- 用户批量启用 / 禁用共用 `POST /api/users/batch-status`；静态 Mock 已补齐该端点和整批校验，取消不请求，失败保留选择与确认框。成功后列表与状态筛选读取更新后的值；Mock 会话及事件边界见 [用户 API](api/users.md)。
- 用户与角色编辑清空显示名称 / 描述时提交空字符串；用户头像上传只接收当前编辑会话的结果，关闭、切换记录或离页后丢弃迟到响应。单行启停确认不改写批量勾选；用户 / 角色保存、删除和权限保存后，焦点回到仍存在的行操作或新增入口。
- 用户角色选项与菜单角色预览顺序读取全部角色分页。角色权限目录加载失败时显示错误与重试并禁用保存；角色菜单预览包含主菜单、底栏和项目图标。
- 角色编辑表单按 [角色 API](api/roles.md) 的可选字段契约提交：Admin 角色的权限没有改动时省略 `permissionIds`，只提交名称和描述。用户或角色的单行删除成功时，从工作台最新勾选中移除该 ID，当前页面订阅本页工作台的勾选变化。回页后即使收到旧页面的删除结果，也会取消对应行的勾选，保留其他已选行。
- 系统设置初次 GET 失败时仅显示错误与重试，不展示可编辑空表单。保存只 PUT 有变化的项，成功使用响应更新已保存值；失败保留草稿和确认框，取消不发送 PUT。Logo 上传只改表单引用，预览 / 当前表单值与当前持久化值分别显示；恢复默认值也需确认保存。服务端 `theme.mode` / `theme.primaryColor` / `theme.compactMode` 与 Shell 本机外观偏好分别保存，水印开关为本机立即生效。分组顺序跟随 `GET /api/settings` 的 `key` 升序（认证、运维、安全、站点、主题），页面不写死顺序；`SETTINGS_GROUP_LABELS` 提供各组标题，它的键也是展开集合的初始值，接口返回的分组前缀随后并入。布尔开关用 `isSettingTrue` 判断显示，语义与 .NET `bool.TryParse` 一致：先忽略大小写比较，不一致时去掉首尾的 `char.IsWhiteSpace` 空白和 U+0000 再比较，只认 `true`，其余值显示关闭；拨动后写入规范的 `true` / `false`。
- Logo 选择沿用原生文件输入与 `uploadMediaFile`，保持 React 开发 StrictMode 可用；`accept` 只列媒体 API 白名单内的 PNG、JPEG、GIF、WebP、SVG，提示文案同步列出格式；前端只预检图片 MIME 和 2 MB 上限，白名单外的类型由服务端返回「不支持的文件类型」。上传失败 / 取消保留旧草稿与持久化值。上传期间禁保存 / 恢复，取消中止请求、忽略迟到响应并将焦点恢复到选择按钮；离页中止上传。工单没有附件接口，新建表单只说明该边界，不提供无效文件选择。
- Vue `Modal` 的 `@ok` 校验失败或请求失败必须 `return false`，否则组件会关闭 `v-model:open`。双端直接返回提交 Promise，让组件在处理中阻止重复确认；取消路径只关闭弹层。修改密码弹层使用受控 `:open` + `@update:open`，保存中的关闭请求与取消都必须保留弹层；失败原因显示在弹层内的 `Alert`，双端一致。
- 通知 `linkUrl` 只允许站内路径，跳转前检查目标页面权限。

### 认证、个人中心与异常恢复

- 登录 / 注册使用官方 `Form.rules` 与 `FormItem.name`，由 Form 校验并聚焦首个无效字段；提交按钮走原生 submit，保留 Enter 路径。请求及登录成功后的交接期间阻止重复提交，离页或返回时中止请求，并丢弃迟到响应。
- 登录交接只等待权限与 live 菜单；`/api/home` 在进入仪表盘后加载，不阻塞登录跳转，也不在一次登录中重复请求。
- 双端 `utils/auth.ts` 的 `getSafeReturnTo` 统一检查登录返回路径：只接受站内根路径或 `#/…`，排除外部地址、反斜杠、控制字符，以及带查询参数或尾斜杠的认证 / 异常入口。合法目标保留 query / hash。注册、找回密码和结果页继续传递原目标；登录完成加载期间若会话已被清除，不再跳转。
- 登录 2FA 的「重新获取验证码」会重新调用登录端点获取 challenge，失败后可重试，成功后才重置 60s 倒计时。返回账号登录会清空验证码与 challenge；验证通过前不写会话。非 Production 的验证码仍为固定演示码，不表示已发送短信或邮件；Production 未配置真实 TOTP / 投递通道时相关接口返回 `503`，页面展示服务端错误，不把演示流程当成生产能力。
- 找回密码先检查邮箱 / 11 位手机号与 6 位验证码格式，更换账号立即清除旧验证信息；完整 11 位手机号才切换掩码输入并恢复焦点，避免吞掉以 `1` 开头的邮箱字符。验证码由最终重置端点校验，失败返回验证码字段；密码错误留在新密码步骤，其他错误保留重试入口。
- 个人中心只有用户名来自当前会话，2FA 开关读写当前账号 API。读取失败时状态未知、开关禁用并可重试；启用前需输入演示码确认，取消不写回并恢复开关焦点，保存失败保留待确认状态。当前 API 未提供 TOTP 配置，不展示虚构绑定二维码。
- 个人资料、统计、设备 / 历史明确数据来源。手机号、签名、登录提醒、异地保护和偏好仅为页面演示，不声称已持久化或已启用通知 / 防护；全站主题仍使用 Shell 配置。免打扰时段用两个单值 `TimePicker` 保存开始 / 结束，支持 `22:00–07:00` 跨午夜；界面字号 `Slider` 使用明确的可访问名称。
- 锁屏只保留 InputOTP 与数字键盘的 roving tabindex 实际 Tab 停靠点，隐藏无操作的确认键；矮视口下遮罩可纵向滚动，不裁掉 PIN 或数字键盘。
- 403 / 404 / 500 复用页面时更新状态、历史判断和倒计时；手动返回取消自动跳转，回首页使用 replace。`/500` 仍是独立演示入口。
- 异常页按路由历史里的标记判断能否后退，判定无法后退时回首页 / 登录。React 端在 React Router 的 `idx` 大于 0 时允许后退，仅在 `idx` 为 `null` 或缺失时才检查 `history.length > 2`。Vue 端在 vue-router 的 `back` 非空时允许后退。浏览器通过片段跳转新建条目时，`popstate` 事件携带空状态。应用先写入 `manualHashEntry` 标记，vue-router 补写路由状态时保留它。仅带标记且缺少 `back` 的条目使用同一长度门槛，回到首条目时仍走站内兜底。双端的长度门槛都是近似判断，因为 `history.length` 也包含前进条目。Vue 未匹配路径先同步菜单，再以原 query / hash 重新匹配。内部 `router.push` 保留上一页，已经写入浏览器历史的 hash 跳转才替换当前项。访客重定向同样避免把未知 hash 留成返回登录的循环。
- Iframe 通过 load / error 事件及 15s 计时提供恢复提示；load 仅表示 frame 响应，不能证明跨域内容可读。浏览器无法可靠区分跨域 CSP / X-Frame-Options 拦截，重载与新窗口入口始终可用。

## 页面生成验收

LLM 生成新页面或复刻页面时，至少满足：

- 页面在 React / Vue 两端都有等价实现。
- 菜单、路由、面包屑、权限入口和页面标题一致。
- 使用 Tigercat 组件完成主体控件，手写样式只负责布局 glue。
- 加载、空数据、错误、成功、确认、取消状态完整。
- 移动端 375px 不溢出、不遮挡，桌面布局不跳动。
- 暗色模式 token 生效，文本可读。
- 弹层可关闭，菜单不被固定列遮挡，键盘路径不破坏焦点。
- 新增 API 能在 [api.md](api.md) 找到契约。

## 已对齐的上游能力

本项目此前记录的上游诉求已经补齐（Shell 相关于 `v1.2.23`，表格/卡片/弹层相关于 `v1.2.37`–`v1.2.44`，通知 toast 操作按钮于 `v2.1.2`）。当前蓝本为 Tigercat `3.0.3`，React、Vue 与 MockApi 的 Core 依赖保持同版本（3.0 不向前兼容：modern 预设走 `createTigercatPlugin` / `ConfigProvider theme`，`Stepper` / `Kanban` / `DonutChart` / `ImageViewer` 已从调用面移除）。尚未提供或不够用的包能力见 [tigercat-upstream-requirements.md](tigercat-upstream-requirements.md)；开放项短清单见 [frontend-upstream-suggestions.md](frontend-upstream-suggestions.md)。 Captcha 仍跳过（登录无明示需求）。

React、Vue 与 MockApi 的发布依赖清单均固定 npm `3.0.3`，workspace 本地覆盖已移除，lockfile 使用 registry integrity。三者及框架库共用同一 Core，React / React DOM / Vue 使用各应用的同一份框架 peer。rc.3 正式包逐文件来源核验、能力对照和历史候选验收分别记录于 [rc.3 接入与验收](frontend-rc3-validation.md)，不把历史截图改称 registry 复测。本轮不保留 node_modules 补丁或 `patchedDependencies`。本地联调的临时用法见 [Tigercat 本地构建联调](operations.md#tigercat-本地构建联调)。浮层与焦点回归见 [e2e/overlay-focus.spec.ts](../e2e/overlay-focus.spec.ts)，审批确认与提交路径见 [e2e/approvals.spec.ts](../e2e/approvals.spec.ts)。

升级时对照 [rc.2 迁移指南](https://github.com/expcat/Tigercat/blob/v3.0.0-rc.2/docs/MIGRATION.md)：`Slider` 不再接受 `vertical` / `showInput`，`LoadingBar` 不再接受 `renderBar`，`VirtualList` 仅使用纵向列表契约，不再传 `columns` / `orientation` / `stickyIndexes`。上传文案读取 `getUploadLabels(locale, overrides)`，不要导入已删除的英文常量；自定义拖拽项完整展开 `getDragItemProps` / `getDragItemAttrs` 的返回值，保留数字 key 所需的 `data-drag-id-type`。

| 组件 | 平台 | 上游现状 | 本项目保留的布局 glue |
| ---- | ---- | -------- | --------------------- |
| `Sidebar` | React / Vue | 上游 `LayoutDemo` 已提供官方后台 Shell 侧栏示例，覆盖 Logo 文案、主菜单和底部折叠按钮的组合用法。 | `MainSidebar` 继续保留 `max-width + opacity + transform` 的品牌文案和折叠按钮动画。 |
| `Menu` | React / Vue | 上游在 `inline + collapsed + popupPortal` 下会自动退化为 popup 子菜单，并补充了双端测试。 | 主菜单保持 `mode="inline"`，继续保留 `!min-w-0` 作为 flex / overflow 容器下的布局 glue。 |
| `Table` / `DataTableWithToolbar` | React / Vue | `v1.2.37` 起新增窄屏卡片模式（`responsiveMode="card"` + `cardBreakpoint` + 列级 `hideInCard`/`cardTitle`/`cardPriority`）。`v1.2.39` 起新增 `locale`/`labels` props 与 `TigerLocale.table` 分节，卡片模式补齐 i18n 文案、主题化选择框、全选、排序 Select、`Empty` 空状态与 `cardClassName`/`renderCard`。`v1.2.41` 起新增 `hiddenColumnKeys` / `defaultHiddenColumnKeys` 与 toolbar `showColumnSettings` 列设置面板，并统一浮层 z-index，使 Dropdown / Popover 高于表格 sticky 层。`v1.2.43` 起 `striped + fixed` 单元格改用不透明混合背景，避免斑马纹锁定列透出下层内容。`v1.2.44` 起 Card 模式新增列级 `cardGrid` 和表级 `cardLayout`，可控制 `colSpan`、`rowSpan`、`hideLabel`、`labelPosition`。 | 使用方式见上文「表格使用约定」；用户/角色页仅保留 sessionStorage 状态同步，不再自建列显隐面板或 sticky 层叠 CSS workaround，并通过表级 `cardLayout` 在窄屏卡片中启用紧凑信息行排列。两页的卡片模式都传 `cardSelectionPosition="title-inline"`（Vue `card-selection-position`），勾选框与标题同行；默认的 `controls-row` 下双端的勾选与标题上下顺序相反。 |
| `Card` | React / Vue | `v1.2.39` 起新增 `variant="transparent"`（透明、无边框、无阴影）。 | 登录/注册页改用该变体，并保留 `p-0` 类以延续页面级布局约定。 |
| `Popover` / `Dropdown` | React / Vue | `v1.2.39` 起经 Escape 或外部点击关闭后自动恢复触发器焦点；`v1.2.41` 起浮层统一高于表格 sticky 层。 | 行内操作菜单直接使用上游浮层层级，不再添加全局行 z-index 覆盖。 |
| `Notification` | React / Vue | imperative API 支持 `actions`（`label` / `type` / `closeOnClick` / `onClick`）；3.0.3 新增 `onCardClick({ id, close })`，卡片非交互区域点击与按钮动作分离，顶层 `onClick` 仍是主按钮语义。 | 消息铃铛点单条通知时同时传 `onCardClick` 与单个 `actions: [{ label: '查看', type: 'primary', closeOnClick: true }]`；卡片回调导航并显式 `close()`，键盘走「查看」按钮。 |
| `BackTop` | React / Vue | `v2.1.2` 起支持 `position`（`auto` / `fixed` / `sticky`）、`placement`、`offset`。`auto` 在非 window `target` 时仍走 sticky。 | `ShellQuickActions` 对内容容器滚动使用 `position="fixed"` + `placement="bottom-right"` + `offset={24}`，自定义图标提供 `aria-label="回到顶部"`。 |
| `FloatButton` | React / Vue | `v2.1.2` 起独立按钮可选 `floating` + `placement` + `offset`；`FloatButtonGroup` 同步支持 `placement` / `offset`。 | `ChatDock` 全部尺寸用 Header 内联入口，传 `floating=false`；`FloatButton` 没有无边框形态，非浮动时改为渲染 ghost `Button`，未读 `Badge` 挂在按钮右上角。帮助与反馈使用 Header Dropdown。 |
| `ColorPicker` | React / Vue | `v2.1.2` 起支持 `labels`（`trigger` / `panelTitle` / `clear` 等）与 ConfigProvider `colorPicker` 分节。 | 中文站点在 `tigercatText.ts` 的 `appText.colorPicker` 提供文案；Settings 页不另造触发器文案层。 |
| `Select` | React / Vue | `v2.1.2` 起 `TigerLocaleSelect` 增加 `placeholder` / `emptyText`，并随 zh 语言包给出中文默认值。 | 卡片排序等未传 `placeholder` 的 Select 读 `appText.select`（「请选择」/「暂无选项」）；业务 Select 仍可在页面上传入具体 `placeholder`。 |
| `RichTextEditor` / `MarkdownEditor` | React / Vue | `v2.1.2` 起内置工具条读 ConfigProvider `richTextEditor` / `markdownEditor` 分节，也可用组件 `labels` 覆盖。`v2.1.3` 起 Vue 三个编辑器走默认 `v-model`（`modelValue` / `update:modelValue`）。 | 在 `tigercatText.ts` 提供加粗、斜体、标题、列表等中文；Content 页不另包自定义工具条，Vue 不要再写 `v-model:value`。 |
| `Drawer` / overlay | React / Vue | `v2.1.3` 删除 `deferDestroyOnClose` / `destroyOnCloseAfterLeave`；`destroyOnClose` 自己等关场。焦点恢复用 `onAfterClose` / `@after-close`。Alert / Tag / ChartTooltip 可见性是 `open`，不是 `visible`。 | 移动侧栏 Drawer 只传 `destroyOnClose` + `onAfterClose`；图表基元 `ChartTooltip` 用 `open={false}`。 |
| `DataTableWithToolbar` | React / Vue | `v2.1.3` 搜索/筛选默认写进当前表（`searchMode: 'local'`）；`onPageChange` 与 Table 同为对象签名。 | 用户/角色页同时设置 `toolbar.searchMode: 'remote'`、`pagination.remote: true`，分页回调吃 `{ current, pageSize }`。 |
| `NavigationMenu` | React / Vue | `v2.1.3` 默认点击才开层；`NavigationMenuList` 进根入口；不再默认 `aria-label="Main"`。 | About 页包 `NavigationMenuList` 并自行命名。 |
| `Transfer` / `TreeSelect` | React / Vue | 搜索开关统一 `searchable`，旧 `showSearch` 已删。 | 内容分类树用 `searchable`；用户导入字段映射使用 Select。 |
| `List` | React / Vue | `bordered` 是外框布尔，不再接受 `'bordered' \| 'divided' \| 'none'`。 | 个人中心设备列表写 `bordered`。 |
| `ImageCropper` / `CropUpload` | React / Vue | `v2.1.4` 起 ResizeObserver 只量父级宽度，拟合尺寸写内层 stage，裁剪画布不再越缩越小。无新必填 prop。 | Gallery 裁剪抽屉和 Users 头像 CropUpload 不另加高度 workaround。 |
| `SplitButton` | React / Vue | `v2.1.4` 主按钮与 chevron 同高。 | Files 页上传继续用 SplitButton。 |
| `MenuSchema` | core | `v2.3.0` 起 `MenuSchemaNode` + `filterMenuByPermission` / `menuSchemaToMenuItems`，映射到现有 `Menu`，无新必填 prop。`v2.3.2` 起 schema 元数据 `hideInBreadcrumb` / `flatMenu` / `badge` / `iframeSrc` 与 `schemaToRouteRecords`。 | Shell 侧栏与命令面板用 schema 过滤后的 `items`；主要业务路由用 `schemaToRouteRecords` + `page-map` 懒加载（见上文 mixed 路由）。应用图标名仍走本地 Icon 映射。菜单管理轻页 CRUD 这些字段，并用角色权限预览过滤结果。 |
| `WorkflowTimeline` / `WorkflowActionBar` | React / Vue | `v2.3.0` 起审批步骤时间线 + 操作条，映射到现有 `Timeline`，无 BPM 引擎。`v2.3.1` 起状态 Tag 读 `locale.workflowTimeline` / `labels`。`v2.3.2` 起 ActionBar 可选 `confirm`。`v2.4.2` 起确认句含 `description`、拒绝可意见框。`v2.5.0` 起完整动作（加签前后 / 退回选节点 / `request_changes`）+ `commentRequired` 可拦截提交 + `more` 折叠。sticky 不在库内。 | 工单详情用工单状态派生步骤，同意/驳回写回工单 `PUT`（Tickets 保持 Timeline+ActionBar，不要改成完整审批壳）。审批详情用 `WorkflowDetailShell` 的 action 槽贴 sticky ActionBar，`confirm` 后 `POST /api/approvals/{id}/actions`，意见走第二参 `payload.comment`。中文站点走 `appLocale`。 |
| `WorkflowViewer` | React / Vue | `v2.3.2` 起只读钉钉风审批树，复用 `WorkflowTimelineStep`（含 children / 会签 / 抄送 / 条件 stub），不是第二套 Timeline。`v2.4.2` 起当前节点色点+「进行中」、path 图例、会签人名单 + N/M（`actors[]`，不要把人画成 `children` 横向分支）、cc 弱化为「已抄送」。`v2.5.0` 起按人 `tasks` 行、加签临时节点、退回目标高亮。 | 审批详情「流程结构」Tab 才渲染 Viewer；与 Timeline 共用同一 `steps`。会签人在卡内，并行/抄送/条件才用 `children`。不要自绘树或再包一层 Timeline。 |
| `WorkflowDesigner` | React / Vue | `v2.4.0` 起简单 JSON 树编辑器，复用 `WorkflowTimelineStep`，可选 `path` 子路径。`v2.4.2` 起摘要卡 + 兄弟 `+`。`v2.5.0` 起画布摘要 + 右侧 Inspector 四 Tab（审批人 / 操作按钮 / 表单权限 / 高级），`schema` 驱动字段权限矩阵，`validateWorkflowDesigner` 做发布校验。3.0 起校验函数与 `WorkflowDesignerIssue` 从 `@expcat/tigercat-core/workflow-designer` 导入；条件分支是 `condition: { field, operator, value }`，不再写 `expression` 字符串。不是 BPMN / Flowable。 | `/workflow-designer` 直接吃库组件并传入发起 Schema；不要在页面上堆四字段网格或半套 Inspector。默认种子会签人用 `actors[]` + `approverPolicy`。保存/发布拦库校验阻塞项。预览用同一份 `steps` 的 `WorkflowViewer`。 |
| `SchemaForm` | React / Vue | `v2.4.0` 起 schema 驱动表单，包 Form / FormItem。字段 `name` 支持点路径；校验复用 Form `rules` / `condition`。Captcha 未做。**不是**表单设计器。 | 审批中心「发起审批」弹层用 schema 渲表单；`showActions={false}`，提交走页脚 + `validate()`。不要自写第二套动态表单，也不要把 SchemaForm 做成宜搭式表单设计器。 |
| `Calendar` | React / Vue | `v2.2.0` 起月视图 `events`、React `dateCellRender(date, extra)`、Vue `#dateCell="{ date, events, extra }"`，格子 `aria-label` 含当天事件数。 | `/calendar` 把接口事件映射为 `events` 并走格内渲染；右侧当日列表只做选中日详情，不再当格内事件的唯一展示。格内只画色点和数量；组件在自定义渲染之外仍输出标题列表，由 `.p2-calendar` 隐藏，标题保留在格子按钮的 `aria-label` 里。 |

## 审批工作流（v2.5.0 一流完整版）

库做展示 / schema / helpers；Admin 做路由、mock 写回和详情壳。两端共用同一套 `WorkflowTimelineStep`。Viewer 是树，Timeline 是 flatten，不是第二套时间线。

### 库 vs Admin

| 层 | 职责 | 本仓库落点 |
| -- | ---- | ---------- |
| Tigercat `3.0.3` | 扫读 + `ApproverSource` / `tasks` / `reduceWorkflowAction` / 完整 ActionBar / 纵向流程画布 Designer / `validateWorkflowDesigner`（`@expcat/tigercat-core/workflow-designer`）/ 字段权限 helpers / DetailShell `h-full` 粘底配方 | 包组件与纯函数；不要在页面重写第二套 Timeline 或半套 Inspector；详情壳桌面给有界高度，窄屏随主区滚动并留可操作的最小高度 |
| Admin | 路由、**Mock 通讯录 `resolveApprovers`**、ApprovalStore 全动作写回、**详情壳**（DetailShell + 字段权限 SchemaForm + 全量 ActionBar）、**Designer 页**（Inspector + 发布校验） | `ApprovalStore` / MockApi `contacts.ts`；详情页用库 `WorkflowDetailShell`；设计页直接吃库 `WorkflowDesigner` |

### 详情 IA

```text
[PageHeader 标题/状态]
[演示身份 switcher — 申请人 / 审批人 A/B/C / 抄送，写 X-Demo-Actor]
[WorkflowDetailShell flex-1 填满 main，body 自滚、ActionBar 钉底]
   header — 单号 / 状态 / 当前步骤
   form — SchemaForm(applyWorkflowFieldPermissions)；金额在 start 与财务节点 editable，字段模式按当前步骤的权限表与身份计算
   tabs — 默认「审批进度」WorkflowTimeline；「流程结构」WorkflowViewer（同一份 steps + tasks）
   action — sticky WorkflowActionBar：同意/拒绝/撤回/评论 + 更多(转交/加签 before|after/退回/退回修改)
```

默认不要同时堆 Viewer + Timeline。会签人在 `actors[]` / `tasks[]`，`children` 只表示并行 / 抄送 / 条件。有 `tasks[]` 时同意写到当前用户任务（会签按人累计）；无 `tasks` 时仍是 2.4.2 节点级。Tickets 页保持 Timeline + ActionBar，不要改成完整审批壳。

详情表单统一 `labelPosition="top"` / `label-position="top"`；手机 DetailShell 设 `min-h-[32rem]`，`md` 起回到 `min-h-0`，避免被页头和身份切换区挤空。未知审批 id 的页内空态不显示派生的「审批中」标签。

审批详情按 `currentStepKey` 查找节点（含嵌套节点），找不到时取活动节点。表单权限、按钮策略和签核方式都取自该节点。有任务列表时，只有持有该节点待办的用户可审批。待办按处理人 ID 或姓名匹配。可注册用户名的比较规则与 MockApi 一致，去除 .NET 定义的首尾空白后按 `OrdinalIgnoreCase` 比较非空标识。3.0.3 的 `WorkflowActionBar.onAction(item, payload)` 返回 `void`，确认层不会等待 API；页面自己锁定提交，失败保留表单及动作参数并提供重试。评论由页面自定义 Modal 提交，API 错误显示在 Modal 内，失败不关弹层、不清草稿，成功才关闭。详情切换 ID / 演示身份会取消旧读取并清空旧数据；跨标签身份通过 storage 事件同步，动作请求固定提交时身份。评论不校验或提交表单，成功后保留未提交草稿；SchemaForm 先校验再设 disabled。转交和加签通过真实通讯录驱动 `AssigneePicker`，失败时禁空选并提供重试；当前 `WorkflowAssigneePickerContext.onChange(actor)` 为单人回传，加签提交只取当前选中一人，确保界面和请求一致；加签位置取节点配置（缺省为前、后）与签核限制的交集并显式传给 `WorkflowActionBar`，交集为空数组时上游不渲染加签项，页面不再过滤动作或拦截提交。或签仅允许前加签，带任务的会签仅最后一名未审批人可后加签。发起弹层从通讯录生成处理人选项，标题 trim / 必填 / 120 字、说明 2000 字（发起表单没有金额字段，金额 32 字的限制在详情表单的「金额 / 天数」上），使用自定义页脚并防止重复提交。

操作入口还会判断依次签是否轮到本人。本人的 `active` 票可以直接操作；本人的票仍为 `pending` 时，只有同节点没有 `active` / `blocked` 票且它是首个 `pending` 票才开放操作。无任务列表时按当前节点的 `actor` 或 `actors` 判断，不依赖实例 `assignee`。

MockApi 在 `src/approvals.ts` 按[审批契约](api/approvals.md)校验操作人。常规推进时按深度优先顺序调用 Core 的 `reduceWorkflowAction`，归约后恢复树形结构与待办顺序并派生处理人。`end` / `condition` 的实例结束语义差异，以及退回目标走完前每次成功动作后的游标重落位，仍由 MockApi 按 .NET 契约桥接，见[审批契约](api/approvals.md)。

### Designer

`/workflow-designer` 直接使用 Tigercat 3.0.3 的 `WorkflowDesigner`：画布是摘要卡；点选后右侧 Inspector（标题/类型 + 四 Tab：审批人 / 操作按钮 / 表单权限 / 高级）。传入发起 `APPROVAL_DETAIL_SCHEMA`，字段权限矩阵才有行。节点下「在后方插入」加兄弟，不是 child。默认种子是请假/采购演示：条件分支 + 主管会签 + 财务会签 + 抄送 + 结束；会签人写 `actors[]` / `approverPolicy`。保存草稿 / 发布前跑 `validateWorkflowDesigner`（缺发起/结束、空审批人、无分支、按钮全关），阻塞项进页内 Alert 与库 banner，发布被拦住。下方 `WorkflowViewer` 绑定同一份 `steps`。Designer / Viewer 均从双端 `lazyTigercat` 子路径懒加载。草稿成功保存后刷新会恢复；存储失败明确提示，损坏 JSON 回到默认。主管种子使用真实演示联系人王经理 / 李总监。按钮“发布（本机演示）”只做校验和本机保存，成功反馈明确未发布到引擎。

### Do-NOT

- Flowable / Camunda / Activiti / BPMN 2.0 设计器
- 第二套 Timeline / Menu
- 组织 / 租户 / 字典作为 Tigercat 组件（Admin Mock 通讯录 + `resolveApprovers` 即可）
- 表单设计器（`SchemaForm` 只渲 schema，不是设计器）
- 库内 sticky ActionBar（sticky 由 Admin 贴底栏）
- 运行时加抄送选人器；并加签 / 减签 / 仅通知加签

## 内容、图库与媒体详情

`/content` 读取文章 `a1`；加载失败时提供重试，避免将默认正文误保存。编辑内容与附件一起保存，上传和选择按剩余 12 个附件名额计算，保存时禁编辑；取消上传会中止请求，重新加载恢复服务端文章。媒体读取 / 上传沿用 `media:view` / `media:upload`，内容保存仍只需登录。协作者为明确提示的本页备注。

`/gallery` 的示例相册和轮播保留，已保存图片从媒体 API 分页读取。卡片封面显式使用 `AspectRatio fit="cover"`，由 3.0.3 的比例盒定位内容层并裁切，不再另加 `overflow-hidden`；子级 `Image` 仍需 `h-full w-full` 填满其自身包装层。网格封面的 `Image` 统一传 `lazy`（原生 `loading="lazy"`，视口内的封面在布局后立即请求，轮播保持即时加载），并用 `placeholderRender`（Vue `#placeholder`）传 `absolute inset-0` 的静态色块代替默认转圈，屏外封面不再各挂一个动画。标注首次保存示例时转 PNG 上传，随后写入标注；写入失败保留已上传 ID 与形状，重试不重复上传。裁剪等待 `ready`，从 `getCropResult().blob` 上传输出图；`cropRect` 是显示坐标，不用它冒充输出像素。提交时禁关闭和重复提交，失败保留抽屉、成功刷新“已保存”。图库卡片的多动作、瀑布流与轮播需要现有组合，`Gallery` 仅提供图片集与当前索引，保持现有组合。

`/files` 每页 20 条，筛选和翻页清除旧选择。详情统一进入 `/files/:id`（`media:view`），双端 `page-map` 提供懒加载入口，Shell 高亮文件菜单并追加媒体详情面包屑，tags-view 复用文件管理标签。详情按 ID 读取，取消旧请求并清理旧数据，区分无效 ID / 404、403、加载失败与重试；展示元数据、只读标注和引用来源，使用 `CopyButton` 复制资源 URL 或站内链接。静态演示的上传框按默认白名单设置 `accept` 并列出格式。真实 API 模式允许选择部署配置扩展的格式，由服务端校验白名单和配对。两种模式均提示单文件上限 10 MB。MIME 或扩展名不受支持时，服务端分别返回「不支持的文件类型」或「不支持的文件扩展名」。文件上传失败保留原文件以重试，重复文件提供已有详情入口；删除前引用读取失败时禁止提交，普通删除与清理 Logo / 头像 / 文章附件的强制删除共用一个确认弹层。暗色使用主题 token。

附件选择沿用 FilesPage 的原生文件输入，两页的 `accept` 共用 `utils/media.ts` 中的 `FILE_UPLOAD_ACCEPT`，上传调用现有媒体 API，待处理列表只保存原文件、错误和请求取消句柄，成功媒体进入附件列表。数量校验在发请求前执行：已有 10 个再选 3 个会整批拒绝并提示剩余 2 个名额；处理中与失败项占用名额，失败项须重试或移除后再保存。取消与重新加载中止请求，并忽略迟到响应。编辑器、裁剪与标注继续从 `utils/lazyTigercat` 加载。

附件、Logo 与导入沿用原生文件输入，保留全局 StrictMode。rc.2 Upload 的 StrictMode 生命周期缺口（控制器随 ref 复用，effect 重放后已 dispose）在 3.0.2 已落地：React `Upload` 在 `useLayoutEffect` 里创建控制器，清理时置空，effect 重放会重新创建（`dist/chunk-ZXCW4UXM.mjs:262`）。页面没有迁回 `Upload`，现状由各页已实现的取消、重试、名额校验与焦点恢复决定。组件契约核对事实：Vue Upload 列表事件为 `update:fileList`，React 为 `onChange(file, fileList)`；`customRequest` 必须同步返回 `{ abort }`，不能返回 Promise；Vue `.d.mts` 仍没有声明实现里已 expose 的 `abort(uid?)`。
