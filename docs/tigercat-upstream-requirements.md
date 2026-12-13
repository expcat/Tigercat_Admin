# Tigercat 上游组件需求

面向 Tigercat 组件库开发。本仓库包版本 `@expcat/tigercat-core` / `@expcat/tigercat-react` / `@expcat/tigercat-vue` `3.0.3`。下列条目均已按该版本的类型声明与实现复核。第 3 节是 2026-12 视觉升级中记录的主题与外观缺口。2.2、2.3、2.4、2.6、2.7、2.8 已在 3.0.3 落地，其中 2.6 经双端构建产物 CSS 核验，其余五项经 Admin 页面 e2e 断言验证，现按本文规则移除，用法见 [frontend.md](frontend.md)。

**单一事实源：** 这里记录「Admin 场景需要、但包侧尚未提供或能力不够」的上游需求；已落地的条目从本文删除，用法只写在 [frontend.md](frontend.md)。当前仍开放、需要立刻跟进的短清单在 [frontend-upstream-suggestions.md](frontend-upstream-suggestions.md)，该文件只做索引，不复写本文细节。

## 与 suggestions 的关系

| 文件 | 写什么 | 不写什么 |
| ---- | ------ | -------- |
| 本文 | 场景 → 缺口映射、对标依据、优先级、建议 API/行为 | 本仓库页面怎么用已有组件 |
| [frontend-upstream-suggestions.md](frontend-upstream-suggestions.md) | 当前待办条目的指针（状态 + 链到本文锚点） | 第二份需求正文 |
| [frontend.md](frontend.md) | 本仓库已采用的组件、workaround、双端约定 | 上游路线图 |

新缺口先写入本文对应小节，再把开放项同步到 suggestions；缺口落地后从 suggestions 删除，并从本文移除该条目。

## 对标依据（简要）

对照开源/商业 Admin 的**场景完整度**，不照搬品牌或产品域：

- Ant Design Pro / Arco Pro：Workplace + Analysis、高级筛选表、结果/异常页、描述列表可复制。
- Vue Vben Admin 5：锁屏、水印、命令面板、多标签、主题抽屉、**侧栏菜单搜索**、**内容区全屏**、页脚。
- Naive Admin / Soybean：精简 CRUD 工作台、空/错/加载路径完整。
- Refine：资源 CRUD + 权限边界清晰，不发明新业务域。

本仓库已覆盖多数 Pro 场景（Shell、用户/角色 CRUD、监控、工单、日历、内容、图库、任务、审计、导入、报表）。下面只列**组件库**缺口，不要求 Admin 新增无关产品模块。

## 优先级

| 级 | 含义 |
| -- | ---- |
| P0 | 挡住 Admin 去掉 workaround，或文档已承诺但包 API 盖不到 |
| P1 | 对标 Admin 的常见交互，有合理 API 即可加深现有页 |
| P2 | 增强体验或覆盖长尾组件能力，可等下一批 |

---

## 1. 表单

### 1.1 schema 高级能力 — P2（推迟：Admin 不做表单设计器）

- **场景：** 对标 Vben/Pro 的配置驱动表单。Admin **不**做表单设计器产品。
- **现状：** 已有 SchemaForm，审批发起弹层已采用；不能把 schema 渲染器列为缺失能力。
- **建议：** 只有现有 SchemaForm 无法覆盖明确需求时，再增强字段、校验或显隐等纯数据能力；不新增表单设计器或后台代码生成。

### 1.2 人机验证码组件 — P2（推迟：Admin 无明示需求）

- **场景：** 对标 Vben 滑块/点选验证码。Admin 登录已有 OTP 演示。
- **建议：** 若提供，做成无后端耦合的展示+回调组件；Admin 无明示需求前不接。

## 2. 高级 / 复合

### 2.1 图表基元联动 — P2（推迟：高层图已够用）

- **场景：** `/analytics` `ChartCanvas` 系列。
- **现状：** 点到为止，像素坐标预映射，Tooltip 未与轴精细联动。
- **建议：** 高层图已够用；基元若要生产级，补 axis↔tooltip 共享 scale 示例，而不是逼 Admin 自绘。

## 3. 视觉与主题

来自 2026-12 的 Admin 视觉升级，均按 3.0.3 的 `dist` 实现核对。每条都写了 Admin 当前的绕行做法，对应的全局 CSS 在双端 `src/index.css` / `src/style.css`，约定见 [frontend.md](frontend.md)；上游落地后删除条目和对应覆盖。

<a id="theme-overrides"></a>

### 3.1 ConfigProvider 接受主题覆盖 — P1

- **场景：** Admin 保留 `theme="modern"` 的圆角与动效，只换暗色的表面、边框和文字色，并让用户选的主色继续生效。
- **现状：** `ConfigProviderProps.theme` 是 `string`。预设 token 写进 `<head>` 里的 `<style data-tiger-theme-style>`，选择器是 `[data-tiger-theme-scope]`；应用样式表里对同名 token 的 `:root` / `.dark` 声明会被它盖掉。`ThemeConfig` 与 `defineTheme` 存在，但 ConfigProvider 不暴露。
- **当前处理：** `applyTheme` 把 7 个暗色 token 写成 `<html>` 的行内自定义属性，这是目前唯一稳定压过预设的位置。
- **建议：** `theme` 接受预设名或预设对象；或增加 `themeOverrides?: { light?: ThemeConfig; dark?: ThemeConfig }`，合并后写入同一个 style 标签。

<a id="page-background-token"></a>

### 3.2 页面底色 token — P1

- **场景：** 暗色下页面应暗于卡片，悬停底应亮于所在表面。
- **现状：** `layoutContentClasses` 是 `tiger-content bg-[var(--tiger-surface-muted)]`。modern 暗色的 `surface-muted`（`#1e293b`）亮于 `surface`（`#0f172a`），内容区比卡片亮，层次是反的。没有 `--tiger-bg-page`。
- **当前处理：** `#main-content-scroll { background-color: var(--tiger-bg-page) }`，`--tiger-bg-page` 是 Admin 自己的别名。
- **建议：** Content 背景读 `--tiger-bg-page`，缺省回落到 `surface-muted`；预设分别给出 page 与 surface，暗色 page 暗于 surface。

<a id="structural-border-token"></a>

### 3.3 结构边框与控件边框分开 — P1

- **场景：** modern 浅色的 `--tiger-border` 是 `#64748b`，作为输入框边界合适；用在容器外框和分隔线上，页面读起来像线框图。
- **现状：** 下列结构性边框都直接用全强度（或 80%）的 `--tiger-border`，没有属性或 token 可调：TaskBoard 的列与卡片（`border-[var(--tiger-border)]/80`）、`tiger-workflow-detail-shell` 的外框及头部与操作栏分隔线、Card `bordered` 变体（2px，NotificationCenter 用它做外框）、Splitter 分隔条（整条铺 `bg-[var(--tiger-border)]`）、ActivityFeed 条目、Calendar 外框、编辑器工具栏底边、Alert 四种类型的外框。Card 的页头分隔线、List 的 `split`、Descriptions 的 `bordered` 已经是 30%。
- **当前处理：** 逐个用页面类或全局规则收成 `color-mix(in srgb, var(--tiger-border) 30%, transparent)`。Alert 没有专属类或 data 属性，只能按 `alertBaseClasses` 的类名组合识别根节点，并用 `:has()` 取图标的语义色。Splitter 分隔条没有稳定类名，只能匹配 `cursor-col-resize`。
- **建议：** 增加结构边框 token（例如 `--tiger-border-subtle`，默认取 `--tiger-border` 的 30%），容器外框和分隔线读它，输入类控件继续读 `--tiger-border`。Alert 外框按类型取语义色的淡色，并给根节点一个稳定钩子（`data-tiger-alert` 与 `data-type`）。Splitter 提供 `tiger-splitter-gutter` 类，分隔条画成居中的 1px 线，命中区域保持不变。

<a id="outline-button-width"></a>

### 3.4 描边按钮边宽，DataExport 的变体 — P1

- **场景：** 一页里有多个次要动作时，2px 主色描边和主按钮抢权重。仪表盘、报表、审计各有一组三颗导出按钮。
- **现状：** outline 变体写死 `border-2 border-[var(--tiger-primary)]`，没有边宽变量。DataExport 内部固定 `resolveButtonClasses({ variant: "outline", size: "sm" })`，`DataExportProps` 没有 `variant` / `size`，`className` 只追加在容器上。
- **当前处理：** 全局规则把同时带 `border-2` 和主色或错误色文字、边框类的 `button` 改为 1px。页面自有的重复次要动作改用 `ghost`。导出按钮只能保持描边。
- **建议：** outline 边宽改为变量（例如 `--tiger-button-outline-width`）。DataExport 增加 `variant` 与 `size`，默认值不变。

<a id="table-tokens"></a>

### 3.5 Table 的 token 链、固定列、列锁与分页 — P1

- **场景：** 用户、角色等带固定列和斑马纹的表格，放在页面底色上。
- **现状：**
  - 类名只读 `--tiger-table-*`，回落到 `surface` / `surface-muted`；`dist` 里没有 `--tiger-component-table-*`，按组件 token 命名写的覆盖无效。
  - 普通 `td` 没有背景，固定列是不透明色；表格直接放在与 `surface` 不同的页面底色上时，两者对不上。
  - `columnLockable` 为真时每列常驻一个锁按钮，表头很挤。
  - Pagination 的每页条数是原生 `<select>`，`size` 只改高度和字号，没有换成库内 Select 的属性或插槽。
- **当前处理：** 用页面类 `.p2-table-toolbar-stack` 把工具栏、表格和分页包成一张 `surface` 底的卡片，让透明单元格透出的颜色等于固定列的底色。未锁定列的锁按钮按 `aria-label^="锁定"` 设为透明，表头悬停或获得焦点时显示。分页选择器未处理。
- **建议：** 非固定单元格与固定单元格使用同一种不透明底色算法，表格包装层铺 `--tiger-table-bg`；文档写明实际读取的变量名。列锁增加「悬停或聚焦才显示未锁定图标」的模式，已锁定列保持可见。Pagination 的条数选择器换成库内 Select，或提供渲染插槽。

<a id="menu-item-appearance"></a>

### 3.6 Menu 的选中形态与类名钩子 — P1

- **场景：** 侧栏需要内缩的圆角选中条、弱于选中态的悬停底，以及圆角与其他输入框一致的搜索框。
- **现状：** `menuItemSelectedLightClasses` / `menuItemSelectedDarkClasses` 是通栏的 `bg-[var(--tiger-outline-bg-hover)]`，没有圆角；`--tiger-outline-bg-hover` 同时是下拉高亮色，不能全局改。`menuSearchInputClasses` 写死 `rounded` 和实色边框。`MenuProps` 只有 `className`、`searchable`、`searchPlaceholder`。折叠后弹出的子菜单挂在侧栏之外，没有可用的类名。
- **当前处理：** 只在 `#main-sidebar` 下按 `data-tiger-menuitem` / `data-tiger-selected` 覆盖外边距、圆角、字号和悬停底；折叠弹出的子菜单保持组件默认。
- **建议：** 增加 `appearance="inset"`，或 `itemClassName` / `selectedClassName` / `searchClassName` / `popupClassName`；选中底色改为独立 token（例如 `--tiger-menu-item-active-bg`）。

<a id="calendar-cell-titles"></a>

### 3.7 Calendar 自定义格子时的标题列表 — P1

- **场景：** 月视图同时传 `events` 和 `dateCellRender`（Vue `#dateCell`），页面只画色点和数量。
- **现状：** 自定义内容之外仍然渲染 `ul > li` 标题列表，没有关闭开关；标题在 83px 宽的格子里被截断，375px 下格子只有 24px 宽。全屏模式的周数列和横向间距在窄屏不收缩，星期标题折成两行。格子的键盘操作只有方向键、Home / End、PageUp / PageDown，Enter 不触发自定义内容里的 Popover。
- **当前处理：** `.p2-calendar [data-tiger='calendar'] ul { display: none }`，标题保留在格子按钮的 `aria-label` 里。
- **建议：** 存在 `dateCellRender` 时不再渲染标题列表，或增加 `showEventTitles`。全屏模式在窄屏减小间距。

<a id="card-shadow-hoverable"></a>

### 3.8 Card 的默认阴影与 hoverable 钩子 — P2

- **现状：** `default` 变体没有阴影，也没有阴影 token；想要很轻的浮起只能换成 `shadow` 变体（md 阴影）。`hoverable` 只多输出 `hover:shadow-[var(--tiger-shadow-lg)]` 和 `hover:-translate-y-1` 两个工具类，没有类名或 data 属性；抬起用的是 `translate` 属性，卡片的 `transition` 列表里没有它，位移没有过渡。
- **当前处理：** `@layer components` 里给主内容区的 `.tiger-card-variant-default` 加 `--p2-card-shadow`；用 `hover\:-translate-y-1` 识别可悬停卡片并补上 `translate` 过渡。
- **建议：** 默认变体读 `--tiger-card-shadow`（缺省 none，由预设给值）。`hoverable` 输出 `data-tiger-hoverable`，并把 `translate` 加进过渡属性。

<a id="header-inline-controls"></a>

### 3.9 顶栏内嵌控件：FloatButton、Dropdown 触发器、Badge — P2

- **现状：** `FloatButton` 的 `type` 只有 `primary` / `default`，`default` 带 1px 边框、圆形和 `shadow-lg`，`floating={false}` 时也一样。`getDropdownTriggerClasses` 写死 `h-full`，并带 `[:where(&)]:bg-transparent`；后者在 utilities 层，调用方写在 `@layer components` 里的悬停底色会输给它。Badge 的定位类是 `absolute -top-1 -end-1`，没有偏移属性，数字会压住 20px 的图标。
- **当前处理：** 顶栏客服入口改用 `Button variant="ghost"`；触发器高度和悬停底色写成未分层规则；角标用 `standalone` 的 Badge 自行定位。
- **建议：** FloatButton 增加 `type="ghost"`，或在 `floating={false}` 时默认方形、无边框、无投影。Dropdown 触发器不带 `h-full`，背景重置只在调用方没有给背景时生效。Badge 增加 `offset`。

<a id="tag-tokens-nav-variant"></a>

### 3.10 Tag 的变量与导航形态 — P2

- **现状：** `dist` 里没有任何 `--tiger-tag-*`，按该命名写的覆盖无效；Tag 底色取自 outline-hover、`surface-muted` 和 `error-bg`。`tagBaseClasses` 带 `border`，没有无边框的导航形态。
- **当前处理：** 不改 Tag 颜色。多标签栏不再用 Tag，改为自绘的 32px 页签。
- **建议：** Tag 背景改为 `var(--tiger-tag-<variant>-bg, <当前值>)`。是否提供导航形态由上游决定，Admin 不依赖它。

<a id="avatar-children-color"></a>

### 3.11 Avatar 仅有 children 时的着色 — P2

- **现状：** 只有传 `bgColor` / `textColor` 才上色。只传 children（首字母）时使用 `surface-muted` 灰底；调用方 `className` 里的背景类与默认类同权重，样式表里默认类更靠后，所以不生效。
- **当前处理：** 页面显式传 `bgColor="primary"`、`textColor="primaryForeground"`。
- **建议：** 调用方传入的背景类应压过默认灰底；或提供按文本生成底色的选项。

<a id="modal-cancel-variant"></a>

### 3.12 Modal 默认页脚的取消按钮 — P2

- **现状：** 默认页脚的取消按钮固定为 `variant="secondary"`，没有 `cancelVariant`；要换变体只能用 `footer` 渲染函数重写整个页脚。
- **当前处理：** 未改，沿用默认页脚。
- **建议：** 增加 `cancelVariant`。

<a id="activity-feed-density"></a>

### 3.13 ActivityFeed 的紧凑密度 — P2

- **现状：** 条目外观写死在 `activityFeedItemSurfaceClasses`：圆角卡片、阴影、悬停上浮 2px、`p-4`。30 条时页面很长，日志读起来像一叠卡片。时间轴圆点的位置写在 `.tiger-timeline` 的行内变量 `--tiger-timeline-anchor-center` 上，按 16px 内边距计算。
- **当前处理：** 全局规则去掉阴影和悬停位移，上下内边距改为 8px，并用 `!important` 重算行内的锚点变量，让圆点仍对准头像。
- **建议：** 增加 `density="comfortable" | "compact"`；compact 无阴影、无位移、内边距减半，锚点随之计算。

<a id="gauge-gantt"></a>

### 3.14 Gauge 的小尺寸表现，Gantt 进度层 — P2

- **现状：** GaugeChart 的 `showTicks` 默认开，144px 高时刻度压在弧上。指针和轴心每次都画，数值固定在圆心下方 `radius * 0.35`，没有隐藏指针或移动数值的属性；高度不足时数值压住轴心。Gantt 的 `ganttProgressClasses` 用文字色 20% 叠在任务色上，`showProgress` 打开后色条发灰。
- **当前处理：** 监控页的仪表改为高 200、`padding` 8、`showTicks={false}`。定时任务的甘特关掉 `showProgress`，百分比留在表格。
- **建议：** Gauge 增加 `showPointer` 与数值位置属性，高度不足时默认不画刻度。Gantt 进度层改为同色加深，或提供 `progressOpacity`。

<a id="popover-descriptions-layout"></a>

### 3.15 Popover 触发器宽度，Descriptions 标签底色 — P2

- **现状：** Popover 根节点是 `inline-block`，触发器是 `inline-flex`；子元素写 `w-full` 仍然按内容收缩，列表里的触发按钮宽度参差。Descriptions 的标签格把 `bg-[var(--tiger-surface-muted)]` 写在类里，不加 `bordered` 时是一列没有边框的灰块。
- **当前处理：** 用页面类把 Popover 根节点和触发器改成块级通栏。标签格用 `labelStyle` 改成透明底。
- **建议：** Popover 增加 `block`。Descriptions 在非 `bordered` 时标签格不铺底色。

<a id="editor-toolbar-icons"></a>

### 3.16 编辑器工具栏的默认图标 — P2

- **现状：** `createDefaultRichTextToolbar` 与 Markdown 的默认工具项只有 `label` / `tooltip`，没有 `icon`。桌面是两行汉字（约 81px 高），窄屏更密。
- **当前处理：** 未改工具条，页面不自绘第二套；窄屏让工具栏横向滚动。
- **建议：** 默认工具项带 `icon`，文字留给 `tooltip` 和可访问名称。

<a id="action-bar-menu-flip"></a>

### 3.17 WorkflowActionBar「更多」菜单的翻转 — P2

- **现状：** 操作栏贴在工作区底部时，「更多」菜单仍向下展开，盖住页脚；没有方向属性，也不按可用空间翻转。
- **当前处理：** 未处理。菜单没有被裁切，功能可用。
- **建议：** 菜单按可用空间向上翻转，或提供 `placement`。

## 4. 本次不纳入的额外范围

- 当前已有动态菜单管理与审批工作流；不把它们列为未实现。不给现有域之外新增部门、岗位、字典、租户等产品域。
- 运行时 i18n 语言包切换（本仓库只加载 `zhCN` + `appText`）。
- .NET 已有 2FA / 忘记密码端点，见 [认证契约](api/auth.md)；真实 TOTP、短信 / 邮件投递推迟。
