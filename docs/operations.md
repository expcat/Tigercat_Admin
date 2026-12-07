# 开发、部署与运维指南

本文合并本地开发、数据库、部署、健康检查、CI 和发布 smoke，属「维护本仓库」文档线。前端界面规范见 [frontend.md](frontend.md)，API 契约见 [api.md](api.md)。新项目复用本仓库后端时只需读「数据库」和「生产配置」两节（由 [guide/backend.md](guide/backend.md) 引用）。Native AOT 只做评估、默认不启用，见 [Native AOT 评估](#native-aot)。

## 环境与安装

| 工具 | 版本 |
| ---- | ---- |
| .NET SDK | 10+ |
| Node.js | 20.11+ |
| PNPM | 10+ |

```bash
pnpm install
dotnet build Tigercat.Admin.sln
```

前端依赖以仓库根目录的 `pnpm-lock.yaml` 为准，不要在子项目目录单独安装依赖并提交漂移后的 lockfile。

## 本地开发

推荐通过 Aspire 启动完整系统：

```bash
cd Tigercat.Aspire
dotnet run
```

Aspire 会编排 API、React、Vue 和 Redis，并提供 Dashboard。前端资源用 `Aspire.Hosting.JavaScript` 的 `AddViteApp` + `WithPnpm`（与 AppHost SDK 同主版本）；不要再引用已更名的 `Aspire.Hosting.NodeJs` 9.x。

单独运行：

```bash
cd Tigercat.Admin.Api && dotnet run
cd Tigercat.Admin.React && pnpm dev
cd Tigercat.Admin.Vue && pnpm dev
```

端口：

| 服务 | 端口 |
| ---- | ---- |
| API | 5137 |
| React | 5174 |
| Vue | 5173 |
| Aspire Dashboard | 动态 |

前端通过 `/api` 访问后端。Aspire 会注入 `VITE_API_URL`。单独 `pnpm dev` 时 Vite 把 `/api` 与 `/hubs`（WebSocket）代理到 `http://127.0.0.1:5137`，可用 `VITE_API_URL` 覆盖。

### Tigercat 本地构建联调

当前 React、Vue、MockApi 的依赖清单及根 lockfile 均使用 npm `3.0.3`，`pnpm-workspace.yaml` 已移除本地覆盖，并同步该版本的 minimumReleaseAge 例外。历史候选的正式包来源、SHA256 / SHA512 与验收记录见 [rc.3 接入与验收](frontend-rc3-validation.md)。pnpm 为框架包接入 Admin 的 React / Vue peer 依赖，三个消费者共用同一 Core。

以下仅用于联调未发布候选：上游已有验收过的 tarball 时直接消费该产物，不重建；上游修复后重新生成候选，更新三个覆盖路径并执行 `pnpm install --no-frozen-lockfile`，再重建 Admin。历史三包覆盖示例（ADMIN-02 round-06，已从当前配置移除）：

```yaml
overrides:
  '@expcat/tigercat-core': file:../Tigercat/test-results/visual-rc.3/admin-integration/round-06/tarballs/expcat-tigercat-core-3.0.0-rc.3.tgz
  '@expcat/tigercat-react': file:../Tigercat/test-results/visual-rc.3/admin-integration/round-06/tarballs/expcat-tigercat-react-3.0.0-rc.3.tgz
  '@expcat/tigercat-vue': file:../Tigercat/test-results/visual-rc.3/admin-integration/round-06/tarballs/expcat-tigercat-vue-3.0.0-rc.3.tgz
```

没有候选 tarball、仅需联调源码时，可以临时改为目录覆盖：

```yaml
overrides:
  '@expcat/tigercat-core': file:../Tigercat/packages/core
  '@expcat/tigercat-react': file:../Tigercat/packages/react
  '@expcat/tigercat-vue': file:../Tigercat/packages/vue
```

从 Admin 根目录执行以下命令，先构建上游，再刷新本地包并启动双端演示：

```bash
pnpm --dir ../Tigercat --filter @expcat/tigercat-core build
pnpm --dir ../Tigercat --filter @expcat/tigercat-react --filter @expcat/tigercat-vue --parallel build
pnpm install --force
pnpm dev:demo:all --force
```

目录 `file:` 包通过硬链接安装；上游重建 `dist` 或替换 tarball 后需重新安装并重启 Vite，以刷新包文件和预构建缓存。双端构建验证仍用 `pnpm build:frontend`。恢复 npm 包时，删除三个 `overrides`，同步 React、Vue、MockApi 的依赖版本和 minimumReleaseAge 例外，再在 Admin 根目录执行 `pnpm install` 更新 lockfile，并验证 `pnpm install --frozen-lockfile`。不能发布带本地覆盖的 lockfile。

## 常用命令

```bash
pnpm dev:react
pnpm dev:vue
pnpm dev:demo:all
pnpm typecheck
pnpm build:frontend
pnpm build:demo
pnpm build:pages
pnpm e2e:react
pnpm e2e:vue
pnpm e2e:demo
pnpm e2e:mobile
pnpm e2e:dark
pnpm e2e:demo:mobile
pnpm e2e:demo:dark
pnpm db:script:postgres
pnpm run check:links

dotnet build Tigercat.Admin.sln
dotnet test Tigercat.Admin.sln
dotnet list Tigercat.Admin.Api/Tigercat.Admin.Api.csproj package --vulnerable --include-transitive
dotnet list Tigercat.Admin.Api.Tests/Tigercat.Admin.Api.Tests.csproj package --vulnerable --include-transitive
dotnet list Tigercat.Aspire/Tigercat.Aspire.csproj package --vulnerable --include-transitive
dotnet list Tigercat.ServiceDefaults/Tigercat.ServiceDefaults.csproj package --vulnerable --include-transitive
```

Playwright 默认 Desktop 项目会 `grepInvert` `@mobile` / `@dark`，避免把同一批用例再跑一遍。375 视口与 `colorScheme: dark` 是独立 project，只跑带对应 tag 的用例（`e2e/viewport-a11y.spec.ts`，含 `/tickets` 对话区窄屏无 Resizable、`/approvals/:id` ActionBar + 时间线不溢出）。焦点恢复与 Vue overlay 回归在 `e2e/overlay-focus.spec.ts`（含 Shell 挂件、页面 Drawer、`/profile` / `/analytics` 选择器、`/content` 下拉、`/gallery` 灯箱与 Drawer、`/calendar` Drawer 内选择器、`/tickets` 确认关闭、`/import` 字段映射 Select、`/jobs` CronEditor），走 Desktop。这些显示与焦点用例只在 demo 配置运行。`pnpm e2e:mobile` / `pnpm e2e:dark` 分别复用 `e2e:demo:mobile` / `e2e:demo:dark`，会先构建演示产物再筛选对应标记。

`pnpm e2e` 的 global setup 启动 API `55137`、React `54174`、Vue `54173`，demo preview 使用 React `55174`、Vue `55173`；Vite 与 preview 均用 `--strictPort` 锁定端口，启动前发现端口被占会明确失败。`dev:demo` 默认端口仍是 React `5174`、Vue `5173`，手动指定端口时应同时加 `--strictPort`。global teardown 只清理本轮进程组，已启动进程的 pid 只记在运行器进程的内存里：POSIX 下先发 SIGTERM，5 秒未退出再发 SIGKILL；仍无法退出时让 teardown 失败并列出进程名与 pid。

## NuGet 依赖审计

`dotnet restore` / `dotnet build` 默认开启 NuGet 漏洞审计（NU1901–NU1904）。**不要**用 `NuGetAudit=false`、降低 `NuGetAuditLevel` 或 `NuGetAuditSuppress` 消警告。

当前直接依赖仍会拉入带 advisory 的传递包时，在引入该传递包的项目上加直接 `PackageReference`，钉到无 advisory 的版本（不引入 Central Package Management，不关掉审计）：

| 传递包 | 引入项目 | 钉在 |
| ------ | -------- | ---- |
| `Microsoft.OpenApi`（`Microsoft.AspNetCore.OpenApi` 10.0.8 → 2.0.0，NU1903 [GHSA-v5pm-xwqc-g5wc](https://github.com/advisories/GHSA-v5pm-xwqc-g5wc)） | `Tigercat.Admin.Api` | 2.x 补丁线（不要升 3.x，与 `Microsoft.AspNetCore.OpenApi` 10 不兼容） |
| `SQLitePCLRaw.lib.e_sqlite3`（EF Core Sqlite → bundle 2.1.11，NU1903 [GHSA-2m69-gcr7-jv3q](https://github.com/advisories/GHSA-2m69-gcr7-jv3q)） | `Tigercat.Admin.Api` | 抬 `SQLitePCLRaw.bundle_e_sqlite3` 到 advisory 范围（`<= 2.1.11`）之外的 2.1 线 |
| `MessagePack`（Aspire → `StreamJsonRpc` 2.22.23 → 2.5.192，NU1903/NU1902） | `Tigercat.Aspire` | 2.5 安全合并版（不要升 3.x） |

具体版本以对应 `.csproj` 的 `PackageReference` 为准。`Tigercat.Admin.Api.Tests` 通过项目引用继承 API 的钉版本；`Tigercat.ServiceDefaults` 当前无 advisory。

发布前对 Admin.Api、Admin.Api.Tests、Aspire、ServiceDefaults 跑 `dotnet list package --vulnerable --include-transitive`。只允许留下已记录、且无法升级的传递包。

## 数据库

后端通过 `Database:Provider` 选择数据库：

| Provider | 场景 | 持久化 | 必要配置 |
| -------- | ---- | ------ | -------- |
| `Sqlite` | 本地开发默认 | 是 | `Database:Provider=Sqlite`，`ConnectionStrings:DefaultConnection=Data Source=tigercat_admin.db;Pooling=False` |
| `InMemory` | 测试、临时演示 | 否 | `Database:Provider=InMemory` |
| `PostgreSql` | 生产或独立部署 | 是 | `Database:Provider=PostgreSql` 和 PostgreSQL 连接串 |

默认 SQLite 配置位于 [Tigercat.Admin.Api/appsettings.json](../Tigercat.Admin.Api/appsettings.json)，本地数据库文件在 `Tigercat.Admin.Api/tigercat_admin.db`。`/api/health` 的 `database` 和 Production 的 `security` 都以只读、禁用连接池的方式打开 SQLite 文件库。文件缺失时，健康检查返回 503，不创建数据库文件。内存库可用 `Data Source=:memory:` 或显式 `Mode=Memory`。单独写 `Data Source=:MEMORY:` 会按文件名探测。应用启动和导入后台任务使用各自的常规连接。

三个 provider 的用户与会话均走同一 `AdminDbContext` 的 EF store，InMemory 不再另建认证用户 / 会话字典。管理创建、注册与导入可以互相读取；InMemory 重启后仍重置。状态与授权变化规则见 [认证契约](api/auth.md#用户状态会话与权限变化)。

常见切换：

```bash
export Database__Provider=InMemory

export Database__Provider=Sqlite
export ConnectionStrings__DefaultConnection="Data Source=tigercat_admin.db;Pooling=False"

export Database__Provider=PostgreSql
export ConnectionStrings__DefaultConnection="Host=localhost;Port=5432;Database=tigercat_admin;Username=postgres;Password=postgres"
```

SQLite 与 PostgreSQL 共用一套 EF Core migrations。迁移操作不固定 SQLite 列类型，由当前 provider 映射字符串、布尔值和日期；21 个整数主键同时携带 PostgreSQL identity 策略，SQLite 仍使用自己的主键生成规则。新增迁移后必须分别用 SQLite 与 PostgreSQL 执行 `dotnet ef database update`，并重新生成 PostgreSQL 幂等 SQL，避免快照再次绑定单一 provider。`AddMenuSchema` 新增单行 `MenuSchemas` JSON 记录，InMemory 仍随进程重置。

`AddMediaAnnotations` 为 `MediaResources` 增加必填 `AnnotationsJson`（默认 `[]`，最大 64000 字符），现有记录无需回填；文章附件复用 `MediaReferences`，不新增附件表。备份和恢复需同时保留数据库中的标注、引用与媒体卷。`AddCsvImportRows` 为现有 `ImportJobs` 添加 `Total`、`Processed`、`Failed`（默认 0）、`RowsJson`（默认 `[]`）、`Operator`（默认空）。旧文件名演示任务没有原 CSV，不能继续真实导入，需重新选择文件。任务行包含敏感密码哈希，按现有用户数据库的访问和备份规则保存；不要记录 CSV 请求体。`WidenArticleJsonAndActorNameColumns` 只放宽列容量：`ContentArticles.TagsJson` 从 1000 扩到 2917，`ColumnJson` 从 500 扩到 1945，`Tickets.Requester` 和 `Comments.UserName` 从 80 扩到 100，与 `Users.DisplayName` 一致，现有记录不需要回填。SQLite 不限制长度，这四列在迁移前后都是 `TEXT`，所以这条迁移用 `migrationBuilder.ActiveProvider` 判断提供程序，四条列操作只在 PostgreSQL 上执行。SQLite 上应用它只登记迁移历史，不重建表，列顺序和自增主键的计数都不变。验证迁移和恢复时使用临时数据库，避免改动本地开发数据。生产发布前生成并评审幂等 SQL：

```bash
pnpm db:script:postgres
```

输出位置：`artifacts/sql/tigercat-admin-postgres.sql`。

工单和评论的时间在库内统一存 UTC，接口输出的时间标签由服务端换算成服务器本地时间。工单页原样展示创建和更新时间，评论组件按浏览器本地时间解析后显示，见[评论 API](api/comments.md)。升级到这一版之前，工单的创建、更新、回复和评论按服务器本地时间写入，SQLite 把本地时间和 UTC 存成同一种不带时区后缀的文本，升级后无法区分，`Tickets.CreatedAt`、`Tickets.UpdatedAt`、`TicketMessages.CreatedAt` 和 `Comments.CreatedAt` 里的存量值统一按 UTC 解释，不做转换。受影响的只有升级前在非 UTC 时区的服务器上通过页面写入的 SQLite 开发库。PostgreSQL 上这些写入从未成功，InMemory 不持久化，都不涉及存量数据。

存量值的显示时间与实际相差一个时区偏移，东八区晚 8 小时，UTC 以西的时区早相应的小时数。排序异常只出现在正偏移时区。存量记录存的是本地时间，文本比同一时刻的 UTC 大一个偏移，实际时间差小于这个偏移的存量记录和新记录会倒序。受影响的是升级前后各一个偏移之内写入的记录，东八区是 8 小时。窗口内，新工单可能排在旧工单后面，旧工单的新回复和评论可能排在旧内容前面，旧工单更新后 `updatedAt` 的显示值也可能倒退。升级后新写入的记录之间始终排序正常。重建本地开发库可恢复时间显示和排序。等窗口过去只避免之后新写入的记录再受影响，窗口内已经写入的记录与存量记录之间已经错排的顺序不会恢复，存量值的显示偏移也保留。

`AdminDbContext` 在模型约定里把所有 `DateTime` 列的读出值标记为 UTC。此前 SQLite 提供程序读出的值不带 `Kind`，接口输出的时间没有时区后缀，前端按浏览器本地时间解析；PostgreSQL 和 InMemory 的输出带 `Z`，按 UTC 解析。现在三种提供程序的输出一致。用 SQLite 的本地开发环境里，按 UTC 写入的时间此前在页面上显示与实际相差一个时区偏移，东八区早 8 小时，现在显示为正确的本地时间。上面的存量限制不变：升级前按本地时间写入的值仍按 UTC 解释，不做转换。

应用默认的 SQLite 连接串和测试夹具都设置了 `Pooling=False`。覆盖 SQLite 连接串时也请保留这一项。EF Core 10.0.8 与 Microsoft.Data.Sqlite 10.0.8 在并发请求下可能把同一物理连接交给两个调用方。一方仍在读取会话或权限时，另一方注册或注销排序规则 `EF_DECIMAL` 会收到 `SQLITE_BUSY`。关闭池化使每次打开连接都获得独立句柄。

应用启动会幂等写入权限、角色、系统设置、通知和任务种子数据。非生产环境未配置初始密码时保留开发账号 `admin/admin123`；生产环境必须通过 `BootstrapAdmin:Password` 注入初始密码，否则不会创建 `admin` 账号，也不会生成可用的默认口令。已有管理员账号不因重启重置密码。

## 生产配置

API 生产样例见 [Tigercat.Admin.Api/appsettings.Production.sample.json](../Tigercat.Admin.Api/appsettings.Production.sample.json)。实际环境优先使用环境变量或密钥系统：

```bash
export ASPNETCORE_ENVIRONMENT=Production
export Database__Provider=PostgreSql
export ConnectionStrings__DefaultConnection="Host=db.example.internal;Port=5432;Database=tigercat_admin;Username=tigercat_admin;Password=<secret>;Pooling=true;SSL Mode=Require;Trust Server Certificate=false"
export ConnectionStrings__Redis="redis.example.internal:6379,password=<secret>,ssl=True,abortConnect=False"
export Cors__AllowedOrigins__0="https://admin.example.com"
export AllowedHosts="admin-api.example.com"
export BootstrapAdmin__Password="<secret>"
export AuthRateLimit__PermitLimit=30
export AuthRateLimit__WindowSeconds=60
export ForwardedHeaders__Enabled=false
export OpenApi__Enabled=false
export Media__Provider=Local
export Media__LocalRoot=/var/lib/tigercat-admin/media
export Media__PublicBaseUrl=https://admin-api.example.com
export Media__PublicCacheSeconds=86400
export OTEL_EXPORTER_OTLP_ENDPOINT="https://otel.example.internal"
```

前端生产构建：

```bash
pnpm build:frontend -- --data=api --base=/
pnpm build:frontend -- --data=mock --base=/
pnpm build:pages
```

参数要点：

- `--data=api|mock`：真实 API 或浏览器静态 Mock。
- `--router=history|hash`：路由模式；mock 默认 hash。
- `--base=/admin/`：静态资源 base path。
- `--target=all|react|vue`：选择构建目标。
- `--deploy=separate|pages`：`build:pages` 已带 `pages`，该模式固定 mock 数据与 `--target=all`，产物目录由 `--out` 指定（默认 `dist/pages`）；`--router-base` 单独指定路由 base，省略时仅以 `.` 开头的 base（如 `./`）取空串，其余沿用 base 原值（如 `admin/`）。

前端业务入口仍是 `/api`；Monitor / Chat 实时连接走同源 `/hubs/monitor` 与 `/hubs/chat`。独立部署时建议由反向代理把 `/api` 和 `/hubs` 转发到 API 服务，`/hubs` 必须支持 WebSocket 升级。无 WebSocket 时前端回退 REST，不要为此关掉 REST 快照或聊天 POST。

### 认证与请求面

- 密码存储使用 ASP.NET Identity `PasswordHasher<T>`（PBKDF2）。**不要**引入 Cookie Identity UI 或 JwtBearer；会话仍是 `X-Token` / `Authorization: Bearer` + `ISessionStore`。
- `access_token` 查询参数只用于 `/hubs/*` 的 WebSocket 握手；普通 REST 请求必须使用 `X-Token` 或 `Authorization: Bearer`，避免会话令牌进入 URL 日志。
- 升级前写入的 SHA256 hex 哈希在成功登录后透明重哈希。启动时若仍有旧哈希，日志会给出条数，不会在启动时批量改写（没有明文）。
- 生产健康检查用 hasher **校验** `admin123`，同时识别 Identity 哈希和未升级的 SHA256 hex。默认管理员密码必须轮换。匿名 `/api/health` 对失败的 `database` 和 `security` 分别返回固定说明 `Database connection failed.` 和 `Production security configuration requires review.`。其余检查若携带异常，匿名响应统一返回 `Health check failed.`。健康检查框架将异常连同检查名和堆栈写入服务端日志，生产安全检查发现的具体原因写警告日志。Production 使用非 PostgreSQL 数据库或内存基础设施时，启动记录一次警告。提供程序的选择本身不改变健康状态。
- `POST /api/auth/login`、`/api/auth/two-factor/verify`、`/api/auth/forgot-password*`、`/api/auth/register` 启用按 IP 的 ASP.NET `RateLimiter`（配置节 `AuthRateLimit`：`PermitLimit`、`WindowSeconds`）。基础配置不设置 `PermitLimit`，开发默认 120 次/60 秒，生产未配置该键时回落到 30；显式 `AuthRateLimit:PermitLimit` 始终生效，生产样例写 30。账号锁定（`auth.maxAttempts`）仍然独立生效，每进程最多保留 10000 个「用户名@IP」失败计数，超过后淘汰最久未更新的条目。限流拒绝返回 `ApiResponse` `429`，message 为「请求过于频繁，请稍后再试」。
- 会话撤销通知和 SignalR 连接目前都是单进程机制，当前 Aspire 单副本部署可直接使用。水平扩展前必须接入跨实例撤销通知与 SignalR backplane，否则其他实例上的已连接 Hub 不会随禁用、改密或登出断开。
- 限流分区键是 `Connection.RemoteIpAddress`。API 若在反向代理后面，必须配置 `ForwardedHeaders` 才会按客户端 IP 分区，否则所有用户挤在代理地址上。默认 **关闭**。只有 `ForwardedHeaders:Enabled=true` **并且** `KnownProxies` 或 `KnownNetworks` 至少有一条有效 CIDR/地址时才调用 `UseForwardedHeaders`（在 `UseRateLimiter` 之前）。不要清空 allow-list 去信任任意 `X-Forwarded-For`，那会让客户端伪造 IP 绕过限流。生产示例：

```bash
export ForwardedHeaders__Enabled=true
export ForwardedHeaders__KnownProxies__0="10.0.0.1"
export ForwardedHeaders__KnownNetworks__0="10.0.0.0/8"
```
- 开发环境暴露 `/openapi/v1.json` 与 `/scalar`，文档含 Bearer / `X-Token` 安全方案，方便对照契约。生产**默认关闭**：OpenAPI 会列出内部模型、字段和错误形状，匿名读取等于把 API 面公开。不要为了「方便调试」在公网打开。若必须打开：设置 `OpenApi:Enabled=true`，这两条路由会走登录过滤器，禁止无鉴权读取内部模型。

## 媒体、Redis 与事件

- 当前媒体 provider 为 `Local`，`Media:LocalRoot` 必须指向持久化卷。
- `Media:PublicBaseUrl` 可设置 API 对外域名；同源部署可留空使用相对 URL。
- `Media:AllowedContentTypes` 和 `Media:AllowedExtensions` 分别配置 MIME 和扩展名。每项留空时使用该项默认列表，配置时列出全部要保留的值。扩展类型须符合 ASP.NET Core 的扩展名映射。例如增加 ZIP 时，分别加入 `application/x-zip-compressed` 和 `.zip`。默认扩展名仍用项目固定配对，详见[媒体 API](api/media.md)。
- 上传会校验大小、MIME、扩展名、文件名长度和图片尺寸，并计算 SHA256；重复内容返回已有媒体资源。
- Logo、头像或文章附件引用中的媒体普通删除会失败并发布 `admin.media.delete.failed`；强制删除会清理上述已知引用并发布 `admin.media.delete.forced`，事件的 `referenceCount` 记录清理前的引用总数。涉及 Logo 时先保存清空的设置值和引用删除，再让设置缓存失效。失效失败记错误日志，删除仍可成功，缓存最多在 5 分钟的有效期内返回旧地址。
- `POST /api/media/orphans/cleanup` 先枚举本地文件，再核对媒体记录。省略 `dryRun` 时默认试运行，显式传 `dryRun: false` 才删除。预览和实际清理均只匹配无记录的文件，刚写入的孤儿也可立即清理。若进程在提交媒体记录后、写完文件并发布前终止，会留下未发布记录，也可能留下文件。孤儿清理会保留该记录及其对应文件。
- Monitor 每轮向到期连接发送同一份快照。单个连接发送失败时记录该连接 ID 和异常，并继续向本轮其余连接发送。
- Redis Streams 把任务、设置、审计清理、媒体删除失败和用户治理事件转化为通知。消费者与健康检查共用消费组 `tigercat-admin-<小写环境名>`。每次启动生成新的消费者名，停止时保留旧名，让其他实例还能认领它的 pending 消息。单条业务处理时限和 `XCLAIM` 的最小空闲时间均为 1 分钟。`XPENDING` 每页读 10 条，三个流合计每轮最多扫描 1000 条，到上限后记录日志，下轮从游标继续。
- 消费者持锁处理成功后 Ack，通知服务发现相同通知 ID 已落库也视为成功。锁被占用或获取异常时保留 pending，失败次数不变。每次实际执行业务并失败，消费者在 Redis 中按流、消费组和消息 ID 累计一次失败，再释放锁。失败记录在每次失败或重试写死信时续期 30 天，消费者重启后继续使用，Ack 后清除。
- 第三次业务失败时，持锁执行者即使遇到 pending 换主，也会记录终止失败，将原字段、原流 ID（`originalId`）、实际业务失败次数（`attempt`）、首次失败时间（`firstFailedAtUtc`）和最多 500 字符的错误（`lastError`）写入 `<stream>.dead`，再 Ack 并记录警告。无法解析的消息在三次解析失败后进入死信，因业务从未执行，`attempt` 为 0。死信写入失败时保留 pending 和终止记录，后续认领只重试写死信。死信流只用于留存。
- 缓存走 `ICacheService` + HybridCache：`Infrastructure:UseInMemory=true` 时只有进程内 L1；Redis 在线时 L2 复用现有 `IConnectionMultiplexer`（`IDistributedCache`）。`GET /api/settings` 用 `GetOrSet` 防 stampede；权限每次查询当前 EF 授权，不走缓存。2FA / 忘记密码验证码仍走同一 `ICacheService` 的 Get/Set/Remove。**不要**加全局 `OutputCache`：业务 GET 几乎都要登录，Stats 若缓存必须按用户/权限 `VaryBy`，Monitor snapshot 是步进演示，缓存会破坏「每次不同」。
- 导入任务进度由 `ImportJobProgressService`（`BackgroundService`）推进，`GET /api/import-jobs/{id}` 只读。间隔 `ImportJobs:ProgressIntervalMilliseconds`（默认 250）。每个间隔按真实 CSV 行创建用户或记录跳过 / 失败，进度按 `processed/total` 计算。任务及待处理哈希持久化，重启继续处理；公开响应不含密码 / 哈希，原 CSV 不落盘。关系数据库将每行用户和结果更新放在同一事务，异常中断保留已完成行，可用原 CSV 重新导入并跳过已有用户。配置及失败行恢复见 [用户 CSV 导入 API](api/import.md)。Mock 只在有活动任务时续跑计时器。

## 健康检查与观测

无需认证的生产探针：

- `/api/health`：返回现有 `ApiResponse` 包络（`status` / `timestamp` / `details`）。`details` 含 `database`、`redis`、`eventChannel`、`mediaStorage`、`configuration`、`security`。内部委托 ASP.NET `IHealthCheck`（`HealthCheckService`，tag `ready`）；契约字段和 503 语义不变。媒体检查实际写入并删除临时文件；非内存事件通道会 ping Redis，确认三个 stream 的环境 consumer group 均存在，并要求至少一个 consumer 在最近 30 秒内与 Redis 交互。测试 host 设 `Infrastructure:UseInMemory=true` 时 Redis / 事件通道走 in-memory 分支，不碰真实 Redis。
- `/api/health/redis`：仅在未启用 in-memory 基础设施时映射，直接 ping Redis。

`database` 检查在 5 秒后请求取消，数据库调用传递该取消令牌。PostgreSQL 握手停滞时，Npgsql 可能等到连接串的 `Timeout` 才返回。实测设为 9 秒时，约 9.3 秒后收到 503。整个请求还要等待其他检查，包括 Production 的 `security` 查询。API 镜像的 HTTP 探针有独立的 5 秒超时。

Aspire ServiceDefaults 另有 `/health`（全部检查）和 `/alive`（仅 `live` tag）。这两条**只在 Development 映射**，生产不暴露，避免把依赖细节放到未鉴权路径上。生产 readiness 用 `/api/health`（Docker `HEALTHCHECK` 也打这条）。不要把 Aspire `/health` 当生产探针，除非单独加鉴权或网络隔离。

生产环境会严格检查 PostgreSQL TLS、Redis TLS、CORS 白名单、`AllowedHosts`、默认管理员密码轮换（Identity 或遗留 SHA256 哈希均按 `admin123` 校验）、`BootstrapAdmin:Password` 和安全策略默认值。

OpenTelemetry 在配置 `OTEL_EXPORTER_OTLP_ENDPOINT` 后导出 logs、metrics 和 traces。Meter 名 `Tigercat.Admin.Api`：

| 指标 | 含义 |
| ---- | ---- |
| `tigercat.auth.events` | 登录 / 2FA / 改密 / 退出 |
| `tigercat.redis_stream.events` | Redis Stream 发布与消费 |
| `tigercat.cache.events` | HybridCache `hit` / `miss`（`Get` 与 `GetOrSet`）。`Get` 用 `DisableUnderlyingData` 做 try-get，缺省值记 `miss`，命中记 `hit`。 |
| `tigercat.import_jobs` | 导入任务 `created` / `progress` / `completed` / `failed` |
| `tigercat.jobs` | 定时任务 `created` / `updated`（仍无真实 cron 执行器） |

Tracing 含 ASP.NET、HttpClient、Runtime，以及 EF Core instrumentation（`OpenTelemetry.Instrumentation.EntityFrameworkCore`，当前为 1.15.x beta）。`/health`、`/alive`、`/api/health*` 不进 traces。

## Docker

```bash
docker build -f Tigercat.Admin.Api/Dockerfile -t tigercat-admin-api .
docker build -f docker/frontend.Dockerfile --build-arg FRONTEND=React -t tigercat-admin-react .
docker build -f docker/frontend.Dockerfile --build-arg FRONTEND=Vue -t tigercat-admin-vue .
```

- API 镜像监听 `8080`，健康检查为 `/api/health`。入口是 `dotnet Tigercat.Admin.Api.dll`（`mcr.microsoft.com/dotnet/aspnet:10.0` 框架依赖运行时）。不要改成 Native AOT 可执行文件；原因见 [Native AOT 评估](#native-aot)。
- 前端镜像临时挂载根 `package.json`，由 Corepack 安装 `packageManager` 指定的精确 pnpm 版本。挂载结束后，`pnpm install --frozen-lockfile` 只安装目标前端和 MockApi 的依赖，随后复制根清单运行构建脚本。
- React / Vue 镜像使用 Nginx 承载静态资源，`/healthz` 返回容器健康状态，history 路由 fallback 到 `index.html`。默认镜像不代理 API，`/api` 和 `/api/` 下的请求返回 404。需要代理时，将含后端代理规则的自定义 Nginx 配置挂载到 `/etc/nginx/conf.d/default.conf`。

## CI 与发布门禁

[.github/workflows/ci.yml](../.github/workflows/ci.yml) **仅** `workflow_dispatch` 手动触发（不再在 `push` / `pull_request` 时自动跑）。需要门禁时在 GitHub Actions 里手动 Run workflow。Node 固定 20（与 README 一致），不要为 MCP engines `>=22.13` 强升 Admin。

CI 的前端和 E2E 作业、Pages 的构建作业都由 `pnpm/action-setup@v4` 读取根 `package.json` 的 `packageManager`。升级 pnpm 时只改这个字段，Docker、CI 和 Pages 的下一次构建即使用同一版本。

始终跑的矩阵：

- `backend`：启动一次性 Redis 8.2 服务，设置 `TIGERCAT_TEST_REDIS=127.0.0.1:6379` 后运行 `dotnet test Tigercat.Admin.sln`，覆盖 6 条 Redis 集成用例。
- `frontend`：`pnpm typecheck` 与 `pnpm build`（并构建 Pages 演示产物）

真实 API 的 E2E 主套件保持单 worker（Playwright `workers: 1`），避免 React 与 Vue 写用例互相影响共享 API 数据。静态演示套件使用 2 个 workers，每个浏览器上下文的 MockApi 数据独立。显示与焦点回归只在生产构建的演示套件运行，不在主套件重复执行。CI 在矩阵通过后跑 demo E2E、双端 E2E、链接检查和 PostgreSQL SQL 生成。链接检查为 GitHub 外链设置 User-Agent，遇到 429 会重试。本地和 CI 使用同一份配置。**不要**把 `PublishAot` 或 native ILC publish 加进 CI。

发布前建议执行：

```bash
dotnet test Tigercat.Admin.sln
pnpm build:frontend
pnpm build:demo
pnpm exec playwright test --config=playwright.demo.config.ts
pnpm e2e
pnpm db:script:postgres
pnpm run check:links
```

文档 only 改动至少执行：

```bash
pnpm run check:links
```

## 发布 smoke 与回滚

部署后至少检查：

1. `/api/health` 中 `database`、`redis`、`eventChannel`、`mediaStorage`、`configuration`、`security` 为 `healthy`。
2. 管理员登录、设置读取和用户列表读取正常。
3. 保存一次设置，确认通知中心可见并可跳转。
4. 完成一个任务，确认任务状态和通知事件。
5. 对被 Logo、头像或文章附件引用的媒体执行普通删除，确认失败通知；确认业务影响后再验证强制删除。
6. 向 `POST /api/audit-logs/retention/cleanup` 发送 `{}`，核对匹配数及 `deletedCount=0`。省略 `dryRun` 时默认试运行，显式传 `dryRun: false` 才删除。已有清理通知应可跳转到 `/audit-logs?eventId=...`。

回滚演练应覆盖应用镜像回退、PostgreSQL schema 回退或备份恢复、本地媒体目录与数据库记录同步恢复，以及回退后的 `/api/health` 和登录 smoke。

## 故障排查

PNPM 依赖问题：

```bash
pnpm store prune
Remove-Item -Recurse -Force node_modules
pnpm install
```

.NET 构建问题：

```bash
dotnet clean
dotnet restore
dotnet build Tigercat.Admin.sln
```

<a id="native-aot"></a>

## Native AOT 评估（不启用）

**结论：** 保持现有 JIT + `aspnet` 运行时发布。不要打开 `Tigercat.Admin.Api.csproj` 里已注释的 `PublishAot`，不要把 AOT publish 加进 CI。完整 Native AOT 会被 EF Core、动态 `Database:Provider`、Scalar/OpenAPI、Redis 客户端、MiniExcel、SignalR 和若干反射 JSON 路径挡住。本附录只记录挡点和 JSON source-gen 覆盖面，便于以后复核。

### 现状（已铺垫，开关仍关）

| 项 | 位置 | 状态 |
| -- | ---- | ---- |
| `PublishAot` | [Tigercat.Admin.Api.csproj](../Tigercat.Admin.Api/Tigercat.Admin.Api.csproj) | 注释掉，**保持注释** |
| `InvariantGlobalization` | 同上 | `true`（AOT 友好，但不是 AOT 本身） |
| `AppJsonContext` | [Serialization/AppJsonContext.cs](../Tigercat.Admin.Api/Serialization/AppJsonContext.cs) | STJ source-gen，覆盖 HTTP 契约包络 |
| `ConfigureHttpJsonOptions` | [Program.cs](../Tigercat.Admin.Api/Program.cs) | `TypeInfoResolverChain` 插入 `AppJsonContext.Default` |
| 端点注册 | `Program.cs` `MapEndpoint<T>()` | 显式 `new TEndpoint()`，不做程序集扫描（注释写「AOT compatible」） |
| Docker | [Tigercat.Admin.Api/Dockerfile](../Tigercat.Admin.Api/Dockerfile) | `ENTRYPOINT ["dotnet", "Tigercat.Admin.Api.dll"]`，`aspnet:10.0` |
| CI | [.github/workflows/ci.yml](../.github/workflows/ci.yml) | `dotnet test` / 前端 / e2e，无 AOT |

官方兼容性：ASP.NET Core 10 的 Minimal API 与 SignalR 都是**部分**支持 Native AOT；MVC 不支持。见 [ASP.NET Core Native AOT](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/native-aot)。EF Core 10 的 NativeAOT / 预编译查询仍标 **experimental, not production**，运行时模型构建会走 `NativeAotNoCompiledModel`。见 [EF NativeAOT and precompiled queries](https://learn.microsoft.com/en-us/ef/core/performance/nativeaot-and-precompiled-queries)。

本机评估（2026-09-05，.NET SDK 10.0.400）：

```bash
dotnet build Tigercat.Admin.Api/Tigercat.Admin.Api.csproj -c Release \
  -p:IsAotCompatible=true -p:PublishAot=false --no-incremental
```

- 228 条 IL2026 / IL3050 / IL2090 警告，0 error。这是分析器，**不是** native publish。
- 其中约 166 条来自 `MapGet` / `MapPost` / `MapPut` / `MapDelete`（未开 RequestDelegateGenerator 时的固定噪声）。
- 其余主要是无 `JsonTypeInfo` 的 `JsonSerializer`、`ConfigurationBinder.Get<T>`、`Configure<TOptions>`、EF `DbContext` 构造 / `MigrateAsync` / `EnsureCreatedAsync`，以及导出路径的 `GetProperties`。
- 分析器只扫本项目源码，**不会**把 MiniExcel、Scalar、FreeRedis、StackExchange.Redis 的内部 trim 警告算进来；那些要等 `PublishAot=true` 的 ILC 全图。本环境没有 `clang`，未跑 ILC，也不应为此改 CI。

### 包级挡点

直接依赖以 [Tigercat.Admin.Api.csproj](../Tigercat.Admin.Api/Tigercat.Admin.Api.csproj) 和 [Tigercat.ServiceDefaults.csproj](../Tigercat.ServiceDefaults/Tigercat.ServiceDefaults.csproj) 为准。

| 包 | 当前角色 | 为何挡完整 AOT |
| -- | -------- | -------------- |
| `Microsoft.EntityFrameworkCore.Sqlite` 10.0.8、`Npgsql.EntityFrameworkCore.PostgreSQL` 10.0.2、`Microsoft.EntityFrameworkCore.InMemory` 10.0.8 | 运行时三选一 | NativeAOT 需要编译模型 + 预编译查询（EF 10 仍实验）。`OnModelCreating` 运行时建模型在 AOT 下会失败。三个 provider 都编进同一个程序集。 |
| `SQLitePCLRaw.bundle_e_sqlite3` 2.1.13 | SQLite native | 原生互操作；AOT 还要处理 native 库打包，且与动态 provider 叠加。 |
| `Scalar.AspNetCore` 2.14.14、`Microsoft.AspNetCore.OpenApi` 10.0.8 | Development Scalar；生产默认关 | OpenAPI 文档生成走反射。包被引用就会进 trim 图。生产即使不映射 `/scalar`，AOT 发布仍要处理该依赖。 |
| `StackExchange.Redis` 2.13.17、`Microsoft.Extensions.Caching.StackExchangeRedis` 10.0.8 | 缓存 L2、`IConnectionMultiplexer` | 库已改善 AOT，但未作为本仓库的 AOT 门禁；Lua/`ScriptEvaluate` 一类 API 仍可能 trim 警告。 |
| `FreeRedis` 1.5.5 | Redis Streams 发布/消费 | 未标 `IsAotCompatible`；阻塞命令与动态调用不适合 AOT。 |
| `MiniExcel` 1.44.1 | `GET /api/export/*` 的 xlsx | `SaveAs` 对 `List<Dictionary<string, object?>>` 做反射映射。 |
| `Microsoft.Extensions.Caching.Hybrid` 10.0.0 | `ICacheService` | 包本身可 AOT，但默认 JSON 在 AOT 下必须 `WithJsonSerializerOptions` 接到 source-gen；当前是裸 `AddHybridCache()`。 |
| `Microsoft.AspNetCore.SignalR`（共享框架） | `/hubs/monitor`、`/hubs/chat` | ASP.NET Core 10 对 SignalR 仅部分支持。默认 JSON hub protocol 不用 `AppJsonContext`。 |
| OpenTelemetry 1.15.x（含 `Instrumentation.EntityFrameworkCore` 1.15.1-beta.1） | ServiceDefaults | instrumentation 大量 DiagnosticSource / 反射；beta EF 探测不是 AOT 目标。 |

`Microsoft.EntityFrameworkCore.Design` 是 `PrivateAssets=all`，不进发布输出，不是运行时挡点。

### 应用代码挡点

这些是本仓库自己的形状，不是「换包版本」能消掉的。

1. **动态 `Database:Provider`。** [DatabaseProviderResolver](../Tigercat.Admin.Api/Data/DatabaseProviderResolver.cs) 在解析 `IServiceProvider` 时在 Sqlite / PostgreSQL / InMemory 之间切换。AOT 编译模型按 provider 生成；一个二进制三种 provider 要么三种模型全编进去，要么发布时钉死一种。当前设计就是运行时选择。
2. **EF 运行时模型与迁移。** `AdminDbContext.OnModelCreating` 手写 Fluent 配置；启动走 `DbInitializer` 的 `EnsureCreatedAsync` / `MigrateAsync`。没有 `Microsoft.EntityFrameworkCore.Tasks` 编译模型。
3. **RequestDelegateGenerator 未开。** 每个 `MapGet`/`MapPost` 都会 IL2026/IL3050。AOT 模板靠 source-gen 拦截器消这些警告。
4. **`WebApplication.CreateBuilder`。** 不是硬挡，但 AOT 模板用 `CreateSlimBuilder` 才能把 IIS / HTTPS / 多余 logging 裁掉。
5. **配置绑定。** `Configure<MediaOptions>`、`Get<AuthRateLimitOptions>`、`Get<ForwardedHeadersSettings>`、`Get<string[]>`（CORS）、多处 `GetValue<bool>`。AOT 需要配置 source-gen 或把选项改成手动读标量。
6. **导出反射。** `ExportEndpoints.PropertyAccessorCache<T>` 对 `GetProperties` + `Expression.Compile`（动态代码），JSON 导出再 `SerializeToUtf8Bytes` 一份 `List<Dictionary<string, object?>>`。xlsx 交给 MiniExcel。
7. **SignalR 载荷。** `MonitorHub` 推 `MonitorSnapshotResponse`，聊天 fan-out `ChatMessageResponse[]`。这两种类型已在 `AppJsonContext`，但 hub 不走 `ConfigureHttpJsonOptions`。
8. **HybridCache 泛型。** L2 序列化的类型：`string`（2FA / 忘记密码）、`string[]`（权限）、`SettingItemResponse[]`（设置）。后两个已在 source-gen 里，但 `AddHybridCache()` 没有接 `AppJsonContext`。
9. **媒体 provider 解析。** 目前只有 `Local`，`ActivatorUtilities.CreateInstance<LocalMediaStorageProvider>` 类型已知，不是主挡点。
10. **Docker / CI。** 原生可执行文件不能再 `dotnet *.dll`；CI 也没有 clang / native RID 矩阵。两者都不改。

RateLimiter、CORS、HealthChecks、Identity **仅** `PasswordHasher<T>`、显式 `MapEndpoint<T>` 与 `InvariantGlobalization` 不构成挡点。

### JSON source-gen 覆盖

`AppJsonContext`（`JsonSourceGenerationOptions`：camelCase）已注册 HTTP 请求/响应包络，并在 `ConfigureHttpJsonOptions` 与 Redis Stream / 审计日志的 `JsonSerializerOptions.TypeInfoResolverChain` 里插入；后两者共用 `AppJsonContext.CreateSerializerOptions()` 创建的选项。端点成功/失败路径普遍写 `Results.Json(..., AppJsonContext.Default.ApiResponse…)`，而不是反射 overload。

已覆盖的域（`[JsonSerializable]`，约 210 条，含 `ApiResponse<T>` / `PagedResponse<T>` 包装）：

| 域 | 代表类型 |
| -- | -------- |
| 包络 | `ApiResponse<object>`、`ApiResponse<string>` |
| 认证 | `LoginRequest` / `LoginResponse`、`RegisterRequest`、改密、2FA、忘记密码、`UserPermissionsResponse` |
| 用户 / 角色 | CRUD 请求、`UserItemResponse`、`RoleDetailResponse`、`PermissionInfoResponse` 及分页 |
| 统计 / 导出行 | `StatsOverviewResponse`、`StatsTrendResponse`、`ExportUserRow`、`ExportRoleRow` |
| 设置 / 媒体 | `SettingItemResponse[]`、`UpdateSettingsRequest`、媒体列表/详情/引用/孤儿清理 |
| 通知 / 监控 / 任务 | `NotificationItemResponse`、`MonitorSnapshotResponse`、`AdminTaskResponse` 及对应请求 |
| 工单 / 聊天 / 评论 | `TicketResponse`、`ChatMessageResponse[]`、`CommentResponse` |
| 项目 / 日历 | `ProjectResponse`、`CalendarEventResponse`、`CreateCalendarEventRequest` |
| 内容 / 作业 / 导入 | `ArticleResponse`、`JobResponse`、`ImportJobResponse` 及创建/更新请求 |
| 健康 / 信息 | `HealthResponse`、`HealthDependencyStatus`、`InfoResponse` |
| 事件 | `EventEnvelope` |
| 字典 / 数组 | `Dictionary<string, string>`、`Dictionary<string, string?>`、`Dictionary<string, HealthDependencyStatus>`、`string[]` |

HTTP JSON 体（Minimal API 绑定 + `Results.Json`）对已注册类型来说，source-gen **覆盖了 API 包络**。缺口在「注册了但调用没带 `JsonTypeInfo`」以及「类型本身无法静态化」：

| 缺口 | 位置 | 说明 |
| ---- | ---- | ---- |
| `JsonSerializer.Serialize/Deserialize` 不传 `JsonTypeInfo` | `ContentEndpoints.EncodeStringArray` / `DecodeStringArray` | 类型 `string[]` 已注册，调用仍走反射 overload（IL2026/IL3050） |
| 同上 | `NotificationsEndpoints` 元数据、`AdminNotificationService.SerializeMetadata` | `Dictionary<string, string>` 已注册，调用未传对应 `JsonTypeInfo` |
| 同上 | `DbInitializer` 种子 `TagsJson` / `ColumnJson` | 启动时反射序列化 |
| `EventEnvelope.Data` 为 `Dictionary<string, object?>` | 信封定义、审计 `FormatDataValue`、Redis Stream 发布/消费 | `object?` 运行时类型无法 source-gen。审计/Stream 虽把 `AppJsonContext` 放进 `TypeInfoResolverChain`，调用仍是泛型 reflection overload，多态 payload 在 AOT 下会失败 |
| 导出 JSON | `ExportEndpoints.BuildJsonResult` | `List<Dictionary<string, object?>>` + 新的 `JsonSerializerOptions`（无 source-gen） |
| HybridCache L2 | `AddHybridCache()` | 未 `WithJsonSerializerOptions`；AOT 下 L2 JSON 需要 context |
| SignalR JSON protocol | `AddSignalR()`、`MonitorHub`、`ChatRealtimeNotifier` | 不使用 `AppJsonContext` |
| 配置 POCO | `MediaOptions`、`AuthRateLimitOptions`、`ForwardedHeadersSettings` | 不是 STJ 问题，是 `ConfigurationBinder` |

`ApiResponse<object>` 只能稳住失败包络（`data` 为 null）。不要把它当成任意成功载荷的 AOT 逃逸口。

### 以后若再评估（现在不做）

按顺序才有意义，且**仍然默认不做**：

1. EF NativeAOT 达到生产声明；本仓库生成编译模型，并在发布时钉死单一 `Database:Provider`。
2. 打开 RequestDelegateGenerator；JSON 反射调用全部改成 `AppJsonContext` 的 `JsonTypeInfo`；`EventEnvelope.Data` 改为 `JsonElement` 或封闭标量字典。
3. HybridCache 接到同一 context；SignalR 使用带 source-gen 的 JSON hub protocol。
4. 替换或删除 MiniExcel；导出字段改为显式选择器，而不是 `GetProperties`。
5. Scalar/OpenAPI 从 AOT 发布图里拿掉（继续仅 Development / 可选登录后打开）。
6. 证实或替换 FreeRedis / StackExchange.Redis / OTEL instrumentation。
7. Docker 改为 native RID + `runtime-deps`，入口不再是 `dotnet *.dll`。
8. 只有 ILC publish **零 trim/AOT 警告** 且核心契约测试在原生二进制上通过，才考虑把 `PublishAot` 写进 csproj。即便那时，也先不要加进 CI。

在此之前，发布模型保持：`dotnet publish`（非 AOT）→ `aspnet:10.0` 镜像 → `/api/health` 探针。
