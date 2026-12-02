# 路线图收尾与待验证事项

本文件只维护尚未验证的分支和当前演示边界。开发顺序见 [Roadmap](../Roadmap.md)，组件增强见 [上游需求](tigercat-upstream-requirements.md)。已验证项目从活动清单移除，历史由 Git 保留。

## 下一轮验证

- [ ] **UP-02 人工验收**：复核双端认证表单、个人中心演示说明、异常返回与嵌入内容。UP-12 已在隔离的真实 .NET 服务验证双端 2FA 启用 / 刷新 / challenge 登录 / 关闭、忘记密码、Header 改密，以及角色权限变更后刷新进入 403 / 恢复；InMemory / SQLite 共 114 项 HTTP 检查通过。真实 TOTP / 短信 / 邮件尚未接入，跨域站点的嵌入策略与实体设备操作仍需实际环境确认。
- [ ] **真实触摸拖放**：UP-05 的 Tasks 双端已通过 Chromium 原生触摸模拟：820px 下跨列移动、落点提示、释放写回与刷新保持，375px 下预览及取消。UP-09 的 Performance 双端 375px 已通过原生触摸提交、取消与释放，也验证鼠标排序、键盘提交 / Esc / Tab / 切 Tab 取消。实体触屏的跨列、滚动和释放仍待人工验收。
- [ ] **打印人工验收**：UP-04 已通过浏览器实际打印克隆验证 React / Vue 浅色与深色共 4 份 A4 PDF、16 页，分页、水印、重复表头及页眉页脚均已检查；操作系统打印对话框与实体打印仍待人工验收。
- [ ] **最终人工验收**：各批次已实现与自动验证的结果仍需用户确认，尚未归档。UP-12 的双端 Settings / Tickets 桌面、375 px、暗色及真实 2FA 共 14 张最终截图已由总控视觉复核；不代替实体触屏、操作系统打印和系统剪贴板在目标环境的验收。

## 当前实现的真实边界

| 范围 | 已有实现 | 尚待增强 |
| ---- | -------- | -------- |
| 内容与图库 | 文章字段、协作者和附件引用走 [内容 API](api/content.md)；原生文件选择上传后随正文保存并可刷新恢复；图库裁剪上传真实位图，标注持久化，文件详情可读取，见 [媒体 API](api/media.md)。UP-07 已核对旋转后 512 × 288 输出和像素结果 | 实体触屏操作待人工验收 |
| Settings / Tickets | Settings 的 Logo 使用原生文件输入，上传成功后预览，保存设置才持久化引用；取消、上传失败和保存失败保留已有值。Tickets 继续保存标题、分类、优先级和描述 | 工单附件尚未接入上传或持久化；界面明确提示，未提供无效文件选择器 |
| 定时任务 | 列表、新建、编辑、启停和 Gantt 窗口走 [Jobs API](api/jobs.md) | Cron / nextRun 为展示字段，无真实调度执行器和运行历史；种子任务 JOB-1002 的 cron 是周日，示例 `lastRun`、`nextRun` 落在周一，是否修正示例日期待用户决定，NX-04 接入真实调度后按实际时间计算 |
| 数据导入 | 用户 CSV 解析、映射与校验走 [Import API](api/import.md)；后台逐行写入用户与角色并持久化真实进度和结果，GET 只读，刷新 / 重启续跑，双端提供结果页和失败行下载 | 仅支持用户追加、重复跳过；状态 / 头像、覆盖更新及其他业务目标未接入；失败行密码列为空，补填后重导 |
| 登录流程 | .NET 各数据库提供程序统一使用 EF 用户和会话，管理 / 注册 / CSV 导入账号可登录；禁用 / 删除、改密及密码重置撤销旧会话并断开对应 Monitor / Chat 连接，权限变更在下一次受保护请求生效。双端真实 2FA、找回密码、改密及权限刷新已验证，见 [认证契约](api/auth.md) 和 [前端规范](frontend.md#认证个人中心与异常恢复) | 非 Production 演示码仍为 123456；Production 未配置真实 TOTP / 短信 / 邮件投递时明确关闭相关能力并返回 503。Mock 仅实现演示认证，不能等同 .NET 的安全保证。登录时升级密码哈希、找回密码和用户自行改密均调用 `EfUserStore.UpdatePasswordAsync`，该方法未刷新用户的 `UpdatedAt`。注册保存用户时，任意 `DbUpdateException` 都映射为 `409`「用户已存在」 |
| 个人中心 | 用户名来自会话，2FA 状态走 API，加载失败可重试，启用需确认、可取消 | 手机、签名、偏好、统计和设备历史为明确标注的演示；未接资料或偏好保存接口 |
| Help / About | UP-10 / UP-11 提供 15 篇实际入口指南、搜索与 5 篇递增加载、空态和准确的 Mock FAQ；Anchor / ScrollSpy 绑定 Shell 滚动容器，Code / CopyButton 提供复制反馈；About 区分 API / UI 版本、支持故障重试和分区直接链接 | 反馈仅为演示提示；系统剪贴板、实体设备操作与最终人工验收待复核 |
| Reports | 概览与趋势走 [统计 API](api/dashboard-export.md)，预览与导出使用相同 days；PrintLayout.print() 隔离报表打印，DataExport customExport 下载 CSV / JSON / XLSX；双端浅 / 深色共 4 份 A4 PDF、16 页已验证 | 操作系统打印对话框与实体打印待人工验收；导出重新查询，数据变更后需刷新预览 |
| Performance | 12,000 日志 / 10,000 表格内存造数；双端桌面 / 375px / 暗色首尾、48px 行高、sticky 和内部滚动通过；鼠标、键盘与原生触摸模拟提交 / 取消 / 释放已验证 | 真实服务端大数据未接入；实体触屏待人工验收；不为演示引入另一套拖拽包装 |
| Analytics | 高层图与基元示例；预设和自定义区间按包含首尾的天数缩放示例规模，联动 KPI、趋势、热图与渠道明细 | 基元 ChartTooltip 固定关闭；Scatter 为固定示例，Heatmap 使用固定星期 / 时段生成样本后缩放；真实业务日期查询、坐标格式和进一步交互联动推迟 |
| 健康响应与安全检查 | `database` 连接探测返回 false 时给固定消息，捕获异常时给异常文本。仅 Production 查询管理员哈希，查询异常可能出现在 `security.message`。见[运维指南](operations.md#认证与请求面) | 三项待用户决定：异常文本公开到什么程度（改为通用说明时需补日志）；是否记录 `security` 收集的具体原因（目前既不返回也不记日志）；Production 使用 InMemory 或其他非 PostgreSQL 提供程序时是否告警（会影响现有测试夹具） |
| 审批与工单写入 | 表单字段模式按当前步骤的权限表与身份计算，动作、撤回和评论的规则见 [审批契约](api/approvals.md) | `main` 既有行为：默认游标在 `start` 时，省略 `nodeKey` 或显式选中 `start` 都能写入权限表里没有出现的路径；未知键的评论回落到默认游标，未知键的同意返回 `400`。S05 改为按所选节点取权限表：显式选中已走完的 `start` 时评论仍能写入该节点配置为可编辑的标题，游标在 `start` 时显式选中 `manager` 会跳过未配置的路径。S05 也修正了 .NET 的转交游标：显式转交 `start` 后保留仍在进行中的游标，与 MockApi 一致。审批动作端点不捕获工单回写的异常，Development 下 `500` 响应体带数据库错误文本，与健康响应的公开口径一并评估；工单 UPDATE 已提交而请求在 `SaveChangesAsync` 返回前被取消时，重试结果一致 |
| 审批 Mock 与 .NET 的残余差异 | MockApi 由 `@expcat/tigercat-core` 的 reducer 推进，适配层按 .NET 顺序路过嵌套抄送并补正三处库行为，见 [上游需求 2.7](tigercat-upstream-requirements.md#workflow-reduce-addsign) | 常规推进时被略过的嵌套审批子树、无可选分支的条件、带分支条件的节点、`end` 节点以及 `end` 后仍有剩余待办时的处理，两端仍有差异，明细见 [审批契约](api/approvals.md)；后续若统一两端，应允许处理剩余待办并在最后一票后结束 |
| 审计与媒体清理 | [审计清理](api/audit.md) 与 [媒体孤儿清理](api/media.md) 支持 `dryRun`，双端审计页显式传值 | 省略 `dryRun` 即真实删除（Mock 的媒体清理省略时为试运行，与 .NET 相反）。实现对话建议默认改为试运行，备选是补文档写明默认值，待用户决定。一条损坏的审计 payload 会让列表、导出和详情返回 `500`，清理共用这段读取逻辑；实现对话建议跳过无法解析的条目并记含条目 id 的警告日志，详情返回 `404`，待用户决定 |
| 媒体白名单与尺寸 | 上传按 MIME、扩展名和文件大小校验，尺寸读取规则见 [媒体 API](api/media.md) | `Media:AllowedContentTypes` 与 `AllowedExtensions` 只能在默认集合内收窄，配置默认集合之外的类型时放行类型却仍被固定配对表拒绝；SVG `viewBox` 的有限值超出 `int` 范围时转换结果未定义，宽高为 0 或负数时仍返回尺寸。拒绝还是夹到边界需先定口径 |
| 导出列名与跨提供程序排序 | CSV 表头和 XLSX 列名为 camelCase，与列表字段名一致，见 [统计与导出 API](api/dashboard-export.md) | 列表和导出里关联名称的拼接顺序、按 `DisplayName` 排序时空值的位置随数据库提供程序而变。实现对话建议关联名称按关联 Id 升序（与 PostgreSQL、SQLite 当前输出一致）；空值在升序和降序都排最后（会改变 PostgreSQL 降序和 SQLite、InMemory 升序的现有输出），决定时要明确 `null` 与空字符串是否同组。两项待用户决定 |
| 事件与监控可靠性 | Redis Stream 事件、幂等与 Monitor 推送的配置见 [运维指南](operations.md#媒体redis-与事件) | 工单保存时的任何 `DbUpdateException` 都返回 `409`「工单编号冲突」；事件通道健康检查与 Redis 消费者各自生成同一消费组名。Redis 消费者名不删除、`XPending` 每轮只取前 10 条、幂等锁被占用时直接 Ack、处理失败没有重试上限和死信、内存幂等服务不清理过期项；监控推送逐连接发送，某个连接抛错时本轮其余连接被跳过。需要先定重试上限和死信口径 |
| 前端工程与 Mock 的已知差异 | 请求层、标签页和 Mock 认证的现有行为见 [前端规范](frontend.md) 与 [认证契约](api/auth.md) | `utils/request.ts` 对 `Headers` 实例和元组数组的展开会丢失，非 `FormData` 正文一律加 JSON 的 `Content-Type`；`getSafeReturnTo` 硬编码的路径集合与常量重复；eslint 只覆盖 js 和 jsx；autoprefixer 声明了但没有使用，tailwind 相关包列在 dependencies；vite 的 manualChunks 有一段冗余条件。`useTagsView` 在路由尚未提交时关闭目标标签会被当成后台关闭，根因未动，e2e 用例已改为等路由提交后再关闭。Mock 用户名按 JS `toLowerCase()` 保存，`İx` 存成含组合点的 `i̇x`（.NET 的 `ToLowerInvariant` 保留 `İ`）；管理端创建与 CSV 导入按保存值校验，Mock 拒绝 `İx` 和 50 个 `İ`，.NET 接受；登录用 JS `trim()`，与写入口的 `trimDotNet` 对 U+0085 等首尾空白的处理不同 |
| 媒体 Logo 缓存（H31） | 强制删除站点 Logo 时，先让设置缓存失效，再保存清空的 Logo 和引用删除 | 缓存失效与数据库保存之间，并发读取可能把旧 Logo 写回缓存，缓存有效期为 5 分钟 |
| 工单 UTC 测试（H54） | 创建工单用例将存储时间与请求前后的 UTC 时间比较，在 UTC+8 可识别误用 `DateTime.Now` 的写入 | 本地 UTC 偏移为零时，两种写法的时间值相同。若要让门禁在各时区都能识别，可指定非零偏移的测试时区或检查写入代码 |
| Mock 评论目标（H66） | 当前读写均按 .NET 空白规则裁剪 `targetId`，工单与项目页使用规范 ID | 旧演示会话里手工写入、首尾带 U+0085 的 ID 会因查询时去掉该字符而匹配不到。`targetType` 在 Mock 用 JS `trim()`，在 .NET 用 `NormalizeOptional`，两者对 U+0085 等字符的处理不同 |
| 注册成功页与异常页（H77） | Vue 异常页根据 vue-router 历史状态判断能否后退，React 使用路由索引 | 注册成功页左侧装饰文案不同。首条异常页经手动改 hash 离开再后退时，Vue 可能允许再次后退离站，React 拦住。首条目经站内跳转、后退，再手动改 hash 到异常页时，Vue 可能继承已失效的 `forward` 并回落到首页路由，React 仍可退回首条目 |
| Mock 布尔设置（H82） | `parseDotNetBool` 去首尾空白并忽略大小写，接受 `true`、`false`。设置写入会拒绝含 NUL 的值 | 对首尾带 U+0000 的存量值，.NET `bool.TryParse` 会去掉该字符，Mock 保留并判为无效。正常演示写入不会产生这种值 |

编辑器使用内置引擎；确定编辑需求后再评估 engine / highlighter。Help 的 Anchor / ScrollSpy 绑定 Shell 滚动容器；UP-10 的文章入口、搜索、分页和 FAQ 已实现并通过双端定向验证。

/500 是独立演示入口，未接全局请求失败跳转或错误边界；结合具体失败场景决定是否补全局兜底，避免把普通请求失败一律跳走。
