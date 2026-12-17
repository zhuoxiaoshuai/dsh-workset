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
    { "plugin": "dsh-database", "hint": "只在订单库查询", "fields": { "tables": ["orders"] }, "recordVisible": true }
  ]
}
```

- 条目（`WorksetPlanEntry`）只认 `plugin` / `hint` / `fields` / `recordVisible`；读取旧记录时其它键（含历史上的 `instance` / `instances`）直接丢弃。
- `fields` 是插件自定义的业务参数；确认时按当前注册 schema 校验，未知键丢弃。连接、库等范围选择一律由插件用业务字段表达，工作集不设「目标 / 实例」维度。
- `environment.id` 用保留值 `local` 表示本机；宿主侧对应 `execution.environment === undefined`。
- `hint` 上限 200 字，超长截断（不是拒绝）。
- `injectedTools` 是确认那一刻模型可见的工具名集合，guard 只核对这批工具。

### 环境确认频控记录

- 类型：`plugin:workset/env-policy`，`ignorable: true`，`{ "offeredAt"?: number, "skipped"?: boolean }`。
- 每个会话最多自动提示并挂起一次：首次触发即写 `offeredAt`，用户点「跳过」/X/Esc 再写 `skipped: true`。
- 该记录只影响自动提示，不影响方案；跳过后的会话不再自动弹确认条，但用户仍可经顶部「工作集」页签主动进入预设页设置。

## 2. HTTP 路由

全部 `auth: 'required'`；错误响应统一为 `{ "error": { "code": string, "message": string, "requestId": string } }`。

### `GET /plugins/workset/catalog`

已登记选项提供方：`{ "entries": WorksetEntryDeclaration[] }`。

### `GET /plugins/workset/state?sessionId=<id>`

`{ "plan": WorksetPlanData | null, "entries": WorksetEntryDeclaration[] }`。会话不在本进程 → 404 `session-not-found`。

### `POST /plugins/workset/field-options`

现查一个动态字段的选项树。请求体：

```json
{ "plugin": "dsh-database", "field": "tables" }
```

成功响应：`{ "options": WorksetFieldOption[] }`；结果写入最近一次快照，供确认校验与提示词路径使用。

| 场景 | 状态码 | 错误码 |
| --- | --- | --- |
| 缺 `plugin` / `field` | 400 | `invalid-input` |
| 插件未注册 | 404 | `PLUGIN_UNKNOWN` |
| 字段不存在 | 404 | `FIELD_UNKNOWN` |
| 字段是静态声明 | 400 | `FIELD_STATIC` |
| provider 抛错 / 超时 / 返回非数组 | 502 | `OPTIONS_UNAVAILABLE` |

### `POST /plugins/workset/field-options/batch`

批量现查多个动态字段的选项树。请求体：

```json
{ "plugin": "dsh-database", "fields": ["tables", "schemas"] }
```

成功响应：`{ "options": Record<string, WorksetFieldOption[]>, "errors": Record<string, string> }`。一个字段失败不影响其它字段；失败原因写进 `errors`，成功字段照常写快照。

| 场景 | 状态码 | 错误码 / 文案 |
| --- | --- | --- |
| `plugin` 空、`fields` 非法、去重后 > 20 | 400 | `invalid-input` |
| 插件未注册 | 404 | `PLUGIN_UNKNOWN` |
| 字段不存在 | 200（进 `errors`） | `该插件没有这个字段。` |
| 字段是静态声明 | 200（进 `errors`） | `该字段的选项是静态声明的。` |
| provider 失败 | 200（进 `errors`） | 该字段的错误文案 |

### `POST /plugins/workset/confirm`

请求体：

```json
{ "sessionId": "…", "environment": { "id": "…", "displayName": "…" }, "entries": [ … ], "injectedTools": ["…"] }
```

`injectedTools` 省略或空数组时，从已登记入口的工具集合派生。返回 `{ "plan": WorksetPlanData }`，修订号为上一条 +1。保存成功会顺带放行该会话挂起的环境确认（若有）。

业务错误码：`session-id-required`(400)、`invalid-plan`(400)、`session-not-found`(404)。

### `GET /plugins/workset/environments?sessionId=<id>`

返回 `{ "current": WorksetEnvironment, "options": WorksetEnvironment[] }`：本机 + 本会话观察到的执行宿主环境（来自工具调用的 `host` / `environment`），当前环境取最近一次执行宿主，缺省为本机。没有环境服务时降级为 `{ current: { id: "local", displayName: "本机" }, options: [同左] }`。

### `GET /plugins/workset/env-offer?sessionId=<id>&wait=<ms>`

客户端 watcher 长轮询：登记/续期该会话的可见性（`wait` 上限 20000ms，超时加 2s 宽限）；有挂起的环境确认时立即返回 `{ "offer": EnvOfferView }`，否则等待直到出现或超时返回 `{ "offer": null }`。`EnvOfferView` 含 `id`、`sessionId`、`tool`、`plugin`、`pluginLabel`、`environment`、`hosts`、`fields`、`hintLimit`、`createdAt`、`engaged`。`wait` 为负数或非数字 → 400 `invalid-wait`。

触发条件（`tools/pre-execute`，在 `next()` 之前挂起）：会话无方案、无 `env-policy` 记录、客户端 watcher 在线，且工具所属插件声明 `needsEnvironment: true` 或本次调用携带非本机执行宿主。没有 watcher 时直接放行。挂起后先等 60s，用户点「去设置」切 5 分钟长超时；同一轮并行环境调用共用一个 gate；调用取消时清理等待者。

### `POST /plugins/workset/env-offer/decision`

请求体 `{ sessionId, offerId, action: 'continue' | 'skip' | 'jump' | 'manual', environment?, fields?, hint? }`：

| action | 行为 | 响应 |
| --- | --- | --- |
| `continue` | 用所选环境 + 该插件字段默认值走 `confirmPlan`（最小方案），放行挂起调用 | `{ status: "confirmed", plan }` |
| `manual` | 校验 `fields`（已登记插件字段）+ `hint`（≤200 字）后 `confirmPlan`，放行 | `{ status: "confirmed", plan }` |
| `skip` | 写 `env-policy { skipped: true }` 并放行挂起调用 | `{ status: "skipped" }` |
| `jump` | 切 5 分钟长超时，不改变方案；由预设页保存后 `confirm` 放行 | `{ status: "pending" }` |

错误码：`offerId` 不存在或已被处理 → 409 `OFFER_STALE`；`environment` 格式无效或不在 `offer.hosts` 内 → 400 `invalid-environment`；未归属插件的手动输入 → 400 `PLUGIN_UNKNOWN`；字段校验失败透传 `FIELD_*`（400，确认条保持挂起）。

### `GET /plugins/workset/round?sessionId=<id>[&turn=<n>][&since=<seq>]`

记录页的数据源，只读派生：`{ "round": RoundView, "latestTurn": number | null, "plan": WorksetPlanData | null }`。

`RoundView`：`turn`、`open`、`originEpoch`（本轮起点的 epoch ms，相对时间加上它才是绝对时间）、`durationMs`、`steps[]`、`totals`、`lastSeq`（本轮最后一条事件的 seq，页面拿它当轮询游标）、`changes?`（`{ "seq": number }`，本轮最后一条 `workspace/changes` 事件的序号；文件清单不塞进轮次列表，由页面再取宿主汇总）。
每个 step 有 `index`、`status`（`done | running | has-failed | has-blocked | interrupted`）、`startedAt`、`durationMs`、`calls[]`、`lastSeq`（本步最后一条事件的 seq）、第二起的 `edgeLabel`。
每个 call 有 `seq`、`tool`、`status`（`success | failed | blocked | running | interrupted`）、`startedAt`、`durationMs`、`blockCode?`、`argsRaw?`（≤4096 字符）、`failure?`（错误名与 reason）。

增量拉取：带 `since` 时只回传 `lastSeq > since` 的步骤，外加紧随其后的那一步（箭头上的「N 条结果」由前一步派生），并附 `"delta": { "since": number, "replaced": number[] }`。`round` 的轮次级字段（`totals` / `open` / `durationMs` / `changes` / `endReason`）始终是整轮的当前值，页面按 `replaced` 原地替换步骤，其余步骤保持原对象引用。`since` 必须是非负整数，否则 400 `invalid-since`。换轮次或收口状态翻转时页面会退回整轮重取，不做增量合并。

派生规则：`tool/call` 与 `tool/result` 按 `callId` 配对；没结果时只有该步已收口才判 `interrupted`，否则 `running`；`blockCode` 命中 `src/workset/round.ts` `BLOCK_CODES` 内的码（环境/参数核对拒绝码与审批拒绝码；历史日志里的 `INSTANCE_MISMATCH` / `INSTANCE_UNKNOWN` 仅作旧码识别，当前 guard 不再产生）。缺 `turn` 取日志里最大轮次。`turn` 非整数 → 400 `invalid-turn`。

步骤状态按 `running > has-failed > has-blocked > interrupted > done` 取最高优先。

### `GET /plugins/workset/rounds?sessionId=<id>`

轮次索引（下拉用）：`{ "turns": [{ "turn", "steps", "calls", "failed", "blocked", "startEpoch", "durationMs", "open" }] }`，按轮次倒序。

### `GET /plugins/workset/call?sessionId=<id>&seq=<tool/call seq>`

一次调用的详情：`{ "detail": WorksetCallDetail }`。`seq` 必须是非负整数，否则 400 `invalid-seq`；该 seq 不是 `tool/call` 时 404 `call-not-found`。详情包含调用身份、参数、调用时点方案与声明、结果块 / meta / typed `view`、审批、PTC 子调用、交付产物和轮次收口。

### `GET /plugins/workset/step?sessionId=<id>&turn=<n>&step=<n>`

一个步骤的详情：`{ "detail": WorksetStepDetail }`。`turn` / `step` 必须是整数，否则 400 `invalid-turn` / `invalid-step`；该轮次没有这个步骤时 404 `step-not-found`。详情包含步骤状态、耗时、用量、用户消息、前一步结果摘要、工具增删和每次调用的结果预览。

### `GET /plugins/workset/header?sessionId=<id>[&seq=<n>]`

请求头摘要，**只有字段名与字节数**，不含任何字段值：`{ "header": { "at": { "seq", "time" } | null, "fields": [{ "path", "bytes" }], "toolCount", "tools": [{ "name", "bytes" }], "totalBytes" } }`。取 `seq` 之前（含）最近一条 `request/header`；缺省取最后一条。`seq` 非整数 → 400 `invalid-seq`。

## 3. 系统提示词段

- `name: 'plugin:workset'`、`order: 190`（靠后，避免压过 persona 与工具说明）。
- 文本由生效方案计算，只在确认后出现；退出时带 `retirement` 文案。
- 已确认方案不变时不改写，避免请求前缀变化导致 prompt 缓存失效。
- 另有常驻薄段 `name: 'plugin:workset/guide'`、`order: 189`：无论是否已有方案都出现，提示模型需要外部环境/连接时直接发起对应工具调用，不要编造连接参数或凭证、不要反复追问环境；确认后遵守 `plugin:workset` 段。

## 4. 一致性 guard

`ctx.tools.guard()` 在 `pre-execute` 与审批之后、工具体之前单调拒绝；只核对 `injectedTools` 里的工具。

| 层 | 条件 | `info.code` |
| --- | --- | --- |
| 环境 | 方案 env 与实际执行环境不一致 | `ENV_MISMATCH` |
| 业务参数 | 声明了 `arg` 的业务字段，方案确认值与调用参数不一致 | `PARAM_MISMATCH` |

guard 不再设实例 / 目标核对层；调用方没带该参数时不拦。拒绝理由同时写进 `reason` 与 `info.reason`，视图靠 `info.code` 区分"被拦下"和"工具自己报错"。

## 5. 选项提供方接缝

工作集加载后提供 `ctx.provide('worksetEntries', registry)`；其他插件在 `inject` 里加 `worksetEntries` 后调用：

```ts
const dispose = ctx.worksetEntries.register({
  plugin: 'dsh-database',
  group: '数据',
  tools: ['database_query', 'database_catalog'],
  fields: [
    {
      key: 'tables',
      label: '数据表',
      type: 'tree-multi-select',
      options: async context => [...],
    },
  ],
})
```

注册声明字段为 `plugin` / `group` / `label?` / `category?` / `order?` / `tools` / `groups?` / `needsEnvironment?` / `fields?` / `validate?`。工作集不预设「目标 / 实例」维度：需要选连接、选库，插件就用业务字段（如树选择字段）表达，动态选项的范围由插件自己的字段值决定。

`needsEnvironment: true` 表示该插件即使在本机执行也需要外部环境/连接；会话首次调用其工具时工作集会走环境确认条（见 §2 `env-offer`）。未声明的插件不猜，只在调用携带非本机执行宿主时触发。

树节点支持 `selectable` / `disabled` / `promptLabel`：`selectable:false` 为分组节点，不进值但可整组切换；`promptLabel` 只覆盖提示词路径里的节点名称（空串跳过该层），不改变 UI `label`。`tree-multi-select` 的提示词值会带完整祖先路径并追加「已选 N 项」。

同一 `plugin` 重复注册视为刷新声明（字段变化随之替换）；返回的 disposer 注销该条。未注册的插件不出现，功能照常。
