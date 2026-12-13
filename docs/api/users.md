# 用户管理 API

返回结构、认证头和通用错误见 [../api.md](../api.md)。本组接口均需登录并按端点校验权限。

## 对象

`UserItemResponse`：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `id` | number | 用户 ID |
| `username` | string | 用户名 |
| `displayName` | string \| null | 显示名称 |
| `status` | number | `0`=Active，`1`=Disabled |
| `avatarMediaId` | number \| null | 头像媒体资源 ID |
| `avatarUrl` | string \| null | 头像内容 URL。未设置头像时为 `null`。与媒体对象的 `url` 同一种形式：未配置 `Media:PublicBaseUrl` 时为 `/api/media/{publicId}/content`，配置后为去掉末尾 `/` 的源加上该路径 |
| `createdAt` | string | UTC 创建时间 |
| `updatedAt` | string \| null | UTC 更新时间 |
| `roles` | array | `{ id, name }[]`，按角色 ID 升序 |

## 端点

| 方法与路径 | 权限 | 参数 / 请求体 | `data` | 错误 / 事件 |
| ---------- | ---- | ------------- | ------ | ----------- |
| `GET /api/users` | `user:view` | Query：`page` 默认 `1`；`pageSize` 默认 `10`、范围 `1-100`；`keyword`；`sortBy=id|username|displayname|status|createdat`；`sortOrder=asc|desc`；`status=0|1` | 分页用户 | `400` 无效 `status` |
| `GET /api/users/{id}` | `user:view` | Path：`id` | 用户对象 | `404` 用户不存在 |
| `POST /api/users` | `user:create` | Body：`username`、`password` 必填；`displayName`、`roleIds` 可选 | 创建后的用户对象 | `400` 用户名/密码为空、用户名长度 2-50、用户名字符非法、密码策略不满足、显示名称超 100、角色 ID 无效；`409` 用户已存在；事件 `admin.user.created` |
| `PUT /api/users/{id}` | `user:edit` | Body 全可选：`displayName`、`status`、`password`、`roleIds`、`avatarMediaId`；`avatarMediaId<=0` 清空头像 | 更新后的用户对象 | `400` 无效状态、禁用当前用户 / 最后一个可用管理员、移除最后一个可用管理员的 Admin 角色、密码策略不满足、显示名称超 100、角色 ID 无效、头像媒体不存在（含未发布）或非图片；`404` 用户不存在；事件 `admin.user.updated`，改密码成功保存后另发 `admin.user.password.reset` |
| `DELETE /api/users/{id}` | `user:delete` | Path：`id` | `{ message }` | `400` 不能删除自己 / 最后一个可用管理员；`404` 用户不存在；事件 `admin.user.deleted` |
| `POST /api/users/batch-delete` | `user:delete` | Body：`ids` 必填且至少一个 | `{ message }` | `400` 未选择、包含当前登录用户、删除最后一个可用管理员；`404` 未找到任何用户；事件 `admin.user.batch.deleted` |
| `POST /api/users/batch-status` | `user:edit` | Body：`ids` 必填，`status` 必填且为 `0` 或 `1` | `{ message }` | `400` 未选择、状态无效、禁用当前用户、禁用最后一个可用管理员；`404` 任一用户 ID 不存在；事件 `admin.user.batch.status.updated` |

按 `displayName` 排序时，升序和降序都把 `null` 与空字符串作为同一组放在末尾。同值时按用户 ID 同方向排序，列表与导出一致。

创建用户与 [CSV 导入](import.md) 共用 `ValidateNewUser` 和当前 `AuthPolicySettings`。用户名按[认证规则](auth.md)裁剪并转小写后校验，允许 `char.IsLetterOrDigit`（含中文等 Unicode 字母和数字）、下划线、短横线与点。新用户默认 Active（`0`）；可选角色 ID 须有效，密码使用现有 ASP.NET Identity PBKDF2 存储。CSV 导入同样要求 `user:create`，已有用户名改为逐行跳过，成功写入现有用户表并发布同类事件。

创建与更新用户时，`roleIds` 里重复的 ID 自动去重，事件里的 `roleCount` 为去重后的数量。

单个 / 批量禁用和删除同时清除已有会话，角色关联变更影响后续请求；与 InMemory 认证一致性及 Hub 边界一起见 [认证专题](auth.md#用户状态会话与权限变化)。

静态 Mock 同样支持 `POST /api/users/batch-status`，校验登录与 `user:edit`、去重后的 ID、状态、当前用户和最后一个可用管理员；任一 ID 不存在时整批不写入。成功后写入当前标签页的 sessionStorage，列表筛选与刷新可读取结果。Mock 不替代上述 .NET 会话失效规则，也不发布真实管理事件。

## 关键示例

分页列表形状：

```json
{
  "code": 200,
  "message": "Success",
  "success": true,
  "data": {
    "items": [
      {
        "id": 1,
        "username": "admin",
        "displayName": "管理员",
        "status": 0,
        "avatarMediaId": null,
        "avatarUrl": null,
        "createdAt": "2026-01-01T00:00:00Z",
        "updatedAt": null,
        "roles": [{ "id": 1, "name": "Admin" }]
      }
    ],
    "total": 1,
    "page": 1,
    "pageSize": 10
  }
}
```
