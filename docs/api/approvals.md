# 审批 Mock API

返回结构、认证头和通用错误见 [../api.md](../api.md)。本组接口均需登录（`RequireLogin`），不额外校验权限码。这是 Admin 中台演示用的内存状态机，**不是** Flowable / Camunda / BPMN 引擎。组织树不进 Tigercat 主包；Admin 用 Mock 通讯录解析 `ApproverSource`。

实例存在内存（.NET 进程内 `ApprovalStore`；MockApi 写入 `sessionStorage` 演示状态）。重启 .NET API 会回到种子数据；Mock 演示刷新会话前会保留动作结果。

工作台使用审批中心同一独立演示身份，先通过 `GET /api/approvals/contacts` 核对 ID / username；匹配后读取 `lane=todo&page=1&pageSize=5` 并显示该身份的完整待办总数。未匹配时不读取待办，也不显示虚构的零计数；文案始终区分演示身份与当前登录账号。

列表按当前登录用户划分四条车道：待办（当前处理人且未结束；有 `tasks[]` 时看该用户是否有 `pending`/`active` 任务，**不含** `blocked` 前加签暂停）、已办（当前用户曾操作）、抄送（`cc` 含当前用户）、我发起的（`starter` 为当前用户）。同一实例可以同时出现在多条车道。加签待办、退回后的再提交待办走同一套 `tasks[]` 写回，不是假按钮。

无 `tasks` 时写回兼容 2.4.2 **节点级**（一次同意推进当前 `kind=approve` 节点），操作人须是当前节点 `actor`；任一节点未设单数 `actor` 时按 `actors` 校验。有 `tasks[]` 时同意写到**当前用户任务**，会签按人累计。

除撤回和评论外，写动作都要求当前用户是对应节点的待办处理人：有 `tasks[]` 时须持有 `pending` / `active` 任务，同意、驳回、转交和加签都接受仅有姓名且与当前用户匹配的待办，无 `tasks` 时按上述节点处理人规则校验。`nodeKey`（未传时取 `currentStepKey`）指向已存在但不在进行中的节点（`status` 不是 `active`）时返回 `400`，提示「节点不在进行中，无法操作」；请求缺必填项时仍返回各自的提示。空白键按省略处理，游标无效时依次查找首个进行中、待处理节点。显式未知键返回「当前没有可处理的审批步骤」。按钮要求的意见缺失时先返回动作提示。指定他人 `taskId`、任务不属于当前用户、没有待办任务均返回 `400`「当前用户无待办任务」，不会推进实例或关联工单。依次节点里有人被前加签暂停，或还没轮到本人时，本人对该节点的同意、驳回、转交、加签、退回和 `request_changes` 都返回 `400`，实例不变。撤回仍只校验发起人，评论不推进流程。

对符合请求类型的动作，认证和业务校验依次进行，首次失败即返回，实例保持原状。

| 顺序 | 校验与结果 |
| --- | --- |
| 1 | 登录校验（`401`）。业务校验先识别动作，再检查 `comment` 动作的意见，分别可返回 `400`「无效的审批动作」或「评论内容不能为空」。即使单号不存在，空评论也返回 `400`。 |
| 2 | 查实例（`404`），随后检查转交对象、加签对象、退回目标是否提供（`400`）。例如对不存在的实例提交空转交对象返回 `404`。 |
| 3 | 检查步骤树非空、终态可否操作、动作节点存在且进行中。评论允许在终态提交，评论与撤回均跳过节点存在性和进行中校验。 |
| 4 | 按动作节点的按钮策略校验必填意见，再检查待办归属、依次节点是否轮到本人。加签缺必填意见提示「请填写加签意见」，尚未轮到本人提示「尚未轮到当前用户加签」。 |
| 5 | 校验动作本身的限制，如撤回者须为发起人、后加签的签核方式或退回目标是否合法。以上业务拒绝返回 `400`。 |

同意 / 驳回 / 转交 / 加签 / 退回 / 撤回 / 评论 / `request_changes` 写回实例上的 `status`、`assignee`、`steps`、`tasks`、`history`。若实例带 `ticketId`，**同意 / 驳回**才会同步关联工单：通过且仍在审批中 → `accepted`（当前步为 `lead`/`start`）或 `progress`（后续步）；整单通过 → `resolved`；驳回 → `closed`。转交 / 评论 / 加签 / 退回 / 撤回不改工单状态；同步只允许前进（`open` < `accepted` < `progress` < `resolved`/`closed`），不会把已在 `progress` 的工单打回 `accepted`。服务端在关联工单写回成功后才发布内存中的审批副本。回写失败时接口返回 `500`「审批动作保存失败」，实例、`history` 和 `actedBy` 保持动作前的状态，可以重试同一动作。工单详情自己的操作条走工单 `PUT`，完整 Viewer + 实例写回以本接口为准。

## 对象

`ApprovalListItem`：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `id` | string | 审批单号，如 `AP-1001` |
| `title` | string | 标题，最长 120 |
| `category` | string | `工单`、`请假`、`报销` 等，最长 40 |
| `ticketId` | string? | 可选关联工单号 |
| `starter` | string | 发起人用户名 |
| `assignee` | string | 当前处理人用户名。有 `tasks` 时取第一个 `pending` / `active` 任务的人；无 `tasks` 时取当前节点的 `actor`，只有 `actors` 时取第一人 |
| `cc` | string[] | 抄送用户名 |
| `status` | string | `pending`、`approved`、`rejected`、`canceled` |
| `currentStepKey` | string? | 当前步骤 key |
| `currentStepTitle` | string? | 按游标在步骤树中递归取标题，游标无效时取首个进行中节点的标题 |
| `createdAt` | string | 展示时间 `yyyy-MM-dd HH:mm`，服务器本地时间 |
| `updatedAt` | string | 展示时间 `yyyy-MM-dd HH:mm`，服务器本地时间 |

`createdAt`、`updatedAt`，以及动作写入的 `history[].at`、`steps[].time`、`tasks[].actedAt`，都是不带时区标记的服务器本地时间。MockApi 输出浏览器本地时间。关联工单的 `updatedAt` 按 UTC 保存，输出时换算成服务器本地时间，见[工单专题](tickets.md)。

`ApprovalDetail` 在列表字段之外还包括：

| 字段 | 类型 | 说明 |
| ---- | ---- | ---- |
| `reason` | string | 申请说明，最长 2000 |
| `amount` | string? | 金额或天数展示 |
| `formFields` | array | 详情表单区 `{ label, value }` |
| `steps` | array | 与 `@expcat/tigercat-core` `WorkflowTimelineStep` 对齐的步骤树（含 children / kind / signMode / 可选 `actors` / 临时加签节点） |
| `actedBy` | string[] | 已操作过的用户名（进入已办） |
| `tasks` | array? | 按人任务。有此数组时会签进度以任务为准 |
| `history` | array? | 动作历史 `{ at, actorId, action, comment?, nodeKey?, taskId? }` |
| `resumeToNodeKey` | string? | `direct` 退回后，目标完成时跳回的节点；退回点被取消时清空，之后 `currentStepKey` 落到哪里见下面「退回点作废后的游标」 |
| `returnTargets` | array? | 按步骤树深度优先顺序，只列出默认动作节点之前的发起节点和已通过的审批节点。游标指向已删除的节点时，与省略 `nodeKey` 的提交一样，先找活动节点，再找待处理节点。临时节点须已通过。提交时按同一规则相对动作节点校验。例如 `start → lead → manager` 在 `manager` 可退回已通过的 `lead`；直退到 `start` 后，即使 `lead` 仍为已通过，候选也为空 |
| `formValues` | object? | 详情 SchemaForm 模型（`title` / `category` / `reason` / `amount` 等） |

`steps[]` 关键字段：`key`、`title`、`status`（`pending` / `active` / `approved` / `rejected` / `canceled`）、`actor`、`actors`、`action`、`comment`、`time`、`order`、`children`、`kind`（`start` / `approve` / `cc` / `condition` / `end`）、`signMode`、`rollbackPoint`、`temporary`、`origin`（加签来源）、`approverPolicy`、`returnTarget`。

- `actor`：单数处理人，向后兼容。
- `actors`：可选会签 / 或签 / 依次名单，每项 `{ id?, name?, status? }`。有 `actors.length` 时前端展示名单，否则回落到 `actor`。同步人员状态时，取该人在该节点全部票中优先级最高的状态，与票序无关。优先级从高到低为 `rejected`、`approved`、`canceled`、`active` 或 `pending`、`blocked`。前三种按原值显示，未完成票统一显示为 `pending`。单数处理人和名单中的同一人使用同一结果，各张票保留实际状态。或签胜出连带取消派生前加签时，派生节点的名单也按此规则同步为 `canceled`。
- `tasks[]`：每人 `{ id, nodeKey, assignee, status, action?, comment?, actedAt?, origin? }`。`status` 含 `pending` / `active` / `approved` / `rejected` / `canceled` / `blocked`（前加签暂停）。
- `children`：并行 / 抄送 / 条件子树。**不要**把会签人做成 children（Viewer 会画成横向分支）。
- 临时加签节点：`temporary: true`，`origin.position` 为 `before` | `after`，插在实例树，不改已发布 definition。

前端把同一份 `steps` 交给 `WorkflowViewer` 与 `WorkflowTimeline`，不要再造第二套时间线。

分页使用 `PagedResponse<ApprovalListItem>`。

`ApproverSource`（解析入参）：`fixed`（`actors`）/ `self` / `starter_pick` / `role`（`key`）/ `group`（`key`）/ `dept_leader`（可选 `level`）/ `manager_chain`（可选 `upTo`）。

## 端点

| 方法与路径 | 权限 | 参数 / 请求体 | `data` | 错误 |
| ---------- | ---- | ------------- | ------ | ---- |
| `GET /api/approvals` | 登录 | Query：`lane` 默认 `todo`，取值 `todo` / `done` / `cc` / `started`；`keyword` 可选（标题 / 单号 / 发起人 / 处理人 / 工单号）；`page` 默认 `1`；`pageSize` 默认 `50`、范围 `1-200` | 分页列表 | `400` 无效 `lane` |
| `GET /api/approvals/contacts` | 登录 | 无 | Mock 通讯录：`users` / `depts` / `roles` / `groups` | — |
| `POST /api/approvals/resolve` | 登录 | Body：`source` 或 `sources`（`ApproverSource`）；可选 `starter`、`formValues`、`starterPick` | `{ actors: [{ id, name }] }` | — |
| `GET /api/approvals/{id}` | 登录 | Path：审批单号 | 详情（含 `steps` / `tasks` / `history` / `returnTargets`） | `404` 实例不存在 |
| `POST /api/approvals` | 登录 | Body：`title` 必填；`category`、`reason`、`amount`、`ticketId`、`assignee`、`cc` 可选；`useTasks` 可选（按人任务）；`template` 可选 `ticket`（默认）/ `countersign` / `sources`；`starterPick` 可选（自选审批人 / 会签名单） | 创建后的详情 | `400` 标题为空或过长；`201` 成功 |
| `POST /api/approvals/{id}/actions` | 登录 | Body：见下表 | 写回后的详情 | `400` 动作非法、已结束、缺必填字段、当前用户无待办任务、`nodeKey` 指向的节点不在进行中；`404` 实例不存在；`500` 关联工单回写失败 |

动作请求体：

| 字段 | 说明 |
| ---- | ---- |
| `action` | `approve` / `reject` / `transfer` / `addsign` / `return` / `cancel` / `withdraw`（= `cancel`）/ `comment` / `request_changes` |
| `comment` | `comment` 动作必填。其他动作取实际节点（显式 `nodeKey` 优先，否则取游标）对应按钮的 `commentRequired`。显式 `false` 允许省略，未配置时驳回、退回、退回修改默认必填。意见先去除首尾空白（含 U+0085 和 U+FEFF），再取前 500 个 UTF-16 码元。必填意见缺失或全为空白时返回 `400`，实例保持原状态 |
| `transferTo` / `assignee` | 转交目标 |
| `addsignTo` / `assignees` | 加签对象。未提供对象返回「加签对象不能为空」，过滤当前操作人后名单为空返回「请选择本人以外的加签对象」 |
| `position` | 加签 `before` \| `after`（默认 `before`）。API 接受后加签的条件见下表 `addsign` `after`。审批详情页按游标节点配置和签核方式限制可选位置，见[前端规范](../frontend.md#详情-ia)。或签节点只给前加签；带 `tasks` 的会签节点上只剩本人一个未处理任务（`pending` 或 `active`）时才给后加签（`approvalAddsignPositions`） |
| `signMode` | 加签人数 ≥ 2 时的 `countersign` / `orsign` / `sequential` |
| `targetNodeKey` | 退回目标；`return` 必填 |
| `resume` | `resequence`（默认，从目标重走）/ `direct`（目标完成后直达退回点） |
| `taskId` / `nodeKey` | 可选，定位当前任务 |
| `formValues` | 可选。对权限表已配置的路径，只写入 `editable` 的字段，其余保留原值；评论附带 `formValues` 时同样过滤。演示种子中，金额在发起节点 `start` 和财务节点可编辑，在其他节点只读。权限表取自动作实际操作的节点：带 `nodeKey` 时取该节点的，省略 `nodeKey` 时取默认游标 `currentStepKey` 所在节点的。权限表里没有出现的路径，只在默认游标停在 `start`、且没有用 `nodeKey` 选中别的节点时放行 |

语义：

| 动作 | 写回 |
| ---- | ---- |
| `approve` | 仅有姓名的待办也可由匹配的操作人同意，历史记录保留该待办的 ID。当前任务通过；会签累计；或签通过时其余未完成的同节点待办置为 `canceled`，名单按上述人员状态优先级同步；依次唤醒下一个；节点全过才往下 |
| `reject` | 当前任务拒绝，实例变为 `rejected`。取消其余未完成票后同步当前节点名单。同一人先同意再驳回，名单中该人的每一项均显示 `rejected` |
| `transfer` | 当前任务换人，游标保留在原等待位置。先按转交后的持票人汇总，再替换名单并写入各人的结果。例如 li 转交给已同意的 demo，两张票分别为 `approved`、`pending`，两个 demo 均显示 `approved`。无任务表时更新单数处理人，并按 ID 忽略大小写替换名单中首个匹配操作人的条目 |
| `addsign` `before` | 当前任务 `blocked`，前方插入临时审批节点。依次节点在前加签解除前，同节点其他人不可操作；会签节点在被暂停的任务解除前不会完成。前加签进行中时 `currentStepKey` 停在临时节点，其他人同意或转交原节点的任务都不移动它。临时节点手动或自动通过后，有来源票时回到仍被暂停的来源票并解锁。若 `origin.fromTaskId` 缺失或全为空白，原节点仍在等待时只回到原节点，保留其待办和人员状态。`direct` 或 `resequence` 退回使临时节点重新自动通过时也遵循此规则。原节点被或签通过时，由它派生的前加签（含挂在前加签节点上的多层前加签）及其待办全部取消，派生节点的人员状态同步为 `canceled`。被取消的节点是 `direct` 退回的退回点时，`resumeToNodeKey` 一并清空，`currentStepKey` 按下面「退回点作废后的游标」落位 |
| `addsign` `after` | 当前任务记为通过（`action=addsign`）。会签节点对持有待办的人都接受：原节点还有任务未完成时挂 `pendingAfterAddsign`（尚无状态的 `assignees[].status` 输出 `null`），有人被前加签暂停时同样等它完成，原节点走完才插入临时节点；原节点就此走完时立即插入。或签节点上未取消的任务不少于两个（无 `tasks` 时审批人不少于两个）时返回 `400`「多人或签节点不支持后加签」 |
| `return` | cursor 跳到已通过节点 / 发起；活实例。`direct` 退回时退回点置 `pending` 并记入 `resumeToNodeKey`，目标完成后跳回退回点 |
| `request_changes` | `return` 到 `start` + `direct` |
| `cancel` / `withdraw` | 发起人结束本实例为 `canceled` |
| `comment` | 追加 `history`（按请求节点或默认节点匹配本人的任务，匹配不到时 `taskId` 为 `null`，未知节点键也不记入历史），不推进流程。步骤意见和时间写到 `steps` 深度优先展开后第一个进行中的节点，没有进行中的节点时写到 `currentStepKey` 所在的节点（可以是嵌套节点）；请求带 `formValues` 时按上面的字段权限规则写入，实例 `updatedAt` 同步更新 |

退回点作废后的游标。`direct` 退回（含 `request_changes`）记下退回点 R（发起退回的节点，写入 `resumeToNodeKey`）和退回目标 T（这次退回要重走的节点）。或签节点 X 被同意时，挂在 X 上的前加签和挂在它们上面的多层前加签全部取消。R 是其中之一时退回点作废，`resumeToNodeKey` 清空，`currentStepKey` 按下表落位。R 不在其中时退回点保留，其余行为不变。

| T 的状态 | T 的等待位置 | 动作前 `currentStepKey` | 动作后 `currentStepKey` | `resumeToNodeKey` |
| --- | --- | --- | --- | --- |
| `active` | T 自己，可以另有加签节点 | 任意 | T | 空 |
| `active` 或 `pending` | 只有挂在 T 上的加签节点，一个或多个 | 其中之一 | 不动 | 空 |
| `active` 或 `pending` | 同上 | 不在其中 | `steps` 展开后的顺序上第一个等待位置 | 空 |
| `approved` 或已取消（含本次随 X 一起取消），或 T 上没有等待位置 | 无 | 任意 | 按 `approve` 的原顺序推进。X 上暂存的后加签先开启；X 是前加签，并且原任务仍暂停或原节点未走完时回原节点；否则开启下一个节点，没有可开启的节点、也没有能处理的待办时实例结束 | 空 |
| 任意 | 任意 | 任意 | R 不是本次被取消的前加签，不作废 | 保留 |

等待位置是 `active` 的节点，带有能处理的待办，也就是未完成的 `pending` 或 `active` 待办。会签和或签节点上有人被前加签暂停，不影响其他人的待办。依次节点上还要轮到本人，并且同节点没有人被前加签暂停。挂在 T 上的加签节点含多层，前加签、后加签都算。「任意」包括 T、X、另一个活动节点和不在进行中的节点，落点相同。被取消的节点保持 `canceled`，未完成的待办（`pending`、`active`、`blocked`）置 `canceled`，已通过的待办不变，`currentStepKey` 不会停在已取消的节点上。

没有可开启的节点时，实例里还有能处理的待办（例如退回后留在 `start` 的待办）就保持 `pending`，`currentStepKey` 停在其中一个节点上。这些待办处理完、再次没有可开启的节点时，实例结束。

「下一个节点」按 `steps` 深度优先展开后的顺序查找（父节点在前，子节点紧跟其后），不限于同层：走完的节点下挂着的抄送子树依次路过，置为 `approved`；条件节点和结束节点跳过，保持原状态；遇到待处理或进行中的发起、审批节点就开启它，嵌套在抄送或条件下的也一样。走到头时，实例里还有能处理的待办就按上面的规则停在其中一个节点上；没有待办时实例结束为 `approved`，`currentStepKey` 停在本次动作里最后一个走到的节点上：本次同意的节点，之后依次路过的抄送（动作前已是 `approved` 的抄送再路过一次也算），自动通过（`auto_pass`）或因无处理人跳过（`skip_pass`）的后继审批节点；被跳过的条件节点不接管游标，动作前就已通过的审批节点只是跳过。例如 `start → lead → finance（下挂 cc-finance）→ condition`，`finance` 通过后 `cc-finance` 置为 `approved`，`condition` 跳过，实例结束为 `approved`，`currentStepKey` 为 `cc-finance`；`finance` 下没有抄送时 `currentStepKey` 为 `finance`；`finance` 后面是带 `auto_pass` 的 `automatic` 再接 `condition` 时 `currentStepKey` 为 `automatic`。`direct` 退回的目标完成后不走这套查找，直接进入退回点所指的节点，中间的抄送保持原状态，之后从退回点继续。

MockApi 在同意或退回触发自动推进时按上述顺序把步骤交给 `@expcat/tigercat-core` 归约，再恢复树形结构。常规推进按展开顺序访问分支中的审批，条件表达式不参与选路。`end` 后仍可开启后继或处理剩余待办。重新开启已有待办时保留顺序，退回重建的任务组按展开顺序追加到末尾。

查询、创建和动作返回的详情使用同一字段表示。未设置的可空字段输出 `null`，步骤的 `temporary`、`rollbackPoint`、`returnTarget` 默认是 `false`，按钮未指定 `enabled` 时为 `true`。提交创建时 `starterPick` 为人员 ID 数组；例如提交 `["wang","li"]` 后，详情的 `formValues.starterPick` 为 `"wang,li"`。将这份表单传给 `/resolve` 的 `starter_pick` 来源时会按顺序解析两人。

作废之后、T 走完之前，同意、转交、加签每个动作结束时都按上表重新落位，带 `nodeKey` 操作其他节点也生效，游标仍回到 T 的等待位置。T 的处理人在 T 上前加签时，游标跟到新的等待位置；后加签让 T 走完时，游标跟到后加签节点，之后照常推进。评论不动游标，被拒绝的请求不改实例。之后再做 `direct` 退回，按新的退回点和退回目标处理。`assignee` 仍取第一个 `pending` 或 `active` 待办的人，可以和 `currentStepKey` 所在节点的人不同。

演示身份：审批接口认 `X-Demo-Actor`（Mock 通讯录 id / username / 姓名）。只切换车道与写回操作人，不改登录会话。

种子数据（admin 登录可见）：`AP-1001` 待办且挂 `TK-2048`；`AP-1002` 已通过；`AP-1003` 抄送；`AP-1004` 我发起（处理人为 demo）；`AP-1005` 已驳回（含 rollbackPoint）；`AP-1006` 会签 1/3（`tasks[]`：admin 已签，demo / 王经理待办）；`AP-1007` 采购财务会签（金额仅财务可编，`ticketId` 在财务节点 `hidden`，待 `chen` / `zhao`）。

流程设计页 `/workflow-designer` 不走本组接口：本地 JSON 树 + 库 `validateWorkflowDesigner` 发布校验，草稿写入 `localStorage` 键 `tigercat-admin:workflow-designer-draft`，不写回引擎。

前端发起表单只有标题、类型、处理人、关联工单和说明，按标题 120、说明 2000 字校验，处理人必须来自 `contacts`；没有金额字段，金额在审批详情的表单里编辑，最长 32 字。接口对 `amount` 不返回长度错误，超过 32 字时截断。转交 / 加签的选人适配每次回传一名真实联系人；演示身份只影响本接口请求头。详情加载区分 404 / 403 / 临时失败并支持重试。动作请求串行，失败保留表单值与动作参数；评论失败在评论弹层内提示并保留草稿，用原提交按钮重试。设计页保存与本机演示发布均拦截阻塞校验项，成功保存后刷新恢复本机草稿。
