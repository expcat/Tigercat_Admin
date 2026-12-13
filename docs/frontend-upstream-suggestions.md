# Tigercat UI 上游修改建议

仅记录**当前仍开放**的上游改进指针。完整场景映射、对标、优先级和建议 API 以 [tigercat-upstream-requirements.md](tigercat-upstream-requirements.md) 为单一事实源，本文不复写细节。

已落地能力的本项目使用方式见 [frontend.md](frontend.md)。

## 当前状态

发布依赖清单与真实安装均为正式 npm `3.0.3`。rc.3 接入时 ADMIN-02 的 Upload、Funnel、FileManager、WorkflowActionBar 和 Tour 根因修复已通过安装包消费与图审闭合，来源及完整静态 E2E 158/158 结果见 [rc.3 接入与验收](frontend-rc3-validation.md)；按 3.0.2 复核，Upload 的 StrictMode 缺口已落地，Cron 摘要已为中文，两条不再列入。3.0.3 复核确认需求 2.2、2.3、2.4、2.6、2.7、2.8 均已落地并从本表删除，页面证据见 [ops-workflows](../e2e/ops-workflows.spec.ts) 的 Jobs 与铃铛用例、[approvals](../e2e/approvals.spec.ts)、[demo-static](../e2e/demo-static.spec.ts) 的后加签回归和 [overlay-focus](../e2e/overlay-focus.spec.ts) 的日历焦点用例，dark 变体另经双端构建产物核验。

2026-12 视觉升级按 3.0.3 的实现记录了 17 项主题与外观缺口（需求文档第 3 节）。每一项本仓库都已有可用的处理，集中在双端全局 CSS 和少量页面写法里，不阻塞功能；上游落地后删掉对应覆盖。P1 是影响全站观感或需要较脆的选择器才能绕过的项，P2 是局部项。

## 待上游改进

| 增强 | 状态 | 需求指针 |
| ---- | ---- | -------- |
| ConfigProvider 接受主题覆盖 | P1。预设写在 style 标签里，应用只能用 `<html>` 行内变量覆盖；`applyTheme` 在暗色下写 7 个 token | [需求 3.1](tigercat-upstream-requirements.md#theme-overrides) |
| 页面底色 token | P1。预设没有页面层；Admin 自建 `--tiger-bg-page` 等别名，并改写 `Content` 的底色 | [需求 3.2](tigercat-upstream-requirements.md#page-background-token) |
| 结构边框与控件边框分开 | P1。两者共用 `--tiger-border`；结构外框逐个组件收成 30% | [需求 3.3](tigercat-upstream-requirements.md#structural-border-token) |
| 描边按钮边宽，DataExport 的变体 | P1。`outline` 是 2px 边，按工具类组合选择器改成 1px；DataExport 的按钮不能改变体和尺寸 | [需求 3.4](tigercat-upstream-requirements.md#outline-button-width) |
| Table 的 token 链、固定列、列锁与分页 | P1。固定列不透明而普通单元格透明；用页面类把表格包成卡片，并隐藏未锁定列的锁按钮；分页的每页条数仍是原生 select | [需求 3.5](tigercat-upstream-requirements.md#table-tokens) |
| Menu 的选中形态与类名钩子 | P1。侧栏靠 `data-tiger-menuitem` 属性改成内缩圆角条；折叠弹出层未处理 | [需求 3.6](tigercat-upstream-requirements.md#menu-item-appearance) |
| Calendar 自定义格子时的标题列表 | P1。自定义渲染之外仍输出标题列表，用 `.p2-calendar` 隐藏 | [需求 3.7](tigercat-upstream-requirements.md#calendar-cell-titles) |
| Card 的默认阴影与 hoverable 钩子 | P2。主内容区卡片的阴影和悬停过渡由全局 CSS 补 | [需求 3.8](tigercat-upstream-requirements.md#card-shadow-hoverable) |
| 顶栏内嵌控件：FloatButton、Dropdown 触发器、Badge | P2。客服入口改用 ghost `Button`；账号触发器的悬停底需写在层外；角标靠独立 `Badge` 定位 | [需求 3.9](tigercat-upstream-requirements.md#header-inline-controls) |
| Tag 的变量与导航形态 | P2。多标签条改为自绘页签，不用 `Tag` | [需求 3.10](tigercat-upstream-requirements.md#tag-tokens-nav-variant) |
| Avatar 仅有 children 时的着色 | P2。字母头像显式传 `bgColor` / `textColor` | [需求 3.11](tigercat-upstream-requirements.md#avatar-children-color) |
| Modal 默认页脚的取消按钮 | P2。保持组件默认，未处理 | [需求 3.12](tigercat-upstream-requirements.md#modal-cancel-variant) |
| ActivityFeed 的紧凑密度 | P2。全局 CSS 去阴影、收内边距，并重算时间线锚点 | [需求 3.13](tigercat-upstream-requirements.md#activity-feed-density) |
| Gauge 的小尺寸表现，Gantt 进度层 | P2。Monitor 仪表加高并关刻度；Jobs 关掉进度层 | [需求 3.14](tigercat-upstream-requirements.md#gauge-gantt) |
| Popover 触发器宽度，Descriptions 标签底色 | P2。日历日程行用页面类撑满；工单用 `labelStyle` 去掉标签底 | [需求 3.15](tigercat-upstream-requirements.md#popover-descriptions-layout) |
| 编辑器工具栏的默认图标 | P2。保持文字按钮，未处理 | [需求 3.16](tigercat-upstream-requirements.md#editor-toolbar-icons) |
| WorkflowActionBar「更多」菜单的翻转 | P2。吸底时菜单仍向下展开，未处理 | [需求 3.17](tigercat-upstream-requirements.md#action-bar-menu-flip) |

SchemaForm 高级能力、人机验证码、图表基元精细联动仍推迟；不把已存在的 SchemaForm 渲染器列为缺口。

*新增缺口先写需求文档，再把开放项同步到本表；落地后从本表删除。*
