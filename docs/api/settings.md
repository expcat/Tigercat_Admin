# 系统设置 API

返回结构、认证头和通用错误见 [../api.md](../api.md)。本组接口均需登录并按端点校验权限。

## 对象

`SettingItemResponse`：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `id` | number | 设置项 ID |
| `key` | string | 设置键名 |
| `value` | string | 当前值 |
| `defaultValue` | string | 默认值 |
| `description` | string \| null | 描述 |
| `createdAt` | string | UTC 创建时间 |
| `updatedAt` | string \| null | UTC 更新时间 |

## 端点

| 方法与路径 | 权限 | 参数 / 请求体 | `data` | 错误 / 事件 |
| ---------- | ---- | ------------- | ------ | ----------- |
| `GET /api/settings` | `setting:view` | 无 | 设置项数组，按 `key` 升序；读路径走 HybridCache `GetOrSet`（TTL 5 分钟），写入后失效 | - |
| `GET /api/settings/{key}` | `setting:view` | Path：`key`，与已有 Key 精确匹配，区分大小写 | 设置项对象（与列表共用同一缓存条目） | `404` 设置项不存在 |
| `PUT /api/settings` | `setting:edit` | 请求体包含至少一项的 `settings[]`。每项的 `key` 和 `value` 均为字符串，`value` 最长 2000 | 更新后的设置项数组，按 `key` 升序 | `400` 数组缺失、空数组、元素为 null、Key 空白、Key 或 Value 类型无效、Value 超长、安全策略值非法、审计保留天数非法、Logo 媒体不存在（含未发布）或非图片。`404` Key 不存在。事件 `admin.setting.updated` |

更新规则：

- 仅支持更新已存在的 Key，不支持新增。
- Key 去除首尾空白后与已有 Key 精确匹配。
- 重复 Key 以最后一个为准。
- Key 和 Value 不能包含 NUL 字符（U+0000），按[通用错误](../api.md#通用错误)的全局规则返回 `400`。
- 保存 `site.logo` 时会同步媒体引用；通知中心会生成可跳转到 `/settings?key=...` 的提醒。

静态 Mock 的 `GET /api/settings` 同样按 `key` 升序返回。`PUT /api/settings` 同步 `null` 元素、空数组、Key 空白、Value 为 `null`、非字符串或超过 2000、`auth.*` 取值、审计保留天数这几条校验，以及 Key 不存在时的 `404`；Key 同样去除首尾空白后与已有 Key 精确匹配，响应只含更新项并按 `key` 升序。类型不符的请求体在 Mock 返回统一信封的 `400`，`site.logo` 的媒体校验 Mock 未同步。

## 预置设置

| Key | 默认值 | 描述 |
| --- | ------ | ---- |
| `site.name` | `Tigercat Admin` | 站点名称 |
| `site.logo` | 空 | 站点 Logo URL |
| `auth.sessionTimeout` | `1440` | 会话超时时间，分钟，范围 `5-43200` |
| `auth.maxAttempts` | `5` | 最大登录失败次数，范围 `1-20` |
| `auth.loginLockoutMinutes` | `5` | 登录失败锁定分钟，范围 `1-1440` |
| `auth.passwordMinLength` | `6` | 密码最小长度，范围 `6-128` |
| `auth.requireComplexPassword` | `false` | 是否要求密码同时包含字母和数字。取值按 `bool.TryParse` 解析，忽略大小写、首尾空白和首尾 U+0000（仅存量，设置写入拒绝 U+0000）。保存为小写的 `true` 或 `false` |
| `theme.mode` | `system` | `light` / `dark` / `system` |
| `theme.primaryColor` | `#2563eb` | HEX 主色 |
| `theme.compactMode` | `false` | 紧凑模式。能按 `bool.TryParse` 解析为布尔的值保存为小写的 `true` 或 `false`，其余值原样保存 |
| `ops.auditRetentionDays` | `90` | 审计日志保留天数，取值须为 `1-3650` 的整数。按整数格式解析，首尾只接受 U+0009 至 U+000D 和空格，允许正号和前导零；按原字符串保存，读取时取整数 |
| `security.permissionSeedVersion` | `2026.11.08.1` | 权限种子数据版本 |
| `security.permissionSeedChecksum` | 自动生成 | 权限种子数据摘要 |

## 关键示例

批量更新：

```json
{
  "settings": [
    { "key": "site.name", "value": "My Admin" },
    { "key": "auth.sessionTimeout", "value": "720" }
  ]
}
```
