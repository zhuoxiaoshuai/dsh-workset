/**
 * 档位表（workset 半边）：P8 批次 B6 建立，依据 `17-P7-定稿-2026-12-16.md` §4。
 *
 * 四条约定：
 * 1. 跨仓只靠 `TABLE_REVISION` 握手（`12-R2-决议台账` R2-D9），不跨仓读文件；三仓必须同值。
 * 2. 表是**设计值**的唯一出处，实现值在 `ui/metrics.ts` 与 `ui/theme.ts`。两边不复制：
 *    表里写字面量，`implSymbol` 指回实现常量，`test/tier-table.test.mjs` 断言两边相等。
 *    所以「实现偷偷改、表没改」会红，`tab-strip` 这类已知不一致的行只能 `implSymbol: null`
 *    并把差异写进 `implNote`（不许把表的数改成实现的数）。
 * 3. 本文件是纯常量（无 JSX、无运行时依赖、无 `document`），`npm test` 用
 *    `node --experimental-strip-types` 直接 import，`tsdown` 只在被组件引用时才打包。
 * 4. 本仓没有生成物 CSS（`ui/theme.ts` 的 CSS 只是字符串，属定义层豁免），
 *    几何字面量散在组件里，故表外一律按违规处理，由 L3 扫描加基线棘轮守住。
 *
 * `implSymbol` 三种形态：
 *   - `METRICS.<键>` / `ROW_HEIGHT.<档>.<桌面|移动>`：必须是 `ui/metrics.ts` 的真实常量，
 *     且值落在本行的档位里；
 *   - `LANE_MAX_ROWS`：`ui/metrics.ts` 的**计数**常量（最小可见行数），只校验存在，不当作像素；
 *   - `--ws-radius-*`：`ui/theme.ts` 的 21 个 `--ws-*` 键之一，圆角值按宿主 alias 反查；
 *   - `null`：本仓还没有该角色的消费点，或实现常量与设计值不符，理由写 `implNote`（必填）。
 */

/** 三仓同一个字符串。改它等于「档位表换版」，必须同时改三仓与本文档。 */
export const TABLE_REVISION = '2026-12-16.2'

/** P7 §4 的 role 枚举，本仓用到的子集（`layout` / `status` 本仓无档位行，不列）。 */
export type TierRole =
  | 'text'
  | 'control'
  | 'indicator'
  | 'icon'
  | 'row'
  | 'header'
  | 'tab-strip'
  | 'overlay'

/** 描边只有两档：常规 0.5、强调 1。 */
export type TierStroke = 0.5 | 1

export type TierRow = {
  /** 表内唯一 id，对应 P7 §4 的 `tier id`（本仓按使用面改名，见 `sourceDoc`）。 */
  readonly tier: string
  readonly role: TierRole
  /** 字号（px）；`null` = 该角色不用字号。 */
  readonly fontSize: number | null
  /** 行高（px）；`null` = 由容器或继承决定。 */
  readonly lineHeight: number | null
  /** 控件高 / 行容器高（px）；`null` = 不设高。 */
  readonly height: number | null
  /** 圆角（px），只取 `RADIUS_SCALE`。 */
  readonly radius: number | null
  /** 描边（px），只取 `STROKE_SCALE`。 */
  readonly stroke: TierStroke | null
  /** 组内间距（px），同时是 `padding` 的合法值集合。 */
  readonly gap: number | null
  /** 出处：P7 §4 的哪一行 + 本仓实现落点；`[新定]` 必须写清理由。 */
  readonly sourceDoc: string
  /** 实现落点，见文件头四种形态。 */
  readonly implSymbol: string | null
  /** `implSymbol` 为 `null` 时必填；其余情况用于登记已知差异。 */
  readonly implNote?: string
  /** 冻结来源：`design` 自定 / `gate-limit` 既有门禁或锚定值 / `user-ruling` 用户裁决。 */
  readonly frozenBy: 'design' | 'gate-limit' | 'user-ruling'
  readonly exceptionId?: string
  /** 仅等宽作用域可用（11px 不外溢到中文）。 */
  readonly monoOnly?: boolean
}

/** 表序即渲染与快照顺序；新增 role 必须同时进这里，否则分组会丢行。 */
export const ROLE_ORDER: readonly TierRole[] = [
  'text',
  'control',
  'indicator',
  'icon',
  'row',
  'header',
  'tab-strip',
  'overlay',
]

/** 交互档：控件 / 行内控件 / 图标钮。只有这三个 role 受「≤28、≥24」约束。 */
export const INTERACTIVE_ROLES: readonly TierRole[] = ['control', 'indicator', 'icon']

/** 圆角只取这四档（宿主六档里的 4/8/12/16，20 与 28 保留但不新造）。 */
export const RADIUS_SCALE: readonly number[] = [4, 8, 12, 16]

/** 描边只有这两档。 */
export const STROKE_SCALE: readonly TierStroke[] = [0.5, 1]

/**
 * 整张档位表（扁平，按 `ROLE_ORDER` 分组）。
 *
 * 本仓两处特殊性（P7 §4 已登记，别按表格行门禁去卡）：
 *   - 泳道行高 40、块高 24：`ROW_HEIGHT.lane.desktop` / `METRICS.laneBlockHeight`，
 *     行高 = 块高 + 上下各 8（VX-01），40 与 24 都是 `role: 'row'` 的行/图元尺寸，
 *     不是可点控件，不受 `control` 档 28 封顶与表格行 27 约束；
 *   - `LANE_MAX_ROWS` 是「最小可见行数」（计数，不是像素），见 `lane-rows` 行。
 */
export const TIER_ROWS: readonly TierRow[] = [
  {
    tier: 'page-title',
    role: 'text',
    fontSize: 16,
    lineHeight: 24,
    height: null,
    radius: null,
    stroke: null,
    gap: 16,
    sourceDoc: '17-P7-定稿 §4 `title` 行〔字号豁免〕16 仅页标题与对话框标题（D-11#2）',
    implSymbol: null,
    implNote: '本仓无 page-title 容器（页头标题走 13 / 14，`workset-header.ts:48`、`plan-inspector.ts:40`），'
      + '16 作跨仓同值登记；B7 若要加页标题容器，值只能取本行',
    frozenBy: 'design',
  },
  {
    tier: 'section-title',
    role: 'text',
    fontSize: 14,
    lineHeight: 20,
    height: null,
    radius: null,
    stroke: null,
    gap: 12,
    sourceDoc: '17-P7-定稿 §4 `section` 行（表单分区、面板小节标题）',
    implSymbol: null,
    implNote: '14 目前是字面值（`plan-inspector.ts:40`），`ui/metrics.ts` 无字号常量，故不指向',
    frozenBy: 'design',
  },
  {
    tier: 'body',
    role: 'text',
    fontSize: 13,
    lineHeight: 20,
    height: null,
    radius: null,
    stroke: null,
    gap: 8,
    sourceDoc: '17-P7-定稿 §4 `body` 行（按钮、菜单项、页签、提示、错误、空态、列表主文本）',
    implSymbol: null,
    implNote: '13 是字面值（`controls.ts:86`、`view-tabs.ts:113`、`detail-section.ts:149` 等），无字号常量',
    frozenBy: 'design',
  },
  {
    tier: 'meta',
    role: 'text',
    fontSize: 12,
    lineHeight: 18,
    height: null,
    radius: null,
    stroke: null,
    gap: 6,
    sourceDoc: '17-P7-定稿 §4 `meta` 行（表头、行号、时间戳、计数、chip、kbd、tooltip）',
    implSymbol: null,
    implNote: '12 是字面值（`catalog-panel.ts:34`、`record-timeline.ts:384`、`detail-section.ts:116` 等），无字号常量',
    frozenBy: 'design',
  },
  {
    tier: 'mono',
    role: 'text',
    fontSize: 11,
    lineHeight: 16,
    height: null,
    radius: null,
    stroke: null,
    gap: 6,
    sourceDoc: '17-P7-定稿 §4 `mono-num` 行：11 只给等宽读数且必须落在门禁豁免作用域；'
      + '本仓 `METRICS.fontMin` 即这条下限',
    implSymbol: 'METRICS.fontMin',
    implNote: '`METRICS.fontMin` 常量的值是**下限**（11），等宽外的 11 一律违规；消费点 `record-timeline.ts:151`',
    frozenBy: 'design',
    exceptionId: 'WS-FONT-MONO-EXEMPT',
    monoOnly: true,
  },
  {
    tier: 'control',
    role: 'control',
    fontSize: 13,
    lineHeight: 20,
    height: 28,
    radius: 8,
    stroke: 0.5,
    gap: 8,
    sourceDoc: '17-P7-定稿 §4 `control` 行（按钮、输入、选择器、弹窗与表单控件）',
    implSymbol: 'METRICS.controlHeight',
    implNote: '`METRICS.controlHeight` 已是 28（`metrics.ts:76`）；`text` 变体按钮仍写 24，属 `indicator` 档',
    frozenBy: 'design',
  },
  {
    tier: 'indicator',
    role: 'indicator',
    fontSize: 13,
    lineHeight: 18,
    height: 26,
    radius: 4,
    stroke: 0.5,
    gap: 6,
    sourceDoc: '17-P7-定稿 §4 `indicator` 行（状态条、单元格内输入、行内文字按钮）；'
      + '与 `control` 不同 role，故 28/26 的 2px 差不触发「同 role 相邻差 <4」',
    implSymbol: 'METRICS.indicatorHeight',
    implNote: '`METRICS.indicatorHeight` 已是 26（`metrics.ts:78`），`—`/`+` 这类小按钮仍写 24',
    frozenBy: 'design',
  },
  {
    tier: 'icon',
    role: 'icon',
    fontSize: null,
    lineHeight: null,
    height: 24,
    radius: 4,
    stroke: 0.5,
    gap: 6,
    sourceDoc: '17-P7-定稿 §4 `icon` 行：24×24 是命中区下限档（图标本身可小于 24）',
    implSymbol: 'METRICS.iconSize',
    implNote: '`METRICS.iconSize` 是 24（`metrics.ts:79`），但 `iconButton` 是 28：纯图标钮按 28 走，'
      + '`METRICS.iconSize` 只用于图标本身与命中区下限',
    frozenBy: 'design',
  },
  {
    tier: 'tab-strip',
    role: 'tab-strip',
    fontSize: 13,
    lineHeight: 20,
    height: 38,
    radius: null,
    stroke: 1,
    gap: 2,
    sourceDoc: '17-P7-定稿 §4 `tab-strip` 行〔结构豁免〕R1-C3：页签 / 页头 / 工具栏不受控件 28 封顶',
    implSymbol: null,
    implNote: '`METRICS.tabHeight` 实测 36 ≠ 38，且 `view-tabs.ts` 的页签占满页头（`topbarHeight` 56），'
      + '故不指向常量：38 是目标值，36 是现状，差 2 由 B7 处理',
    frozenBy: 'design',
  },
  {
    tier: 'result-tab',
    role: 'tab-strip',
    fontSize: 12,
    lineHeight: 18,
    height: 24,
    radius: null,
    stroke: 1,
    gap: 2,
    sourceDoc: '17-P7-定稿 §4 `tab-result` 行〔结构豁免〕GA-06-L02 锚定 24、容差 1',
    implSymbol: null,
    implNote: '本仓无结果页签（结果在 `result-view.ts` 的块内切换，非页签条），24 作跨仓同值登记',
    frozenBy: 'gate-limit',
  },
  {
    tier: 'table-row',
    role: 'row',
    fontSize: 13,
    lineHeight: 20,
    height: 27,
    radius: null,
    stroke: 0.5,
    gap: 0,
    sourceDoc: '17-P7-定稿 §4 `row` 行〔行豁免〕网格 `td`、结果列表；本仓无表格，27 作跨仓同值登记',
    implSymbol: null,
    implNote: '本仓无 `<table>`，列表行走 `tree-row` / `lane-row`；27 不用于任何现有容器',
    frozenBy: 'design',
  },
  {
    tier: 'table-header',
    role: 'header',
    fontSize: 12,
    lineHeight: 18,
    height: 30,
    radius: null,
    stroke: 0.5,
    gap: 0,
    sourceDoc: '17-P7-定稿 §4 `header` 行〔行豁免〕与 `tableHeaderMaxHeight:30` 同值顶格，零余量',
    implSymbol: null,
    implNote: '本仓无表头行；30 是跨仓门禁顶格值，不改也不在本仓消费',
    frozenBy: 'gate-limit',
  },
  {
    tier: 'tree-row',
    role: 'row',
    fontSize: 13,
    lineHeight: 20,
    height: 28,
    radius: 4,
    stroke: 0.5,
    gap: 8,
    sourceDoc: '17-P7-定稿 §4 `row-tree` 行〔行豁免〕树 / 列表行 28，展开行内控件取 `indicator` 26',
    implSymbol: 'ROW_HEIGHT.pill.desktop',
    implNote: '`ROW_HEIGHT.pill.desktop` 是 28（`metrics.ts:11`）；目录栏实际走 `ROW_HEIGHT.catalog`(48)，'
      + '`catalog-panel.ts:364`。两档并存是现状，B7 决定是否合并',
    frozenBy: 'design',
  },
  {
    tier: 'lane-row',
    role: 'row',
    fontSize: 12,
    lineHeight: 16,
    height: 40,
    radius: null,
    stroke: 0.5,
    gap: 0,
    sourceDoc: '17-P7-定稿 §4 `row-gantt` 行〔行豁免〕：行高 ≥ 块高 + 8（VX-01）。'
      + '本仓泳道实测 40 = 块 24 + 上下各 8，`ROW_HEIGHT.gantt` 的 32 只是甘特条；'
      + '不受表格行 27 与控件 28 约束：虚拟化固定行高，改它等于改虚拟列表',
    implSymbol: 'ROW_HEIGHT.lane.desktop',
    implNote: '`ROW_HEIGHT.lane.desktop` 是 40（`metrics.ts:10`），消费点 `record-timeline.ts:192`、`:482`',
    frozenBy: 'gate-limit',
  },
  {
    tier: 'lane-block',
    role: 'row',
    fontSize: null,
    lineHeight: null,
    height: 24,
    radius: 4,
    stroke: 0.5,
    gap: 0,
    sourceDoc: '17-P7-定稿 §4 图元专用 G1 泳道块〔行豁免〕：块高 24（移动 32）、圆角取宿主 md；'
      + '图元尺寸由容器宽 / 缩放比 / 数据条数决定，不作文本档，也不因「正文升 13」被顺手升档',
    implSymbol: 'METRICS.laneBlockHeight',
    implNote: '`METRICS.laneBlockHeight` 是 24（`metrics.ts:65`），消费点 `record-timeline.ts:191`；'
      + '块不是可点控件，不参与 28 封顶与 24 命中区判定',
    frozenBy: 'design',
  },
  {
    tier: 'lane-rows',
    role: 'row',
    fontSize: null,
    lineHeight: null,
    height: null,
    radius: null,
    stroke: null,
    gap: null,
    sourceDoc: '17-P7-定稿 §4 `row-gantt` 行的容量口径（W-26）：泳道一次至少可见 N 行，'
      + '超出只在容器内滚动（`METRICS.timeAxisHeight + LANE_MAX_ROWS * rowH`）',
    implSymbol: 'LANE_MAX_ROWS',
    implNote: '这是**最小可见行数**（计数 6），不是像素长度：不进 `HEIGHT_SCALE`，也不受行高门禁约束',
    frozenBy: 'design',
  },
  {
    tier: 'panel',
    role: 'overlay',
    fontSize: null,
    lineHeight: null,
    height: null,
    radius: 8,
    stroke: 0.5,
    gap: 12,
    sourceDoc: '17-P7-定稿 §4 `panel` 行（容器内边距 12、表格框）；圆角经 `--ws-radius-sm` 取宿主 8',
    implSymbol: '--ws-radius-sm',
    implNote: '`--ws-radius-sm` 是 `ui/theme.ts` 的 21 键之一（`radiusSm` → 宿主 sm 档实值 8）',
    frozenBy: 'design',
  },
  {
    tier: 'overlay',
    role: 'overlay',
    fontSize: null,
    lineHeight: null,
    height: null,
    radius: 12,
    stroke: 0.5,
    gap: 8,
    sourceDoc: '17-P7-定稿 §4 `overlay` 行（菜单、下拉、tooltip、对话框）；圆角经 `--ws-radius-md` 取宿主 12',
    implSymbol: '--ws-radius-md',
    implNote: '`--ws-radius-md` 对应 `radiusMd` → 宿主 md 档实值 12，`theme.ts:56`',
    frozenBy: 'design',
  },
  {
    tier: 'overlay-full',
    role: 'overlay',
    fontSize: null,
    lineHeight: null,
    height: null,
    radius: 16,
    stroke: 0.5,
    gap: 12,
    sourceDoc: '17-P7-定稿 §4 `overlay-full` 行（抽屉、整页浮层）；圆角经 `--ws-radius-lg` 取宿主 16',
    implSymbol: '--ws-radius-lg',
    implNote: '`--ws-radius-lg` 对应 `radiusLg` → 宿主 lg 档实值 16；消费点 `result-overlay.ts:70`、`record-page.ts:1273`',
    frozenBy: 'design',
  },
]

function groupByRole(rows: readonly TierRow[]): Readonly<Record<TierRole, readonly TierRow[]>> {
  const table = {} as Record<TierRole, TierRow[]>
  for (const role of ROLE_ORDER) table[role] = []
  for (const row of rows) table[row.role].push(row)
  return table
}

/** 按 role 分组的档位表（快照与门禁的比对对象）。 */
export const TIER_TABLE: Readonly<Record<TierRole, readonly TierRow[]>> = groupByRole(TIER_ROWS)

function distinct(values: ReadonlyArray<number | null>): readonly number[] {
  const seen = new Set<number>()
  for (const value of values) if (value !== null) seen.add(value)
  return [...seen].sort((left, right) => left - right)
}

/** L3 允许的字号集合（由表推，不单独维护）。 */
export const FONT_SIZE_SCALE: readonly number[] = distinct(TIER_ROWS.map(row => row.fontSize))

/** L3 允许的容器高集合（`0` 是复位值，另在扫描里放行）。 */
export const HEIGHT_SCALE: readonly number[] = distinct(TIER_ROWS.map(row => row.height))

/** L3 允许的间距集合（`gap` 与 `padding` 共用同一把尺）。 */
export const GAP_SCALE: readonly number[] = distinct(TIER_ROWS.map(row => row.gap))
