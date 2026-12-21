import type { CSSProperties } from 'react'
import { METRICS } from './metrics.ts'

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
 *   2. 4 个自建分组色必须浅深两套，且可被宿主覆盖：
 *      `--ws-group-data: var(--dsw-workset-group-data, <自建值>)`
 *      宿主只要在 body/:root 上声明 `--dsw-workset-group-data` 就赢，插件不写死。
 *   3. 同一组变量同时写一份到根节点 inline style，兜底宿主丢 `<style>` 的情况。
 *      inline 同样用 `var(宿主变量, 自建值)` 形态，所以宿主覆盖在两条路径下都生效。
 */

const DARK_ATTR = 'data-ds-dark-theme'
const ROOT_CLASS = 'ws-root'

/** 语义用途 → 宿主 token。全部经实机核实存在，不存在的 token 一个都不用。 */
const HOST_TOKEN = {
  /* 表面（实测浅色下 bg-layer-1/2/3 全等于 bg-base，只有 card-fill 有区分） */
  surfacePage: '--dsw-alias-bg-base',
  surfacePanel: '--dsw-alias-card-fill',
  surfacePanelHover: '--dsw-alias-card-fill-hover',
  surfaceInset: '--dsw-alias-button-ghost-active-fill',
  surfaceControl: '--dsw-alias-interactive-bg-active',
  surfaceSkeleton: '--dsw-alias-bg-skeleton',
  surfaceTrack: '--dsw-alias-bg-layer-3',

  /* 文字（label-tertiary 浅色 3.55、label-caption 两套都不达 4.5、label-dimmed 1.11 —— 一律禁用） */
  textPrimary: '--dsw-alias-label-primary',
  textSecondary: '--dsw-alias-label-secondary',
  textOnColor: '--dsw-alias-label-primary-foreground',

  /* 描边（实测 1.09–1.92:1，不得作唯一信息通道） */
  borderSubtle: '--dsw-alias-border-l1',
  border: '--dsw-alias-border-l2',
  borderStrong: '--dsw-alias-border-l3',
  borderHeavy: '--dsw-alias-border-l4',
  borderSelected: '--dsw-alias-border-selected',

  /* 状态色 */
  stateError: '--dsw-alias-state-error-primary',
  stateSuccess: '--dsw-alias-state-success-primary',
  stateWarn: '--dsw-alias-state-warn-primary',
  stateWarnLabel: '--dsw-alias-state-warn-label',
  stateBusiness: '--dsw-alias-state-business-primary',

  /* 状态浅底（成功/警示直接用宿主 -tertiary，实测 label-primary 在其上 11.46–17.48） */
  surfaceSuccess: '--dsw-alias-state-success-tertiary',
  surfaceWarn: '--dsw-alias-state-warn-tertiary',
  surfaceBusiness: '--dsw-alias-state-business-tertiary',

  /* 圆角 */
  radiusSm: '--dsw-radius-sm',
  radiusMd: '--dsw-radius-md',
  radiusLg: '--dsw-radius-lg',
  radiusXl: '--dsw-radius-xl'
} as const

type TokenKey = keyof typeof HOST_TOKEN

/** `--ws-<kebab>` 变量名 */
function cssVar(key: TokenKey): string {
  return `--ws-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`
}

/**
 * 4 个自建分组色。
 * 取值来自实机求解（design-verify/band.html）：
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
/**
 * 目录行 hover 底。宿主 card-fill-hover 在浅色下只比 card-fill 深 5 级（肉眼几乎不动），
 * 深色下却相当明显，两套观感不一致；改用 text-primary 6% 混 card-fill 后
 * 浅色 ≈ #ececed、深色 ≈ #2e2e30，两套都是「轻微但确定」的一档。
 */
const RAIL_HOVER_PERCENT = 6

/** 派生色：原料全部是宿主变量，只允许这 6 条 color-mix。 */
function derivedDeclarations(): [string, string][] {
  const err = `var(${HOST_TOKEN.stateError})`
  const biz = `var(${HOST_TOKEN.stateBusiness})`
  const warn = `var(${HOST_TOKEN.stateWarn})`
  const panel = `var(${HOST_TOKEN.surfacePanel})`
  const secondary = `var(${HOST_TOKEN.textSecondary})`
  const primary = `var(${HOST_TOKEN.textPrimary})`
  return [
    ['--ws-fail-fill', `color-mix(in srgb, ${err} ${FAIL_MIX_PERCENT}%, ${panel})`],
    ['--ws-block-fill', `color-mix(in srgb, ${biz} ${BLOCK_MIX_PERCENT}%, ${panel})`],
    ['--ws-block-fill-selected', `color-mix(in srgb, ${biz} ${BLOCK_SELECTED_MIX_PERCENT}%, ${panel})`],
    ['--ws-approval-fill', `color-mix(in srgb, ${warn} ${APPROVAL_MIX_PERCENT}%, transparent)`],
    ['--ws-norecord-fill', `color-mix(in srgb, ${secondary} ${NORECORD_MIX_PERCENT}%, ${panel})`],
    ['--ws-rail-hover', `color-mix(in srgb, ${primary} ${RAIL_HOVER_PERCENT}%, ${panel})`]
  ]
}

/** 宿主 token 声明：全部写成 `var(--dsw-alias-*)`，无 fallback。宿主丢 token 时宁可透明也不给错色。 */
function hostDeclarations(): [string, string][] {
  return (Object.keys(HOST_TOKEN) as TokenKey[]).map(k => [cssVar(k), `var(${HOST_TOKEN[k]})`])
}

/** 自建分组色声明：宿主变量优先，自建值兜底。宿主在 body/:root 上声明同名变量即覆盖。 */
function groupDeclarations(scheme: 'light' | 'dark'): [string, string][] {
  const hex = GROUP_HEX[scheme]
  return (Object.keys(hex) as GroupKey[]).map(k => [
    `--ws-group-${k}`,
    `var(--dsw-workset-group-${k}, ${hex[k]})`
  ])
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
 * 行 hover 用 `--ws-rail-hover`（6% primary 混 card-fill，实测 primary 17.32 / secondary 5.28），
 * 预览行用 1px inset 描边（不改底）。
 *
 * 目录行不再各自带 0.5px 描边：整栏只有面板一道边框，行靠 hover 底与图标底片分层，
 * 拖拽把手改为 hover / 键盘聚焦时才浮现（常显会把 6 行读成 6 个按钮）。
 */
const CATALOG_RULES =
  `.ws-cat-search{border:${'0.5px'} solid var(--ws-border);background:var(--ws-surface-page)}` +
  `.ws-cat-search:focus-within{border-color:var(--ws-text-secondary)}` +
  `.ws-cat-search input::placeholder{color:var(--ws-text-secondary);opacity:1}` +
  `.ws-cat-clear:hover{color:var(--ws-text-primary)}` +
  `.ws-cat-row{background:transparent}` +
  `.ws-cat-row:hover{background:var(--ws-rail-hover)}` +
  `.ws-cat-row[data-disabled="true"]:hover{background:transparent}` +
  `.ws-cat-row[data-previewing="true"]{box-shadow:inset 0 0 0 1px var(--ws-border-strong)}` +
  `.ws-cat-row[data-previewing="true"]:hover{background:var(--ws-rail-hover)}` +
  `.ws-cat-grip{opacity:0;transition:opacity ${METRICS.transitionMs}ms ease-out}` +
  `.ws-cat-row:hover .ws-cat-grip,.ws-cat-row:focus-visible .ws-cat-grip{opacity:1}` +
  `.ws-cat-auto-head{background:transparent}` +
  `.ws-cat-auto-head:hover{background:var(--ws-rail-hover)}` +
  `.ws-cat-scroll{scrollbar-width:thin;scrollbar-color:var(--ws-border-strong) transparent}`

/**
 * 画布方块：hover 只加 0.5px 内描边（不改底、不位移）；选中块不再叠第二通道。
 * 底与描边仍由 inline 给（宿主丢 `<style>` 时至少表面还在），这里只补交互态。
 *
 * × 默认透明、悬停整卡 / 键盘焦点 / 移入按钮本身才出现：标题行只留「图标 + 名称」一条视线，
 * 也不靠禁用透明度做隐藏（opacity 0 仍可聚焦，键盘用户不会踩空）。
 */
const CANVAS_RULES =
  `.ws-block:hover{box-shadow:inset 0 0 0 0.5px var(--ws-border-strong)}` +
  `.ws-block[aria-current="true"]:hover{box-shadow:none}` +
  `.ws-block-item .ws-block-remove{opacity:0}` +
  `.ws-block-item:hover .ws-block-remove,.ws-block-item:focus-within .ws-block-remove{opacity:1}` +
  `.ws-block-remove:focus-visible{opacity:1}` +
  `@media (hover:none){.ws-block-item .ws-block-remove{opacity:1}}` +
  `.ws-block-remove:hover{box-shadow:inset 0 0 0 0.5px var(--ws-border);color:var(--ws-text-primary)}` +
  `.ws-zoom-btn:hover{background:var(--ws-surface-inset);color:var(--ws-text-primary)}` +
  `.ws-canvas-help:hover{border-color:var(--ws-border-strong);color:var(--ws-text-primary)}`

/**
 * 空白新会话 hero 区右侧的轻量入口：文字按钮，悬停抬起；颜色只由 CSS 给。
 */
const HERO_ENTRY_RULES =
  `.ws-hero-entry{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 8px;border:none;border-radius:var(--ws-radius-md);background:transparent;color:var(--ws-text-secondary);font-family:inherit;font-size:12px;line-height:20px;cursor:pointer;white-space:nowrap}` +
  `.ws-hero-entry:hover{background:var(--ws-surface-inset);color:var(--ws-text-primary)}`

/**
 * 页头页签：文字页签的选中 / 悬停只能由 CSS 给——inline 的 color 会盖掉 :hover。
 * 选中态靠字重 500 + 下划线（下划线由组件画），不叠底色。
 */
const TOPBAR_RULES =
  `.ws-tab{color:var(--ws-text-secondary)}` +
  `.ws-tab[aria-selected="true"]{color:var(--ws-text-primary);font-weight:500}` +
  `.ws-tab:hover{color:var(--ws-text-primary)}`

/**
 * 检查器（0.1.72）的交互态。会变的颜色只能交给 CSS：inline 的 color / background
 * 会盖掉 :hover 与 :focus-within。
 *
 * 面约束：L0 = surface-page（树卡、设置行、提示框），L1 = surface-panel（选中段、chip、行 hover），
 * 两者都是已核实的落色面，不在 L2 上再叠。
 */
const INSPECTOR_RULES =
  // 轻动作：清空 / 刷新 / 清理
  `.ws-quiet{background:transparent;border:none;color:var(--ws-text-primary);font-family:inherit;font-size:12px;line-height:20px;padding:0 4px;border-radius:4px;cursor:pointer}` +
  `.ws-quiet:hover:not(:disabled){background:var(--ws-surface-inset)}` +
  `.ws-quiet:disabled{color:var(--ws-text-secondary);cursor:default;background:transparent}` +
  // 设置行：整行可点，悬停给一层浅底；冻结后整行退回 L2，不再响应悬停
  `.ws-set-row{background:var(--ws-surface-page)}` +
  `.ws-set-row[data-disabled="false"]:hover{background:var(--ws-surface-inset)}` +
  `.ws-set-row[data-disabled="true"]{background:var(--ws-surface-inset)}` +
  // 树的搜索框：和 chip/分段同一套「白底 + 0.5px 内描边」，聚焦换成次级文字色
  `.ws-tree-search{background:var(--ws-surface-page);box-shadow:inset 0 0 0 0.5px var(--ws-border)}` +
  `.ws-tree-search:focus-within{box-shadow:inset 0 0 0 0.5px var(--ws-text-secondary)}` +
  `.ws-tree-search input::placeholder{color:var(--ws-text-secondary);opacity:1}` +
  // 树行：hover 抬到面板白；锁定的行不动
  `.ws-tree-row{background:transparent}` +
  `.ws-tree-row:hover{background:var(--ws-surface-panel)}` +
  `.ws-tree-row[data-locked="true"]:hover{background:transparent}` +
  // 迷你分段：选中项给一层实底（状态用面，不用描边），未选中只有文字
  `.ws-seg{background:transparent;border:none;color:var(--ws-text-secondary);font-family:inherit;font-size:12px;height:20px;padding:0 8px;border-radius:5px;cursor:pointer}` +
  `.ws-seg:hover{color:var(--ws-text-primary)}` +
  `.ws-seg[aria-pressed="true"]{background:var(--ws-surface-inset);color:var(--ws-text-primary)}` +
  // 已选 chip：白底 + 0.5px 内描边，右键头是移除
  `.ws-chip{background:var(--ws-surface-panel);border:none;color:var(--ws-text-primary);font-family:inherit;font-size:12px;height:22px;padding:0 4px 0 8px;border-radius:6px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;box-shadow:inset 0 0 0 0.5px var(--ws-border)}` +
  `.ws-chip:hover{box-shadow:inset 0 0 0 0.5px var(--ws-border-strong)}` +
  `.ws-chip svg{color:var(--ws-text-secondary)}` +
  // 决策提示：可编辑框只有一层描边，聚焦换成主色；超限换成错误色
  `.ws-hint-box{border:0.5px solid var(--ws-border);background:var(--ws-surface-page)}` +
  `.ws-hint-box:focus-within{border-color:var(--ws-text-secondary)}` +
  `.ws-hint-box[data-invalid="true"]{border-color:var(--ws-state-error)}`

/** 字段控件的状态层：外壳、hover、placeholder、禁用、下拉箭头、数字 stepper、勾选色。 */
const CONTROL_RULES =
  // 文本 / 数字 / 下拉共用一条 32px 外壳，状态全部走 CSS（内联边框会盖掉 :hover）
  `.ws-input{width:100%;box-sizing:border-box;height:32px;padding:0 10px;border:0.5px solid var(--ws-border);border-radius:var(--ws-radius-md);background:var(--ws-surface-page);color:var(--ws-text-primary);font-family:inherit;font-size:13px;line-height:20px;outline-offset:1px}` +
  `.ws-input:hover:not(:disabled){border-color:var(--ws-border-strong)}` +
  `.ws-input::placeholder{color:var(--ws-text-secondary);opacity:1}` +
  `.ws-input:disabled{background:var(--ws-surface-inset);border-color:transparent;color:var(--ws-text-secondary);cursor:not-allowed}` +
  `.ws-textarea{height:auto;min-height:72px;padding:8px 10px;resize:none}` +
  // 数字：原生 spinner 关掉，加减交给右端 stepper
  `.ws-number{-moz-appearance:textfield;appearance:textfield}` +
  `.ws-number::-webkit-inner-spin-button,.ws-number::-webkit-outer-spin-button{-webkit-appearance:none;appearance:none;margin:0}` +
  `.ws-stepper{display:flex;align-items:stretch;height:32px;box-sizing:border-box;border:0.5px solid var(--ws-border);border-radius:var(--ws-radius-md);background:var(--ws-surface-page);overflow:hidden}` +
  `.ws-stepper:hover{border-color:var(--ws-border-strong)}` +
  `.ws-stepper input{flex:1;min-width:0;height:100%;padding:0 10px;border:none;background:transparent;color:var(--ws-text-primary);font-family:inherit;font-size:13px;font-variant-numeric:tabular-nums;outline-offset:-2px}` +
  `.ws-stepper[data-disabled="true"]{background:var(--ws-surface-inset);border-color:transparent}` +
  `.ws-stepper[data-disabled="true"] input{color:var(--ws-text-secondary)}` +
  `.ws-stepper-keys{display:flex;flex-direction:column;flex:none;width:24px;border-left:0.5px solid var(--ws-border)}` +
  `.ws-stepper-keys button{flex:1;display:flex;align-items:center;justify-content:center;padding:0;border:none;background:transparent;color:var(--ws-text-primary);cursor:pointer}` +
  `.ws-stepper-keys button + button{border-top:0.5px solid var(--ws-border)}` +
  `.ws-stepper-keys button:hover:not(:disabled){background:var(--ws-surface-panel);color:var(--ws-text-primary)}` +
  `.ws-stepper-keys button:disabled{cursor:default}` +
  // 下拉：原生灰三角换成一个 12px chevron，箭头不自带热区
  `.ws-select{-webkit-appearance:none;appearance:none;padding-right:28px;cursor:pointer}` +
  `.ws-select:disabled{cursor:not-allowed}` +
  `.ws-select-wrap{position:relative;display:flex;align-items:center}` +
  `.ws-select-wrap svg{position:absolute;right:8px;pointer-events:none;color:var(--ws-text-secondary);transform:rotate(90deg)}` +
  // 标签行右侧的类型标记 + 控件下方的一行元信息（取值区间等）
  `.ws-type{flex:none;font-size:11px;line-height:16px;color:var(--ws-text-secondary);letter-spacing:0.02em}` +
  `.ws-meta{font-size:11px;line-height:16px;color:var(--ws-text-secondary);font-variant-numeric:tabular-nums}` +
  // 输入框内的字符计数：单行贴在右端，多行贴在内底边
  `.ws-input-wrap{position:relative;display:flex;width:100%}` +
  `.ws-input-wrap.ws-has-count .ws-input{padding-right:52px}` +
  `.ws-input-wrap .ws-count{position:absolute;right:10px;top:50%;transform:translateY(-50%);font-size:11px;line-height:16px;color:var(--ws-text-secondary);font-variant-numeric:tabular-nums;pointer-events:none}` +
  `.ws-input-wrap--area .ws-count{top:auto;bottom:8px;transform:none}` +
  `.ws-input-wrap--area.ws-has-count .ws-textarea{padding-bottom:24px}` +
  // 勾选悬停：描边抬到主色，和输入框的 hover 语义一致
  `.ws-option:hover .ws-check-box{border-color:var(--ws-text-primary)}` +
  // 勾选：原生字形太糙，改成 16px 方块/圆 + 图标；input 保留在 label 里负责键盘与语义
  `.ws-option{display:flex;align-items:center;gap:8px;cursor:pointer;position:relative}` +
  `.ws-option[data-disabled="true"]{cursor:not-allowed}` +
  `.ws-option[data-disabled="true"] .ws-check-box{background:var(--ws-surface-inset);border-color:transparent}` +
  `.ws-check-box{position:relative;display:flex;align-items:center;justify-content:center;flex:none;width:16px;height:16px;box-sizing:border-box;border-radius:4px;border:0.5px solid var(--ws-border-strong);background:var(--ws-surface-page);color:var(--ws-text-on-color)}` +
  `.ws-check-box[data-radio="true"]{border-radius:50%}` +
  `.ws-option[data-checked="true"] .ws-check-box{background:var(--ws-text-primary);border-color:var(--ws-text-primary)}` +
  `.ws-option[data-checked="true"] .ws-check-box[data-radio="true"]{background:var(--ws-surface-page);border-color:var(--ws-text-primary)}` +
  `.ws-option[data-checked="true"] .ws-check-box[data-radio="true"]::after{content:'';width:6px;height:6px;border-radius:50%;background:var(--ws-text-primary)}` +
  `.ws-option[data-checked="true"][data-disabled="true"] .ws-check-box{background:var(--ws-text-secondary);border-color:var(--ws-text-secondary)}` +
  `.ws-check-input{position:absolute;width:1px;height:1px;margin:0;padding:0;opacity:0;pointer-events:none}` +
  `.ws-check-input:focus-visible + .ws-check-box{box-shadow:0 0 0 2px var(--ws-border-strong)}`

/** 注入一次即可。浅色挂根选择器，深色挂 `body[data-ds-dark-theme] .ws-root`。 */
export const themeCss =
  `.${ROOT_CLASS}{${block('light')}}` +
  `body[${DARK_ATTR}] .${ROOT_CLASS}{${block('dark')}}` +
  SKIP_LINK_FOCUS_RULE +
  HERO_ENTRY_RULES +
  CATALOG_RULES +
  CANVAS_RULES +
  TOPBAR_RULES +
  INSPECTOR_RULES +
  CONTROL_RULES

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
 * inline 里同样写 `var(--dsw-workset-group-*, 自建值)`，所以宿主覆盖依然生效。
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
