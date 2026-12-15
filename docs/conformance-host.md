# 工作集 · Host（后端）静态符合性对照

> 比对对象：仓库 `G:\ai\DSH\dsh-workset` 的宿主侧实现，对照设计口径目录 `G:\ai\DSH\workset-design-verify`。
> 最高效力依据：`插件工作集-功能设计-2026-12-06.md` §6、§7；辅以 `插件工作集-前端落地方案-2026-12-06.md` 中与 host 协议/接口相关的条款。`编排插件方案-2026-12-06.md` 已被取代，未引用。
> 代码侧依据：`docs/host-contract.md`、`src/index.ts`、`src/workset/{routes,guard,header,prompt,round,plan-store,plugin-record,entries,discover,types}.ts`、`test/host.test.mjs`、`test/plugin-record.test.mjs`（另引用 `test/plan-page.test.mjs` 中目录合并两条断言）。
> 比对方式：纯静态阅读 + 既有单测断言；**不装包、不启 Harness、不跑端到端、不压测**。凡需真实请求/真实 pipeline 才能判定的条目，状态标 `blocked` 并在 §9 说明原因。
> 既有偏离基线：`docs/ui-conformance.md` 的 D1–D7，本文件引用 D 编号，不重复发现。

## 0. 摘要

### 0.1 总体结论

宿主侧十二条 JSON 路由（2026-12-16 核对：`src/workset/routes.ts` 现注册 12 条，当年审计时点只有六条，模板四路由为后加）、`plugin:workset/plan` 记录形状与读回校验、guard 三层骨架、提示词段（name/order/retirement）、round/rounds/header 派生口径，与 `docs/host-contract.md` 及功能设计 §6/§7 的主体口径一致；`test/host.test.mjs` 18 条断言（改造前快照；R-05/R-07/R-08 新增后当前为 22 条）覆盖记录校验、hint 裁剪、环境/实例 guard、提示段渲染、revision 派生、round 配对与状态优先级、轮次索引、请求头摘要脱敏。

静态比对发现的主要缺口集中在四处（其中第 1 条已于 2026-12-09 随条目级只读删除而消解）：

1. ~~**只读（readOnly）口径未进入执行期核对**~~：条目级「权限 / 只读」段、`readOnly` 字段与提示段的只读行已删除；guard 不含只读层成为设计本身，不再是缺口。
2. **实例级核对无转审批（ask）分支**：功能设计 §6.4 允许"拒绝或转审批"，代码 `ToolGuard` 只能放行/拒绝，没有 `{ kind: 'ask' }` 路径（§3，3.8）。
3. **确认时未写"模型可见 user/message 摘要"**：功能设计 §4.6 确认产出三样，代码只写了记录与提示段（§2，2.10）。
4. **无并发写锁，幂等已落地（2026-12-16 复核）**：~~重复提交会追加多条记录~~现行代码按 `isSamePlan` 短路——同方案重复确认返回既有修订号、不落新记录（§6）；同进程串行下 revision 单调，但并发/重入仍无锁，存在读到同一旧修订号的窗口（§6，6.2、6.3）。

受宿主能力限制（无 environments 服务包、无实例注册表 HTTP 出口、客户端无事件订阅口、六件平行插件未注册）的条目，按基线 D2/D4/D5/D6 标 `blocked` 或受宿主限制，不计为插件缺失。

### 0.2 五种状态计数

| 状态 | 条数 | 说明 |
| --- | --- | --- |
| 符合 | 65 | 静态代码/既有断言可核对，口径一致 |
| 偏差 | 8 | 代码已实现但与设计口径不一致（含与 host-contract 一致、与功能设计冲突项） |
| 缺失 | 4 | 设计要求、代码侧无实现 |
| blocked | 1（表内）+ §9 清单 8 项 | 依赖实机/真实宿主数据源/平行插件接入，静态不可判定 |
| deferred | 0（主表单列）；延期项见 §9 B3/B7 | 分期内有意后置 |

> 计数口径：§1–§6 主表逐条计数（符合 65 / 偏差 8 / 缺失 4 / blocked 1）；§7 错误码汇总表不重复计入；§8 超出设计项不计入五种状态。
>
> 2026-12-16 补记：§1 追加模板四路由行（均标「符合」），符合项实为 69；上表 65 为当年审计时点计数，其余各项不变。同日复核 §6 幂等行由「偏差」改判「符合」（`isSamePlan` 短路已落地）：符合实为 70、偏差实为 7。

---

## 1. 路由契约逐条表

> 统一前提：十二条路由均经 `registerAuthorizedJsonRoute` 注册，`auth: 'required'`；错误信封由 `dsh-plugin-kit/host.js:92` 统一产出为 `{ error: { code, message, requestId } }`，非 `RouteError` 异常落 500 `internal`。
>
> 2026-12-16 核对：本节表内除末四条模板路由外，其余行的 `routes.ts` 行号为当年审计时点编号，文件后续增长已整体后移；路由总数与清单以 `routes.ts` 现注册为准（12 条）。

| 设计原文位置（文件+章节/行） | 代码位置（文件:行） | 证据（测试名或静态断言/字段名） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| host-contract.md §2 `GET /plugins/workset/catalog`，无会话入参 | `src/workset/routes.ts:64-73` | 静态断言：`methods: ['GET']`、`auth: 'required'`；`authorize` 不读 `url.searchParams`；响应体 `{ entries }` | 符合 | 无 |
| host-contract.md §2 catalog 响应 `{ "entries": WorksetEntryDeclaration[] }` | `src/workset/routes.ts:70-72`；`src/workset/discover.ts:79-96` | 静态断言：`mergeCatalog(deps.entries.list(), discoverGroups(deps.toolNames()))` 后挂在 `entries` 字段 | 符合 | 注册条目与自动发现条目合并下发 |
| 功能设计 §6.1 行 273：注册表随插件卸载注销；host-contract.md §5 行 101：重复注册抛错，disposer 注销 | `src/workset/entries.ts:38-62` | 静态断言：`register` 重复 `plugin` 抛 `Error: workset entry already registered`（:40）；返回 disposer 调 `#entries.delete(plugin)`（:61） | 符合 | 接缝语义与设计一致；注销后是否触发目录刷新见 3.13 |
| 正式注册压过自动发现（基线 D4；功能设计 §6.1 行 89"插件不注册就不出现"的过渡实现） | `src/workset/discover.ts:79-95`；`src/workset/routes.ts:70` | 测试 `plan-page.test.mjs`「正式注册的插件压过自动发现」：合并结果 `['dsh-database','dsh-remote-exec']`，注册项 `auto` 为 `undefined`，发现项 `auto: true` | 符合 | 注册声明优先；自动发现仅补缺 |
| host-contract.md §2 `GET /plugins/workset/state?sessionId=<id>` | `src/workset/routes.ts:75-85` | 静态断言：`methods: ['GET']`、`auth: 'required'`；`authorize` 从 `url.searchParams.get('sessionId')` 取参 | 符合 | 无 |
| host-contract.md §2 state 响应 `{ "plan": WorksetPlanData \| null, "entries": WorksetEntryDeclaration[] }` | `src/workset/routes.ts:81-84` | 静态断言：`plan: deps.store.read(...) ?? null`；`entries: mergeCatalog(...)` 与 catalog 同源 | 符合 | 无方案时 `plan` 为 JSON `null` |
| host-contract.md §2 state：会话不在本进程 → 404 `session-not-found` | `src/workset/routes.ts:59`；`src/workset/routes.ts:80` | 静态断言：`sessions.get` 返回 `undefined` 时 `throw new RouteError(404, 'session-not-found', ...)`；`state` 经 `sessionById` 调用 | 符合（静态映射）；线上 404 实际响应 blocked，见 §9 B1 | 未在真实进程上验证 404 状态码与信封 |
| host-contract.md §2 confirm 业务码 `session-id-required`(400)；各 GET 路由缺参同口径 | `src/workset/routes.ts:56-57`；`src/workset/routes.ts:80,93,114,126` | 静态断言：`sessionId` 非字符串或纯空白 → `RouteError(400, 'session-id-required', '缺少 sessionId。')`；state/round/rounds/header 四个 GET 均过 `sessionById` | 符合（静态映射）；线上 400 实际响应 blocked，见 §9 B1 | 无 sessionId 的 GET 请求在宿主侧即被拒 |
| host-contract.md §2 `GET /plugins/workset/round?sessionId=<id>[&turn=<n>]` | `src/workset/routes.ts:87-99` | 静态断言：`methods: ['GET']`、`auth: 'required'`；读 `sessionId` 与可选 `turn` 查询参数 | 符合 | 无 |
| host-contract.md §2 round 响应 `{ "round": RoundView, "latestTurn": number \| null }` | `src/workset/routes.ts:99-105`；`src/workset/round.ts:86-94` | 静态断言：`latestTurn: latestTurn(events)`；`round` 经 `attachDeclarations` 补工具声明；测试 `host.test.mjs`「latest turn wins and an empty log yields an empty round」 | 符合 | 无 |
| host-contract.md §2：`turn` 非整数 → 400 `invalid-turn` | `src/workset/routes.ts:95-96` | 静态断言：`raw` 非空且 `!Number.isInteger(turn)` → `RouteError(400, 'invalid-turn', 'turn 必须是整数轮次号。')` | 符合（静态映射）；线上 400 blocked，见 §9 B1 | 负数轮次号未被拒绝（`Number.isInteger(-2)` 为真），设计未禁止 |
| host-contract.md §2：缺 `turn` 取日志里最大轮次 | `src/workset/routes.ts:97`；`src/workset/round.ts:97` | 测试 `host.test.mjs`「latest turn wins and an empty log yields an empty round」：`latestTurn(roundEvents) === 3`；空日志 `turn: null` | 符合 | 无 |
| host-contract.md §2 `GET /plugins/workset/rounds?sessionId=<id>` | `src/workset/routes.ts:109-118` | 静态断言：`methods: ['GET']`、`auth: 'required'`；响应 `{ turns: listRounds(...) }` | 符合 | 无 |
| host-contract.md §2 rounds 条目字段 `turn/steps/calls/failed/blocked/startEpoch/durationMs/open`，按轮次倒序 | `src/workset/round.ts:256-289` | 测试 `host.test.mjs`「round index summarises every turn, newest first」：`turns[0].steps=2、calls=2、failed=0、blocked=1、open=false、durationMs=800`；排序 `sort((a,b)=>b-a)`（:275） | 符合 | 无 |
| 功能设计 §5.5 行 241 / 落地方案 §6.4：更早轮次按页加载，不一次性铺满 | `src/workset/round.ts:267-289`；`src/workset/routes.ts:115-117` | 静态断言：`listRounds` 一次遍历全部事件返回所有轮次统计，无 `before/limit` 分页参数；基线 `ui-conformance.md` §5.1 已记为有意偏离 | 偏差 | 轮次上千时下拉数据量会增长；当前内存日志单会话轮次有限，暂不分页 |
| host-contract.md §2 `GET /plugins/workset/header?sessionId=<id>[&seq=<n>]` | `src/workset/routes.ts:120-135` | 静态断言：`methods: ['GET']`、`auth: 'required'`；读 `sessionId` 与可选 `seq` | 符合 | 无 |
| host-contract.md §2 header 响应 `{ "header": { at, fields, toolCount, tools, totalBytes } }`，只有字段名与字节数，不含字段值（基线 D1） | `src/workset/header.ts:22-28,70-91` | 测试 `host.test.mjs`「request header summary exposes names and sizes only」：`fields` 路径 `['config.model','config.temperature']`；`JSON.stringify(summary).includes('deepseek-chat') === false` | 符合 | 右栏旁观位拿不到请求头原值；与基线 D1 口径一致 |
| host-contract.md §2：`seq` 非整数 → 400 `invalid-seq` | `src/workset/routes.ts:127-129` | 静态断言：`!Number.isInteger(seq)` → `RouteError(400, 'invalid-seq', 'seq 必须是整数事件序号。')` | 符合（静态映射）；线上 400 blocked，见 §9 B1 | 无 |
| host-contract.md §2：取 `seq` 之前（含）最近一条 `request/header`；缺省取最后一条 | `src/workset/header.ts:61-67` | 测试 `host.test.mjs` 同条：`summarizeHeader(events, 0).at === null`；循环保留最后一条 `event.seq <= beforeSeq` 的事件 | 符合 | 无请求头事件时返回空摘要 `at: null` |
| host-contract.md §2 `POST /plugins/workset/confirm` | `src/workset/routes.ts:137-141` | 静态断言：`methods: ['POST']`、`auth: 'required'`；写操作走 JSON 路由，未注册 resource 路由（符合功能设计 §7 行 339） | 符合 | 无 |
| host-contract.md §2 confirm 请求体 `{ sessionId, environment, entries, injectedTools? }` | `src/workset/routes.ts:142-146`；`src/workset/types.ts:246-264` | 静态断言：`parseConfirmInput` 解析 `environment/entries/injectedTools`；`sessionId` 单独从 `body.sessionId` 读取（:145） | 符合 | 无 |
| host-contract.md §2：`injectedTools` 省略或空数组时，从已登记入口的工具集合派生 | `src/workset/routes.ts:45,49`；`src/workset/entries.ts:83-91` | 测试 `host.test.mjs`「confirmation derives injected tools from registered entries and takes the next revision」：空 `injectedTools` 派生出 `['database_query','database_catalog']` | 符合（静态） | 派生只查 `WorksetEntries` 注册表；自动发现（D4）插件不在注册表内，其工具不会进派生集，见 §3 与 §9 B4 |
| host-contract.md §2：返回 `{ "plan": WorksetPlanData }`，修订号为上一条 +1 | `src/workset/routes.ts:148-150`；`src/workset/plan-store.ts:80-82` | 测试同上：返回 `plan.revision === 2`；`nextRevision = (read?.revision ?? 0) + 1` | 符合 | 无 |
| host-contract.md §2 业务错误码：`session-id-required`(400)、`invalid-plan`(400)、`session-not-found`(404) | `src/workset/routes.ts:57,59,144,146` | 静态断言：`parseConfirmInput` 返回 `undefined` → 400 `invalid-plan`（:144）；`sessionById` 缺参 400、缺失 404 | 符合（静态映射）；线上状态码 blocked，见 §9 B1 | 校验顺序：先 `invalid-plan` 后 `session-id-required`（body 结构非法时不回读 sessionId） |
| 功能设计 §4.7 行 154：记录写入失败 → 回滚到未确认态并提示，不进入执行 | `src/workset/plan-store.ts:67-72`；`src/workset/plugin-record.ts:39-41`；`src/workset/routes.ts:148-150` | 静态断言：`appendPluginRecord`（`dsh-session-store`）失败不改日志（该包注释"a rejected record does not change the log"）；host 路由未捕获写异常，异常上浮到 kit 落 500；页面态回滚在客户端 | 偏差 | 服务端无半成品记录；但"回滚未确认态"属客户端页面态职责，host 侧不提供回滚接口 |
| host-contract.md §2 `GET /plugins/workset/templates?sessionId=<id>`，返回 `{ projectKey, storage, templates, invalid }` | `src/workset/routes.ts:239-246`；`src/workset/template-store.ts:342-350` | 静态断言（2026-12-16 核对）：`methods: ['GET']`、`auth: 'required'`；`handle` 直出 `deps.templates.list(session)`，不再套壳；`list` 回四字段，`invalid[]` 元素为 `{ index, reason }` | 符合（2026-12-16 补记） | 无 |
| host-contract.md §2 `POST /plugins/workset/templates/create`，体 `{ sessionId, name, note?, snapshot }`，返回写入后 `TemplateList` | `src/workset/routes.ts:248-268`；`src/workset/template-store.ts:352-370` | 静态断言（2026-12-16 核对）：`save` 名称 trim 后为空抛 TypeError → 400 `template-invalid`；快照经 `normalizeSnapshot` 校验；新模板 id `tpl_<uuid>` 插列表头部，超出 `MAX_TEMPLATES=100` 从尾部截断 | 符合（2026-12-16 补记） | 无 |
| host-contract.md §2 `POST /plugins/workset/templates/update`，体 `{ sessionId, id, name?, note?, snapshot? }`；`id` 不存在 → 404 `template-not-found` | `src/workset/routes.ts:270-291`；`src/workset/template-store.ts:372-400` | 静态断言（2026-12-16 核对）：`id` trim 后为空 → 400 `template-invalid`；显式传 `name` 而归一化为空同样 400（不当作"不改名"）；`book.items` 无该 id 时抛 `templateNotFound`（`error.code === 'template-not-found'`），由 `templateRouteError` 映射 404 | 符合（2026-12-16 补记） | 无 |
| host-contract.md §2 `POST /plugins/workset/templates/delete`；`invalidIndex` 必带 `invalidCount`，位置过期 → 404 `template-not-found`，其余非法体 → 400 `template-invalid` | `src/workset/routes.ts:293-321`；`src/workset/template-store.ts:402-447` | 静态断言（2026-12-16 核对）：`invalidIndex === undefined` 走 `remove(id)`；已给 `invalidIndex` 而缺 `invalidCount` → 400 `template-invalid` 且不写盘（`routes.ts:309-311`）；`broken.length !== count`、`current.broken.index` / `reason` 不符 → 404（`template-store.ts:440-443`）；位置越界 → `invalidNotFound` 404（`:436`） | 符合（2026-12-16 补记） | 不可用条目无 id，只能按位置删，故需 `invalidCount` 伴生比对防删错 |

---

## 2. 记录形状与持久化

> 记录读写位置（DSH 0.3）：类型名与 `plugin:` 语法、本地读 `readPluginRecord`、写 `appendPlanRecord` 都在 `src/workset/plugin-record.ts`；写调用的是 `@deepseek-ai/dsh-session-store` 的 `appendPluginRecord`（0.3 起 `appendPluginRecord` / `pluginRecordOf` 已从 `dsh-session` 移到该包）。`src/workset/plan-store.ts` 只保留缓存、`planAt` / `latestPlan` 与修订号，对外签名不变。不能用 `Session.append` 写 `plugin:` 事件：0.3 的 `SessionEventInput` 没有 `ignorable` 位，`dsh-session-persistence` 会按未知且必需的记录拒读整条会话。测试 `test/plugin-record.test.mjs` 覆盖老日志读回、坏 payload / 他人记录 / 普通事件跳过、缺 `ignorable` 降级不抛错。

| 设计原文位置（文件+章节/行） | 代码位置（文件:行） | 证据（测试名或静态断言/字段名） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 功能设计 §6.2 行 279-280：`type: "plugin:workset/plan"`、`ignorable: true` | `src/workset/plugin-record.ts:23-27`；`node_modules/@deepseek-ai/dsh-session-store/lib/index.js`（`#appendRecord`） | 静态断言：`PLAN_RECORD_TYPE = 'plugin:workset/plan'`；写走 store 的 `appendPluginRecord`，信封（`#appendRecord`）固定写 `ignorable: true`，插件代码无需也无法改写该标志；读由本地 `readPluginRecord` 只认 `ignorable === true` 且类型符合 `plugin:` 语法的记录 | 符合 | 记录随日志持久化，未知事件可被旧读取方忽略；缺标记的事件按"没有方案"降级 |
| 功能设计 §6.2 行 282：`data.revision` 为整数修订号 | `src/workset/types.ts:42-51,150-153` | 测试 `host.test.mjs`「plan data is validated on read」：`revision: 0` 被丢弃；校验 `Number.isSafeInteger(revision) && revision >= 1` | 符合 | 非整数、0、负数、不安全整数的旧记录按非法丢弃 |
| 功能设计 §6.2 行 283：`environment: { id, displayName }` | `src/workset/types.ts:20-24,67-73` | 静态断言：`id` 非空字符串必填；`displayName` 可空，存在则 trim；未知字段丢弃 | 符合 | `displayName` 在记录形状里是可选字段，设计示例为必填展示值 |
| 功能设计 §6.2 行 285：`entries[]` 含 `plugin / instance{id} / readOnly / hint` | `src/workset/types.ts:28-40,134-147` | 测试同上：未知字段 `unknown: true` 被丢弃，归一化后仅剩 `plugin`；`instance`、`readOnly`、`hint` 均可选 | 符合 | 条目缺 `plugin` 整条不可用（:68） |
| 功能设计 §6.2 行 287：`injectedTools: string[]` | `src/workset/types.ts:46,156-158` | 测试同上：`injectedTools: [1]` 被丢弃；含非空字符串以外元素时整条记录判非法 | 符合 | 无"工具必须当前可见"的二次校验，见 2.11 关联说明 |
| 功能设计 §6.2 行 295 / host-contract.md §1 行 8：读取方必须自行校验 `data`，旧版本/迁移改名内容可能不可用 | `src/workset/types.ts:150-167`；`src/workset/plan-store.ts:19-29` | 测试 `host.test.mjs`「plan data is validated on read: unknown or malformed payloads are dropped」；`latestPlan` 从尾部逐条 `parsePlanData`，不合法跳过 | 符合 | 读取不信任日志内容；未知字段不进归一化结果 |
| host-contract.md §1 行 8：一个会话多条记录，**修订号最大的那条生效** | `src/workset/plan-store.ts:19-29` | 测试 `host.test.mjs`「plan store reads the newest valid record from the log and caches it」：三条记录中取 `seq=3, revision=2` 那条 | 偏差 | 选择口径是"日志尾部最新一条合法记录"，不是"revision 数值最大"；日志乱序/重放（后写低修订号）时可能取到老修订方案 |
| 写入与读回一致性：`write` 后内存缓存与日志一致 | `src/workset/plan-store.ts:67-72` | 测试同上：`store.read` 二次命中缓存，`scans === 1`；`write` 同时更新 `#plans` 并清理 `#empty` | 符合 | 进程内 Map 仅读取加速，事实来源仍是日志 |
| host-contract.md §1 行 22 / 功能设计 §9 行 374：`hint` 上限 200 字，超长截断（不是拒绝）；空值裁剪 | `src/workset/types.ts:12,59-64` | 测试 `host.test.mjs`「decision hints are trimmed to the documented limit」：`'   '`、`undefined` → `undefined`；201 字符截断为 200 | 符合 | 纯空白提示不落盘、不进提示段 |
| host-contract.md §1 行 21：`environment.id` 保留值 `local` 对应宿主 `execution.host === undefined` | `src/workset/types.ts:9`；`src/workset/guard.ts:36-38` | 静态断言：`LOCAL_ENVIRONMENT_ID = 'local'`；guard 中 `planned === 'local' && actual === undefined` 放行 | 符合 | 宿主 `ToolExecution` 无 `environment` 字段，`host` 缺省（本机调用）按本机处理 |
| 功能设计 §4.6 行 141：确认产出第 2 样——一条插件来源的 `user/message` 模型可见摘要（"环境：…；已注入 N 个插件共 M 个工具；约束：…"） | （无）`src/index.ts`、`src/workset/` 全仓无 `appendMessage` / `user/message` 写入；Grep `user/message|appendMessage` 仅命中 plugin-record 的 record 写入 | 静态断言：除 `appendPluginRecord` 外没有任何会话日志消息写入路径 | 缺失 | 模型上下文里看不到本次工作集的摘要陈述；状态只能靠系统提示词段承载，与设计"三样产出"少一样 |
| 功能设计 §4.6 行 140：记录含环境、条目、注入集（提示段与消息另列） | `src/workset/routes.ts:46-51` | 静态断言：`confirmPlan` 组装 `revision/environment/injectedTools/entries` 四字段落盘 | 符合 | 无额外冗余字段进记录 |

---

## 3. guard 三层核对

> 接线：`src/index.ts:26-29` 经 `ctx.tools.guard(createWorksetGuard(...))` 注册；`dsh-tools` 侧 `guard()` 在 pre-execute 策略与审批解析之后、派发之前单调执行（`node_modules/@deepseek-ai/dsh-tools/src/index.ts:385-401`），监听器顺序翻不了案。

| 设计原文位置（文件+章节/行） | 代码位置（文件:行） | 证据（测试名或静态断言/字段名） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 功能设计 §6.4 行 315：`ctx.tools.guard()` 在 pre-execute 与审批之后、工具体之前单调拒绝 | `src/index.ts:26-29`；`src/workset/guard.ts:63-79` | 静态断言：guard 返回 `ToolGuardDenial \| undefined`；dsh-tools `checkGuards` 首个 denial 即返回（`index.ts:397-399`） | 符合（静态接线）；真实拦截 blocked，见 §9 B1 | 未在真实 pipeline 上验证拒绝发生时机与顺序 |
| host-contract.md §4 行 77：只核对 `injectedTools` 里的工具；未注入工具按宿主原有策略处理 | `src/workset/guard.ts:70-71` | 测试 `host.test.mjs`「guard ignores tools that were not injected by the confirmation」：未注入的 `shell_exec` 即使环境偏离也放行 | 符合 | 注入集之外的工具不被工作集约束 |
| 功能设计 §6.4 行 311 / host-contract.md §4 行 81 环境层：方案 env 与实际执行环境不一致 → 拒绝 `ENV_MISMATCH` | `src/workset/guard.ts:34-44` | 测试 `host.test.mjs`「environment guard denies a call that leaves the confirmed environment」（local 方案落到远程 → `ENV_MISMATCH`，reason 含"本机"）；「environment guard denies a remote plan executed locally」（远程方案落到本机 → `ENV_MISMATCH`，reason 含"测试环境"） | 符合 | 本机方案被绑到远程环境、远程方案落在本机均拒 |
| 功能设计 §6.4 行 312 / host-contract.md §4 行 82 实例层：读 `exec.arguments[instanceArg]` 与方案实例比对，不一致 → `INSTANCE_MISMATCH` | `src/workset/guard.ts:47-60` | 测试 `host.test.mjs`「instance guard distinguishes mismatch from an undeclared instance argument」：`prod-main` vs `order-test-mysql` → `INSTANCE_MISMATCH` | 符合 | 仅对注册表内自报 `instanceArg` 的插件生效；未注册插件不做实例核对 |
| 功能设计 §6.4 行 313 未声明层：方案要求实例但参数里没有该字段，**返回"提示"而不是拒绝**；host-contract.md §4 行 83 同情形映射为 `INSTANCE_UNKNOWN`（拒绝码） | `src/workset/guard.ts:56-58` | 测试同上：缺 `connection` 参数 → denial `info.code === 'INSTANCE_UNKNOWN'` | 偏差 | 代码按 host-contract 口径直接拒绝；与功能设计 §6.4 第 3 层"提示而非拒绝"冲突。最高效力口径下此处应改为提示/降级，或在设计文档中确认 host-contract 已修订该层语义 |
| 功能设计 §6.4 行 317 / host-contract.md §4 行 85：拒绝必须带 `info.code`；理由同时写进 `reason` 与 `info.reason` | `src/workset/guard.ts:29-31` | 静态断言：`denial()` 返回 `{ reason, info: { name: 'workset', code, reason } }`；`ToolErrorInfo` 形状 `{ name, code, reason? }`（dsh-tools `contracts.ts:271-276`） | 符合 | 视图可凭 `info.code` 区分"被拦下"与"工具自己报错" |
| ~~功能设计 §4.4 行 116：只读项按更严口径处理~~ | 已删除：`WorksetPlanEntry.readOnly`、检查器权限段、提示段只读行全部移除；host-contract 同步删除该字段 | 静态断言：全仓无 `readOnly` 字段访问；`guard.ts` 三层不含只读层 | 不适用（设计已删除） | 写操作限制归插件工具层与审批策略，工作集不再声明只读 |
| 功能设计 §6.4 行 319 / §7 行 335：实例不一致可转人工审批（`tools/pre-execute` 返回 `{ kind: 'ask' }`）；宿主无审批服务时降级为拒绝 | `src/workset/guard.ts:63-79`（无 ask 分支）；`src/index.ts:26` | 静态断言：`ToolGuard` 类型签名只允许 `string \| ToolGuardDenial \| undefined`（dsh-tools `contracts.ts:410`），guard 内不产出 `{ kind: 'ask' }`；全仓无 `kind: 'ask'` | 缺失 | 实例/环境不一致一律直接拒绝，无"转人工一次放行"路径；与设计"拒绝或转审批"的二选一相比，只保留了拒绝一支 |
| host-contract.md §4 行 77：参数/工具存在性——工具不在注入集则不核对；参数缺实例标识 → `INSTANCE_UNKNOWN` | `src/workset/guard.ts:48-57` | 静态断言：`entries.entryForTool(execution.name)` 找不到声明 → `undefined` 放行（:49）；找到声明且方案有实例、参数缺字段 → `INSTANCE_UNKNOWN`（:57） | 符合 | 工具名反查仅走注册表；自动发现插件不在注册表（D4） |
| 注册表反查：工具名 → 已登记插件声明 | `src/workset/entries.ts:77-80`；`src/workset/guard.ts:48` | 静态断言：`entryForTool` 遍历 `entry.tools.includes(toolName)` | 符合 | 同一工具名被多个插件声明时取先注册者 |
| guard 内部异常降级放行并记日志（README 约束"guard 内不抛错"） | `src/workset/guard.ts:73-77`；`README.md:48` | 静态断言：`catch` 后调 `onError ?? console.error` 并 `return undefined`（放行） | 符合（实现约束）；属超出设计的韧性决策，见 §8 | 核对失败不会拦下全部工具调用；代价是异常路径下约束静默失效 |
| 功能设计 §6.1 行 273：注册随插件卸载注销，并触发 `tools/change` 刷新目录 | `src/workset/entries.ts:61`（仅删 Map）；`src/index.ts` 无事件发射 | 静态断言：全仓 Grep 无 `tools/change` / `environments/change` / `emit(` 调用；disposer 不发任何事件 | 缺失（受宿主事件通道限制，见 §9 B3） | 卸载插件后目录刷新依赖下一次拉取；当前轮询口径见基线 D2 |
| 注入集为空时 guard 整体不生效（D4 链路静态后果） | `src/workset/guard.ts:71`；`src/workset/entries.ts:83-91`；`src/client/plan-page.ts:229` | 静态断言：客户端 confirm 恒发 `injectedTools: []`；六件未注册（D4）→ `toolsFor` 返回 `[]` → 方案 `injectedTools` 为空数组 → `includes` 恒假 → 所有调用放行 | 偏差（受 D4 牵连） | 在平行插件接入注册接缝前，环境/实例 guard 实际拦不住任何调用；与 §3 其余"符合"条目叠加后，当前运行态 guard 近乎空转 |

---

## 4. 提示段与 order

| 设计原文位置（文件+章节/行） | 代码位置（文件:行） | 证据（测试名或静态断言/字段名） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| host-contract.md §3 行 71：段名 `name: 'plugin:workset'` | `src/workset/prompt.ts:12,41` | 静态断言：`PROMPT_SECTION_NAME = 'plugin:workset'`，挂到 `section({ name, ... })` | 符合 | 无 |
| host-contract.md §3 行 71：`order: 190`（靠后，避免压过 persona 与工具说明）；功能设计 §14 未决 3 当时未定数值 | `src/workset/prompt.ts:13,42` | 静态断言：`PROMPT_SECTION_ORDER = 190`；宿主按 order 升序拼接（dsh-system-prompt `index.d.ts:56-60`） | 符合 | 190 数值来自 host-contract；功能设计仅要求"靠后" |
| host-contract.md §3 行 72：只在确认后出现；无方案不渲染 | `src/workset/prompt.ts:45-47` | 测试 `host.test.mjs`「prompt section renders the confirmed scope and keeps away from empty plans」：`plan === undefined` → 返回空串 | 符合 | 未确认会话不产生工作集提示文本 |
| 功能设计 §6.5 行 325：段内容由生效方案计算；拼接顺序固定 | `src/workset/prompt.ts:22-36` | 静态断言行序：① 头部"已确认方案（修订 N）"→ ② 环境行 → ③ 决策提示小标题 + 逐条 → ④ 尾部拦截码与边界声明 | 符合 | 同方案文本确定性渲染（:20 注释） |
| 功能设计 §4.4 行 124：决策提示逐条进段；条目格式 `插件：提示` | `src/workset/prompt.ts:33` | 测试同上：文本匹配 `/只在订单库查询/`；格式 `- ${entry.plugin}：${entry.hint}` | 符合 | 只读行已随条目级只读删除 |
| 功能设计 §9 行 374：提示独立成段、限 200 字、明确边界；空值不进段 | `src/workset/types.ts:51-56`；`src/workset/prompt.ts:30-34` | 静态断言：`normalizeHint` 截断 200、空白丢弃；段内以"决策提示（用户原话，仅在本任务内有效）"小标题与尾部边界声明隔开 | 符合 | 提示与其他指令不混排 |
| host-contract.md §3 行 73 / 功能设计 §6.5 行 327：方案不变不改写，避免请求前缀变化导致 prompt 缓存失效 | `src/workset/prompt.ts:20,43-47` | 静态断言：`text` 每次装配按当前方案重算；同方案值产出同字符串（确定性），不做逐轮增量改写 | 符合（静态）；前缀缓存真实命中情况 blocked，见 §9 B1 | 未做文本快照缓存；方案未变时输出稳定 |
| host-contract.md §3 行 72：退出时带 `retirement` 文案 | `src/workset/prompt.ts:49` | 静态断言：`retirement: '工作集方案已取消，此前的环境与实例约束不再生效。'`；`PromptSection.retirement` 类型存在（dsh-system-prompt `index.d.ts:79-87`） | 符合 | 段注销后向曾接纳该段的会话发退役通知 |
| 功能设计 §6.5 行 323：不能改工具描述；工具定义在调用开始时已被捕获 | `src/index.ts:37-41`（只读 `tools.get/definitions`）；全仓无工具 description 改写 | 静态断言：宿主侧不注册修改工具 schema 的逻辑；提示是唯一模型可见通道 | 符合 | 无 |

---

## 5. round 派生与计时

| 设计原文位置（文件+章节/行） | 代码位置（文件:行） | 证据（测试名或静态断言/字段名） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| host-contract.md §2 行 69：`tool/call` 与 `tool/result` 按 `callId` 配对 | `src/workset/round.ts:145,152` | 测试 `host.test.mjs`「round derivation pairs calls with results and keeps relative timings」：`toolCallId: 'a'` 配对成功，`startedAt=50、durationMs=200` | 符合 | 无 `callId` 的 call 事件跳过（:134）；无配对的 result 丢弃（:153） |
| host-contract.md §2 行 69：没结果时，步骤已收口判 `interrupted`，否则 `running` | `src/workset/round.ts:192-194` | 测试「an unfinished turn stays open and its unanswered call is running」（running，`durationMs: null`）；「a closed step with an unanswered call reports interrupted at both levels」（interrupted，`durationMs: null`） | 符合 | 不虚构结束时间 |
| host-contract.md §2 行 67：call 状态 `success \| failed \| blocked \| running \| interrupted` | `src/workset/round.ts:188-194` | 静态断言状态联合类型同序；`blockCode` 优先于结果成败判定（:188-189） | 符合 | 无 `unlogged` 态，见 5.15 |
| host-contract.md §2 行 71：`blockCode` 只认 `BLOCK_CODES` 的八个码（`ENV_MISMATCH`、`INSTANCE_MISMATCH`、`INSTANCE_UNKNOWN`、`PARAM_MISMATCH`、`APPROVAL_REJECTED`、`APPROVAL_CANCELLED`、`APPROVAL_UNAVAILABLE`、`APPROVAL_DENIED`） | `src/workset/round.ts:22-32,104-115` | 测试「round derivation pairs…」：`error.code === 'INSTANCE_MISMATCH'` 记入 `blockCode`，集合外的码不命中；「approval rejection and parameter mismatch are blocked, not ordinary failures」：`APPROVAL_REJECTED` → `blockKind: 'approval'`、`PARAM_MISMATCH` → `blockKind: 'guard'`；「PARAM_MISSING is not a block code…」：该码不在集合内，无 name 的同类结果判 `failed` | 符合 | `APPROVAL_*` 只作识别，本插件 guard 不产生这些码（见 §7） |
| host-contract.md §2 行 67：`failure?` 为错误名与 reason | `src/workset/round.ts:157-161,209` | 测试同上：`failure.reason === '实例对不上'`；`name` 缺省 `'Error'` | 符合 | 非对象 `error` 不产 `failure` |
| host-contract.md §2 行 67：`argsRaw?` ≤ 4096 字符 | `src/workset/round.ts:63,142` | 静态断言：`MAX_ARG_CHARS = 4096`；超长 `slice(0, 4096)` 后追加 `…` | 偏差 | 截断后追加省略号，实际长度 4097 字符，略超 4096 上限；若消费方按 4096 硬裁剪需注意 |
| host-contract.md §2 行 85 / 落地方案 §5.4：步骤状态优先级 `running > has-failed > has-blocked > interrupted > done` | `src/workset/round.ts:213-222` | 测试 `host.test.mjs`「step status follows the documented priority: running beats failed」：同步骤含 failed + running 调用 → 步骤 `running` | 符合 | 空步骤且未收口也判 `running`（:214） |
| host-contract.md §2 行 65 / 落地方案 §5.4：缺结束时间 `durationMs: null`，不虚构 | `src/workset/round.ts:206` | 测试「an unfinished turn…」「a closed step…」均断言 `durationMs === null` | 符合 | call 级无 resultTime 即 null |
| 同上：step 级 `durationMs` 缺开始或结束事件即 null | `src/workset/round.ts:227-228` | 静态断言：`start === undefined \|\| end === undefined` → null；否则 `max(0, end-start)` | 符合 | 无 `step/start` 的步骤 `startedAt: null` |
| 同上：round 级 `durationMs` 无 `turn/end` 即 null；`open` 标记本轮未收口 | `src/workset/round.ts:236,243` | 测试「an unfinished turn stays open」：`open === true`；收口轮 `durationMs=800`（配对测试） | 符合 | 崩溃缺结束时间不编时长 |
| host-contract.md §2 行 65：`originEpoch` 为本轮起点 epoch ms，相对时间加它得绝对时间 | `src/workset/round.ts:114,241` | 测试配对事件：`originEpoch === 1000`；`rel(time) = max(0, time - origin)`（:115） | 符合 | 无 `turn/start` 时退回本轮首条事件时间；完全空轮为 `null`（host-contract 已标注可空，实际类型 `number \| null`；2026-12-16 补记） |
| host-contract.md §2 行 66：第二起步骤起带 `edgeLabel`；标注只写可核事实 | `src/workset/round.ts:230,249-253` | 测试配对事件：`edgeLabel = { text: '1 条结果', failed: false }`；`failed` 由 `failed \| blocked` 调用推导（:251） | 符合 | 边文案不含失败字样，失败信息走 `failed` 布尔；与设计 §5.2"2 条失败结果"的文案形态略有差异，视图层负责呈现 |
| 功能设计 §5.4 行 228：工具声明（description + 参数表）只读附在调用上 | `src/workset/round.ts:292-327` | 测试 `host.test.mjs`「declarations come from tool schemas and are skipped when absent」：`declarationFrom` 解析 `properties/required`；缺声明的调用保持原样 | 符合 | 声明来自 `ctx.tools.get(toolName)`（`src/index.ts:37-40`），取不到不阻断派生 |
| 落地方案 §5.4 调用状态表：桥接调用未落盘 → `unlogged` | `src/workset/round.ts:18`（状态联合类型无 `unlogged`） | 静态断言：`RoundCallView.status` 五态不含 `unlogged`；基线 `ui-conformance.md` §3 记为 blocked | blocked | 桥接调用在日志里无 `tool/call/result`，宿主不改桥接前无法识别；见 §9 B5 |
| host-contract.md §2：call/step/round 的 `startedAt` 字段必现（`number \| null`） | `src/workset/round.ts:19,45,56,205,227,242` | 静态断言：三层 `startedAt` 均为必现字段，缺事件给 null | 符合 | 无省略键值对导致的字段缺失 |

---

## 6. revision 与幂等

| 设计原文位置（文件+章节/行） | 代码位置（文件:行） | 证据（测试名或静态断言/字段名） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| host-contract.md §2 行 45：修订号为上一条 +1；首次确认是 1 | `src/workset/plan-store.ts:66-68` | 测试 `host.test.mjs`「confirmation derives injected tools…」：`nextRevision() => 2`；`read()?.revision ?? 0` 兜底首条为 1 | 符合 | 无旧记录时基线 0 |
| 功能设计 §4.6 行 144：中途修订每次重写三样并递增 `revision`；重复提交幂等（同方案不应产生重复生效记录） | `src/workset/routes.ts:108-133`（短路在 :117-124）；`src/workset/types.ts:229-243`；`src/workset/plan-store.ts:67-72` | 测试 `host.test.mjs`「confirm with an unchanged plan reuses the existing revision」（`plan.revision === 1`、`written.length === 0`）与「isSamePlan normalizes entries and ignores tool order」；静态断言：confirm 不带请求体哈希键，改按 `isSamePlan` 语义判等（环境 id、条目归一排序后逐项、注入工具按集合比对），相同时直接返回既有 plan，不写记录、不调 `nextRevision`；方案不同才 `write` 新记录并 revision +1 | 符合（2026-12-16 复核） | 同方案重复确认返回同一修订号，不再产生重复生效记录；换方案才追加记录并 +1，旧记录仍留在日志里 |
| 并发/重入是否可能丢更新：写路径无锁、无条件写（CAS） | `src/workset/plan-store.ts:38-40,52-72,80-82` | 静态断言：`#plans` Map + `#empty` Set 为进程内内存态；`nextRevision` 先读缓存/扫日志再 +1，`write` 直接追加；无互斥、无 revision 期望值校验 | 偏差（低风险） | Node 单线程内 authorize/handle 同步执行，串行下 revision 单调；两个并发确认若在 `read` 与 `write` 之间交错，可能读到同一旧修订号并写出重复 revision；跨进程/崩溃重放无防护 |
| 读缓存失效接口（供会话销毁/重载后清缓存） | `src/workset/plan-store.ts:74-77` | 静态断言：`forget(sessionId)` 同时清 `#plans` 与 `#empty` | 符合（内部维护接口）；未在十二条路由中暴露 | 属实现加速机制，设计未要求 HTTP 出口 |

---

## 7. 错误码汇总表

> 路由业务码取自 `src/workset/routes.ts` 与 `src/workset/guard.ts`；框架级码取自 `dsh-plugin-kit/lib/host.js`。HTTP 状态为静态映射，真实线上响应未做实机验证（§9 B1）。

| 错误码 | HTTP 状态 | 产生位置 | 触发条件 | 证据 | 状态 |
| --- | --- | --- | --- | --- | --- |
| `session-id-required` | 400 | `src/workset/routes.ts:57` | GET/POST 未传 `sessionId` 或非字符串/纯空白 | 静态断言；state/round/rounds/header/confirm 共用 `sessionById` | 符合（静态） |
| `invalid-plan` | 400 | `src/workset/routes.ts:347`；`src/workset/types.ts:246-264` | confirm 体缺 `environment`/`entries`，或条目结构非法、`injectedTools` 含非法元素 | 静态断言：`parseConfirmInput === undefined` 抛出 | 符合（静态） |
| `FIELD_REQUIRED` / `FIELD_INVALID` / `FIELD_OPTION_UNKNOWN` | 400 | `src/workset/routes.ts:61`；码定义见 `src/workset/entries.ts:264-268` | confirm 条目的 `fields` 未过当前注册字段校验（必填缺失 / 类型或取值越界 / 选项不在声明里）；直接抛 `issues[0].code`，消息为全部 `issues` 拼接 | 静态断言（2026-12-16 核对）：`validateFieldValues` 产出这三码，路由不复用固定码 | 符合（静态） |
| `target-invalid` | 400 | `src/workset/routes.ts:87` | confirm 条目所属插件**声明了目标清单**，但条目没选任何目标（`instances` 与 `instance` 都空；清单为空或未选各回一句） | 静态断言（2026-12-16 核对）：`validatePlanTargets` 在 `declaration.instances !== undefined` 且 `targets.length === 0` 时抛 | 符合（静态） |
| `session-not-found` | 404 | `src/workset/routes.ts:59` | `sessions.get(id)` 在本进程找不到会话 | 静态断言 | 符合（静态） |
| `invalid-turn` | 400 | `src/workset/routes.ts:175` | `turn` 参数存在但非整数 | 静态断言 `Number.isInteger` | 符合（静态） |
| `invalid-seq` | 400 | `src/workset/routes.ts:198`（call）、`:332`（header） | `seq` 参数存在但非整数 | 静态断言 `Number.isInteger`；行号为 2026-12-16 核对值 | 符合（静态） |
| `template-invalid` | 400 | `src/workset/routes.ts:53`；`:310` | 模板写操作（create/update/delete）的格式或取值问题：名称为空、`snapshot` 结构/取值非法、`invalidIndex` / `invalidFileIndex` / `invalidCount` 非非负整数、`invalidIndex` 缺 `invalidCount`、写盘失败 | 静态断言（2026-12-16 核对）：`templateRouteError` 把非 `template-not-found` 异常一律映射 400；`invalidCount` 缺失在路由层直接抛 | 符合（静态） |
| `template-not-found` | 404 | `src/workset/routes.ts:53`；`src/workset/template-store.ts:285,292,299` | 模板 id 不在当前文件；不可用条目的位置不存在、或 `invalidCount` / `invalidFileIndex` / `invalidReason` 与当前文件对不上 | 静态断言（2026-12-16 核对）：`isTemplateNotFound` 判 `error.code === 'template-not-found'`，映射 404 | 符合（静态） |
| `ENV_MISMATCH` | 拒绝结果（guard denial，非 HTTP 状态） | `src/workset/guard.ts:38,42`；`denial()` :28-30；`environmentOf()` :17-20 | 方案环境与实际 `execution.host` 不一致：宿主 `ToolExecution` 只有 `host?: { id, cwd? }`，没有 `environment` 字段；本机调用 `host` 为 `undefined`，按本机核对 | 测试两条环境 guard 用例 | 符合 |
| `INSTANCE_MISMATCH` | 拒绝结果（guard denial） | `src/workset/guard.ts:60` | 参数实例标识与方案实例不同 | 测试「instance guard distinguishes…」 | 符合 |
| `INSTANCE_UNKNOWN` | 拒绝结果（guard denial）；确认期 400 | `src/workset/guard.ts:57-59`（denial）；`src/workset/routes.ts:94`（确认期 400） | guard：方案要求实例，参数里缺该 `instanceArg` 字段；确认：条目选的目标不在该插件当前目标清单里 | 测试同上；与功能设计第 3 层"提示而非拒绝"的冲突见 3.5 | 偏差（语义口径，见 3.5） |
| `PARAM_MISMATCH` | 拒绝结果（guard denial）；确认期 400 | `src/workset/guard.ts:79,83,106`（denial）；`src/workset/routes.ts:100`（确认期 400） | guard：调用的子库或业务字段值与方案确认值不一致；确认：目标下选的子库不在当前目标的 `children` 里 | 测试「approval rejection and parameter mismatch are blocked…」：`PARAM_MISMATCH` → `blockCode`、`blockKind: 'guard'` | 符合（静态） |
| `APPROVAL_DENIED` | （仅识别，不产生） | `src/workset/round.ts:22-32`（`BLOCK_CODES`） | 调用结果 `error.code` 属审批拒绝时派生为 `blocked` | 静态断言：BLOCK_CODES 含该码（旧日志兼容，现有码为 APPROVAL_REJECTED / CANCELLED / UNAVAILABLE）；本插件 guard 不产出 | 符合（识别侧） |
| `authentication` | 403 | `node_modules/dsh-plugin-kit/lib/host.js:57` | `connection.admit` 拒绝接入 | 框架级；路由 `auth: 'required'` | 符合（框架行为） |
| `authorization` | 403 | `node_modules/dsh-plugin-kit/lib/host.js:64,77` | 授权回调返回空/假 | 框架级 | 符合（框架行为） |
| `method` | 405 | `node_modules/dsh-plugin-kit/lib/host.js:60` | 请求方法不在路由声明列表 | 框架级：八条 GET、四条 POST | 符合（框架行为） |
| `invalid-json` | 400 | `node_modules/dsh-plugin-kit/lib/host.js:71` | 请求体非合法 JSON | 框架级 | 符合（框架行为） |
| `invalid-input` | 400 | `node_modules/dsh-plugin-kit/lib/host.js:74` | 未过路由 `validate` 谓词（插件侧谓词为 `isObject`） | 框架级；插件侧谓词 `isObject` 定义在 `src/workset/routes.ts:48`，十二条路由共用 | 符合（框架行为） |
| `incomplete-body` | 400 | `node_modules/dsh-plugin-kit/lib/host.js:23` | 请求未完整接收即中断 | 框架级 | 符合（框架行为） |
| `body-too-large` | 413 | `node_modules/dsh-plugin-kit/lib/host.js:29` |  body 超 `maxBodyBytes`（默认 1MB） | 框架级 | 符合（框架行为） |
| `body-timeout` | 408 | `node_modules/dsh-plugin-kit/lib/host.js:35` | body 读取超 `bodyTimeoutMs`（默认 30s） | 框架级 | 符合（框架行为） |
| `response-too-large` | 500 | `node_modules/dsh-plugin-kit/lib/host.js:82` | 响应超 `maxResponseBytes` | 框架级；本插件未设该上限 | 符合（框架行为） |
| `internal` | 500 | `node_modules/dsh-plugin-kit/lib/host.js:86-92` | 非 `RouteError` 异常兜底 | 框架级；`message` 为"服务暂时不可用。" | 符合（框架行为） |

---

## 8. 超出设计项（代码有、设计未写；不计缺失）

| 项 | 代码位置 | 说明 |
| --- | --- | --- |
| 只读状态工具 `workset_status` | `src/index.ts:44-48` | 注册一条无参只读工具，返回 `{ status: 'ready', pluginVersion }`；十二条路由与设计记录形状均未要求该工具 |
| `RoundView.startedAt` 字段 | `src/workset/round.ts:73,319` | round 级额外带本轮 `startedAt`（相对毫秒，有事件时恒为 0，空轮为 null）；host-contract 的 `RoundView` 已补列该字段（2026-12-16） |
| call 视图 `callId` 字段 | `src/workset/round.ts:16,202` | 每条调用回带 `callId` 供回查日志；host-contract call 字段清单未列（设计 §5.6 允许复制事件编号） |
| PlanStore 进程内缓存 | `src/workset/plan-store.ts:42-83` | `#plans` Map + `#empty` Set 避免每次工具调用重扫日志；事实来源仍是日志，重启后可重建 |
| guard 异常降级放行 | `src/workset/guard.ts:73-77` | 核对过程抛错时记日志并放行，避免一次异常拦下全部调用；属韧性取舍，设计 §6.3 只描述宿主对监听器的兜底 |
| 目录前缀自动发现（过渡） | `src/workset/discover.ts:21-76` | 按工具名命名空间归组到六件插件与"其他工具"；工作集自身 `workset_*` 不进目录（:46,64）。基线 D4，待平行插件正式注册后让位 |
| 请求头两层字段展开 | `src/workset/header.ts:40-55` | 嵌套对象只展开两层，更深层记整体字节数；host-contract 未规定展开深度 |
| 目录条目 `auto` 标记 | `src/workset/discover.ts:52,75` | 自动发现条目带 `auto: true`，注册条目不带；供视图区分来源 |
| 派生工具集不校验工具当前可见性 | `src/workset/entries.ts:83-91` | `toolsFor` 直接取注册声明的工具名，未与 `ctx.tools.definitions()` 现存活工具名求交；注释自称"实际存在的工具名"，实现未做存在性过滤 |

---

## 9. blocked / deferred 清单与原因

| 编号 | 条目 | 状态 | 原因 / 前置条件 | 关联基线 |
| --- | --- | --- | --- | --- |
| B1 | 十二条路由的真实 HTTP 状态码、认证拦截、错误信封 `requestId` 线上表现；guard 在真实 pipeline 中真的拦截；提示段真的进入 `request/header` | blocked | 本任务明确不装包进 profile、不启动/关闭 DeepSeek Harness、不跑端到端；当前证据仅来自静态代码阅读与 `host.test.mjs` 中构造的假 `execution` 对象（`test/host.test.mjs:15-20`） | — |
| B2 | 环境枚举下拉：`ctx.environments.list()` 的 `displayName` 取值与环境可达性置灰 | blocked | alpha.2/alpha.4 宿主无 environments 服务包，也无实例注册表 HTTP 出口；代码固定 `local`（`src/client/plan-page.ts:48`、`src/workset/types.ts:9`）。判受宿主限制，不记插件缺失 | D5 |
| B3 | 目录/记录页事件订阅：`tools/result` 触发刷新、`tools/change` / `environments/change` 重读目录 | blocked/deferred | 客户端拿不到事件订阅口，宿主侧也未挂事件监听；当前记录页 500ms 轮询仅在本轮未收口且页面可见时跑。待宿主给出客户端/宿主事件通道后再换 | D2 |
| B4 | 六件平行插件（dsh-database / dsh-remote-exec / dsh-code-search / dsh-tool-search / dsh-api-workbench / dsh-visualization）经 `ctx.worksetEntries.register` 正式注册 | blocked（待对方接入） | 本任务不改六个平行插件的包；未注册前目录靠前缀自动发现，guard 注入集派生为空、实例级核对不生效。建议各插件按 `host-contract.md §5` 声明 `plugin/group/tools/instances/instanceArg/validate` | D4 |
| B5 | `unlogged`（桥接调用未落盘）调用形态识别与展示 | blocked | 桥接调用经 `ctx.tools.execute` 不带 `log`，日志里无痕迹；需要宿主桥侧补 `plugin:` 记录后才能区分，当前派生类型不含该态 | 功能设计 §11 阻塞项 1 |
| B6 | 实例有效性 `validate(id)` 的 HTTP 出口与"实例失效"红点判定 | blocked | `validate` 只存在于注册表内存态（`src/workset/entries.ts:26,58`），路由未暴露出口；预设页拿不到实例有效性，检查器实例段显示空态 | D6 |
| B7 | 200 / 1000 条调用下的帧时间、内存、虚拟列表焦点恢复；真机滚动跟随手感、主题切换瞬间 | deferred | 本任务不做压测、不做实机；属 `npm run check` 之外的装机后验收清单 | 基线 `ui-conformance.md §6` |
| B8 | 审批等待段（`APPROVAL_DENIED` / 审批带）数据形态 | blocked | 宿主 alpha.2 日志无审批事件形状；记录页 `approvals: []` 空态 | 基线 `ui-conformance.md §2` |

---

## 附：比对范围与未触碰项

- 本文件仅静态比对 host 侧；客户端渲染、无障碍、主题 token、画布几何不在本文件范围（见 `docs/ui-conformance.md`）。
- 未修改 `src/`、`test/`、`package.json` 及任何平行插件包；除本文件外无写盘产物。
- 测试基线：`test/host.test.mjs` 18 条；目录合并两条断言在 `test/plan-page.test.mjs`。其余套件（client/plan-selection/ui-render）属页面侧，未作为 host 证据引用。
