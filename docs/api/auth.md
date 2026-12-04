# 健康、应用信息、认证与权限 API

返回结构、认证头和通用错误见 [../api.md](../api.md)。

注册、登录和二次验证按 `.Trim().ToLowerInvariant()` 归一化用户名。MockApi 在允许的字符集上逐字符转小写，保留 `İ`，把词尾 `Σ` 转为 `σ`。首尾 U+0085 会去掉，U+FEFF 会保留。旧演示会话按原值保存，不迁移。

## 端点

| 方法与路径 | 认证 | 权限 | 参数 / 请求体 | `data` | 错误 / 事件 |
| ---------- | ---- | ---- | ------------- | ------ | ----------- |
| `GET /api/health` | 否 | 无 | 无 | `status`、`timestamp`、`details`；`details` 含 `database`、`redis`、`eventChannel`、`mediaStorage`、`configuration`、`security` | 包络不变。内部委托 `IHealthCheck`（tag `ready`）。任一依赖或关键配置不可用时返回 `503`；`Infrastructure:UseInMemory=true` 时 Redis / 事件通道为 in-memory。生产 `security` 检查 PostgreSQL TLS、Redis TLS、CORS、`AllowedHosts`、默认管理员密码（Identity 哈希或未升级的 SHA256 hex 均按 `admin123` 校验）和安全策略。数据库与安全检查失败时使用各自的固定说明，其余带异常的检查统一返回 `Health check failed.`，详见[运维指南](../operations.md#认证与请求面)。静态 Mock 返回六项健康的演示结果。Aspire `/health` 与 `/alive` 仅 Development，不是本契约 |
| `GET /api/health/redis` | 否 | 无 | 无 | `status`、`timestamp` | Redis 不可用返回 `503` |
| `GET /api/info` | 否 | 无 | 无 | `name`、`version`、`description` | - |
| `POST /api/auth/register` | 否 | 无 | `username`、`password` 必填；用户名规则与管理创建一致 | `username` | `400` 用户名/密码为空、用户名长度不在 2-50、用户名字符非法或密码策略不满足；用户名已存在或保存时用户表的任一唯一索引冲突，返回 `409`「用户已存在」。其他表的唯一冲突及其他数据库写入错误均返回 `500`「用户注册失败」；同一 IP 触发认证限流时 `429`（`ApiResponse`，message「请求过于频繁」）；事件 `auth.user.registered` 到 `stream:auth` |
| `POST /api/auth/login` | 否 | 无 | `username`、`password` 必填 | 成功：`token`、`expiresAt`、`username`。若该账号 `TwoFactorEnabled`，密码正确后不发 token，返回 `requiresTwoFactor: true`、`username`、`challengeId`。种子账号 `demo`/`demo` 默认开启 2FA，`admin` 默认关闭 | `401` 账号或密码错误；账号锁定 `429`（失败次数过多）；同一 IP 认证限流 `429`（「请求过于频繁」）；Production 下账号启用 2FA 时返回 `503`，不创建演示 challenge。锁定按账号+IP，限流按 IP，两者叠加。完整登录成功后事件 `auth.user.login` 到 `stream:auth` |
| `POST /api/auth/two-factor/verify` | 否 | 无 | `username`、`code`，可选 `challengeId` | `token`、`expiresAt`、`username`。须先走登录 2FA 挑战；非 Production 演示环境验证码固定 `123456` | `401` 验证码错误或挑战不存在/不匹配；同一 IP 认证限流 `429`；Production 未配置真实 TOTP 时返回 `503` |
| `GET /api/auth/two-factor` | 是 | 无 | 无 | `enabled`：当前用户是否开启 2FA | `401` 未登录 |
| `PUT /api/auth/two-factor` | 是 | 无 | `enabled` | `enabled`。开启后该账号下次登录需要 OTP | `401` 未登录；Production 未配置真实 TOTP 时返回 `503`，不能开启或关闭演示 2FA |
| `POST /api/auth/forgot-password/code` | 否 | 无 | `channel`（`email` / `phone`）、`target` | `sentTo`。目标用户不存在时仍返回成功，避免账号枚举。验证码 5 分钟 TTL，非 Production 演示环境固定 `123456` | `400` 请输入邮箱或手机号；同一 IP 认证限流 `429`；Production 未配置真实邮件或短信投递时返回 `503` |
| `POST /api/auth/forgot-password` | 否 | 无 | `channel`、`target`、`code`、`password` | `message`。用户存在则更新密码并撤销其全部会话；不存在仍返回成功 | `400` 验证码错误或密码不满足策略；同一 IP 认证限流 `429`；Production 未配置真实邮件或短信投递时返回 `503` |
| `POST /api/auth/change-password` | 是 | 无 | `oldPassword`、`newPassword` 必填 | `message`；成功后撤销当前用户全部会话，需用新密码重新登录 | `400` 新密码不满足策略；`401` 未登录或旧密码错误；事件 `auth.user.password.changed` 到 `stream:auth` |
| `POST /api/auth/logout` | 是 | 无 | 无 | `message` | 事件 `auth.user.logout` 到 `stream:auth` |
| `GET /api/home` | 是 | 无 | 无 | 字符串 `"Hello world"` | 示例受保护接口 |
| `GET /api/auth/permissions` | 是 | 无 | 无 | `username`、`permissions[]` | `401` 未登录 |

## 对象

`permissions[]` 元素：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `id` | number | 权限 ID |
| `code` | string | 权限编码 |
| `description` | string \| null | 权限描述 |

## 关键示例

登录成功：

```json
{
  "code": 200,
  "message": "Success",
  "success": true,
  "data": {
    "token": "session-token",
    "expiresAt": "2026-01-21T00:00:00Z",
    "username": "admin"
  }
}
```

开启 2FA 的账号密码校验通过后：

```json
{
  "code": 200,
  "message": "Success",
  "success": true,
  "data": {
    "token": null,
    "expiresAt": null,
    "username": "demo",
    "requiresTwoFactor": true,
    "challengeId": "challenge-id"
  }
}
```

## 密码哈希与认证限流

- 新密码使用 ASP.NET Identity `PasswordHasher<T>`（PBKDF2）。不引入 Cookie Identity / JWT。
- 纯空白密码不能作为新密码。改密、找回密码在纯空白密码达到最小长度时返回 `400`，message「密码不能为纯空白字符」；注册、管理端创建用户和 CSV 导入按「用户名或密码不能为空」拒绝。`POST /api/auth/login` 把纯空白密码当作空密码，保存后账户将无法再登录。
- 库中仍为 SHA256 hex 的旧哈希在**密码校验成功后**透明升级。升级哈希、找回密码重置和用户自行改密成功时，用户的 `updatedAt` 与密码一同写入，取当前 UTC 时间。登录契约（`X-Token` / `Bearer`、session token）不变。
- 2FA 与忘记密码演示码仅在非 Production 环境为 `123456`。Production 未接入真实 TOTP、邮件或短信通道，启用 2FA 的登录、2FA 验证 / 开关及找回密码接口明确返回 `503`，不会由演示码放行。
- `POST /api/auth/login`、`/two-factor/verify`、`/forgot-password*`、`/register` 叠加 IP `RateLimiter`；账号锁定仍按失败次数。两种 `429` 都走 `ApiResponse`。限流窗口见 [operations.md](../operations.md)。

## 用户状态、会话与权限变化

InMemory、SQLite 与 PostgreSQL 均由 `EfUserStore` / `EfSessionStore` 读取当前 `AdminDbContext`。注册、管理创建和 CSV 导入写入同一用户表；管理页重置的密码可用于登录。InMemory 数据仍只在进程内保留，重启后重置。

只有 Active 用户可校验密码或完成 2FA challenge。单个 / 批量禁用或删除用户会同时删除该用户名的现有会话；重新启用或创建同名账号不会恢复旧 token。改密、找回密码重置及管理员重置密码也撤销该用户全部会话；退出只撤销当前 token。HTTP 登录过滤器与 Hub 认证中间件每次验证会话时也检查当前用户存在且启用，无效会话返回 `401`。

权限服务直接查询当前用户与角色授权，不保留五分钟权限缓存。用户角色、角色权限、角色用户关联和角色删除完成后，后续受保护 API 请求立即按新权限返回结果；前端菜单与路由在重新加载权限后更新，可通过整页刷新核对。单纯收回权限返回 `403`，不注销仍有效的会话。

`/hubs/monitor` 和 `/hubs/chat` 的新协商 / 新连接使用相同状态校验。会话撤销会主动断开对应该 token 的已建立连接；按用户名撤销全部会话会断开该用户的 Monitor / Chat 连接。权限变化仍只影响后续授权，不因此注销会话。

撤销通知在当前 API 进程内传播；多实例之间尚无通知广播。自动回归使用 TestServer 的 WebSocket 连接，真实浏览器经代理的连接和多标签页的失效提示仍需实际环境验收。

MockApi 是标签页内的静态演示：token 和部分认证 / 权限动作使用演示实现，不等同于 .NET 的会话失效与服务端授权保证。真实认证验收应使用隔离的 .NET 账号；固定验证码仍不是 TOTP 或短信 / 邮件投递。
