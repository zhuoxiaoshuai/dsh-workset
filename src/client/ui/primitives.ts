import { createElement as h } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { METRICS } from './metrics.ts'

/**
 * 图标：内联 SVG + currentColor，线宽 1.2，16×16 视口。
 * 六个插件六个不同形状（Phase 1 原则 2：颜色必须有第二通道）。
 * 不使用 emoji。
 */

export type IconName =
  | 'plugin-database'
  | 'plugin-api'
  | 'plugin-remote-exec'
  | 'plugin-code-search'
  | 'plugin-tool-search'
  | 'plugin-diagram'
  | 'check'
  | 'cross'
  | 'blocked'
  | 'open-end'
  | 'pause'
  | 'lock'
  | 'eye'
  | 'plus'
  | 'grip'
  | 'chevron'
  | 'search'
  | 'copy'
  | 'warning'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'
  | 'arrow-right'
  | 'arrow-down'

interface IconProps {
  name: IconName
  size?: number
  /** 无障碍名。省略则 aria-hidden（纯装饰）。 */
  label?: string
  style?: CSSProperties
}

/** 每个图标的 path 片段。stroke 用 currentColor，填充统一 none。 */
const PATHS: Record<IconName, (string | { d: string; fill?: boolean; dash?: string })[]> = {
  /* 插件：六个不同形状 —— 圆柱 / 方框带端口 / 终端提示符 / 放大镜加括号 / 网格 / 节点连线 */
  'plugin-database': [
    { d: 'M3 4.5c0-1.1 2.2-2 5-2s5 .9 5 2v7c0 1.1-2.2 2-5 2s-5-.9-5-2z' },
    { d: 'M3 4.5c0 1.1 2.2 2 5 2s5-.9 5-2' },
    { d: 'M3 8c0 1.1 2.2 2 5 2s5-.9 5-2' }
  ],
  'plugin-api': [
    { d: 'M2.5 3.5h11v9h-11z' },
    { d: 'M2.5 6.5h11' },
    { d: 'M5 9.5h2M9 9.5h2' }
  ],
  'plugin-remote-exec': [
    { d: 'M2.5 3.5h11v9h-11z' },
    { d: 'M4.5 6.5l2 1.5-2 1.5' },
    { d: 'M8.5 10h3' }
  ],
  'plugin-code-search': [
    { d: 'M6.2 2.5a3.7 3.7 0 1 0 0 7.4a3.7 3.7 0 0 0 0-7.4z' },
    { d: 'M8.9 9.2l4 4' },
    { d: 'M4.8 5.2l-1 1 1 1M7.6 5.2l1 1-1 1' }
  ],
  'plugin-tool-search': [
    { d: 'M2.5 2.5h4.2v4.2H2.5zM9.3 2.5h4.2v4.2H9.3zM2.5 9.3h4.2v4.2H2.5z' },
    { d: 'M11.4 9.3v4.2M9.3 11.4h4.2' }
  ],
  'plugin-diagram': [
    { d: 'M2 3h4v3H2zM10 10h4v3h-4z' },
    { d: 'M4 6v3.5a1.5 1.5 0 0 0 1.5 1.5H10' },
    { d: 'M12 10V7.5A1.5 1.5 0 0 0 10.5 6H8' }
  ],

  check: [{ d: 'M3 8.5l3.2 3.2L13 4.8' }],
  cross: [{ d: 'M4 4l8 8M12 4l-8 8' }],
  /** ⊘ 被拦下：圆 + 斜杠 */
  blocked: [
    { d: 'M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 0 0 0-11z' },
    { d: 'M4.1 4.1l7.8 7.8' }
  ],
  /** 开口：中断。右端不封口 */
  'open-end': [
    { d: 'M13.5 4.5H4.5v7h9' },
    { d: 'M13.5 4.5v2M13.5 9.5v2' }
  ],
  pause: [
    { d: 'M5.5 4v8M10.5 4v8' }
  ],
  lock: [
    { d: 'M3.5 7.5h9v6h-9z' },
    { d: 'M5.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2' }
  ],
  eye: [
    { d: 'M1.5 8s2.4-4 6.5-4s6.5 4 6.5 4s-2.4 4-6.5 4s-6.5-4-6.5-4z' },
    { d: 'M8 6.2a1.8 1.8 0 1 0 0 3.6a1.8 1.8 0 0 0 0-3.6z' }
  ],
  plus: [{ d: 'M8 3.5v9M3.5 8h9' }],
  /** 6 点 grip */
  grip: [
    { d: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01' }
  ],
  chevron: [{ d: 'M5.5 3.5L10.5 8l-5 4.5' }],
  search: [
    { d: 'M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9z' },
    { d: 'M10.4 10.4l3.1 3.1' }
  ],
  copy: [
    { d: 'M5.5 5.5h8v8h-8z' },
    { d: 'M3.5 10.5h-1v-8h8v1' }
  ],
  warning: [
    { d: 'M8 2.2l6.3 11H1.7z' },
    { d: 'M8 6.5v3M8 11.2h.01' }
  ],
  'zoom-in': [
    { d: 'M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9z' },
    { d: 'M10.4 10.4l3.1 3.1M7 5v4M5 7h4' }
  ],
  'zoom-out': [
    { d: 'M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9z' },
    { d: 'M10.4 10.4l3.1 3.1M5 7h4' }
  ],
  fit: [
    { d: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10' }
  ],
  'arrow-right': [{ d: 'M2.5 8h11M9.5 4.5L13 8l-3.5 3.5' }],
  'arrow-down': [{ d: 'M8 2.5v11M4.5 9.5L8 13l3.5-3.5' }]
}

export function Icon(props: IconProps): ReactElement {
  const size = props.size ?? 16
  const parts = PATHS[props.name]
  const a11y = props.label
    ? { role: 'img' as const, 'aria-label': props.label }
    : { 'aria-hidden': true as const, focusable: false as const }
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      style: { flex: 'none', display: 'block', ...props.style },
      ...a11y
    },
    parts.map((p, i) => {
      const d = typeof p === 'string' ? p : p.d
      const extra: Record<string, unknown> = {}
      if (typeof p !== 'string' && p.dash) extra.strokeDasharray = p.dash
      return h('path', { key: i, d, ...extra })
    })
  )
}

/** 文本省略样式。mono 用中间省略（保留首 8 + 末 6），其余用尾部省略。 */
export const ellipsisStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0
}

/** 数字一律 tabular-nums：常驻条耗时每 100ms 刷新，不加会横向抖动。 */
export const tabularStyle: CSSProperties = { fontVariantNumeric: 'tabular-nums' }

export const monoFont = "var(--ds-font-family-code, ui-monospace, SFMono-Regular, Consolas, 'Courier New', monospace)"
export const sansFont = "var(--dsw-font-family, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif)"

/** 中间省略：等宽标识符用。首 8 + 末 6，上限 20 字符。 */
export function middleEllipsis(text: string, head = 8, tail = 6): string {
  if (text.length <= head + tail + 1) return text
  return `${text.slice(0, head)}…${text.slice(-tail)}`
}

/** 字节数格式化：`1.2 KB`。 */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** 耗时格式化：`2.0s`。 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

type MediaQueryFn = (query: string) => { readonly matches: boolean }

/**
 * `prefers-reduced-motion: reduce` 判定（W-31）。
 * 只在内核支持时用，取不到或抛错一律按「不 reduce」处理，绝不因为动效偏好把渲染打断。
 */
function prefersReducedMotion(): boolean {
  try {
    const host = globalThis as {
      matchMedia?: MediaQueryFn
      window?: { matchMedia?: MediaQueryFn }
    }
    const query = host.window?.matchMedia ?? host.matchMedia
    if (typeof query !== 'function') return false
    return query.call(host.window ?? host, '(prefers-reduced-motion: reduce)').matches === true
  } catch {
    return false
  }
}

/**
 * 动效：只挂「状态切换时真正会变的属性」——底、描边、文字色，三档里取 120ms `ease-out`。
 * 不写 opacity（禁用态不用透明度表达）、不写位移与缩放；数值刷新一律无过渡。
 *
 * 载体仍是内联：宿主丢掉插件 `<style>` 时过渡照样在（兜底优先于「运行中切系统设置立刻生效」）。
 * 因此 reduce 的归零也只能在渲染期求值——返回 `transitionDuration: '0s'`，不依赖样式表。
 * 代价与 R2 的裁定一致：切系统设置要等下一次重渲染才更新（本仓 100ms/500ms 轮询已抹平）。
 */
export function transitionStyle(): CSSProperties {
  if (prefersReducedMotion()) return { transitionDuration: '0s' }
  return {
    transition:
      `background-color ${METRICS.transitionMs}ms ease-out, ` +
      `border-color ${METRICS.transitionMs}ms ease-out, ` +
      `color ${METRICS.transitionMs}ms ease-out`
  }
}

/** 只变文字色的载体（文字页签）：过渡属性不许比真实变化宽。 */
export function transitionTextStyle(): CSSProperties {
  if (prefersReducedMotion()) return { transitionDuration: '0s' }
  return { transition: `color ${METRICS.transitionMs}ms ease-out` }
}

/** 只变底色的载体（常驻条按模式换底）：同上。 */
export function transitionSurfaceStyle(): CSSProperties {
  if (prefersReducedMotion()) return { transitionDuration: '0s' }
  return { transition: `background-color ${METRICS.transitionMs}ms ease-out` }
}

/** 视觉隐藏但读屏可读。 */
export const srOnlyStyle: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0
}

/** 跳过链接：复用 srOnly 隐藏样式；`:focus-visible` 由 themeCss 的 `.ws-skip-link` 规则抬出。 */
export function skipLinkProps(href: string, label: string): {
  readonly href: string
  readonly className: string
  readonly style: CSSProperties
  readonly children: string
} {
  return { href, className: 'ws-skip-link', style: srOnlyStyle, children: label }
}

export interface SkipLinkDef {
  readonly href: string
  readonly label: string
}

/**
 * 仅在目标容器会渲染的 ready 帧输出跳过链接；非 ready 态（骨架 / 错误 / 空态）
 * 返回空数组，避免键盘激活后落点为空锚点。
 */
export function skipLinks(ready: boolean, defs: readonly SkipLinkDef[]): SkipLinkDef[] {
  return ready ? defs.map(def => ({ ...def })) : []
}
