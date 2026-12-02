# Tigercat 上游组件需求

面向 Tigercat 组件库开发。本仓库包版本 `@expcat/tigercat-core` / `@expcat/tigercat-react` / `@expcat/tigercat-vue` `3.0.2`。下列条目均已按该版本的类型声明与实现复核。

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

<a id="cron-draft-validation"></a>

### 2.2 Cron 数值子字段草稿不进入组件校验 — P2（3.0.2 开放项）

- **场景：** Jobs 使用 CronEditor 配置调度，界面为中文。3.0.2 的 `zhCN.cronEditor` 已带摘要文案，`describeCronExpression('0 2 * * *', zhCN)` 返回「执行时间：分钟：0，小时：2，每天，每月。」，范围写作 `0–59`；Admin 双端经 `ConfigProvider` 的 `locale` 取到中文摘要，英文摘要与范围展开两项已落地，从本条移除。
- **草稿缺口：** 数值子字段（值、范围起止、步长）填入非整数（如 `bad`）并失焦后，表达式仍是旧值，组件不显示错误，`onValidate` / `@validate` 也不触发。双端浏览器在 3.0.2 已复现：分钟填 `bad` 后表达式保持 `0 2 * * *`，不拦截时会提交旧表达式。`validateCronExpression('0 0 31 2 *').valid` 仍为 `true`、`nextCronRun` 为 `null`，页面保留其合法性。
- **当前处理：** Admin 继续用组件与 Core 校验，提交前用 `parseOptionalInt` 检查 CronEditor 内 `inputmode="numeric"` 的当前值，非法时拦截并聚焦；每次打开 Drawer 更新组件 key，取消后重开从默认 / 已保存值重建草稿。没有复制 Cron 解析器或摘要翻译。
- **建议：** 组件的校验包含所有当前子字段草稿，并在非法草稿时发出校验结果、显示对应错误；不引入运行时语言切换。验收与顺序见 [UP-09](../Roadmap.md)。

<a id="notification-bell-actions"></a>

### 2.3 通知铃铛组合扩展 — P1（保留现有业务行为后再迁移）

- **场景：** Header 展示最近五条通知和未读数；打开时刷新，单条点击关闭 Popover 并显示带「查看」动作的 toast，动作跳转通知中心并关闭 toast；另有「全部已读」和「查看全部通知」。整条 toast 点击缺口见 2.4。
- **实装依据：** 3.0.2 React `/NotificationBell` 类型为 `items?: NotificationItem[]`、`locale?: Partial<TigerLocale>`、`onItemReadChange(item, read)` 加根元素 HTML 属性；Vue 只声明这三个 prop 与 `item-read-change` 事件，没有受控 `open`。两端内部均只将单项已读事件透传给 NotificationCenter。Core 的简化类型不能替代框架包实装类型。
- **缺口：** 无单项点击回调、查看全部 / 批量已读入口与回调、完整受控打开和双端一致的打开事件；也无法定制触发器以保留中文可访问名、40px Header 布局和 `data-tour`。只靠已读回调推断点击会改变业务语义，且已读项无法触发原有 toast。
- **建议：** 在现有组件上提供上述回调与 trigger / footer 扩展点，保留 `onItemReadChange`；加载状态和空态允许由调用方提供。数据请求、路由、toast 类型与 `notification.actions` 仍由 Admin 负责，不把业务依赖放进库。
- **当前处理：** Admin 继续使用本地 Popover / Badge / Button 组合。验收应覆盖未读与已读项的 toast、查看动作、批量已读持久化、查看全部、打开刷新以及 Esc 焦点恢复。

<a id="notification-toast-click"></a>

### 2.4 通知 toast 整条点击 — P1（3.0.2 实装缺口）

- **实装依据：** 3.0.2 两端 `NotificationContainer` 仅为顶层 `onClick` 渲染一个兼容动作按钮（React `dist/chunk-TODDHP4C.mjs:83`），容器没有点击处理；同时传 `actions` 会出现两个「查看」。浏览器与已安装包源码已核对。
- **当前处理：** Admin 仅传 `actions`，保留一个「查看」及点击后导航、关闭行为。历史文档所述整条点击当前不可用，不添加 DOM 代理或另一套 toast 实现。
- **建议：** 上游区分 toast 容器点击与操作按钮，并明确两者组合规则；支持整条点击后，再恢复 Admin 的整条导航验收。

<a id="theme-dark-variant"></a>

### 2.6 Tailwind 插件未声明按类生效的 dark 变体 — P1（3.0.2 实装缺口）

- **场景：** 组件库的 `dark:` 工具类应与预设写入的 `.dark` token 块同步。Admin 在根节点切换 `.dark`（显式 light / dark，或跟随系统）。
- **实装依据：** 已安装 `@expcat/tigercat-core` `3.0.2` 的 `dist/tailwind.js` 里，`createTigercatPlugin` 只 `addBase` 写入 `:root` / `.dark` 变量并扩展 theme，没有声明 `dark` 变体；`tigercat-react` `dist/chunk-2LR5H2HU.mjs` 与 `tigercat-vue` `dist/chunk-BYQ6US6W.mjs` 的 TaskBoard 超限样式输出 `dark:bg-red-950/30`、`dark:border-red-900/30`。Tailwind v4 默认把 `dark:` 编译进 `@media (prefers-color-scheme: dark)`，也不读取 `tailwind.config.js`。Admin 构建产物里这些 `dark:` 规则都包在该媒体查询内；浏览器已复现同一机制：系统浅色 + 应用暗色时，页面里的 `dark:text-red-400` 不生效。
- **当前处理：** Admin 双端样式入口在 `@import "tailwindcss"` 后写 `@custom-variant dark (&:where(.dark, .dark *));`，并删除不再被读取的 `tailwind.config.js`，见 [frontend.md「技术基线」](frontend.md#技术基线)。
- **建议：** 插件内声明与 `.dark` token 块一致的 `dark` 变体，或在接入文档中把 `@custom-variant dark` 列为必需步骤；消费方切换 `.dark` 时，组件内的 `dark:` 类应随之生效。

<a id="workflow-reduce-addsign"></a>

### 2.7 工作流归约在前加签与退回点上的三处行为 — P1（3.0.2 实装缺口）

- **场景：** 审批的前加签、后加签、`direct` 退回与或签通过。Admin 的写回契约见 [approvals.md](api/approvals.md) 动作表：会签节点在被暂停的任务解除前不会完成后加签；或签通过时多层前加签一起取消；退回点指向的节点被取消时清空退回点。
- **实装依据：** 已安装 `@expcat/tigercat-core` `3.0.2` 的 `dist/chunk-STHVIMWP.js`。`applyAddsign`（`:1841`）在后加签时只用 `isOpenTask` 统计 `pending`、`active`，原节点只剩被暂停的任务时也置为 `approved` 并立即开启后加签。`cancelStaleBeforeAddsigns`（`:1731`）只匹配 `origin.fromNodeKey` 等于原节点的直接派生前加签，挂在前加签节点上的内层残留。`completeNode`（`:1510`）在或签通过时直接 `enterNode` 消费 `resumeToNodeKey`，退回点指向已取消的前加签时重新进入该节点。
- **当前处理：** MockApi `src/approvals.ts` 在 `reduceWorkflowAction` 之后按 .NET 的结果补正（`holdAddsignAfter`、`cancelStaleBeforeAddsigns`、`parkOnReturnTarget`）；生产写回走 .NET `ApprovalStore`，不依赖库归约，所以不阻塞生产路径。见 [frontend.md「审批工作流」](frontend.md#审批工作流v250-一流完整版)。
- **建议：** 后加签把 `blocked` 任务计入未完成；取消前加签沿 `origin.fromNodeKey` 递归；`completeNode` 消费退回点前检查目标节点是否已取消。验收按 approvals.md 的前加签规则与「退回点作废后的游标」判定表。

<a id="drawer-initial-focus"></a>

### 2.8 React Drawer 首次打开时未聚焦 `initialFocus` 目标 — P1（3.0.2 实装缺口）

- **现象。** 日历页指定 `#calendar-title` 后，移除页面的手动聚焦，首次打开「新建事件」时焦点落在关闭按钮，再次打开才落到标题输入框。Vue 的 `initial-focus` 首次即生效。
- **实装依据。** React 包 `dist/chunk-VSMPTD76.mjs:131-155,270-281` 中，`open` 为真即允许渲染。顶层 `OverlayPortal` 在布局 effect 中把内容登记到 outlet，随后由 outlet 挂载对话框（`dist/chunk-DAG3V2MV.mjs:27-29,45-58`）。Drawer 首次查找焦点目标时 `dialogRef.current` 仍为空，挂载后 `[open, initialFocus]` 没有变化，选择器不会重新求值。
- **建议。** 对话框 DOM 挂载后再解析 `initialFocus`。调用方只传选择器时，首次打开和再次打开均应聚焦指定输入框。

## 3. 本次不纳入的额外范围

- 当前已有动态菜单管理与审批工作流；不把它们列为未实现。不给现有域之外新增部门、岗位、字典、租户等产品域。
- 运行时 i18n 语言包切换（本仓库只加载 `zhCN` + `appText`）。
- .NET 已有 2FA / 忘记密码端点，见 [认证契约](api/auth.md)；真实 TOTP、短信 / 邮件投递推迟。
