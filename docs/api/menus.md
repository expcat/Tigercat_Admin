# 动态菜单 schema API

返回结构、认证头和通用错误见 [../api.md](../api.md)。`GET /api/menus/schema` 只需登录（`RequireLogin`），供 Shell 拉完整树。节点 CRUD 按端点校验 `menu:*` 权限。

`GET /api/menus/schema` 的 `data` 是后端风格的 `MenuSchemaNode` 树（与 `@expcat/tigercat-core` 的 `MenuSchema` 对齐）。返回**完整**树，节点上的 `permission` 只声明所需权限码；前端用 `filterMenuByPermission` 按当前用户或预览角色权限过滤，再用 `menuSchemaToMenuItems` 转成现有 `Menu` 的 `items`。不要在服务端按用户裁剪后再让前端无法复现同一棵树。

侧栏分两棵：`items` 是主菜单，`bottomItems` 是底栏（关于）。个人中心等不进侧栏的页面不在本接口里，仍由前端 `SHELL_HIDDEN_MENU_SCHEMA` 解析标题和面包屑。

`path` 是站内路径。Shell 用 `schemaToRouteRecords` + `pageMap` 生成主要业务路由，点击侧栏按节点 `path` 跳转（`getShellNavigatePath`），不会把 `path` 写成 `MenuItem.href`，以免 hash 演示路由整页跳走。菜单管理轻页可增删改节点；新 key 若在 `pageMap` 里有对应页，或带安全 `iframeSrc`，会进入 mixed 路由；否则侧栏能显示但没有可挂载的页面。

父子节点都可以设置 `path`。Shell 按各自的站内路径绑定页面，先处理父节点，再按菜单顺序处理子树。同一路径使用最先绑定的节点；实时菜单优先于打包的后备路由。`flatMenu` 控制子菜单是否提升显示，两种显示方式都可以打开子页面。

.NET API 通过现有 `AdminDbContext` 的 EF provider 保存完整 schema；首次读取空表时从 `MenusCatalog` 写入种子树。SQLite 已通过真实 API 重启验收，InMemory 重启后重置；PostgreSQL 的节点 CRUD 已在 14.18 临时实例上通过测试夹具核对，跨重启的持久化验收只在 SQLite 做过。MockApi 仍写入 `sessionStorage` 演示状态，当前标签页刷新后仍保留 CRUD 结果，不代表数据库持久化。

## 对象

`MenuSchemaResponse`：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `items` | array | 主侧栏 `MenuSchemaNode[]`，至少含仪表盘 |
| `bottomItems` | array | 底栏 `MenuSchemaNode[]`，初始只含「关于」，允许为空数组 |

`MenuSchemaNode`：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `key` | string | 稳定节点 id，对应 Shell 菜单 key |
| `label` | string? | 显示名 |
| `icon` | string? | 应用图标名（如 `dashboard`、`users`），不是框架节点 |
| `path` | string? | 站内路径，如 `/dashboard`、`/audit-logs` |
| `permission` | string? | 所需权限码；省略表示不限制。数组语义留给后续，当前种子与写入只用单码 |
| `hideInMenu` | boolean | 为 true 时过滤后不渲染本节点并提升子节点 |
| `hideInBreadcrumb` | boolean | 为 true 时应用应省略面包屑；`schemaToRouteRecords` 写入 route meta |
| `flatMenu` | boolean | 为 true 时菜单把子节点提到当前层，父级仍作叶子 |
| `iframeSrc` | string? | 嵌入页 URL，写入 route meta |
| `children` | array? | 子菜单 |

`MenuNodeWriteRequest`（创建 / 更新）：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `key` | string | 创建必填；更新忽略，以路径 `{key}` 为准 |
| `label` | string? | 显示名，最长 50 |
| `icon` | string? | 图标名，最长 32 |
| `path` | string? | 必须以 `/` 开头，最长 128 |
| `permission` | string? | 权限码，最长 64 |
| `hideInMenu` | boolean? | 默认 false |
| `hideInBreadcrumb` | boolean? | 默认 false |
| `flatMenu` | boolean? | 默认 false |
| `iframeSrc` | string? | 最长 512。仅允许站内绝对路径或绝对 HTTP(S) URL。以 `/` 开头的地址先去掉制表符、回车和换行，第二个字符是 `/` 或 `\` 时按协议相对地址拒绝（如 `//host`、`/\host`） |
| `parentKey` | string? | 空则挂到对应根；非空必须已存在 |
| `placement` | string? | `items` 或 `bottomItems`；仅 `parentKey` 为空时生效，默认 `items` |

`key` 需以字母开头，仅含字母、数字、下划线或连字符，最长 64。更新时若 `parentKey` / `placement` 变化则移动节点。

浏览器解析 `iframeSrc` 时会去掉制表符、回车和换行，并把斜杠后的反斜杠当作第二个斜杠。`/\host` 和 `/<制表符>/host` 都会被解析为协议相对地址。服务端与静态 Mock 都按去掉制表符、回车和换行后的值校验，拒绝这类地址。双端 Shell 在绑定路由和渲染 iframe 时都会按浏览器规则过滤这些地址。

绝对地址的主机末标签若是十进制数字或以 `0x` / `0X` 开头的十六进制数，按 [WHATWG URL 规则](https://url.spec.whatwg.org/#ends-in-a-number-checker) 校验 IPv4，判断时忽略末尾的根域点。真实 API 和 Mock 对 `http://example.123`、`http://256.1.1.1`、`https://example.0xff.` 返回 `400`「iframe 地址只支持站内路径或 HTTP(S) URL」。`http://127.0.0.1`、`http://[::1]:8080/page` 和 `https://example.cafe/page` 均可使用。

## 端点

| 方法与路径 | 权限 | 参数 / 请求体 | `data` | 错误 |
| ---------- | ---- | ------------- | ------ | ---- |
| `GET /api/menus/schema` | 登录 | 无 | 完整菜单 schema | 未登录 `401` |
| `POST /api/menus/nodes` | `menu:create` | Body：`MenuNodeWriteRequest`，`key` 必填 | 创建后的节点 | `400` 字段不合法 / 父节点不存在；`409` key 已存在；未登录 `401`；无权限 `403` |
| `PUT /api/menus/nodes/{key}` | `menu:edit` | Body：字段均可选。`label`、`icon`、`permission`、`iframeSrc` 和 `path` 省略或传 `null` 均保留原值，传空串 `""` 清空。前四项也可用纯空格清空，`path` 只含空格会返回 `400` | 更新后的节点 | `400` 字段不合法 / 不能移到自身或子孙下；`404` 节点不存在 |
| `DELETE /api/menus/nodes/{key}` | `menu:delete` | Path：`key` | `{ message }` | `400` 不能删除仪表盘或仍有子节点；`404` 节点不存在 |

角色预览不走独立接口：管理页 `GET /api/roles/{id}` 取权限码，在前端调用 core `filterMenuByPermission`。

MockApi 与 .NET API 共用同一棵种子树（含系统管理下的「菜单管理」、协作下的「审批中心」与「流程设计」）；.NET CRUD 写回 EF provider，Mock CRUD 写回当前标签页的演示状态。
