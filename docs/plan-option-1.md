# 方案一：设计优先 —— 工作集插件符合性改造方案

> 2026-12-14 起工作集已移除目标/实例概念，本文为当时记录；文中实例核对、实例选项等表述不代表现行契约。

> 基线：HEAD 含 commit `fedf866`（点未加入=只读预览、点已加入=选中、拖拽才加入），33 测试全绿。
> `npm run check` = `typecheck` + `node --test test/*.test.mjs` + `build`，末尾打印 `DSH spec conformance OK`。
> 本文件只给改造方案，不改任何代码。取舍标准贯穿全文：**设计原文优先 → 最小必要改动 → 每步可回退**。能按设计补齐的就补；不引入新抽象层、不顺手重构无关模块；宿主确实做不到的写成降级并给降级后可验证口径。
> 测试形态约束：客户端无 jsdom，测试只有 `renderToStaticMarkup` 静态渲染 + 纯函数单测；依赖 DOM 事件的交互必须先抽成纯函数才可测。

## 0. 结论速览

### 0.1 必做最小集（6 条，阻断功能成立 / 契约正确性错误 / 已知缺陷）

| 编号 | 一句话理由 |
| --- | --- |
| P0-1（H-03） | 修订号必须取最大值而非日志尾部，否则乱序/重放会取到老方案，直接违反宿主契约 §1 行 8 |
| P0-2（H-06） | 参数原文截断后追加省略号导致 4097 字符，越出契约 §2 的 4096 上限 |
| P0-3（F-19） | 撤销按钮 disabled 状态读 `useRef`，不触发重渲染，按钮态滞后——已知缺陷 |
| P0-4（F-21 / M-23） | 提交写失败无 catch、无草稿回滚、无失败播报，成功文案也不符设计，功能闭环断裂 |
| P0-5（F-14） | 占位块只在草稿为空时渲染，违反视觉 §5.3「恒留 1 个」硬规格 |
| P0-6（H-07） | 确认无幂等比对，双击/重试落多条记录、末条生效 |

### 0.2 本轮范围与边界

- 可做：Host 偏差/缺失中契约正确项、可纯函数化或静态渲染验证的前端口径偏差与缺失。
- 不做（只列缺口与降级口径，见 §4）：六个平行插件正式注册（D4/B4）、environments 服务包（D5/B2）、实例注册表 HTTP 出口（D6/B6）、`tools/result` / `tools/change` 订阅（D2/B3）、审批事件数据形态（B8）、压测与手感验收（B7）、`<720px` 移动端（deferred）、Phase 2/3 后端态（archived、修订持久化）。
- 不改：六个平行插件包；`test/host.test.mjs` 既有断言语义（只新增用例，不改旧断言含义）。
- 已裁决不回退：「点击即加入」被 2026-12-07 用户裁决覆盖为「拖拽才加入」，代码已落地，本方案不改回。

### 0.3 最担心被另一方案否决的 3 个取舍

1. **P1-7（F-18）：放开 confirmed 态编辑、dirty 后进 revising**。另一方案可能选择保持 frozen 只读、等后端修订态就位；本方案按落地 §5.4 状态机原文放开编辑，后端确认路径不变（仍按既有 revision 递增）。
2. **争议 1（H-M2）：readOnly 本轮不进执行期 guard**。另一方案可能按功能 §4.4 强行加只读层；但声明 schema 无读写工具分类、D4 注册表为空，按名前缀启发式会误杀只读查询。
3. **争议 2（H-04）：INSTANCE_UNKNOWN 维持拒绝**。另一方案可能按功能 §6.4 第 3 层改成「提示而非拒绝」；但 guard 返回类型只允许 `string | ToolGuardDenial | undefined`，不存在提示通道。

---

## 1. P0 —— 必做最小集

### P0-1 修订号取最大值（H-03）

- **来源**：`conformance-host.md` §2 L82；`plan-store.ts:17-26`。
- **设计依据**：`docs/host-contract.md` §1 行 8「修订号最大的那条生效」。
- **问题**：`latestPlan` 从日志尾部向前找第一条合法记录即返回；日志乱序/重放（后写低修订号）时会取到老方案。
- **改法**：`src/workset/plan-store.ts` `latestPlan(session)`：扫全部合法 `plugin:workset/plan` 记录，按 `revision` 取最大值；并列时取事件 seq 最大（最新）。不新增缓存结构。
- **优先级**：P0。
- **改动面**：`plan-store.ts` 单函数；无接口变更。
- **回归风险**：低。既有测试「reads the newest valid record from the log and caches it」（rev1/坏记录/rev2 取 rev2）在新口径下仍通过（rev2 同为最大值）。
- **可验证断言**：`test/host.test.mjs` 新增纯函数级用例——合法记录 rev1（后写、seq 大）与 rev3（先写、seq 小）混排，`latestPlan` 返回 rev3；同 revision 两条返回 seq 大者；坏记录被 `parsePlanData` 丢弃不参与比较。`npm run check` 全绿。
- **回退**：revert 本 commit；尾部扫描逻辑在单文件内，可直接还原。

### P0-2 参数原文截断不越界（H-06）

- **来源**：`conformance-host.md` §5 L138；`round.ts:63,142`。
- **设计依据**：`host-contract.md` §2 行 55：参数原文上限 4096 字符。
- **问题**：`argsRaw` 先 `slice(0, 4096)` 再追加 `…`，总长 4097，越界 1 字符。
- **改法**：`src/workset/round.ts:142`：`args.length > MAX_ARG_CHARS` 时截断为 `args.slice(0, MAX_ARG_CHARS - 1)` 再追加 `…`，总长恰为 4096。可顺带抽纯函数 `truncateArgs(raw, max)` 便于单测。
- **优先级**：P0。
- **改动面**：`round.ts` 单行/一个纯函数。
- **回归风险**：极低；截断展示口径不变。
- **可验证断言**：host 测试新增 `truncateArgs('x'.repeat(5000), 4096)` 长度断言 `=== 4096`，末字符为 `…`；4096 以内原样返回。
- **回退**：revert 单 commit。

### P0-3 撤销按钮状态随历史重渲染（F-19，已知缺陷）

- **来源**：`conformance-frontend.md` §4 L120；`plan-page.ts:178-181,217-222,466`。
- **设计依据**：落地 §5.4 状态机；体验规范控件可用态必须与实际可执行性一致。
- **问题**：历史栈存于 `useRef`，撤销按钮 `disabled` 读 `history.current.length === 0`；历史变化不触发重渲染，按钮态滞后（能撤销时仍置灰，或反之）。
- **改法**：`src/client/plan-page.ts`：把历史栈从 ref 改为 `useState` 持有（或派生可撤销布尔值进 state）；`commit/undo/reset` 同步更新 state。撤销按钮 `disabled` 读 state 派生值 `history.length === 0`。不引入新的历史管理抽象。
- **优先级**：P0。
- **改动面**：`plan-page.ts` 状态接线；选择纯函数 `plan-selection.ts` 不动。
- **回归风险**：中低。需确认 `undo` 后草稿与历史栈回退一致；既有 `plan-page.test.mjs` 用例保持通过。
- **可验证断言**：抽纯函数 `canUndo(history)`（`plan-selection.ts` 或新纯函数模块）单测：空栈 true、非空 false；静态渲染断言撤销按钮 `disabled` 属性随 props 变化。DOM 事件（点撤销）不在本轮测，只测纯函数与渲染属性。
- **回退**：revert 本 commit，ref 实现还原。

### P0-4 提交闭环：失败回滚 + 失败播报 + 成功文案（F-21 / M-23）

- **来源**：`conformance-frontend.md` §4 L130、§8 L242；`plan-page.ts:232-265`。
- **设计依据**：功能 §4.7「写入失败：回滚到未确认态并提示」；体验 §7.1 成功提示「已确认，修订号 N」，`role=status` 即时播报。
- **问题**：`submit()` 仅 `try/finally` 无 `catch`；写失败时草稿不回滚、无 `role=alert`/`status` 播报；成功文案与设计不符。
- **改法**：
  1. `plan-page.ts` `submit`：包 `try/catch`；`catch` 内把 `draft` 回滚到 `committed`（既有确认态）、清空/还原历史栈、`setNotice` 失败文案（`role=alert`，可读屏），不改变已确认记录。
  2. 成功后文案改为 `已确认，修订号 ${revision}`（取后端返回 `plan.revision`），写入底栏 `role=status` 播报区（配合 P1-15 / M-18）。
  3. 抽纯函数 `confirmOutcome(state, result | error)` 派生：`{ draft, history, notice, noticeRole }`，便于单测；页面只做接线。
- **优先级**：P0。
- **改动面**：`plan-page.ts` 提交路径 + 一个纯函数；不改 host 路由。
- **回归风险**：中。回滚路径需保证失败后 UI 与后端一致（后端未写出半成品记录，见 §4 H-02 边界）。
- **可验证断言**：纯函数单测——成功分支返回新 revision、草稿保持；失败分支草稿=committed、历史清空、notice 为失败文案、role=alert；静态渲染断言成功文案含「已确认，修订号」。
- **回退**：revert 本 commit；提交路径还原为 `try/finally`。

### P0-5 占位块恒留 1 个（F-14）

- **来源**：`conformance-frontend.md` §3 L103；`plan-page.ts:406-408`；`plan-canvas.ts:362-390`。
- **设计依据**：视觉 §5.3 占位块规格——160×96、1px `border-l2` 虚线 dash 4/4、transparent 底、plus 图标 +「拖入插件」、不可聚焦/不可拖/不可点；**恒留**。
- **问题**：`PlaceholderBlock` 只在 `draft.length === 0` 渲染；加入插件或清空搜索后消失，网格失去对齐锚点。
- **改法**：`plan-page.ts` 移除 `draft.length === 0` 条件，画布恒渲染 1 个 `PlaceholderBlock`，排在最后一块之后；块本身不可聚焦、不可拖、不可点（组件现状已满足）。搜索过滤下占位块仍保留（视觉 §5.3 与空态口径一致）。
- **优先级**：P0。
- **改动面**：`plan-page.ts` 一处条件；`plan-canvas.ts` 组件不动。
- **回归风险**：低；布局占位变化需目检 1280 基准（本轮不做 <720）。
- **可验证断言**：`ui-render.test.mjs` / `plan-page.test.mjs` 静态渲染断言：草稿非空时 markup 仍含占位块文案「拖入插件」与 plus 图标。
- **回退**：revert 本 commit，条件还原。

### P0-6 确认幂等：相同请求体返回既有方案（H-07）

- **来源**：`conformance-host.md` §6 L156；`routes.ts:40-53`；`plan-store.ts:53-58`。
- **设计依据**：功能 §4.6 确认产出一条记录；重复提交不应追加第二条。
- **问题**：confirm 无请求体比对；双击/重试落多条记录，末条生效，revision 被无谓递增。
- **改法**：
  1. 新增纯函数 `planEquals(a: WorksetPlanData, b: WorksetPlanData): boolean`，比较 `environment.id`、`entries`（插件/实例/只读/提示）、`injectedTools`（集合与顺序无关）。
  2. `routes.ts` `confirmPlan`：deps 的 `Pick<PlanStore, ...>` 补 `read`；先 `store.read(String(session.id))`；若既有方案与派生后的待写方案 `planEquals`，直接返回既有方案，**不调用 `store.write`、不递增 revision**；否则按现状写出。
  3. 派生规则不变（`injectedTools` 缺省从 `entries.toolsFor` 派生），比对基于派生后的最终方案。
- **优先级**：P0。
- **改动面**：`routes.ts` + 纯函数；`plan-store.ts` 无新方法。
- **回归风险**：中低。需保证真正的修改（换实例/换插件/改提示）不被误判为相同。
- **可验证断言**：host 测试纯函数用例——环境/条目/工具集相同（顺序不同）判等；任一不同判不等；`confirmPlan` 二次相同输入只写一条、revision 不递增（用 fake store 计数 `write` 调用次数）。
- **回退**：revert 本 commit，幂等分支移除。

---

## 2. P1 —— 设计口径明确、本轮可补、可测

### P1-1 确认写模型可见 user/message 摘要（H-M1）

- **来源**：`conformance-host.md` §2 L86；功能 §4.6 第 2 样。
- **设计依据**：功能 §4.6：确认产出三样——记录、插件来源 `user/message` 摘要、提示词段。
- **问题**：确认后未写任何模型可见摘要消息；全仓无 `appendMessage`/`user/message` 写入。
- **改法**：
  1. 新增纯函数 `renderPlanSummary(plan: WorksetPlanData): string`：环境显示名、插件数、工具数、约束/提示条数；确定性渲染，进 host 单测。
  2. `routes.ts` confirm 路由：`store.write` 成功后，经**可选注入**的 agents 注册表取 live Agent：`agents.get(String(session.id))?.inbox.append('next-turn', createUserMessage({ content: [{ type: 'text', text: renderPlanSummary(plan) }], source: { kind: 'user' } }))`。
  3. 接缝走 `RouteDeps` 可选字段 `agents?`；整段 `try/catch` 包裹，取到 live handle 才写；**无 live handle 或注入缺失则降级跳过消息**，记录与提示段保留不变。不假设 `ctx.agents` 恒存在。
- **优先级**：P1。
- **改动面**：`prompt.ts`（或新 `summary.ts`）纯函数；`routes.ts` deps 与 handle；`index.ts` 可选解析。
- **回归风险**：中。摘要消息只进 next-turn 收件箱，不回写日志记录；inbox 不可用时降级路径不得阻断确认返回。
- **可验证断言**：host 测试——`renderPlanSummary` 文案含环境/插件数/工具数；注入 fake agents 注册表时 `append` 收到一条 `kind:'user'` 且文本含摘要；不注入时 `confirmPlan` 正常返回、不抛错。
- **回退**：revert 本 commit；摘要写入分支移除，confirm 回到只写记录。

### P1-2 预设页三栏栅格与间距落地（F-06 / F-07）

- **来源**：`conformance-frontend.md` §2 L69-70；`plan-page.ts:493-499`；`metrics.ts` 既有常量。
- **设计依据**：视觉 §4.2 预设页 `18fr 52fr 30fr`、栏间距 20px、主体 padding `0 24px 24px`；1280 基准 215/620/357。
- **问题**：现状 `215px 1fr 357px`、无 gap；`metrics.ts` 的 `planGrid/colGap/gutter` 常量已定义但页面未引用。
- **改法**：`plan-page.ts` 主体 grid 改引用 `METRICS.planGrid`（`18fr 52fr 30fr`）、`gap: METRICS.colGap`（20）、`padding: 0 METRICS.gutter METRICS.gutter`（24）。中栏由 `1fr` 落 52fr。不新增常量。
- **优先级**：P1。
- **改动面**：`plan-page.ts` 布局样式。
- **回归风险**：低；三栏比例与旧固定宽度不同，目检 1280。
- **可验证断言**：静态渲染断言容器 `gridTemplateColumns` 含 `18fr 52fr 30fr`、`gap` 为 20。
- **回退**：revert 本 commit，旧固定宽度还原。

### P1-3 记录页栅格间距与节奏落地（F-09）

- **来源**：`conformance-frontend.md` §2 L74；`record-page.ts:689,127,490`。
- **设计依据**：视觉 §4.2 记录页 `1fr 360px`、栏间距 20px、padding `20px 24px 24px`。
- **问题**：grid 无 gap；主体 padding 节奏未按设计声明。
- **改法**：`record-page.ts` 引用 `METRICS.recordGrid`（`1fr 360px`）、`gap: METRICS.colGap`；主体 padding `20px 24px 24px`。
- **优先级**：P1。
- **改动面**：`record-page.ts` 布局样式。
- **回归风险**：低。
- **可验证断言**：静态渲染断言记录页 grid `gap` 20、右栏宽 360px。
- **回退**：revert 本 commit。

### P1-4 圆角 token 补 sm，修复失效圆角（F-01 / F-03）

- **来源**：`conformance-frontend.md` §1 L48、L50；`theme.ts:59-62`；`plan-page.ts:272`。
- **设计依据**：视觉 §4.1 / §4.1 行 215：控件 `--dsw-radius-sm`(8)、卡片 `--dsw-radius-md`(12)、浮层 `--dsw-radius-lg`(16)。
- **问题**：`HOST_TOKEN` 未定义 `radiusSm`；`plan-page.ts:272` rev chip 引用 `var(--ws-radius-sm)`，token 未生成 → 圆角失效回 0。
- **改法**：`theme.ts` `HOST_TOKEN` 补 `radiusSm: '--dsw-radius-sm'`（只补本轮用到的 sm，不扩 xs/panel）；`plan-page.ts:272` 改用导出的 `token.radiusSm`；其余散落的 `--dsw-radius-md/lg` 直引统一到导出常量（沿用既有 `token` 引用方式，不改色值）。
- **优先级**：P1。
- **改动面**：`theme.ts` token 一项；`plan-page.ts` 等组件直引替换。
- **回归风险**：低；token 对象由 `HOST_TOKEN` 键派生，补键即生成对应 CSS 变量。
- **可验证断言**：静态渲染/类型检查断言 `token.radiusSm` 存在且值为 `--dsw-radius-sm`；markup 中 chip 圆角变量不再是未定义的 `--ws-radius-sm`。
- **回退**：revert 本 commit。

### P1-5 未接入行移除 `tabindex=-1`，仅 `aria-disabled`（F-10）

- **来源**：`conformance-frontend.md` §3 L94；`plan-canvas.ts:90`。
- **设计依据**：体验 §529：未接入行必须 `aria-disabled`，不得用 `tabindex=-1` 把键盘用户移出 Tab 序。
- **问题**：禁用分支同时设 `aria-disabled` 与 `tabIndex:-1`。
- **改法**：`plan-canvas.ts` `CatalogRow`：禁用时移除 `tabIndex:-1`（保留默认 Tab 序），只留 `aria-disabled: true`；点击/键盘激活在禁用态不触发动作（现状预览/选中逻辑已隔离）。
- **优先级**：P1。
- **改动面**：`plan-canvas.ts` 一个属性。
- **回归风险**：低；禁用行可聚焦但不可操作，符合规范。
- **可验证断言**：静态渲染断言禁用行 markup 含 `aria-disabled="true"`、不含 `tabindex="-1"`。
- **回退**：revert 本 commit。

### P1-6 选中态补底色第二通道（F-11）

- **来源**：`conformance-frontend.md` §3 L98；`plan-canvas.ts:265`。
- **设计依据**：落地 §1.4 三通道规则；视觉 §5.2 选中：描边 1px `label-primary` + 底 L1/L3；§5.3 层级表 L3 控件选中底。
- **问题**：目录行/方块选中仅描边，无底色第二通道。
- **改法**：`plan-canvas.ts` 选中态补选中底（复用既有派生选中底，如 `derived.blockFillSelected` 或 L3 表面变量），描边维持 1px `label-primary`；不新增色板。
- **优先级**：P1。
- **改动面**：`plan-canvas.ts` 选中分支样式。
- **回归风险**：低。
- **可验证断言**：静态渲染断言选中行/块背景色 token 与未选中不同；描边宽度维持 1px。
- **回退**：revert 本 commit。

### P1-7 confirmed 可编辑、dirty 进 revising（F-18，高争议，取舍见 §5 争议 8）

- **来源**：`conformance-frontend.md` §4 L119；`plan-page.ts:155,213`；`plan-selection.ts:45-47`。
- **设计依据**：落地 §5.4 状态机：`confirmed` 控件可编辑但值未变；`dirty → revising`；`revising` 主按钮「保存修订」；放弃修订回到既有确认；`archived` 全页只读。
- **问题**：`confirmed` 态 `frozen` 拦截全部写操作（add/remove/update/undo/reset），无法进入 `revising`。
- **改法**：
  1. 移除 add/remove/update/undo/reset 的 `frozen` 早退；`plan-selection.ts` `inspectorFrozen` 调整为只认 `preview !== null`（预览恒只读），selected 下不再随 confirmed 冻结。
  2. 派生页面状态：`committed`（无未改草稿）/ `revising`（草稿与 committed 不同）；`revising` 主按钮文案「保存修订」，复用既有 `submit`；「放弃修订」回到 committed。
  3. `archived` 本轮不实现（无后端归档信号，见 §4 M-01）；提示段/实例选择在 `revising` 下可改，确认后才生效。
- **优先级**：P1。
- **改动面**：`plan-page.ts` 状态派生与控件禁用分支；`plan-selection.ts` 纯函数补 `isDirty(draft, committed)`。
- **回归风险**：中。放开编辑后需保证 `preview` 仍恒只读；后端确认路径不变。
- **可验证断言**：纯函数 `isDirty` 单测：相同 false、不同 true；静态渲染断言 `revising` 主按钮文案「保存修订」、`preview` 下控件 `disabled`。
- **回退**：revert 本 commit，`frozen` 早退还原。

### P1-8 liveMode 补 interrupted 推导（F-23 / F-26）

- **来源**：`conformance-frontend.md` §5 L141、L148；`record-page.ts:299-303`；`live-bar.ts` 已支持五态。
- **设计依据**：体验 §6.4 常驻条状态机；组件 `LiveBarMode` 已含 `interrupted`。
- **问题**：页面只推导 `idle/running/has-blocked`；`interrupted`（步/调用中断、无结果）从不传入。`awaiting-approval` 无日志事件形状（B8），本轮降级。
- **改法**：`record-page.ts` 抽纯函数 `deriveLiveMode(round, approvals): LiveBarMode`：步/调用含 `interrupted` 且无 running → `interrupted`；有 running → `running`；有 blocked → `has-blocked`；否则 `idle`。`awaiting-approval` 分支保留在纯函数内但当前数据源为空，不触发。
- **优先级**：P1。
- **改动面**：`record-page.ts` 推导纯函数 + 接线。
- **回归风险**：中低；状态优先级沿用 `round.ts` 既有 running > has-failed > has-blocked > interrupted > done 口径。
- **可验证断言**：纯函数单测覆盖五态输入→输出；静态渲染 `LiveBar` 在 `interrupted` 下含「记录中断」文案。
- **回退**：revert 本 commit。

### P1-9 接播报节流 announcer（F-24）

- **来源**：`conformance-frontend.md` §5 L143；`live-bar.ts:33-50`；`record-page.ts:218,250-266,717`。
- **设计依据**：体验 §6.4：普通完成最多 5s 播报一次；失败/被拦下/审批/中断绕过节流立即播报。
- **问题**：`createAnnouncer` 节流纯函数已存在但页面未接线；普通完成不播报，拦下/中断无立即播报。
- **改法**：`record-page.ts` 用 `createAnnouncer()` 实例化；状态变化时 `announce(text, urgent)`：失败/拦下/中断/审批 `urgent=true`，普通完成 `urgent=false`；播报文本写入常驻条 sr-only 区域（`liveText` 通道现状已分离耗时数字）。
- **优先级**：P1。
- **改动面**：`record-page.ts` 接线；`live-bar.ts` 纯函数不动。
- **回归风险**：低。
- **可验证断言**：`createAnnouncer` 纯函数既有语义补单测——5s 内第二次普通播报被吞、`urgent` 立即通过；静态渲染断言常驻条 `role=status` 与 sr-only 播报文本在位。
- **回退**：revert 本 commit。

### P1-10 Edge 条数标注进步骤框 aria-describedby（F-29）

- **来源**：`conformance-frontend.md` §5 L169；`record-flow.ts:228,312-363`。
- **设计依据**：体验 §6.2：箭头 aria-hidden，但条数标注文本必须同时出现在步骤框 `aria-describedby`，否则读屏丢失「2 条失败结果」。
- **问题**：`StepNode` 的 `aria-describedby` 只挂 `statusDescId`；`Edge` 标注整体 `aria-hidden`。
- **改法**：`record-flow.ts` `StepNode` 接收 `edgeLabel`；新增 sr-only 标注 span（独立 id），文本=标注内容；`aria-describedby` 追加该 id。`Edge` 可见标注维持现状。
- **优先级**：P1。
- **改动面**：`record-flow.ts` 组件 props 与属性。
- **回归风险**：低。
- **可验证断言**：`ui-render.test.mjs` 静态渲染断言带 `edgeLabel` 的步骤框 `aria-describedby` 同时含状态 id 与标注 id，sr-only span 文本与可见标注一致。
- **回退**：revert 本 commit。

### P1-11 两页跳过链接（M-11，高争议，取舍见 §5 争议 9）

- **来源**：`conformance-frontend.md` §6 L180；`primitives.ts:202-212`（`srOnlyStyle` 未被使用）。
- **设计依据**：体验 §4.7：预设页「跳到画布」、记录页「跳到检查器」；仅键盘可见、Tab 序第 1 位。
- **问题**：两页均无跳过链接；`srOnlyStyle` 已定义未使用。
- **改法**：
  1. `plan-page.ts` 首节点放 `<a href="#ws-canvas" class="skip">跳到画布</a>`；`record-page.ts` 放 `<a href="#ws-inspector">跳到检查器</a>`。
  2. 链接用 `srOnlyStyle`，`:focus-visible` 时显示（复用焦点环口径）；目标容器补对应 `id`。
- **优先级**：P1。
- **改动面**：两页首节点 + 目标容器 id；样式复用既有 token。
- **回归风险**：低；跳过链接不在鼠标流可见。
- **可验证断言**：静态渲染断言两页 markup 首节点为跳过链接、href 正确、含 `srOnlyStyle`；目标 id 存在。
- **回退**：revert 本 commit。

### P1-12 标签条方向键切换与关联属性（M-13 / M-09）

- **来源**：`conformance-frontend.md` §5 L153、§6 L187；`record-inspector.ts:57-97,46,62,224`。
- **设计依据**：体验 §547：标签左右方向键 roving tabindex；**不自动激活**，Enter/Space 激活（请求头懒加载）；`aria-controls` / `tabpanel` / `aria-labelledby` 关联。
- **问题**：`TabBar` 无方向键；tab 无 `aria-controls`，面板无 `role=tabpanel` 与 `aria-labelledby`。
- **改法**：
  1. 抽纯函数 `navigateTab(tabs, active, key)`：ArrowRight/ArrowDown 下一、ArrowLeft/ArrowUp 上一、Home/End 首尾；roving tabindex。
  2. `TabBar` 接 `onKeyDown`，方向键只移动焦点不切激活；Enter/Space 才 `onChange`。
  3. 补 `aria-controls={panelId}`；面板 `role=tabpanel`、`aria-labelledby={tabId}`。
- **优先级**：P1。
- **改动面**：`record-inspector.ts` TabBar + 面板属性；纯函数可单测。
- **回归风险**：中低；方向键不自动激活，避免误触发请求头懒加载。
- **可验证断言**：纯函数 `navigateTab` 单测各按键与首尾边界；静态渲染断言 tab `aria-controls`、面板 `role=tabpanel`。
- **回退**：revert 本 commit。

### P1-13 错误码 chip 渲染与复制（M-10 / M-17）

- **来源**：`conformance-frontend.md` §5 L159、§7 L216；`record-flow.ts:33,76`；`record-inspector.ts`。
- **设计依据**：视觉 §2.4 / §5.17：被拦下带错误码 chip（`ENV_MISMATCH` / `INSTANCE_MISMATCH` / `INSTANCE_UNKNOWN` / `APPROVAL_DENIED`），11px mono，不占色位；体验 §6 错误码可复制。
- **问题**：`blockCode` 透传到 `CallPill` 但未渲染 chip，无复制入口。
- **改法**：
  1. `record-flow.ts` `CallPill`：`blockCode` 存在时渲染 chip（11px mono、空心描边、`label-primary`），`aria-label` 含错误码。
  2. `record-inspector.ts` `CallPanel`：chip 走既有 `CopyableRow` 同款复制按钮（1.2s 反馈），可复制错误码文本。
- **优先级**：P1。
- **改动面**：`record-flow.ts`、`record-inspector.ts`；复用既有复制交互。
- **回归风险**：低。
- **可验证断言**：静态渲染断言 blocked 调用 markup 含错误码文本与复制按钮 `aria-label`；成功/失败调用不渲染 chip。
- **回退**：revert 本 commit。

### P1-14 状态色不作文字色（F-04 / F-12 失效行）

- **来源**：`conformance-frontend.md` §1 L56、§3 L100；`plan-canvas.ts:314`、`controls.ts:388`、`param-block.ts:106`、`plan-inspector.ts:188`。
- **设计依据**：视觉 §2.6 禁用 11：任何状态色不作文字色（实测不达 4.5:1）；状态由圆点/描边/图标/线型承载，文字一律 `label-primary`。
- **问题**：四处把 `stateError`/`stateWarnLabel` 用于文字色。
- **改法**：四处文字色改 `token.textPrimary`；状态保留在描边/图标/圆点。实例失效第 2 行文案改「实例失效 · 重选」，文字 `label-primary`（圆点 6px `state-error` + 1px `state-error` 描边保留）。
- **优先级**：P1。
- **改动面**：四个组件样式/文案。
- **回归风险**：低。
- **可验证断言**：静态渲染断言这四处文案节点内联颜色为主文字 token，不含 `stateError`/`stateWarnLabel` 文字色。
- **回退**：revert 本 commit。

### P1-15 底栏 role=status 播报区（M-18）

- **来源**：`conformance-frontend.md` §7 L217；`plan-page.ts:447-474`。
- **设计依据**：体验 §6.4 操作结果读屏；§7.1 确认成功 `role=status` 即时播报。
- **问题**：底栏无独立 `role=status` 播报区，提示文案不进 live region。
- **改法**：`plan-page.ts` 底栏补 `role="status"`、`aria-live="polite"`、`aria-atomic="true"` 的 sr-only 播报区；notice/成功/失败文案写入该区域（失败用 `role=alert`，与 P0-4 一致）。
- **优先级**：P1。
- **改动面**：`plan-page.ts` 底栏结构。
- **回归风险**：低。
- **可验证断言**：静态渲染断言底栏含 `role="status"` 区域；成功/失败文案出现在该区域。
- **回退**：revert 本 commit。

### P1-16 目录空态文案/副文案/动作（F-35）

- **来源**：`conformance-frontend.md` §8 L228；`plan-page.ts:484-488`。
- **设计依据**：体验 §7.1「没有可用的插件」+ 副「插件需注册工作集条目才会出现在这里」；画布仍显示占位块（与 P0-5 一致）。
- **问题**：空态主/副文案与动作不符；占位块在空态消失。
- **改法**：`plan-page.ts` 空态主文案改「没有可用的插件」、副文案改「插件需注册工作集条目才会出现在这里」；占位块恒留（P0-5）。无「去预设」等动作（目录页本身即预设页）。
- **优先级**：P1。
- **改动面**：`plan-page.ts` 空态分支文案。
- **回归风险**：低。
- **可验证断言**：静态渲染空态 markup 含两句设计文案。
- **回退**：revert 本 commit。

### P1-17 记录页「无已确认方案」分支（M-21）

- **来源**：`conformance-frontend.md` §8 L233；`record-page.ts:428-437`。
- **设计依据**：体验 §7.1「本会话还没有确认过工作集」+ 动作「去预设」。
- **问题**：记录页只处理「本轮无调用」，无「方案不存在」独立分支；当前也未取 `/state`。
- **改法**：
  1. `record-page.ts` 并行取 `/plugins/workset/state`（既有 GET 路由，返回 `plan ?? null`）；`plan === null` 且本轮无调用 → 渲染「本会话还没有确认过工作集」+「去预设」动作（切到预设页，复用既有页面切换接缝）。
  2. 纯函数 `recordEmptyKind(plan, round): 'no-plan' | 'no-call' | 'none'` 派生分支，可单测。
- **优先级**：P1。
- **改动面**：`record-page.ts` 取数 + 空态分支；不改 host 路由。
- **回归风险**：中低；`/state` 失败时按既有取数失败口径处理，不阻断记录视图。
- **可验证断言**：纯函数 `recordEmptyKind` 三分支单测；静态渲染断言 `no-plan` 分支含设计文案与「去预设」。
- **回退**：revert 本 commit。

### P1-18 禁用态剔除加载透明度叠加（F-05）

- **来源**：`conformance-frontend.md` §1 L58；`controls.ts:134`。
- **设计依据**：视觉 §2.6 禁用 8：禁用态不用 opacity；禁用一律 L2 底 + `label-secondary` 文字。
- **问题**：`loadingStyle` 叠加 `opacity:0.6`，禁用/加载重叠时透明度仍生效。
- **改法**：`controls.ts` `Button`：禁用分支不 spread `loadingStyle`（透明度只用于加载态）；禁用底/文字走既有禁用口径。
- **优先级**：P1。
- **改动面**：`controls.ts` 按钮样式分支。
- **回归风险**：低。
- **可验证断言**：静态渲染断言禁用按钮内联样式无 `opacity`；加载按钮维持既有透明度。
- **回退**：revert 本 commit。

---

## 3. P2 —— 次要规格 / 增强（本轮可做，价值不阻断）

> 每条仍带：编号、来源、设计依据、问题、改法（文件/组件）、改动面、回归风险、可验证断言、回退。优先级均为 P2。

| 编号 | 来源 / 设计依据 | 问题与改法 | 改动面 · 风险 | 可验证断言 · 回退 |
| --- | --- | --- | --- | --- |
| P2-1（F-32） | controls.ts:313-317；体验 §534 优先原生 `<select>`；自定义双段渲染才用 combobox + `aria-activedescendant` | Select 无方向键导航、无 activedescendant、无 Tab trap。改：抽纯函数 `navigateOption(options, active, key)`（ArrowUp/Down/Home/End）；接 `onKeyDown` + `aria-activedescendant`；**Tab trap 延后**（需焦点管理、无 jsdom 不可测）；保留现有自定义双段渲染 | controls.ts 纯函数 + 接线；低风险 | `navigateOption` 纯函数单测；静态渲染断言 `aria-activedescendant` 在位；revert 即还原 |
| P2-2（M-08） | record-inspector.ts:57-97；视觉 §5 标签计数 | 标签无计数后缀。改：按参数/声明/请求头条目数渲染「声明 12」样式后缀（计数来自当前面板数据） | record-inspector.ts；低风险 | 静态渲染断言标签含计数；revert 还原 |
| P2-3（F-27 / F-39） | record-inspector.ts:105-107；param-block.ts:90 已有 Skeleton 先例 | 请求头加载态是文本「正在取请求头…」，未用骨架。改：`HeaderPanel` loading 分支换 `Skeleton` 三行 + `aria-busy` | record-inspector.ts；低风险 | 静态渲染断言 loading 分支含 Skeleton 行与 `aria-busy`；revert 还原 |
| P2-4（F-08） | plan-page.ts:454-455；视觉 §4.2 底栏左右 24px | 底栏 padding `0 16px`。改：改 `0 24px`，复用 `METRICS.gutter` | plan-page.ts；低风险 | 静态渲染断言 padding 24；revert 还原 |
| P2-5（F-25） | record-timeline.ts:379-473；metrics.ts:132 `LANE_MAX_ROWS=6` | 泳道未做 6 行截断，>6 行高累加可纵向滚动。改：抽纯函数 `sliceLanes(rows, max)`；`LaneView` 截断至 6 行，超出给折叠/提示口径（与设计恒定 ≤6 一致） | record-timeline.ts 纯函数 + 接线；中低风险 | `sliceLanes` 单测；静态渲染断言行数 ≤6；revert 还原 |
| P2-6（F-33） | record-timeline.ts:387,411,341,158；体验 §7 表格语义 | 泳道块为 `button` 非 `gridcell`；表无 `aria-colcount`。改：表补 `aria-colcount`；块在表格语义内补 `role=gridcell` 关联（保留按钮激活行为） | record-timeline.ts；中低风险 | 静态渲染断言 `aria-colcount` 与 `gridcell`；revert 还原 |
| P2-7（M-02） | plan-canvas.ts:173-185；plan-page.ts:348-357；功能 §3 搜索命中工具 | `matchedTools` 子组件存在但 `PlanPage` 构造 `CatalogRow` 未传，命中工具名列表永不渲染。改：抽纯函数 `matchTools(entry, query)`，页面把命中工具名传入 `matchedTools` | plan-page.ts + plan-canvas.ts；低风险 | `matchTools` 单测；静态渲染断言命中工具名在位；revert 还原 |
| P2-8（F-38） | record-inspector.ts:232；体验 §7.1 「该步没有工具声明」 | 声明空态文案口径不同。改：文案改「该步没有工具声明」 | record-inspector.ts；低风险 | 静态渲染断言文案；revert 还原 |
| P2-9（F-34） | plan-inspector.ts:179-181；体验 §6.4 阈值播报 | 提示字数 `aria-live` 常驻、逐字播报。改：跨 180/200 阈值才写 live region 文本；计数数字走非 live 节点 | plan-inspector.ts；低风险 | 静态渲染断言阈值外 live 区域为空；revert 还原 |
| P2-10（F-28 / M-03） | plan-page.ts:324-342；视觉 §5.19 搜索框 | 搜索框无左 search 图标、无清除按钮。改：补左 `search` 图标；有输入时出 `×` 清除按钮（清空 query） | plan-page.ts；低风险 | 静态渲染断言图标与清除按钮；revert 还原 |
| P2-11（F-30 / F-17） | plan-page.ts:269-278；视觉 §5.2 / §4.1 chip 规格 | rev chip 描边/padding/圆角/高度不符。改：0.5px 描边、`padding 2px 8px`、高 20px、圆角 `radiusSm`；修订号 11px mono | plan-page.ts；低风险 | 静态渲染断言 chip 高度/圆角；revert 还原 |
| P2-12（F-36） | plan-page.ts:346；体验 §7.1 「没有匹配「<关键词>」的插件或工具」+「清除搜索」 | 搜索无结果无关键词回显、无清除按钮。改：文案回显关键词；补「清除搜索」动作（随 P2-10） | plan-page.ts；低风险 | 静态渲染断言关键词与清除动作；revert 还原 |
| P2-13（F-37） | record-page.ts:432；体验 §7.1 「第 3 轮没有工具调用」+ 切轮次 | 本轮无调用文案轮次指代与动作不符。改：文案带当前轮次；动作切轮次（复用既有轮次切换接缝） | record-page.ts；低风险 | 纯函数文案单测；静态渲染断言；revert 还原 |
| P2-14（F-40） | plan-page.ts:480-481；体验 §7.1 失败可重试 | 取数失败仅文案，无重试动作。改：失败分支补「重试」按钮，重新触发既有取数 | plan-page.ts；低风险 | 静态渲染断言重试按钮；revert 还原 |
| P2-15（M-01 / M-20 / F-30） | plan-page.ts:344-358；视觉 §5 分区标题；体验 §4.2 Tab 锚点 | 目录无分组标题节点；`GROUP_LABEL` 未在页面使用；分组标题不可聚焦、长列表无锚点跳转。改：分组标题 `h2` + `aria-labelledby`，标题文本取 `GROUP_LABEL`，标题节点可聚焦作为长列表锚点 | plan-page.ts；低风险 | 静态渲染断言 `h2` 分组标题与关联 `aria-labelledby`；revert 还原 |
| P2-16（M-05） | plan-page.ts:382-384；plan-canvas.ts:98-102；落地 §2.1 | 无拖出画布移除路径。改：拖出画布落点移除条目（拖拽事件无 jsdom 不可测，只抽 `removeEntry(draft, plugin)` 纯函数并接线） | plan-selection.ts + plan-canvas.ts；中低风险 | `removeEntry` 纯函数单测；revert 还原 |
| P2-17（M-06） | plan-page.ts:447-474；体验 §5 阻断原因列表 | 底栏无阻断原因列表、无可点击定位项。改：本轮只出占位列表结构；失效/不一致数据源接入后再补点击定位（依赖 B6/M-19） | plan-page.ts；低风险 | 静态渲染断言列表占位；revert 还原 |
| P2-18（M-12 / F-31） | plan-canvas.ts:254-256；record-page.ts:395-411；体验 §4.2/§4.3 方向键 | 方块间无方向键移动、Home/End；步骤内胶囊间无独立方向键导航。改：抽纯函数 `navigateCatalog(rows, active, key)` 与 `navigatePills(pills, active, key)`；接线方向键（不自动加入/选中口径不变） | plan-canvas.ts / record-page.ts 纯函数 + 接线；中低风险 | 两个导航纯函数单测；revert 还原 |
| P2-19（M-14 / M-15 / M-16） | 体验 §6 快捷键 | 无 Ctrl/Cmd+Z 撤销、Ctrl/Cmd+C 复制、`/` 聚焦搜索、`1/2` 切视图。改：先抽纯函数快捷键判定 `matchShortcut(event, map)`；DOM 接线延后到可测环境 | 新纯函数模块；低风险 | 快捷键判定纯函数单测；revert 还原 |
| P2-20（M-22） | record-timeline.ts:379-473；体验 §7 空态 | 泳道空屏无空态文案。改：`rows` 为空时渲染泳道空态提示 | record-timeline.ts；低风险 | 静态渲染断言空态文案；revert 还原 |
| P2-21（M-07） | plan-page.ts:296-306；功能 §3 环境口径 | 环境选择器下方无常驻副文案「全页唯一。切换后已选实例会重新校验。」。改：补常驻副文案；统计 tooltip 依赖数据源，本轮不补 | plan-page.ts；低风险 | 静态渲染断言副文案；revert 还原 |
| P2-22（F-15 / F-16） | plan-canvas.ts:467-476,489,546；视觉 §5.4 缩放控件 | `onPan` 空函数、平移不可用；缩放控件位置/圆角不符。改：位置与圆角按静态规格修正；平移手感属 B7 验收，本轮不实现拖拽位移 | plan-canvas.ts；低风险 | 静态渲染断言控件位置/圆角；revert 还原 |
| P2-23（F-28） | record-inspector.ts:172-181；功能 §5.4 步骤级输入三类条目 | 步骤级「输入」仅逐调用参数块，缺上一步结果条数、本步用户消息、注入集变化。改：结果条数可从上一步结果派生，本轮先补该条目；用户消息/注入集变化依赖会话日志投影，数据形状未核实前不渲染占位之外的条目 | record-inspector.ts；中低风险 | 纯函数 `resultCount(prevStep)` 单测；静态渲染结果条数条目；revert 还原 |

---

## 4. 明确不做（blocked / deferred / 边界说明）

### 4.1 Blocked —— 依赖宿主服务、对方包或事件通道，本轮只给缺口与降级口径

| 编号 | 缺口 | 现状与约束 | 降级后可验证口径 | 待接入建议（不改对方包） |
| --- | --- | --- | --- | --- |
| H-05 / B4（D4） | 六件平行插件正式注册 `ctx.worksetEntries.register` | 客户端 confirm 恒发 `injectedTools: []`；host `toolsFor` 只查 `WorksetEntries` 注册表；六件（dsh-database / dsh-remote-exec / dsh-code-search / dsh-tool-search / dsh-api-workbench / dsh-visualization）均未注册 → 派生集空、guard `includes` 恒假、近乎空转 | 测试断言：注册表为空时 guard 对未注入工具返回 `undefined`（不回归误杀）；目录自动发现仍走 `discoverGroups(toolNames())` 兜底 | 待六件插件在声明里补 `worksetEntries.register`（插件/分组/工具/实例参数/校验）；本包不改对方包 |
| H-M2（争议 1） | readOnly 进执行期核对 | 契约 §4 三层无只读层；声明 schema 无读写工具分类；D4 注册表为空。按名前缀启发式会误杀只读查询 | 只读口径仅经提示段告知；测试断言只读条目工具过环境/实例核对后 guard 返回 `undefined`，锁不回归 | 待平行插件在声明里补读写工具清单后，再加 `READ_ONLY` 核对层 |
| H-M3 / B8 | 实例/环境不一致转审批 `ask` 分支 | guard 返回类型只允许 `string | ToolGuardDenial | undefined`，不能产出 `{kind:'ask'}`；转审批只能靠 `tools/pre-execute` 返回 `{kind:'ask'}`，本插件未注册 pre-execute | 不一致/未声明按契约拒绝（带 denial code）；视图区分「被拦下」与工具自报错 | 待宿主提供 pre-execute 审批接缝或 guard 返回类型扩展 ask 通道后再接 |
| H-M4 / B3 | 注册/注销发 `tools/change` 事件 | 客户端无事件订阅口（D2），现为 500ms 轮询；`tools/result` / `tools/change` / `environments/change` 均无通道 | 目录/工具集随轮询刷新；测试不依赖事件时序 | 待宿主开放事件订阅通道 |
| B1 | 真实 HTTP 状态码 / 认证 / 信封 / guard 真拦截 / 提示段真进 request/header | 不装包、不启 Harness 无法端到端验证；当前为接缝与口径实现 | host 单测覆盖 guard/路由纯逻辑；真拦截与提示段入 request 留装机验收 | 装机后按 B1 清单实测 |
| B2（D5） | 环境枚举下拉与可达性置灰 | 无 environments 服务包；环境固定 `local` | 实例选项/不可达置灰为空态占位，不报错 | 待 environments 服务包落地 |
| B5 | unlogged 桥接调用识别 | 桥接调用经 `ctx.tools.execute` 不带 log，日志无痕迹 | 未落盘调用按 `unlogged` 空心虚线展示，不虚构结果 | 待宿主桥侧补 plugin 记录 |
| B6（D6） | `validate(id)` HTTP 出口与实例失效红点 | validate 仅内存态，无实例注册表 HTTP 出口 | 失效红点/重选文案为占位；不发远程校验 | 待实例注册表出口落地 |
| B7 | 压测 / 帧时间 / 内存 / 焦点恢复 / 滚动手感 / 主题切换 | 属装机验收，`npm run check` 不覆盖 | 本轮只保证静态规格与纯函数口径 | 装机后专项验收 |
| B8 | 审批等待段数据形态 | 日志无审批事件形状，`approvals: []` 空态；`awaiting-approval` 不触发（见 P1-8 降级） | 纯函数保留 `awaiting-approval` 分支，数据源为空不进入 | 待审批事件形状定形 |
| F-13 / F-20 / M-19 / M-24 | 实例失效、提示未生效、敏感标志、确认按钮置灰的数据源 | 出口在位，数据未接入；`instanceInvalid`/`hintIneffective` 硬编码 false | 测试不构造失效态；UI 分支预留 | 待 B6/B2 数据源接入 |
| F-22 | 目录按最近使用 → 已加入 → 分组序排序 | 无最近使用数据源 | 维持当前分组序 | 待使用记录落地 |
| M-04 | archived 第四态 | 后端无归档信号；归档方案打开仍可编辑属 Phase 2/3 | 本轮不实现 archived 全页只读；`confirmed/revising` 按 P1-7 | 待归档信号与持久化修订态就位 |

### 4.2 Deferred —— 本轮不做

- **H-01**：`rounds` 无 `before/limit` 分页（`round.ts:267-289`；`routes.ts:115-117`）。当前内存日志单会话轮次有限，暂不分页；待轮次规模上来再按设计 §5.5 按页加载。
- **H-08**：无写锁/CAS。Node 单线程串行 authorize/handle，并发重入读到同一旧修订号的窗口极低；本轮不加锁，不防护跨进程/崩溃重放。文档化该窗口即可。
- **H-02 边界**：记录写失败 host 不捕获异常上浮 500；「回滚未确认态」属客户端页面态职责（归 P0-4）。host 侧 `append` 失败不产生半成品日志记录，不提供回滚接口。
- **F-02 命名冲突**：落地 §3.1 `--dsw-border-radius-*` 与视觉 §4.1 `--dsw-radius-*` 冲突；按比对表 §10.2 裁决以视觉 §4.1 命名为准，本项为文档口径，不改代码方向。
- **移动端 `<720px`**：移动顶栏/统计行、目录行高把手、检查器浮层、常驻条、步骤条、纵向列表、分段 100% 宽，全部 deferred。
- **拖拽键盘等价物**：待主理人裁决；本轮记已知偏差，不补键盘加入路径（点击加入裁决不回退）。

---

## 5. 高争议项取舍表

| # | 争议项 | 本方案取舍 | 被否决的替代 | 裁决依据 |
| --- | --- | --- | --- | --- |
| 1 | readOnly 是否进执行期 guard（H-M2） | **本轮不强制**。只读仅经提示段告知；待声明补读写工具清单后再加 `READ_ONLY` 层 | 按功能 §4.4 在 guard 内加只读层，按名前缀匹配写工具 | 契约 §4 三层无只读层；schema 无读写分类；D4 注册表为空，启发式会误杀只读查询。降级口径可测：只读条目过环境/实例核对后 guard 放行 |
| 2 | INSTANCE_UNKNOWN 维持拒绝还是改提示（H-04） | **维持契约拒绝**，denial code `INSTANCE_UNKNOWN`；reason 已表述「未声明、按未确认处理」，视图展示「未声明」而非红色被拦下 | 缺字段放行 + 提示段追加未声明清单 | guard 返回类型无提示通道；`host-contract.md` §4 守卫表把「未声明」映射为 `INSTANCE_UNKNOWN` 拒绝码。功能 §6.4 第 3 层「提示而非拒绝」所需通道本轮不存在，记为降级缺口 |
| 3 | confirm 是否写 user/message 摘要（H-M1） | **做**。纯函数 `renderPlanSummary`；经可选注入 agents 注册表取 live Agent，`inbox.append('next-turn', createUserMessage(...))`；无 live handle 降级跳过，记录+提示段保留 | 不写摘要，只留记录与提示段 | 功能 §4.6 第 2 样明确要求；接缝已核实：`AgentRegistry` 服务名 `agents`，`Inbox.append('next-turn' \| 'next-step', UserMessage)`；`createUserMessage` 自动生成 id。整段 try/catch，不假设 `ctx.agents` 恒存在 |
| 4 | 幂等与并发（H-07 / H-08） | **幂等做**：相同请求体返回既有方案、不写第二条、不递增 revision；**并发不加锁/CAS** | 加分布式锁或 CAS 防并发重入 | 幂等是功能 §4.6 记录口径，纯函数可测；Node 单线程串行下并发窗口极低，加锁引入新抽象层，违反最小改动。跨进程/崩溃重放不在本轮防护 |
| 5 | revision 取值口径（H-03） | **按契约取最大值**；并列取最新 seq | 维持日志尾部最新合法记录 | `host-contract.md` §1 行 8 明确「修订号最大的那条生效」；尾部口径在乱序/重放下会取老方案 |
| 6 | 三栏栅格用 fr 还是固定 px（F-06） | **按设计 `18fr 52fr 30fr`**、gap 20、padding 0 24 24，复用 metrics 既有常量 | 维持 `215px 1fr 357px` 固定宽度 | 视觉 §4.2 栅格与 1280 基准 215/620/357；常量已定义未引用，属接线补齐 |
| 7 | 圆角 token 命名与引用（F-01/F-03） | **补 `radiusSm`（`--dsw-radius-sm`）**；散落 `--dsw-radius-md/lg` 直引统一到导出常量；修 plan-page:272 失效圆角 | 按落地 §3.1 改 `--dsw-border-radius-*` 命名 | 比对表 §10.2 裁决以视觉 §4.1 为准；只补本轮用到的 sm，不扩 xs/panel |
| 8 | confirmed 是否放开编辑进 revising（F-18） | **倾向放开**：移除写操作 frozen 早退；`dirty → revising`，主按钮「保存修订」，放弃修订回 committed；preview 恒只读；archived 不实现 | 保持 confirmed 全冻结，等后端修订态就位 | 落地 §5.4 状态机原文：confirmed 控件可编辑、dirty 进 revising；后端确认路径不变（revision 仍递增）。此项最可能被另一方案否决，见 §0.3 |
| 9 | 跳过链接与下拉键盘（M-11 / F-32） | **跳过链接做**（静态 markup 可测）；下拉抽 `navigateOption` 纯函数 + `aria-activedescendant`；**Tab trap 延后**；保留自定义双段渲染 | 下拉整体换原生 `<select>`；或本轮实现完整焦点 trap | 体验 §534 优先原生，但当前双段渲染为既有实现；trap 需焦点管理、无 jsdom 不可测，延后。跳过链接是 §4.7 硬规则，纯静态可测 |

---

## 6. 实施顺序（逐 commit，每步 `npm run check` 全绿）

> 每步独立可回退；commit message 用中文。每步完成后执行 `cd G:\ai\DSH\dsh-workset; npm run check`，必须 typecheck 通过、`node --test` 全绿、build 成功、末尾 `DSH spec conformance OK`。

### C1 Host 契约正确性（P0-1、P0-2）
- 改动：`plan-store.ts` `latestPlan` 取 revision 最大值；`round.ts` 截断不越界（抽 `truncateArgs`）。
- 新增测试：revision 最大值/并列 seq 用例；截断长度断言。
- 断言：既有 18 条 host 断言不回归；新用例全绿。
- commit message：`fix(workset): 修订号取最大值并修正参数截断越界`。
- 回退：revert C1。

### C2 Host 幂等与摘要（P0-6、P1-1）
- 改动：`planEquals` 纯函数 + confirm 幂等比对；`renderPlanSummary` + 可选 agents 注入摘要消息。
- 新增测试：判等/幂等不重复写；摘要渲染；fake agents 收到消息；不注入不抛错。
- commit message：`feat(workset): 确认幂等比对并追加模型可见摘要`。
- 回退：revert C2。

### C3 提交闭环与播报（P0-3、P0-4、P1-15）
- 改动：历史栈进 state；submit catch/回滚/失败播报/成功文案；底栏 `role=status` 区；`confirmOutcome` 纯函数。
- 新增测试：`canUndo`、`confirmOutcome` 分支；静态渲染成功/失败文案与 status 区。
- commit message：`fix(plan): 提交失败回滚草稿并补齐撤销态与播报区`。
- 回退：revert C3。

### C4 布局与 token（P1-2、P1-3、P1-4、P2-4、P2-11）
- 改动：两页栅格/gap/padding；radius token 补 sm；底栏 padding；rev chip 规格。
- 新增测试：栅格/gap/圆角静态断言。
- commit message：`style(plan): 按视觉规范落地栅格间距与圆角 token`。
- 回退：revert C4。

### C5 视觉通道与空态（P1-6、P1-14、P1-18、P1-16、P1-17、P2-8）
- 改动：选中底第二通道；状态色去文字色；禁用去透明度；目录/记录空态文案与 no-plan 分支。
- 新增测试：选中底、文字 token、空态三分支纯函数与静态断言。
- commit message：`fix(ui): 补齐选中第二通道、状态色口径与空态文案`。
- 回退：revert C5。

### C6 无障碍硬规则（P1-5、P1-10、P1-11、P1-12、P2-1）
- 改动：移除 `tabindex=-1`；Edge 标注进 describedby；跳过链接；TabBar 方向键 + 关联属性；下拉导航纯函数 + activedescendant。
- 新增测试：`navigateTab`、`navigateOption` 纯函数；静态渲染跳过链接/aria-controls/describedby/activedescendant。
- commit message：`a11y(ui): 补齐跳过链接、方向键导航与无障碍关联属性`。
- 回退：revert C6。

### C7 记录视图（P1-7、P1-8、P1-9、P1-13、P2-3、P2-2、P2-5、P2-6）
- 改动：confirmed→revising 状态机；interrupted 推导；announcer 接线；错误码 chip；请求头骨架；标签计数；泳道截断；表格语义。
- 新增测试：`isDirty`、`deriveLiveMode`、`sliceLanes`；announcer 节流；chip/骨架/计数静态断言。
- commit message：`feat(record): 落地修订态、中断态播报、错误码 chip 与泳道截断`。
- 回退：revert C7。

### C8 次要增强收尾（P2-7 ~ P2-22）
- 改动：matchedTools、搜索图标/清除、搜索无结果、轮次空态文案、重试、分组标题、拖出移除纯函数、方块/胶囊导航纯函数、快捷键判定纯函数、泳道空态、环境副文案、缩放控件位置、步骤结果条数条目。
- 新增测试：各纯函数单测 + 对应静态断言。
- commit message：`chore(ui): 补齐次要搜索、分组、空态与快捷键判定纯函数`。
- 回退：revert C8。

> 顺序原则：先 host 契约与闭环（C1–C3），再布局/视觉（C4–C5），后无障碍与记录视图（C6–C7），次要增强最后（C8）。每步只动本 commit 声明的文件，避免跨模块混杂导致回退粒度过大。

---

## 7. 风险与回退

- **回退粒度**：每条改动对应独立 commit，回退 = `git revert <commit>`；不做跨 commit 的整体回退。
- **host 写入路径**：C1/C2 只动读取口径、幂等比对与可选摘要写入；`appendPluginRecord` 调用方式不变。摘要消息写入有 try/catch，失败不影响确认返回。
- **客户端状态机**：P1-7 放开编辑是本轮最高风险项；`preview` 恒只读分支必须保留，`revising` 派生由纯函数 `isDirty` 保证，不依赖 ref。若回退，frozen 早退还原即可恢复旧行为。
- **数据源缺口**：所有 blocked 项在 UI 上为空态/占位，不发未实现的远程调用；测试不构造未接入的失效/审批/环境数据。
- **测试红线**：不改 `test/host.test.mjs` 既有断言语义；新功能只新增用例。无 jsdom，DOM 交互一律先抽纯函数再测渲染属性。
- **未覆盖项**：实机拦截、请求头真入 request、压测、手感、主题切换、<720 布局，均不在 `npm run check` 覆盖内，留装机验收。

## 8. 工作量估算

| 阶段 | commit | 内容 | 估算（人日） |
| --- | --- | --- | --- |
| Host 契约 | C1 | revision 最大值 + 截断越界 | 0.5 |
| Host 幂等/摘要 | C2 | 幂等比对 + 摘要接缝（可选注入降级） | 1.0 |
| 提交闭环 | C3 | 历史 state、失败回滚、播报区 | 1.0 |
| 布局 token | C4 | 栅格/gap/padding/圆角/chip | 0.75 |
| 视觉空态 | C5 | 选中底、状态色、空态分支 | 1.0 |
| 无障碍 | C6 | 跳过链接、方向键、关联属性、下拉导航 | 1.25 |
| 记录视图 | C7 | 修订态、中断、announcer、chip、泳道截断 | 1.5 |
| 次要增强 | C8 | 搜索/分组/空态/快捷键纯函数等 | 1.0 |
| **合计** | | | **约 8.0 人日**（不含 blocked/deferred；不含装机验收与实机联调） |
