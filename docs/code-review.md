# 代码评审报告 · `fedf866..HEAD`（R-01 … R-10）

> 2026-12-16 口径更新：「确认失败回滚草稿、失败清空 undo」已不适用——`confirmOutcome` 失败分支现为保留 `draft` 与 `history`，不回滚 `committed`；以此为准的是当前代码与 `docs/ui-conformance.md`，下文 §0 / §1 / §3 / §7 / §8 涉及回滚的表述均保留为当年评审记录。
> 旧测试名 `confirmOutcome maps success and error states` 已更名为 `confirmOutcome 成功保留草稿；失败也保留草稿与撤销历史，不回滚用户输入`（`test/plan-selection.test.mjs:123`）。

> 2026-12-09 变更提示：条目级「权限 / 只读」段与 `readOnly` 字段已整体删除。下文凡引用"只读开关 / readOnly 判等"的条目均为历史评审记录，当前代码已无该控件与字段。

- 评审范围：`git diff fedf866..HEAD`，10 个提交，对照 `docs/design-gap-plan.md` R-01…R-10。
- 评审方式：静态读码 + 纯函数/SSR 测试断言核对；未装机、未跑端到端、未压测、未改任何代码与其他 docs。
- 测试枚举（`node --test` 用例数，静态统计）：基线 33（host 18 / plan-selection 5 / plan-page 3 / ui-render 6 / client 1），当前 49（host 22 / plan-selection 9 / plan-page 6 / ui-render 11 / client 1），新增 16 条，与合稿 §4 下限一致。
- 严重度定义：**blocker** 阻断合入（数据错误 / 安全 / 契约破坏）；**major** 合稿断言未落地或存在可复现缺陷，合入前应修；**minor** 缺陷真实存在但影响面有限；**nit** 风格 / 冗余 / 边界，可不修。

## 0. 结论

- **是否可以合入**：有条件合入（复评前初判）。功能主路径（解冻状态机、失败回滚、幂等短路、最大修订号、截断、ARIA 关联、跳过链接骨架）均已落地，既有 33 条断言未见语义改写；但初评存在 **3 条 major** 需在合入前处理（提交中未冻结、非 ready 态跳过链接悬空且测试未校验锚点、解析失败态丢失非颜色通道）。**复评后结论见 §8：三条 major 已闭环，最终可合入。**
- **计数**：复评后 blocker **0** ｜ major **0** ｜ minor **8** ｜ nit **9**（复评前初评：blocker 0 ｜ major 3 ｜ minor 9 ｜ nit 11；见 §8.5）。
- **必须修清单**（逐条详见 §6）：
  1. `src/client/plan-page.ts:480` — 提交中（`saving === true`）检查器未冻结，合稿 R-03 改法 2 要求的"提交中只读"未落地。
  2. `src/client/plan-page.ts:541-542`、`src/client/record-page.ts:706-707` — 骨架 / 错误 / 空态下跳过链接仍渲染但目标容器不存在；两条 SSR 测试只断言 `href`，未断言同标记内存在目标 `id`（R-10 可验证断言未被测试覆盖）。
  3. `src/client/ui/param-block.ts:100-108` — 去掉状态色文字后，解析失败态无图标 / 无描边 / 无 `role=alert`，唯一状态通道被移除（R-01 遗留的 a11y 缺口）。
- **最严重的一条**：第 1 条（提交中未冻结）。影响：确认请求在途期间，用户仍可改实例 / 只读 / 提示；成功响应回来后草稿被服务端方案覆盖，失败回滚到 committed，在途编辑可能被静默丢弃，且与合稿"提交中保持只读"的明确口径不符。

## 1. 逐 R 条目核对表

| R 编号 | 合稿断言是否落地 | 证据（文件:行 + 测试名） | 问题 | 严重度 |
| --- | --- | --- | --- | --- |
| R-01 颜色与 token | 部分 | `src/client/ui/theme.ts:60`（`radiusSm: '--dsw-radius-sm'`）；`src/client/plan-page.ts:311`（`borderRadius: token.radiusSm`）；四处文字色移除：`src/client/ui/controls.ts:388`、`src/client/ui/param-block.ts:106`、`src/client/ui/plan-canvas.ts:310-314`、`src/client/ui/plan-inspector.ts:184-189`。测试：`ui-render.test.mjs:147-151` `themeVars exposes radiusSm mapped to host token`；`ui-render.test.mjs:158-184` `error copy does not use state-error as text color`。保留通道已核实：描边 `plan-canvas.ts:223-228` / `controls.ts:356-357` / `plan-inspector.ts:163`；圆点 `plan-canvas.ts:278-291`；`aria-invalid` `plan-canvas.ts:252` / `controls.ts:342-343` / `plan-inspector.ts:152`；`role=alert` `controls.ts:387`。 | ParamBlock 解析失败分支无任何第二通道（见 §6-M3）。 | major |
| R-02 预设页栅格 | 是 | `src/client/plan-page.ts:81-99` `planGridStyle`：三栏 `215px minmax(0, 1fr) 357px`、两栏 `215px minmax(0, 1fr)`，`gap: METRICS.colGap`（20，`metrics.ts:23`），`padding: 0 24px 24px`（`metrics.ts:22` gutter=24）；mobile 分支无 gap/padding。测试：`plan-page.test.mjs:55-67` `plan page grid declares 20px column gap and 24px body padding`（三栏 / 两栏 / mobile 三档均断言）。 | 无阻塞问题。 | — |
| R-03 状态机解冻 | 部分 | 纯函数：`src/client/plan-selection.ts:72-74` `isDirty`、`77-84` `derivePlanState`、`87-89` `canUndo`、`92-99` 两个 history 栈函数；接线：`plan-page.ts:186` 状态推导、`209-257` 五个处理器移除 `if (frozen) return`、`136` history 由 ref 改 state、`508` 撤销按钮 `disabled: canUndo(history)`。预览只读保留：`plan-selection.ts:45-47` `inspectorFrozen`（`preview !== null → true`），调用点 `plan-page.ts:480`；处理器守卫 `selected !== null`（`plan-page.ts:482-484`）。测试：`plan-selection.test.mjs:94-102` `history state derives undo availability`、`104-107` `inspector stays editable in confirmed state`、`109-120` `dirty draft derives revising`。 | ① 提交中未冻结（§6-M1）；② 缺页面级 SSR 断言（首帧撤销按钮 disabled、preview 下控件 disabled），纯函数覆盖不到接线（m8）；③ `canUndo` 入参类型过宽（n7）；④ `DraftEntry` 与 `DraftLike` 字段重复（n5）。 | major |
| R-04 确认失败处理 | 部分 | 纯函数：`src/client/plan-selection.ts:101-135` `confirmOutcome`（成功 `status` + 修订号文案、草稿保持、历史清空；失败 `alert`、草稿回滚 committed、历史清空）。接线：`plan-page.ts:259-304` `submit`，`294-300` catch 回滚，`501` `role` / `aria-live` 按 `noticeRole` 分流。测试：`plan-selection.test.mjs:122-134` `confirmOutcome maps success and error states`（成功 `/修订号 2/` + status；失败草稿=committed、历史空、`/网络错误/` + alert）。 | ① catch 全量兜底，不区分 `HostRequestError` 与编程 / 解析错误，无 rethrow 无日志（m1）；② 成功响应 `body.plan` 为空时草稿被清空（m2）；③ 缺 SSR 成功 / 失败文案与 role 节点断言（m9）；④ revising 未保存编辑随失败回滚丢弃——符合合稿改法 1，记录 UX 代价（n11）。 | minor |
| R-05 确认幂等 | 是 | 判等：`src/workset/types.ts:114-132` 条目归一排序、`134-139` 逐项比对、`145-159` `isSamePlan`（`a === undefined → false`；比 `environment.id`；`readOnly` 缺省归一 false；`hint` 经 `normalizeHint` 后 trim 比；工具集 Set 无序比较）。路由：`src/workset/routes.ts:45-54` 先派生 `injectedTools`（缺省从 `entries.toolsFor` 派生），再 `store.read` 读回既有方案比对，命中则直接返回既有 plan，不 `write`、不递增 revision。测试：`host.test.mjs:259-283` `isSamePlan normalizes entries and ignores tool order`（工具顺序无关、条目顺序无关、undefined→false、环境 / 实例 / 只读 / 提示 / 工具集不等）；`host.test.mjs:285-307` `confirm with an unchanged plan reuses the existing revision`（rev 1 保持、`written.length === 0`）。读回口径与 R-07 不冲突：`existing` 经 `store.read → latestPlan` 取 revision 最大者（`routes.ts:47`、`plan-store.ts:20-35`）。 | ① 工具名重复名经 Set 去重后判等，重复与单次会被判等（m3）；② 测试缺"换插件（plugin 不同）"不等用例（m4）；③ `PlanInputShape` 与 `WorksetConfirmInput` 字段重复（n1）。 | minor |
| R-06 占位块恒留 | 部分 | 页面接线：`plan-page.ts:448` 无条件渲染 `PlaceholderBlock`；坐标：`plan-page.ts:101-107` `placeholderPosition`（空草稿 24,24；非空 `x=24, y=末块.y + blockHeight + 16`）。组件本身不可聚焦 / 拖 / 点：`plan-canvas.ts:361-390`（`role="presentation"`、`aria-hidden`、无 button / tabIndex）。测试：`plan-page.test.mjs:83-91` `placeholder block renders even when draft is non-empty`。 | 测试未在"1 条 draft 的页面 SSR 标记"中断言占位块存在且仅 1 个，改为直接调纯函数 + 渲染孤立组件，与合稿可验证断言口径不符（m5）。 | minor |
| R-07 最大修订号 | 是 | `src/workset/plan-store.ts:20-35` `latestPlan`：全量遍历，合法记录按 `revision` 取最大；`plan.revision >= bestRevision` 并列时后出现者覆盖先出现者（取日志靠后）；坏记录被 `parsePlanData` 丢弃；无提前退出。测试：`host.test.mjs:117-130` `latest plan wins by revision, not by log tail`（rev2 在 seq1 / rev1 在 seq3 → 返回 rev2；并列返回靠后 `['b']`）；既有缓存测试 `host.test.mjs:102-115` 仍通过（`scans === 1`）。 | 文件头注释仍写"从尾部往前找最新一条"，与实现不符（n6）。 | nit |
| R-08 截断 4096 | 是 | `src/workset/round.ts:63-69` `truncateArgs`：`raw.length <= max` 原样返回；否则 `slice(0, max - 1) + '…'`，总长恰为 max；调用点 `round.ts:148`。测试：`host.test.mjs:309-315` `argsRaw stays within 4096 characters`（5000→长度 4096、末字符 `…`；`{}` 原样；4096 长度输入原样）。无 off-by-one。 | 含 astral（代理对）字符时 `slice(0, max-1)` 可能切断代理对（n9，现实参数多为 BMP）。 | nit |
| R-09 标签页 ARIA | 是 | 纯函数：`src/client/record-inspector.ts:37-58` `navigateTab`（Right/Down 下一、Left/Up 上一、Home 首、End 尾；空 / 单标签边界不越界；方向键不触发激活）。接线：`60-145` `TabBar`，`role=tablist`、`role=tab`、`id`、`aria-controls`、`aria-selected`、roving `tabIndex`；`274-281` 面板 `id=panelId`、`role=tabpanel`、`aria-labelledby=tabIdOf(tab)`；Enter/Space 才 `onChange`（`106-111`）。测试：`ui-render.test.mjs:186-204` `inspector tabs wire controls to tabpanel`（panel id ↔ `aria-controls`、`aria-labelledby` = 激活 tab id）；`206-218` `navigateTab moves focus without activating`；既有三标签文案断言 `116-145` 保留。 | ① roving tabindex 跟随激活态而非焦点项，方向键移焦后被聚焦按钮仍是 `-1`（m6）；② Space 存在双触发 `onChange` / `onRequestHeader` 风险（m7）；③ tablist 缺 `aria-orientation="horizontal"`（n8）。 | minor |
| R-10 跳过链接 | 部分 | 链接构造：`src/client/ui/primitives.ts:215-222` `skipLinkProps`（复用 `srOnlyStyle` `202-212`，class `ws-skip-link`）；聚焦抬出规则：`src/client/ui/theme.ts:161-174` `SKIP_LINK_FOCUS_RULE` 并入 `themeCss`，表面 / 文字 / 描边 / 圆角均走 `--ws-*` token。预设页：`plan-page.ts:62-63` 常量、`406` 画布 `id`、`462` 检查器 `id`、`541-542` 两条首子节点链接。记录页：`record-page.ts:51-52` 常量、`555` 检查器 `id`、`698` 流程 `id`、`706-707` 两条首子节点链接。测试：`plan-page.test.mjs:69-81` `plan page exposes skip links to canvas and inspector`；`ui-render.test.mjs:220-232` `record page exposes skip links to flow and inspector`。 | ① 骨架 / 错误 / 空态分支不渲染目标容器，链接仍输出指向空锚点；测试只断言 `href` 与文案，未断言同标记内存在目标 `id`（§6-M2）。 | major |

## 2. 冗余与死代码清单

| # | 文件:行 | 说明 |
| --- | --- | --- |
| 2-1 | `src/workset/types.ts:108-112` | `PlanInputShape` 与 `101-105` `WorksetConfirmInput` 字段完全相同（`environment / entries / injectedTools`），仅服务 `isSamePlan` 入参；可直接复用 `WorksetConfirmInput` 或抽一个共享基础接口。 |
| 2-2 | `src/client/ui/plan-inspector.ts:162` | 死三元：`background: props.frozen ? token.surfaceInset : token.surfaceInset`，两分支同值。 |
| 2-3 | `src/client/plan-page.ts:23` | `snap` 从 `plan-canvas.ts` 导入但本文件无任何调用（基线即存在，本轮未清理）。 |
| 2-4 | `src/client/ui/metrics.ts:26` | `planGrid: '18fr 52fr 30fr'` 常量无引用；R-02 已改固定 px 口径，该 fr 写法按合稿 §2.1 被否决，常量应删除。 |
| 2-5 | `src/client/plan-page.ts:52-57` | `DraftEntry` 四字段（plugin / instanceId / readOnly / hint）与 `plan-selection.ts:50-55` `DraftLike` 重复定义；页面类型可直接复用 `DraftLike`。 |
| 2-6 | `src/workset/plan-store.ts:4-5` | 类注释仍写"首次读某会话时扫一次日志（从尾部往前找最新一条）"，与 R-07 全量扫描取最大 revision 的实现不符，属陈旧注释。 |
| 2-7 | `src/client/plan-selection.ts` 五个新纯函数引用核对 | `isDirty`（被 `derivePlanState` 调用，`83`）、`derivePlanState`（`plan-page.ts:186`）、`canUndo`（`plan-page.ts:508`）、`nextHistoryOnCommit`（`210`、`253`）、`nextHistoryOnUndo`（`248`）全部被引用，无未使用导出。 |
| 2-8 | `src/client/plan-page.ts:101-107` vs `69-78` | `placeholderPosition` 只取 `layout()` 末块位置复用 `blockHeight + BLOCK_GAP_Y`，未重复换行 / 列宽推导，不构成同一逻辑两处实现。 |

## 3. 类型与错误处理问题清单

| # | 文件:行 | 问题 | 建议 | 严重度 |
| --- | --- | --- | --- | --- |
| 3-1 | `src/client/plan-page.ts:294-300` | `catch (err)` 为全量兜底：`HostRequestError`、其他 `Error`、非 `Error` 一律转成 message 走回滚；未区分请求错误 / 网络中断 / 编程错误（如成功响应体 JSON 解析异常），无 rethrow、无 `console` 记录。编程错误会被伪装成"保存失败"并回滚草稿。 | 分支判断 `err instanceof HostRequestError` 走请求失败文案；其余错误先保留原始 `err` 上抛或记日志，再决定是否回滚。 | minor |
| 3-2 | `src/client/plan-page.ts:284, 290` | 成功路径 `body.plan?.revision ?? record?.revision ?? 0`；若响应 2xx 但 `body.plan` 为 `null`，`setRecord(null)` + `setDraft(draftFromPlan(null))` 把现有草稿清空，revision 兜底为 0。 | 成功分支校验 `body.plan` 非空，为空按失败处理（走 catch 回滚）。 | minor |
| 3-3 | `src/workset/types.ts:152-157` | 工具集判等用 `Set` 去重后比 size / has：输入含重复工具名时，重复与单次会被判等。 | 若契约要求多重集一致，比对前先排序数组；否则在注释中明确"工具名按集合语义去重"。 | minor |
| 3-4 | `src/client/plan-selection.ts:87` | `canUndo(history: readonly unknown[]): boolean` 入参过宽，未表达元素类型；`nextHistoryOnCommit/Undo` 已用泛型，`canUndo` 应同口径收窄为 `readonly readonly DraftLike[][]` 或泛型。 | 收窄入参类型。 | nit |
| 3-5 | `src/workset/routes.ts:41` | deps `Pick<PlanStore, 'nextRevision' \| 'write' \| 'read'>` 补 `read`：两个 fake store（`host.test.mjs:91`、`295-299`）均已补 `read` 桩字段；既有断言语义未变（rev 2 / 派生工具 / written 1 保留），未见 fake store 变形。 | 无需改动；记录在案。 | — |
| 3-6 | `src/workset/types.ts:145-159` | `isSamePlan` 类型安全核对：`a === undefined` 短路 false；`instance?.id ?? null`、`readOnly === true`、`normalizeHint(...) ?? ''` 对缺省 / undefined 归一；`right[index]!` 非空断言有 `left.length !== right.length` 前置校验兜底；`b` 入参 `PlanInputShape` 字段必填，与 `WorksetConfirmInput` 结构兼容。未发现 any / 过宽联合泄漏到判等逻辑。 | 无需改动。 | — |

## 4. 可访问性回归清单

| # | 文件:行 | 结论 | 严重度 |
| --- | --- | --- | --- |
| 4-1 | `src/client/ui/param-block.ts:100-108` | 解析失败分支：移除 `stateError` 文字色后，无图标、无描边、无 `role=alert`、无 `aria-invalid`，失败态只剩文字措辞；对比同批三处（Select / CanvasBlock / Inspector）均保留了描边 + 图标或 `aria-invalid` 通道。 sighted 用户在浅底下失去失败 affordance。 | major |
| 4-2 | `src/client/record-inspector.ts:104` | roving tabindex 由 `props.value`（激活态）计算：激活按钮 `tabIndex=0`，其余 `-1`。方向键只 `focus()` 下一按钮（`70-75`），未把 tabindex 移到焦点项；键盘用户 Tab 退出再进入时，焦点回到激活项而非最后聚焦项，偏离 WAI-ARIA roving tabindex 口径。 | minor |
| 4-3 | `src/client/record-inspector.ts:105-111` | 按钮 `onKeyDown` 对 Space `preventDefault()` 并直接 `onChange`；原生 Space 在 keyup 仍可能触发 `click` → `onClick`（`105`）→ 再次 `onChange`。`header` 标签的 `onRequestHeader`（`265-268`）可能被调两次。Enter 路径被 keydown preventDefault 阻断，无此问题。 | minor |
| 4-4 | `src/client/plan-page.ts:519-531`、`src/client/record-page.ts:418-441` | 跳过链接在 loading 骨架 / error / 空态分支同样渲染，但这些分支不渲染画布 / 检查器 / 流程容器，`#ws-plan-canvas`、`#ws-plan-inspector`、`#ws-record-flow`、`#ws-record-inspector` 在该帧标记中不存在；键盘用户激活链接后落点为空。 | major（与 §6-M2 同条） |
| 4-5 | 方向键与 Tab 冲突核对 | `record-inspector.ts:70-75` 只拦截 Arrow / Home / End，未拦截 Tab；Tab 仍走原生顺序，无冲突。方向键只移动焦点不切激活，符合合稿 R-09 口径。 | 通过 |
| 4-6 | `aria-controls` / `aria-labelledby` 指向核对 | `record-inspector.ts:102` `aria-controls=panelId` 与 `277` 面板 `id=panelId` 同源；`279` `aria-labelledby=tabIdOf(tab)` 与激活按钮 `101` `id` 同源；测试 `ui-render.test.mjs:198-203` 双向核对通过。 | 通过 |
| 4-7 | R-01 其余三处第二通道核对 | Select：`controls.ts:342-343` `aria-invalid` / `aria-describedby`、`356-357` 错误描边、`387` `role=alert`；CanvasBlock：`plan-canvas.ts:252` `aria-invalid`、`223-228` 错误描边、`278-291` 6px 圆点；Inspector：`plan-inspector.ts:152` `aria-invalid`、`163` 错误描边。三处文字去色后仍有非颜色通道。 | 通过 |
| 4-8 | 跳过链接 Tab 序首位核对 | 两页链接均为 `WorksetRoot` 前两个子节点（`plan-page.ts:541-542`、`record-page.ts:706-707`），先于 topbar；静态 `<a>` 无挂事件；`srOnlyStyle` 屏内隐藏，`:focus-visible` 由 `theme.ts:162-168` 抬出。 | 通过（锚点存在性见 4-4） |

## 5. 测试质量问题清单

| # | 文件:行（测试） | 问题 | 严重度 |
| --- | --- | --- | --- |
| 5-1 | `test/plan-page.test.mjs:83-91` | 测试名 `placeholder block renders even when draft is non-empty` 声称"非空草稿仍渲染占位块"，实际只调用 `placeholderPosition(1, ...)` 纯函数并渲染孤立 `PlaceholderBlock`；未构造 1 条 draft 的页面 SSR 标记断言占位块存在且仅 1 个。页面接线（`plan-page.ts:448` 无条件渲染）无测试覆盖。 | minor |
| 5-2 | `test/plan-page.test.mjs:69-81`、`test/ui-render.test.mjs:220-232` | 两条跳过链接测试只断言链接文案、`href="#..."`、`class="ws-skip-link"`；未断言 `href` 指向的 `id` 出现在同一帧标记中。合稿 R-10 可验证断言明确要求"两个 href 指向的 id 在同一标记中存在"，当前断言为弱断言；且 SSR 首帧 `loading=true`，目标容器本就不渲染，补断言需先准备 ready 态 fixture。 | major（与 §6-M2 同条） |
| 5-3 | `test/plan-selection.test.mjs:94-102` | `history state derives undo availability` 名称含 "state"，但只测纯栈函数 `nextHistoryOnCommit/Undo/canUndo`；React state 接线（`plan-page.ts:136`、`246-250`、`508`）无 SSR / 组件级断言。 | minor |
| 5-4 | 缺 R-03 页面级断言 | 合稿可验证断言要求"SSR 首帧 history 空，撤销按钮 `disabled=true`；preview 下控件 `disabled` 保留"；当前 `plan-page.test.mjs:41-53` 骨架用例只断言「确认并开始」按钮存在，未断言撤销禁用态与预览禁用态。 | minor |
| 5-5 | 缺 R-04 页面级断言 | 成功文案「已确认，修订号 N」的底栏节点、失败节点 `role="alert"` 只在纯函数 `confirmOutcome` 上断言；页面 SSR 标记无对应用例。 | minor |
| 5-6 | `test/host.test.mjs:274-282` | `isSamePlan` 不等用例覆盖环境 / 实例 / 只读 / 提示 / 工具集 / 工具顺序 / 条目顺序，缺"条目插件名不同（换插件）"不等用例；该分支由 `samePlanEntry` 的 `plugin` 比较承担，未被测试锁死。 | minor |
| 5-7 | 脆弱性抽查 | 纯函数用例（`navigateTab`、`isDirty`、`isSamePlan`、`truncateArgs`、`confirmOutcome`）均断言输入 → 输出值，未绑定内部变量名 / 调用次数；未发现"换个实现就红"的实现细节断言。测试名与实际断言逐条核对相符（除 5-1、5-3 的名称 overclaim）。 | 通过 |
| 5-8 | 既有断言回归核对 | 基线 33 条：host 18、plan-selection 5、plan-page 3、ui-render 6、client 1 名称与语义均保留；`host.test.mjs:87-100` 既有 fake store 仅补 `read: () => undefined` 桩字段，`revision=2`、派生工具、`written.length=1` 断言未改；`ui-render.test.mjs:116-145` 三标签文案断言保留。 | 通过 |

## 6. 必须修（blocker / major）

### M1 提交中检查器未冻结（R-03 断言未落地）

- **文件:行**：`src/client/plan-page.ts:480`
- **问题**：`frozen: inspectorFrozen({ selected, preview }, false)` 第二参数硬编码 `false`，未传入 `saving`。合稿 R-03 改法 2 明确"仅预览态（`preview !== null`）与提交中（`saving === true`）保持只读"。当前确认请求在途期间，实例下拉（`plan-inspector.ts:114`）、只读开关（`130`）、提示框（`148`）仍可编辑；在途编辑在成功后被服务端方案覆盖、失败后回滚 committed，存在被静默丢弃的窗口。
- **期望改法**：第二参数传 `saving`，即 `inspectorFrozen({ selected, preview }, saving)`；确认 `inspectorFrozen` 语义为 `preview !== null || planFrozen`（`plan-selection.ts:45-47`，无需改函数）。若产品口径要求提交中整页只读，主按钮之外的控件一并随 `saving` 禁用。
- **验证方式**：补一条页面级 SSR / 组件用例：`saving=true` 时 Inspector 三个控件 `disabled` / `readOnly` 为真；`saving=false` 且选中非预览时可编辑；预览态恒禁用（对应合稿 R-03 可验证断言的 preview 分支）。

### M2 非 ready 态跳过链接悬空，且测试未校验锚点存在（R-10）

- **文件:行**：`src/client/plan-page.ts:541-542`（链接）、`519-531`（loading / error / 空态分支）；`src/client/record-page.ts:706-707`（链接）、`418-441`（loading / error / 空态分支）；测试 `test/plan-page.test.mjs:69-81`、`test/ui-render.test.mjs:220-232`。
- **问题**：① 骨架 / 取数失败 / 空目录 / 空轮次帧不渲染画布、检查器、流程容器，但两条跳过链接照常输出，`#ws-plan-canvas`、`#ws-plan-inspector`、`#ws-record-flow`、`#ws-record-inspector` 在该帧标记中不存在，键盘激活后落点为空。② 两条测试只断言 `href` 与文案，未断言目标 `id` 同帧存在，合稿 R-10"href 指向的 id 在同一标记中存在"断言未被覆盖；当前 SSR fixture 首帧 `loading=true`，即使补 `id` 断言也会失败。
- **期望改法**：二选一——(a) 仅在目标容器会渲染的 ready 分支输出跳过链接（链接移到 ready 态 body 内，或按 `loading/error/empty` 条件渲染）；(b) 在骨架 / 空态分支补带对应 `id` 的占位容器。测试补断言：ready 态标记中同时存在 `href="#ws-plan-canvas"` 与 `id="ws-plan-canvas"`（检查器 / 流程同理）；非 ready 态要么无链接、要么链接目标存在。
- **验证方式**：扩展现有两条跳过链接测试，解析标记提取每个 `href` 的锚点值并断言对应 `id="..."` 命中；另补一条 loading 骨架态用例，断言不出现指向缺失容器的链接。

### M3 ParamBlock 解析失败态丢失非颜色通道（R-01 a11y 遗留）

- **文件:行**：`src/client/ui/param-block.ts:100-108`
- **问题**：R-01 移除 `stateError` 文字色后，该分支仅渲染原文 `<pre>` + 一句「无法解析为 JSON，显示原文」；无错误图标、无错误描边、无 `role=alert`、无 `aria-invalid`。同批 Select / CanvasBlock / Inspector 三处均保留了描边或 `aria-invalid` / 圆点通道，本分支是唯一去掉全部第二通道的失败态。
- **期望改法**：按其余三处同口径补通道：分支容器加 `role="alert"`（或 `aria-invalid="true"` + 描边 `token.stateError`），并在文案前复用 `Icon` `name: 'warning'`（`primitives.ts:115-118`）；文字保持 `textPrimary` / `textSecondary`，不回退状态色文字。
- **验证方式**：在 `ui-render.test.mjs:174-176` 既有 ParamBlock 用例上补断言：标记含 `role="alert"`（或 `aria-invalid="true"`）与 warning 图标；仍不含 `color:var(--ws-state-error)` 文字色。

## 7. 可不修（minor / nit）与理由

| # | 文件:行 | 问题 | 理由 / 触发条件 |
| --- | --- | --- | --- |
| m1 | `src/client/plan-page.ts:294-300` | catch 全量兜底，未区分 `HostRequestError` / 网络错误 / 编程错误，无日志 | 当前所有异常均回滚到 committed，不产生半成品记录，数据安全；编程错误被误标为保存失败仅影响文案。待接入错误上报通道后再分类。 |
| m2 | `src/client/plan-page.ts:284, 290` | 2xx 但 `body.plan` 为空时草稿被清空、revision 兜底 0 | 宿主契约下 confirm 成功必回写 plan；畸形响应属异常路径，现实触发概率低。 |
| m3 | `src/workset/types.ts:152-157` | 工具名重复名经 Set 去重判等 | 客户端与派生路径不会产出重复工具名；多重集语义若后续成为契约要求再改排序数组比对。 |
| m4 | `test/host.test.mjs:274-282` | 缺"换插件"不等用例 | 判等逻辑 `plugin` 字段比较直观，现有覆盖已锁实例 / 只读 / 提示 / 环境 / 工具集；补用例属加固，不阻断合入。 |
| m5 | `test/plan-page.test.mjs:83-91` | R-06 测试以纯函数 + 孤立组件替代页面 SSR 断言 | 组件无条件渲染由代码审查确认；页面级 fixture 受限于无 jsdom 的 SSR 形态，可留待挂载测试环境补齐。 |
| m6 | `src/client/record-inspector.ts:104` | roving tabindex 未跟随焦点项 | 方向键移焦与激活均可用，Tab 回到激活项不致迷路；属 ARIA 口径优化。 |
| m7 | `src/client/record-inspector.ts:105-111` | Space 可能双触发 `onChange` / `onRequestHeader` | `setTab` 幂等；仅请求头懒加载可能多打一次，有 `headerCache` 兜底（`record-page.ts:275-285`）。 |
| m8 | `test/plan-page.test.mjs:41-53` | 缺 R-03 页面级 SSR 断言（撤销首帧 disabled、preview 禁用） | 纯函数层 `canUndo` / `inspectorFrozen` 已覆盖规则；接线层待组件测试环境补齐。 |
| m9 | `src/client/plan-page.ts:259-304` | 缺 R-04 SSR 成功 / 失败文案与 role 节点断言 | `confirmOutcome` 纯函数已锁文案与 role；页面接线为直传状态，风险低。 |
| n1 | `src/workset/types.ts:108-112` | `PlanInputShape` 接口重复 `WorksetConfirmInput` | 纯类型重复，无运行时影响。 |
| n2 | `src/client/ui/plan-inspector.ts:162` | 同值三元死代码 | 不影响行为，清理即可。 |
| n3 | `src/client/plan-page.ts:23` | `snap` 未使用导入 | 基线遗留；tree-shaking 不报错。 |
| n4 | `src/client/ui/metrics.ts:26` | `planGrid` fr 常量无引用 | 合稿已否决 fr 口径；删除属顺手清理。 |
| n5 | `src/client/plan-page.ts:52-57` | `DraftEntry` 重复 `DraftLike` 四字段 | 结构同源，类型重复无行为风险。 |
| n6 | `src/workset/plan-store.ts:4-5` | 陈旧注释（尾部扫描口径） | 注释与实现不符，不改逻辑。 |
| n7 | `src/client/plan-selection.ts:87` | `canUndo` 入参 `readonly unknown[]` 过宽 | 类型收窄建议，不影响运行。 |
| n8 | `src/client/record-inspector.ts:79-80` | tablist 缺 `aria-orientation="horizontal"` | 水平方向已由 flex 布局表达；可选语义补全。 |
| n9 | `src/workset/round.ts:68` | 含 astral 代理对字符时 `slice(0, max-1)` 可能切断代理对 | 参数摘要现实为 ASCII / BMP JSON 片段；契约按 UTF-16 长度计 4096。 |
| n10 | `src/client/plan-page.ts:277` | 客户端恒发 `injectedTools: []`，工具集完全依赖 host 派生 | 合稿 R-05 派生口径明确如此；记录在案。 |
| n11 | `src/client/plan-page.ts:296-298` | 失败回滚到 committed 会丢弃 revising 态未保存编辑 | 合稿 R-04 改法 1 明确要求回滚到 committed；此为设计取舍，非缺陷。 |

## 8. 复评（修复后）

复评范围：修复 commit `152405f`、`c877ce0`、`c289645`、`9745714`（基线 `d05d71e`）。方式：`git diff d05d71e..HEAD` + 逐 commit `git show --stat` + 直接读 src/test 现行代码；未装机、未跑端到端、未改代码。测试块静态统计仍为 49（client 1 / host 22 / plan-page 6 / plan-selection 9 / ui-render 11），新增均为既有用例内补断言，无新增 `test()` 块。

### 8.1 修复 commit 映射

| commit | 对应初评问题 | 触及文件（行） |
| --- | --- | --- |
| `152405f` | M1 提交中冻结检查器 | `src/client/plan-page.ts:479`；`src/client/plan-selection.ts:42`；`test/plan-selection.test.mjs:105-107` |
| `c877ce0` | M2 跳过链接仅 ready 帧输出、锚点与容器同源 | `src/client/ui/primitives.ts:223-235`；`src/client/plan-page.ts:539-546`；`src/client/record-page.ts:705-712`；`test/plan-page.test.mjs:69-86`；`test/ui-render.test.mjs:221-237` |
| `c289645` | M3 ParamBlock 解析失败补 alert 角色与警告图标 | `src/client/ui/param-block.ts:100-108`；`test/ui-render.test.mjs:176-178` |
| `9745714` | 修4 零风险 nit 清理 + plugin 判不等用例 | `src/client/plan-page.ts:23`；`src/client/ui/metrics.ts:26`；`src/client/ui/plan-inspector.ts:162`；`src/workset/plan-store.ts:4-5`；`test/host.test.mjs:280` |

### 8.2 M1 / M2 / M3 逐条复核

#### M1 提交中检查器未冻结 —— **已解决**

- 传参核实：`plan-page.ts:479` 现为 `frozen: inspectorFrozen({ selected, preview }, saving)`，第二参数由硬编码 `false` 改为 `saving`，`saving === true` 进入冻结位。
- 三段控件冻结链路逐项核实（均由 `props.frozen` 驱动）：
  - 实例下拉：`plan-inspector.ts:114` `disabled: props.frozen || noInstances`；Select 内部 `controls.ts:344` 写 `disabled`。
  - 只读开关：`plan-inspector.ts:130` `disabled: props.frozen`；`ReadOnlySwitch` 内部 `controls.ts:243` 按钮 `disabled`、`256` `onClick` 带 `!disabled` 守卫。
  - 决策提示：`plan-inspector.ts:148` `readOnly: props.frozen`。
- 反向核实：`saving=false` 且非预览 → `inspectorFrozen` 返回 `false`，三段可编辑；预览态（`preview !== null`）→ 返回 `true` 恒只读，未被 `saving` 覆盖。
- 注释：`plan-selection.ts:42` 已改为"预览恒只读；提交中另由调用方传 saving 作为冻结位"，与实现一致。
- 测试：`plan-selection.test.mjs:106` 补 `inspectorFrozen({ selected: 'dsh-database', preview: null }, true) === true`；`:107` 补预览态 `preview: 'dsh-api-workbench'` 返回 `true`。纯函数口径闭环；页面级 SSR 冻结断言仍缺（见 m8）。

#### M2 非 ready 态跳过链接悬空 + 测试弱断言 —— **已解决**（残留 1 条 nit：n13）

- 纯函数：`primitives.ts:232-235` `skipLinks(ready, defs)`，`ready` 为假返回 `[]`，为真返回 defs 拷贝；非 ready 帧不产出链接。
- ready 判定与目标容器渲染条件一致性逐项核对：
  - 预设页 `plan-page.ts:539` `planReady = !loading && error === null && entries.length > 0`；body 分支顺序为 `loading`（`:519`）→ `error`（`:520-522`）→ `entries.length === 0`（`:523-530`）→ ready 栅格（`:531-537`），四分支与 `planReady` 条件一一对应，无 ready 判定为真但容器不渲染的路径。
  - 记录页 `record-page.ts:705` `recordReady = state.kind === 'ready' && steps.length > 0`；body 分支为 loading / error / `steps.length === 0` 空态（`:418-441`）→ ready 栅格（`:687-702`，含 `:655` 检查器、`:698` 流程容器），条件一致。
- 锚点同源：四个 id 抽为模块级导出常量——`plan-page.ts:61-62` `PLAN_CANVAS_ID` / `PLAN_INSPECTOR_ID`、`record-page.ts:51-52` `RECORD_FLOW_ID` / `RECORD_INSPECTOR_ID`；href 与容器 `id` 均引用同一常量（href：`plan-page.ts:541-542`、`record-page.ts:707-708`；容器：`plan-page.ts:405`、`:461`、`record-page.ts:655`、`:698`），grep 全仓无第二处 `ws-plan-canvas` 等字面量，不存在一处常量一处字面量。
- 骨架帧实测断言：`plan-page.test.mjs:80-86`、`ui-render.test.mjs:231-237` 渲染首帧 SSR（`loading=true`）后断言标记不含 `ws-skip-link`、不含「跳到画布 / 跳到检查器 / 跳到流程 / 跳到检查器」文案；纯函数用例断言 `skipLinks(true, defs)` 两条、`href.slice(1)` 等于导出常量 id、label 相符。
- 残留：ready 帧未做"同一标记内 href 目标 id 存在"的解析断言（测试受限于无 jsdom、无法 mock fetch 进入 ready 态）；同源性由共享常量构造保证，见 n13。

#### M3 ParamBlock 解析失败态丢失非颜色通道 —— **已解决**

- 失败分支：`param-block.ts:102` 容器加 `role: 'alert'`；`:106` 前置 `Icon name: 'warning'`，图标颜色 `token.textSecondary`（中性）；提示文字 `Text` 不带 `stateError` 文字色。
- 正常态未误加：`parseFailed === false` 渲染路径（`:114` 起）无 `role`、无警告图标，未被改动。
- 导入核实：`Icon` 见 `param-block.ts:3`，`token` 见 `:5`，无未解析引用。
- 测试落到标记：`ui-render.test.mjs:176` 断言 `/无法解析为 JSON，显示原文/`，`:177` 断言 `role="alert"` 与 warning 图标路径 `M8 2.2l6.3 11H1.7z`，`:178` 仍断言不含 `color:var(--ws-state-error)`。
- 残留：测试把图标 SVG 路径字面量写进断言，耦合图标路径数据，见 n12。

### 8.3 修4 清理项核对（`9745714`）

| 项 | 证据 | 结论 |
| --- | --- | --- |
| `snap` 未用导入 | `plan-page.ts:23` 导入清单已无 `snap`；grep 全 src 仅余 `plan-canvas.ts:448` 定义与 `:472-473` 内部调用 | 无残留引用，`snap` 本体保留正确 |
| `planGrid` 死常量 | `metrics.ts:26` 已删；grep 无 `planGrid` 引用；独立导出 `planGridStyle` 保留于 `plan-page.ts:80`、调用点 `:533` 未被误删 | 清理干净，导出未误删 |
| 收敛的三元 | `plan-inspector.ts:162` 现为 `background: token.surfaceInset`，同值三元已消除 | 无残留 |
| 陈旧注释 | `plan-store.ts:4-5` 改为"全量扫描日志，按 revision 最大取值，并列取日志靠后者"，与 `latestPlan` 实现一致 | 已更新 |
| plugin 判不等用例 | `host.test.mjs:280`：条目换为 `plugin: 'dsh-api-workbench'`（实例 / 只读 / 提示同值）→ `isSamePlan(...) === false`，断言的是不等，不是恒真 | 用例有效 |
| 编译面 | 未改 `package.json` / lock；删除项无悬空引用（grep 核对） | 未见编译级风险 |

### 8.4 回归面核对

- **R-03 确认后可编辑**：五个处理器（add/remove/update/undo/reset）与 `derivePlanState` 未在四个修复 commit 中改动；冻结位仅由 `saving` / `preview` 驱动，confirmed 且 dirty 仍可进 revising，未被新冻结逻辑误伤。
- **R-04 失败回滚**：`submit` 的 catch 回滚路径（`plan-page.ts:294-300`）、`confirmOutcome` 纯函数（`plan-selection.ts:101-135`）未触碰；回滚到 committed、历史清空、失败 `alert` 语义保持。
- **R-10 Tab 序首位**：链接在 ready 帧仍为 `WorksetRoot` 前两个子节点（`plan-page.ts:546`、`record-page.ts:712`），先于 topbar；条件化只影响是否产出链接，未改变产出时的顺序。
- **R-09 标签页**：`record-inspector.ts` 不在修复范围；`navigateTab` 与 TabBar 关联、既有三标签文案断言（`ui-render.test.mjs:116-145`）保留未改。
- **R-01 / R-02 / R-05 / R-06 / R-07 / R-08**：修复 diff 未改判等、截断、最大 revision、栅格、占位块逻辑；既有测试块名与断言语义未改写。

### 8.5 复评计数与最终结论

- **复评后计数**：blocker **0** ｜ major **0** ｜ minor **8** ｜ nit **9**。
- **计数变化**：初评 major 3 全部闭环（M1/M2/M3）；minor 9 → 8（m4 缺换插件不等用例已由 `host.test.mjs:280` 补齐）；nit 11 → 9（n2 死三元、n3 `snap` 导入、n4 `planGrid` 常量、n6 陈旧注释四项已修；新增 n12 图标路径断言耦合、n13 ready 帧同源断言缺口）。
- **最终合入结论**：**可合入**。三条 major 已闭环且有测试/代码证据支撑；残留 8 条 minor、9 条 nit 不阻断合入，可按 §8.6 排期处理。

### 8.6 残留问题清单（复评后）

**Minor（8，不阻断）**

| # | 文件:行 | 问题 |
| --- | --- | --- |
| m1 | `src/client/plan-page.ts:294-300` | catch 全量兜底，未区分 `HostRequestError` / 网络错误 / 编程错误，无 rethrow 无日志。 |
| m2 | `src/client/plan-page.ts:284, 290` | 2xx 但 `body.plan` 为空时草稿被清空、revision 兜底 0。 |
| m3 | `src/workset/types.ts:152-157` | 工具名重复名经 Set 去重判等，重复与单次会被判等。 |
| m5 | `test/plan-page.test.mjs:83-91` | R-06 占位块仍以纯函数 + 孤立组件用例覆盖，缺非空草稿页面级 SSR 断言（占位存在且仅 1 个）。 |
| m6 | `src/client/record-inspector.ts:104` | roving tabindex 跟随激活态而非焦点项，方向键移焦后被聚焦按钮仍是 `-1`。 |
| m7 | `src/client/record-inspector.ts:105-111` | Space 存在 `onChange` / `onRequestHeader` 双触发风险。 |
| m8 | `test/plan-page.test.mjs:41-53` | 缺 R-03 页面级 SSR 断言（首帧撤销按钮 disabled、preview 下控件 disabled）；纯函数层 saving 冻结用例已补，接线层未覆盖。 |
| m9 | `src/client/plan-page.ts:259-304` | 缺 R-04 SSR 成功 / 失败文案与 `role=alert` 节点断言。 |

**Nit（9，可不修）**

| # | 文件:行 | 问题 |
| --- | --- | --- |
| n1 | `src/workset/types.ts:108-112` | `PlanInputShape` 与 `WorksetConfirmInput` 字段重复。 |
| n5 | `src/client/plan-page.ts:52-57` | `DraftEntry` 四字段与 `DraftLike` 重复定义。 |
| n7 | `src/client/plan-selection.ts:87` | `canUndo` 入参 `readonly unknown[]` 过宽。 |
| n8 | `src/client/record-inspector.ts:79-80` | tablist 缺 `aria-orientation="horizontal"`。 |
| n9 | `src/workset/round.ts:68` | 含 astral 代理对字符时 `slice(0, max-1)` 可能切断代理对。 |
| n10 | `src/client/plan-page.ts:277` | 客户端恒发 `injectedTools: []`，工具集依赖 host 派生（设计如此）。 |
| n11 | `src/client/plan-page.ts:296-298` | revising 未保存编辑随失败回滚丢弃（合稿设计取舍）。 |
| n12 | `test/ui-render.test.mjs:177` | 断言 warning 图标 SVG 路径字面量 `M8 2.2l6.3 11H1.7z`，图标路径调整会导致测试误红；可改为断言 `name: 'warning'` 或图标节点存在。 |
| n13 | `test/plan-page.test.mjs:69-86`、`test/ui-render.test.mjs:221-237` | ready 帧未做"href 目标 id 同标记存在"的 SSR 解析断言；同源性目前靠模块级共享常量构造保证，待可挂载测试环境补齐。 |
