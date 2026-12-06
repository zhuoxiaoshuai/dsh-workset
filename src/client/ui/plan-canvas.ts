import { createElement as h } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, ellipsisStyle, middleEllipsis, monoFont, transitionStyle, type IconName } from './primitives.ts'
import { ELLIPSIS, METRICS, ROW_HEIGHT } from './metrics.ts'
import { groupColor, token } from './theme.ts'
import { Text, Tooltip } from './controls.ts'

/**
 * 预设页组件：目录行 / 画布方块 / 占位块 / 画布点阵。
 *
 * 关键实现约束：
 *   - 方块是 `<div role="button">`，内部 `×` 是兄弟 `<button>`，不嵌套（嵌套交互元素是 HTML 违规）。
 *   - 目录行「未接入」用 aria-disabled 而非 tabindex=-1，否则读屏遍历列表时听不到「未接入」。
 *   - 点阵用 SVG <pattern>，不用 background-image 径向渐变（那算渐变）。
 *   - 画布缩放平移用 transform，不触发重排。
 */

export type PluginGroup = 'data' | 'api' | 'code' | 'tool'

export interface CatalogEntry {
  /** 插件注册名，如 `dsh-database` */
  plugin: string
  /** 显示名，如「数据库」 */
  displayName: string
  group: PluginGroup
  icon: IconName
  tools: readonly string[]
  instances: readonly { id: string; label: string; readOnly?: boolean; sensitive?: boolean }[]
  instanceArg?: string
  /** 未注册 WorksetEntry → 未接入 */
  registered: boolean
  /** 插件中途卸载 → 不可用（已加入的方块保留） */
  available: boolean
  /** 参数里发现连接串 → 行尾警示图标 */
  hasSensitiveParam?: boolean
}

/** 分组显示名（分组由插件注册时声明，页面不改写）。 */
export const GROUP_LABEL: Record<PluginGroup, string> = {
  data: '数据',
  api: '接口',
  code: '代码与执行',
  tool: '工具'
}

/* ---------- 目录行 ---------- */

export interface CatalogRowProps {
  entry: CatalogEntry
  /** 是否已在注入集；aria-pressed 只表达这一语义 */
  joined: boolean
  /** 当前是否处于目录只读预览（未加入，右栏只读查看） */
  previewing: boolean
  mobile: boolean
  /** 搜索命中时展开的工具名列表 */
  matchedTools?: readonly string[]
  onToggle: (plugin: string) => void
  onDragStart?: (plugin: string) => void
  onDragEnd?: () => void
  /** 键盘焦点引用，供撤销后回焦 */
  rowRef?: (el: HTMLDivElement | null) => void
}

export function CatalogRow(props: CatalogRowProps): ReactElement {
  const e = props.entry
  const height = props.mobile ? ROW_HEIGHT.catalog.mobile : ROW_HEIGHT.catalog.desktop
  const disabled = !e.registered || !e.available
  const descId = `ws-cat-${e.plugin}-desc`
  const color = disabled ? token.textSecondary : groupColor[e.group]

  const tail = !e.registered
    ? '未接入'
    : !e.available
      ? '不可用'
      : props.previewing
        ? '预览中'
        : props.joined
          ? '已加入'
          : `${e.tools.length} 个工具`

  return h(
    'li',
    { role: 'listitem', style: { listStyle: 'none' } },
    h(
      'div',
      {
        ref: props.rowRef,
        role: 'button',
        // 未接入行必须 aria-disabled，不能 tabindex=-1：读屏用户要能听到「未接入」这个事实
        tabIndex: disabled ? -1 : 0,
        // aria-pressed 只表示「已加入」；预览是另一通道，用 data-previewing + 可见文案表达
        'aria-pressed': props.joined ? 'true' : 'false',
        'data-previewing': props.previewing ? 'true' : undefined,
        'aria-disabled': disabled ? 'true' : undefined,
        'aria-expanded': props.matchedTools && props.matchedTools.length > 0 ? 'true' : 'false',
        'aria-describedby': descId,
        draggable: !disabled && !props.mobile,
        onDragStart: disabled || props.mobile ? undefined : (ev: DragEvent) => {
          ev.dataTransfer?.setData('text/plain', e.plugin)
          if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copy'
          props.onDragStart?.(e.plugin)
        },
        onDragEnd: props.onDragEnd,
        onClick: () => { if (!disabled) props.onToggle(e.plugin) },
        onKeyDown: (ev: KeyboardEvent) => {
          // Enter/Space 语义等同点击：未加入 → 只读预览，已加入 → 选中方块；都不是加入
          if (disabled) return
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); props.onToggle(e.plugin) }
        },
        style: {
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          height,
          padding: '0 12px',
          margin: '0 4px',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'transparent',
          cursor: disabled ? 'not-allowed' : 'pointer',
          // 密集控件用负 offset，让焦点环贴在行内
          outlineOffset: -2,
          ...transitionStyle
        }
      },
      // 已加入：左侧 2px 分组色实心竖条；预览：同位置虚线竖条（不挤占 tail 文案宽度）
      props.joined
        ? h('span', {
            'aria-hidden': 'true',
            style: {
              position: 'absolute',
              left: 4,
              top: (height - 20) / 2,
              width: 2,
              height: 20,
              borderRadius: 1,
              background: color
            }
          })
        : props.previewing
          ? h('span', {
              'aria-hidden': 'true',
              style: {
                position: 'absolute',
                left: 4,
                top: (height - 20) / 2,
                width: 2,
                height: 20,
                borderRadius: 1,
                borderLeft: `1.5px dashed ${color}`
              }
            })
          : null,
      h(Icon, { name: e.icon, size: 16, style: { color } }),
      h(
        Tooltip,
        { text: e.displayName },
        h('span', { style: { ...ellipsisStyle, flex: 1, maxWidth: ELLIPSIS.catalogNamePx } },
          h(Text, { size: 13, weight: 500, tone: disabled ? 'secondary' : 'primary' }, e.displayName))
      ),
      e.hasSensitiveParam === true
        ? h(Tooltip, { text: '参数中发现连接串' },
            h(Icon, { name: 'warning', size: 12, style: { color: token.stateWarn } }))
        : null,
      h('span', { id: descId, style: { flex: 'none' } },
        h(Text, { size: 12, tone: 'secondary' }, tail)),
      // 移动端不提供拖拽把手（触屏拖拽与列表滚动冲突）
      !props.mobile && !props.joined && !disabled
        ? h(Icon, { name: 'grip', size: 16, style: { color: token.textSecondary } })
        : null
    ),
    // 搜索命中：展开工具名列表
    props.matchedTools && props.matchedTools.length > 0
      ? h(
          'ul',
          {
            role: 'list',
            style: { listStyle: 'none', margin: 0, padding: '0 12px 4px 36px' }
          },
          props.matchedTools.map(t =>
            h('li', { key: t, role: 'listitem', style: { height: 20 } },
              h(Text, { size: 12, mono: true, tone: 'secondary' }, t))
          )
        )
      : null
  )
}

/* ---------- 画布方块 ---------- */

export type BlockState = 'normal' | 'instance-invalid' | 'plugin-unavailable'

export interface CanvasBlockProps {
  entry: CatalogEntry
  x: number
  y: number
  selected: boolean
  state: BlockState
  instanceId: string | null
  hintIneffective?: boolean
  dragging?: boolean
  onSelect: (plugin: string) => void
  onRemove: (plugin: string) => void
  onPointerDown?: (ev: PointerEvent, plugin: string) => void
  blockRef?: (el: HTMLDivElement | null) => void
  removeRef?: (el: HTMLButtonElement | null) => void
}

export function CanvasBlock(props: CanvasBlockProps): ReactElement {
  const e = props.entry
  const invalid = props.state === 'instance-invalid'
  const unavailable = props.state === 'plugin-unavailable'
  const color = unavailable ? token.textSecondary : groupColor[e.group]
  const descId = `ws-blk-${e.plugin}-desc`

  const instanceLine = invalid
    ? '实例失效 · 重选'
    : props.instanceId
      ? props.instanceId
      : '无实例选项'
  const toolsLine = unavailable ? '不可用' : `${e.tools.length} 个工具`

  const borderColor = invalid
    ? token.stateError
    : props.selected
      ? token.textPrimary
      : token.border
  const borderWidth = invalid || props.selected ? METRICS.strokeStrong : METRICS.stroke

  return h(
    'li',
    {
      role: 'listitem',
      style: {
        position: 'absolute',
        left: props.x,
        top: props.y,
        width: METRICS.blockWidth,
        height: METRICS.blockHeight,
        listStyle: 'none'
      }
    },
    h(
      'div',
      {
        ref: props.blockRef,
        role: 'button',
        tabIndex: 0,
        // 选中：1px 描边 + aria-current（描边对比度不足，必须有第二通道）
        'aria-current': props.selected ? 'true' : undefined,
        'aria-describedby': descId,
        'aria-invalid': invalid ? 'true' : undefined,
        onClick: (ev: MouseEvent) => { ev.stopPropagation(); props.onSelect(e.plugin) },
        onKeyDown: (ev: KeyboardEvent) => {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); props.onSelect(e.plugin) }
        },
        onPointerDown: props.onPointerDown ? (ev: PointerEvent) => props.onPointerDown?.(ev, e.plugin) : undefined,
        style: {
          position: 'relative',
          width: '100%',
          height: '100%',
          padding: 12,
          boxSizing: 'border-box',
          borderRadius: 'var(--dsw-radius-lg, 12px)',
          background: token.surfacePanel,
          border: `${borderWidth}px ${unavailable ? 'dashed' : 'solid'} ${borderColor}`,
          opacity: props.dragging === true ? 0.5 : 1,
          cursor: 'pointer',
          ...transitionStyle
        }
      },
      // 分组色竖条：y=12 到 y=84，上下各留 12px 不贴边，避免圆角裁切
      h('span', {
        'aria-hidden': 'true',
        style: { position: 'absolute', left: 0, top: 12, width: 2, height: 72, background: color }
      }),
      // 实例失效：左上角 6px 圆点
      invalid
        ? h('span', {
            'aria-hidden': 'true',
            style: {
              position: 'absolute',
              left: 10,
              top: 10,
              width: 6,
              height: 6,
              borderRadius: 3,
              background: token.stateError
            }
          })
        : null,
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h(Icon, { name: e.icon, size: 16, style: { color } }),
        h(
          Tooltip,
          { text: e.displayName },
          h('span', { style: { ...ellipsisStyle, maxWidth: ELLIPSIS.blockNamePx } },
            h(Text, { size: 13, weight: 500, tone: unavailable ? 'secondary' : 'primary' }, e.displayName))
        )
      ),
      h(
        'div',
        { style: { marginTop: 8 } },
        h(
          Tooltip,
          { text: instanceLine },
          h('span', { style: { ...ellipsisStyle, display: 'block', maxWidth: ELLIPSIS.blockInstancePx } },
            h(Text, {
              size: 12,
              mono: true,
              tone: invalid ? 'primary' : 'secondary',
              style: invalid ? { color: token.stateError } : undefined
            }, instanceLine))
        )
      ),
      h(
        'div',
        { style: { marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 } },
        h('span', { id: descId },
          h(Text, { size: 12, tone: 'secondary' }, toolsLine)),
        props.hintIneffective === true
          ? h(Tooltip, { text: '提示未生效' },
              h(Icon, { name: 'warning', size: 12, style: { color: token.stateWarn } }))
          : null
      )
    ),
    // × 是兄弟 <button>，不嵌在 role=button 内
    h(
      'button',
      {
        ref: props.removeRef,
        type: 'button',
        'aria-label': `移除 ${e.displayName}`,
        onClick: (ev: MouseEvent) => { ev.stopPropagation(); props.onRemove(e.plugin) },
        style: {
          position: 'absolute',
          right: 6,
          top: 6,
          width: 20,
          height: 20,
          padding: 0,
          border: 'none',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'transparent',
          color: token.textSecondary,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }
      },
      h(Icon, { name: 'cross', size: 12 })
    )
  )
}

/* ---------- 占位块 ---------- */

/** 画布上恒有且仅有 1 个。不可聚焦、不可拖动、不可点击。 */
export function PlaceholderBlock(props: { x: number; y: number; dragOver: boolean }): ReactElement {
  return h(
    'div',
    {
      role: 'presentation',
      'aria-hidden': 'true',
      style: {
        position: 'absolute',
        left: props.x,
        top: props.y,
        width: METRICS.blockWidth,
        height: METRICS.blockHeight,
        boxSizing: 'border-box',
        borderRadius: 'var(--dsw-radius-lg, 12px)',
        // 底 transparent：保持「空」，不用 inset 底
        background: 'transparent',
        border: `${METRICS.strokeStrong}px dashed ${props.dragOver ? token.textPrimary : token.border}`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        color: token.textSecondary,
        ...transitionStyle
      }
    },
    h(Icon, { name: 'plus', size: 16 }),
    h(Text, { size: 13, tone: 'secondary' }, '拖入插件')
  )
}

/* ---------- 画布点阵 ---------- */

/**
 * 点阵用 SVG <pattern>，不用 background-image 径向渐变（径向渐变属「渐变」，硬约束禁止）。
 * 1px 圆点、间距 16px、颜色 border-l2。
 * 点阵画在独立 SVG 层上，随画布 transform 一起缩放；
 * `vector-effect: non-scaling-stroke` 不适用于填充圆点，这里靠 pattern 单元随缩放变化、
 * 圆点半径按 1/zoom 反算，保持视觉 1px。
 */
export function CanvasDots(props: { width: number; height: number; zoom: number }): ReactElement {
  const r = METRICS.dotRadius / props.zoom
  return h(
    'svg',
    {
      'aria-hidden': 'true',
      width: props.width,
      height: props.height,
      style: { position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }
    },
    h(
      'defs',
      null,
      h(
        'pattern',
        {
          id: 'ws-dot-pattern',
          width: METRICS.dotSpacing,
          height: METRICS.dotSpacing,
          patternUnits: 'userSpaceOnUse'
        },
        h('circle', { cx: METRICS.dotSpacing / 2, cy: METRICS.dotSpacing / 2, r, fill: token.border })
      )
    ),
    h('rect', { width: '100%', height: '100%', fill: 'url(#ws-dot-pattern)' })
  )
}

/* ---------- 画布容器（缩放 / 平移 / 网格吸附 / 拖放） ---------- */

export interface CanvasProps {
  blocks: readonly { plugin: string; x: number; y: number }[]
  selectedPlugin: string | null
  zoom: number
  panX: number
  panY: number
  dragOver: boolean
  children?: ReactElement | ReactElement[]
  onZoom: (next: number) => void
  onPan: (x: number, y: number) => void
  onDrop: (plugin: string, x: number, y: number) => void
  onDragOverChange: (over: boolean) => void
  /** 点中画布空白（不是方块 / 占位块）：取消选中与预览 */
  onBackgroundClick?: () => void
}

/** 网格吸附：坐标取 16 的整数倍。坐标不落盘、不参与执行。 */
export function snap(v: number): number {
  return Math.round(v / METRICS.gridSnap) * METRICS.gridSnap
}

export function CanvasViewport(props: CanvasProps): ReactElement {
  return h(
    'div',
    {
      style: {
        position: 'relative',
        flex: 1,
        overflow: 'hidden',
        borderRadius: 'var(--dsw-radius-lg, 12px)',
        background: token.surfacePage,
        border: `${METRICS.stroke}px solid ${token.border}`
      },
      onDragOver: (ev: DragEvent) => { ev.preventDefault(); props.onDragOverChange(true) },
      onDragLeave: () => props.onDragOverChange(false),
      onDrop: (ev: DragEvent) => {
        ev.preventDefault()
        props.onDragOverChange(false)
        const plugin = ev.dataTransfer?.getData('text/plain')
        if (!plugin) return
        const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
        const x = snap((ev.clientX - rect.left - props.panX) / props.zoom - METRICS.blockWidth / 2)
        const y = snap((ev.clientY - rect.top - props.panY) / props.zoom - METRICS.blockHeight / 2)
        props.onDrop(plugin, Math.max(0, x), Math.max(0, y))
      },
      onClick: (ev: MouseEvent) => {
        if (ev.target === ev.currentTarget) props.onBackgroundClick?.()
      }
    },
    h(
      'div',
      {
        style: {
          position: 'absolute',
          left: 0,
          top: 0,
          // 缩放平移用 transform：不触发重排
          transform: `translate(${props.panX}px, ${props.panY}px) scale(${props.zoom})`,
          transformOrigin: '0 0'
        },
        onClick: (ev: MouseEvent) => {
          if (ev.target === ev.currentTarget) props.onBackgroundClick?.()
        }
      },
      props.children
    )
  )
}

/* ---------- 画布标注与缩放控件 ---------- */

/** 「位置不参与执行」：固定在画布右下角内 12px，不随缩放平移。 */
export function CanvasNote(): ReactElement {
  return h(
    'div',
    { style: { position: 'absolute', right: 12, bottom: 12, pointerEvents: 'none' } },
    h(Text, { size: 12, tone: 'secondary' }, '位置不参与执行')
  )
}

export function ZoomControls(props: {
  zoom: number
  onZoom: (next: number) => void
  onFit: () => void
}): ReactElement {
  const btn = (icon: IconName, label: string, onClick: () => void): ReactElement =>
    h(
      'button',
      {
        key: label,
        type: 'button',
        'aria-label': label,
        onClick,
        style: {
          width: METRICS.iconButton,
          height: METRICS.iconButton,
          padding: 0,
          border: 'none',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'transparent',
          color: token.textSecondary,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }
      },
      h(Icon, { name: icon, size: 16 })
    )
  return h(
    'div',
    {
      style: {
        position: 'absolute',
        right: 12 + 108,
        bottom: 12,
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: 2,
        borderRadius: 'var(--dsw-radius-md, 8px)',
        background: token.surfacePanel,
        border: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    btn('zoom-out', '缩小', () => props.onZoom(Math.max(0.5, props.zoom - 0.25))),
    h('span', { style: { minWidth: 40, textAlign: 'center', fontFamily: monoFont, fontSize: 11, color: token.textSecondary } },
      `${Math.round(props.zoom * 100)}%`),
    btn('zoom-in', '放大', () => props.onZoom(Math.min(3, props.zoom + 0.25))),
    btn('fit', '适应窗口', props.onFit)
  )
}
