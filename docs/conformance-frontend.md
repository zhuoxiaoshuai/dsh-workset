# 插件工作集 · 前端（Client）维度静态符合性比对

> 2026-12-16 口径更新：「确认失败回滚草稿、失败清空 undo」已不适用——确认失败现为保留 `draft` 与 `history`、不回滚 `committed`；以此为准的是当前代码与 `docs/ui-conformance.md`，本报告 §0.1、§4、§8 等处的回滚表述均为 2026-12-06 审计快照原文，保留不改。
> 当时引用的旧测试名 `confirmOutcome maps success and error states` 现名 `confirmOutcome 成功保留草稿；失败也保留草稿与撤销历史，不回滚用户输入`。

- 比对基准：设计唯一口径目录 `G:\ai\DSH\workset-design-verify`（视觉规范 / 体验规范 / 前端落地方案 / 功能设计，均为 2026-12-06 版）。`编排插件方案-2026-12-06.md` 已被取代，本报告未引用。
- 代码范围：`src/client/` 全目录；测试 `test/ui-render.test.mjs`、`test/plan-page.test.mjs`、`test/plan-selection.test.mjs`、`test/client.test.mjs`。
- 比对方式：静态读码 + 静态断言（`renderToStaticMarkup` 测试）。未装机、未跑端到端、未压测；实机视觉、拖放手感、帧时间一律标 `blocked`；`<720px` 移动端条目一律 `deferred`，不判偏差。
- 状态口径：`符合` / `偏差` / `缺失` / `blocked` / `deferred`。
- 测试基线（改造前快照）：上述四个测试文件共 15 个用例（plan-page 3、plan-selection 5、ui-render 6、client 1）；`test/host.test.mjs` 属 host 维度，不在本报告范围。改造后（R-01…R-10 + 评审修复 4 项）全仓 49 个测试，其中客户端 27 个（plan-page 6、plan-selection 9、ui-render 11、client 1）；逐条修复结果见 `design-gap-plan.md` 与 `ui-conformance.md`。

## 0. 摘要

### 0.1 总体结论

前端骨架（两页壳、三栏栅格、组件树、纯函数状态推导、ARIA 骨架、虚拟化与脱敏阈值）与落地方案 §2/§5.4 大体对齐；主要问题集中在四类：

1. **token 接入不完整**：圆角 `--ws-radius-sm` 在 `plan-page.ts:272` 使用但宿主 token 表（`theme.ts:59-62`）未定义，该变量失效；sm/xs/panel 三档圆角未接入。
2. **交互闭环未接线**：实例选项、实例失效、环境不可达、审批事件、未落盘桥接、自动发现分组渲染等数据源在页面层全部硬编码为空 / false；下拉键盘导航、标签页方向键、撤销快捷键、跳过链接等无障碍路径缺失。
3. **状态机与设计口径有出入**：`confirmed` 态即被 frozen 拦截编辑，无法经编辑进入 `revising`；`archived` 第四态未实现；确认失败无回滚、无 alert。
4. **栅格与部分视觉规格未落地**：预设页/记录页 grid 未声明 20px 栏间距；18/52/30fr 比例被固定 px 中栏替代；分组标题、搜索图标、清除按钮、计数后缀、错误码复制等组件细节缺失。

### 0.2 五种状态计数

（计数见 §12 清单；下表数字为本表逐行统计结果。）

| 状态 | 条数 | 说明 |
| --- | --- | --- |
| 符合 | 93 | 静态断言或代码证据可核对，数值/字段名与设计一致 |
| 偏差 | 40 | 代码已实现但数值、字段、文案或通道与设计口径不符（含「偏差/缺失」复合条，按主状态计偏差） |
| 缺失 | 24 | 设计有要求，代码无对应实现或未接线 |
| blocked | 12 | 依赖实机、宿主数据或装机后视觉方可判定 |
| deferred | 7 | `<720px` 移动端条目，本轮不判偏差 |
| 合计 | 176 | §1–§8 五列表逐行统计；§10 裁决表、§11 超出设计表不计入状态计数 |

### 0.3 编号约定

- `视觉§x.y` = `插件工作集-视觉规范-2026-12-06.md`
- `体验§x.y` = `插件工作集-体验规范-2026-12-06.md`
- `落地§x.y` = `插件工作集-前端落地方案-2026-12-06.md`
- `功能§x.y` = `插件工作集-功能设计-2026-12-06.md`

---

## 1. 颜色与 token

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 视觉§2.1：组件只允许经宿主 `--dsw-*` 变量取色；落地§3.1 主题接入 | `src/client/ui/theme.ts:25-63,166-168`；`src/client/host.ts:39-40` | 静态：`HOST_TOKEN` 25 项全部映射 `--dsw-alias-*`；组件经 `token.*` / `--ws-*` 间接引用，不直写宿主变量 | 符合 | 无 |
| 视觉§4.1 / 落地§3.1：主按钮反色文字为宿主反色前景 token | `theme.ts:38`；`src/client/ui/controls.ts:95` | 静态：`textOnColor = '--dsw-alias-label-primary-foreground'`；主按钮 `color: token.textOnColor` | 符合 | 无 |
| 视觉§4.1：圆角 `--dsw-radius-xs/sm/md/lg/xl/panel`；控件 sm(8)、卡片 md(12)、浮层 lg(16) | `theme.ts:59-62`；`controls.ts:75,228,282,353,373,442`；`plan-canvas.ts:118,166,264,434,461`；`record-flow.ts:119,177,234`；`record-timeline.ts:119,136` | 静态：`HOST_TOKEN` 仅挂 `radiusMd/radiusLg/radiusXl`；`radiusSm/radiusXs/radiusPanel` 未定义；组件直接引用 `--dsw-radius-md/lg/xl` 并带 8/12/16 数值 fallback | 偏差 | sm/xs/panel 三档圆角无 token 来源；组件圆角靠数值兜底，宿主调圆角主题时不跟随 |
| 落地§3.1：圆角变量名 `--dsw-border-radius-md/lg/xl` | 全仓 grep | 静态：仓库内不存在任何 `--dsw-border-radius-*` 引用（落地§3.1 命名与视觉§4.1 冲突，见 §10.2） | 偏差 | 落地§3.1 token 命名未被代码采用；以视觉§4.1 命名为准 |
| 视觉§4.1：控件圆角 sm(8) | `src/client/plan-page.ts:272` | 静态：rev chip 写 `var(--ws-radius-sm)`；`theme.ts` 无 `radiusSm`，`hostDeclarations()`（131-133）不会产出 `--ws-radius-sm`，该变量解析为空，圆角回退浏览器默认 0 | 偏差 | rev chip 圆角失效；需在 `HOST_TOKEN` 补 `radiusSm: '--dsw-radius-sm'` 或改引 md 档 |
| theme 内部映射：`--ws-radius-md/lg` 由 `hostDeclarations()` 生成 | `theme.ts:60-62,131-133` | 静态：`cssVar()` 把 `radiusMd` 映射为 `--ws-radius-md: var(--dsw-radius-md)`；`plan-page.ts:319,334`、`record-page.ts:659-660` 引用的 `--ws-radius-md/lg` 有定义 | 符合 | 无 |
| 视觉§2.5 / 落地§3.2：分组色 4 组（数据/接口/代码与执行/工具） | `theme.ts:81-94` | 静态：light `#1d3409/#a11795/#aa1852/#209780`，dark `#daf471/#f5b8e6/#e56c84/#d2f9ec`，与落地§3.2 实机求解达标集一致 | 符合 | 无 |
| 落地§3.2：分组色可被宿主覆盖 `--dsw-workset-group-*` | `theme.ts:136-142` | 静态：`var(--dsw-workset-group-${k}, ${hex[k]})`，宿主声明同名变量即覆盖 | 符合 | 无 |
| 视觉§2.3：派生色仅允许 color-mix，原料全为宿主变量，比例上限 20% | `theme.ts:104-128` | 静态：5 条派生 `--ws-fail-fill`(16) / `--ws-block-fill`(16) / `--ws-block-fill-selected`(24) / `--ws-approval-fill`(12) / `--ws-norecord-fill`(18)；原料为 stateError/stateBusiness/stateWarn/surfacePanel/textSecondary | 符合 | 选中底 24% 略超 20% 上限，属落地§3.2 实测取值，建议复核 |
| 视觉§2.1：组件内不写 hex / rgb / hsl / light-dark 硬编码 | 全仓 grep `#[0-9a-fA-F]{6}` / `rgb(` / `hsl(` / `light-dark(` | 静态：除 `theme.ts:83-92` 自建分组色兜底外，组件源码无硬编码色值 | 符合 | 无 |
| 视觉§2.6 禁用 11：状态色不得作文字色；文字一律 `label-primary/secondary` | `src/client/ui/plan-canvas.ts:314`；`controls.ts:388`；`src/client/ui/param-block.ts:106`；`plan-inspector.ts:188` | 静态：失效行第 2 行文字用 `token.stateError`；Select 错误文案用 `stateError`；参数解析失败文案用 `stateError`；超限计数用 `stateError` 文字色 | 偏差 | 违反 §2.6-11；浅底 4.31:1 不达 4.5，需改为 `label-primary`，状态色只保留给描边/图标/圆点 |
| 视觉§2.4 / §6「被拦下」：不用 error 色，空心 + 1px `label-primary` + ⊘ | `record-flow.ts:72-75,202` | 静态：`blocked` 底 transparent、描边 `token.borderSelected`（label-primary 系）、`blocked` 图标，未引 stateError | 符合 | 无 |
| 视觉§2.6-8 / §5.7：禁用态不用 opacity，改 L2 底 + secondary 文字 | `controls.ts:124-131`；`controls.ts:134,153` | 静态：禁用分支走 `surfaceInset` + `textSecondary`，无 opacity；但 `loadingStyle` 叠加 `opacity: 0.6`，加载/禁用叠加时透明度生效 | 偏差 | 加载态透明度与「禁用不用 opacity」规则有重叠；建议禁用分支剔除 loadingStyle |
| 视觉§4.1：11px 最小字号且不用于中文 | 全仓 grep `11px` | 静态：11px 仅用于 mono 数字、耗时、字节数、时间轴刻度（`record-timeline.ts:84`、`param-block.ts:135`、`record-flow.ts:184` 等），无中文 11px | 符合 | 无 |
| 视觉§2.5：分组色不作 >16px 实心填充，只做 2px 竖条/小图标 | `plan-canvas.ts:127-139,273-275`；`record-flow.ts:137`；`record-timeline.ts:145` | 静态：分组色只出现在 2px 竖条与图标 currentColor，无大面积色块 | 符合 | 无 |
| 视觉§2.2 / §7.4：无渐变、无阴影、无装饰纹理；动效仅 120ms 透明度/描边 | `primitives.ts:197-199`；全仓 grep `gradient` / `box-shadow` | 静态：`transitionStyle` 仅 opacity/border-color/outline-color；无 gradient、无 box-shadow | 符合 | 无 |

## 2. 度量与布局

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 视觉§4.1：桌面基准 1280 / 最小支持 1200 | `metrics.ts:19-20` | 静态：`pageBase:1280`、`pageMin:1200` | 符合 | 无 |
| 视觉§4.1：断点 `<720` 单列 / `720–1199` 两栏 / `≥1200` 三栏 | `metrics.ts:97-100`；`plan-page.ts:156-157`；`record-page.ts:53-55` | 静态：`BREAKPOINT{mobile:720,desktop:1200}`；两页 `tierOf()` 三档推导一致 | 符合 | 无 |
| 视觉§4.2：预设页三栏 `grid-template-columns: 18fr 52fr 30fr; gap: 20px`；主体 `padding 0 24px 24px` | `plan-page.ts:493-499`；`metrics.ts:22-26` | 静态：实际 `threeCol ? '215px minmax(0,1fr) 357px' : '215px minmax(0,1fr)'`；grid 规则内无 `gap`；`planGrid/colGap/gutter` 常量已定义但页面未引用 | 偏差 | 栏间距 20px 未落地（目录/检查器靠 0.5px 边框分隔）；三栏比例由 fr 比改为固定 px + 弹性中栏；四周 24px 未在主体层声明 |
| 视觉§4.2：1280 下三栏 215 / 620 / 357px | `plan-page.ts:495` | 静态：左右栏固定 215/357 ✓；中栏 `minmax(0,1fr)`，620px 为 1280−215−357−2×20 的推导值，代码不约束中栏宽度 | 偏差 | 非 1280 宽度下中栏与设计推导值不一致；620 无静态可核对的落点 |
| 视觉§4.1：目录行高 44（移动 48） | `metrics.ts:14`；`plan-canvas.ts:93` | 静态：`ROW_HEIGHT.catalog{desktop:48,mobile:56}`；目录行 0.1.43 起改为两行（名称 + 工具/目标事实），行高按 48/56 落地，行内 5px 上下内边距 | 设计变更 | 比规范高 4/8px，为两行信息留出行距；面板宽仍为 215；分区标题 14/500，分类签 12/500 primary（L2 底 + 分组色竖条）；目录按 `auto-fill minmax(168px,1fr)` 排 1/2/3 列，1 个和多个插件都保持同一张卡片宽度，单插件分类不被拉成横条；所有宽度目录行都带 0.5px 卡片描边，移动端只改行高与禁拖 |
| 视觉§5.2：画布方块 160×96 固定 | `metrics.ts:40-41`；`plan-canvas.ts:238-239` | 静态：`width:160,height:96` | 符合 | 无 |
| 视觉§4.2：顶栏高 56（移动 48），左右内边距 24 | `metrics.ts:27-28`；`plan-page.ts:287-288`；`record-page.ts:369,378` | 静态：顶栏 `height:56`、`padding:0 24px`；移动分支 48 | 符合 | 无 |
| 视觉§4.2：底栏高 64（移动 56），左右内边距 24 | `metrics.ts:29-30`；`plan-page.ts:454-455` | 静态：高度 64 ✓；底栏 `padding:0 16px`，非 24 | 偏差 | 底栏左右留白少 8px；与顶栏 x=24 基线（视觉§4.4）不对齐 |
| 视觉§5.17：常驻条高 36（移动 40），sticky top=56 | `metrics.ts:36-37`；`live-bar.ts:54,145` | 静态：`height:36/40`、`position:sticky;top:56` | 符合 | 无 |
| 视觉§4.3：记录页 `grid-template-columns: 1fr 360px; gap: 20px; padding: 20px 24px 24px`；平板 300px | `metrics.ts:33-34`；`record-page.ts:689,127` | 静态：列宽 `1fr 360px` / 平板 300 ✓；grid 规则内无 `gap`；画布区 padding 24（490），主体层未声明 20/24 节奏 | 偏差 | 栏间距 20px 未落地；检查器与画布区间距靠边框 |
| 视觉§4.2：检查器内边距 16px；三段之间 0.5px 分隔 + 上下各 16px | `plan-inspector.ts:19-25,196` | 静态：`panelStyle{padding:16px}`；`sectionStyle{padding:'16px 0'}` + `borderBottom: 0.5px solid token.border` | 符合 | 无 |
| 视觉§5.19：目录分组标题 14/500（§4.2 记 14/500），上 12px / 下 8px | `plan-page.ts:344-358` | 静态：目录为 `filtered.map(...)` 扁平渲染，无分组标题节点；`GROUP_LABEL` 未在页面使用 | 缺失 | 分组层级（体验§1.3 IA）在目录中不可见；读屏无分组锚点 |
| 视觉§4.2：点阵 2px 圆点（r=1），间距 16px，色 `border-l2` | `metrics.ts:43-44`；`plan-canvas.ts:403,419-423` | 静态：`dotRadius:1`、`dotSpacing:16`；SVG circle r=1/zoom，pattern 宽高 16，填充 `token.border` | 符合 | 无 |
| 视觉§4.2：方块吸附 16px | `metrics.ts:42`；`plan-canvas.ts:449-451,473-475` | 静态：`snapToGrid()` 按 16 取整；拖放落点经 `snap(xy)` | 符合 | 落点实际由 `layout()` 自动换行，snap 坐标未回写方块定位 |
| 视觉§4.3：时间轴高 28px sticky | `metrics.ts:68`；`record-timeline.ts:113` | 静态：`height:28`、`position:sticky;top:0` | 符合 | 无 |
| 视觉§4.3：泳道行高 40（移动 44）；块高 24；行首列 120/100/88 | `metrics.ts:10,60-64`；`record-timeline.ts:135-136,337` | 静态：行高 40、块高 24、行首宽 120/100/88 三档 | 符合 | 无 |
| 视觉§4.3 / §5.8：步骤框 200 宽（展开 320）；胶囊 176×28；框间距 96（箭头长 80） | `metrics.ts:47-57`；`record-flow.ts:119,177,234`；`record-page.ts:501` | 静态：`stepWidth 200/320`、`pillWidth 176`、`edgeLength 80`；胶囊高 28 | 符合 | 无 |
| 视觉§4.1：控件高 32 / 图标按钮 28 / 文字按钮 24 / 触控 44 | `metrics.ts:73-77`；`controls.ts:91,115,108` | 静态：按钮 32、图标按钮 28、文字按钮 24；触控 44 常量在位 | 符合 | 无 |
| 视觉§4.2：检查器宽 357（预设）/ §4.3 360（记录） | `plan-page.ts:423`；`record-page.ts:127`；`metrics.ts:33-34` | 静态：预设栏 357、记录栏 360/300 | 符合 | 无 |
| 视觉§4.2：顶栏标题 15/500；统计 13/400 tabular-nums | `plan-page.ts:293`；`record-page.ts:84-97` | 静态：标题 15px/500；统计 13px、`tabularStyle` | 符合 | 无 |

## 3. 预设页组件

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 视觉§5.1：图标 16 + 8px + 插件名 13/500 + 撑开 + 「N 个工具」12/400 + 8px + 把手 16 | `plan-canvas.ts:154-170` | 静态：行内 Icon 16、名称 13/500、工具数 12/400、grip 16 | 符合 | 无 |
| 视觉§5.1：已加入左侧 2px 插件色竖条（高 20，距左 4px）；尾标「已加入」替换工具数；把手隐藏 | `plan-canvas.ts:127-139,168` | 静态：竖条 `left:4,top:12,width:2,height:20`；joined 态把手 `display:none`；尾标「已加入」 | 符合 | 无 |
| 体验§6.2 / 视觉§5.1：未接入行必须 `aria-disabled="true"` 而非 `tabindex=-1`；不可拖、不可点、`not-allowed` | `plan-canvas.ts:67,90,94,119-120` | 静态：`aria-disabled` ✓、`cursor:not-allowed` ✓、`tabIndex=0`（未接入行可聚焦）；自动发现项在 `toCatalogEntry` 里 `registered:false`，行显示「未接入」且不可拖/点 | 符合 | 键盘可聚焦听到「未接入」；自动发现行不再伪装成可加入插件 |
| 视觉§5.1：搜索命中行下方展开工具名列表，12/400 mono secondary，左缩进 36，行高 20 | `plan-canvas.ts:173-185`；`plan-page.ts:348-357` | 静态：`matchedTools` 子组件存在；`PlanPage` 构造 `CatalogRow` 时未传 `matchedTools`，该列表永不渲染 | 缺失 | 搜索命中的工具名不可见；需在目录行按 `filter` 命中回传 |
| 视觉§5.1：行尾 12px warn 警示图标 + tooltip「参数中发现连接串」；不改行底色 | `plan-canvas.ts:161-164` | 静态：`hasSensitiveParam` 时渲染 warning 12px；tooltip 文案由宿主参数决定 | blocked | 敏感参数标志数据源未接入（`CatalogEntry.hasSensitiveParam` 无取值路径），实机/联调后复核 |
| 视觉§5.2：方块 160×96、padding 12、竖条 y=12→84 | `plan-canvas.ts:238,262,273-275` | 静态：padding 12；竖条 `top:12,height:72`（12→84） | 符合 | 无 |
| 视觉§6 选中：描边 1px `label-primary` + 底色变化（L3）+ `aria-current`；不靠色相 | `plan-canvas.ts:225-228,250,265` | 静态：选中描边 1px `borderSelected` ✓、`aria-current="true"` ✓；底色恒 `surfacePanel`，无 L3/选中底第二通道 | 偏差 | 选中仅靠描边；深色下描边对比有限，需补选中底色通道 |
| 视觉§5.2：× 移除按钮为兄弟节点，20×20，`label-secondary` 常显，`aria-label` | `plan-canvas.ts:330-355` | 静态：`button` 与信息区兄弟排布；20×20；`aria-label="移除 ${name}"`；图标 12px secondary | 符合 | 无 |
| 视觉§5.2：实例失效 — 左上 6px 圆点（距左/上 10）、1px error 描边、文案「实例失效 · 重选」，第 2 行文字必须 `label-primary` | `plan-canvas.ts:217,223-224,278-290,314`；`plan-page.ts:435` | 静态：圆点 6px ✓、描边 1px stateError ✓、文案 ✓；第 2 行文字误用 `stateError`（见 §1 偏差行）；`instanceInvalid` 在页面层硬编码 `false` | 偏差 | 文字色违反 §2.6-11；失效态无数据来源，实机不可见 |
| 视觉§5.2：插件不可用 — 图标/名 secondary、第 3 行「不可用」、0.5px 虚线描边 | `plan-canvas.ts:212,221,266,300` | 静态：`unavailable` 分支 secondary 文字 + `不可用` + dashed 描边 | 符合 | 数据源 `available` 恒 true（`catalog.ts:60`），实机复核 |
| 视觉§5.2 / §5.19：提示未生效 — 第 3 行右侧 12px warn 图标 + tooltip「提示未生效」 | `plan-canvas.ts:323-326`；`plan-page.ts:401` | 静态：组件位存在；`hintIneffective = item.hint.trim() !== '' && !item.readOnly ? false : undefined`，结果恒 `false/undefined`，标记永不出现 | 偏差 | 提示写入失败回读未接入；方块上看不到未生效标记 |
| 视觉§5.3：占位块 160×96、1px 虚线、transparent 底、plus+「拖入插件」；不可聚焦/拖动/点击；恒有且仅有 1 个 | `plan-canvas.ts:362-390`；`plan-page.ts:406-408` | 静态：组件 `presentation`+`aria-hidden`、不可聚焦 ✓；但页面仅在 `draft.length===0` 时渲染，已加入方块后占位块消失 | 偏差 | 违反 §5.3「即使 6 个插件全部加入也保留」；需恒渲染 1 个 |
| 视觉§4.2：点阵 SVG pattern 实现，非渐变 | `plan-canvas.ts:412-427` | 静态：`<pattern>` 内 circle；无 gradient | 符合 | 无 |
| 视觉§4.3：缩放/平移用 transform；snap 16；支持拖放 | `plan-canvas.ts:467-476,489-490`；`plan-page.ts:381,377-378` | 静态：`transform: translate(panX,panY) scale(zoom)`、`transformOrigin:'0 0'` ✓；`onPan` 为空函数，`panX/panY` 恒 0，平移不可用 | 偏差 | 画布只支持缩放，不支持拖拽平移；大面积目录/方块时视野不可移动 |
| 视觉§5.19：缩放控件 − / + / 适应窗口，28×28，间距 4，容器 L1+0.5px 边框+sm 圆角，比例 11 mono 置于其间 | `plan-canvas.ts:517-562` | 静态：三按钮 28×28、gap 4、容器 L1+border、比例 11px mono ✓；定位 `right:12+108`（546），设计为「标注左侧 12px」 | 偏差 | 控件位置与标注相对关系与设计相反；圆角引用 md fallback 而非 sm |
| 视觉§5.19：画布右下标注「位置不参与执行」12/400 secondary，距右下 12px，不随缩放平移 | `plan-canvas.ts:504-509`；`plan-page.ts:410` | 静态：标注为 viewport 兄弟节点，不在 transform 层内；测试 `plan-page.test.mjs:52` 断言文案「位置不参与执行」 | 符合 | 无 |
| 视觉§5.19：搜索框高 32、左 16px 搜索图标（距左 8）、有值时右侧 20×20 清除按钮 | `plan-page.ts:324-342` | 静态：input 高 32、L0 底、0.5px 边框；无左侧 search 图标、无清除按钮 | 缺失 | 搜索入口缺少图标与一键清除；触屏/窄屏找回关键词成本高 |
| 视觉§5.19：修订号 chip 高 20、padding 0 6、底 L2、无描边、11/400 mono secondary、不可交互 | `plan-page.ts:269-278` | 静态：chip 有 0.5px `border`（273）；padding `2px 8px`；圆角 `--ws-radius-sm` 未定义（见 §1）；无固定高 20 | 偏差 | chip 规格四处不符：描边、内边距、圆角变量、高度 |
| 视觉§4.2：环境选择器右对齐，宽 240，高 32 | `plan-page.ts:296,301` | 静态：`width:240,height:32`；固定 `disabled`，值「本机」；测试 `plan-page.test.mjs:49-50` 断言「目标环境」「本机」 | 符合 | 环境注册表未接入（D5），见 §4.15 |
| 体验§1.3：目录四组 数据 / 接口 / 代码与执行 / 工具 | `catalog.ts:29-34`；`plan-canvas.ts:39-44` | 静态：`GROUP_OF` 中文→key 映射齐备；`GROUP_LABEL` 四组文案齐备 | 符合 | 分组未在页面渲染，见 §2.12 |

## 4. 预设页交互与状态机

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 落地§5.4：draft / confirmed / revising 三态由归档、dirty、修订号推导 | `plan-page.ts:76-86,153-155` | 静态：`record===null → draft`；`sameDraft(draft,committed) → confirmed`；否则 `revising`；`sameDraft` 比对 plugin/instanceId/readOnly/hint 四字段 | 符合 | 无 |
| 落地§5.4：archived（归档）全页只读第四态 | `plan-page.ts:47` | 静态：`PlanState` 联合类型仅 `'draft' \| 'confirmed' \| 'revising'`，无 archived 分支与只读锁定 | 缺失 | 归档方案打开后仍可编辑；需补 archived 态与整页冻结 |
| 落地§5.4：confirmed「控件可编辑但值未变」；编辑即转 revising；frozen 派生 | `plan-page.ts:155,213`；`plan-selection.ts:45-47` | 静态：`frozen = planState==='confirmed'`；`update()` 首句 `if (frozen) return`，confirmed 态所有写操作被拦截，无法经编辑进入 revising | 偏差 | revising 态在 UI 上无进入路径；与「confirmed 可编辑、改动转 revising」口径相反 |
| 体验§4.4 / 视觉§4.2：撤销一步（单步历史）；禁用态应随历史派生 | `plan-page.ts:178-181,217-222,466` | 静态：`history` 为 `useRef`；撤销按钮 `disabled: history.current.length===0`，ref 变更不触发重渲染；禁用态在渲染期读取 ref 当前值，未派生自 state | 偏差 | 历史入栈/出栈与重渲染时机耦合；若某次提交未伴随 setState，按钮禁用态可能滞后；建议历史长度进 state 或用派生值 |
| 视觉§4.2：放弃修订按钮仅 revising 出现 | `plan-page.ts:467,224-230` | 静态：`planState==='revising'` 才渲染「取消」；`reset()` 回滚 draft 到 committed | 符合 | 无 |
| 视觉§5.2 / §6：「确认并开始」置灰条件 — 目录空 / 环境未选 / 实例失效 / 提示超限 | `plan-page.ts:471` | 静态：仅 `draft.length===0` 一个条件；环境固定 local 无未选分支；实例失效未接入；提示超限由 `maxLength` 硬阻止 | 偏差 | 失效实例 / 环境不可达时主按钮仍可点；阻断条件未参与置灰推导 |
| 视觉§4.2：底栏统计「已加入 N 个插件 · M 个工具」；预览不计入 | `plan-selection.ts:53-59`；`plan-page.ts:461` | 测试 `plan-selection.test.mjs:67-82`：`footerStats` 只由 draft 推导，预览插件不计入工具数；断言 `1 个插件 · 2 个工具` | 符合 | 无 |
| 体验§2.1：预览与选中状态拆分，不污染 draft / revision | `plan-selection.ts:30-39`；`plan-page.ts:96-97,199-210` | 测试 `plan-selection.test.mjs:36-65`：点未加入行只写 `preview`，draft 长度/引用不变；点已加入行只写 `selected`；点空白双清 | 符合 | 预览态为用户本轮裁决新增能力，见 §11.1 |
| 功能§4.3（已被用户本轮裁决覆盖）：点击目录行加入/移除；仅拖入画布加入；点击未加入行只读预览，点击已加入行只选中 | `plan-selection.ts:30-34`；`plan-page.ts:199-203` | 测试 `plan-selection.test.mjs:36-59`：`clickCatalogRow` 按 joined 分支写 preview / selected，不写 draft；见 §10.1 | 符合（用户裁决覆盖设计 §4.3） | 功能§4.3「点击即加入、触屏退化为点击」不再作为判偏差依据 |
| 落地§2.1：重复拖入同一插件聚焦已有方块；拖出画布移除 | `plan-page.ts:382-384`；`plan-canvas.ts:98-102` | 静态：拖入 `add(plugin)`，重复时 `select(plugin)`；无「拖出画布移除」路径 | 缺失 | 移除方块只能靠 × 按钮；拖拽移除交互未实现 |
| 体验§2.1：点画布空白回空态（选中/预览同时清空） | `plan-canvas.ts:477-479,492-494`；`plan-page.ts:206-210,386` | 静态：`onBackgroundClick` 判 `ev.target===ev.currentTarget`；`clickBackground()` 双清；测试 `plan-selection.test.mjs:61-65` | 符合 | 无 |
| 体验§1.3 / §6.2：阻断原因列表置于底栏，每项可点击定位到对应方块 | `plan-page.ts:447-474` | 静态：底栏仅统计 + 撤销 + 取消 + 确认；无阻断原因列表、无可点击定位项 | 缺失 | 实例失效/环境不可达原因不可读、不可跳转 |
| 体验§2.5 / §4.5：环境切换弹确认浮层，默认焦点「取消」，焦点 trapped | `plan-page.ts:49,302` | 静态：环境固定 `{id:'local',displayName:'本机'}`，Select `disabled`；无切换入口、无确认浮层 | blocked | 依赖环境注册表与宿主审批服务；本轮不判实现缺失 |
| 体验§6.4：确认成功播报「已确认，修订号 N」；写入失败回滚草稿 + alert 提示 + 重试 | `plan-page.ts:232-265` | 静态：`submit()` 为 `try/finally`，无 `catch`；失败不回滚 draft、无 role=alert；成功文案「已确认，可从右上角…」非「已确认，修订号 1」 | 偏差 | 写失败时草稿与后端状态可能不一致；无失败播报与重试路径 |
| 落地§2.1：实例选项 / 实例失效 / 环境不可达校验出口 | `plan-page.ts:433-436` | 静态：`instanceOptions: []`、`instanceInvalid:false`、`environmentUnreachable:false` 全部硬编码 | blocked | 校验依赖宿主 `instances.list()` / `validate()` 联调；前端出口 prop 已留 |
| 体验§1.3：目录排序 — 最近使用 → 已加入 → 分组序 | `plan-page.ts:170-176` | 静态：`filtered` 按原始 `entries` 顺序过滤，无最近使用排序、无已加入前置 | 缺失 | 常用插件不前置；目录顺序与设计 IA 不符 |
| 体验§8.2：目录/统计旁 tooltip 14 字以内；环境选择器下方常驻副文案「全页唯一。切换后已选实例会重新校验。」 | `plan-page.ts:296-306` | 静态：Select option 内 sub「宿主只提供本机环境」仅展开可见；选择器下方无常驻 18 字副文案；无统计 tooltip | 缺失 | 「目标环境」概念解释不常驻，检查器三条常驻概念之一未闭环（另两条见 §5 检查器行） |

## 5. 执行记录页组件

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 视觉§4.3：顶栏 56；标题 15/500；统计 13/400 tabular；「N 失败」500 + ✕；「N 被拦下」500 + ⊘；右：分段 128 + 轮次下拉 140 | `record-page.ts:361-388,333-340,81-98` | 静态：标题/统计/分段/轮次下拉齐备；失败段 `stateError` 图标 500；拦下段 `borderSelected` 图标 500 | 符合 | 无 |
| 视觉§4.1：三档响应式 wide / mid / narrow | `record-page.ts:53-55,689` | 静态：`tierOf()` ≥1200 / ≥720 / else；网格与面板随档切换 | 符合 | narrow 档细节见 §9 deferred |
| 视觉§5.17：常驻条五态 — 执行中 / 等待审批 / 无进行中 / 被拦下 / 记录中断 | `live-bar.ts:16,72-135`；`record-page.ts:299-303` | 静态：组件 `mode` 五态齐备（idle/running/awaiting-approval/has-blocked/interrupted）；页面 `liveMode` 仅推导 idle/running/has-blocked，`awaiting-approval` 与 `interrupted` 永不传入 | 偏差 | 审批等待与记录中断在常驻条上不可见；页面态推导缺两支 |
| 视觉§5.17 / 体验§6.2：常驻条 `role=status`、`aria-live=polite`、`atomic`；耗时 100ms 刷新不进 live region | `live-bar.ts:140-142,158,57-65` | 静态：`role="status"`、`aria-live="polite"`、`aria-atomic="true"`；可见文本与 `liveText` 分离，耗时不写入播报串 | 符合 | 无 |
| 体验§6.4：普通完成 5s 节流播报；失败 / 被拦下 / 审批 / 中断立即播报 | `live-bar.ts:33-50`；`record-page.ts:218,250-266,717` | 静态：`createAnnouncer` 5s 节流纯函数已实现但未被 `RecordPage` 引用；页面 announcement 仅覆盖轮次切换、失败、折叠；普通完成不播报，拦下/审批/中断无立即播报 | 偏差 | 播报策略只闭环了失败一支；节流器成未接线死代码（见 §11.5） |
| 视觉§5.18：>8 步可折叠；仅「已完成且无失败」可折；失败 / 被拦下 / 中断 / 运行中永不折 | `record-flow.ts:369-371`；`record-page.ts:443` | 测试 `ui-render.test.mjs:76-80`：`canCollapse` 对 `done` 为 true，对 `has-failed/has-blocked/interrupted/running` 全 false；折叠行文案「已完成」 | 符合 | 无 |
| 视觉§4.3：就地甘特，不跳页、不换视图 | `record-page.ts:454,513-551`；`record-flow.ts:277-300` | 静态：`expanded` 时步骤框内联铺 `StepGantt`；折叠行 `onToggleExpand` 就地展开 | 符合 | 无 |
| 视觉§4.3：泳道行数 = 插件数，恒定不滚动（≤6）；不虚拟化 | `metrics.ts:132`；`record-timeline.ts:379-473`；`record-page.ts:618` | 静态：`LANE_MAX_ROWS=6` 已定义；`LaneView` 未做 6 行截断/上限判断；插件数 >6 时行高累加、可纵向滚动 | 偏差 | 「恒定不滚动」未强制；超 6 插件布局溢出 |
| 视觉§5.14：时间轴 major 5s / minor 1s；标签 11px 不随缩放；sticky | `record-timeline.ts:57-105,391`；`metrics.ts:69-70` | 静态：`majorTickSeconds 5`、`minorTickSeconds 1`；刻度标签 11px；轴 sticky top 0 | 符合 | 无 |
| 视觉§5.13：当前线 1px business；执行中线端 business 底「当前」标签；结束不画线，标「已结束」；中断分支 | `record-timeline.ts:289-332` | 静态：`running` 画线 + business 底标签；`ended` 无线 + 「已结束」；`interrupted` 标签分支在位；页面 mode 仅 running/ended（`record-page.ts:133`） | 偏差 | 中断当前线组件具备，页面未推导中断态（同 §5.3） |
| 视觉§5.12：审批竖带 min 8px、贯穿全部行、`approvalFill`、左右 0.5px warn、胶囊 20px warn 底 + warn 边；三态只换图标/文案 | `record-timeline.ts:227-281` | 静态：`ApprovalBand` 三态 approved/denied/pending 齐备，胶囊 20px；`presentation`+`aria-hidden` | blocked | 页面 `approvals: []` 硬编码（`record-page.ts:134`），事件数据未接入 |
| 视觉§5.15：三标签 — 步骤级 输入/声明/请求头；调用级 参数/声明/请求头；不可合并/重排/关闭 | `record-inspector.ts:19-20,211-214` | 测试 `ui-render.test.mjs:110-139`：调用级渲染「参数/声明/请求头」；步骤级渲染「输入」 | 符合 | 无 |
| 视觉§5.15：标签高 36（移动 40）、padding 0 12、min 72、左对齐、选中 2px primary 指示条贴下缘、roving tabindex | `record-inspector.ts:51,64,68,83-95,197` | 静态：tablist/tab、`aria-selected`、roving `tabIndex`；选中 2px 底条；minWidth 72；左对齐 | 符合 | 无 |
| 视觉§5.15：标签右侧 4px + 计数 12/400 mono secondary（如「声明 12」） | `record-inspector.ts:57-97` | 静态：标签仅文案，无计数后缀渲染 | 缺失 | 标签上看不到条目数；需按参数/声明/请求头计数 |
| 体验§6.2：标签 `role=tab` 配 `aria-controls`；面板 `role=tabpanel` + `aria-labelledby` | `record-inspector.ts:46,62,224` | 静态：tablist/tab 角色在位；tab 无 `aria-controls`；面板 div 无 `tabpanel` 角色与 `aria-labelledby` | 缺失 | 读屏无法在标签与面板间建立关联 |
| 功能§9 / 视觉§5.16：脱敏 6 字段规则 + 插件自报 sensitive；值 `••••` + 字节数；不提供明文开关 | `param-block.ts:17-21,59-64,127-134`；`metrics.ts:135` | 静态：`SENSITIVE_KEYS` 6 字段；脱敏值 `••••` + `(N 字节)`；无明文切换控件 | 符合 | 无 |
| 视觉§5.16：折叠 >12 行或 >2048 字节，预览前 8 行，就地展开不跳页 | `param-block.ts:110-111,139-161`；`metrics.ts:116-119` | 静态：`maxLines 12`、`maxBytes 2048`、`previewLines 8`；折叠态底部「… 其余 N 行 · N KB」就地展开 | 符合 | 无 |
| 功能§7.2：请求头只给字段名 + 字节数，不给值；懒加载 + 缓存 3 条 | `record-inspector.ts:115-125`；`record-page.ts:268-285,49` | 静态：HeaderPanel 只渲染 `name` + `formatBytes`；`HEADER_CACHE_SIZE=3`，LRU 淘汰；值在宿主侧截断（旧表 D1 裁决项） | 符合 | 无 |
| 视觉§5.16：参数/请求头加载中 = 骨架 3 行 L2 条（高 16，间距 8），`aria-busy` 无闪烁 | `record-inspector.ts:105-107` | 静态：请求头加载态为文本「正在取请求头…」，未用 `Skeleton` 三行骨架 | 偏差 | 加载视觉与 §5.16 不符；无 `aria-busy` 骨架 |
| 视觉§5.16：事件编号行 callId / seq 可复制，可复制的只有这两项；复制反馈 ✓ 保持 1.2s + 「已复制」 | `param-block.ts:185-227`；`record-inspector.ts:155-158` | 静态：`CopyableRow` 仅挂 callId/seq；反馈 1.2s；`role=status` 播报「已复制」 | 符合 | 无 |
| 视觉§6「被拦下」：错误码 chip 11px mono，可复制 | `record-flow.ts:33,76`；`record-inspector.ts` | 静态：`blockCode` 字段透传到 CallRecord，但胶囊/检查器均未渲染错误码 chip，无复制入口 | 缺失 | 拦截错误码不可读、不可复制；定位拦截原因缺通道 |
| 功能§8：调用 >200 条上虚拟列表；行高固定 32 | `record-page.ts:50,568-612`；`virtual-list.ts:37-151` | 静态：`VIRTUALIZE_AT=200`；`VirtualList` 行高 32 固定；超出 200 走虚拟化分支 | 符合 | 无 |
| 虚拟列表：`aria-setsize` + `aria-posinset`，否则读屏报「1 of 1」 | `virtual-list.ts:116-117` | 静态：每行写 `aria-setsize=total`、`aria-posinset=i+1` | 符合 | 无 |
| 功能§5.4：步骤级「输入」= 上一步结果条数、本步用户消息、注入集变化 | `record-inspector.ts:172-181` | 静态：StepPanel 仅逐调用渲染参数块；无结果条数、用户消息、注入集变化三类条目 | 偏差 | 步骤级输入语义不完整；决策上下文缺失 |
| 视觉§5.16：声明面板 — 顶部「工具注册时的声明 · 只读」+ 锁图标；二级折叠默认收起；无编辑控件 | `param-block.ts:231-277`；`record-inspector.ts:231-236` | 静态：标注 + lock 图标；参数区 `defaultCollapsed`；无输入控件 | 符合 | 无 |
| 落地§2.2：记录页整页只读，不提供任何写操作 | `record-page.ts` 全文件 | 静态：无写宿主方法调用；控件均为展示/选择/复制 | 符合 | 无 |
| 体验§3.2：轮次下拉列出历史轮次 | `record-page.ts:320-325,188` | 静态：Select 选项来自 `rounds`；一次取全量轮次（旧表偏离 1：未按轮次懒取） | 符合 | 轮次数据口径以 host 维度结论为准 |
| 体验§3.3：跟随当前 — 手动滚动后暂停跟随并出现「回到当前」；`behavior:auto` | `record-page.ts:240-248,390-393,709-714`；`live-bar.ts:187-189` | 静态：`userScrolled` 置位后 `showBackToCurrent`；按钮 `behavior:'auto'` 回滚 | blocked | 滚动暂停/恢复时机与手感需实机复核 |
| 视觉§5.8：步骤框为复合控件 — 框 button + 内部胶囊兄弟 button | `record-flow.ts:224,262-268,107` | 静态：`StepNode` 外层 button；`CallPill` 独立兄弟 button，互不嵌套 | 符合 | 无 |
| 视觉§6：胶囊六态四通道 — 成功 / 失败 / 拦下 / 进行中 / 中断 / 未落盘 | `record-flow.ts:64-103` | 静态：六态样式分支齐备；进行中圆点 + 右端开口；中断开口 + 虚线；未落盘虚线 closed | blocked | 未落盘（桥接缺 result/end）数据源依赖会话日志，联调复核 |
| 视觉§5.10：箭头 1px secondary 不染色；条数标注在箭头上方 8px 居中；失败 ✕ + primary 文字 | `record-flow.ts:312-363` | 静态：箭头 `stroke=token.border`（secondary 系）1px；标注居中；失败 ✕ + primary；测试 `ui-render.test.mjs:86-91` 断言 `aria-hidden` + 标注文案 + `stroke-width=1` | 偏差 | 标注文本未进入步骤框 `aria-describedby`（`record-flow.ts:228` 仅挂 `statusDescId`），违反体验§6.2 硬规则 |
| 视觉§5.11：泳道块 `aria-label` 携带插件/工具/状态/耗时全量 | `record-timeline.ts:155,161` | 静态：`aria-label` 由工具名 + 状态 + 耗时拼成 | 符合 | 无 |
| 视觉§5.11：块宽 <72px 不显示文字 | `record-timeline.ts:154,194-197` | 静态：`textMinWidth 72`，低于阈值仅留图标/色条 | 符合 | 无 |
| 视觉§5.8：步骤框头部状态位（✕ / ⊘ / 中断 / 进行中）+ 「N 失败」 | `record-flow.ts:187-213` | 静态：头部按状态渲染图标与计数；失败段 500 | 符合 | 无 |
| 功能§5.2：单步甘特复用泳道块；缩放不改变字号 | `record-page.ts:537-549,540` | 静态：`StepGantt` 复用 `LaneBlock`；字号随轨道不随 zoom 变化 | 符合 | 无 |
| 体验§7.3：取数失败空态 + 重试 | `record-page.ts:418-426` | 静态：`error` 分支渲染失败文案 + 「重试」按钮 | 符合 | 无 |

## 6. 键盘与焦点

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 体验§4.1：跳过链接「跳到画布」「跳到检查器」，首个 Tab 可达 | 全仓 grep `skip` / `skip-link` | 静态：两页均无跳过链接；`primitives.ts:202-212` 有 `srOnlyStyle` 但未被使用 | 缺失 | 键盘用户必须遍历整个目录/顶栏才能进画布与检查器 |
| 体验§4.2：预设页 Tab 序 — 环境 → 搜索 → 目录行 → 方块 → × → 缩放 → 实例 → 开关 → 提示 → 撤销 → 主按钮 | `plan-page.ts:281-511`；`plan-canvas.ts` | 静态：DOM 顺序与该链路大体一致；× 为兄弟停靠点 ✓；分组标题无聚焦标注；缩放控件在画布内 | 偏差 | 目录分组标题不可聚焦；Tab 序在目录长列表内无锚点跳转 |
| 体验§4.2：Enter/Space 触发与按钮相同语义，不触发 click 之外的默认行为 | `plan-canvas.ts:108,255`；`record-flow.ts:231` | 静态：目录行/方块/步骤框 `onKeyDown` 判 Enter/Space 调 `onSelect`；button 原生语义兜底 | 符合 | 无 |
| 体验§4.2：方块间方向键移动；Home 首块 / End 末块 | `plan-canvas.ts:254-256` | 静态：方块 keydown 仅 Enter/Space；无 Arrow 键、Home/End 处理 | 缺失 | 键盘无法在方块间移动；长目录下只能 Tab 逐格 |
| 体验§4.3：记录页步骤间左右方向键；Home/End；Esc 清空选中 | `record-page.ts:395-411` | 静态：步骤层 ArrowLeft/Right + Home/End + Esc 在位；胶囊间无独立方向键导航 | 偏差 | 胶囊选中只能 Tab 进入；步骤内胶囊键盘路径不完整 |
| 落地§4.6：虚拟列表方向键 / Home / End / PageUp / PageDown；先 scrollIntoView 再 focus | `virtual-list.ts:79-103` | 静态：`focusRow` 先滚动容器再 `focus()`；`onKeyDown` 覆盖六键 | 符合 | 无 |
| 体验§4.5：下拉 Esc 关闭并回焦；选项上下移动 + `aria-activedescendant`；焦点循环 trapped | `controls.ts:313-317` | 静态：Esc 关闭 + 回焦触发器 ✓；无 Arrow 键选项导航、无 `aria-activedescendant`；无 Tab 循环 trap | 偏差 | 下拉选项只能鼠标点；键盘读屏遍历选项路径缺失 |
| 体验§4.3 / §6.2：标签页左右方向键切换（roving tabindex） | `record-inspector.ts:57-97` | 静态：TabBar 仅 onClick；无 keydown 方向键处理 | 缺失 | 键盘不能在 输入/声明/请求头 间切换 |
| 体验§4.4：Ctrl/Cmd+Z 撤销一步 | `plan-page.ts` 全文件 | 静态：无全局/局部快捷键监听 | 缺失 | 撤销只能点按钮；快捷键路径缺失 |
| 体验§4.4：Ctrl/Cmd+C 复制选中项 callId / seq | `param-block.ts:185-227` | 静态：仅按钮点击复制；无快捷键复制 | 缺失 | 选中调用后键盘复制不可用 |
| 体验§4.2：`/` 聚焦搜索；`1` / `2` 切换记录页视图 | `plan-page.ts` / `record-page.ts` | 静态：无快捷键监听 | 缺失 | 搜索与视图切换无键盘捷径 |
| 体验§6.3：拖拽需有键盘等价物（Enter/Space 加入/移除） | `plan-selection.ts:30-34`；`plan-canvas.ts:98-102` | 静态：按用户本轮裁决，加入仅经拖拽；Enter/Space 为预览/选中；无键盘加入路径 | 偏差（用户裁决下的已知风险，见 §10.6） | 与 WCAG 2.1.1 / 体验§6.3 冲突；是否保留键盘加入路径待主理人裁决 |
| 体验§6.5：插件不自建焦点环，服从宿主 `:focus-visible`；只设 `outline-offset` | `plan-canvas.ts:122`；`controls.ts:14-15`；`theme.ts:9` | 静态：组件未声明 outline 颜色/宽度；局部 `outlineOffset:-2px`；宿主 focus.css 全局声明 | blocked | 焦点环可见性（2px、business 色、offset）需装机后实机核对 |
| 落地§4.6：焦点行被卸载前移交容器（tabindex=-1）并记录待恢复索引 | `virtual-list.ts:58,69-76,130` | 静态：`pendingFocusRef` 记索引；容器 `tabIndex:-1`；回视口后恢复焦点 | 符合 | 无 |

## 7. ARIA 与语义

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 体验§1.2：地标 — 顶栏 header、目录 aside、画布 section、检查器 region、列表 ul | `plan-page.ts:281,310,419,448`；`record-page.ts:362,484,649`；`plan-inspector.ts:59,93,100,120,141` | 静态：两页 header/aside/section/region 角色齐备；检查器分段有标题 | 符合 | 无 |
| 视觉§5.1 / 体验§6.2：目录行 `role=button`、`aria-pressed`、`aria-describedby` | `plan-canvas.ts:88,92,96` | 静态：`role="button"`；`aria-pressed` 仅绑 joined；`aria-describedby` 挂分组/状态说明 | 符合 | `aria-pressed` 未绑 preview 态（预览非开关，合理） |
| 视觉§5.2：方块 `role=button`、`aria-current`、`aria-describedby`；× 兄弟按钮 | `plan-canvas.ts:247,250,251,330` | 静态：三属性齐备；× 独立 button | 符合 | 无 |
| 视觉§5.3：占位块 `presentation` + `aria-hidden` | `plan-canvas.ts:366-367` | 静态：`role="presentation"`、`aria-hidden="true"` | 符合 | 无 |
| 视觉§5.4：实例下拉 `combobox` + `expanded` + `controls` + `invalid` + `describedby` | `controls.ts:338-343` | 静态：`role="combobox"`；`aria-expanded/aria-controls/aria-invalid/aria-describedby` 齐备 | 符合 | 缺 activedescendant 见 §6.7 |
| 视觉§5.5：开关 `switch` + `checked` + `labelledby` + `describedby`；「开/关」冗余 | `controls.ts:239-242`；`plan-inspector.ts:127-133` | 静态：`role="switch"`；`aria-checked/aria-labelledby/aria-describedby`；右侧「开/关」文案 | 符合 | 无 |
| 视觉§5.6：提示 textarea `labelledby` + `describedby` + `invalid` + `maxlength` | `plan-inspector.ts:147,150-152` | 静态：四属性齐备；`maxLength=200` | 符合 | 无 |
| 视觉§5.8：步骤框 `button` + `current` + `expanded` + `describedby` | `record-flow.ts:224-228` | 静态：`aria-current/aria-expanded/aria-describedby` 齐备；测试 `ui-render.test.mjs:44-60` 断言 `aria-expanded="false"` + `role="button"` | 符合 | 无 |
| 视觉§5.9：胶囊 `button` + `current` + `describedby`；状态有可读文本 | `record-flow.ts:111-112,147-151` | 静态：`aria-current`；`aria-label` 含工具/状态/耗时 | 符合 | 无 |
| 视觉§5.18：折叠行 `button` + `expanded` + `controls` | `record-flow.ts:385-386` | 静态：`aria-expanded` + `aria-controls` 挂展开面板 id | 符合 | 无 |
| 视觉§5.11 / 体验§6.2：泳道 `role=table` + 标签 + `rowcount`；行 `row`；行首 `rowheader`；刻度 `columnheader`；块 `gridcell` + `aria-colindex` | `record-timeline.ts:387,411,341,88,158` | 静态：table/label/rowcount ✓、row ✓、rowheader ✓、columnheader ✓；块为 `button`，非 `gridcell`；表无 `aria-colcount` | 偏差 | 表格语义不完整；块的列位置读屏不可知 |
| 视觉§5.11：泳道块 `aria-label` 全量信息 | `record-timeline.ts:155,161` | 静态：见 §5.31 | 符合 | 无 |
| 视觉§5.14：刻度 `columnheader`，`aria-label="N 秒"` | `record-timeline.ts:88-89` | 静态：每个 major 刻度 `role="columnheader"` + 秒数标签 | 符合 | 无 |
| 视觉§5.12 / §5.13：当前线、审批带 `presentation` + `aria-hidden` | `record-timeline.ts:243-244,299` | 静态：装饰层 `aria-hidden="true"` | 符合 | 无 |
| 视觉§5.17：常驻条 `status` / `live` / `atomic` | `live-bar.ts:140-142` | 静态：见 §5.4 | 符合 | 无 |
| 功能§9：脱敏值 `aria-label` 不泄露明文 | `param-block.ts:131` | 静态：脱敏行 `aria-label` 为字段名 + 字节数，不含值 | 符合 | 无 |
| 视觉§5.16：骨架 `role=status` + 标签 + `busy`；骨架条 `aria-hidden` | `controls.ts:491,495` | 静态：`role="status"`、`aria-busy`；条 `aria-hidden` | 符合 | 请求头加载未用骨架，见 §5.19 |
| 视觉§6：错误码 chip 可复制 + `aria-label` | `record-flow.ts` / `record-inspector.ts` | 静态：无错误码 chip 渲染（同 §5.20） | 缺失 | 同 §5.20 |
| 体验§6.4：加入 / 移除 / 撤销 / 环境切换 / 确认成功 — 底栏 `status` 播报 | `plan-page.ts:447-474` | 静态：底栏无 `role=status` 播报区；统计文本为静态展示 | 缺失 | 操作结果读屏不可知 |
| 视觉§5.4：实例失效 alertive（控件下方 error 文案 + 6px 圆点） | `controls.ts:387`；`plan-page.ts:435` | 静态：`errorText` 分支有 `role="alert"`；失效数据未接入 | 缺失 | 控件出口在位，失效态不可见（blocked 数据） |
| 体验§6.4：提示字数仅在跨过 180 / 200 阈值时播报，不逐字播报 | `plan-inspector.ts:179-181` | 静态：`aria-live` 计数 span 常驻，每次输入计数文本变化即触发更新；未做「跨阈值才写入播报串」的节流 | 偏差 | 读屏随逐字输入播报字数；需阈值切换后再写 live region |
| 体验§6.4：记录页 announcement live region | `record-page.ts:717` | 静态：底部 `role=status` 区域挂 `announcement` | 符合 | 覆盖事件不全，见 §5.5 |
| 体验§1.3：目录分组标题 `h2`，列表 `aria-labelledby` 分组 | `plan-page.ts:344-358` | 静态：无分组标题节点（同 §2.12） | 缺失 | 同 §2.12 |
| 落地§4.6：虚拟化列表角色 list / table 可配 | `virtual-list.ts:114,138` | 静态：`role` prop 切换 list/table；行角色随之 listitem/row | 符合 | 无 |

## 8. 空态与异常

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 体验§7.1 / 视觉§5.19：目录空态「没有可用的插件」+ 副文案「插件需注册工作集条目才会出现在这里」；画布保留占位块 | `plan-page.ts:484-488` | 静态：文案「目录里还没有插件」/「宿主没有可用的工具…」；动作为「先看执行记录」；占位块此场景未保留 | 偏差 | 空态文案、副文案、动作三项与设计不符；占位块未按 §5.3 保留 |
| 体验§7.1：搜索无结果「没有匹配「xxx」的插件或工具」+「清除搜索」动作 | `plan-page.ts:346` | 静态：仅「没有匹配的插件。」；无关键词回显、无清除按钮 | 偏差 | 无结果原因不可辨；一键清除路径缺失（同 §3.17） |
| 视觉§5.4：插件无实例 — 控件内「本插件无实例选项」，禁用态样式 | `plan-inspector.ts:111`；`controls.ts:369` | 静态：空选项文案在位；禁用 L2 底 + secondary | 符合 | 无 |
| 视觉§5.4：环境无实例 — 「当前环境下没有可用实例」 | `plan-inspector.ts:111` | 静态：空态文案分支在位 | blocked | 实例数据未接入，联调复核 |
| 体验§7.1：检查器未选中「选中一个插件方块以配置实例、权限与决策提示」 | `plan-inspector.ts:61` | 静态：EmptyState 文案一致 | 符合 | 无 |
| 体验§7.1：记录页无已确认方案 — 「本会话还没有确认过工作集」+「去预设」 | `record-page.ts:428-437` | 静态：仅有 `steps.length===0` 一支空态；无「无已确认方案」独立分支与去预设动作 | 缺失 | 未确认方案进入记录页时空态口径错误 |
| 体验§7.1：本轮无调用 — 「第 N 轮没有工具调用」+ 切轮次动作 | `record-page.ts:432` | 静态：文案「这一轮还没有工具调用」；动作「先去配置预设」，非切轮次 | 偏差 | 文案轮次指代与动作目标不符 |
| 体验§7.1：记录检查器未选中「选中一个步骤或调用查看细节」 | `record-page.ts:669` | 静态：文案一致 | 符合 | 无 |
| 视觉§5.16：参数空 — 「无参数」12/400 secondary | `param-block.ts:96`；`record-inspector.ts:153,179` | 静态：空对象渲染「无参数」 | 符合 | 无 |
| 体验§7.1：声明空 — 「该步没有工具声明」 | `record-inspector.ts:232` | 静态：文案「该工具没有登记声明，或已卸载。」 | 偏差 | 文案口径不同；卸载场景表述未在设计中单列 |
| 视觉§5.16：请求头/参数加载骨架 3 行 + `aria-busy` | `record-inspector.ts:105-107` | 静态：文本加载态（同 §5.19） | 偏差 | 同 §5.19 |
| 体验§7.1：泳道无数据「本轮没有可显示的调用」 | `record-timeline.ts:379-473` | 静态：`rows` 为空时 LaneView 渲染空轨道，无空态文案 | 缺失 | 泳道空屏无解释 |
| 视觉§5.1 / §6：插件未接入 — 灰行 + 「未接入」尾标 + tooltip「该插件未注册工作集条目」 | `plan-canvas.ts:71-72,67`；`catalog.ts:59` | 静态：尾标/灰色在位；tooltip 未实现；`toCatalogEntry` 恒 `registered:true` | blocked | 未接入数据源未接入；tooltip 文案缺失 |
| 视觉§5.2：插件中途卸载 — 方块保留 + 「不可用」 | `plan-canvas.ts:212,221,266`；`catalog.ts:60` | 静态：不可用分支在位；`available` 恒 true | blocked | 卸载判定依赖宿主目录比对，联调复核 |
| 落地§5.4 / 体验§7.3：记录写入失败回滚草稿 + alert + 重试 | `plan-page.ts:232-265` | 静态：无 catch、无回滚、无 alert（同 §4.14） | 缺失 | 同 §4.14 |
| 功能§5.3：提示段写入失败标「提示未生效」 | `plan-page.ts:401`；`plan-canvas.ts:323-326` | 静态：标记恒不出现（同 §3.11） | 缺失 | 同 §3.11 |
| 视觉§6 / §5.17：记录中断态 — 开口图标 + 「记录中断 · 最后已知调用 #N」 | `record-flow.ts:205-209`；`record-timeline.ts:148,203-204`；`record-page.ts:299-303` | 静态：组件分支齐备；页面未推导 interrupted 态 | blocked | 中断判定依赖会话日志缺口；页面推导待接 |
| 视觉§6：桥接未落盘 — 虚线 closed + 「未落盘」 | `record-flow.ts:80-84,95` | 静态：样式分支在位 | blocked | 数据源依赖 tool/result、step/end 日志 |
| 体验§7.3：取数失败空态 + 重试（两页） | `record-page.ts:418-426`；`plan-page.ts:480-481` | 静态：记录页有重试按钮；预设页错误分支仅文案，无重试动作 | 偏差 | 预设页取数失败不可恢复 |
| 视觉§5.16：骨架静态不闪烁 | `controls.ts:486-500` | 静态：Skeleton 为静态 L2 条，无动画 | 符合 | 无 |
| 视觉§5.19：空态容器不塌陷、无插画/图案 | `controls.ts:464-483` | 静态：EmptyState 保持容器尺寸；仅 16px 线性图标 + 文案 | 符合 | 无 |
| 体验§7.3：采集事件丢失不打扰用户，静默不报错 | `record-page.ts` 全文件 | 静态：无事件丢失弹窗/报错通道 | 符合 | 无 |

## 9. 响应式（移动端 `<720px`，本轮一律 deferred）

| 设计原文位置 | 代码位置 | 证据（测试名 / 静态断言） | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 视觉§4.5：移动顶栏 48；统计移入第二行（高 28，左右 16） | `record-page.ts:366-386`；`plan-page.ts:287-288` | 静态：移动分支高度在位；统计第二行样式待窄屏实机核对 | deferred | 本轮不判偏差 |
| 视觉§4.5：移动目录行高 48；无拖拽把手 | `plan-canvas.ts:66,168` | 静态：mobile 分支把手隐藏；0.1.43 起行高 56（两行信息） | deferred | 同上 |
| 视觉§4.5：移动检查器底部浮层 60vh（预设 70vh）；把手 36×4；顶部圆角 lg | `record-page.ts:659-666`；`plan-page.ts:509-511` | 静态：浮层把手/圆角/高度分支在位 | deferred | 同上 |
| 视觉§5.17：移动常驻条 40，sticky top 48 | `live-bar.ts:37,145` | 静态：高度 40；top 随顶栏档位 | deferred | 同上 |
| 视觉§4.5：移动步骤条「1 目录 · 2 已选 · 3 检查」，当前段 500 + 2px 指示条 | 无对应实现 | 静态：预设页无步骤条组件 | deferred | 代码未实现；窄屏适配期复核 |
| 视觉§4.5：移动流程改纵向步骤列表；竖箭头 16px；折叠行高 44 | `record-flow.ts` / `record-page.ts` | 静态：无纵向列表分支；箭头仍为横向 | deferred | 同上 |
| 视觉§4.5：移动分段控件 100% 宽（两段各 50%） | `record-page.ts:331-332` | 静态：移动端分段被隐藏，未做 100% 宽分段 | deferred | 与设计不同但本轮不判偏差；窄屏方案待裁决 |

## 10. 设计冲突与用户裁决

| 编号 | 设计原文 | 用户裁决 / 代码现状 | 结论 |
| --- | --- | --- | --- |
| 10.1 | 功能§4.3：「点击加入：目录行同时支持点击即加入，拖拽只作快捷方式（触屏/窄屏退化为点击）」 | 2026-12-07 用户裁决：点未加入行只进只读预览、不加入；点已加入行只选中方块、不移除；只有从目录拖到画布才加入；点画布空白回空态；移动端不做适配与新增入口。代码 commit `fedf866` 已落地：`plan-selection.ts:30-39` 纯函数 + `plan-page.ts:199-210` 双 state；测试 `plan-selection.test.mjs:36-65` | 符合（用户裁决覆盖功能§4.3）；功能§4.3 点击加入/触屏点击退化不再作为偏差依据 |
| 10.2 | 视觉§4.1：圆角 `--dsw-radius-sm/md/lg`；落地§3.1：圆角 `--dsw-border-radius-md/lg/xl` | 仓库内不存在 `--dsw-border-radius-*`；代码经 `theme.ts:59-62` 挂 `--dsw-radius-md/lg/xl`，组件直接引用 `--dsw-radius-md/lg/xl` + 数值 fallback | 以视觉§4.1 命名为准；落地§3.1 token 名作废，需回填落地文档 |
| 10.3 | 落地§3.1：反色文字 `--dsw-alias-label-on-color`；宿主设计 css / 代码：`--dsw-alias-label-primary-foreground` | `theme.ts:38` 采用 `--dsw-alias-label-primary-foreground`，与宿主 css 一致 | 落地§3.1 名称作废；代码取宿主 css 口径 |
| 10.4 | 视觉§7.1「焦点环规格」已标作废 | 以体验§6.5 为准：插件不自建焦点环，服从宿主 `:focus-visible`，只设 `outline-offset`；代码按此执行（`controls.ts:14-15`、`plan-canvas.ts:122`） | 一致；视觉§7.1 条目不得再作判据 |
| 10.5 | 体验§9.1 原 Phase 2 分组色值（#4d7c0f/#a21caf/#881337/#115e59 等） | 落地§3.2 实机求解达标集替代；代码 `theme.ts:81-94` 采用达标集，注释记录原方案 prot ΔE=0.44 废弃原因 | 以落地§3.2 为准；体验§9.1 原色值作废 |
| 10.6 | 体验§6.3 / WCAG 2.1.1：拖拽需键盘等价物，Enter/Space 可加入/移除 | 用户裁决后加入仅拖拽（§10.1）；代码 Enter/Space 仅预览/选中，无键盘加入路径 | 待主理人裁决：是否补键盘加入等价物（如回车拖起/放置模式）；在此之前记已知偏差 |

## 11. 超出设计项（设计未写，代码已实现；不计缺失）

| 编号 | 超出内容 | 代码位置 | 备注 |
| --- | --- | --- | --- |
| 11.1 | 目录只读预览态：`selected` / `preview` 双状态拆分；检查器在预览时渲染「声明摘要」段 | `plan-selection.ts:30-47`；`plan-inspector.ts:78-90`；`plan-page.ts:432,440` | 用户裁决新增能力；预览恒只读 `inspectorFrozen` |
| 11.2 | 预览态视觉：虚线竖条 + 行尾「预览中」+ `data-previewing="true"`；`aria-pressed` 只绑 joined | `plan-canvas.ts:75-76,93,140-152` | 预览非开关，不进 pressed |
| 11.3 | 横向虚拟化组件 `HorizontalVirtual`（顺序甘特轨道区按列虚拟化） | `virtual-list.ts:172-226` | 当前记录页未接线，备用实现 |
| 11.4 | 顺序甘特行组件 `GanttRow`（行首 56px #序号 + 工具名） | `record-timeline.ts:477` 起 | 页面未接线；记录页采用 LaneView 单步甘特 |
| 11.5 | 5s 播报节流纯函数 `createAnnouncer` | `live-bar.ts:33-50` | 页面未接线；见 §5.5 |
| 11.6 | 目录自动发现：按工具名前缀归组，正式注册压过自动发现 | `src/workset/discover.ts`；测试 `plan-page.test.mjs:15-39`；`catalog.ts:50-62` | 旧表 D4 偏离项；自动发现为过渡方案 |
| 11.7 | 拦截错误码 `blockCode` 字段透传 | `record-flow.ts:33,76` | chip 未渲染，字段通路已留 |
| 11.8 | 500ms 轮询增量刷新 | `record-page.ts:48,212-216` | 旧表 D2 偏离项；轮询周期与增量合并策略以 host 维度结论为准 |

## 12. blocked / deferred 清单与状态计数

### 12.1 blocked（依赖实机 / 宿主数据 / 装机视觉，共 12 条）

1. §3.5 敏感参数标志数据源未接入（`hasSensitiveParam` 无取值路径）。
2. §4.13 环境切换确认浮层（环境注册表 + 宿主审批服务未接入）。
3. §4.15 实例选项 / 实例失效 / 环境不可达校验出口均硬编码。
4. §5.11 审批竖带数据 `approvals: []` 硬编码。
5. §5.27 跟随/回到当前的滚动暂停与恢复手感。
6. §5.29 未落盘桥接状态依赖会话日志缺口。
7. §6.13 焦点环 2px / business 色 / offset 实机可见性。
8. §8.4 环境无实例数据未接入。
9. §8.13 未接入数据源（`registered` 恒 true）；tooltip 文案缺失。
10. §8.14 插件卸载判定依赖宿主目录比对（`available` 恒 true）。
11. §8.17 记录中断态页面推导未接（组件具备，依赖会话日志缺口）。
12. §8.18 桥接未落盘数据源依赖 `tool/result`、`step/end` 日志。

### 12.2 deferred（`<720px` 移动端，本轮不判偏差）

1. §9.1 移动顶栏/统计第二行。
2. §9.2 移动目录行高与把手。
3. §9.3 移动检查器浮层（60/70vh、把手、圆角）。
4. §9.4 移动常驻条 40 / top 48。
5. §9.5 移动步骤条（未实现）。
6. §9.6 移动纵向步骤列表与竖箭头（未实现）。
7. §9.7 移动分段 100% 宽（当前隐藏）。

### 12.3 状态计数（按本报告 §1–§8 五列表逐行统计）

| 状态 | 条数 |
| --- | --- |
| 符合 | 93 |
| 偏差 | 40 |
| 缺失 | 24 |
| blocked | 12（§12.1） |
| deferred | 7（§12.2） |
| 合计 | 176 |

## 13. 2026-12-09 设计变更：底栏并入页头（预设页）

用户裁决：顶栏与底栏合并、统一放到上方；重排三栏版式，层级清楚。以下条目按新口径执行，不再按上文 §4 的旧底栏条目判偏差；旧条目保留为改造前快照。

| # | 项 | 原口径 | 新口径 | 落点 | 验证 |
| --- | --- | --- | --- | --- | --- |
| 13-1 | 页头 | 单行 56：标题 + 填充分段 + rev + 模板/环境 | 两段：第一段 56 = 文字页签 + rev + 模板/环境；第二段 44 = 状态芯片 + 提示 + 撤销 / 放弃修订 / 确认 | `ui/workset-header.ts`；`plan-page.ts` `PlanCommitBar` | `plan-page.test.mjs`：状态与提交动作同处一个 `<header>`，全页无 `<footer>` |
| 13-2 | 底栏 | 高 64，统计 + 查看执行记录 + 撤销 + 确认 | 取消；状态与动作上移。**「查看执行记录」按钮不再渲染**：相邻页签已是同一入口，重复入口是顶栏混乱的来源之一 | `plan-page.ts` | markup 无 `footer`；页签 `执行记录` 仍在 |
| 13-3 | 页签 | 填充式 Segmented（工作集 / 执行记录 / 预设） | 去掉页内「工作集」标题（宿主侧栏已有同名胶囊）；改文字页签 + 2px 下划线，且下划线压在行底缘、与分隔线同线 | `view-tabs.ts`；`ui/theme.ts` `.ws-tab` | 断言 `role=tablist` / `aria-selected`；深/浅截图 |
| 13-4 | 主体 | `padding:0 24px 24px`；画布外再套 16px | `padding:16px 24px 24px`；画布不再内缩，直接作为第三张卡片 | `plan-page.ts` `planGridStyle` | 断言 `padding:16px 24px 24px` |
| 13-5 | 卡片 | 目录 / 检查器 16 圆角；画布 12 圆角且内缩，三卡不同顶/底 | 三卡统一 12 圆角、同顶边同底边；栏间距 20 不变 | `plan-page.ts`；`catalog-panel.ts`；`plan-canvas.ts` | 浅 / 深截图 |
| 13-6 | 目录 | 首屏是搜索框；分区标题 14/500 | 面板题头「插件目录」14/500；分区标题（已接入插件 / 自动发现工具）13/500，与检查器的 14→13 层级对齐 | `catalog-panel.ts` | 截图 |
| 13-7 | 状态芯片 | 纯文本（已确认 · 工具描述与提示已生效） | 芯片 = 6px 圆点 + 12/500 标签：未确认（空心）/ 已确认（反色实心）/ 修订未保存（业务蓝实心）。确认态主按钮转 `disabled` + 勾图标「已确认」，不再是一个可点的空动作 | `plan-page.ts` `PlanCommitBar` | `plan-page.test.mjs` 三态用例 |
| 13-8 | 图形对比度 | — | 绿色 `green-500` 在浅色 L2 底（`neutral-bluish-100`）仅 1.94:1，低于图形 3:1；已确认改用中性反色点（深色模式自动转白），颜色只保留在达标的修订态（蓝 3.6:1） | `plan-page.ts` `stateDotStyle` | 手工对比度计算 |
