import { createElement as h, useId } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, ellipsisStyle, middleEllipsis, monoFont, transitionStyle, type IconName } from './primitives.ts'
import { ELLIPSIS, METRICS, ROW_HEIGHT } from './metrics.ts'
import { groupColor, token } from './theme.ts'
import { Text, Tooltip } from './controls.ts'
import type { WorksetFieldDeclaration } from '../../workset/entries.ts'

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
  /** 插件声明的左侧分类；缺省回退 group 的显示名。 */
  category: string
  /** 同类内排序；越小越靠前。 */
  order: number
  /** 正式注册 / 自动发现。 */
  source: 'registered' | 'auto'
  tools: readonly string[]
  instances: readonly {
    id: string
    label: string
    environment?: string
    kind?: string
    sensitive?: boolean
    children?: readonly { id: string; label: string; kind?: string }[]
  }[]
  instanceArg?: string
  /** 插件自定义业务字段；工作集只按声明渲染。 */
  fields?: readonly WorksetFieldDeclaration[]
  /** 未注册 WorksetEntry → 未接入 */
  registered: boolean
  /** 是否由插件正式注册了目标清单（自动发现的行没有） */
  targetRegistered?: boolean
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
  /** 行高；缺省按桌面 / 移动常量（虚拟化与焦点恢复都依赖固定行高）。 */
  rowHeight?: number
  /** 搜索命中时展开的工具名列表 */
  matchedTools?: readonly string[]
  onToggle: (plugin: string) => void
  onDragStart?: (plugin: string) => void
  onDragEnd?: () => void
  /** 键盘焦点引用，供撤销后回焦 */
  rowRef?: (el: HTMLDivElement | null) => void
}

/**
 * 目录行：两行信息；状态收进名称行右端。
 *   - 第一行插件名（13/500；自动发现的命名空间是标识符，用 13/500 mono）；
 *   - 第二行事实（工具数 / 目标数），不承担状态；
 *   - 名称行右端只放「已加入 / 预览中 / 不可用」，对齐成一列，便于扫读；
 *   - 图标用 28px 内嵌底片承载，分组色图标落在 L2 上是已核实的允许面。
 */
export function CatalogRow(props: CatalogRowProps): ReactElement {
  const e = props.entry
  const height = props.rowHeight ?? (props.mobile ? ROW_HEIGHT.catalog.mobile : ROW_HEIGHT.catalog.desktop)
  const disabled = !e.registered || !e.available
  const descId = useId()
  const toolsId = useId()
  const color = disabled ? token.textSecondary : groupColor[e.group]
  const auto = e.source === 'auto'
  const showTools = props.matchedTools !== undefined && props.matchedTools.length > 0

  const facts: string[] = [`${e.tools.length} 个工具`]
  if (e.registered && e.available && e.instances.length > 0) facts.push(`${e.instances.length} 个目标`)
  const meta = facts.join(' · ')

  const state = !e.registered
    ? '未接入'
    : !e.available
      ? '不可用'
      : props.previewing
        ? '预览中'
        : props.joined
          ? '已加入'
          : ''
  const stateIcon: IconName | null = !e.registered || !e.available
    ? 'warning'
    : props.previewing
      ? 'eye'
      : props.joined
        ? 'check'
        : null
  const stateColor = disabled
    ? token.textSecondary
    : props.previewing
      ? token.textPrimary
      : color

  return h(
    'li',
    { role: 'listitem', style: { listStyle: 'none', minWidth: 0 } },
    h(
      'div',
      {
        ref: props.rowRef,
        role: 'button',
        // 未接入行保留 Tab 可达与 aria-disabled：读屏要能听到「未接入」，点击/拖拽是空操作
        tabIndex: 0,
        className: 'ws-cat-row',
        // aria-pressed 只表示「已加入」；预览是另一通道，用 data-previewing + 可见文案表达
        'aria-pressed': props.joined ? 'true' : 'false',
        'data-previewing': props.previewing ? 'true' : undefined,
        'data-disabled': disabled ? 'true' : undefined,
        'aria-disabled': disabled ? 'true' : undefined,
        // 只有真的展出了工具名才声明 aria-expanded，否则读屏会听到一个不存在的「已折叠」
        ...(showTools ? { 'aria-expanded': 'true', 'aria-controls': toolsId } : {}),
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
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          width: '100%',
          height,
          boxSizing: 'border-box',
          padding: '5px 8px',
          // 1 个和多个插件都按同一张 0.5px 卡片处理，窄栏也不退化成无边列表；
          // 宽栏只是把卡片排成 2–3 列，卡片本身不拉伸成横条。
          border: `${METRICS.stroke}px solid ${token.border}`,
          borderRadius: 'var(--ws-radius-md)',
          textAlign: 'left',
          cursor: disabled ? 'not-allowed' : 'pointer',
          // 密集控件用负 offset，让焦点环贴在行内
          outlineOffset: -2,
          ...transitionStyle
        }
      },
      // 图标底片：28px，L2 面；分组色图标只落在允许面上
      h('span', {
        'aria-hidden': 'true',
        style: {
          flex: 'none',
          width: 28,
          height: 28,
          borderRadius: 'var(--ws-radius-sm)',
          background: token.surfaceInset,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }
      }, h(Icon, { name: e.icon, size: 16, style: { color } })),
      h(
        'span',
        { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 } },
        h(
          'span',
          { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
          h(
            Tooltip,
            { text: e.displayName, style: { display: 'flex', minWidth: 0, flex: 1 } },
            h('span', { style: { ...ellipsisStyle, display: 'block' } },
              h(Text, {
                size: 13,
                weight: 500,
                mono: auto,
                lineHeight: 20,
                tone: disabled ? 'secondary' : 'primary'
              }, e.displayName))
          ),
          e.hasSensitiveParam === true
            ? h(Tooltip, { text: '参数中发现连接串' },
                h(Icon, { name: 'warning', size: 12, style: { color: token.stateWarn } }))
            : null,
          state !== ''
            ? h('span', { style: { display: 'flex', alignItems: 'center', gap: 4, flex: 'none', maxWidth: 76 } },
                stateIcon === null
                  ? null
                  : h(Icon, { name: stateIcon, size: 12, style: { color: stateColor } }),
                h(Text, {
                  size: 12,
                  weight: props.previewing ? 500 : 400,
                  lineHeight: 16,
                  tone: props.previewing ? 'primary' : 'secondary',
                  style: { ...ellipsisStyle }
                }, state))
            : (!props.mobile && !disabled
                ? h('span', { className: 'ws-cat-grip', style: { display: 'flex', flex: 'none', color: token.textSecondary } },
                    h(Icon, { name: 'grip', size: 16 }))
                : null)
        ),
        h(
          Tooltip,
          { text: meta, style: { display: 'flex', minWidth: 0 } },
          h('span', { id: descId, style: { ...ellipsisStyle, display: 'block' } },
            h(Text, { size: 12, tone: 'secondary', lineHeight: 16 }, meta))
        )
      )
    ),
    // 搜索命中：展开工具名列表
    showTools
      ? h(
          'ul',
          {
            id: toolsId,
            role: 'list',
            style: { listStyle: 'none', margin: 0, padding: '0 8px 6px 44px' }
          },
          (props.matchedTools ?? []).map(t =>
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

  const hasTargetList = e.targetRegistered !== false && e.instances.length > 0
  const missingTargetList = e.targetRegistered === false && e.plugin !== 'other'
  // 两行键值：目标（配置了什么）/ 工具（会注入多少）。标签固定在左列，异常态才改标「状态」。
  interface BlockFact { label: string; value: string; tip: string; strong: boolean; muted: boolean }
  const target: BlockFact = invalid
    ? { label: '状态', value: '目标失效 · 重选', tip: '目标失效，请重选目标', strong: true, muted: false }
    : unavailable
      ? { label: '状态', value: '插件不可用', tip: '插件已卸载或不可用', strong: true, muted: false }
      : props.instanceId !== null
        ? { label: '目标', value: props.instanceId, tip: props.instanceId, strong: false, muted: false }
        : missingTargetList
          ? {
              label: '目标',
              value: e.plugin === 'other' ? '未归类' : '未接入清单',
              tip: e.plugin === 'other' ? '未归类工具无目标清单' : '未接入目标清单',
              strong: false,
              muted: true
            }
          : hasTargetList
            ? {
                label: '目标',
                value: `未选 · ${e.instances.length} 个可选`,
                tip: `未选目标 · ${e.instances.length} 个可选`,
                strong: true,
                muted: false
              }
            : { label: '目标', value: '无需目标', tip: '本插件无目标', strong: false, muted: true }
  const tool: BlockFact = unavailable
    ? { label: '工具', value: '—', tip: '插件不可用，工具不可执行', strong: false, muted: true }
    : { label: '工具', value: `${e.tools.length} 个`, tip: `${e.tools.length} 个工具`, strong: false, muted: true }
  const factRow = (fact: BlockFact, extra?: ReactElement): ReactElement =>
    h(
      'div',
      { style: { display: 'flex', alignItems: 'baseline', gap: 6, height: 16, minWidth: 0 } },
      h('span', {
        style: { width: 24, flex: 'none', fontSize: 12, lineHeight: '16px', color: token.textSecondary }
      }, fact.label),
      h(
        Tooltip,
        { text: fact.tip, style: { flex: 1, minWidth: 0 } },
        h('span', { style: { ...ellipsisStyle, display: 'block' } },
          h(Text, {
            size: 12,
            weight: fact.strong ? 500 : 400,
            tone: fact.muted ? 'secondary' : 'primary',
            lineHeight: 16
          }, fact.value))
      ),
      extra ?? null
    )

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
        className: 'ws-block',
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
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          borderRadius: 'var(--ws-radius-md)',
          background: token.surfacePanel,
          border: `${borderWidth}px ${unavailable ? 'dashed' : 'solid'} ${borderColor}`,
          opacity: props.dragging === true ? 0.5 : 1,
          cursor: 'pointer',
          outlineOffset: 2,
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
        { style: { display: 'flex', alignItems: 'center', gap: 8, height: 20 } },
        h(Icon, { name: e.icon, size: 16, style: { color } }),
        h(
          Tooltip,
          { text: e.displayName },
          h('span', { style: { ...ellipsisStyle, maxWidth: ELLIPSIS.blockNamePx } },
            h(Text, { size: 13, weight: 500, lineHeight: 20, tone: unavailable ? 'secondary' : 'primary' }, e.displayName))
        )
      ),
      h(
        'div',
        {
          id: descId,
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            // 元信息收进一块内嵌面板：标题 → 目标/工具两级层次，边界一眼可读
            margin: '0 -4px',
            padding: 4,
            boxSizing: 'border-box',
            minHeight: 44,
            borderRadius: 'var(--dsw-radius-md, 8px)',
            // 元信息底板：5% 前景色叠加，浅色略沉、深色略提，两主题都能看出「标题 / 目标·工具」两级
            background: `color-mix(in srgb, ${token.textPrimary} 5%, transparent)`
          }
        },
        factRow(target),
        factRow(tool,
          props.hintIneffective === true
            ? h(Tooltip, { text: '提示未生效' },
                h(Icon, { name: 'warning', size: 12, style: { color: token.stateWarn } }))
            : undefined)
      )
    ),
    // × 是兄弟 <button>，不嵌在 role=button 内
    h(
      'button',
      {
        ref: props.removeRef,
        type: 'button',
        'aria-label': `移除 ${e.displayName}`,
        className: 'ws-block-remove',
        onClick: (ev: MouseEvent) => { ev.stopPropagation(); props.onRemove(e.plugin) },
        style: {
          position: 'absolute',
          right: 6,
          // 与标题行（y=12，高 20）同轴：20px 按钮居中对齐标题中线，不再悬在圆角上
          top: 10,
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
        borderRadius: 'var(--ws-radius-md)',
        // 底 transparent：保持「空」，不用 inset 底
        background: 'transparent',
        border: `${METRICS.strokeStrong}px dashed ${props.dragOver ? token.textPrimary : token.border}`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        color: token.textSecondary,
        ...transitionStyle
      }
    },
    h(Icon, { name: 'plus', size: 14 }),
    h(Text, { size: 12, tone: 'secondary' }, '拖入插件')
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
        borderRadius: 'var(--ws-radius-md)',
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

/** 「位置不参与执行」不再常驻文字：收进右下角 ? 图标，悬停 / 聚焦才展开，画布少一句常驻说明。 */
export function CanvasNote(): ReactElement {
  return h(
    Tooltip,
    { text: '位置不参与执行', align: 'right', style: { position: 'absolute', right: 12, bottom: 12 } },
    h(
      'span',
      {
        role: 'note',
        tabIndex: 0,
        'aria-label': '位置不参与执行',
        className: 'ws-canvas-help',
        style: {
          width: 20,
          height: 20,
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '50%',
          border: `0.5px solid ${token.border}`,
          color: token.textSecondary,
          fontSize: 12,
          fontWeight: 500,
          lineHeight: 1,
          cursor: 'help',
          userSelect: 'none',
          ...transitionStyle
        }
      },
      '?'
    )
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
        left: 12,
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
