# 工作集 · 宿主侧接口

前端下一步按这份契约接，不要从页面反推形状。所有写操作走 JSON 路由，resource 路由只接受 GET/HEAD。

## 1. 记录（事实来源）

- 类型：`plugin:workset/plan`，`ignorable: true`，落在会话日志里；随日志持久化，重启后由日志重建。
- 一个会话可以有多条，**修订号最大的那条生效**；读取方必须自行校验 `data`（可能是更早版本写的，或 V3→V4 迁移改名进来的）。

```json
{
  "revision": 2,
  "environment": { "id": "local", "displayName": "本机" },
  "injectedTools": ["database_query", "database_catalog"],
  "entries": [
    { "plugin": "dsh-database", "instance": { "id": "order-test-mysql" }, "hint": "只在订单库查询" }
  ]
}
```

- `environment.id` 用保留值 `local` 表示本机；宿主 `ToolExecution` 没有 `environment` 字段，本机调用对应 `execution.host === undefined`（非本机时 `host.id` 就是实际环境 id）。
- `hint` 上限 200 字，超长截断（不是拒绝）。
- `injectedTools` 是确认那一刻模型可见的工具名集合，guard 只核对这批工具。

## 2. HTTP 路由

全部 `auth: 'required'`；错误响应统一为 `{ "error": { "code": string, "message": string, "requestId": string } }`。

### `GET /plugins/workset/catalog`

已登记选项提供方：`{ "entries": WorksetEntryDeclaration[] }`。

### `GET /plugins/workset/state?sessionId=<id>`

`{ "plan": WorksetPlanData | null, "entries": WorksetEntryDeclaration[] }`。会话不在本进程 → 404 `session-not-found`。

### `POST /plugins/workset/confirm`

请求体：

```json
{ "sessionId": "…", "environment": { "id": "…", "displayName": "…" }, "entries": [ … ], "injectedTools": ["…"] }
```

`injectedTools` 省略或空数组时，从已登记入口的工具集合派生。返回 `{ "plan": WorksetPlanData }`，修订号为上一条 +1。

业务错误码（表内前三条按抛出顺序，任一失败整单不落记录）：

| 错误码 | 状态 | 触发条件 |
| --- | --- | --- |
| `invalid-plan` | 400 | 请求体结构不合法：缺 `environment` 或 `entries`、条目结构非法、`injectedTools` 含非字符串 |
| `session-id-required` | 400 | `sessionId` 不是非空字符串（`invalid-plan` 通过后才读它） |
| `session-not-found` | 404 | `sessionId` 合法但该会话不在本进程 |
| `FIELD_REQUIRED` / `FIELD_INVALID` / `FIELD_OPTION_UNKNOWN` | 400 | 条目的 `fields` 没过当前注册字段校验；直接抛 `issues[0].code`，消息是全部 `issues` 拼接 |
| `target-invalid` | 400 | 插件声明了目标清单，但条目没选任何目标（`instances` 与 `instance` 都空） |
| `INSTANCE_UNKNOWN` | 400 | 条目选的目标不在该插件当前目标清单里 |
| `PARAM_MISMATCH` | 400 | 目标下选的子库不在当前目标的 `children` 里 |

抛出顺序：`invalid-plan` → `session-id-required` → `session-not-found`（都在 `authorize` 阶段）；进入 `handle` 后先按条目顺序校字段（`validatePlanFields`），再按条目顺序校目标与子库（`validatePlanTargets`，每条内部先目标后子库），第一条不合格即整单失败。

### `GET /plugins/workset/round?sessionId=<id>[&turn=<n>]`

记录页的数据源，只读派生：`{ "round": RoundView, "latestTurn": number | null, "plan": WorksetPlanData | null }`。

`RoundView`：`turn`、`open`、`originEpoch`（`number | null`；本轮起点的 epoch ms，相对时间加上它才是绝对时间；无 `turn/start` 时退回本轮首条事件时间，空轮为 `null`）、`startedAt`（`number | null`；本轮起点相对毫秒，有事件时恒为 `0`，空轮为 `null`）、`durationMs`、`steps[]`、`totals`、`endReason?`（`turn/end` 的 `reason.kind`，未收口时不出该字段）、`changes?`（`{ "seq": number }`，本轮最后一条 `workspace/changes` 事件的序号；文件清单不塞进轮次列表，由页面再取宿主汇总）。
每个 step 有 `index`、`status`（`done | running | has-failed | has-blocked | interrupted`）、`startedAt`、`durationMs`、`calls[]`、第二起的 `edgeLabel`。
每个 call 有 `seq`、`tool`、`status`（`success | failed | blocked | running | interrupted`）、`startedAt`、`durationMs`、`blockCode?`、`blockKind?`（`guard | approval`）、`argsRaw?`（≤4096 字符）、`failure?`（错误名与 reason）、`resultSeq?`（结果事件序号）、`resultBytes?`（结果对模型可见内容的 UTF-8 字节数）、`declaration?`（调用时点的工具声明）、`declarationSource?`（`header | addition | removed | registry | missing`，声明分别取自请求头 / 动态增补 / 已移除 / 当前注册表 / 缺失）。

派生规则：`tool/call` 与 `tool/result` 按 `callId` 配对；没结果时只有该步已收口才判 `interrupted`，否则 `running`。缺 `turn` 取日志里最大轮次。`turn` 非整数 → 400 `invalid-turn`。

`blockCode`：只有调用结果的 `error.code` 命中下表才判 `blocked`，集合外的码按结果成败走 `success` / `failed`。集合即 `src/workset/round.ts` 的 `BLOCK_CODES`，共八个；`blockKind` 看错误名（`workset` → `guard`、`ApprovalError` → `approval`），缺名的旧日志按 `APPROVAL_` 前缀分。

| `blockCode` | `blockKind` | 语义 |
| --- | --- | --- |
| `ENV_MISMATCH` | `guard` | 方案绑定的环境与实际执行主机不一致（看 `execution.host`，缺省即本机） |
| `INSTANCE_MISMATCH` | `guard` | 调用参数里的实例标识不在方案选中的目标里 |
| `INSTANCE_UNKNOWN` | `guard` | 方案要求实例，但调用没带该 `instanceArg` 参数 |
| `PARAM_MISMATCH` | `guard` | 参数里的子库或业务字段值与方案确认值不一致 |
| `APPROVAL_REJECTED` | `approval` | 审批被拒 |
| `APPROVAL_CANCELLED` | `approval` | 审批被取消 |
| `APPROVAL_UNAVAILABLE` | `approval` | 没有可用审批方，审批无法完成 |
| `APPROVAL_DENIED` | `approval` | 旧日志兼容码，等同审批被拒 |

步骤状态按 `running > has-failed > has-blocked > interrupted > done` 取最高优先。

### `GET /plugins/workset/rounds?sessionId=<id>`

轮次索引（下拉用）：`{ "turns": [{ "turn", "steps", "calls", "failed", "blocked", "startEpoch", "durationMs", "open" }] }`，按轮次倒序。

### `GET /plugins/workset/call?sessionId=<id>&seq=<tool/call seq>`

一次调用的详情：`{ "detail": WorksetCallDetail }`。`seq` 必须是非负整数，否则 400 `invalid-seq`；该 seq 不是 `tool/call` 时 404 `call-not-found`。详情包含调用身份、参数、调用时点方案与声明、结果块 / meta / typed `view`、审批、PTC 子调用、交付产物和轮次收口。

### `GET /plugins/workset/step?sessionId=<id>&turn=<n>&step=<n>`

一个步骤的详情：`{ "detail": WorksetStepDetail }`。`turn` / `step` 必须是非负整数，否则 400 `invalid-turn` / `invalid-step`；该轮次没有这个步骤时 404 `step-not-found`。详情包含步骤状态、耗时、用量、用户消息、前一步结果摘要、工具增删和每次调用的结果预览。

### `GET /plugins/workset/header?sessionId=<id>[&seq=<n>]`

请求头摘要，**只有字段名与字节数**，不含任何字段值：`{ "header": { "at": { "seq", "time" } | null, "fields": [{ "path", "bytes" }], "toolCount", "tools": [{ "name", "bytes" }], "totalBytes" } }`。取 `seq` 之前（含）最近一条 `request/header`；缺省取最后一条。`seq` 非整数 → 400 `invalid-seq`。

### `GET /plugins/workset/templates?sessionId=<id>`

模板列表，直接返回 `TemplateList`（不再套壳）：`{ "projectKey": string, "storage": "project" | "user", "templates": WorksetTemplate[], "invalid": [{ "index": number, "reason": string }] }`。

模板不属于会话：以 `session.header.cwd` 归一化后作为项目 key（无 cwd 用保留值 `global`），同目录会话共享一份文件。`storage` 说明本次读写落在项目根 `.dsh/workset/templates.json`（`project`）还是 `~/.dsh/workset/templates/<sha256(projectKey)>.json`（`user`，不随项目迁移）。`invalid` 是文件里认得但结构不合法的条目：**写回时原样保留**，`index` 是它在文件里的原始位置。

`WorksetTemplate`：`id`（`tpl_<uuid>`）、`name`（≤60 字）、`note?`（≤200 字）、`createdAt` / `updatedAt`（epoch ms）、`snapshot`。

`snapshot`：`{ "version": 1, "environment": { "id", "displayName"? }, "entries": [{ "plugin", "instances"?: [{ "id", "children"?: string[] }], "hint"?, "recordVisible"?, "fields"? }] }`。上限：模板 ≤100 条、每模板 ≤50 个插件、每条目 ≤100 个目标、`hint` ≤500 字、`displayName` ≤80 字；`fields` 的值只接受字符串 / 数字 / 布尔 / 字符串数组。

会话不在本进程 → 404 `session-not-found`。

### `POST /plugins/workset/templates/create`

请求体 `{ "sessionId": "…", "name": "…", "note": "…", "snapshot": { … } }`。`name` 必填（trim 后为空即 400），`note` 可选，`snapshot` 必填并按上节校验。新模板插在列表头部，超出 100 条从尾部截断。返回写入后的 `TemplateList`（与 `GET /templates` 同形状）。

业务错误码：`session-id-required`(400)、`session-not-found`(404)、`template-invalid`(400，名称为空、快照结构或取值非法、写盘失败)。

### `POST /plugins/workset/templates/update`

请求体 `{ "sessionId": "…", "id": "…", "name"?, "note"?, "snapshot"? }`。只改传了的字段，`updatedAt` 刷新。`id` 必填（trim 后为空 → 400 `template-invalid`）；显式传了 `name` 但归一化为空同样是 400，不当作"不改名"。返回写入后的 `TemplateList`。

业务错误码：`session-id-required`(400)、`session-not-found`(404)、`template-invalid`(400)、`template-not-found`(404，`id` 不在当前文件里)。

### `POST /plugins/workset/templates/delete`

请求体二选一：

- 删可用模板：`{ "sessionId": "…", "id": "…" }`。
- 删不可用条目：`{ "sessionId": "…", "invalidIndex": <n>, "invalidCount": <n>, "invalidFileIndex"?: <n>, "invalidReason"?: "…" }`。

`invalidIndex` 缺省时走 id 分支；一旦给了 `invalidIndex`，**必须**同时给 `invalidCount`（读取时 `invalid[]` 的总条数），否则 400 `template-invalid` 且不写盘——删掉一条后剩下的会顶到同一位置、坏条目的 `reason` 也可能一模一样，只有总数能区分"同一条"和"换了一条"。

`invalidIndex` 是坏条目在 `invalid[]` 里的位置（非负整数，否则 400 `template-invalid`）；`invalidFileIndex`（非负整数）与 `invalidReason`（字符串）是可选的一致性比对线索，`invalidCount` 也参与比对。位置不存在、或总数 / `index` / `reason` 与当前文件对不上 → 404 `template-not-found`（同信封），让调用方重新读取列表，绝不删到另一条。返回写入后的 `TemplateList`。

业务错误码：`session-id-required`(400)、`session-not-found`(404)、`template-invalid`(400)、`template-not-found`(404)。

## 3. 系统提示词段

- `name: 'plugin:workset'`、`order: 190`（靠后，避免压过 persona 与工具说明）。
- 文本由生效方案计算，只在确认后出现；退出时带 `retirement` 文案。
- 已确认方案不变时不改写，避免请求前缀变化导致 prompt 缓存失效。

## 4. 一致性 guard

`ctx.tools.guard()` 在 `pre-execute` 与审批之后、工具体之前单调拒绝；只核对 `injectedTools` 里的工具。

核对按「环境 → 实例（含未声明）→ 参数」的顺序进行，前一层拒绝即返回。层按对外拒绝码计、一个码一层，与内部核对函数个数无关；`childArg` 这一个参数名被实例层与参数层共用、互相让位（目标下选了库由实例层核，没选库时交参数层兜底），不是重复校验。

| 层 | 条件 | `info.code` |
| --- | --- | --- |
| 环境 | 方案 env 与实际执行主机不一致（`execution.host`，缺省即本机） | `ENV_MISMATCH` |
| 实例 | 参数里的实例标识与方案不同 | `INSTANCE_MISMATCH` |
| 未声明 | 方案要求实例，但参数里根本没有该字段 | `INSTANCE_UNKNOWN` |
| 参数 | 方案里确认的参数值与本次调用实参不一致（子库按该目标下的 `children` 核，业务字段按注册声明的 `arg` 核） | `PARAM_MISMATCH` |

拒绝理由同时写进 `reason` 与 `info.reason`，视图靠 `info.code` 区分"被拦下"和"工具自己报错"。

## 5. 选项提供方接缝

工作集加载后提供 `ctx.provide('worksetEntries', registry)`；其他插件在 `inject` 里加 `worksetEntries` 后调用：

```ts
const dispose = ctx.worksetEntries.register({
  plugin: 'dsh-database',
  group: '数据',
  tools: ['database_query', 'database_catalog'],
  instances: [{ id: 'order-test-mysql', label: '订单库' }],
  instanceArg: 'connection',
})
```

`plugin` 重复注册会抛错；返回的 disposer 注销该条。未注册的插件不出现，功能照常。
