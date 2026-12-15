# 工作集 · 前端一致性对照表（历史基线 + 新比对表索引）

> 本文件是旧基线 `ui-conformance.md`（§1 主题与度量 / §2 执行记录页结构 / §3 状态与数据 / §4 无障碍与键盘 / §5 有意偏离 D1–D7 / §6 未能验证）并入本轮静态比对结果后的最终对照文档。旧条目信息全部保留，改写成「旧条目 → 新状态 → 新证据 / 新条目号」的映射；逐条细节以两份新比对表为准。

## 1. 文档口径与比对表索引

- **对照对象**：`workset-design-verify` 的 `插件工作集-视觉规范-2026-12-06.md`、`插件工作集-体验规范-2026-12-06.md`、`插件工作集-前端落地方案-2026-12-06.md`、`插件工作集-功能设计-2026-12-06.md`；宿主侧契约见 `docs/host-contract.md`。
- **代码范围**：`src/client/**`、`src/workset/**`；测试 `test/*.test.mjs`。
- **状态口径（统一五态，旧文档的 `done` / `deviation` / `blocked` 已废弃）**：

  | 状态 | 含义 |
  | --- | --- |
  | 符合 | 按设计做，且有代码位置（文件:行）或测试名可核对 |
  | 偏差 | 代码已实现，但数值、字段、文案或通道与设计口径不符 |
  | 缺失 | 设计有要求，代码无对应实现或未接线 |
  | blocked | 依赖实机、宿主数据源或装机后视觉方可判定；页面给空态 |
  | deferred | 本轮明确不做（如 `<720px` 移动端），不判偏差 |

- **逐条细节索引**：
  - 客户端维度：`docs/conformance-frontend.md`，176 条 = 符合 93 / 偏差 40 / 缺失 24 / blocked 12 / deferred 7。
  - 宿主维度：`docs/conformance-host.md`，主表 = 符合 65 / 偏差 8 / 缺失 4 / blocked 1；另有 §9 blocked / deferred 清单 8 项（B1–B8）。
  - 改造与裁决：`docs/design-gap-plan.md`（R-01…R-10 必做集、§2 被否决/降级条目、§3 明确不做项）。
- **本轮边界**：不装包进 profile、不启停 DeepSeek Harness、不跑端到端、不压测、不做 `<720px` 移动端适配；证据仅来自静态读码与 `node --test` 纯函数 / SSR 静态渲染断言。
- **本轮检查结果**：`npm run check`（typecheck + `node --test test/*.test.mjs` + build）全绿，49 个测试通过、0 失败，build 末尾打印 `DSH spec conformance OK`。测试分布：`client.test.mjs` 1、`host.test.mjs` 22、`plan-page.test.mjs` 6、`plan-selection.test.mjs` 9、`ui-render.test.mjs` 11。

---

## 2. 旧表 §1 主题与度量 → 新状态映射

| 旧条目（基线原文） | 新状态 | 新证据（代码位置 / 测试名） | 比对表位置 |
| --- | --- | --- | --- |
| token 映射表（L0/L1/L2、描边、状态色），组件内只用 `var(--ws-*)` | 符合 | `src/client/ui/theme.ts:25-64` `HOST_TOKEN` 25 项映射 `--dsw-alias-*`；组件经 `token.*` / `--ws-*` 间接引用；R-01 补入 `radiusSm`（`theme.ts:60`） | FE §1 L46；R-01（§8） |
| 4 个分组色 + 派生色（失败底 16%、块选中 24%、审批 12%、无记录 18%） | 符合（保留 1 项偏离） | `theme.ts:82-95` `GROUP_HEX`；`theme.ts:105-128` 五条 color-mix（16/16/24/12/18）；选中底 24% 超视觉 §2.3 的 20% 上限，属落地 §3.2 实机求解取值，保留为偏离 D-SELECTED-FILL | FE §1 L52、L54；design-gap-plan §3.2 |
| 圆角 `--dsw-radius-md/lg/xl`；全仓无 `--dsw-border-radius` | 符合（sm 已补；xs/panel 未挂） | `theme.ts:60-63`；`--ws-radius-md/lg/xl` 由 `hostDeclarations()`（`theme.ts:132-133`）派生；`radiusSm` 经 R-01 补入；`radiusXs` / `radiusPanel` 无组件引用，未挂。命名冲突 D-NAMING 保留：仓库内不存在 `--dsw-border-radius-*`，以视觉 §4.1 命名为准 | FE §1 L48、L49、L51；R-01 |
| 点阵 2px（`r=1`） | 符合 | `src/client/ui/metrics.ts:42` `dotRadius: 1`；`plan-canvas.ts:402,419-423` SVG circle r=1/zoom，pattern 宽高 16 | FE §2 L80 |
| 文字 / 数字排版、等宽与 tabular-nums | 符合 | `src/client/ui/primitives.ts` `monoFont` / `tabularStyle`；标题 15/500、统计 13/400 `tabular-nums`（`record-page.ts:84-97`、`plan-page.ts:293`） | FE §2 L86 |
| `<style>` 注入 + inline 兜底 | 符合 | `src/client/host.ts:11` `STYLE_ID = 'workset-theme'`；`WorksetRoot` 注入固定 id 的主题样式 | FE §1 L46 |

## 3. 旧表 §2 执行记录页结构 → 新状态映射

| 旧条目（基线原文） | 新状态 | 新证据（代码位置 / 测试名） | 比对表位置 |
| --- | --- | --- | --- |
| 顶栏 56px：标题 15/500 + 统计 + 视图切换 128px + 轮次下拉 140px | 符合 | `record-page.ts:361-388` 标题 / 统计 / Segmented / 轮次下拉齐备；失败段 `stateError` 图标 500，拦下段 `borderSelected` 图标 500 | FE §5 L139 |
| 移动端 48px 标题行 + 28px 统计行；轮次下拉 120px | deferred | 移动分支高度在位（`record-page.ts:366-386`），窄屏样式未实机核对；本轮不判偏差 | FE §9 L255（D-MOBILE） |
| 三档响应式：≥1200 三栏 / 720–1199 检查器 300px / <720 单列 | 符合（narrow 档 deferred） | `record-page.ts:57-59` `tierOf`；`metrics.ts:97-100` 断点 720 / 1200；narrow 档条目见 FE §9 | FE §2 L68、§5 L140 |
| 常驻条 36/40px、三态文案、`role="status"` | 偏差（组件符合，页面推导缺两支） | 组件五态齐备（`ui/live-bar.ts:16,72-135,140`，`role="status"` / `aria-live="polite"` / `atomic`）；页面 `liveMode` 只推导 idle / running / has-blocked（`record-page.ts:303-307`），`awaiting-approval` 与 `interrupted` 永不传入 | FE §5 L141、L142；D-APPROVAL、中断推导 backlog（design-gap-plan §2.1 P1-8） |
| 用户手动滚动后出「回到当前」，点了回滚并恢复跟随 | blocked | 接缝在位：`record-page.ts:240-248` `userScrolled` 置位、`:390-393` `showBackToCurrent`、`:709-714` `behavior: 'auto'` 回滚；暂停 / 恢复时机与手感需实机复核 | FE §5 L166、§12.1-5（D-FOLLOW） |
| 流程视图 >8 步：已完成折叠、失败 / 被拦下 / 中断永不折叠 | 符合 | `record-flow.ts:369-371` `canCollapse`；测试 `ui-render.test.mjs` `only done steps collapse; the row says so` | FE §5 L144 |
| >8 步末端提示「已超过 8 步，切时序更合适」+ 按钮，不自动换视图 | 符合 | `record-page.ts:507-511` 末端提示文案 + 切换按钮；`STEP_SEED = 8`（`record-page.ts:55`）；无自动视图切换 | FE §5 L145 |
| 每步「展开甘特」就地铺开，不换视图 | 符合 | `expandedStep` + `StepGantt`；折叠行 `onToggleExpand` 内联铺开（`record-page.ts:454,513-551`、`record-flow.ts:277-300`） | FE §5 L145 |
| 顶栏整轮视图切换（流程 / 时序） | 符合 | `Segmented` + `view` 状态（`record-page.ts:333-340`） | FE §5 L139 |
| 轮次下拉：历史轮按页加载 | 偏差（未消解，D3） | `GET /plugins/workset/rounds`（`routes.ts:109-118`）；`listRounds`（`round.ts:267-289`）一次遍历全部事件，无 `before/limit` 分页参数。归类 deferred D-PAGINATION | HOST §1 L58；D3（§6.1） |
| 时序视图：时间轴 sticky、缩放不改变字号 | 符合（按用户反馈改为一行一次调用） | 时间轴 sticky top 0、刻度 11px 不随缩放（`record-timeline.ts:57-105`）；`Lanes` 现按 `tool/call` 一行一个块，同插件也分行（`record-page.ts:160-203`）；原 `LANE_MAX_ROWS=6` 插件行上限不再适用 | FE §5 L146、L173（D-LANE 已由新口径覆盖） |
| 调用 >200 条启用虚拟列表，移动端不降级 | 符合（压测 blocked） | `record-page.ts:50` `VIRTUALIZE_AT=200`；`virtual-list.ts:37-151` 行高 32 固定；200 / 1000 条帧时间、内存、焦点恢复属装机验收 | FE §5 L160；D-LOADTEST（§9） |
| 检查器固定栏非抽屉；标签条 36px（移动 40） | 符合（移动浮层 deferred） | `record-inspector.ts` `TabBar`；测试 `inspector exposes three tabs and switches wording by level`；移动底部浮层条目见 FE §9 | FE §5 L151；FE §9 L257 |
| 三标签：参数 / 声明 / 请求头；步骤级首标签叫「输入」 | 符合（步骤级输入补条目缺失） | 调用级「参数 / 声明 / 请求头」、步骤级「输入」按 `level` 切文案（`record-inspector.ts:19-20,211-214`）；步骤级「输入」三类条目（上一步结果条数、本步用户消息、注入集变化）未实现 | FE §5 L150、L162（D-INPUT） |
| 参数脱敏 + 折叠（>12 行 / 2048 字节） | 符合 | `param-block.ts:17-21,59-64,110-111,127-134,139-161`；`SENSITIVE_KEYS` 6 字段，脱敏 `••••` + 字节数；`maxLines 12` / `maxBytes 2048` / `previewLines 8` | FE §5 L154、L155 |
| callId / seq 可复制 | 符合 | `CopyableRow` 仅挂 callId / seq；反馈 1.2s、`role="status"`「已复制」（`param-block.ts:185-227`、`record-inspector.ts:155-158`） | FE §5 L158 |
| 请求头面板只给字段名与字节数 | 偏差（未消解，D1） | `src/workset/header.ts:22-28,40-55,70-91`；测试 `host.test.mjs` `request header summary exposes names and sizes only`；`HeaderPanel` 只渲染 `name` + `formatBytes` | HOST §1 L60；D1（§6.1） |
| 请求头懒加载 + LRU 3 | 符合 | `record-page.ts:53` `HEADER_CACHE_SIZE = 3`，LRU 淘汰 | FE §5 L156 |
| 审批带 `ApprovalBand`（全页唯一暖色） | blocked | `record-page.ts:138` `approvals: []` 硬编码；`ApprovalBand` 三态组件齐备（`record-timeline.ts:227-281`）但事件数据未接入 | FE §5 L149；HOST §9 B8（D-APPROVAL） |

## 4. 旧表 §3 状态与数据 → 新状态映射

| 旧条目（基线原文） | 新状态 | 新证据（代码位置 / 测试名） | 比对表位置 |
| --- | --- | --- | --- |
| 步骤状态优先级 `running > has-failed > has-blocked > interrupted > done` | 符合 | `round.ts:213-222`；测试 `host.test.mjs` `step status follows the documented priority: running beats failed` | HOST §5 L139 |
| 调用状态：成功 / 失败 / 被拦下 / 进行中 / 中断 | 符合 | `round.ts:188-194` 状态联合同序；测试 `round derivation pairs calls with results...`、`a closed step with an unanswered call reports interrupted at both levels` | HOST §5 L135 |
| `blocked` 只认八个拦截码（基线四个，2026-12-16 复核为八个） | 符合 | `round.ts:22-32` `BLOCK_CODES` = ENV_MISMATCH / INSTANCE_MISMATCH / INSTANCE_UNKNOWN / PARAM_MISMATCH / APPROVAL_REJECTED / APPROVAL_CANCELLED / APPROVAL_UNAVAILABLE / APPROVAL_DENIED（末码仅兼容旧日志）；命中判定 `round.ts:104-115`；测试 `INSTANCE_MISMATCH` 用例、`PARAM_MISSING is not a block code…` | HOST §5 L136 |
| 没结果不虚构结束时间 | 符合 | `round.ts:206,227-228,236,243`；`durationMs: null`；两条未收口 / 中断用例均断言 `durationMs === null` | HOST §5 L140、L142 |
| `unlogged`（桥接调用不落盘） | blocked | `round.ts:18` 状态联合五态不含 `unlogged`；桥接调用经 `ctx.tools.execute` 不带 `log`，日志无痕迹 | HOST §5 L146、§9 B5（D-UNLOGGED） |
| 整轮重拉，不 merge；选中态独立 | 符合 | `record-page.ts:185-200` 每次取数整轮 `setState` 替换；选中态 `selectedSeq` 独立于轮次数据 | FE §5 L164 |
| 事件驱动 + 250ms 去抖 | 偏差（未消解，D2） | 现为 500ms 轮询：`record-page.ts:48` `POLL_MS = 500`、`:216-219` `setTimeout` 增量刷新；仅本轮未收口且页面可见时跑；客户端无 `tools/result` 订阅口，全仓无事件监听 / 订阅调用 | HOST §9 B3；D2（§6.1） |
| 不做乐观更新 | 符合 | 记录页全只读；`record-page.ts` 无写宿主方法调用，控件均为展示 / 选择 / 复制 | FE §5 L164 |

## 5. 旧表 §4 无障碍与键盘 → 新状态映射

| 旧条目（基线原文） | 新状态 | 新证据（代码位置 / 测试名） | 比对表位置 |
| --- | --- | --- | --- |
| 方向键在步骤间移动、Home/End 首末、Esc 取消选中 | 符合（胶囊间无独立方向键） | `record-page.ts:395-411` 步骤层 ArrowLeft/Right + Home/End + Esc；胶囊选中只能 Tab 进入，胶囊间键盘路径未实现（backlog P2-18） | FE §6 L184 |
| 步骤框 `role="button"`、`aria-current`、`aria-expanded` | 符合 | `record-flow.ts:224-228`；测试 `ui-render.test.mjs` `step node carries its status, pill and expand control` | FE §7 L206 |
| 折叠行 `aria-expanded` + `aria-controls` | 符合 | `record-flow.ts:385-386` 展开面板 id 双向挂接 | FE §7 L208 |
| 播报：轮次切换、折叠、失败出现 | 偏差（播报闭环不全） | `record-page.ts:717` 底部 `role=status` 区域挂 `announcement`；`createAnnouncer` 5s 节流纯函数已实现但未被页面引用（`live-bar.ts:33-50`）；普通完成不播报，拦下 / 审批 / 中断无立即播报 | FE §5 L143、§7 L220；backlog P1-9 |
| 虚拟列表 `aria-setsize` / `aria-posinset` | 符合 | `virtual-list.ts:116-117` 每行写 `aria-setsize=total`、`aria-posinset=i+1` | FE §5 L161 |
| 「回到当前」用 `behavior: auto` | 符合（手感 blocked） | 回滚 `scrollIntoView` `behavior: 'auto'`；滚动暂停 / 恢复时机与手感见 §3 行 5 | FE §5 L166 |

> 本轮新补的两条无障碍链路（检查器标签页 ARIA 关联 + 方向键、两页跳过链接）在旧表中无对应行，见 §8 R-09、R-10。

---

## 6. 有意偏离 D1–D9

### 6.1 基线偏离 D1–D7 现状核实

> 编号沿用旧基线；「是否已消解」依据本轮代码核实，不做推测。代价与触发条件逐条写明。

| 编号 | 原始描述（保留） | 现状 | 是否已消解 | 依据（代码位置 / 测试名） | 后续（代价 / 触发条件） |
| --- | --- | --- | --- | --- | --- |
| D1 | 请求头不渲染值：右栏页是旁观位，请求头含会话内容；宿主侧就截断成「字段名 + 字节数」，客户端拿不到原值 | 仍如此。`header.ts` 只产出 `fields[].path` + `bytes` 与 `tools[].name` + `bytes`；`HeaderPanel` 不渲染任何字段值 | **未消解**。属设计冲突 / 宿主限制：`host-contract.md` §2 行 55 明确旁观位口径，非实现缺陷 | `src/workset/header.ts:22-28,40-55,70-91`；测试 `host.test.mjs` `request header summary exposes names and sizes only`（断言摘要不含 `deepseek-chat`）；`src/client/record-inspector.ts:115-125` | 代价：页面看不到原始请求头值；实例参数回读同样不可见（D-RECALL）。触发条件：设计修订旁观位口径后再评估 |
| D2 | 刷新用 500ms 轮询：设计要 `tools/result` 事件 + 250ms 去抖；客户端目前拿不到事件订阅口；轮询只在本轮未收口且页面可见时跑，收口即停 | 仍如此。`POLL_MS = 500`，`setTimeout` 增量刷新；全仓无事件订阅 / 监听调用 | **未消解**。blocked（D-EVENTS / D-POLL） | `src/client/record-page.ts:48,212-218`；HOST §9 B3 | 代价：刷新延迟上限 500ms，流式体感不及事件驱动；250ms 去抖口径未实现。触发条件：宿主给出客户端 / 宿主事件通道后换掉轮询 |
| D3 | 轮次下拉一次取全轮：`/rounds` 返回全部轮次统计，没有按页加载；日志在宿主内存里，单会话轮次数远小于一页 | 仍如此。`listRounds` 一次遍历全部事件，响应无 `before/limit` 字段 | **未消解**。deferred（D-PAGINATION） | `src/workset/routes.ts:109-118`；`src/workset/round.ts:267-289`；HOST §1 L58 | 代价：轮次上千后下拉数据量增长。触发条件：轮次规模上来后按功能 §5.5 实现 `rounds?before=&limit=` 分页 |
| D4 | 目录靠工具名前缀自动发现：六个插件都没注册 `ctx.worksetEntries.register`，目录会空、预设页不可用；宿主按 `ctx.tools.definitions()` 前缀归组；正式注册一旦出现，注册声明压过自动发现；未识别工具落进「工具」组 | 仍如此。前缀自动发现为过渡兜底；注册优先的合并逻辑在位；六件平行插件包不在本仓库，未注册 | **未消解**。blocked（待对方接入，D-PLUGINS） | `src/workset/discover.ts:21-76` 前缀归组、`:79-95` `mergeCatalog` 注册压过自动发现；测试 `plan-page.test.mjs` `目录自动发现按命名空间归组，未知一律收进「其他工具」`、`正式注册的插件压过自动发现`；HOST §9 B4 | 代价：分组为启发式，未识别工具落「其他工具」；注入集派生为空、实例级核对不生效，guard 当前近乎空转（HOST §3 L109）。触发条件：各插件按 `host-contract.md` §5 声明 `plugin / group / tools / instances / instanceArg / validate` |
| D5 | 环境只有「本机」：alpha.2/alpha.4 都没有 environments 服务包，宿主只暴露 `ToolExecution.environment`，没有可枚举的环境注册表；预设页顶栏保留环境控件但置灰，固定 `local` | 仍如此。环境选择器固定 `local / 本机`，`disabled: true`；无环境枚举与可达性置灰 | **未消解**。blocked（D-ENV） | `src/workset/types.ts:9` `LOCAL_ENVIRONMENT_ID = 'local'`；`src/client/plan-page.ts:58` `ENV`、`:334-343` Select `disabled: true`；HOST §9 B2 | 代价：跨环境错配只能靠 guard 事后拦截；环境切换确认浮层未实现（FE §4 L129）。触发条件：environments 服务包落地后接枚举与置灰 |
| D6 | 实例段空态：`WorksetEntry.validate` 只在注册表里，没有 HTTP 出口，预设页拿不到实例有效性；检查器实例控件显示空态，画布方块不出现「实例失效」红点 | 仍如此。`validate` 仅注册表内存态，六条路由无 validate 出口；页面 `instanceOptions: []` / `instanceInvalid: false` / `environmentUnreachable: false` 硬编码 | **未消解**。blocked（D-VALIDATE） | `src/workset/entries.ts:26,58`；`src/workset/routes.ts` 六条路由无实例校验出口；`src/client/plan-page.ts:433-436`；HOST §9 B6 | 代价：失效实例需用户肉眼核对；画布无「实例失效」红点；阻断原因列表不可读、不可定位（backlog P2-17）。触发条件：实例注册表 HTTP 出口落地后接红点与重选文案 |
| D7 | 预设页与记录页互跳：确认后进「执行记录」、记录页空态回「先去配置预设」，两处都走 `actions.openTab('record' | 'plan')` | 仍在，功能在位（2026-12-09 底栏合并后，「查看执行记录」按钮取消，改由页头「执行记录」页签承接） | **保留（未消解一说不适用；交互链路仍存在）** | `src/client/view-tabs.ts`「执行记录」页签 → `onViewChange('record')`；`src/client/plan-page.ts` 目录空态「先看执行记录」；`src/client/record-page.ts`「先去配置预设」→ `openTab('plan')` | 记录页「无已确认方案」独立分支与去预设动作属 backlog P1-17（FE §8 L233）；互跳链路本身无后续改动 |

### 6.2 D8 readOnly 未进执行期 guard 强制执行（已消解：条目级只读整体删除）

- **现状**：条目级「权限 / 只读」段、`WorksetPlanEntry.readOnly`、提示段只读行已于 2026-12-09 全部删除。guard 三层（环境 → 实例 → 未声明）不含只读层，这在删除后成为设计本身。
- **是否已消解**：**已消解（不再适用）**。原 D8 的前提是"页面提供只读开关但不生效"，开关已不存在。
- **原因**：插件声明 schema 没有读写工具分类信号；按工具名前缀启发式判定查询 / 写操作会误杀只读查询。写操作限制归插件工具层与审批策略。
- **代价**：无（不再向用户提供无法兑现的承诺）。
- **触发条件**：若将来需要"写操作白名单"，应由插件声明按工具给出读写分类，再在 guard 加核对层；不要恢复条目级开关。
- **依据**：全仓无 `readOnly` 字段访问；`guard.ts` 三层不含只读层。

### 6.3 D9 确认时未写模型可见 `user/message` 摘要（本轮新增）

- **现状**：确认后只写记录与提示段；全仓无 `appendMessage` / `user/message` 写入路径（除 `appendPluginRecord` 写 `plugin:workset/plan` 记录外）。
- **是否已消解**：**未消解**（明确不做项，design-gap-plan §3.1 D9）。HOST §2 L86 记为缺失。
- **原因**：要拿 `inbox.append` 必须新增 `agents` 注入；宿主是否必供该服务无法静态确认，注入缺失会导致插件不加载且不可回退。本轮不假设 `ctx.agents` 恒存在。
- **代价**：模型上下文里没有一条用户口吻的方案摘要陈述；环境 / 插件数 / 工具数 / 约束只出现在动态提示段，跨轮可见性弱于一条用户消息。
- **触发条件**：宿主提供稳定的 agents 注册表注入接缝（可注入、可缺失降级）后，再补 `renderPlanSummary` 纯函数 + 可选 `inbox.append('next-turn', createUserMessage(...))`，整段 `try/catch`，无 live handle 则跳过消息。
- **依据**：`src/index.ts`、`src/workset/` 全仓 grep 无 `agents` / `appendMessage` / `user/message` 写入；HOST §2 L86；功能 §4.6 L141。

---

## 7. 预设页交互（用户裁决）

> 本节记录 2026-12-07 用户裁决后的目录 / 画布交互口径；该裁决覆盖功能设计 §4.3。

**交互规则（四条）**：

1. 点击未加入目录行 = 只读预览（`preview`），draft 长度与引用不变；
2. 点击已加入行 = 选中画布方块（`selected`），不移除条目、draft 不变；
3. 只有从目录拖到画布才加入条目；
4. 点击画布空白 = `selected` 与 `preview` 同时清空，回空态。

**覆盖的设计口径**：功能设计 §4.3「点击即加入；触屏 / 窄屏退化为点击」不再作为判偏差依据；裁决记录于 FE §10.1。

**依据**：

- commit `fedf866` `feat(预设页): 点击只读预览、拖拽才加入`；
- 纯函数 `clickCatalogRow` / `clickBackground`：`src/client/plan-selection.ts:30-39`；页面双 state 接线：`src/client/plan-page.ts:199-210`；
- 测试 `test/plan-selection.test.mjs` 5 条断言：
  - `点未加入行：进入预览只读态，draft 长度不变`；
  - `点已加入行：选中画布方块，不移除、draft 不变`；
  - `点画布空白：selected 与 preview 同时清空`；
  - `预览前后提交带统计字符串不变`；
  - `统计只由 draft 推导，预览插件不计入工具数`。

**关联本轮修复**：R-03（`c3be0ac`）预览态恒只读、confirmed 可编辑进 revising；R-04（`5043447`）确认失败保留草稿（2026-12-16 起不再回滚 committed，`undo` 历史一并保留）；R-06（`466f7bc`）占位块恒留一个。

**已知风险**：拖拽无键盘等价物（D-KEYBOARD-DND；FE §10.6）。Enter/Space 仅预览 / 选中，纯键盘用户不能加入插件；是否补键盘加入路径（如回车拖起 / 放置模式）待主理人裁决。

---

## 8. 本轮改动索引

### 8.1 必做集 R-01…R-10（每项一个 commit）

| R 编号 | commit | 一句话改动 | 对应测试名 | 比对表 / 旧表位置 |
| --- | --- | --- | --- | --- |
| R-01 | `605d144` | `fix(theme): 补齐 radius-sm 圆角 token 并移除四处状态色文字用法`：`HOST_TOKEN` 补 `radiusSm`；rev chip 圆角切 token；失效目录行 / Select 错误文案 / ParamBlock 解析失败文案 / 超限计数四处去掉 `stateError` 文字色 | `themeVars exposes radiusSm mapped to host token`；`error copy does not use state-error as text color` | FE §1 L48、L50、L56；旧表 §1 行 1 / 行 3 |
| R-02 | `c943a86` | `style(plan): 预设页三栏补 20px 间距与 24px 主体内边距`：grid `gap = colGap(20)`，主体 `padding = gutter(24)`；列宽固定像素不变 | `plan page grid declares 20px column gap and 24px body padding` | FE §2 L69、L70；记录页栅格同批项留 backlog（FE §2 L76） |
| R-03 | `c3be0ac` | `fix(plan): 解除 confirmed 写冻结并将撤销历史改为 state 派生`：移除五处 `frozen` 早退；历史栈 `useRef` → `useState`；抽 `isDirty` / `derivePlanState` / `canUndo` / `nextHistoryOnCommit` / `nextHistoryOnUndo` | `history state derives undo availability`；`inspector stays editable in confirmed state`；`dirty draft derives revising` | FE §4 L119、L120 |
| R-04 | `5043447` | `fix(plan): 确认失败回滚草稿并补 alert 播报与修订号成功文案`：submit 包 `try/catch`；**2026-12-16 起失败分支改为保留 draft 与 `undo` 历史、不回滚 committed**（Host 400 `target-invalid` 早拒后需原地补选目标），`role="alert"`；成功文案「已确认，修订号 N」；抽 `confirmOutcome` 纯函数 | `confirmOutcome 成功保留草稿；失败也保留草稿与撤销历史，不回滚用户输入` | FE §4 L130、§8 L242 |
| R-05 | `a69c8a3` | `feat(workset): 确认同方案短路返回，不重复落记录、不递增修订号`：`isSamePlan` 纯函数；`confirmPlan` 先 `read` 再比对，相同方案直接返回既有 plan | `isSamePlan normalizes entries and ignores tool order`；`confirm with an unchanged plan reuses the existing revision` | HOST §6 L156 |
| R-06 | `466f7bc` | `fix(plan): 画布占位块恒留一个，草稿非空时不消失`：移除空草稿条件；占位块位置为第 n+1 格 | `placeholder block renders even when draft is non-empty` | FE §3 L103 |
| R-07 | `4032924` | `fix(workset): 生效方案按修订号最大取值，并列取日志靠后者`：`latestPlan` 全量扫描按 `revision` 取最大，并列取后出现者；坏记录丢弃不参与比较 | `latest plan wins by revision, not by log tail` | HOST §2 L82 |
| R-08 | `6f10dd6` | `fix(workset): 参数摘要截断总长固定在 4096 字符以内`：`truncateArgs` 纯函数；切片到 4095 再加 `…`，总长恰 4096 | `argsRaw stays within 4096 characters` | HOST §5 L138 |
| R-09 | `a63d7c4` | `feat(a11y): 检查器标签页补 aria-controls/tabpanel 关联与方向键切换`：tab / 面板 id 双向关联；`navigateTab` 纯函数 + 键接线，方向键只移动焦点不切激活 | `inspector tabs wire controls to tabpanel`；`navigateTab moves focus without activating` | FE §5 L153、§6 L187 |
| R-10 | `d05d71e` | `feat(a11y): 两页补跳过链接，Tab 序首位`：两页各两个跳过链接 + 容器 `id`；复用 `srOnlyStyle`，`:focus-visible` 抬出 | `plan page exposes skip links to canvas and inspector`；`record page exposes skip links to flow and inspector` | FE §6 L180 |

### 8.2 评审修复 4 项

| commit | 一句话改动 | 对应测试 / 断言 |
| --- | --- | --- |
| `152405f` | `fix(plan): 提交中冻结检查器，预览恒只读`：提交中（`saving`）与预览（`preview`）两态检查器只读 | `inspector stays editable in confirmed state` 补两条断言：提交中 `true`、预览 `true` |
| `c877ce0` | `fix(a11y): 跳过链接仅在 ready 帧输出，锚点与容器同源`：非 ready 态（骨架 / 错误 / 空态）不输出链接；锚点 id 与容器同源 | `plan page exposes skip links...`、`record page exposes skip links...` 同步修订 |
| `c289645` | `fix(a11y): ParamBlock 解析失败补 alert 角色与警告图标`：解析失败分支补 `role="alert"` 与警告图标 | `error copy does not use state-error as text color` 内补 `role="alert"` 与图标路径断言 |
| `9745714` | `chore: 清理评审 nit 中零风险项并补一条 plugin 判不等用例`：`plan-page` / `metrics` / `plan-inspector` / `plan-store` 零风险清理；补一条不同 plugin 判不等断言 | `isSamePlan normalizes entries and ignores tool order` 内补一条 `dsh-api-workbench` 判不等断言 |

### 8.3 收口状态

- `npm run check` = `typecheck` + `node --test test/*.test.mjs` + `build`；当前 49 个测试全部通过、0 失败，build 成功，末尾打印 `DSH spec conformance OK`。
- 既有断言语义未改；新增用例只追加。未新增持久化字段、未改记录 schema、未改六条路由契约。

---

## 9. 未能验证的部分

> 下列条目在 `npm run check` 之外，属装机后再测清单；本轮不做实机验证、不压测、不做 `<720px` 移动端。

1. **实机装机（B1 / D-REALMACHINE）**：不装包进 `~/.dsh/profiles/desktop`、不启停 DeepSeek Harness、不跑端到端。未实测项：guard 在真实 pipeline 中真的拦截；提示段真的进入 `request/header`；真实 HTTP 状态码 / 认证拦截 / 错误信封 `requestId`；拖放手感；焦点环 2px / business 色 / offset 实机可见性；滚动跟随暂停 / 恢复手感；主题切换瞬间。证据当前仅来自静态读码与 `host.test.mjs` 构造的假 `execution` 对象。
2. **压测（D-LOADTEST / B7）**：200 / 1000 条调用下的帧时间、内存、虚拟列表焦点恢复；高密度下渲染与焦点行为未量化。
3. **`<720px` 移动端（D-MOBILE，FE §9 七项 deferred）**：移动顶栏 / 统计第二行、目录行高与把手、检查器底部浮层、移动常驻条、移动步骤条、纵向步骤列表与竖箭头、分段 100% 宽；本轮不判偏差。
4. **审批带与 `unlogged` 数据形态（D-APPROVAL / B8；D-UNLOGGED / B5）**：审批竖带、`awaiting-approval` 常驻态、审批事件采集；桥接未落盘调用的识别与展示。两类数据在 alpha.2 / alpha.4 日志中无形状，当前页面给空态。
5. **其余 blocked 数据源**：环境枚举与可达性置灰（D-ENV）；`validate(id)` HTTP 出口与实例失效红点（D-VALIDATE）；插件自报 `sensitive` 标志接线（D-SENSITIVE）；提示「未生效」写后读回标记（D-HINT-ECHO）；插件卸载判定与「未接入」tooltip（D-UNLOADED）；目录最近使用排序（D-RECENT）；`archived` 第四态（D-ARCHIVED）。

---

## 10. backlog 与文档去向索引

- 未进必做集、本轮留 backlog / blocked 的条目，逐条理由与触发条件见 `docs/design-gap-plan.md` §2（被否决 / 降级）与 §3（D-BACKLOG 组）；本文件不重复展开。
- 前端 176 条逐行状态、Host 主表与 §9 B1–B8 清单以 `docs/conformance-frontend.md`、`docs/conformance-host.md` 为准；本文件仅保留基线映射与偏离裁决记录。
