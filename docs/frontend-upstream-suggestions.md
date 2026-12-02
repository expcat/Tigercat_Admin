# Tigercat UI 上游修改建议

仅记录**当前仍开放**的上游改进指针。完整场景映射、对标、优先级和建议 API 以 [tigercat-upstream-requirements.md](tigercat-upstream-requirements.md) 为单一事实源，本文不复写细节。

已落地能力的本项目使用方式见 [frontend.md](frontend.md)。

## 当前状态

发布依赖清单与真实安装均为正式 npm `3.0.2`。rc.3 接入时 ADMIN-02 的 Upload、Funnel、FileManager、WorkflowActionBar 和 Tour 根因修复已通过安装包消费与图审闭合，来源及完整静态 E2E 158/158 结果见 [rc.3 接入与验收](frontend-rc3-validation.md)；按 3.0.2 复核，Upload 的 StrictMode 缺口已落地，Cron 摘要已为中文，两条不再列入。下表仅保留现有业务组合之外的能力指针。

## 待上游改进

| 增强 | 状态 | 需求指针 |
| ---- | ---- | -------- |
| 通知铃铛组合扩展 | 官方组件暂不能承接单项 toast、批量已读和查看全部，保留本地薄组合 | [需求 2.3](tigercat-upstream-requirements.md#notification-bell-actions) |
| 通知 toast 整条点击 | 顶层 `onClick` 只生成兼容按钮，Admin 保留单个 `actions` 查看动作 | [需求 2.4](tigercat-upstream-requirements.md#notification-toast-click) |
| Cron 数值子字段草稿校验 | 非整数草稿不进入组件校验，Admin 提交前已防护；中文摘要与范围表达已落地 | [需求 2.2](tigercat-upstream-requirements.md#cron-draft-validation) |
| 主题 dark 变体 | 3.0.2 插件未声明按类生效的 `dark` 变体，组件内 `dark:` 类跟随系统偏好，Admin 样式入口用 `@custom-variant dark` 兜底 | [需求 2.6](tigercat-upstream-requirements.md#theme-dark-variant) |
| 工作流归约的前加签与退回点 | P1，3.0.2 仍开放 | [需求 2.7](tigercat-upstream-requirements.md#workflow-reduce-addsign) |
| React Drawer 首次打开的焦点 | 日历页在下一帧聚焦标题输入框 | [需求 2.8](tigercat-upstream-requirements.md#drawer-initial-focus) |

SchemaForm 高级能力、人机验证码、图表基元精细联动仍推迟；不把已存在的 SchemaForm 渲染器列为缺口。

*新增缺口先写需求文档，再把开放项同步到本表；落地后从本表删除。*
