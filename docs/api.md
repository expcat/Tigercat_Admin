# API 契约索引

本文只保留通用契约和端点索引。按需读取具体资源域，避免一次性加载所有 API 细节。运行、部署和健康检查背景见 [operations.md](operations.md)。

## 通用返回

JSON API 默认返回 `ApiResponse<T>`：

| 字段 | 说明 |
| ---- | ---- |
| `code` | 业务状态码；成功为 `200`，失败为 HTTP/业务错误码 |
| `message` | 提示信息 |
| `success` | 是否成功 |
| `data` | 具体数据；失败时通常为 `null` |

```json
{
  "code": 200,
  "message": "Success",
  "success": true,
  "data": {}
}
```

分页响应使用 `PagedResponse<T>`：`items`、`total`、`page`、`pageSize`。极大页码的分页偏移会安全截断，不发生整数溢出；各资源的 `pageSize` 上限见对应专题。静态 Mock 对空的 `pageSize`（空串或纯空白）回落各列表的默认页大小。

## 认证

需要登录的接口支持任一请求头：

- `X-Token: <TOKEN>`
- `Authorization: Bearer <TOKEN>`

Monitor / Chat SignalR（`/hubs/monitor`、`/hubs/chat`）使用同一套会话 token；浏览器 WebSocket 无法自定义头时用查询参数 `access_token`。

未登录通常返回 `401`，权限不足返回 `403`。权限码和入口权限见各专题。

.NET 的认证账号、管理用户与导入用户共用当前 provider 的 EF 用户表；禁用 / 删除与会话失效、即时权限读取和 Hub 连接边界见 [认证专题](api/auth.md#用户状态会话与权限变化)。

静态 Mock 的用户批量状态已覆盖权限、整批校验与当前标签页持久化；与 .NET 会话及事件的区别见 [用户管理](api/users.md)。

## 静态 Mock 数据规模

| 集合 | 初始规模与来源 |
| ---- | -------------- |
| 用户 | 48：3 条手写夹具加 `generateDemoUsers()` 的 45 条 |
| 审计日志 | 52：4 条手写夹具加 `generateDemoAuditLogs()` 的 48 条；后续操作会追加 |
| 通知 | 18：3 条手写夹具加 `generateDemoNotifications()` 的 15 条，之后还会按演示通知机制追加 |
| 工单 | 18：3 条手写夹具加 `generateDemoTickets()` 的 15 条 |
| 项目 | 18：8 条手写夹具加 `generateDemoProjects()` 的 10 条 |
| 日历 | 5 条手写夹具加 `generateDemoCalendarEvents()` 的 12 条，日期相对本机当天 |

生成器使用种子常量 `DEMO_CATALOG_SEED = 20261119`（只决定目录用户在当天内的时间抖动，不固定日历日）；当前标签页会话快照的根级字段 `catalogVersion` 记录目录版本，当前值为 `2026.12.13.1`，版本变化会重新播种。目录用户的 `createdAt` 按当前 UTC 日铺开，同一 UTC 日得到同一组日期。目录通知和目录审计按播种时钟的小时偏移生成。手写任务截止时间、手写项目起止日与动态、手写通知时间也相对播种当天；Mock 日历仍按本机日。`.NET` 的任务、项目和日历种子使用与 Mock 手写数据相同的日偏移，并且只在缺行时写入，已有数据库不回填。不给 `.NET` 补历史用户。JOB 的示例窗口与审批不属于这套相对日期。`editor / editor123` 与 `viewer / viewer123` 仅存在于 Mock，API 模式没有这两个可登录账号，也不渲染演示场景开关。

## OpenAPI

开发环境提供 Scalar 与 OpenAPI JSON，用来对照本文件和 [docs/api](api) 专题，不是第二份契约：

- OpenAPI JSON：`/openapi/v1.json`
- Scalar UI：`/scalar`

文档包含会话 token 安全方案：`Authorization: Bearer` 与 `X-Token`。生产默认不映射这两条路由：文档会列出内部模型、字段和错误形状，匿名读取等于公开 API 面。仅当 `OpenApi:Enabled=true` 时打开，并要求已登录（`LoginFilter`）。权威字段仍以本文件与专题为准。详见 [operations.md](operations.md)。

## 通用错误

| 状态码 | 常见含义 |
| ------ | -------- |
| `400` | 请求参数、枚举值、长度、格式或业务前置条件不合法 |
| `401` | 未登录、Token 无效、账号密码错误 |
| `403` | 登录用户缺少所需权限 |
| `404` | 资源不存在 |
| `409` | 唯一冲突、重复资源或被引用资源不能删除 |
| `429` | 登录失败次数过多进入账号锁定窗口，或同一 IP 触发认证接口限流 |
| `500` | 注册、创建工单或审批动作保存失败，返回固定提示，具体原因记入服务端日志 |
| `503` | Redis、审计日志或依赖暂不可用 |

典型错误：

```json
{
  "code": 404,
  "message": "资源不存在",
  "success": false,
  "data": null
}
```

查询参数的键和值、JSON 请求体里绑定到端点参数的字符串（对象的字符串属性、字典的键和值、以 `JsonElement` 接收的属性名和字符串值、数组的字符串元素）、multipart 表单的字段名、字段值、上传文件名和文件分节的 `Content-Type` 含 NUL 字符（U+0000）时，返回 `400`，`message` 为「请求参数不能包含 NUL 字符」。JSON 检查的是模型绑定得到的值，UTF-8 BOM 和请求 `charset` 声明的编码（如 `utf-16le`）与绑定使用同一份解码结果。普通请求对象只检查绑定到属性的值，同名成员绑定到同一属性时以最后一个值为准。以 `JsonElement` 接收的对象（如媒体标注数组中的对象）保留同名成员，每一项的属性名和字符串值都参与检查。

检查在路由匹配、CORS、限流和 Hub 鉴权之后执行。查询参数对所有到达这里的请求生效，未登录或路由未匹配时同样返回 `400`。JSON 请求体由模型绑定读取一次并反序列化，`Content-Type` 是 `application/json` 或 `+json` 类型时，在绑定之后、该端点的登录和权限校验之前检查。未匹配路由的请求体、不消费请求体的端点（如带正文的 `GET`、`POST /api/auth/logout`）和其他 `Content-Type` 的请求体不读取，照常返回原有响应。非法 JSON 仍由模型绑定返回 `400`。JSON 请求体超过 Kestrel 上限时返回 `413`，正文为空。multipart 表单在端点读取表单时检查，`POST /api/media` 先返回 `401`、`403`，之后才缓冲并解析表单。表单格式错误（缺少 boundary、分节头格式错误、`filename*` 含原始 NUL 字节）时返回 `400`，`message` 为「multipart 表单无法解析」。正文在闭合边界之前结束，或者缓冲请求体、解析表单时读写临时文件出错，返回 `500`。路径含 `%00` 和 multipart 请求体超过 Kestrel 上限时由 Kestrel 直接返回 `400`、`413`，不带 `ApiResponse<T>` 结构。

静态 Mock 对查询参数、字符串形式的 JSON 请求体和 `FormData` 检查 NUL。JSON 检查 `JSON.parse` 得到的值（对象的键、字符串值、数组元素），同名成员只保留最后一个。媒体标注的同名成员只有前值含 NUL 时，真实 API 返回 `400`，Mock 按后值继续处理。Mock 没有端点的参数声明，未知成员含 NUL 时返回 `400`，真实 API 照常处理。Mock 另有四处差异：路径的 `%00` 返回同一文案的 `400` 信封；检查在所有路由之前执行，不区分路由是否匹配、端点是否消费请求体，也不模拟上传先返回 `401`、`403` 的顺序；以 `Request` 对象自带的请求体和非字符串 body（如 `Blob`）不检查，`File.type` 在浏览器里不能含 NUL，文件分节 `Content-Type` 这一项不会触发；非法 JSON 仍按空对象交给各路由。

## 专题文档

| 资源域 | 文档 | 端点概览 |
| ------ | ---- | -------- |
| 健康、应用信息、认证、权限 | [api/auth.md](api/auth.md) | 匿名 `/api/health`（数据库、安全检查失败或条目带异常时返回固定说明）、`/api/info`、`/api/auth/*`（login / 2FA / forgot-password / permissions）、`/api/home` |
| 用户管理 | [api/users.md](api/users.md) | `/api/users`（显示名称空值排末尾、角色按 ID 升序）、批量删除、批量状态 |
| 角色与权限 | [api/roles.md](api/roles.md) | `/api/roles`、角色关联权限和用户按各自 ID 升序、权限列表 |
| 仪表盘统计、导出 | [api/dashboard-export.md](api/dashboard-export.md) | `/api/stats/*`、`/api/export/*`（users / roles / reports / overview，用户与角色导出沿用列表排序） |
| 审计日志 | [api/audit.md](api/audit.md) | `/api/audit-logs`（固定最近 1000 条窗口后筛选分页）、单条定位、导出、保留策略、清理（省略 `dryRun` 时为试运行） |
| 通知中心 | [api/notifications.md](api/notifications.md) | `/api/notifications`、创建广播（字段长度校验）、已读、批量已读 |
| 实时监控 | [api/monitor.md](api/monitor.md) | `/api/monitor/snapshot`，SignalR `/hubs/monitor`（REST 保留） |
| 任务面板 | [api/tasks.md](api/tasks.md) | `/api/tasks`（含负责人精确匹配、未完成筛选）、按 ID 详情、流转、完成 |
| 工单 | [api/tickets.md](api/tickets.md) | `/api/tickets`、状态流转、工单消息 |
| 审批 Mock | [api/approvals.md](api/approvals.md) | `/api/approvals`、通讯录 `/contacts`、`/resolve`、全动作写回（`tasks` / 加签 / 退回 / 撤回），按节点按钮策略校验意见，`nodeKey` 须指向进行中的节点，撤回和评论例外。错误优先级、嵌套游标、失效游标的退回候选、同人多票的名单状态与详情字段表示见专题 |
| 聊天坞 | [api/chat.md](api/chat.md) | `/api/chat/messages`，SignalR `/hubs/chat`（发送仍走 POST，回复回显截断到 2000 以内） |
| 评论 | [api/comments.md](api/comments.md) | `/api/comments`（`targetType=ticket\|project`） |
| 项目 | [api/projects.md](api/projects.md) | `/api/projects`、`/api/projects/{id}` |
| 日历 | [api/calendar.md](api/calendar.md) | `/api/calendar/events` |
| 内容文章 | [api/content.md](api/content.md) | `/api/content/articles`、保存草稿 / 发布、媒体附件引用 |
| 定时任务 | [api/jobs.md](api/jobs.md) | `/api/jobs` 查看需 `job:view`，新建、启停与编辑需 `job:edit`；`job:execute` 仅登记，尚无执行端点 |
| 数据导入 | [api/import.md](api/import.md) | `/api/import-jobs/preview`、真实用户 CSV 导入、只读逐行结果（均需 `user:create`） |
| 系统设置 | [api/settings.md](api/settings.md) | `/api/settings`、Key 精确匹配（区分大小写）、批量更新校验（含审计保留天数） |
| 媒体资源 | [api/media.md](api/media.md) | `/api/media`、上传（含可配置白名单与 MIME 配对、文件名长度校验、查重前的 SVG 声明尺寸校验）、图片标注持久化、内容读取、删除、孤儿清理（省略 `dryRun` 时为试运行，仅匹配无媒体记录的文件，Mock 无此类文件） |
| 动态菜单 schema | [api/menus.md](api/menus.md) | `GET /api/menus/schema`；节点 CRUD `POST/PUT/DELETE /api/menus/nodes`（含 iframe 地址校验） |

## 维护规则

- 新增或修改 API 端点、请求/响应字段、权限、错误码、事件、分页/排序规则时，同步更新本索引和对应专题。
- 没有合适专题时新增 `docs/api/*.md`，并在本索引与 [llm.md](llm.md) 登记。
- 不在 README 或 AGENT 中重复 API 细节；入口只保留导航和同步规则。
- 本索引同时是 [guide/backend.md](guide/backend.md) 方案 A 的参考契约；guide 不复写字段，字段变更后无需同步 guide。
