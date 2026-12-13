# 媒体资源 API

返回结构、认证头和通用错误见 [../api.md](../api.md)。管理接口需登录并按端点校验权限；内容读取接口不需要登录。

## 对象

`MediaItemResponse`：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `id` | number | 媒体资源 ID |
| `publicId` | string | 公开访问标识 |
| `originalFileName` | string | 原始文件名 |
| `storageProvider` | string | 当前内置为 `Local` |
| `contentType` | string | MIME 类型 |
| `extension` | string \| null | 扩展名 |
| `sizeBytes` | number | 文件大小 |
| `sha256Hash` | string \| null | SHA256 摘要 |
| `width` | number \| null | 图片宽度 |
| `height` | number \| null | 图片高度 |
| `url` | string | 内容访问 URL。未配置 `Media:PublicBaseUrl` 时为 `/api/media/{publicId}/content`，配置后为去掉末尾 `/` 的源加上该路径。用户 `avatarUrl` 使用同一种形式 |
| `uploadedBy` | string \| null | 上传人 |
| `createdAt` | string | UTC 创建时间 |
| `referenceCount` | number | 引用数量 |

详情对象为上述字段去掉 `referenceCount`，加上 `references[]`（`id`、`referenceType`、`referenceKey`、`displayName`）与 `annotations[]`。引用数取 `references.length`。`annotations` 默认 `[]`，使用 Tigercat `ImageAnnotation` 原始对象，不渲染到图片像素。

## 端点

| 方法与路径 | 权限 | 参数 / 请求体 | `data` / 返回 | 错误 / 事件 |
| ---------- | ---- | ------------- | ------------- | ----------- |
| `GET /api/media` | `media:view` | Query：`page` 默认 `1`；`pageSize` 默认 `20`、范围 `1-100`；`keyword`；`contentType`；`sortBy=name|size|type|createdAt`；`sortOrder=asc|desc` | 分页媒体对象 | 只返回未删除资源 |
| `POST /api/media` | `media:upload` | `multipart/form-data`：`file` 必填；`usage=logo|avatar|file` 可选，`logo`/`avatar` 仅允许图片 | 媒体对象 | `400` 非 multipart、表单无法解析、未选文件、空文件、过大、文件名超过 255、不支持 MIME/扩展名、MIME 与扩展名不匹配、Logo/头像非图片、SVG 声明的尺寸无效、图片尺寸超限；`409` 文件内容已存在，返回 `{ existing }` |
| `GET /api/media/{id}` | `media:view` | Path：媒体 ID | 媒体详情 | `404` 媒体资源不存在 |
| `PUT /api/media/{id}/annotations` | `media:upload` | Body：`{ annotations }` | 更新后的媒体详情 | `404` 不存在；`400` 非图片、形状字段无效、超过 100 个或 JSON 超过 64000 字符 |
| `GET /api/media/{publicId}/content` | 否 | Path：`publicId` | 文件流 | `404` 媒体资源或本地文件不存在；响应含 `Cache-Control` 和 `X-Content-Type-Options: nosniff` |
| `DELETE /api/media/{id}` | `media:delete` | Query：`force=true` 可强制删除已知引用 | `{ message }` | `404` 不存在；`409` 被引用或存在未知业务引用；失败事件 `admin.media.delete.failed`，强制删除事件 `admin.media.delete.forced` |
| `POST /api/media/batch-delete` | `media:delete` | Body：`ids` 必填；`force` 可选 | `{ message }` | `400` 未选择；`404` 任一 ID 不存在；`409` 任一资源被引用或存在未知引用；事件同删除 |
| `POST /api/media/orphans/cleanup` | `media:delete` | Body：`dryRun` 可选，默认 `true`（试运行） | `dryRun`、`matchedCount`、`deletedCount`、`items[]` | .NET 先列出文件，再读取全部媒体记录，仅匹配清单中没有对应记录的文件，与修改时间无关。上传先提交记录再写文件。试运行列出候选文件，显式传 `dryRun: false` 才删除。.NET 实际执行时发事件 `admin.media.orphans.cleaned`。Mock 的内容随媒体记录保存，预览与执行均返回零计数和空列表 |

单删和批删发布的 `admin.media.delete.forced` 事件中，`referenceCount` 是本次删除清理前的引用总数。强制删除会清理已知 `site.logo`、`user.avatar` 与 `content.attachment` 引用（文章附件以此为唯一来源）。单删和批删涉及 `site.logo` 时，先将 Logo 清空和引用删除一同保存，再让设置缓存失效。失效失败会记错误日志，删除照常完成，缓存中的旧 Logo 地址最多保留 5 分钟。只清理头像或文章附件时不让设置缓存失效。遇到未知业务引用时即使 `force=true` 也返回 `409`。

上传的 MIME 和扩展名须分别命中[部署白名单](../operations.md#媒体redis-与事件)，并且两者配对。默认扩展名使用固定配对（例如 `.jpg` 和 `.jpeg` 对应 `image/jpeg`）。其他扩展名使用 ASP.NET Core `FileExtensionContentTypeProvider` 给出的单个 MIME，忽略大小写。映射缺失或声明不匹配时返回 `400`「文件扩展名与 MIME 类型不匹配」。静态 Mock 使用默认白名单和固定配对。

上传文件名以浏览器实际提交的 multipart 文件名为准，Chromium 会把文件名里的 `"`、CR、LF 分别转义成 `%22`、`%0D`、`%0A`。先去掉最后一个 `/` 或 `\` 及其之前的内容，两种分隔符在所有平台都按路径处理。剩余部分按 UTF-16 码元计长，扩展名计入，路径不计入，最长 255，超出返回 `400`「文件名长度不能超过 255」。MockApi 在去路径前按同一规则转义，再用于计长和保存。两端都不再解码，文件名里原有的字面 `%22` 保持原样，保存的 `originalFileName` 也是这一表示。

图片的 `width`、`height` 由服务端读取文件头得到，读不出时为 `null`。SVG 只取根元素，根元素的本地名必须为 `svg`，可带命名空间前缀。根名区分大小写，`<SVG>` 在本版取不到尺寸。根元素之前允许 XML 空白、BOM、注释、处理指令和 DOCTYPE（含带方括号的内部子集），出现其他内容或根名不符时不取值。处理指令到第一个 `?>` 结束，数据里可以含问号和 `>`。注释到第一个 `-->` 结束，含连续 `--` 或以 `-` 结尾的非法注释也会跳过。根标签上的 `width`、`height`、`viewBox` 必须使用成对的单引号或双引号，未加引号的属性不参与取值。

读取属性值时，字面 tab、CR、LF 转为空格，CRLF 记一个空格。十进制和十六进制数字字符引用会展开为对应字符，十六进制接受小写 `x` 和大写 `X`，例如 `&#32;`、`&#x20;`、`&#X20;` 都得到空格。五个预定义实体 `&lt;`、`&gt;`、`&amp;`、`&apos;`、`&quot;` 也会展开。字符引用产生的 tab、CR、LF 保留原字符。替换只扫描一次，`&#38;#32;` 的结果是字面 `&#32;`。无效的字符引用、其他实体引用和 DOCTYPE 内部子集声明的实体不展开。

`width`、`height` 接受无单位或 `px` 的有限数，可带正负号、小数点和指数记法，例如 `+2e1px`、`2.75e1`。值首尾的空白忽略，单位前有空白的值（如 `20 px`、`Infinity px`）视为不可读取的像素尺寸。`%`、`em`、`pt` 等其他单位不作为像素宽高。两个像素尺寸都有值时优先使用，两者不齐时取根 `viewBox`。没有可读取的尺寸时仍可上传，宽高保存为 `null`。

`viewBox` 按空格、制表符、回车、换行或逗号拆分并去掉空项，恰有 4 项时读取后两项，前两项不参与尺寸校验。例如 `a b 200 100` 得到 200×100。即使根元素已经给出两个像素尺寸，也要校验这两项。

根元素声明的像素宽高和四项 `viewBox` 的宽高都必须是有限正数，最大为 2147483647。按中点取偶规则取整后至少为 1 像素，例如 2.5 取 2，3.5 取 4。任一尺寸越界、非有限或取整后不足 1，或四项 `viewBox` 的宽高无法解析，上传返回 `400`「图片内容无效」。SVG 声明尺寸先于内容查重校验，已有同内容的旧记录时也返回该错误。通过声明尺寸校验的重复文件仍返回 `409` 和 `data.existing`。

标注每项必需非空字符串 `id` 与 `type`。`rectangle` / `ellipse` 必需有限数字 `x`、`y`、`width`、`height`，宽高非负；`polygon` / `freehand` 必需 `points: { x, y }[]`（有限数字，至少 3 / 2 个点）。可选 `label`、`color` 必须为字符串，`data` 必须为对象。无效请求不覆盖已保存标注；.NET 与 Mock 使用相同校验。

列表排序以 ID 为次序保证同值时稳定。文件列表每页 20 条，图库“已保存”每页 12 张图片；站内详情路由 `/files/:id` 独立读取详情。图库裁剪上传 `CropResult.blob`，反馈尺寸来自解码后的输出像素；保存失败保留裁剪与标注草稿供重试。Mock 在当前标签页的 `sessionStorage` 保存原文件 data URL、SHA256、尺寸与标注，刷新可恢复；容量不足时写入失败会反馈错误。

## 关键示例

上传请求：

```text
POST /api/media
Content-Type: multipart/form-data

file=<binary>
usage=avatar
```
