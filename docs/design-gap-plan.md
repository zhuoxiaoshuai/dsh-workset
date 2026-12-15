# 工作集插件符合性改造 · 合稿（R-01 … R-10）

> 基线：HEAD 含 commit `fedf866`，33 个既有测试全绿（host 18、plan-selection 5、plan-page 3、ui-render 6、client 1）。
> `npm run check` = `typecheck` + `node --test test/*.test.mjs` + `build`，末尾打印 `DSH spec conformance OK`。
> 本文件由 `plan-option-1.md`（方案一，P0 6 / P1 18 / P2 23）与 `plan-option-2.md`（方案二，P1 12 / P2 17）合并裁决而成；裁决口径以协调方 C1–C10 为准，本文不重新裁决。
> 测试形态约束：客户端无 jsdom，测试只有 `renderToStaticMarkup` 静态渲染 + 纯函数单测；依赖 DOM 事件的交互先抽成纯函数才可测。
> 红线：不改 `test/host.test.mjs` 既有断言语义，只新增用例；不改六个平行插件包；本轮不装包、不启 Harness、不跑端到端。

## 0. 编号与归类口径

- 必做集统一编号 `R-01 … R-10`，与裁决 C1 … C10 一一对应，一项一个 commit。
- 每个条目归三类之一：**必做**（R-xx）、**明确不做**（§3，编号 D-xx）、**被否决/降级**（§2，归入 backlog 或 blocked）。
- 比对表引用：`conformance-frontend.md` 记为 FE §节 L行号；`conformance-host.md` 记为 HOST §节 L行号。
- 设计文档简写：视觉 = `插件工作集-视觉规范-2026-12-06.md`；体验 = `插件工作集-体验规范-2026-12-06.md`；落地 = `插件工作集-前端落地方案-2026-12-06.md`；功能 = `插件工作集-功能设计-2026-12-06.md`；契约 = `docs/host-contract.md`。

---

## 1. 必做集（R-01 … R-10）

### R-01（C1）颜色与 token：补 radiusSm，四处状态色退出文字色

- **合并来源**：方案一 P1-4（F-01 / F-03）、P1-14（F-04 / F-12 失效行）；方案二 J-01、J-02。
- **设计依据**：视觉 §4.1（控件 `--dsw-radius-sm`(8)、卡片 md(12)、浮层 lg(16)；`workset-design-verify/host-base.css:19` 已核实 `--dsw-radius-sm: 8px` 存在）；视觉 §2.6 禁用 11（状态色不得作文字色，文字一律 `label-primary` / `label-secondary`；状态由圆点 / 描边 / 图标 / 线型承载）；FE §1 L48、L50、L56。
- **问题一句话**：`HOST_TOKEN` 未挂 `radiusSm`，`plan-page.ts:272` rev chip 引用的 `var(--ws-radius-sm)` 无定义，圆角回退为 0；另有四处把 `stateError` 当文字色，浅底下不达 4.5:1。
- **改法（文件 + 函数粒度）**：
  1. `src/client/ui/theme.ts` `HOST_TOKEN` 补一行 `radiusSm: '--dsw-radius-sm'`；`cssVar` / `hostDeclarations` / `token` 由映射表自动派生，不改其他函数；`xs` / `panel` 两档本轮不挂（无组件引用）。
  2. `src/client/plan-page.ts:272` rev chip 圆角改引用导出的 `token.radiusSm`，移除未定义的 `var(--ws-radius-sm)` 直写。
  3. 四处文字色收敛：
     - `src/client/ui/plan-canvas.ts:314` 失效目录行第二行：去掉 `style: { color: token.stateError }`，走 Text 默认 `textPrimary` / `textSecondary`；左侧 6px 圆点（:288 `background: token.stateError`）与 1px `stateError` 描边（:224）保留。
     - `src/client/ui/controls.ts:388` Select 错误文案：Text 去掉 `stateError` 文字色；描边与 `role="alert"` 保留。
     - `src/client/ui/param-block.ts:106` 解析失败文案：去掉 `stateError` 文字色。
     - `src/client/ui/plan-inspector.ts:188` 超限计数：`overLimit` 计数文字改 `token.textPrimary`，警示由 :163 的 `stateError` 描边承载；`nearLimit` 的 `stateWarnLabel` 保留（它是独立 label token，非状态主色）。
- **改动面**：`theme.ts` 1 行映射；`plan-page.ts` 1 行；上述四个组件各 1 行样式；无函数签名变化。
- **回归风险**：低。既有 `ui-render.test.mjs` 无颜色断言；`plan-page.test.mjs` 骨架断言不查 chip 圆角；只收敛样式，不删节点、不改角色与文案原文。
- **可验证断言**：
  - 新测试 `themeVars exposes radiusSm mapped to host token`：`themeVars(false)` 与 `themeVars(true)` 输出均含 `--ws-radius-sm: var(--dsw-radius-sm)`；`token.radiusSm === 'var(--ws-radius-sm)'`。
  - 新测试 `error copy does not use state-error as text color`：分别渲染失效目录行、错误态 Select、解析失败 ParamBlock、超限计数节点，序列化标记的文字节点不含 `color: var(--ws-state-error)`；错误文案原文仍在（「实例失效 · 重选」/ Select `errorText` /「无法解析为 JSON，显示原文」/ 超限计数）。
  - 源码核对：上述四处不再出现 `color: token.stateError` 的文字色赋值。
- **回退**：单 commit `git revert`；映射行与四处样式还原，无持久状态、无数据迁移。

### R-02（C2）预设页栅格：主体 24px 内边距 + 20px 栏间距，列宽保持固定像素

- **合并来源**：方案一 P1-2（F-06 / F-07）；方案二 J-11（预设页部分）。
- **设计依据**：视觉 §4.2（L236：`gap: 20px`；1280 下内容宽 1232，扣 2×20 间距 → 215 / 620 / 357px；主体 `padding 0 24px 24px`）；FE §2 L69、L70；`metrics.ts:22-26` 的 `gutter` / `colGap` 常量已定义但页面未引用。
- **问题一句话**：预设页 grid 未声明栏间距，主体层未声明 24px 节奏；中栏 `1fr` 在非 1280 宽度下与设计推导值不一致，且 620px 落点不可静态核对。
- **改法（文件 + 函数粒度）**：
  1. `src/client/plan-page.ts` body 网格容器（:490-500）：≥1200 三栏列宽保持 `215px minmax(0,1fr) 357px`；720–1199 两栏保持 `215px minmax(0,1fr)`；两档均加 `gap: METRICS.colGap`（20）。
  2. 网格外层主体容器加 `padding: 0 24px 24px`（复用 `METRICS.gutter`）；720–1199 两栏同样加 gap 与 padding。
  3. `<720` 分支不动（deferred，见 §3）。
  4. 不采用 `18fr 52fr 30fr` 写法：固定 px 口径在 1280 下中栏 = 1232 − 215 − 357 − 2×20 = 620，与视觉 §4.2 的 215 / 620 / 357 完全一致；像素口径可静态断言，fr 比例在非 1280 宽度下无实机复核手段。
- **改动面**：`plan-page.ts` 布局样式；不改 `metrics.ts` 常量；记录页栅格不在本 commit。
- **回归风险**：低。`plan-page.test.mjs` 三栏骨架与文案断言不查 gap；列宽与旧值一致，仅补间距与内边距。
- **可验证断言**：
  - 新测试 `plan page grid declares 20px column gap and 24px body padding`：≥1200 档 SSR 标记 grid 样式含 `gap: 20px`、列宽 `215px minmax(0, 1fr) 357px`；主体容器 padding 含 `24px`；720–1199 两档标记含 `gap: 20px`。
- **回退**：revert 本 commit，旧无 gap 样式还原。

### R-03（C3）状态机解冻：confirmed 可编辑进 revising；撤销按钮禁用态由 state 派生

- **合并来源**：方案一 P1-7（F-18）、P0-3（F-19）；方案二 J-03、J-04。
- **设计依据**：落地 §5.4 L451-465（confirmed 控件可编辑但值未变；`dirty → revising`；revising 主按钮「保存修订」；`revising` 由 dirty 标志推导）；体验规范状态转移表；FE §4 L119、L120。
- **问题一句话**：`frozen = planState === 'confirmed'` 拦截 add / remove / update / undo / reset，`revising` 在 UI 上没有进入路径；历史栈存 `useRef`，撤销按钮 `disabled` 读 `history.current.length`，ref 变更不触发重渲染，按钮态滞后。
- **改法（文件 + 函数粒度）**：
  1. `src/client/plan-selection.ts` 新增纯函数：
     - `isDirty(draft, committed): boolean`（沿用 `sameDraft` 的 plugin / instanceId / readOnly / hint 四字段口径）；
     - `derivePlanState(record, draft, committed): 'draft' | 'confirmed' | 'revising'`；
     - `canUndo(history): boolean`（`history.length > 0`）；
     - `nextHistoryOnCommit(current, draft)`、`nextHistoryOnUndo(current)` 两个栈变化纯函数。
     - `inspectorFrozen` 签名与语义不改（预览恒只读）。
  2. `src/client/plan-page.ts`：`frozen` 不再等于 `confirmed`；移除 add / remove / update / undo / reset 五处 `if (frozen) return` 早退；仅预览态（`preview !== null`）与提交中（`saving === true`）保持只读；`inspectorFrozen({ selected, preview }, false)` 传参相应调整。
  3. 历史栈由 `useRef<DraftEntry[][]>` 改为 `useState<DraftEntry[][]>([])`；`commit` / `undo` / `reset` 用函数式 `setHistory`；撤销按钮 `disabled` 读 `history.length === 0`。
  4. `archived` 本轮不实现（无归档信号，见 §3 D-ARCHIVED）。
- **改动面**：`plan-page.ts` 状态接线（约 6 处早返回 + 历史 state）；`plan-selection.ts` 新增 5 个纯函数；无新路由、无新抽象层。
- **回归风险**：中。`plan-selection.test.mjs` 既有 5 条断言不改语义（`inspectorFrozen` 预览 `true`、选中未冻结 `false` 保持）；`plan-page.test.mjs` 首帧 draft 空时「确认并开始」按钮仍在；必须保证预览态不被放开编辑。
- **可验证断言**：
  - 新测试 `history state derives undo availability`：`nextHistoryOnCommit([], draftA)` 长度 1；`nextHistoryOnUndo([draftA, draftB])` 长度 1 且栈顶为 draftA；空栈 undo 返回空；`canUndo([]) === true`（disabled）、`canUndo([x]) === false`。
  - 新测试 `inspector stays editable in confirmed state`：`inspectorFrozen({ selected: true, preview: false }, false) === false`；`inspectorFrozen({ selected: true, preview: true }, false) === true`。
  - 新测试 `dirty draft derives revising`：`isDirty` 相同 `false`；插件 / 实例 / 只读 / 提示任一不同 `true`；`derivePlanState` 三态推导正确。
  - 静态渲染：SSR 首帧 history 空，撤销按钮 `disabled=true`；preview 下控件 `disabled` 保留。
- **回退**：revert 本 commit；frozen 早退与 ref 历史还原。

### R-04（C4）确认失败处理：catch 保留草稿 + alert 播报 + 成功文案带修订号

- **合并来源**：方案一 P0-4（F-21 / M-23）；方案二 J-05。
- **设计依据**：功能 §4.7 L154（记录写入失败：回滚到未确认态并提示，不进入执行）；体验 §7.1 成功提示「已确认，修订号 N」+ `role=status` 即时播报；FE §4 L130、§8 L242。**2026-12-16 口径更新**：失败分支不回滚，改为保留草稿与撤销历史，理由见改法 1。
- **问题一句话**：`submit()` 仅 `try/finally` 无 `catch`；失败时无 `role=alert` 播报、草稿与撤销历史状态不可预期；成功文案现为「已确认，可从右上角…」，与设计不符。
- **改法（文件 + 函数粒度）**：
  1. `src/client/plan-page.ts` `submit` 包 `try/catch`：`catch` 内 `setSaving(false)`、保留 `draft` 与撤销历史（**不回滚到 `committed`、不清空 history**）、`setNotice` 失败文案（`role="alert"`，可读屏）；不改变已确认记录，不进入执行态。失败保留草稿是 2026-12-16 的取舍：Host 早拒（400 `target-invalid` / `PARAM_MISMATCH`）要求用户「回到预设页为该插件选目标」，回滚会把刚应用出来的内容连同 undo 一起丢弃，而提示语描述的补救动作在原地已经做不到。
  2. 成功后文案改为 `已确认，修订号 ${plan.revision}`（取返回 `plan.revision`），写入底栏 `role=status` 播报区；失败走 `role=alert`。
  3. 抽纯函数 `confirmOutcome(state, result | error): { draft, history, notice, noticeRole }` 到 `plan-selection.ts`（或同文件纯函数模块），页面只做接线。
- **改动面**：`plan-page.ts` 提交路径 + 一个纯函数；不改 host 路由。
- **回归风险**：中。`plan-page.test.mjs` 骨架断言「确认并开始」首帧存在；成功路径跳转 record 的行为不变，只改文案与修订号拼接；失败后草稿留在原地、后端不产生半成品记录（host `append` 失败不写日志，见 HOST §1 L68），二者的一致性只取决于「是否写入」，不再有「UI 被打回」这一层。
- **可验证断言**：
  - 新测试 `confirmOutcome 成功保留草稿；失败也保留草稿与撤销历史，不回滚用户输入`：成功 `plan.revision === 2` → 文案含「修订 2」、role `status`、草稿保持；失败 `error.message === '网络错误'` → 草稿仍等于传参 `draft`（不等于 `committed`）、历史仍等于传参 `history`、notice 含「网络错误」、role `alert`。
  - 静态渲染：成功文案含「已确认，修订号」；失败节点 `role="alert"`。
- **回退**：revert 本 commit；提交路径还原 `try/finally`。

### R-05（C5）确认幂等：相同方案短路返回，不追加记录、不递增 revision

- **合并来源**：方案一 P0-6（H-07）；方案二 G-01。
- **设计依据**：功能 §4.6 L144（重复提交不应产生重复生效记录）；契约 §1 行 8；HOST §6 L156。
- **问题一句话**：confirm 无请求体比对；双击 / 网络重试会在会话日志落多条 `plugin:workset/plan`，末条生效，revision 被无谓递增。
- **改法（文件 + 函数粒度）**：
  1. host 纯函数 `isSamePlan(a: WorksetPlanData | undefined, b: { environment, entries, injectedTools }): boolean`（放 `src/workset/types.ts`）：`a` 为 `undefined` → `false`（首次确认不短路）；比较 `environment.id`；entries 按 `plugin + instance.id` 归一化排序后逐项比 `instanceId / readOnly / hint`（`undefined` 与缺省视为相等）；`injectedTools` 按集合比较（顺序无关）。
  2. `src/workset/routes.ts` `confirmPlan`：deps 的 `Pick<PlanStore, ...>` 补 `read`；先 `store.read(String(session.id))`；派生后的待写方案与既有方案 `isSamePlan` 为真 → 直接返回既有 plan，不调 `store.write`、不递增 revision；响应可带可选 `unchanged: true` 标记，不改变既有 `{ plan }` 响应形状。
  3. 派生规则不变：`injectedTools` 缺省从 `entries.toolsFor` 派生；比对基于派生后的最终方案。
  4. 客户端收到 `unchanged`（或 revision 未变）时在播报区提示「方案未变化，未新增修订」。
- **改动面**：`routes.ts` 约 25 行 + 纯函数约 20 行；`plan-store.ts` 无新方法。
- **回归风险**：中低。既有测试 `confirmation derives injected tools from registered entries and takes the next revision` 的 fake store 需补 `read: () => undefined`（仅补桩字段，不改断言语义）；空 store 不进幂等分支，`nextRevision` / `written` 断言不变；需防止真正的修改（换实例 / 换插件 / 改提示 / 换工具集）被误判为相同。
- **可验证断言**：
  - 新测试 `isSamePlan normalizes entries and ignores tool order`：环境 / 条目 / 工具集相同（工具顺序不同）判等；环境不同、条目实例不同、readOnly 不同、hint 不同、工具集不同分别判不等；`isSamePlan(undefined, input) === false`。
  - 新测试 `confirm with an unchanged plan reuses the existing revision`：预置一条 rev 1 记录；用相同 `environment / entries / injectedTools: []` 再 `POST /plan/confirm`；断言响应 `plan.revision === 1`，`written` 中该类型记录条数仍为 1。
- **回退**：revert 本 commit；幂等分支与纯函数删除，confirm 恢复直接 `writePlanRecord`。

### R-06（C6）占位块恒留 1 个，位置为第 n+1 个格子

- **合并来源**：方案一 P0-5（F-14）；方案二 J-13。
- **设计依据**：视觉 §5.3 L354（恒有且仅有 1 个；160×96、1px `border-l2` 虚线 dash 4/4、transparent 底、plus 图标 +「拖入插件」；不可聚焦 / 不可拖 / 不可点）；功能 §4.2 L110；落地 §2.1 L188；FE §3 L103。
- **问题一句话**：`PlaceholderBlock` 只在 `draft.length === 0` 时渲染；插件全部加入后占位块消失，网格失去对齐锚点。
- **改法（文件 + 函数粒度）**：`src/client/plan-page.ts` 移除 `draft.length === 0` 条件；画布恒渲染 1 个 `PlaceholderBlock`，位置为第 n+1 个格子（n = 已加入数；坐标取末块下方 `blockHeight + 16`、`x=24`；空草稿维持原坐标 24,24）；`layout` 不为占位块分配可吸附坐标（坐标不落盘原则不变）；块本身不可聚焦 / 不可拖 / 不可点（组件现状已满足）。
- **改动面**：`plan-page.ts` 一处条件 + 坐标推导；`plan-canvas.ts` 组件不动。
- **回归风险**：低。`plan-page.test.mjs` 无占位块断言；布局占位变化需目检 1280 基准（本轮不做 <720）。
- **可验证断言**：
  - 新测试 `placeholder block renders even when draft is non-empty`：构造 1 条 draft 的 SSR 标记仍含「拖入插件」，且标记中占位块仅 1 个。
- **回退**：revert 本 commit，条件还原。

### R-07（C7）host 修订号口径：revision 数值最大者生效，并列取日志靠后一条

- **合并来源**：方案一 P0-1（H-03）；方案二 G-02。
- **设计依据**：契约 §1 行 8「修订号最大的那条生效」；HOST §2 L82。
- **问题一句话**：`latestPlan` 从日志尾部向前找第一条合法记录即返回；日志乱序 / 重放（后写低修订号）时会取到老方案。
- **改法（文件 + 函数粒度）**：`src/workset/plan-store.ts` `latestPlan(session)`：遍历全部事件，`parsePlanData` 合法后按 `revision` 取最大值；revision 并列时取日志中更靠后（后出现 / seq 更大）的一条；移除「尾部命中即返回」提前退出；坏记录被 `parsePlanData` 丢弃，不参与比较。不新增缓存结构。
- **改动面**：`plan-store.ts` 单函数约 10 行；无接口变更。
- **回归风险**：低。既有测试 `plan store reads the newest valid record from the log and caches it`（seq1 rev1 / seq2 坏记录 / seq3 rev2）在新口径下仍返回 rev2；`scans === 1` 缓存断言不变。
- **可验证断言**：
  - 新测试 `latest plan wins by revision, not by log tail`：构造 rev2 在 seq1、rev1 在 seq3（尾部），断言返回 `revision === 2`；同 revision 两条返回日志靠后者；坏记录被丢弃不参与比较。
- **回退**：revert 本 commit；尾部先行扫描、命中即返回的逻辑还原。

### R-08（C8）host 参数截断不越界：总长固定在 4096 字符以内

- **合并来源**：方案一 P0-2（H-06）；方案二 G-03。
- **设计依据**：契约 §2 行 55（`argsRaw` ≤ 4096 字符）；HOST §5 L138。
- **问题一句话**：`argsRaw` 先 `slice(0, 4096)` 再追加 `…`，总长 4097，越界 1 字符。
- **改法（文件 + 函数粒度）**：`src/workset/round.ts:142`：超长时改为 `args.slice(0, MAX_ARG_CHARS - 1)` 再追加 `…`，总长恰为 4096；抽纯函数 `truncateArgs(raw, max)` 便于单测；`MAX_ARG_CHARS = 4096` 常量名不变；4096 以内原样返回。
- **改动面**：`round.ts` 单行 + 一个纯函数。
- **回归风险**：极低；短参数既有断言不变；截断展示口径不变。
- **可验证断言**：
  - 新测试 `argsRaw stays within 4096 characters`：`truncateArgs('x'.repeat(5000), 4096)` 长度 `=== 4096`、末字符为 `…`；≤4096 的输入原样返回。
- **回退**：revert 单 commit。

### R-09（C9）记录页检查器标签页 ARIA 关联 + 左右方向键切换

- **合并来源**：方案一 P1-12（M-13 / M-09）；方案二 J-06。
- **设计依据**：体验 §6.2 标签页表（`role=tablist / tab / tabpanel`、`aria-selected`、`aria-controls`、`aria-labelledby`；左右方向键 roving tabindex，方向键只移动焦点不切激活，Enter/Space 才激活）；体验 L515 标记示例；FE §5 L153、§6 L187。
- **问题一句话**：tab 无 `aria-controls`，面板无 `role="tabpanel"` 与 `aria-labelledby`，读屏无法把标签与面板关联；TabBar 无方向键处理。
- **改法（文件 + 函数粒度）**：
  1. `src/client/record-inspector.ts` `TabBar`：`useId` 生成 `panelId` 与各 tab 的 `tabId`；tab 按钮补 `id={tabId}`、`aria-controls={panelId}`；面板容器补 `role="tabpanel"`、`aria-labelledby={activeTabId}`，`id={panelId}`，id 双向关联。
  2. 抽纯函数 `navigateTab(tabs, active, key)`：ArrowRight / ArrowDown 下一、ArrowLeft / ArrowUp 上一、Home 首、End 尾；`TabBar` 接 `onKeyDown`，方向键只移动 roving 焦点不切激活；Enter / Space 才 `onChange`（Home / End 为可选支持项）。
- **改动面**：`record-inspector.ts` TabBar + 面板属性 + 纯函数，约 20 行。
- **回归风险**：中低。既有 `ui-render.test.mjs` `inspector exposes three tabs and switches wording by level` 断言 `role="tablist"`、`aria-selected="true"`、三标签文案，全部保留；新增属性不冲突。方向键不自动激活，避免误触发请求头懒加载。
- **可验证断言**：
  - 新测试 `inspector tabs wire controls to tabpanel`：call 级序列化标记含 `role="tabpanel"`；激活 tab 的 `aria-controls` 值与面板 `id` 相同；面板 `aria-labelledby` 指向激活 tab `id`。
  - 新测试 `navigateTab moves focus without activating`：各方向键与 Home / End 边界返回正确 tab；空 / 单 tab 边界不越界。
- **回退**：revert 本 commit；id 与关联属性、键处理还原。

### R-10（C10）两页跳过链接：Tab 序首位、聚焦时可见

- **合并来源**：方案一 P1-11（M-11）；方案二 J-07。
- **设计依据**：体验 §4.7 L345-353（跳过链接仅键盘可见、`:focus-visible` 时显示、位于 Tab 序第 1 位；预设页「跳到画布」，记录页「跳到检查器」）；FE §6 L180；`primitives.ts:202` `srOnlyStyle` 已定义未使用。
- **问题一句话**：两页均无跳过链接；键盘用户必须穿过多行目录 / 步骤停靠点才能进入主区。
- **改法（文件 + 函数粒度）**：
  1. `src/client/plan-page.ts` body 首子节点渲染两个链接：「跳到画布」→ `#ws-plan-canvas`、「跳到检查器」→ `#ws-plan-inspector`；画布容器（:366）与检查器容器（:419）补对应 `id`。
  2. `src/client/record-page.ts` 首子节点渲染：「跳到流程」→ `#ws-record-flow`、「跳到检查器」→ `#ws-record-inspector`；流程容器（:693）与检查器 `aside`（:649）补对应 `id`。
  3. 链接复用 `primitives.ts` 导出的 `srOnlyStyle`；默认屏内隐藏，`:focus-visible` 时移除隐藏定位（在 `theme.ts` `themeCss` 追加一条 `.ws-skip-link:focus-visible` 规则，或内联样式配合宿主焦点规则）；链接为静态 `<a>`，不挂事件。
- **改动面**：两页各约 15 行 + 容器 `id`；样式复用既有 token。
- **回归风险**：低。既有骨架 / 渲染测试不统计链接数；链接不在鼠标流可见。
- **可验证断言**：
  - 新测试 `plan page exposes skip links to canvas and inspector`：预设页标记含「跳到画布」「跳到检查器」，两个 `href` 指向的 `id` 在同一标记中存在。
  - 新测试 `record page exposes skip links to flow and inspector`：记录页标记含「跳到流程」「跳到检查器」及对应锚点 `id`。
- **回退**：revert 本 commit；链接与容器 `id` 删除。

---

## 2. 被否决 / 降级条目与理由

> 理由三选一：**风险高于收益**（改动回归不可静态验证，或需实机 / 对比度复核手段）、**宿主做不到**（依赖未提供的服务包 / 事件通道 / 注入接缝）、**设计未要求**（纯细节对齐，不阻断功能成立）。下列条目本轮不进必做集，统一归入 backlog；标注 blocked 的条目见 §3。

### 2.1 方案一被否决 / 降级条目

| 方案一条目 | 对应方案二 | 理由归类 | 不进本轮的原因 |
| --- | --- | --- | --- |
| P1-2 中 `18fr 52fr 30fr` fr 比例写法 | J-11（fr 化部分） | 风险高于收益 | 固定 px 口径已在 1280 下推导出 215 / 620 / 357 且可静态断言；fr 化改变中栏弹性，非 1280 宽度下的布局回归没有实机验证手段。R-02 只补 gap 与 padding，列宽保持固定像素。 |
| P1-3（F-09）记录页栅格 gap 与 20/24 节奏 | J-11（记录页部分） | 风险高于收益 | 本轮范围只锁预设页像素口径；记录页栏间距同批视觉节奏项，裁决未列入必做，留 backlog，装机核对记录页时一并补。 |
| P1-5（F-10）未接入行移除 `tabindex=-1` | J-23 | 风险高于收益 | 改动 Tab 序行为，键盘遍历结果需键盘实机复核；本轮无 jsdom 事件测试。保留 `aria-disabled` 现状。 |
| P1-6（F-11）选中态补底色第二通道 | J-16 | 风险高于收益 | 选中底派生色现状 24%，已超视觉 §2.3 的 20% 上限；下调比例需重新核对深浅底对比度，本轮无对比度复核手段。 |
| P1-8（F-23 / F-26）常驻条 `interrupted` 推导 | J-19 | 风险高于收益 | 纯函数可测，但真实 interrupted 触发依赖会话日志缺口，静态断言覆盖不到页面接线；推导纯函数留 backlog。 |
| P1-9（F-24）announcer 5s 节流接线 | B26 | 风险高于收益 | 普通完成 / 中断的播报触发时机与事件挂钩，需事件级或实机复核；`createAnnouncer` 纯函数保留在 `live-bar.ts` 备用。 |
| P1-10（F-29）Edge 条数标注进步骤框 `aria-describedby` | J-08 | 风险高于收益 | 与 R-09 同批 a11y 静态项，裁决未列入本轮；留 backlog。 |
| P1-13（M-10 / M-17）错误码 chip 渲染与复制 | J-09 | 风险高于收益 | D4 注册表为空、guard 近乎空转前提下，拦截码无真实数据可呈现；chip 与复制行留 backlog。 |
| P1-15（M-18）底栏独立 `role=status` 播报区 | — | 设计未要求 | R-04 已覆盖成功 / 失败文案的播报角色；独立 sr-only 播报区结构留 backlog。 |
| P1-16（F-35）目录空态主 / 副文案与动作 | J-20a | 设计未要求 | 纯文案对齐，不阻断功能；占位块恒留已由 R-06 覆盖。 |
| P1-17（M-21）记录页「无已确认方案」分支与「去预设」 | B27 | 风险高于收益 | 需在记录页取数链路补 `/state` 请求装配与空态分支，属取数链路改动；本轮只做单点静态项。 |
| P1-18（F-05）禁用态剔除加载透明度叠加 | J-25 | 设计未要求 | 样式分支收敛，无阻断；留 backlog。 |
| P2-1（F-32）自研 Select 下拉方向键 / activedescendant / Tab 循环 | B18 | 风险高于收益 | 见 §3 D-SELECT；重写风险高于收益。 |
| P2-2（M-08）标签计数后缀 | J-18 | 设计未要求 | 纯视觉细节；留 backlog。 |
| P2-3（F-27 / F-39）请求头加载态改 Skeleton | J-17 | 设计未要求 | 纯视觉细节；留 backlog。 |
| P2-4（F-08）底栏左右内边距 24px | J-21 | 设计未要求 | 纯节奏细节；留 backlog。 |
| P2-5（F-25）泳道 ≤6 行截断 | B21 | 风险高于收益 | 见 §3 D-LANE；当前六件平行插件不存在超 6 行场景。 |
| P2-6（F-33）泳道表格语义 `aria-colcount` / `gridcell` | J-26 | 设计未要求 | 纯 ARIA 细节；留 backlog。 |
| P2-7（M-02）`matchedTools` 命中工具名回传 | J-15 | 设计未要求 | 纯展示细节；留 backlog。 |
| P2-8（F-38）声明空态文案对齐 | J-20c | 设计未要求 | 纯文案对齐；留 backlog。 |
| P2-9（F-34）提示字数跨阈值才进 live region | J-22 | 设计未要求 | 播报节流细节；留 backlog。 |
| P2-10（F-28 / M-03）搜索框图标 / 清除按钮 | J-14（图标 / 清除部分） | 设计未要求 | 纯控件细节；留 backlog。 |
| P2-11（F-30 / F-17）rev chip 高度 / 内边距 / 描边 / 字号规格 | J-12 | 设计未要求 | chip 规格细节；圆角 token 缺口已由 R-01 修复，其余样式留 backlog。 |
| P2-12（F-36）搜索无结果关键词回显 | J-14（关键词部分） | 设计未要求 | 纯文案细节；留 backlog。 |
| P2-13（F-37）本轮无调用文案轮次指代与切轮次动作 | J-20b | 设计未要求 | 纯文案 / 动作细节；留 backlog。 |
| P2-14（F-40）预设页取数失败「重试」按钮 | J-20e | 设计未要求 | 纯动作细节；留 backlog。 |
| P2-15（M-01 / M-20 / F-30）目录分组标题 `h2` + 分组语义 | J-10 | 风险高于收益 | 归组渲染改变目录 DOM 顺序；组内 / 组间语义需目检，留 backlog。 |
| P2-16（M-05）拖出画布移除条目 | B16 | 风险高于收益 | 拖拽命中区与落点判定需事件 / 坐标验证，SSR 断言覆盖不到；移除只能靠方块 × 按钮。 |
| P2-17（M-06）阻断原因列表 + 点击定位 | B13 | 宿主做不到 | 依赖实例 / 环境校验数据源（§3 D-VALIDATE / D-ENV）；底栏不列阻断清单。 |
| P2-18（M-12 / F-31）方块 / 胶囊方向键与 Home/End | B19 | 风险高于收益 | 复合控件焦点移动，事件级回归不可静态验证。 |
| P2-19（M-14 / M-15 / M-16）快捷键（撤销 / 复制 / 聚焦搜索 / 切视图） | B20 | 风险高于收益 | 全局键监听需事件测试；本轮无挂载环境；功能均有鼠标等价路径。 |
| P2-20（M-22）泳道空态文案 | J-20d | 设计未要求 | 纯空态文案；留 backlog。 |
| P2-21（M-07）环境选择器下方常驻副文案 | J-24 | 设计未要求 | 纯文案细节；环境注册表未接入（§3 D-ENV）。 |
| P2-22（F-15 / F-16）缩放控件位置与圆角修正 | B28 | 风险高于收益 | 控件与标注的相对位置需装机后对照标注实测；本轮只随 R-01 把圆角 fallback 切到 sm token。 |
| P2-23（F-28）步骤级「输入」补结果条数 / 用户消息 / 注入集变化 | B11 | 宿主做不到 | `RoundStepView` 数据形状不含这些字段；见 §3 D-INPUT。 |

### 2.2 方案二被否决 / 降级条目

| 方案二条目 | 对应方案一 | 理由归类 | 不进本轮的原因 |
| --- | --- | --- | --- |
| J-08 步骤框 describedby 并入箭头条数标注 | P1-10（F-29） | 风险高于收益 | 同 §2.1 P1-10。 |
| J-09 拦截错误码胶囊 chip + 检查器可复制行 | P1-13（M-10 / M-17） | 风险高于收益 | 同 §2.1 P1-13。 |
| J-10 目录按四组归组渲染 `h2` + `aria-labelledby` | P2-15（M-01 / M-20 / F-30） | 风险高于收益 | 同 §2.1 P2-15。 |
| J-11 记录页 grid 补 20px 间距 | P1-3（F-09） | 风险高于收益 | 同 §2.1 P1-3。 |
| J-12 rev chip 规格对齐 | P2-11（F-30 / F-17） | 设计未要求 | 同 §2.1 P2-11。 |
| J-14 搜索框图标 / 清除按钮 / 无结果关键词回显 | P2-10、P2-12 | 设计未要求 | 同 §2.1 P2-10 / P2-12。 |
| J-15 命中工具名回传 `matchedTools` | P2-7（M-02） | 设计未要求 | 同 §2.1 P2-7。 |
| J-16 选中方块补 inset 底色第二通道 | P1-6（F-11） | 风险高于收益 | 同 §2.1 P1-6。 |
| J-17 请求头加载态改三行骨架 | P2-3（F-27 / F-39） | 设计未要求 | 同 §2.1 P2-3。 |
| J-18 标签条目计数后缀 | P2-2（M-08） | 设计未要求 | 同 §2.1 P2-2。 |
| J-19 常驻条中断态从步骤状态推导 | P1-8（F-23 / F-26） | 风险高于收益 | 同 §2.1 P1-8。 |
| J-20a 目录空态文案 | P1-16（F-35） | 设计未要求 | 同 §2.1 P1-16。 |
| J-20b 本轮无调用文案与切轮次 | P2-13（F-37） | 设计未要求 | 同 §2.1 P2-13。 |
| J-20c 声明空态文案 | P2-8（F-38） | 设计未要求 | 同 §2.1 P2-8。 |
| J-20d 泳道空态文案 | P2-20（M-22） | 设计未要求 | 同 §2.1 P2-20。 |
| J-20e 预设页失败重试按钮 | P2-14（F-40） | 设计未要求 | 同 §2.1 P2-14。 |
| J-21 底栏左右内边距 24px | P2-4（F-08） | 设计未要求 | 同 §2.1 P2-4。 |
| J-22 字数 live region 仅跨阈值播报 | P2-9（F-34） | 设计未要求 | 同 §2.1 P2-9。 |
| J-23 未接入行移除 `tabIndex=-1` | P1-5（F-10） | 风险高于收益 | 同 §2.1 P1-5。 |
| J-24 环境选择器常驻副文案 | P2-21（M-07） | 设计未要求 | 同 §2.1 P2-21。 |
| J-25 加载态透明度不与禁用态叠加 | P1-18（F-05） | 设计未要求 | 同 §2.1 P1-18。 |
| J-26 泳道表列计数与列索引 | P2-6（F-33） | 设计未要求 | 同 §2.1 P2-6。 |

---

## 3. 明确不做（blocked / deferred / 有意保留偏离）

> 每条给：理由、代价、触发条件（什么情况下再捡起来）。下列条目本轮不写代码；UI 上保持空态 / 占位，不发未实现的远程调用，测试不构造未接入的失效 / 审批 / 环境数据。

### 3.1 裁决明确不做项

#### D8 readOnly 不进执行期 guard 强制执行 — 已随条目级只读删除而关闭

- **现状（2026-12-09 更新）**：条目级「权限 / 只读」段、`WorksetPlanEntry.readOnly`、提示段只读行全部删除。不再存在"页面有开关、guard 不认"的落差。
- **理由**：该开关只写记录、无执行语义，且与插件自报的目标 `readOnly` 冲突；插件声明 schema 没有读写工具分类信号，按工具名前缀启发式会误杀只读查询。
- **代价**：无（不再对用户承诺无法兑现的只读约束）。写操作限制归插件工具层与审批策略。
- **触发条件**：若确需写操作白名单，先由插件在声明里给出按工具的读写分类，再在 guard 加核对层；不恢复条目级开关。
- **来源**：方案一 H-M2 / 争议 1；方案二争议 1；HOST §3 L103；功能 §4.4 L116。

#### D-INSTANCE UNKNOWN 维持拒绝，不改「提示而非拒绝」

- **现状**：方案要求实例但参数缺 `instanceArg` 字段时，guard 返回 `INSTANCE_UNKNOWN` 拒绝。
- **理由**：guard 返回类型只允许 `string | ToolGuardDenial | undefined`，没有文本 / 提示通道；放行会静默违反实例约束。功能 §6.4 第 3 层「提示而非拒绝」与契约 §4 守卫表（`INSTANCE_UNKNOWN` 拒绝码）冲突，未裁决前按更严口径（契约）执行。
- **代价**：缺实例参数的调用被拦下；当前仅对自报 `instanceArg` 的插件生效，影响面受限。可能误伤不依赖实例的工具。
- **触发条件**：宿主 guard 返回类型扩展 `{ kind: 'ask' }` / 提示通道，或主理人先裁决两份设计文档的口径冲突，再改语义。
- **来源**：方案一 H-04 / 争议 2；方案二争议 2；HOST §3 L101、§7 `INSTANCE_UNKNOWN`；功能 §6.4 L313；契约 §4 行 83。

#### D9 确认时不补写模型可见 `user/message` 摘要

- **现状**：确认后只写记录与提示段，全仓无 `appendMessage` / `user/message` 写入。
- **理由**：要拿 `inbox.append` 必须新增 `agents` 注入；宿主是否必供该服务无法静态确认，注入缺失会导致插件不加载且不可回退。本轮不假设 `ctx.agents` 恒存在。
- **代价**：模型上下文里没有一条用户口吻的方案摘要陈述；环境 / 插件数 / 工具数 / 约束只出现在动态提示段，跨轮可见性弱于一条用户消息。
- **触发条件**：宿主提供稳定的 agents 注册表注入接缝（可注入、可缺失降级）后，再补 `renderPlanSummary` 纯函数 + 可选 `inbox.append('next-turn', createUserMessage(...))`，整段 `try/catch`，无 live handle 则跳过消息。
- **来源**：方案一 P1-1（H-M1）/ 争议 3；方案二争议 3；HOST §2 L86；功能 §4.6 L141。

#### D-SELECT 自研 Select 下拉键盘导航

- **范围**：方向键移动选项、`aria-activedescendant`、Tab 循环 trap。
- **理由**：自定义 combobox 需高亮项状态 + 焦点管理，无 jsdom 无法写事件级断言；重写风险高于收益。保留现有自定义双段渲染与 Esc 关闭 / 回焦。
- **代价**：键盘 / 读屏用户在实例 / 环境 / 轮次下拉内只能鼠标点选。
- **触发条件**：出现可挂载的 DOM 测试环境，或下拉整体换回原生 `<select>` 后再补键盘路径。
- **来源**：方案一 P2-1（F-32）/ 争议 9；方案二 B18；FE §6 L186。

#### D-BACKLOG 组：以下项本轮留 backlog 或 blocked，不进必做集

| 编号 | 事项 | 归类 | 理由 / 代价 | 触发条件 |
| --- | --- | --- | --- | --- |
| D-LANE | 泳道 ≤6 行强制截断 | backlog | 平行插件固定六件，当前不存在超 6 行场景；截断 / 折叠口径未最终定。代价：插件数 >6 时泳道行高累加、可纵向滚动。 | 插件数可能 >6 时，抽 `sliceLanes(rows, max)` 纯函数并接 `LaneView`。 |
| D-TIMELINE | 时间轴刻度细节（major 5s / minor 1s、标签不随缩放） | blocked | 刻度静态口径已在位（FE §5 L147 符合）；细节随真机视觉复核。 | 装机后对照视觉规范 §5.14 实测。 |
| D-INPUT | 步骤级「输入」三类条目：上一步结果条数、本步用户消息、注入集变化 | 宿主做不到 | `RoundStepView` 数据形状不含这些字段；用户消息不落轮次派生。代价：步骤粒度的上下文变化不可见。 | 宿主会话日志投影补齐对应字段后，先补可派生的结果条数条目。 |
| D-APPROVAL | 审批竖带、`awaiting-approval` 常驻态、审批事件采集 | blocked | alpha.2 / alpha.4 日志无审批事件形状；`dsh-user-approval` 事件未接入采集；guard 返回类型也无 `ask` 通道。代价：审批中的调用在时间线 / 常驻条上不可识别。 | 审批事件形状定形、宿主提供 pre-execute `{ kind: 'ask' }` 接缝后再接。 |
| D-UNLOGGED | `unlogged`（桥接调用未落盘）识别与展示 | blocked | 桥接调用经 `ctx.tools.execute` 不带 `log`，日志无痕迹；派生类型五态不含 `unlogged`。代价：跨插件父子边与未落盘调用不可见。 | 宿主桥侧补 `plugin:` 记录后再区分。 |
| D-LOADTEST | 200 / 1000 条调用帧时间、内存、虚拟列表焦点恢复压测 | blocked | 属装机验收，`npm run check` 不覆盖。代价：高密度下渲染与焦点行为未量化。 | 装机后按基线 §6 清单专项压测。 |
| D-MOBILE | `<720px` 移动端全部条目（顶栏 / 统计第二行、目录行高把手、检查器浮层、常驻条、步骤条、纵向列表、分段 100% 宽） | deferred | 本轮边界明确不做 <720；桌面档与 720–1199 档既有行为不回归。 | 窄屏方案裁决后单独立项。 |
| D-PLUGINS | 六个平行插件（dsh-database / dsh-remote-exec / dsh-code-search / dsh-tool-search / dsh-api-workbench / dsh-visualization）注册 `ctx.worksetEntries.register` | blocked（待对方接入） | 不改对方包；未注册前目录靠前缀自动发现兜底，guard 注入集派生为空、实例级核对不生效。代价：分组为启发式，未识别工具落「工具」组。 | 各插件按契约 §5 声明 `plugin / group / tools / instances / instanceArg / validate`；本包只保留目录与 guard 接缝。 |
| D-ENV | 环境枚举下拉、可达性置灰、环境切换确认浮层 | blocked | 无 `ctx.environments` 服务包；环境固定 `local`。代价：跨环境错配只能靠 guard 事后拦截。 | environments 服务包落地后接枚举与置灰。 |
| D-VALIDATE | `validate(id)` HTTP 出口、实例失效红点、`instanceInvalid` 接线 | blocked | `validate` 仅内存态，路由未暴露出口；客户端拿不到实例有效性。代价：失效实例需用户肉眼核对。 | 实例注册表 HTTP 出口落地后接红点与重选文案。 |
| D-EVENTS | `tools/result` / `tools/change` / `environments/change` 事件订阅 | blocked | 客户端无事件订阅口；现为 500ms 轮询。代价：刷新延迟上限 500ms，流式体感不及事件驱动。 | 宿主给出客户端 / 宿主事件通道后换掉轮询。 |
| D-SENSITIVE | 插件自报 `sensitive` 标志接线 | blocked | 注册条目未接入，`pluginSensitive` 为空；脱敏仅按键名规则。代价：插件自报敏感字段可能漏脱敏。 | 注册表接入后接自报标志。 |
| D-HINT-ECHO | 提示「未生效」写后读回标记 | blocked | 无写后读回通道，`hintIneffective` 恒 false。代价：提示未被采纳时页面无标记。 | 读回通道就位后接标记。 |
| D-UNLOADED | 插件卸载判定与「未接入」tooltip 数据源 | blocked | 无插件生命周期事件与注册表比对；`available` 恒 true。代价：已卸载 / 未接入插件不显示对应态。 | 宿主目录比对信号就位后接。 |
| D-RECENT | 目录「最近使用 → 已加入 → 分组序」排序 | blocked | 无使用历史信号。代价：常用插件不前置。 | 使用记录落地后补排序。 |
| D-ARCHIVED | `archived` 第四态与全页只读、归档动作 | blocked | 无归档事件 / 动作通道；本插件不提供归档入口。代价：归档后只读语义无法表达。 | 归档信号与持久化修订态就位后补。 |
| D-PAGINATION | `rounds` 的 `before/limit` 分页 | deferred | 日志在宿主内存，单会话轮次有限；一次取全量。代价：轮次上千后下拉数据量增长。 | 轮次规模上来后按功能 §5.5 按页加载。 |
| D-LOCK | 写锁 / CAS 版本号 | deferred | Node 单线程串行 authorize / handle，并发重入读到同一旧修订号的窗口极低；加锁引入新抽象层。代价：跨进程 / 崩溃重放无防护。 | 出现多进程并发或崩溃重放场景时再加。 |
| D-KEYBOARD-DND | 拖拽键盘等价物（Enter/Space 加入 / 移除） | blocked（待裁决） | 用户 2026-12-07 已裁决加入仅经拖拽；Enter/Space 仅预览 / 选中。代价：纯键盘用户不能加入插件。 | 主理人裁决补键盘加入路径（如回车拖起 / 放置模式）后再做。 |
| D-RECALL | 实例参数回读补写、请求头值回显 | blocked | 策略前参数已深度冻结；请求头旁观位按设计只给字段名 + 字节数（基线 D1）。代价：页面看不到原始参数值与请求头值。 | 设计修订旁观位口径后再评估。 |
| D-REALMACHINE | 实机验证：不装包进 `~/.dsh/profiles/desktop`、不启停 DeepSeek Harness、不跑端到端 | blocked | 本轮证据仅来自静态读码与 host 单测构造的假 `execution` 对象。guard 真拦截、请求头真带提示段、真实 HTTP 状态码 / 认证 / 错误信封 `requestId` 均未实测。代价：线上行为与静态结论可能存在偏差。 | 装机后按 B1 清单逐条实测。 |

### 3.2 有意保留的偏离（记录在案，不改代码方向）

| 编号 | 现状口径 | 保留理由 |
| --- | --- | --- |
| D-POLL | 客户端 500ms 轮询，仅本轮未收口且页面可见时跑 | 无事件订阅口（D-EVENTS）；轮询频率与 250ms 去抖的差异列入装机后核对。 |
| D-AUTODISCOVER | 六件插件前缀自动发现兜底 | 正式注册出现后压过自动发现（`mergeCatalog` 有单测）；注册表接入后自动发现退位。 |
| D-SELECTED-FILL | 选中底 24% 派生色超 20% 上限 | 落地 §3.2 为实机对比度求解取值；下调比例需重新核对深浅底对比度，本轮无复核手段。 |
| D-NAMING | 落地 §3.1 圆角 token 命名 `--dsw-border-radius-*` 与代码 `--dsw-radius-*` 不一致 | 比对表 §10.2 裁决以视觉 §4.1 命名为准；`--dsw-border-radius-*` 仅存在于落地文档，属文档回填项，不改代码。 |
| D-FOLLOW | 跟随当前的滚动暂停 / 恢复时机与手感 | 需实机复核；`userScrolled` 置位与「回到当前」按钮接缝在位。 |
| D-FOCUSRING | 焦点环 2px / business 色 / offset 实机可见性 | 插件不自建焦点环，服从宿主 `:focus-visible`；可见性装机后核对。 |

---

## 4. 实施顺序（C1–C10 逐 commit）

> 每步独立可回退；commit message 用中文。每步完成后执行 `cd G:\ai\DSH\dsh-workset; npm run check`：typecheck 通过、`node --test` 全绿、build 成功、末尾 `DSH spec conformance OK`。
> 测试数从基线 33 起只增不减；下列新增条数为下限估算，允许同一 commit 内合并 / 拆分用例，但既有 33 条断言语义不得改动。

| 步骤 | R 编号 | commit message 建议 | 本步改动 | 新增测试（下限） | 期望测试数 |
| --- | --- | --- | --- | --- | --- |
| C1 | R-01 | `fix(theme): 补齐 radius-sm 圆角 token 并移除四处状态色文字用法` | theme.ts 补 radiusSm；plan-page chip 圆角切 token；四处文字色收敛 | 2（theme token、文字色 markup） | 35 |
| C2 | R-02 | `style(plan): 预设页三栏补 20px 间距与 24px 主体内边距` | 预设页 grid gap + 主体 padding；列宽固定像素不变 | 1（栅格 markup） | 36 |
| C3 | R-03 | `fix(plan): 解除 confirmed 写冻结并将撤销历史改为 state 派生` | 解冻五处早退；历史栈 ref → state；plan-selection 抽 5 个纯函数 | 3（历史栈、inspectorFrozen、dirty/state 推导） | 39 |
| C4 | R-04 | `fix(plan): 确认失败回滚草稿并补 alert 播报与修订号成功文案` | submit catch / 保留草稿与撤销历史（2026-12-16 起不回滚）/ alert；成功文案带修订号；`confirmOutcome` 纯函数 | 1（outcome 分支） | 40 |
| C5 | R-05 | `feat(workset): 确认同方案短路返回，不重复落记录、不递增修订号` | `isSamePlan` 纯函数；confirmPlan 幂等比对 + `read` 依赖 | 2（判等纯函数、二次提交不追加） | 42 |
| C6 | R-06 | `fix(plan): 画布占位块恒留一个，草稿非空时不消失` | 移除空草稿条件；占位块坐标为第 n+1 格 | 1（非空草稿仍含占位块） | 43 |
| C7 | R-07 | `fix(workset): 生效方案按修订号最大取值，并列取日志靠后者` | `latestPlan` 改全量扫描取 revision 最大 | 1（最大口径 / 并列 / 坏记录） | 44 |
| C8 | R-08 | `fix(workset): 参数摘要截断总长固定在 4096 字符以内` | `truncateArgs` 纯函数；切片到 4095 再加省略号 | 1（截断长度断言） | 45 |
| C9 | R-09 | `feat(a11y): 检查器标签页补 aria-controls/tabpanel 关联与方向键切换` | tab/面板 id 双向关联；`navigateTab` 纯函数 + 键接线 | 2（关联 markup、导航纯函数） | 47 |
| C10 | R-10 | `feat(a11y): 两页补跳过链接，Tab 序首位` | 两页各两个跳过链接 + 容器 id；复用 sr-only 样式 | 2（预设页、记录页链接 markup） | 49 |

**顺序约束**：
- C5（幂等）依赖 C7（最大口径）先落地：读回既有方案的口径必须是「revision 最大者」，否则短路比对可能拿到老方案。
- C3 在 C4 之前：解冻后撤销历史才会被走到；失败分支保留草稿与撤销历史的路径不影响前面已落地的成功路径。
- C9 的方向键只移动焦点不切激活，避免误触发请求头懒加载；C10 链接为静态 `<a>`，不挂事件。
- 每步只动本 commit 声明的文件，避免跨模块混杂导致回退粒度过大。

---

## 5. 验收口径

### 5.1 逐条判定

| R 编号 | 完成判定（哪条测试通过即算完成） |
| --- | --- |
| R-01 | `themeVars exposes radiusSm mapped to host token` 通过；`error copy does not use state-error as text color` 通过；源码四处无 `color: token.stateError` 文字赋值。 |
| R-02 | `plan page grid declares 20px column gap and 24px body padding` 通过：gap 20、列宽 `215px minmax(0, 1fr) 357px`、主体 padding 24px 在位。 |
| R-03 | `history state derives undo availability`、`inspector stays editable in confirmed state`、`dirty draft derives revising` 三条通过；预览态 `disabled` 保留；既有 `plan-selection.test.mjs` 5 条不改语义。 |
| R-04 | `confirmOutcome 成功保留草稿；失败也保留草稿与撤销历史，不回滚用户输入` 通过：成功文案含修订号、role `status`；失败草稿与撤销历史均保持（不回滚 committed、不清历史）、role `alert`。 |
| R-05 | `isSamePlan normalizes entries and ignores tool order` 与 `confirm with an unchanged plan reuses the existing revision` 通过：二次提交 revision 不变、记录不追加；首次确认（plan 为 null）不短路。 |
| R-06 | `placeholder block renders even when draft is non-empty` 通过：1 条 draft 下占位块仍在且仅 1 个。 |
| R-07 | `latest plan wins by revision, not by log tail` 通过：rev2 在 seq1、rev1 在 seq3 时返回 rev2；并列取靠后；既有 `plan store reads the newest valid record from the log and caches it` 仍通过。 |
| R-08 | `argsRaw stays within 4096 characters` 通过：截断长度 === 4096、以 `…` 结尾；短参数原样返回。 |
| R-09 | `inspector tabs wire controls to tabpanel` 通过（`aria-controls` ↔ 面板 `id`、`role="tabpanel"`、`aria-labelledby` 双向关联）；`navigateTab moves focus without activating` 通过；既有三标签文案断言保留。 |
| R-10 | `plan page exposes skip links to canvas and inspector` 与 `record page exposes skip links to flow and inspector` 通过：链接文案与锚点 id 在同页标记中存在。 |

### 5.2 最终收口

- `cd G:\ai\DSH\dsh-workset; npm run check` 全绿：typecheck 无错误、`node --test test/*.test.mjs` 全部通过、build 成功、末尾打印 `DSH spec conformance OK`。
- 既有 33 条断言无一条被改语义；新增用例只追加。
- 文档更新：本文件 §1 各条完成后，回填 `conformance-frontend.md` / `conformance-host.md` 对应行状态（偏差 → 符合 / 缺失 → 已接线）；§3 中 blocked 项在装机验收后另行更新，不在本轮改表。
- 不新增持久化字段、不改记录 schema、不改六条路由契约；回退不产生数据迁移。

---

## 6. 映射表（方案条目 ↔ R 编号 ↔ 比对表位置）

> 归类：**必做** = R-xx；**不做** = §3 D-xx；**被否决** = §2 backlog / blocked。两份方案里的每个偏差 / 缺失条目均归到三类之一。

### 6.1 必做集映射

| R 编号 | 方案一条目 | 方案二条目 | 比对表位置 |
| --- | --- | --- | --- |
| R-01 | P1-4（F-01 / F-03）、P1-14（F-04 / F-12） | J-01、J-02 | FE §1 L48、L50、L56 |
| R-02 | P1-2（F-06 / F-07） | J-11（预设页部分） | FE §2 L69、L70 |
| R-03 | P1-7（F-18）、P0-3（F-19） | J-03、J-04 | FE §4 L119、L120 |
| R-04 | P0-4（F-21 / M-23） | J-05 | FE §4 L130、§8 L242 |
| R-05 | P0-6（H-07） | G-01 | HOST §6 L156 |
| R-06 | P0-5（F-14） | J-13 | FE §3 L103 |
| R-07 | P0-1（H-03） | G-02 | HOST §2 L82 |
| R-08 | P0-2（H-06） | G-03 | HOST §5 L138 |
| R-09 | P1-12（M-13 / M-09） | J-06 | FE §5 L153、§6 L187 |
| R-10 | P1-11（M-11） | J-07 | FE §6 L180 |

### 6.2 不做 / 被否决映射（方案一）

| 方案一条目 | 方案二对应 | 归类 | 去向 |
| --- | --- | --- | --- |
| P1-1（H-M1）模型可见摘要 | 争议 3 | 不做 | D9 |
| P1-3（F-09）记录页栅格 | J-11（记录页部分） | 被否决 | §2.1 backlog |
| P1-5（F-10）未接入行 tabindex | J-23 | 被否决 | §2.1 backlog |
| P1-6（F-11）选中底色第二通道 | J-16 | 被否决 | §2.1 backlog |
| P1-8（F-23 / F-26）interrupted 推导 | J-19 | 被否决 | §2.1 backlog |
| P1-9（F-24）announcer 接线 | B26 | 被否决 | §2.1 backlog |
| P1-10（F-29）Edge 标注 describedby | J-08 | 被否决 | §2.1 backlog |
| P1-13（M-10 / M-17）错误码 chip | J-09 | 被否决 | §2.1 backlog |
| P1-15（M-18）底栏 status 播报区 | — | 被否决 | §2.1 backlog |
| P1-16（F-35）目录空态文案 | J-20a | 被否决 | §2.1 backlog |
| P1-17（M-21）no-plan 分支 | B27 | 被否决 | §2.1 backlog |
| P1-18（F-05）禁用去透明度 | J-25 | 被否决 | §2.1 backlog |
| P2-1（F-32）下拉键盘导航 | B18 | 不做 | D-SELECT |
| P2-2（M-08）标签计数后缀 | J-18 | 被否决 | §2.1 backlog |
| P2-3（F-27 / F-39）请求头骨架 | J-17 | 被否决 | §2.1 backlog |
| P2-4（F-08）底栏 padding 24 | J-21 | 被否决 | §2.1 backlog |
| P2-5（F-25）泳道 6 行截断 | B21 | 不做 | D-LANE |
| P2-6（F-33）泳道表格语义 | J-26 | 被否决 | §2.1 backlog |
| P2-7（M-02）matchedTools | J-15 | 被否决 | §2.1 backlog |
| P2-8（F-38）声明空态文案 | J-20c | 被否决 | §2.1 backlog |
| P2-9（F-34）阈值播报 live region | J-22 | 被否决 | §2.1 backlog |
| P2-10（F-28 / M-03）搜索图标 / 清除 | J-14 | 被否决 | §2.1 backlog |
| P2-11（F-30 / F-17）rev chip 规格 | J-12 | 被否决 | §2.1 backlog |
| P2-12（F-36）无结果关键词回显 | J-14 | 被否决 | §2.1 backlog |
| P2-13（F-37）本轮无调用文案 | J-20b | 被否决 | §2.1 backlog |
| P2-14（F-40）预设页重试按钮 | J-20e | 被否决 | §2.1 backlog |
| P2-15（M-01 / M-20 / F-30）分组标题 | J-10 | 被否决 | §2.1 backlog |
| P2-16（M-05）拖出画布移除 | B16 | 被否决 | §2.1 backlog |
| P2-17（M-06）阻断原因列表 | B13 | 不做 | D-VALIDATE / D-ENV |
| P2-18（M-12 / F-31）方块 / 胶囊方向键 | B19 | 被否决 | §2.1 backlog |
| P2-19（M-14 / M-15 / M-16）快捷键 | B20 | 被否决 | §2.1 backlog |
| P2-20（M-22）泳道空态文案 | J-20d | 被否决 | §2.1 backlog |
| P2-21（M-07）环境副文案 | J-24 | 被否决 | §2.1 backlog |
| P2-22（F-15 / F-16）缩放控件位置 / 圆角 | B28 | 被否决 | §2.1 backlog |
| P2-23（F-28）步骤级输入三类条目 | B11 | 不做 | D-INPUT |
| H-M2 只读进 guard | 争议 1 | 不做 | D8 |
| H-04 INSTANCE_UNKNOWN 提示化 | 争议 2 | 不做 | D-INSTANCE |
| H-M3 / B8 转审批 ask 分支 | B3 | 不做 | D-APPROVAL |
| H-M4 / B3 事件订阅 | B5 | 不做 | D-EVENTS |
| B1 真实 HTTP / guard 真拦 / 提示段真入 request | B1 | 不做 | D-REALMACHINE |
| B2（D5）环境枚举 / 可达性 | B2 | 不做 | D-ENV |
| B5 unlogged 桥接识别 | B7 | 不做 | D-UNLOGGED |
| B6（D6）validate HTTP 出口 / 失效红点 | B1 | 不做 | D-VALIDATE |
| B7 压测 / 手感 / 焦点恢复 / 主题切换 | B7 | 不做 | D-LOADTEST |
| F-13 敏感参数标志 | B8 | 不做 | D-SENSITIVE |
| F-20 提示未生效回读 | B9 | 不做 | D-HINT-ECHO |
| M-19 插件卸载判定 / 未接入 tooltip | B10 | 不做 | D-UNLOADED |
| M-24 确认按钮置灰数据源 | B1 | 不做 | D-VALIDATE / D-ENV |
| F-22 最近使用排序 | B12 | 不做 | D-RECENT |
| M-04 archived 第四态 | B4 | 不做 | D-ARCHIVED |
| H-01 rounds 分页 | B22 | 不做 | D-PAGINATION |
| H-08 写锁 / CAS | 争议 4 | 不做 | D-LOCK |
| H-02 host 写失败回滚边界 | — | 不做 | 归 R-04 客户端页面态；host 不提供回滚接口（HOST §1 L68） |
| F-02 圆角命名冲突 | B30 | 不做 | D-NAMING |
| 移动端 <720 七项 | B25 | 不做 | D-MOBILE |
| 拖拽键盘等价物 | B15 | 不做 | D-KEYBOARD-DND |
| H-05 / B4（D4）六平行插件注册 | B6 | 不做 | D-PLUGINS |
| 实例参数回读 / 请求头值回显 | B14 | 不做 | D-RECALL |
| 跟随滚动手感 | B27 | 不做 | D-FOLLOW |
| 焦点环实机可见性 | §12.1-7 | 不做 | D-FOCUSRING |

### 6.3 不做 / 被否决映射（方案二独有编号）

| 方案二条目 | 方案一对应 | 归类 | 去向 |
| --- | --- | --- | --- |
| B3 审批竖带 / 等待审批态 | H-M3 / B8 | 不做 | D-APPROVAL |
| B4 archived 第四态 | M-04 | 不做 | D-ARCHIVED |
| B6 六平行插件注册 | H-05 / D4 | 不做 | D-PLUGINS |
| B7 unlogged | B5 | 不做 | D-UNLOGGED |
| B8 敏感参数标志 | F-13 | 不做 | D-SENSITIVE |
| B9 提示未生效回读 | F-20 | 不做 | D-HINT-ECHO |
| B10 卸载判定 / tooltip | M-19 | 不做 | D-UNLOADED |
| B11 步骤级输入三类条目 | P2-23 | 不做 | D-INPUT |
| B12 最近使用排序 | F-22 | 不做 | D-RECENT |
| B13 阻断原因列表定位 | P2-17 | 不做 | D-VALIDATE / D-ENV |
| B14 参数 / 请求头值回读 | — | 不做 | D-RECALL |
| B15 键盘加入等价物 | 拖拽键盘等价物 | 不做 | D-KEYBOARD-DND |
| B16 拖出画布移除 | P2-16 | 被否决 | §2.1 backlog |
| B17 画布拖拽平移 | P2-22（部分） | 被否决 | §2.1 backlog（手感属 D-LOADTEST） |
| B18 下拉键盘导航 | P2-1 | 不做 | D-SELECT |
| B19 方块 / 胶囊方向键 | P2-18 | 被否决 | §2.1 backlog |
| B20 快捷键 | P2-19 | 被否决 | §2.1 backlog |
| B21 泳道 >6 行截断 | P2-5 | 不做 | D-LANE |
| B22 rounds 一次取全 | H-01 | 不做 | D-PAGINATION |
| B23 500ms 轮询 | H-M4 | 不做 | D-POLL |
| B24 前缀自动发现 | H-05 | 不做 | D-AUTODISCOVER |
| B25 移动端 <720 | 移动端七项 | 不做 | D-MOBILE |
| B26 announcer 节流接线 | P1-9 | 被否决 | §2.1 backlog |
| B27 no-plan 空态分支 | P1-17 | 被否决 | §2.1 backlog |
| B28 缩放控件相对位置 | P2-22 | 被否决 | §2.1 backlog |
| B29 选中底 24% 超上限 | — | 不做 | D-SELECTED-FILL |
| B30 圆角命名回填 | F-02 | 不做 | D-NAMING |

### 6.4 覆盖完整性核对

- 方案一：P0 6 条全部进 R-01…R-08（P0-1→R-07、P0-2→R-08、P0-3→R-03、P0-4→R-04、P0-5→R-06、P0-6→R-05）；P1 18 条、P2 23 条、§4 blocked / deferred 条目已在 §6.2 逐条归类。
- 方案二：P1 12 条（G-01→R-05、G-02→R-07、J-01→R-01、J-02→R-01、J-03→R-03、J-04→R-03、J-05→R-04、J-06→R-09、J-07→R-10、J-08→backlog、J-09→backlog、J-10→backlog）；P2 17 条（G-03→R-08、J-11→R-02 / backlog、J-12…J-26 除 J-13→R-06 外均归 backlog / blocked）；§4.1 B1–B14、B27，§4.2 B16–B21、B26，§4.3 B22–B25、B28–B30 已在 §6.3 逐条归类。
- 无未归类编号；比对表中状态为「符合」的条目不进本改造方案。
