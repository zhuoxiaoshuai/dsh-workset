/**
 * 插件工作集 · 度量常量
 *
 * 全部来自 Phase 1 §4.1 与附录 A。虚拟化行高必须固定，改这里等于改虚拟列表，
 * 所以集中一处，不散落到组件里。
 */

/** 固定行高（虚拟化与焦点恢复都依赖它）。桌面 / 移动。 */
export const ROW_HEIGHT = {
  lane: { desktop: 40, mobile: 44 },
  gantt: { desktop: 32, mobile: 36 },
  pill: { desktop: 28, mobile: 36 },
  collapsed: { desktop: 36, mobile: 44 },
  catalog: { desktop: 48, mobile: 56 }
} as const

export const METRICS = {
  /* 页面 */
  pageMin: 1200,
  pageBase: 1280,
  pageMax: 1440,
  gutter: 24,
  colGap: 20,

  /* 预设页三栏：目录 215 / 画布自适应 / 检查器 357 */
  catalogWidth: 215,
  inspectorWidth: 357,

  topbarHeight: 56,
  topbarHeightMobile: 48,
  /* 页头第二行（状态 + 提交动作）；底栏已并入此处，不再有 footerHeight */
  commitBarHeight: 44,

  /* 执行记录页 */
  recordGrid: '1fr 360px',
  recordGridTablet: '1fr 300px',
  inspectorHeight: 360,
  liveBarHeight: 36,
  liveBarHeightMobile: 40,

  /* 画布 */
  blockWidth: 160,
  blockHeight: 96,
  gridSnap: 16,
  dotSpacing: 16,
  dotRadius: 1,

  /* 流程视图 */
  stepWidth: 200,
  stepWidthExpanded: 320,
  stepGap: 96,
  stepGapTablet: 64,
  stepHeaderHeight: 40,
  pillWidth: 176,
  pillGap: 6,
  maxVisiblePills: 3,
  edgeInset: 8,
  edgeLength: 80,
  edgeHead: 6,

  /* 时序视图 */
  laneHeaderWidth: 120,
  laneHeaderWidthTablet: 100,
  laneHeaderWidthMobile: 88,
  laneBlockHeight: 24,
  laneBlockHeightMobile: 32,
  laneBlockMinWidth: 4,
  laneBlockTextMinWidth: 72,
  ganttHeaderWidth: 56,
  timeAxisHeight: 28,
  /* 首档默认：主 5s / 次 1s。TimeAxis 不再直接读它们，只作 TICK_STEPS_SECONDS 的前两档 */
  majorTickSeconds: 5,
  minorTickSeconds: 1,

  /* 控件：control 档 28 / indicator 档 26 / icon 档 24（三档不同 role，圆角见 `--ws-radius-*`） */
  controlHeight: 28,
  controlHeightMobile: 40,
  indicatorHeight: 26,
  iconSize: 24,
  iconButton: 28,
  iconButtonMobile: 36,
  touchTarget: 44,
  tabHeight: 36,
  tabHeightMobile: 40,

  /* 描边：常规 0.5px，强调 1px */
  stroke: 0.5,
  strokeStrong: 1,

  /* 字重只有两档 */
  weightRegular: 400,
  weightMedium: 500,

  /* 最小字号 11px，且 11px 不用于中文 */
  fontMin: 11,

  /* 动效：仅 120ms 透明度与描边 */
  transitionMs: 120
} as const

/**
 * 时序刻度梯级（秒）。按「每个标签不少于 40px」从这些档里挑第一档满足的（W-28 / VX-03）：
 * 短轮次留在 1s / 5s，长轮次升到 15s / 60s，标签格式随之从 `15s` / `mm:ss` 到 `h:mm`。
 */
export const TICK_STEPS_SECONDS = [METRICS.minorTickSeconds, METRICS.majorTickSeconds, 15, 60] as const

/** 单次渲染的刻度节点上限（主 + 次）。超出只留主刻度，仍超出就继续升步长。 */
export const TICK_NODE_MAX = 120

/** 断点（Phase 2 §5.1）。 */
export const BREAKPOINT = {
  mobile: 720,
  desktop: 1200
} as const

/** 文本省略：等宽标识符用中间省略（首 8 + 末 6），中文用尾部省略。 */
export const ELLIPSIS = {
  monoHead: 8,
  monoTail: 6,
  monoMaxChars: 20,
  catalogNamePx: 100,
  /** 方块名 max-width：160 − 内边距 24 − 图标 16 − 间距 8 − 移除按钮 20（含 6px 间隙）= 92 */
  blockNamePx: 92,
  blockInstancePx: 106,
  instanceValuePx: 280,
  laneNamePx: 88
} as const

/** 参数折叠阈值（Phase 1 §5.16）。 */
export const PARAM_FOLD = {
  maxLines: 12,
  maxBytes: 2048,
  previewLines: 8,
  lineWrapChars: 80
} as const

/** 决策提示上限。 */
export const HINT_LIMIT = {
  max: 200,
  warnAt: 180
} as const

/** 虚拟化阈值（功能设计 §8）。 */
export const VIRTUALIZE_AT = 200

/**
 * 泳道纵向可见容量（W-26）：一次至少可见这么多行，行数超出才在泳道容器内纵向滚动。
 * 行高保持 40（块 24 + 上下各 8），超过 6 行不压缩行高、只出滚动。
 */
export const LANE_MAX_ROWS = 6

/** 脱敏字段名规则（功能设计 §9）。 */
export const SENSITIVE_KEYS = ['password', 'token', 'secret', 'authorization', 'key', 'cookie'] as const

/** 请求头懒加载缓存条数。 */
export const HEADER_CACHE_SIZE = 3

export type RowKind = keyof typeof ROW_HEIGHT

export function rowHeight(kind: RowKind, mobile: boolean): number {
  return mobile ? ROW_HEIGHT[kind].mobile : ROW_HEIGHT[kind].desktop
}
