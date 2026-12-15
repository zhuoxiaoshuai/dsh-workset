# 工作集插件改造方案（Option 2：可落地 + 低回归优先）

> 2026-12-14 起工作集已移除目标/实例概念，本文为当时记录；文中实例核对、实例选项等表述不代表现行契约。

- 基线：commit `fedf866`，33 个测试全绿；`npm run check` = `typecheck` + `node --test` + `build`（末尾 `DSH spec conformance OK`）。
- 输入：`docs/conformance-frontend.md`（176 条）、`docs/conformance-host.md`（225 行）、`design-verify/` 五份设计文档、`src/`。
- 取舍标准：只做"改完能静态验证、且不推翻现有 33 个测试与两页主要行为"的项；小步、单点、可独立提交与独立回退；设计写了但宿主能力不支持的项，只在文档与提示文案层做最小降级，不伪造能力。
- 边界：不做实机验证、不压测、不做移动端 `<720` 适配；不改六个平行插件包（`dsh-database` / `dsh-remote-exec` / `dsh-code-search` / `dsh-tool-search` / `dsh-api-workbench` / `dsh-visualization`）；可新增测试，不改既有断言语义。

---

## 0. 结论速览

| 级别 | 数量 | 含义 |
|---|---|---|
| P0 | 0 | 本轮无主流程跑不通、或用户可直接感知的错误；异常路径缺陷归 P1 |
| P1 | 12 | 明显不符合设计、或行为不成立，静态可验证、单点改动、低回归 |
| P2 | 17 | 细节对齐：样式规格、静态可访问性标记、文案、派生逻辑补全 |

**一句话主张**：本轮只收口"纯函数可验证 + 静态标记可断言"的偏差；宿主能力缺口（环境注册表、实例校验出口、事件订阅、审批/落盘消息通道、下拉键盘模型）一律列入第 4 节降级清单，不做绕过性伪造。

**必做最小集（8 条）**：

| 编号 | 一句话理由 |
|---|---|
| G-01 | 重复确认不能在日志里落多条生效记录，这是数据正确性问题。 |
| G-02 | 生效方案必须按"修订号最大"取，乱序/重放时尾部口径会取到老方案。 |
| J-01 | `--ws-radius-sm` 映射缺失是确定的失效 token，rev chip 圆角已回退为 0。 |
| J-02 | 状态色不作文字色是视觉规范硬规则，四处误用全部改回中性文字色。 |
| J-03 | `revising` 态在 UI 上无进入路径，确认后按设计应当可编辑并转修订中。 |
| J-05 | 确认失败当前静默无 catch、无播报，失败路径必须留错误提示与可重试状态。 |
| J-06 | 检查器标签页缺 `aria-controls` / `tabpanel` 角色，是体验规范 §6.2 硬规则。 |
| J-07 | 两页缺跳过链接，属可静态补齐的键盘可访问性基础项。 |

---

## 1. P0 清单（0 条）

本轮无 P0。说明：

- 确认失败静默（J-05）、重复落记录（G-01）只在异常/重试路径显现，主流程在基线测试下成立，归 P1。
- 所有 blocked/deferred 项见第 4 节，不进本轮分级。

---

## 2. P1 清单（12 条）

### G-01 确认幂等：同方案重复提交短路返回，不追加记录、不递增 revision

- **来源**：`conformance-host.md` §6.2（行 156，一致性核对 · 缺失 · 写路径）；§0.1 缺口 4。
- **设计依据**：功能设计 §4.6 行 144；`docs/host-contract.md` §1 行 8"修订号最大的那条生效"。
- **问题一句话**：双击确认、刷新后重试会在会话日志里落多条 `plugin:workset/plan`，revision 重复递增。
- **改法（文件 + 函数粒度）**：
  - `src/workset/routes.ts` `confirmPlan`：deps 的 `Pick<PlanStore, ...>` 增加 `read`；在 `store.write(session, plan)` 之前，把入参派生结果与 `deps.store.read(String(session.id))` 做归一化深比较。
  - 新增纯函数 `samePlan(existing: WorksetPlanData | undefined, input: WorksetConfirmInput, derivedTools: readonly string[]): boolean`，放 `src/workset/types.ts`。比较口径：`existing` 为 `undefined` → 不等；`environment.id` 全等；`entries` 按 `plugin + instance.id` 排序后逐项比 `instanceId / readOnly / hint`（`undefined` 与缺省视为相等）；工具名集合比 `existing.injectedTools` 与 `derivedTools`（`input.injectedTools` 非空时用入参，否则用 `entries.toolsFor` 派生值），不比数组顺序。
  - 全等时直接返回既有 `existing`（不调 `store.write`，`nextRevision` 不参与），revision 不变；响应可带 `unchanged: true` 标记，不改变既有响应 `{ plan }` 形状。
- **优先级**：P1。
- **改动面**：1 个宿主文件约 25 行 + 纯函数约 20 行；新增 1 条宿主单测。
- **回归风险**：既有测试 "confirmation derives injected tools and takes the next revision" 的 stub store 需补 `read: () => undefined`（仅补桩字段，不断言改动；`.mjs` 不进 tsc，运行期缺 `read` 才会报错）；空 store 不进幂等分支，`nextRevision` 与 `written` 断言不变。
- **可验证断言**：新测试 `confirm with an unchanged plan reuses the existing revision`：预置一条 rev 1 记录；用相同 `environment / entries / injectedTools: []` 再 `POST /plan/confirm`；断言响应 `plan.revision === 1`，`written` 中该类型记录条数仍为 1（未追加）。
- **回退方式**：删除 `samePlan` 比较分支，`confirmPlan` 恢复直接 `writePlanRecord`；纯函数文件一并删除。

### G-02 生效方案口径改为"revision 数值最大"，并列取日志尾部

- **来源**：`conformance-host.md` §2.7（行 82，读取最新 · 偏差 · 无测试）；`docs/host-contract.md` §1 行 8。
- **设计依据**：`host-contract.md` §1："一个会话可以有多条，**修订号最大的那条生效**；读取方必须自行校验 `data`"。
- **问题一句话**：`latestPlan` 按日志尾部第一条合法记录返回，乱序写入或重放后会取到旧方案。
- **改法（文件 + 函数粒度）**：`src/workset/plan-store.ts` `latestPlan`：遍历全部事件，`parsePlanData` 合法后按 `revision` 取最大值；revision 并列时取日志中最后出现者。移除"尾部命中即返回"的提前退出。
- **优先级**：P1。
- **改动面**：1 个函数约 10 行；新增 1 条宿主单测。
- **回归风险**：既有测试 "plan store reads the newest valid record from the log and caches it" 中 seq3 为 rev 2（最大），最大口径结果不变；`scans === 1` 缓存断言不变。
- **可验证断言**：新测试 `latest plan wins by revision, not by log tail`：构造事件顺序为 rev 2 在 seq1、rev 1 在 seq3（尾部），断言 `read` 返回的 `revision === 2`。
- **回退方式**：恢复"尾部先行扫描、命中即返回"。

### J-01 补齐 `--ws-radius-sm` token 映射，修复失效圆角变量

- **来源**：`conformance-frontend.md` §1（行 48/50，token 映射 · 偏差）；`src/client/plan-page.ts:272`；`src/client/ui/theme.ts:59-62`。
- **设计依据**：视觉规范 §4.1；`design-verify/host-base.css:19` 已核实 `--dsw-radius-sm: 8px` 存在。
- **问题一句话**：rev chip 与后续控件引用 `--ws-radius-sm`，但 `HOST_TOKEN` 未挂该名，变量解析失败、圆角回退为 0。
- **改法（文件 + 函数粒度）**：`src/client/ui/theme.ts` `HOST_TOKEN` 增加一行 `radiusSm: '--dsw-radius-sm'`。`cssVar` / `hostDeclarations` / `token` 由映射表自动派生，不改其他函数。`xs` / `panel` 两档本轮不挂（无组件引用，见第 5 节取舍 7）。
- **优先级**：P1。
- **改动面**：1 行映射；新增 1 条前端静态断言。
- **回归风险**：既有测试未引用该变量；`hostDeclarations` 既有断言只核对已列出的 token，不禁止新增项。
- **可验证断言**：新测试 `themeVars exposes radiusSm mapped to host token`：`themeVars('light')` 与 `themeVars('dark')` 输出中均含 `--ws-radius-sm: var(--dsw-radius-sm)`；`token.radiusSm` 等于 `var(--ws-radius-sm)`。
- **回退方式**：删除该行映射。

### J-02 状态色不作文字色：四处 `stateError` 文字改中性主色

- **来源**：`conformance-frontend.md` §1（行 56，文字/数字排版 · 偏差）：`plan-canvas.ts:314`、`controls.ts:388`、`param-block.ts:106`、`plan-inspector.ts:188`。
- **设计依据**：视觉规范 §2.6-11；状态色只用于描边、图标、状态圆点，文字一律 `label-primary` / `label-secondary`。
- **问题一句话**：失效提示、错误文案、解析失败提示、超限计数四处把 `stateError` 当文字色使用，违反状态色使用边界。
- **改法（文件 + 函数粒度）**：
  - `src/client/ui/plan-canvas.ts` 失效目录行（约 313-315）：描述行去掉 `style: { color: token.stateError }`，走默认 `textSecondary`/`textPrimary`；左侧圆点与行描边保留 `stateError`。
  - `src/client/ui/controls.ts` `Select` 错误文案（约 388）：Text 去掉 `stateError` 文字色；描边与 `role="alert"` 保留。
  - `src/client/ui/param-block.ts` `ParamBlock` 解析失败提示（106）：去掉 `stateError` 文字色。
  - `src/client/ui/plan-inspector.ts` 超限计数（约 188）：`overLimit` 计数文字改 `textPrimary`；警示靠描边/图标承载。`nearLimit` 的 `stateWarnLabel` 保留（它是独立 label token，不在本偏差清单）。
- **优先级**：P1。
- **改动面**：4 个文件各 1 行内；无函数签名变化。
- **回归风险**：既有 `ui-render.test.mjs` 无颜色断言；纯样式收敛，不改变节点结构与角色。
- **可验证断言**：新测试 `error copy does not use state-error as text color`：分别渲染失效目录行、错误态 `Select`、解析失败 `ParamBlock`，序列化标记中文字节点不含 `color: var(--ws-state-error)`；同时断言错误文案原文仍在（「实例失效 · 重选」/ 错误文案 /「无法解析为 JSON，显示原文」）。源码层补充 grep 核对：上述四处不再出现 `color: token.stateError`。
- **回退方式**：恢复四处 `color: token.stateError`。

### J-03 解除 confirmed 态写冻结，字段/条目编辑可进入 `revising`

- **来源**：`conformance-frontend.md` §4.3（行 119，状态与冻结 · 偏差）；`src/client/plan-page.ts:155,213`；`src/client/plan-selection.ts:45-47`。
- **设计依据**：落地方案 §5.4 行 451"已确认：控件可编辑但值未变"、行 452"修订中：主按钮保存修订"、行 455-465"`revising` 由 `dirty` 标志推导"；体验规范 §5.4 状态转移表。
- **问题一句话**：`frozen = planState === 'confirmed'`，`update/add/remove/undo/reset` 全部提前返回，`revising` 在 UI 上没有进入路径。
- **改法（文件 + 函数粒度）**：
  - `src/client/plan-page.ts`：`frozen` 派生改为仅 `archived` 态冻结；当前无 archived 数据通道，实际恒为 `false`。`update` / `add` / `remove` / `undo` / `reset` 五处 `if (frozen) return` 守卫移除。
  - `Inspector` 入参 `frozen` 传 `inspectorFrozen({ selected, preview }, false)`：预览态（`preview === true`）仍只读，confirmed/revising 的选中项可编辑。
  - `plan-selection.ts` `inspectorFrozen` 纯函数签名与语义不改；`derivePlanState` 的 dirty 推导保持现状（已能从 confirmed 推出 revising）。
  - 已归档态本轮无数据源，不引入 `archived` 分支（见第 4 节 B4）。
- **优先级**：P1。
- **改动面**：`plan-page.ts` 约 6 处早返回 + 1 处 props；无新文件。
- **回归风险**：`plan-selection.test.mjs` 直接以 `planFrozen=true/false` 调纯函数，断言不变；`plan-page.test.mjs` 骨架断言「确认并开始」按钮文案在 draft 空首帧不变；底栏「已确认 · 工具描述与提示已生效」notice 仅 confirmed 展示，保留。
- **可验证断言**：
  - 既有 `inspectorFrozen(next, false) === false` 断言保持通过。
  - 新测试 `inspector stays editable in confirmed state`：`inspectorFrozen({ selected: true, preview: false }, false) === false`；`inspectorFrozen({ selected: true, preview: true }, false) === true`（预览只读不回归）。
  - 页面层：`renderToStaticMarkup` 不派发事件，行为正确性以 typecheck + 纯函数断言为准；SSR 首帧（draft 空）标记中「确认并开始」按钮仍存在。
- **回退方式**：恢复五处 `if (frozen) return` 守卫与 `frozen` 传参。

### J-04 撤销按钮禁用态派生自 state，不再读 `useRef`

- **来源**：`conformance-frontend.md` §4.4（行 120，撤销 · 偏差 · 已知缺陷）；`src/client/plan-page.ts:104,178-181,217-222`。
- **设计依据**：落地方案 §4.1 撤销仅保留一步；体验规范 §4 步骤 1 撤销按钮在无历史时置灰。
- **问题一句话**：历史栈存在 `useRef` 里，渲染期读 ref 长度算 disabled，ref 变更不触发重渲染，禁用态滞后。
- **改法（文件 + 函数粒度）**：
  - `plan-page.ts`：历史栈由 `useRef<DraftEntry[][]>` 改为 `useState<DraftEntry[][]>([])`；`commitHistory` / `undo` / `reset` 内改用 `setHistory` 函数式更新。
  - 撤销按钮 disabled 读 `history.length === 0`。
  - 抽纯函数 `nextHistoryOnCommit(current: readonly DraftEntry[][], draft: DraftEntry[]): DraftEntry[][]` 与 `nextHistoryOnUndo(current)` 到 `plan-selection.ts`，组件只做 state 包装。
- **优先级**：P1。
- **改动面**：`plan-page.ts` 约 5 处；`plan-selection.ts` 加两个纯函数；新增 1 条纯函数单测。
- **回归风险**：既有测试不触碰撤销按钮；单步历史语义不变（压栈一步、撤销一步、重置清空）。
- **可验证断言**：新测试 `history state derives undo availability`：`nextHistoryOnCommit([], draftA)` 长度 1；`nextHistoryOnUndo([draftA, draftB])` 长度 1 且栈顶为 draftA；空栈 undo 返回空。SSR 首帧 history 为空，撤销按钮 disabled=true，与现状一致。
- **回退方式**：恢复 `useRef` 历史栈与 ref 读取。

### J-05 确认失败补 catch：草稿保留、role=alert 播报、成功文案带修订号

- **来源**：`conformance-frontend.md` §4.14（行 130，确认动作 · 偏差）；`src/client/plan-page.ts:232-265`。
- **设计依据**：体验规范 §7.5 写入失败分支；落地方案 §5.4 行 451-452；视觉规范主按钮态表。
- **问题一句话**：`submit` 无 catch，失败时不播报、不恢复可重试状态；成功文案未带修订号。
- **改法（文件 + 函数粒度）**：
  - `plan-page.ts` `submit`：`try` 内保留现有 fetch 链路；新增 `catch (err)`：`setSaving(false)`、`setNotice(err instanceof Error ? err.message : '确认失败，请重试')`；草稿本地保留（本地未发送态，不做回滚清空）。`finally` 中 `setSaving(false)` 保留，按钮恢复可点。
  - notice 容器：错误态挂 `role="alert"`；成功/信息态维持 `role="status"`。
  - 成功文案改为 `已确认，修订 ${body.plan.revision}`；修订中保存修订文案另走 revising 分支，本轮不改其文案。
  - 抽纯函数 `confirmNotice(planState, plan, error): { text, role }` 便于单测，放 `plan-page.ts` 同文件或 `plan-selection.ts`。
- **优先级**：P1。
- **改动面**：`plan-page.ts` 约 15 行；新增 1 条纯函数单测。
- **回归风险**：`plan-page.test.mjs` 骨架断言「确认并开始」在 draft 空首帧存在；成功路径既有行为（跳转 record、notice 文案）只改文案与修订号拼接，不改跳转。
- **可验证断言**：新测试 `confirmNotice maps success and error states`：成功 `plan.revision === 2` → 文案含「修订 2」、role `status`；失败 `error.message === '网络错误'` → 文案含「网络错误」、role `alert`。
- **回退方式**：移除 catch 与 role 分支，还原成功文案。

### J-06 检查器标签页补齐 `aria-controls` 与 `tabpanel` 语义

- **来源**：`conformance-frontend.md` §5.16（行 153，标签页 · 偏差）；`src/client/ui/record-inspector.ts:46,62,224`。
- **设计依据**：体验规范 §6.2 标签页表：`role="tablist"/"tab"/"tabpanel"`，`aria-selected`、`aria-controls`、`aria-labelledby`。
- **问题一句话**：tab 无 `aria-controls`，面板无 `role="tabpanel"` 与 `aria-labelledby`，读屏无法把标签与面板关联。
- **改法（文件 + 函数粒度）**：
  - `record-inspector.ts` `TabBar`：`useId` 生成 `panelId` 与各 tab `tabId`；tab 按钮补 `id={tabId}`、`aria-controls={panelId}`；面板容器补 `role="tabpanel"`、`aria-labelledby={activeTabId}`。
  - 不改 roving tabindex 与方向键切换（见第 4 节 B17）。
- **优先级**：P1。
- **改动面**：1 个文件约 20 行。
- **回归风险**：既有 `ui-render.test.mjs` 断言 `role="tablist"`、`aria-selected="true"`、三标签文案，均保留；新增属性不冲突。
- **可验证断言**：新测试 `inspector tabs wire controls to tabpanel`：call 级序列化标记含 `role="tabpanel"`；激活 tab 的 `aria-controls` 值与面板 `id` 相同；面板 `aria-labelledby` 指向激活 tab `id`。
- **回退方式**：删除新增的 id 与关联属性。

### J-07 两页补跳过链接，Tab 序第 1 位、键盘聚焦可见

- **来源**：`conformance-frontend.md` §6.1（行 180，跳过链接 · 缺失）；`src/client/ui/primitives.ts:202` `srOnlyStyle` 已定义未使用。
- **设计依据**：体验规范 §4.7 跳过链表；视觉规范 §4 序号 1/11。
- **问题一句话**：预设页与记录页均无"跳到画布 / 跳到检查器"跳过链接，键盘用户必须穿过多行目录才能到主区。
- **改法（文件 + 函数粒度）**：
  - `plan-page.ts` body 容器首子节点渲染两个链接：`跳到画布` → `#ws-plan-canvas`；`跳到检查器` → `#ws-plan-inspector`；画布容器与检查器容器补对应 `id`。
  - `record-page.ts` 首子节点渲染：`跳到步骤流程` → `#ws-record-flow`；`跳到检查器` → `#ws-record-inspector`；对应容器补 `id`。
  - 复用 `primitives.ts` 导出的 `srOnlyStyle`；链接默认屏内隐藏，`:focus-visible` 时移除隐藏定位（在 `theme.ts` 的 `themeCss` 追加一条 `.ws-skip-link:focus-visible` 规则，或内联样式配合宿主 focus 规则）。
- **优先级**：P1。
- **改动面**：2 个页面文件各约 15 行；`primitives.ts` 复用既有样式。
- **回归风险**：既有骨架/渲染测试不统计链接数；链接为静态 `<a>`，不挂事件。
- **可验证断言**：
  - 新测试 `plan page exposes skip links to canvas and inspector`：预设页标记含「跳到画布」「跳到检查器」，两个 `href` 指向的 `id` 在同一标记中存在。
  - 新测试 `record page exposes skip links to flow and inspector`：记录页标记含「跳到步骤流程」「跳到检查器」及对应锚点 `id`。
- **回退方式**：删除链接与容器 `id`。

### J-08 步骤框 `aria-describedby` 并入箭头条数标注

- **来源**：`conformance-frontend.md` §5.31（行 169，步骤框可访问名 · 偏差）；`src/client/ui/record-flow.ts:228`；`Edge` 标注在步骤框外侧。
- **设计依据**：体验规范 §6.2 步骤框表：`aria-describedby` 指向描述节点；视觉规范 §6 步骤框标注「N 条结果 / N 次调用」。
- **问题一句话**：步骤间箭头的"2 条结果"标注不在步骤框可访问名/描述内，读屏不可达。
- **改法（文件 + 函数粒度）**：
  - `record-flow.ts` `StepNode`：直接读取 `step.edgeLabel?.text`（`StepRecord` 已带该字段，`record-page.ts:229` 已从宿主 `EdgeLabel` 透传，无需新传值）；描述节点（`statusDescId` 对应）在状态文案后追加 `edgeLabel.text`。
  - 不改 `record-page.ts` 的数据装配链路。
- **优先级**：P1。
- **改动面**：`record-flow.ts` 一个组件约 8 行；`edgeLabel` 缺省时行为不变。
- **回归风险**：既有 `ui-render.test.mjs` 步骤框用例 `edgeLabel` 为空，「第 2 步」「aria-expanded」断言不变。
- **可验证断言**：新测试 `step node describedby includes edge label`：构造 `edgeLabel: { text: '2 条结果', failed: false }` 的步骤，步骤框 `aria-describedby` 指向的描述节点文本同时含状态文案与「2 条结果」。
- **回退方式**：移除描述节点对 `edgeLabel` 的追加。

### J-09（P1 收口补充）环境/实例错误码 chip 在胶囊与检查器可见、可复制

> 编号说明：原清单 P2 项中，错误码是拦截定位的唯一通道，上调为 P1。

- **来源**：`conformance-frontend.md` §5.20（行 159，拦截码 chip · 缺失）、§7.16（行 216，检查器错误码 · 缺失）；`src/client/ui/record-flow.ts:33,76`；`src/client/ui/record-inspector.ts:155-158`。
- **设计依据**：视觉规范 §6 被拦下态：空心描边 + ⊘ +「被拦下」+ 错误码 chip（11px mono）；`host-contract.md` §3 拦截码表。
- **问题一句话**：`CallRecord.blockCode` 已随数据下发，但胶囊与检查器都不渲染，被拦下的调用看不到错误码，也无法复制定位。
- **改法（文件 + 函数粒度）**：
  - `record-flow.ts` `CallPill`：`blockCode` 存在时，状态位旁渲染 chip：11px mono、`textSecondary`、0.5px `border`、padding `0 6px`、高 20px，文本为 code。
  - `record-inspector.ts` `CallPanel`：`blockCode` 存在时追加一行 `CopyableRow`，label `blockCode`，value 为 code，复用既有复制按钮。
- **优先级**：P1。
- **改动面**：2 个文件约 20 行。
- **回归风险**：既有胶囊用例 call 无 `blockCode`，不渲染 chip；`CopyableRow` 既有行为不变。
- **可验证断言**：新测试 `blockCode renders as chip and copyable row`：call 带 `blockCode="INSTANCE_MISMATCH"`，胶囊标记含该 code；检查器标记含 `CopyableRow` 标签「blockCode」与同值。
- **回退方式**：删除 chip 与 `CopyableRow` 行。

### J-10 目录分组标题：按四组归组渲染 `h2` + `aria-labelledby`

- **来源**：`conformance-frontend.md` §2.12（行 78，目录分组标题 · 缺失）、§7.21（行 221，分组语义 · 偏差）；`src/client/plan-page.ts:344-358`；`GROUP_LABEL` 已存在于 `plan-canvas.ts`。
- **设计依据**：视觉规范 §5.19 / §4.2 目录分组标题 14/500、上 12px 下 8px；体验规范 §1.3 IA 四组。
- **问题一句话**：目录条目扁平渲染，无分组标题与分组语义。
- **改法（文件 + 函数粒度）**：
  - 抽纯函数 `groupCatalog(entries: readonly CatalogEntry[]): Map<PluginGroup, CatalogEntry[]>` 到 `catalog.ts`，组顺序固定 `data / api / code / tool`。
  - `plan-page.ts` 目录段：每组渲染 `h2`（14/500，上 12 下 8，`id` 由 `useId` 生成）+ `<ul aria-labelledby={id}>`；组内无条目不渲染标题；组内保持原序。
- **优先级**：P1。
- **改动面**：`catalog.ts` 纯函数约 15 行；`plan-page.ts` 目录段约 30 行；新增 1 条纯函数单测。
- **回归风险**：骨架测试不查分组；条目集合与 `CatalogRow` props 不变。
- **可验证断言**：新测试 `groupCatalog preserves order and groups by plugin group`：混合两组条目归组正确、组内顺序不变；`GROUP_LABEL` 四组文案命中。
- **回退方式**：恢复扁平 `map` 渲染，删除 `groupCatalog`。

---

## 3. P2 清单（17 条）

### G-03 `argsRaw` 截断总长度固定在 4096 字符

- **来源**：`conformance-host.md` §5.7（行 138，参数摘要截断 · 偏差）；`src/workset/round.ts:142`。
- **设计依据**：`host-contract.md` §3 参数摘要上限 4096。
- **问题一句话**：`slice(4096) + '…'` 实际产出 4097 字符，省略号未计入上限。
- **改法**：`round.ts` `deriveRound` 中改为 `args.slice(0, MAX_ARG_CHARS - 1) + '…'`；保持 4096 上限常量名不变。
- **优先级**：P2。**改动面**：1 行 + 1 条宿主单测。**回归风险**：短参数既有断言不变。
- **可验证断言**：新测试 `argsRaw stays within 4096 characters`：构造 2000 字符 arguments，`argsRaw.length <= 4096`；截断值以「…」结尾。
- **回退方式**：还原 `slice(MAX_ARG_CHARS)`。

### J-11 两页主体 grid 补 20px 栏间距（栏宽比例不改）

- **来源**：`conformance-frontend.md` §2.1（行 69，三栏网格 · 偏差）、§2.3（行 76，记录页网格 · 偏差）；`src/client/plan-page.ts:495`、`record-page.ts:689`；`metrics.ts:23` `colGap` 已定义未引用。
- **设计依据**：视觉规范 §2.36 `gap: 20px`；§2.65 记录页 `gap: 20px`。
- **问题一句话**：两页 grid 未挂间距，栏与栏之间靠边框分隔，无 20px 槽宽。
- **改法**：两处 grid 规则加 `gap: METRICS.colGap`。栏宽 fr 化本轮不做（见第 5 节取舍 6）。
- **优先级**：P2。**改动面**：2 行。**回归风险**：既有 215/357 列宽与记录页 1fr/360px 不变。
- **可验证断言**：新测试 `page grids declare 20px column gap`：两页序列化标记的 grid 样式含 `gap: 20px`。
- **回退方式**：删除两处 `gap`。

### J-12 rev chip 规格对齐：高 20、padding 0 6、去描边、sm 圆角、11/400 mono secondary

- **来源**：`conformance-frontend.md` §3.19（行 109，修订号 chip · 偏差）；`src/client/plan-page.ts:269-278`。
- **设计依据**：视觉规范 §4.10 rev chip 表。
- **问题一句话**：chip 描边、padding、圆角变量、高度、字重/字号五处偏离规格。
- **改法**：`plan-page.ts` chip 样式：`height: 20`、`padding: '0 6px'`、去掉 `border`、`borderRadius: 'var(--ws-radius-sm)'`（依赖 J-01）、`fontSize: 11`、`fontWeight: 400`、`fontFamily: monoFont`、`color: token.textSecondary`。抽 `chipStyle` 常量便于断言。
- **优先级**：P2。**改动面**：1 个样式块约 10 行。**回归风险**：SSR 初始 `record=null`，chip 不渲染；既有测试不查 chip。
- **可验证断言**：纯函数/常量断言：`chipStyle.height === 20`、`chipStyle.padding === '0 6px'`、`chipStyle.borderRadius === 'var(--ws-radius-sm)'`；无 `border` 字段。
- **回退方式**：还原样式块。

### J-13 占位块恒渲染 1 个，草稿非空时不消失

- **来源**：`conformance-frontend.md` §3.13（行 103，占位块 · 偏差 · 已知缺陷）；`src/client/plan-page.ts:406-408`。
- **设计依据**：功能设计 §4.2 行 110；视觉规范 §2.38 画布始终保留一个虚线占位块。
- **问题一句话**：`PlaceholderBlock` 只在 `draft.length === 0` 时渲染，加入全部插件后占位块消失。
- **改法**：`plan-page.ts` 画布渲染段：占位块始终挂载；坐标取 `(positions.at(-1)?.y ?? 24) + blockHeight + 16`，`x=24`；空草稿时维持原坐标。`layout` 不为占位块分配可吸附坐标（坐标不落盘原则不变）。
- **优先级**：P2。**改动面**：约 8 行。**回归风险**：骨架测试无占位块断言；`CanvasNote` 测试独立。
- **可验证断言**：新测试 `placeholder block renders even when draft is non-empty`：构造 1 条 draft 的 SSR 标记仍含「拖入插件」，且标记中占位块仅 1 个。
- **回退方式**：恢复 `draft.length === 0` 条件渲染。

### J-14 目录搜索：左侧搜索图标、有值清除按钮、无结果回显关键词

- **来源**：`conformance-frontend.md` §3.18（行 108，搜索框 · 缺失）、§8.2（行 229，无结果空态 · 偏差）；`src/client/plan-page.ts:324-346`。
- **设计依据**：体验规范 §6.1 搜索框 `aria-label`；视觉规范目录搜索态。
- **问题一句话**：搜索框无图标与清除动作；无结果文案不回显关键词。
- **改法**：
  - input 外包 `position: relative` 容器；左侧 `Icon name="search"` 距左 8px；`query` 非空时右侧渲染 20×20 清除按钮，`onClick: () => setQuery('')`，`aria-label="清除搜索"`。
  - 无结果文案：`没有匹配「${query}」的插件或工具`，附「清除搜索」按钮。
  - 抽纯函数 `noResultText(query)` 到 `plan-selection.ts`。
- **优先级**：P2。**改动面**：约 25 行。**回归风险**：input 的 `aria-label="搜索插件或工具"` 保留。
- **可验证断言**：新测试 `noResultText echoes the keyword`：`noResultText('mysql')` 含「mysql」；清除按钮逻辑以代码核对（SSR `query` 空，按钮不渲染）。
- **回退方式**：还原裸 `input` 与既有空态文案。

### J-15 搜索命中工具名回传 `matchedTools`

- **来源**：`conformance-frontend.md` §3.5（行 95，目录行命中工具 · 偏差）；`src/client/plan-page.ts:348-357`；`CatalogRow` props 已含 `matchedTools`。
- **设计依据**：落地方案目录行：命中工具名在插件名下展开。
- **问题一句话**：`matchedTools` prop 定义了但调用处从不传值。
- **改法**：`plan-page.ts` 构造 `CatalogRow` 时，按 `query` 过滤 `entry.tools` 传 `matchedTools`；`query` 空时不传。抽纯函数 `matchedTools(tools, query)` 到 `catalog.ts`。
- **优先级**：P2。**改动面**：约 5 行 + 纯函数。**回归风险**：无 query 时行为不变。
- **可验证断言**：新测试 `matchedTools filters tool names by query`：`['database_query', 'database_update']`、query `query` → 命中名按包含匹配返回。
- **回退方式**：撤回 prop 传值。

### J-16 选中方块补第二通道底色（inset），不只靠描边

- **来源**：`conformance-frontend.md` §3.7（行 98，选中底 · 偏差）；`src/client/ui/plan-canvas.ts:225-228,265`。
- **设计依据**：视觉规范 §2 选中态：描边 + 底色 24% 派生；StepNode 头部选中已用 `surfaceInset`。
- **问题一句话**：选中方块背景恒为 `surfacePanel`，选中只靠描边，缺第二视觉通道。
- **改法**：`CanvasBlock` 选中时 `background: token.surfaceInset`，未选维持 `surfacePanel`。
- **优先级**：P2。**改动面**：1 行背景分支。**回归风险**：无颜色断言。
- **可验证断言**：代码核对 + 可选 markup 断言：选中块背景变量为 `--ws-surface-inset`。
- **回退方式**：还原 `surfacePanel`。

### J-17 请求头加载态改用 Skeleton 三行 + `aria-busy`

- **来源**：`conformance-frontend.md` §5.19（行 157，请求头加载态 · 偏差）；`src/client/ui/record-inspector.ts:105-107`。
- **设计依据**：视觉规范骨架态表；`Skeleton` 组件已带 `role="status"` / `aria-busy`。
- **问题一句话**：请求头加载分支渲染文本「正在取请求头…」，未用骨架。
- **改法**：`HeaderPanel` loading 分支改渲染 `<Skeleton rows={3} height={16} />`，移除文本。
- **优先级**：P2。**改动面**：3 行。**回归风险**：无既有断言该文本。
- **可验证断言**：新测试 `header loading renders skeleton`：`headerLoading=true` 标记含骨架条与 `aria-busy`。
- **回退方式**：还原文本分支。

### J-18 标签计数后缀（参数 N / 声明 N / 请求头 N）

- **来源**：`conformance-frontend.md` §5.15（行 152，标签计数 · 缺失）；`src/client/ui/record-inspector.ts:57-97`。
- **设计依据**：视觉规范检查器标签条：标签名 + 条目数后缀。
- **问题一句话**：三个标签不带条目计数。
- **改法**：`TabBar` 按当前 level 计算：参数标签 = 已解析参数条数；声明标签 = `declarations.length`；请求头标签 = 已加载 `fields.length`（未加载时不带后缀）。后缀以 `（N）` 形式追加在标签文案后。
- **优先级**：P2。**改动面**：约 15 行。**回归风险**：既有断言匹配子串「参数」「声明」「请求头」，追加后缀不破坏子串匹配。
- **可验证断言**：新测试 `tab labels carry entry count suffix`：call 级参数 2 项 → 参数标签含「参数 2」。
- **回退方式**：删除后缀拼接。

### J-19 常驻条 `interrupted` 态从步骤状态推导（`awaiting-approval` 仍 blocked）

- **来源**：`conformance-frontend.md` §5.4（行 141，常驻条模式 · 偏差）、§5.3（行 148，中断推导 · 部分）；`src/client/record-page.ts:299-303`。
- **设计依据**：`host-contract.md` §2 中断口径：没结果且步骤已收口 → `interrupted`；视觉规范常驻条三态 + 中断态。
- **问题一句话**：页面层只推 running/idle/has-blocked，宿主已算出的 `interrupted` 步骤状态未映射到常驻条。
- **改法**：抽纯函数 `deriveLiveMode(round: RoundView): 'running' | 'has-blocked' | 'interrupted' | 'idle'` 到 `record-page.ts` 同文件，优先级保持既有顺序：`round.open` → `running`；`totals.blocked > 0` → `has-blocked`（既有分支不动）；收口且 `steps.some(s => s.status === 'interrupted')` → `interrupted`；其余 `idle`。`awaiting-approval` 无事件形状，不推导（第 4 节 B3）。
- **优先级**：P2。**改动面**：约 10 行 + 纯函数单测。**回归风险**：`ui-render.test.mjs` 三态用例在 `LiveBar` 组件层，不受页面推导影响；既有 blocked/running/idle 三个分支判断条件不变。
- **可验证断言**：新测试 `deriveLiveMode maps interrupted steps`：全 done → `idle`；`open` → `running`；`totals.blocked > 0` → `has-blocked`；收口且有 interrupted 步骤 → `interrupted`。
- **回退方式**：还原既有三态推导。

### J-20 空态与文案对齐设计（五个子项）

- **来源**：`conformance-frontend.md` §8.1（行 224）、§8.2（行 229）、§8.5（行 234）、§8.6（行 237）、§8.9（行 244）、§8.12（行 253）、§8.17（行 262）。
- **改法（文件 + 粒度）**：
  - **J-20a** `plan-page.ts` 目录空态：标题「没有可用的插件」，副文案「插件需注册工作集条目才会出现在这里」；占位块保留（J-13）。
  - **J-20b** `record-flow.ts` 本轮无调用：文案「第 N 轮没有工具调用」；切轮次动作复用顶栏既有轮次下拉，不新增按钮。
  - **J-20c** `record-inspector.ts` 声明空态：「该步没有工具声明」。
  - **J-20d** `record-timeline.ts` `LaneView`：`rows` 为空时渲染空态文案「本轮没有可显示的调用」。
  - **J-20e** `plan-page.ts` 取数失败分支：补「重试」按钮，点击 `setTick(t => t + 1)` 重拉。
- **优先级**：P2。**改动面**：各 1–5 行。**回归风险**：既有记录页空态无渲染断言；文案替换不删节点。
- **可验证断言**：静态 markup 文案断言分别覆盖五个空态文本；J-20e 重试按钮 `aria-label="重新加载"`。
- **回退方式**：逐条还原文案/按钮。

### J-21 预设页底栏左右内边距 24px（对齐顶栏基线）

- **来源**：`conformance-frontend.md` §2.5（行 74，底栏基线 · 偏差）；`src/client/plan-page.ts:455`。
- **设计依据**：视觉规范 §2.26 主体 padding `0 24px 24px`。
- **改法**：底栏 `padding: '0 24px'`；移动端分支保留 16px。
- **优先级**：P2。**改动面**：1 行。**回归风险**：无。
- **可验证断言**：桌面档 SSR 标记底栏 padding 含 `24px`。
- **回退方式**：还原 `0 16px`。

### J-22 决策提示字数 live region 仅在跨阈值时写入，不逐字播报

- **来源**：`conformance-frontend.md` §7.19（行 219，计数播报 · 偏差）；`src/client/ui/plan-inspector.ts:178-189`。
- **设计依据**：体验规范 §6 播报节流：阈值跨越才播报，字符级变化不进 live region。
- **改法**：计数文本常驻可见；`aria-live` 仅在 `nearLimit || overLimit` 时挂 `polite`，常态 `undefined`。
- **优先级**：P2。**改动面**：1 行。**回归风险**：无。
- **可验证断言**：新测试 `hint counter live region activates near threshold`：字数 <180 时计数节点无 `aria-live`；≥180 时挂 `polite`。
- **回退方式**：恢复常驻 `aria-live`。

### J-23 未接入目录行移除 `tabIndex=-1`，保留 `aria-disabled`

- **来源**：`conformance-frontend.md` §3.4（行 94，未接入行可访问性 · 偏差）；`src/client/ui/plan-canvas.ts:90`。
- **设计依据**：体验规范 §6.2：不可用控件用 `aria-disabled`，不用 `tabindex=-1` 移出 Tab 序。
- **改法**：`CatalogRow` 去掉 `tabIndex: disabled ? -1 : 0`，恒 `tabIndex: 0`；`aria-disabled` 与 `onClick/onKeyDown` 的 disabled 守卫保留。
- **优先级**：P2。**改动面**：1 行。**回归风险**：无 tabindex 既有断言。
- **可验证断言**：disabled 行标记含 `aria-disabled="true"`，不含 `tabindex="-1"`。
- **回退方式**：恢复 `tabIndex` 分支。

### J-24 环境选择器下方常驻副文案

- **来源**：`conformance-frontend.md` §4.18（行 133，环境副文案 · 偏差）；`src/client/plan-page.ts:296-306`。
- **设计依据**：功能设计 §4.5 环境全页唯一；体验规范顶栏环境段。
- **改法**：Select 下方常驻 `Text size 12 secondary`：「全页唯一。切换后已选实例会重新校验。」
- **优先级**：P2。**改动面**：1 行。**回归风险**：无。
- **可验证断言**：预设页标记含该副文案。
- **回退方式**：删除文案行。

### J-25 加载态与禁用态不叠加 opacity

- **来源**：`conformance-frontend.md` §1（行 58，禁用态 · 偏差）；`src/client/ui/controls.ts:124-134`。
- **设计依据**：视觉规范禁用态表：禁用走 muted 底 + secondary 文字，不用透明度；透明度仅用于加载过渡。
- **改法**：`loadingStyle` 仅在 `props.loading === true && props.disabled !== true` 时挂；禁用分支走 muted 底，不叠 opacity。
- **优先级**：P2。**改动面**：1 行条件。**回归风险**：既有按钮/Select 禁用样式断言不受影响。
- **可验证断言**：纯样式函数（如抽出 `buttonMuted(props)`）单测：`disabled=true` 时样式对象不含 opacity 字段。
- **回退方式**：恢复原条件。

### J-26 泳道表补 `aria-colcount` 与块/行首列 `aria-colindex`

- **来源**：`conformance-frontend.md` §7（行 209，泳道表格语义 · 偏差）；`src/client/ui/record-timeline.ts:387,414,456`。
- **设计依据**：体验规范 §6.2 / 视觉规范 §5.11：泳道 `role=table` + `rowcount`；行 `row`；行首 `rowheader`；块 `gridcell` + `aria-colindex`；表补 `aria-colcount`。
- **问题一句话**：表无 `aria-colcount`，块与行首列未标列位置，读屏不可知块在哪一列。
- **改法（文件 + 函数粒度）**：
  - `record-timeline.ts` `LaneView`：table 节点补 `aria-colcount={2}`（行首列 + 轨道列）；`LaneRowHeader` 补 `aria-colindex={1}`；`LaneBlock` 保留既有 `button` 交互语义（不改 `gridcell` 角色，避免破坏选中/复制的按钮键盘路径），补 `aria-colindex={2}`。
  - 不调整行首列与轨道区的 DOM 拆分结构。
- **优先级**：P2。**改动面**：1 个文件约 5 行属性。
- **回归风险**：既有 `ui-render.test.mjs` 泳道用例（若有）不断言列属性；按钮角色与 `aria-label` 全量信息不变。
- **可验证断言**：新测试 `lane table declares column count and column indexes`：泳道标记含 `aria-colcount="2"`；行首列与块分别带 `aria-colindex="1"` / `aria-colindex="2"`。
- **回退方式**：删除新增列属性。

---

## 4. 明确不做与已知降级

### 4.1 宿主能力缺口（blocked，本轮不做，只在文档/文案层降级）

| 编号 | 事项 | 来源 | 不做理由 | 降级现状与代价 |
|---|---|---|---|---|
| B1 | 实例选项拉取、实例失效红点、`instanceInvalid` 校验接线 | 前端 §3.2/3.3/3.12/4.6/4.9；host §3.10；D6 | `WorksetEntry.validate` 无 HTTP 出口，客户端拿不到实例有效性 | 检查器实例段空态；方块不出现失效红点；未处理实例失效不阻断确认。代价：失效实例需用户肉眼核对 |
| B2 | 环境枚举与切换确认浮层；`envUnreachable` 校验 | 前端 §4.5/4.6；host §3.9；D5 | 无 `ctx.environments` 服务包，无可枚举注册表 | 环境控件置灰固定 `local`；代价：跨环境错配只能靠 guard 事后拦截 |
| B3 | 审批竖带、`awaiting-approval` 常驻态、审批事件采集 | 前端 §5.2/5.4；host §3.2；B8 | alpha.2/alpha.4 日志无审批事件形状；`dsh-user-approval` 事件未接入采集 | 审批带恒空；常驻条不出现等待审批态。代价：审批中的调用在时间线/常驻条上不可识别 |
| B4 | `archived` 第四态与归档动作 | 前端 §4.2；落地 §5.4 | 无归档事件/动作通道；本插件不提供归档入口 | 页面只有 draft/confirmed/revising 三态；代价：归档后只读语义无法表达 |
| B5 | `tools/result` / `tools/change` / `environments/change` 事件订阅 | host §5.2；D2 | 客户端无事件订阅口，现有 500ms 轮询仅在本轮未收口且页面可见时跑 | 刷新延迟上限 500ms；代价：流式体感不及事件驱动；等宿主给客户端事件通道再换 |
| B6 | 六个平行插件注册 `worksetEntries` | host §3.10；D4 | 不改对方包；`toolsFor` 注册表恒空，guard includes 恒假 | 目录靠工具名前缀自动发现；代价：分组为启发式，未识别工具落「工具」组 |
| B7 | `unlogged`（桥接调用不落盘）识别 | 前端 §5.13；B5 | 桥接调用不带 `log`，日志无痕迹 | 步骤计数与调用计数不包含桥接调用；代价：跨插件父子边与未落盘调用不可见 |
| B8 | 敏感参数标志（插件自报 `sensitive`）接线 | 前端 §5.21；B6 | 注册条目未接入，`pluginSensitive` 为空 | 脱敏仅按键名规则；代价：插件自报敏感字段可能漏脱敏 |
| B9 | 提示"未生效"回读标记 | 前端 §3.11；B7 | 无写后读回通道，`hintIneffective` 恒 false | 决策提示只显示"模型可见 · 已写入会话日志"；代价：提示未被采纳时页面无标记 |
| B10 | 插件卸载判定与"未接入"tooltip 数据源 | 前端 §3.6；B4/B7 | 无插件生命周期事件与注册表 | 目录恒按已接入渲染；代价：已卸载插件不显示未接入态 |
| B11 | 步骤级输入三类条目（结果条数 / 用户消息 / 注入集变化） | 前端 §5.24；host §5.5 | `RoundStepView` 数据形状不含这些字段；用户消息不落轮次派生 | 检查器「输入」标签只渲染参数；代价：步骤粒度的上下文变化不可见 |
| B12 | 目录"最近使用"排序 | 前端 §4.17；B7 | 无使用历史信号 | 目录按注册/自动发现原序；代价：高频插件不前置 |
| B13 | 阻断原因列表 + 点击定位到条目 | 前端 §4.9 | 依赖 B1 的实例/环境校验数据 | 底栏不列阻断清单；代价：被拦下原因需逐条进检查器查看 |
| B14 | 实例参数回读补写、请求头值回显 | host §2.8/2.9；D1 | 策略前参数已深度冻结；请求头旁观位按设计只给字段名 + 字节数 | 保持现状；代价：不能在页面看到原始参数值与请求头值 |
| B15 | 键盘加入插件等价物 | 前端 §6.13；未决项 §10.6 | 待主理人裁决；用户 2026-12-07 已裁决仅拖拽，代码按裁决实现，不改回 | 加入路径只有目录点选/拖拽；代价：纯键盘用户不能加入插件 |
| B27 | 记录页"无已确认方案"独立空态分支与"去预设"动作 | 前端 §8.5；`/state` 路由已在 `routes.ts:75-85` | 需在记录页取数链路补 `/state` 请求装配与空态分支，属取数链路改动；本轮只做单点静态项 | 未确认方案进入记录页时只落到"本轮无调用"口径；代价：空态提示不能区分"没确认过方案"与"确认了但本轮没调用" |

### 4.2 交互/手感项（本轮不做：无 jsdom 事件测试，回归不可静态验证）

| 编号 | 事项 | 来源 | 不做理由 | 代价 |
|---|---|---|---|---|
| B16 | 拖出画布移除方块 | 前端 §4.8 | 拖拽命中区与落点判定需事件/坐标验证，SSR 断言覆盖不到 | 移除只能用方块 × 按钮 |
| B17 | 画布拖拽平移（`panX/panY`/`onPan`） | 前端 §3.16 | `onPan` 为空；平移手感与边界需真机/事件测试 | 超宽目录/方块超出视口时不可拖动平移 |
| B18 | 下拉键盘导航（Arrow 键移动、`aria-activedescendant`、选项陷阱） | 前端 §6.7；体验 §6.2 下拉表 | 自定义 combobox 需高亮项状态 + 焦点管理，无 jsdom 无法写事件级断言 | 键盘用户在实例/环境/轮次下拉内只能鼠标点选 |
| B19 | 方块/胶囊方向键与 Home/End；Tab 栏左右方向键 roving | 前端 §6.4/6.5/6.8 | 焦点移动复合控件，事件级回归不可静态验证 | 长列表键盘穿行成本高 |
| B20 | 快捷键：Ctrl/Cmd+Z 撤销、Ctrl+C 复制、`/` 聚焦搜索、`1/2` 视图切换 | 前端 §6.9/6.10/6.11 | 全局键监听需事件测试；本轮无挂载环境 | 快捷键全部不可用，功能均有鼠标等价路径 |
| B21 | 泳道 >6 行截断与标注 | 前端 §5.8 | 平行插件固定 6 件，当前不存在超 6 行场景 | 若未来插件数 >6，泳道行会溢出轨道 |
| B26 | `createAnnouncer` 5s 节流播报接线 | 前端 §5.5；§11.5 死代码 | 普通完成/中断的播报触发时机与事件挂钩，需事件级或实机复核；纯函数保留在 `live-bar.ts` 备用 | 普通完成不进 live region；失败/拦下/轮次切换已有 `announcement` 兜底；代价：完成态读屏不可知 |

### 4.3 有意保留的偏离（不改动，记录在案）

| 编号 | 事项 | 现状口径 | 保留理由 |
|---|---|---|---|
| B22 | 轮次下拉一次取全轮，不分页 | `/rounds` 返回全部轮次统计 | 日志在宿主内存，单会话轮次数远小于一页；分页只多一次请求。轮次上千后再加 `rounds?before=&limit=` |
| B23 | 客户端 500ms 轮询 | 仅本轮未收口且页面可见时跑，收口即停 | 无事件订阅口（B5）；轮询频率与 250ms 去抖的差异列入装机后核对 |
| B24 | 六个平行插件前缀自动发现 | 注册声明出现后压过自动发现（`mergeCatalog` 有单测） | 宿主目录接缝未接入前的兜底；正式注册后自动发现退位 |
| B25 | 移动端 `<720` 单列全部 deferred 项 | 前端 deferred 清单 7 条 | 本轮边界明确不做 <720；桌面档与 720–1199 档既有行为不回归 |
| B28 | 缩放控件与右下标注的左右相对位置 | 前端 §3.17 | 相对位置需装机后对照标注实测；本轮只随 J-01 把圆角 fallback 切到 sm token，位置不动 | 控件当前在标注右侧；代价：与设计"标注左侧 12px"的相对关系待装机复核 |
| B29 | 选中底 24% 派生色超 20% 上限 | 前端 §1 行 54 | 落地 §3.2 为实机对比度求解取值；下调比例需重新核对深浅底对比度，本轮无对比度复核手段 | 选中填充略超规范 20% 上限；代价：宿主主题派生时填充权重略高 |
| B30 | 落地 §3.1 圆角 token 命名回填 | 前端 §10.2 | 代码已按视觉 §4.1 `--dsw-radius-*` 命名；`--dsw-border-radius-*` 仅存在于落地文档，属文档回填项，不改代码 | 落地文档命名与代码不一致；代价：后续读文档者需以视觉规范命名为准 |

---

## 5. 高争议项取舍表

| # | 争议项 | 取舍 | 依据 | 不做/降级的代价 |
|---|---|---|---|---|
| 1 | 只读（readOnly）是否进 guard 强制执行 | **不做**。本轮只读在提示词段与页面开关层表达；guard 不拒绝调用 | 插件声明里没有"工具读写分类"信号，guard 无法判定一个工具调用是查询还是写操作；强制拒绝的语义（拒哪类、误拒谁）设计未定义；高误伤风险 | 勾了只读的条目，其工具在环境/实例核对通过后仍可执行；只读约束只落在模型提示，不构成硬拦截 |
| 2 | `INSTANCE_UNKNOWN` 提示 vs 拒绝 | **本轮保持拒绝**，不翻成"提示" | guard 返回类型只能是 `string \| ToolGuardDenial \| undefined`，没有文本回传通道，"提示"送不到模型或页面；`host-contract.md` §4 已把"方案要求实例但参数缺字段"定为 `INSTANCE_UNKNOWN` 拒绝码。功能设计 §6.4 第 3 层"提示而非拒绝"与 host-contract 口径冲突，需主理人先裁文档口径 | 缺实例参数的调用被拦下，可能误伤不依赖实例的工具；当前仅对自报 `instanceArg` 的插件生效，影响面受限 |
| 3 | 确认时是否补写模型可见 `user/message` | **不做，降级**：方案范围只经系统提示词段承载，不写 `user/message` | `user/message` 是 surface 事件，必须满足 `surfaceOp` / `sourceEventSeqs` / 消息不变量契约；本仓无既有写入范例，也没有 derived history 测试可用；写错会污染模型上下文，且本轮不装机验证 | 模型上下文里没有一条用户口吻的方案摘要陈述；环境/插件/工具数/约束只出现在动态提示段，跨轮可见性弱于一条用户消息 |
| 4 | confirm 幂等与并发 | **幂等做（G-01），并发锁/CAS 不做** | 单进程内 Node 事件循环串行，`authorize`/`handle` 同步执行，`revision` 单调递增；幂等比较是纯函数、可单测。跨进程锁、CAS 版本号不在本插件控制面 | 两个并发确认在 read→write 交错窗口可能写出同 revision；单进程内该窗口不可达，崩溃重放场景本轮不覆盖 |
| 5 | revision 取"日志尾部最新"还是"数值最大" | **做数值最大（G-02）**，并列取尾部 | `host-contract.md` §1 行 8 明文"修订号最大的那条生效"；尾部口径在乱序写入/重放后会取到老方案 | 若日志混入高 revision 脏数据，最大口径优先取高号（`parsePlanData` 已过滤非法 data）；与"尾部即最新"的直觉不同 |
| 6 | 预设页三栏 `18fr/52fr/30fr` 与 `gap: 20px` 是否改 | **gap 20 做（J-11）；fr 比例不改** | 固定 215/357 已对齐 1280 推导值；fr 化改变中栏弹性，非 1280 宽度下的布局回归没有实机验证手段，属高风险大改 | 非 1280 宽度下，中栏与设计推导比例不一致；槽宽已对齐 |
| 7 | `--ws-radius-*` token 补齐 | **仅补 `radiusSm`（J-01）**；`xs` / `panel` 不挂 | `host-base.css` 已核实 `--dsw-radius-sm: 8px` 存在；`xs`/`panel` 当前无组件引用，theme.ts 铁律是"不存在的 token 一个都不用"，未核实前不挂 | `xs`/`panel` 两档仍无本作用域 token 来源；当前无使用点，不产生可见缺陷 |
| 8 | confirmed 态是否允许编辑进 `revising` | **做（J-03）** | 落地 §5.4 行 451"已确认：控件可编辑但值未变"、行 455-465 `revising` 由 dirty 推导；现状冻结导致 revising 无进入路径，状态机不成立 | 确认后草稿可被直接改；改动必须经「保存修订」落盘才递增 revision；与"确认即锁"的保守行为不同，误改后可用「放弃修订」退回 |
| 9 | 跳过链接与下拉键盘导航 | **跳过链接做（J-07）；下拉键盘导航不做（B18）** | 跳过链接是纯静态标记，SSR 可断言；下拉 combobox 需高亮状态 + 焦点管理，无 jsdom 无法写事件级断言，回归不可静态验证 | 键盘/读屏用户在下拉内只能鼠标点选；跳过链接可先直达主区，缓解穿行成本 |

---

## 6. 实施顺序与每步断言

每步一个 commit；commit 前在 `G:\ai\DSH\dsh-workset` 执行 `npm run check`，必须全绿（typecheck + 33 既有测试 + build 末尾 `DSH spec conformance OK`）。新增测试只加不改既有断言。

| 步骤 | 编号 | commit message 建议 | 本步断言（测试名 + 期望） |
|---|---|---|---|
| 1 | G-02 | `fix(workset): 生效方案按修订号最大取值，并列取日志尾部` | `latest plan wins by revision, not by log tail`：rev2 在 seq1、rev1 在 seq3，返回 revision 2 |
| 2 | G-01 | `feat(workset): 确认同方案短路返回，不重复落记录、不递增修订号` | `confirm with an unchanged plan reuses the existing revision`：重复提交 revision 不变、记录不追加 |
| 3 | G-03 | `fix(workset): 参数摘要截断总长固定 4096 字符` | `argsRaw stays within 4096 characters`：截断后长度 ≤ 4096 且以「…」结尾 |
| 4 | J-01 | `feat(theme): 补齐 radius-sm 宿主圆角 token 映射` | `themeVars exposes radiusSm mapped to host token`：明暗两套 vars 均含 `--ws-radius-sm: var(--dsw-radius-sm)` |
| 5 | J-02 | `fix(ui): 状态色不作文字色，四处错误文案改回中性主色` | `error copy does not use state-error as text color`：文字节点不含 `color: var(--ws-state-error)`，错误文案原文仍在 |
| 6 | J-11 | `style(plan,record): 两页主体 grid 补 20px 栏间距` | `page grids declare 20px column gap`：两页 grid 标记含 `gap: 20px` |
| 7 | J-21 | `style(plan): 底栏左右内边距对齐 24px 基线` | 桌面档底栏 padding 含 `24px` |
| 8 | J-25 | `fix(controls): 加载态透明度不与禁用态叠加` | `buttonMuted excludes opacity when disabled`：disabled 样式对象不含 opacity |
| 9 | J-23 | `fix(catalog): 未接入行用 aria-disabled，不移出 Tab 序` | disabled 行含 `aria-disabled="true"`，不含 `tabindex="-1"` |
| 10 | J-12 | `style(plan): rev chip 对齐高度/内边距/圆角/字号规格` | `chipStyle` 常量：height 20、padding `0 6px`、radius `--ws-radius-sm`、无 border |
| 11 | J-13 | `fix(plan): 占位块恒渲染一个，草稿非空时不消失` | `placeholder block renders even when draft is non-empty`：1 条 draft 下标记仍含「拖入插件」且仅 1 个 |
| 12 | J-14 | `feat(plan): 搜索框补图标、清除按钮与无结果关键词回显` | `noResultText echoes the keyword`：文案含查询关键词 |
| 13 | J-10 | `feat(plan): 目录按四组归组渲染分组标题与分组语义` | `groupCatalog preserves order and groups by plugin group`：归组正确、组内原序不变 |
| 14 | J-15 | `feat(catalog): 搜索命中工具名回传 matchedTools` | `matchedTools filters tool names by query`：按包含匹配返回命中名 |
| 15 | J-16 | `fix(canvas): 选中方块补 inset 底色第二视觉通道` | 选中块背景变量为 `--ws-surface-inset`（代码核对 + markup 断言） |
| 16 | J-17 | `fix(inspector): 请求头加载态改用三行骨架` | `header loading renders skeleton`：loading 标记含骨架条与 `aria-busy` |
| 17 | J-18 | `feat(inspector): 检查器标签补条目计数后缀` | `tab labels carry entry count suffix`：2 项参数时参数标签含「参数 2」 |
| 18 | J-19 | `feat(record): 常驻条中断态从步骤状态推导` | `deriveLiveMode maps interrupted steps`：四种推导结果分别为 running/has-blocked/interrupted/idle |
| 19 | J-20 | `fix(empty-state): 五处空态文案与重试动作对齐设计` | 五个空态文本断言通过；预设页失败分支含 `aria-label="重新加载"` 按钮 |
| 20 | J-22 | `fix(inspector): 字数 live region 仅跨阈值时播报` | `hint counter live region activates near threshold`：<180 无 aria-live，≥180 挂 polite |
| 21 | J-24 | `feat(plan): 环境选择器下方常驻全页唯一副文案` | 预设页标记含「全页唯一。切换后已选实例会重新校验。」 |
| 22 | J-06 | `feat(a11y): 检查器标签页补 aria-controls 与 tabpanel 语义` | `inspector tabs wire controls to tabpanel`：激活 tab `aria-controls` 与面板 `id` 一致，面板 `role="tabpanel"` |
| 23 | J-08 | `fix(a11y): 步骤框 describedby 并入箭头条数标注` | `step node describedby includes edge label`：描述节点含条数标注文本 |
| 24 | J-26 | `feat(a11y): 泳道表补列计数与块/行首列列索引` | `lane table declares column count and column indexes`：表 `aria-colcount="2"`，行首列 `aria-colindex="1"`，块 `aria-colindex="2"` |
| 25 | J-09 | `feat(record): 拦截错误码在胶囊与检查器可见且可复制` | `blockCode renders as chip and copyable row`：胶囊与检查器均含 `INSTANCE_MISMATCH`，检查器有 blockCode 复制行 |
| 26 | J-07 | `feat(a11y): 两页补跳过链接，Tab 序首位` | `plan page exposes skip links to canvas and inspector` / `record page exposes skip links to flow and inspector`：链接 href 指向同页存在的锚点 id |
| 27 | J-04 | `fix(plan): 撤销历史栈改 state 驱动，禁用态不再滞后` | `history state derives undo availability`：commit/undo/空栈长度与栈顶正确 |
| 28 | J-03 | `fix(plan): 解除 confirmed 写冻结，编辑可进入 revising` | `inspector stays editable in confirmed state`：非预览 confirmed 选中项可编辑；预览仍只读 |
| 29 | J-05 | `fix(plan): 确认失败补 catch 与 alert 播报，成功文案带修订号` | `confirmNotice maps success and error states`：成功文案含修订号、role status；失败文案含错误信息、role alert |

顺序约束：步骤 10 依赖步骤 4（radiusSm token）；步骤 13 与 14 同目录段，先归组后传命中工具；步骤 28 在 27 之后（解冻后撤销历史才会被走到）；步骤 29 最后（失败路径修正不影响前面已落地的成功路径）。

---

## 7. 风险与回退

### 7.1 回归风险点名

| 风险点 | 涉及既有测试/行为 | 缓解 |
|---|---|---|
| G-01 幂等比较口径错误，误把不同方案判为相同 | `host.test.mjs` 确认链路测试（空 store，不进分支）；既有 `written` 断言不受影响 | 比较键固定 `plugin+instanceId`；工具名集合比派生结果；新增单测覆盖"条目顺序不同但集合相同"与"hint 不同判为不同"两个反例 |
| G-02 最大口径与既有缓存扫描假设冲突 | `plan store reads the newest valid record from the log and caches it`（rev2 即最大值，结果不变） | 仅改选取排序，不改事件遍历与缓存结构 |
| J-03 解冻后预览态被误改 | `plan-selection.test.mjs` 预览只读断言；`inspectorFrozen` 纯函数不改 | 预览守卫保留在 `inspectorFrozen`；confirmed/revising 才放开 |
| J-04 历史栈 ref→state 引入闭包过期 | 无既有 undo 测试；单步历史语义简单 | 抽出纯函数计算栈变化，组件只做 state 包装；SSR 首帧空栈行为与现状一致 |
| J-05 catch 吞掉非预期错误 | 既有成功路径跳转 record | catch 只包 fetch 链路；错误文案保留原始 message；`finally` 恢复 saving |
| J-10 归组渲染改变目录 DOM 顺序 | 骨架测试不查顺序；`mergeCatalog` 单测在 host 侧 | 组内保持原序；组顺序固定 `data/api/code/tool` |
| 样式类改动（J-02/11/12/16/21/25）影响既有渲染快照 | `ui-render.test.mjs` 无颜色/尺寸断言 | 只收敛样式，不删节点、不改角色与文案原文 |

### 7.2 通用回退

- 每步独立 commit，回退单步用 `git revert <commit>`；不做跨步回滚。
- 纯函数新增项（`samePlan` / `groupCatalog` / `matchedTools` / `deriveLiveMode` / `confirmNotice` / `nextHistoryOn*`）随调用方 commit 一并进入，回退时函数与调用点同时删除。
- 样式与文案类改动无持久状态，回退不影响会话日志。
- 本轮不新增持久化字段、不改记录 schema、不改路由契约；回退不产生数据迁移。

### 7.3 不在本轮覆盖的验证

- 装机真机：滚动跟随手感、聚焦环可见性、主题切换瞬间、拖放手感、>12 方块平移。
- 压测：>200 / >1000 调用的帧时间与内存。
- 数据形态：审批带、`unlogged`、实例失效红点、环境枚举。
- 以上均在 `npm run check` 之外，属装机后再测清单。

---

## 8. 工作量估算

| 类别 | commit 数 | 单步人日 | 小计 |
|---|---|---|---|
| 宿主侧纯函数/路由（G-01/02/03） | 3 | 0.15 | 0.45 人日 |
| 前端 token/样式/文案（J-01/02/11/12/13/14/15/16/17/18/20/21/22/23/24/25） | 16 | 0.10 | 1.6 人日 |
| 前端可访问性静态项（J-06/07/08/10/26） | 5 | 0.15 | 0.75 人日 |
| 前端状态机/行为项（J-03/04/05/09/19） | 5 | 0.25 | 1.25 人日 |
| 缓冲：typecheck 排错、既有测试复核、文档对齐 | — | — | 0.5 人日 |
| **合计** | **29 commits** | — | **约 4.6 人日**（区间 4–5 人日） |

- 测试新增：宿主 3 条，前端纯函数/静态标记约 25 条；既有 33 条断言不改语义。
- 六个平行插件包零改动；无宿主仓库文件改动。
