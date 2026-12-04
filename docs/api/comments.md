# 评论 API

返回结构、认证头和通用错误见 [../api.md](../api.md)。本组接口均需登录（`RequireLogin`），不额外校验权限码。

评论是通用资源，`targetType` 目前为 `ticket` 或 `project`。工单页的 `CommentThread` 使用 `targetType=ticket`；项目详情使用 `targetType=project`。

读写都按 .NET 空白规则裁剪 `targetType` 和 `targetId` 的两端，去掉 U+0085，保留 U+FEFF。`targetType` 再转小写。

## 对象

`CommentResponse`（对齐 `CommentThread` 节点）：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `id` | string | 评论 ID |
| `content` | string | 正文 |
| `user` | object | `{ name }`，创建时取当前用户显示名，否则用户名 |
| `time` | string | 展示时间 `yyyy-MM-dd HH:mm`，服务器本地时间 |

评论时间按 UTC 保存，输出时由服务端换算成服务器本地时间，`time` 是不带时区标记的本地墙钟，格式是 `yyyy-MM-dd HH:mm`。双端的 `CommentThread` 组件按浏览器本地时间解析，再按界面语言格式化。中文界面例如 `2026/11/25 02:30:00`。接口时间落在浏览器时区的夏令时跳时区间时，浏览器会将其解析为跳时后的时间。MockApi 输出浏览器本地时间。升级前在非 UTC 时区的服务器上写入的 SQLite 开发库存量值见[运维指南的数据库一节](../operations.md#数据库)。

## 端点

| 方法与路径 | 权限 | 参数 / 请求体 | `data` | 错误 |
| ---------- | ---- | ------------- | ------ | ---- |
| `GET /api/comments` | 登录 | Query：`targetType`（`ticket` \| `project`）、`targetId` 必填 | 评论数组，按时间升序 | `400` 无效 `targetType` 或缺少 `targetId` |
| `POST /api/comments` | 登录 | Body：`targetType`、`targetId`、`body` | 新建评论对象 | `400` 目标类型非法、目标 ID 或正文为空、长度超限 |

请求体字段名是 `body`，响应字段名是 `content`，以便直接交给 `CommentThread` 的 `nodes`。
