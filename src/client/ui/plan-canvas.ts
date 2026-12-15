import { createElement as h, useId } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, ellipsisStyle, middleEllipsis, monoFont, transitionStyle, type IconName } from './primitives.ts'
import { ELLIPSIS, METRICS, ROW_HEIGHT } from './metrics.ts'
import { groupColor, token } from './theme.ts'
import { Text, Tooltip } from './controls.ts'
import type { WorksetFieldDeclaration, WorksetFieldGroup } from '../../workset/entries.ts'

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
  availableTools?: readonly string[] | null
  /** 插件自定义业务字段；工作集只按声明渲染。 */
  fields?: readonly WorksetFieldDeclaration[]
  /** 字段分组卡片（只影响排版）。 */
  groups?: readonly WorksetFieldGroup[]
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
 * 目录行：图标底片 + 两行文字 + 一列状态。
 *   - 名称 13/500（自动发现的命名空间是标识符，12/500 mono）；事实 12/400 secondary；
 *   - 「已加入」不再重复写 6 行文字，改成行尾一个分组色对勾（形状 + 颜色双通道），
 *     名称行因此多出约 40px 给插件名；
 *   - 「预览中 / 未接入 / 不可用」是例外态，仍给文字，右端对齐成一列；
 *   - 拖拽把手只在 hover / 键盘聚焦时浮现：常显会把整栏读成一排按钮；
 *   - 行本身不带描边，hover 底由 `.ws-cat-row` 在主题里统一给。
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
  const meta = `${e.tools.length} 个工具`
  const previewing = props.previewing && !disabled
  const joined = props.joined && !disabled

  // 例外态才写文字；正常态（可加入 / 已加入）只留徽标与把手
  const state = !e.registered ? '未接入' : !e.available ? '不可用' : previewing ? '预览中' : ''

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
        'data-previewing': previewing ? 'true' : undefined,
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
          padding: '8px',
          borderRadius: 'var(--ws-radius-sm)',
          textAlign: 'left',
          cursor: disabled ? 'not-allowed' : 'pointer',
          // 密集控件用负 offset，让焦点环贴在行内
          outlineOffset: -2,
          ...transitionStyle
        }
      },
      // 图标底片 28：白底 + 0.5px 描边。比 L2 灰片更干净——L2 与 hover 底同档，
      // 悬停时底片会整块「消失」；白底片在两种主题下都和 hover 底拉开一层。
      h('span', {
        'aria-hidden': 'true',
        style: {
          flex: 'none',
          width: 28,
          height: 28,
          boxSizing: 'border-box',
          borderRadius: 'var(--ws-radius-sm)',
          background: token.surfacePage,
          boxShadow: `inset 0 0 0 ${METRICS.stroke}px ${token.border}`,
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
          { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
          h(
            Tooltip,
            { text: e.displayName, style: { display: 'flex', minWidth: 0 } },
            h('span', { style: { ...ellipsisStyle, display: 'block' } },
              h(Text, {
                size: auto ? 12 : 13,
                weight: 500,
                mono: auto,
                lineHeight: 18,
                tone: disabled ? 'secondary' : 'primary'
              }, e.displayName))
          ),
          e.hasSensitiveParam === true
            ? h(Tooltip, { text: '参数中发现连接串' },
                h(Icon, { name: 'warning', size: 12, style: { color: token.stateWarn } }))
            : null
        ),
        h(
          Tooltip,
          { text: meta, style: { display: 'flex', minWidth: 0 } },
          h('span', { id: descId, style: { ...ellipsisStyle, display: 'block' } },
            h(Text, { size: 12, tone: 'secondary', lineHeight: 16 }, meta))
        )
      ),
      // 状态列：宽度恒为 16，换行不跳；文字态可以吃掉更多宽度
      h(
        'span',
        {
          style: {
            flex: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            minWidth: 16,
            color: token.textSecondary
          }
        },
        state !== ''
          ? h(Text, {
              size: 12,
              weight: previewing ? 500 : 400,
              lineHeight: 16,
              tone: previewing ? 'primary' : 'secondary',
              style: { ...ellipsisStyle, maxWidth: 76 }
            }, state)
          : joined
            // 「已加入」只用分组色对勾：形状 + 颜色双通道，不占名称宽度
            ? h(Tooltip, { text: '已加入', style: { display: 'flex' } },
                h(Icon, { name: 'check', size: 14, style: { color } }))
            : props.mobile || disabled
              ? null
              : h('span', { className: 'ws-cat-grip', style: { display: 'flex' } },
                  h(Icon, { name: 'grip', size: 16 }))
      )
    ),
    // 搜索命中：展开工具名列表
    showTools
      ? h(
          'ul',
          {
            id: toolsId,
            role: 'list',
            style: { listStyle: 'none', margin: 0, padding: '0 8px 6px 46px' }
          },
          (props.matchedTools ?? []).map(t =>
            h('li', { key: t, role: 'listitem', style: { height: 18 } },
              h(Text, { size: 12, mono: true, tone: 'secondary' }, t))
          )
        )
      : null
  )
}

/* ---------- 画布方块 ---------- */

export type BlockState = 'normal' | 'plugin-unavailable'

export interface CanvasBlockProps {
  entry: CatalogEntry
  x: number
  y: number
  selected: boolean
  state: BlockState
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
  const unavailable = props.state === 'plugin-unavailable'
  const color = unavailable ? token.textSecondary : groupColor[e.group]
  const descId = `ws-blk-${e.plugin}-desc`

  /**
   * 事实区只讲一件事：会注入多少工具。
   * 拆成「数字（15/500 tabular）+ 单位（12/400 secondary）」两级，一眼先读到数量，
   * 单位只做注释——比「标签列 + 值」省 6px 宽度，也让方块不再像一张表单。
   */
  const fact = unavailable
    ? h(Text, { size: 12, weight: 500, lineHeight: 16 }, '插件不可用')
    : h(
        'span',
        { style: { display: 'flex', alignItems: 'baseline', gap: 2, minWidth: 0 } },
        h(Text, { size: 15, weight: 500, lineHeight: 16, tabular: true }, `${e.tools.length} 个`),
        h(Text, { size: 12, lineHeight: 16, tone: 'secondary' }, '工具')
      )

  return h(
    'li',
    {
      role: 'listitem',
      className: 'ws-block-item',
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
        // 选中：1px 主色描边 + aria-current（描边对比度不足，必须有第二通道）
        'aria-current': props.selected ? 'true' : undefined,
        'aria-describedby': descId,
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
          // 未选中 0.5px hairline，选中升到 1px 主色：全页唯一的「加粗描边」就是选中
          border: `${props.selected ? METRICS.strokeStrong : METRICS.stroke}px ${unavailable ? 'dashed' : 'solid'} ${props.selected ? token.textPrimary : token.border}`,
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
      // 上：身份（图标 + 名称）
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
      // 下：事实（0.5px 通栏细分隔线划开两级，替掉原来那块「灰底表单」）
      h(
        'div',
        {
          id: descId,
          style: {
            display: 'flex',
            alignItems: 'baseline',
            gap: 4,
            minWidth: 0,
            paddingTop: 6,
            borderTop: `${METRICS.stroke}px solid ${token.border}`
          }
        },
        h(
          Tooltip,
          { text: unavailable ? '插件已卸载或不可用' : `${e.tools.length} 个工具`, style: { minWidth: 0 } },
          fact
        ),
        props.hintIneffective === true
          ? h(Tooltip, {
              text: '提示未生效',
              style: { marginLeft: 'auto', alignSelf: 'center', display: 'flex' }
            }, h(Icon, { name: 'warning', size: 12, style: { color: token.stateWarn } }))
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
          justifyContent: 'center',
          ...transitionStyle
        }
      },
      h(Icon, { name: 'cross', size: 12 })
    )
  )
}

/* ---------- 占位块 ---------- */

/**
 * 画布上恒有且仅有 1 个。不可聚焦、不可拖动、不可点击。
 *
 * 视觉：虚线框里放一枚 24px 圆角「+」底片 + 12px 文案，读起来像一个待填的槽位，
 * 而不是一个被禁用的按钮。拖拽经过时只换三处颜色（框 / 底片 / 文案），不动尺寸、不位移。
 */
export function PlaceholderBlock(props: { x: number; y: number; dragOver: boolean }): ReactElement {
  const over = props.dragOver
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
        // 底 transparent：保持「空」；只有拖拽经过时才浅填一层，明确落到这里
        background: over ? token.surfaceInset : 'transparent',
        border: `${METRICS.strokeStrong}px dashed ${over ? token.textPrimary : token.border}`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        ...transitionStyle
      }
    },
    h('span', {
      'aria-hidden': 'true',
      style: {
        width: 24,
        height: 24,
        boxSizing: 'border-box',
        borderRadius: 'var(--ws-radius-sm)',
        background: over ? token.surfaceControl : token.surfaceInset,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...transitionStyle
      }
    }, h(Icon, { name: 'plus', size: 14, style: { color: over ? token.textPrimary : token.textSecondary } })),
    h(Text, { size: 12, tone: over ? 'primary' : 'secondary' }, '拖入插件')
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
        className: 'ws-zoom-btn',
        onClick,
        style: {
          width: 24,
          height: 24,
          padding: 0,
          border: 'none',
          borderRadius: 6,
          background: 'transparent',
          color: token.textSecondary,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          ...transitionStyle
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
        gap: 2,
        padding: 2,
        borderRadius: 'var(--ws-radius-sm)',
        background: token.surfacePanel,
        border: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    btn('zoom-out', '缩小', () => props.onZoom(Math.max(0.5, props.zoom - 0.25))),
    h('span', {
      style: {
        minWidth: 38,
        textAlign: 'center',
        fontFamily: monoFont,
        fontSize: 11,
        fontVariantNumeric: 'tabular-nums',
        color: token.textSecondary,
        userSelect: 'none'
      }
    }, `${Math.round(props.zoom * 100)}%`),
    btn('zoom-in', '放大', () => props.onZoom(Math.min(3, props.zoom + 0.25))),
    btn('fit', '适应窗口', props.onFit)
  )
}
