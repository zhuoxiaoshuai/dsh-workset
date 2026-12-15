import type { CSSProperties } from 'react'

/**
 * 插件工作集 · 主题接入
 *
 * 宿主契约（已核实 `packages/client/ui-theme/src/styles/design-platform.css`）：
 *   - 浅色定义在 `body { }`，深色定义在 `body[data-ds-dark-theme] { }`。
 *   - 静态色板 8 族：amber / blue / deepseek / green / neutral / neutral-bluish / red / violet。
 *   - 宿主已在 `focus.css` 全局声明 `:focus-visible` 的 outline，插件不自建焦点环。
 *
 * 本模块三条铁律：
 *   1. 不写任何单套 hex fallback（`var(--x, #fff)` 在深色下会破）。
 *      浅色写根选择器，深色写 `body[data-ds-dark-theme] .ws-root`。
 *   2. 4 个自建分组色必须浅深两套，直接写本仓 hex：`--ws-group-data: <自建值>`。
 *      宿主侧没有对应的覆盖变量，再包一层等于承诺一个不存在的覆盖入口。
 *   3. 同一组变量同时写一份到根节点 inline style，兜底宿主丢 `<style>` 的情况。
 *      inline 与样式表同值，两条路径写法一致。
 */

const DARK_ATTR = 'data-ds-dark-theme'
const ROOT_CLASS = 'ws-root'

/** 语义用途 → 宿主 token。全部经实机核实存在，不存在的 token 一个都不用。 */
const HOST_TOKEN = {
  /* 表面（实测浅色下 bg-layer-1/2/3 全等于 bg-base，只有 card-fill 有区分） */
  surfacePage: '--dsw-alias-bg-base',
  surfacePanel: '--dsw-alias-card-fill',
  /* hover 与 active 是两档：hover 只表示「可点」，active 表示「正在按」，不能共用一个底 */
  surfaceHover: '--dsw-alias-interactive-bg-hover',
  surfaceInset: '--dsw-alias-button-ghost-active-fill',
  surfaceSkeleton: '--dsw-alias-bg-skeleton',

  /* 文字（label-tertiary 浅色 3.55、label-caption 两套都不达 4.5、label-dimmed 1.11 —— 一律禁用） */
  textPrimary: '--dsw-alias-label-primary',
  textSecondary: '--dsw-alias-label-secondary',
  textOnColor: '--dsw-alias-label-primary-foreground',

  /* 描边（实测 1.09–1.92:1，不得作唯一信息通道） */
  border: '--dsw-alias-border-l2',
  borderStrong: '--dsw-alias-border-l3',

  /* 状态色 */
  stateError: '--dsw-alias-state-error-primary',
  stateSuccess: '--dsw-alias-state-success-primary',
  stateWarn: '--dsw-alias-state-warn-primary',
  stateWarnLabel: '--dsw-alias-state-warn-label',
  stateBusiness: '--dsw-alias-state-business-primary',

  /* 状态浅底（成功/警示直接用宿主 -tertiary，实测 label-primary 在其上 11.46–17.48） */
  surfaceWarn: '--dsw-alias-state-warn-tertiary',
  surfaceBusiness: '--dsw-alias-state-business-tertiary',

  /* 圆角：只取宿主六档里的 4/8/12/16，别处一律经 `--ws-radius-*` */
  radiusXs: '--dsw-radius-xs',
  radiusSm: '--dsw-radius-sm',
  radiusMd: '--dsw-radius-md',
  radiusLg: '--dsw-radius-lg'
} as const

type TokenKey = keyof typeof HOST_TOKEN

/** `--ws-<kebab>` 变量名 */
function cssVar(key: TokenKey): string {
  return `--ws-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`
}

/**
 * 4 个自建分组色。
 * 取值来自实机求解（workset-design-verify/band.html）：
 *   硬约束 = 与宿主 5 个 state-* 色在正常/prot/deut/trit 四种视觉下最坏 ΔE ≥ 15
 *   硬约束 = 4 色两两最坏 ΔE ≥ 15
 *   硬约束 = 在 5 个落色表面上对比度 ≥ 3:1
 * Phase 2 原方案（#4d7c0f/#a21caf/#881337/#115e59 · #a3e635/#e879f9/#fda4af/#5eead4）
 * 实测深色 api 与宿主 done 色 prot ΔE = 0.44，不可用，已废弃。
 */
const GROUP_HEX = {
  light: {
    data: '#1d3409',
    api: '#a11795',
    code: '#aa1852',
    tool: '#209780'
  },
  dark: {
    data: '#daf471',
    api: '#f5b8e6',
    code: '#e56c84',
    tool: '#d2f9ec'
  }
} as const

type GroupKey = keyof typeof GROUP_HEX.light

/**
 * 失败块底。宿主 `state-error-secondary` 浅深同值 red-400，
 * 作底 + label-primary 实测浅 5.75 / 深 3.15（不达 4.5），不可用。
 * 改用 color-mix，实测浅 13.92 / 深 12.57。
 * 混色比例上限 20%：再高会让失败描边 errPrimary 跌破 3:1（24% 时浅色 2.90）。
 */
const FAIL_MIX_PERCENT = 16
/** 泳道块底。宿主 business 色 16% 混 card-fill，实测 label-primary 浅 14.93 / 深 11.45。 */
const BLOCK_MIX_PERCENT = 16
/** 泳道块选中底。 */
const BLOCK_SELECTED_MIX_PERCENT = 24
/** 审批竖带。宿主 warn 12% 混透明，合成到 card-fill 后 label-primary 浅 16.59 / 深 12.36。 */
const APPROVAL_MIX_PERCENT = 12
/** 中断开口段底。 */
const NORECORD_MIX_PERCENT = 18

/** 派生色：原料全部是宿主变量，只允许这 5 条 color-mix。 */
function derivedDeclarations(): [string, string][] {
  const err = `var(${HOST_TOKEN.stateError})`
  const biz = `var(${HOST_TOKEN.stateBusiness})`
  const warn = `var(${HOST_TOKEN.stateWarn})`
  const panel = `var(${HOST_TOKEN.surfacePanel})`
  const secondary = `var(${HOST_TOKEN.textSecondary})`
  return [
    ['--ws-fail-fill', `color-mix(in srgb, ${err} ${FAIL_MIX_PERCENT}%, ${panel})`],
    ['--ws-block-fill', `color-mix(in srgb, ${biz} ${BLOCK_MIX_PERCENT}%, ${panel})`],
    ['--ws-block-fill-selected', `color-mix(in srgb, ${biz} ${BLOCK_SELECTED_MIX_PERCENT}%, ${panel})`],
    ['--ws-approval-fill', `color-mix(in srgb, ${warn} ${APPROVAL_MIX_PERCENT}%, transparent)`],
    ['--ws-norecord-fill', `color-mix(in srgb, ${secondary} ${NORECORD_MIX_PERCENT}%, ${panel})`]
  ]
}

/** 宿主 token 声明：全部写成 `var(--dsw-alias-*)`，无 fallback。宿主丢 token 时宁可透明也不给错色。 */
function hostDeclarations(): [string, string][] {
  return (Object.keys(HOST_TOKEN) as TokenKey[]).map(k => [cssVar(k), `var(${HOST_TOKEN[k]})`])
}

/** 自建分组色声明：直接是本仓定义层 hex。宿主没有这族覆盖变量，不再包一层 var。 */
function groupDeclarations(scheme: 'light' | 'dark'): [string, string][] {
  const hex = GROUP_HEX[scheme]
  return (Object.keys(hex) as GroupKey[]).map(k => [`--ws-group-${k}`, hex[k]])
}

/** 探测变量：`<style>` 丢了就取不到，用来决定要不要写 inline 兜底。 */
const STYLE_PROBE = '--ws-style-probe'

function declarations(scheme: 'light' | 'dark'): [string, string][] {
  return [
    [STYLE_PROBE, '1'],
    ...hostDeclarations(),
    ...groupDeclarations(scheme),
    ...derivedDeclarations()
  ]
}

function block(scheme: 'light' | 'dark'): string {
  return declarations(scheme).map(([n, v]) => `${n}:${v}`).join(';')
}

/** 跳过链接聚焦态：抬出 sr-only 隐藏定位，落在内联卡片样式上（颜色 / 表面走 token）。 */
const SKIP_LINK_FOCUS_RULE =
  `.ws-skip-link:focus-visible{` +
  `position:fixed!important;top:12px;left:12px;z-index:1000;` +
  `width:auto!important;height:auto!important;margin:0!important;overflow:visible!important;clip:auto!important;white-space:normal!important;` +
  `padding:8px 12px;background:var(--ws-surface-panel);color:var(--ws-text-primary);` +
  `border:1px solid var(--ws-border);border-radius:var(--ws-radius-md);text-decoration:none;font-size:13px` +
  `}`

/**
 * 目录栏的状态样式。行底色只能由 CSS 给：inline 的 `background: transparent`
 * 会盖掉 :hover，所以行、折叠头、搜索框都把「会变的颜色」留在样式表里。
 *
 * 允许面约束：分组色标记只落在 bg-base / card-fill / card-fill-hover / L2 等已核实的面上；
 * 行 hover 用 surface-hover（宿主 interactive-bg-hover）——active 才用 surface-inset
 * （宿主 button-ghost-active-fill），两档共用会把「可点」画成「正在按」；预览行用 1px inset 描边（不改底），
 * 都不叠 L2 之后再 hover。
 */
const CATALOG_RULES =
  `.ws-cat-search{border:${'0.5px'} solid var(--ws-border);background:var(--ws-surface-inset)}` +
  `.ws-cat-search:focus-within{border-color:var(--ws-text-secondary)}` +
  `.ws-cat-search input::placeholder{color:var(--ws-text-secondary);opacity:1}` +
  `.ws-cat-clear:hover{color:var(--ws-text-primary)}` +
  `.ws-cat-row{background:transparent}` +
  `.ws-cat-row:hover{background:var(--ws-surface-hover)}` +
  `.ws-cat-row[data-disabled="true"]:hover{background:transparent}` +
  `.ws-cat-row:hover .ws-cat-grip{color:var(--ws-text-primary)}` +
  `.ws-cat-row[data-previewing="true"]{box-shadow:inset 0 0 0 1px var(--ws-border-strong)}` +
  `.ws-cat-auto-head{background:transparent}` +
  `.ws-cat-auto-head:hover{background:var(--ws-surface-hover)}` +
  `.ws-cat-scroll{scrollbar-width:thin;scrollbar-color:var(--ws-border-strong) transparent}`

/**
 * 画布方块：hover 只加 0.5px 内描边（不改底、不位移）；选中块不再叠第二通道。
 * 底与描边仍由 inline 给（宿主丢 `<style>` 时至少表面还在），这里只补交互态。
 */
const CANVAS_RULES =
  `.ws-block:hover{box-shadow:inset 0 0 0 0.5px var(--ws-border-strong)}` +
  `.ws-block[aria-current="true"]:hover{box-shadow:none}` +
  `.ws-block-remove:hover{box-shadow:inset 0 0 0 0.5px var(--ws-border)}` +
  `.ws-canvas-help:hover{border-color:var(--ws-border-strong);color:var(--ws-text-primary)}`

/**
 * 页头页签：文字页签的选中 / 悬停只能由 CSS 给——inline 的 color 会盖掉 :hover。
 * 选中态靠字重 500 + 下划线（下划线由组件画，取 `--ws-text-primary`，不直引
 * `--dsw-alias-border-selected`），不叠底色。
 */
const TOPBAR_RULES =
  `.ws-tab{color:var(--ws-text-secondary)}` +
  `.ws-tab[aria-selected="true"]{color:var(--ws-text-primary);font-weight:500}` +
  `.ws-tab:hover{color:var(--ws-text-primary)}`

/**
 * 控件交互态（W-10 / W-32）：hover 只表示「可点」，active 只表示「正在按」，
 * disabled 只换 token 三件套（底 / 描边 / 文字）且不写 opacity；焦点环由宿主
 * `:focus-visible` 代管，这里一条 outline 规则都不写。
 *
 * 底与描边走 inline 的 `var(--ws-*-bg)` / `var(--ws-input-line)` 间接层：
 * inline 直写颜色会盖掉 `:hover`，而 `<style>` 缺失时（宿主丢样式表）间接层回落到
 * inline 的 token 兜底值——两条路径都不断。
 */
const CONTROL_RULES =
  `.ws-btn{--ws-btn-bg:transparent}` +
  `.ws-btn:not(.ws-btn-primary):hover:not(:disabled){--ws-btn-bg:var(--ws-surface-hover)}` +
  `.ws-btn:not(.ws-btn-primary):active:not(:disabled){--ws-btn-bg:var(--ws-surface-inset)}` +
  `.ws-btn:disabled{--ws-btn-bg:transparent;color:var(--ws-text-secondary);cursor:not-allowed}` +
  `.ws-seg{--ws-seg-bg:transparent}` +
  `.ws-seg-item[aria-selected="true"]{--ws-seg-bg:var(--ws-surface-panel)}` +
  `.ws-seg-item:hover:not([aria-selected="true"]):not(:disabled){--ws-seg-bg:var(--ws-surface-hover)}` +
  `.ws-seg-item:active:not(:disabled){--ws-seg-bg:var(--ws-surface-inset)}` +
  `.ws-input{--ws-input-bg:var(--ws-surface-page);--ws-input-line:var(--ws-border)}` +
  `.ws-input:hover:not(:disabled):not([data-open="true"]):not([aria-invalid="true"]){--ws-input-line:var(--ws-border-strong)}` +
  `.ws-input:active:not(:disabled){--ws-input-bg:var(--ws-surface-inset)}` +
  `.ws-input[data-open="true"]{--ws-input-line:var(--ws-text-primary)}` +
  `.ws-input[aria-invalid="true"]{--ws-input-line:var(--ws-state-error)}` +
  `.ws-input:disabled{--ws-input-bg:var(--ws-surface-inset);--ws-input-line:var(--ws-border);color:var(--ws-text-secondary);cursor:not-allowed}`

/**
 * 减少动效（W-12 / W-31）：内联过渡的归零在 `ui/primitives.ts` 的 `transitionStyle()` 里
 * （`matchMedia` 求值，宿主丢 `<style>` 时仍然生效）；这段媒体查询只管类规则与 animation，
 * 以及样式表在、内联值被别处盖住时的兜底。数值刷新本来就没有过渡。
 */
const REDUCED_MOTION_RULES =
  `@media (prefers-reduced-motion: reduce){` +
  `.ws-root,.ws-root *{transition-duration:0s!important;animation-duration:0s!important;scroll-behavior:auto!important}` +
  `}`

/**
 * 强制色（W-12）：状态点、选中标记、错误块不许只靠底色区分。
 * 系统色只补 `outline`（inline 不写 outline，类规则才生效）；`Highlight` / `Mark` / `CanvasText`
 * 是 forced-colors 下的关键字，不引入新 token。
 */
const FORCED_COLORS_RULES =
  `@media (forced-colors: active){` +
  `.ws-tab-underline{outline:2px solid Highlight;outline-offset:-2px}` +
  `.ws-seg-item[aria-selected="true"]{outline:1px solid Highlight;outline-offset:-1px}` +
  `.ws-dot{outline:1px solid CanvasText;outline-offset:1px}` +
  `.ws-fail,.ws-state-error{outline:1px solid Mark;outline-offset:-1px}` +
  `}`

/** 注入一次即可。浅色挂根选择器，深色挂 `body[data-ds-dark-theme] .ws-root`。 */
export const themeCss =
  `.${ROOT_CLASS}{${block('light')}}` +
  `body[${DARK_ATTR}] .${ROOT_CLASS}{${block('dark')}}` +
  SKIP_LINK_FOCUS_RULE +
  CATALOG_RULES +
  CANVAS_RULES +
  TOPBAR_RULES +
  CONTROL_RULES +
  REDUCED_MOTION_RULES +
  FORCED_COLORS_RULES

/** 组件只读这一组，不直接碰 `--dsw-*`。 */
export const token = Object.fromEntries(
  (Object.keys(HOST_TOKEN) as TokenKey[]).map(k => [k, `var(${cssVar(k)})`])
) as { [K in TokenKey]: string }

export const groupColor = Object.fromEntries(
  (Object.keys(GROUP_HEX.light) as GroupKey[]).map(k => [k, `var(--ws-group-${k})`])
) as { [K in GroupKey]: string }

export const derived = {
  failFill: 'var(--ws-fail-fill)',
  blockFill: 'var(--ws-block-fill)',
  blockFillSelected: 'var(--ws-block-fill-selected)',
  approvalFill: 'var(--ws-approval-fill)',
  norecordFill: 'var(--ws-norecord-fill)'
} as const

/**
 * inline 兜底：宿主若丢掉插件的 `<style>`，`var(--ws-*)` 会失效、表面变透明。
 * 探测到探针变量取不到时才挂上，避免平时与宿主 `<style>` 抢优先级。
 * inline 与样式表同值（分组色直接是 hex），两条路径不会给出两套色。
 */
export function themeVars(hostDark: boolean): CSSProperties {
  return Object.fromEntries(declarations(hostDark ? 'dark' : 'light')) as CSSProperties
}

/** `<style>` 是否生效。用于决定要不要写 inline 兜底。 */
export function isStyleSheetPresent(root: HTMLElement | null): boolean {
  if (!root || typeof getComputedStyle !== 'function') return false
  return getComputedStyle(root).getPropertyValue(STYLE_PROBE).trim() === '1'
}

export interface ThemeDoc {
  documentElement?: { style?: { colorScheme?: string } }
  body?: { hasAttribute?(name: string): boolean }
  defaultView?: { matchMedia?(q: string): { matches: boolean } | undefined } | null
}

function hostDocument(doc?: ThemeDoc): ThemeDoc | undefined {
  if (doc) return doc
  return typeof document === 'undefined' ? undefined : document
}

/**
 * 宿主契约同 `dsh-remote-exec/src/client/theme.ts`：
 * `html { color-scheme }` 已写上时只看 `body[data-ds-dark-theme]`；否则看系统 `prefers-color-scheme`。
 */
export function isHostDark(doc?: ThemeDoc): boolean {
  const root = hostDocument(doc)
  if (!root) return false
  if (root.documentElement?.style?.colorScheme) return root.body?.hasAttribute?.(DARK_ATTR) === true
  try {
    return root.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')?.matches === true
  } catch {
    return false
  }
}

/** 只观察 body 的暗色属性与 html 的 style，主题切换后回调。 */
export function subscribeHostTheme(onChange: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
  if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: [DARK_ATTR] })
  return () => observer.disconnect()
}

export const WS_ROOT_CLASS = ROOT_CLASS
export const GROUP_KEYS = Object.keys(GROUP_HEX.light) as GroupKey[]
export { GROUP_HEX, HOST_TOKEN }
