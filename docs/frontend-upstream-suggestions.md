# Tigercat UI 上游修改建议

仅记录**当前仍开放**的上游改进指针。完整场景映射、对标、优先级和建议 API 以 [tigercat-upstream-requirements.md](tigercat-upstream-requirements.md) 为单一事实源，本文不复写细节。

已落地能力的本项目使用方式见 [frontend.md](frontend.md)。

## 当前状态

发布依赖清单与真实安装均为正式 npm `3.0.3`。rc.3 接入时 ADMIN-02 的 Upload、Funnel、FileManager、WorkflowActionBar 和 Tour 根因修复已通过安装包消费与图审闭合，来源及完整静态 E2E 158/158 结果见 [rc.3 接入与验收](frontend-rc3-validation.md)；按 3.0.2 复核，Upload 的 StrictMode 缺口已落地，Cron 摘要已为中文，两条不再列入。3.0.3 复核确认需求 2.2、2.3、2.4、2.6、2.7、2.8 均已落地并从本表删除，页面证据见 [ops-workflows](../e2e/ops-workflows.spec.ts) 的 Jobs 与铃铛用例、[approvals](../e2e/approvals.spec.ts)、[demo-static](../e2e/demo-static.spec.ts) 的后加签回归和 [overlay-focus](../e2e/overlay-focus.spec.ts) 的日历焦点用例，dark 变体另经双端构建产物核验。下表仅保留现有业务组合之外的能力指针。

## 待上游改进

| 增强 | 状态 | 需求指针 |
| ---- | ---- | -------- |

SchemaForm 高级能力、人机验证码、图表基元精细联动仍推迟；不把已存在的 SchemaForm 渲染器列为缺口。

*新增缺口先写需求文档，再把开放项同步到本表；落地后从本表删除。*
