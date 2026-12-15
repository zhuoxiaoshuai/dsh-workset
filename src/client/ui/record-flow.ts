import { createElement as h, memo } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, ellipsisStyle, middleEllipsis, monoFont, tabularStyle, transitionStyle, type IconName } from './primitives.ts'
import { ELLIPSIS, METRICS, ROW_HEIGHT } from './metrics.ts'
import { derived, groupColor, token } from './theme.ts'
import { Text, Tooltip } from './controls.ts'
import type { PluginGroup } from './plan-canvas.ts'

/**
 * 执行记录页 · 流程视图与调用胶囊。
 *
 * 异常不外溢（Phase 1 原则 4）：失败只染步内胶囊与该步骤框，主干箭头恒中性。
 * 「失败」与「被拦下」四通道同时不同：填充 / 描边 / 图标 / 文案。
 */

export type CallStatus = 'success' | 'failed' | 'blocked' | 'running' | 'interrupted' | 'unlogged'
export type StepStatus = 'done' | 'running' | 'has-failed' | 'has-blocked' | 'interrupted'

export interface CallRecord {
  seq: number
  callId: string
  plugin: string
  pluginDisplayName: string
  pluginGroup: PluginGroup
  pluginIcon: IconName
  tool: string
  status: CallStatus
  /** 开始时间（ms，相对本轮起点）。中断/未落盘时为 null */
  startedAt: number | null
  /** 耗时（ms）。进行中/中断/未落盘时为 null —— 不虚构结束时间 */
  durationMs: number | null
  /** 被拦下时的错误码 */
  blockCode?: string
  /** 桥接调用经 ctx.tools.execute 不带 log → 未落盘 */
  unlogged?: boolean
}

export interface StepRecord {
  index: number
  status: StepStatus
  startedAt: number | null
  durationMs: number | null
  calls: readonly CallRecord[]
  /** 上一步进入的结果条数标注 */
  edgeLabel?: { text: string; failed: boolean }
}

/* ---------- 调用胶囊 ---------- */

export interface CallPillProps {
  call: CallRecord
  selected: boolean
  mobile: boolean
  onSelect: (seq: number) => void
  pillRef?: (el: HTMLButtonElement | null) => void
}

/**
 * 调用胶囊同时落在步骤框的点击区域里。步骤框的 onClick 会清空 selectedSeq，
 * 所以调用选择必须阻止冒泡，否则永远只能看到「本步结果」。
 */
export function selectCallFromPill(
  event: { stopPropagation(): void },
  onSelect: (seq: number) => void,
  seq: number
): void {
  event.stopPropagation()
  onSelect(seq)
}

export function CallPill(props: CallPillProps): ReactElement {
  const c = props.call
  const height = props.mobile ? ROW_HEIGHT.pill.mobile : ROW_HEIGHT.pill.desktop
  const status = c.status

  // 底：失败实心 / 被拦下与中断与未落盘空心 / 其余 inset
  let background: string = token.surfaceInset
  let borderColor: string = token.border
  let borderWidth: number = METRICS.stroke
  let borderStyle: 'solid' | 'dashed' = 'solid'

  if (status === 'failed') {
    background = derived.failFill
    borderColor = token.stateError
  } else if (status === 'blocked') {
    background = 'transparent'
    borderColor = token.textPrimary
    borderWidth = METRICS.strokeStrong
  } else if (status === 'interrupted') {
    background = 'transparent'
    borderColor = token.border
    borderStyle = 'dashed'
  } else if (status === 'unlogged') {
    background = 'transparent'
    borderColor = token.border
    borderStyle = 'dashed'
  }
  if (props.selected && status !== 'blocked') {
    borderColor = token.textPrimary
    borderWidth = METRICS.strokeStrong
  }

  const statusText =
    status === 'failed' ? '失败'
    : status === 'blocked' ? '被拦下'
    : status === 'running' ? '进行中'
    : status === 'interrupted' ? '中断'
    : status === 'unlogged' ? '未落盘'
    : null

  const statusIcon: IconName | null =
    status === 'failed' ? 'cross'
    : status === 'blocked' ? 'blocked'
    : status === 'interrupted' ? 'open-end'
    : null

  const descId = `ws-pill-${c.seq}-desc`

  return h(
    'button',
    {
      ref: props.pillRef,
      type: 'button',
      'aria-current': props.selected ? 'true' : undefined,
      'aria-describedby': descId,
      // 调用条位于步骤框的点击区域内；不拦截冒泡会被步骤级选择覆盖成「本步结果」。
      onClick: (event: { stopPropagation(): void }) => selectCallFromPill(event, props.onSelect, c.seq),
      style: {
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        width: METRICS.pillWidth,
        height,
        padding: '0 8px',
        boxSizing: 'border-box',
        borderRadius: 'var(--dsw-radius-md, 8px)',
        background,
        border: `${borderWidth}px ${borderStyle} ${borderColor}`,
        // 中断：右边框不画（开口）
        borderRight: status === 'interrupted' ? 'none' : undefined,
        borderTopRightRadius: status === 'interrupted' ? 0 : undefined,
        borderBottomRightRadius: status === 'interrupted' ? 0 : undefined,
        cursor: 'pointer',
        textAlign: 'left',
        ...transitionStyle
      }
    },
    h('span', {
      'aria-hidden': 'true',
      style: { position: 'absolute', left: 0, top: (height - 16) / 2, width: 2, height: 16, background: groupColor[c.pluginGroup] }
    }),
    h(
      Tooltip,
      { text: c.tool },
      h('span', { style: { ...ellipsisStyle, flex: 1, fontFamily: monoFont, fontSize: 12 } },
        h(Text, { size: 12, mono: true }, middleEllipsis(c.tool, ELLIPSIS.monoHead, ELLIPSIS.monoTail)))
    ),
    h(
      'span',
      { id: descId, style: { display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none' } },
      statusIcon ? h(Icon, { name: statusIcon, size: 12, style: { color: status === 'failed' ? token.stateError : token.textPrimary } }) : null,
      status === 'running' ? h('span', { 'aria-hidden': 'true', style: { width: 8, height: 8, borderRadius: 4, background: token.stateBusiness } }) : null,
      statusText
        ? h(Text, { size: 12, weight: 500 }, statusText)
        : c.durationMs !== null
          ? h(Text, { size: 11, mono: true, tone: 'secondary', tabular: true }, `${(c.durationMs / 1000).toFixed(1)}s`)
          : null
    )
  )
}

/* ---------- 步骤框 ---------- */

export interface StepNodeProps {
  step: StepRecord
  selected: boolean
  selectedCallSeq: number | null
  mobile: boolean
  expanded: boolean
  /** 纵向流程里铺满可用宽度；横向流程保持固定宽度以便并排。 */
  fill?: boolean
  onSelect: (index: number) => void
  onSelectCall: (seq: number) => void
  onToggleExpand: (index: number) => void
  nodeRef?: (el: HTMLDivElement | null) => void
}

function StepNodeView(props: StepNodeProps): ReactElement {
  const s = props.step
  const visible = s.calls.slice(0, METRICS.maxVisiblePills)
  const hidden = s.calls.length - visible.length
  const pillH = props.mobile ? ROW_HEIGHT.pill.mobile : ROW_HEIGHT.pill.desktop
  const bodyHeight = 12 + Math.min(visible.length, METRICS.maxVisiblePills) * pillH + Math.max(0, Math.min(visible.length, METRICS.maxVisiblePills) - 1) * METRICS.pillGap + (hidden > 0 ? pillH : 0) + 12

  let borderColor = token.border
  let borderWidth: number = METRICS.stroke
  let borderStyle: 'solid' | 'dashed' = 'solid'
  if (s.status === 'has-failed') { borderColor = token.stateError; borderWidth = METRICS.strokeStrong }
  else if (s.status === 'interrupted') { borderStyle = 'dashed' }
  if (props.selected) { borderColor = token.textPrimary; borderWidth = METRICS.strokeStrong; borderStyle = 'solid' }

  const statusNode = ((): ReactElement => {
    if (s.status === 'running') {
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
        h('span', { 'aria-hidden': 'true', style: { width: 8, height: 8, borderRadius: 4, background: token.stateBusiness } }),
        h(Text, { size: 12, weight: 500 }, '进行中'))
    }
    if (s.status === 'has-failed') {
      const n = s.calls.filter(c => c.status === 'failed').length
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
        h(Icon, { name: 'cross', size: 12, style: { color: token.stateError } }),
        h(Text, { size: 13, weight: 500 }, `${n} 失败`))
    }
    if (s.status === 'has-blocked') {
      const n = s.calls.filter(c => c.status === 'blocked').length
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
        h(Icon, { name: 'blocked', size: 12, style: { color: token.textPrimary } }),
        h(Text, { size: 13, weight: 500 }, `${n} 被拦下`))
    }
    if (s.status === 'interrupted') {
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
        h(Icon, { name: 'open-end', size: 12, style: { color: token.textSecondary } }),
        h(Text, { size: 13, weight: 500 }, '中断'))
    }
    // 已完成无失败：显示耗时
    return h(Text, { size: 12, mono: true, tone: 'secondary', tabular: true },
      s.durationMs !== null ? `${(s.durationMs / 1000).toFixed(1)}s` : '—')
  })()

  const statusDescId = `ws-step-${s.index}-status`

  return h(
    'li',
    { role: 'listitem', style: { listStyle: 'none', flex: 'none' } },
    h(
      'div',
      {
        ref: props.nodeRef,
        role: 'button',
        tabIndex: 0,
        'aria-current': props.selected ? 'true' : undefined,
        'aria-expanded': props.expanded ? 'true' : 'false',
        'aria-describedby': statusDescId,
        onClick: () => props.onSelect(s.index),
        onKeyDown: (ev: KeyboardEvent) => {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); props.onSelect(s.index) }
        },
        style: {
          width: props.fill ? '100%' : (props.expanded ? METRICS.stepWidthExpanded : METRICS.stepWidth),
          maxWidth: props.fill ? 560 : undefined,
          boxSizing: 'border-box',
          borderRadius: 'var(--dsw-radius-lg, 12px)',
          background: token.surfacePanel,
          border: `${borderWidth}px ${borderStyle} ${borderColor}`,
          cursor: 'pointer',
          ...transitionStyle
        }
      },
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            height: METRICS.stepHeaderHeight,
            padding: '0 12px',
            // 选中：头部底色变（描边之外的第二通道）
            background: props.selected ? token.surfaceInset : 'transparent',
            borderBottom: `${METRICS.stroke}px solid ${token.border}`
          }
        },
        h('span', { style: { flex: 1 } }, h(Text, { size: 13, weight: 500 }, `第 ${s.index} 步`)),
        h('span', { id: statusDescId }, statusNode)
      ),
      h(
        'div',
        { style: { padding: 12, display: 'flex', flexDirection: 'column', gap: METRICS.pillGap, minHeight: bodyHeight - 24 } },
        visible.map(c =>
          h(CallPill, {
            key: c.seq,
            call: c,
            selected: props.selectedCallSeq === c.seq,
            mobile: props.mobile,
            onSelect: props.onSelectCall
          })
        ),
        hidden > 0
          ? h('div', { style: { height: pillH, display: 'flex', alignItems: 'center', justifyContent: 'center' } },
              h(Text, { size: 12, tone: 'secondary' }, `+${hidden} 个调用`))
          : null
      )
    ),
    // 「展开甘特」是兄弟 button，不嵌在 role=button 内
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'flex-end', marginTop: 4 } },
      h(
        'button',
        {
          type: 'button',
          'aria-expanded': props.expanded ? 'true' : 'false',
          onClick: () => props.onToggleExpand(s.index),
          style: {
            height: 24,
            padding: '0 6px',
            border: 'none',
            borderRadius: 'var(--dsw-radius-md, 8px)',
            background: 'transparent',
            color: token.textPrimary,
            fontSize: 13,
            fontWeight: METRICS.weightMedium,
            cursor: 'pointer'
          }
        },
        props.expanded ? '收起甘特' : '展开甘特'
      )
    )
  )
}

/**
 * 步骤框按引用比对：增量刷新时没被改动的步骤保持同一个 record 对象，直接跳过重渲染。
 * 回调（onSelect / onSelectCall / onToggleExpand / nodeRef）只写 ref 与选中态，
 * 每次渲染换新引用是正常的，比对时忽略它们，否则 memo 永远不会命中。
 */
export const StepNode = memo(StepNodeView, (prev, next) =>
  prev.step === next.step
  && prev.selected === next.selected
  && prev.selectedCallSeq === next.selectedCallSeq
  && prev.mobile === next.mobile
  && prev.expanded === next.expanded
  && prev.fill === next.fill
)

/* ---------- 箭头与条数标注 ---------- */

/**
 * 箭头：SVG 实线 1px + 6×6 实心三角，颜色 textSecondary。
 * 硬规则：箭头永不被结果染色。
 * 箭头 aria-hidden，但条数标注文本必须同时出现在步骤框的 aria-describedby 中，
 * 否则读屏用户丢失「2 条失败结果」。
 */
export function Edge(props: { label?: { text: string; failed: boolean }; length: number; orientation?: 'horizontal' | 'vertical' }): ReactElement {
  if (props.orientation === 'vertical') {
    return h(
      'div',
      {
        role: 'presentation',
        'aria-hidden': 'true',
        style: { display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0 2px 24px' }
      },
      h(
        'svg',
        { width: 16, height: 28, viewBox: '0 0 16 28', style: { display: 'block', flex: 'none' } },
        h('line', { x1: 8, y1: 0, x2: 8, y2: 22, stroke: token.textSecondary, strokeWidth: 1 }),
        h('polygon', { points: '8,28 5,22 11,22', fill: token.textSecondary })
      ),
      props.label
        ? h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
            props.label.failed ? h(Icon, { name: 'cross', size: 12, style: { color: token.stateError } }) : null,
            h(Text, { size: 12, weight: props.label.failed ? 500 : 400, tone: props.label.failed ? 'primary' : 'secondary' }, props.label.text))
        : null
    )
  }
  const L = props.length
  const mid = L / 2
  return h(
    'div',
    {
      role: 'presentation',
      'aria-hidden': 'true',
      style: { position: 'relative', width: L, flex: 'none', alignSelf: 'center' }
    },
    h(
      'svg',
      { width: L, height: 12, viewBox: `0 0 ${L} 12`, style: { display: 'block', overflow: 'visible' } },
      h('line', {
        x1: 0,
        y1: 6,
        x2: L - METRICS.edgeHead,
        y2: 6,
        stroke: token.textSecondary,
        strokeWidth: 1,
        // 缩放时线宽恒定
        vectorEffect: 'non-scaling-stroke'
      }),
      h('polygon', {
        points: `${L},6 ${L - METRICS.edgeHead},${6 - METRICS.edgeHead / 2} ${L - METRICS.edgeHead},${6 + METRICS.edgeHead / 2}`,
        fill: token.textSecondary
      })
    ),
    props.label
      ? h(
          'div',
          {
            style: {
              position: 'absolute',
              bottom: '100%',
              left: 0,
              right: 0,
              marginBottom: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              whiteSpace: 'nowrap'
            }
          },
          props.label.failed ? h(Icon, { name: 'cross', size: 12, style: { color: token.stateError } }) : null,
          h(Text, { size: 12, weight: props.label.failed ? 500 : 400, tone: props.label.failed ? 'primary' : 'secondary' }, props.label.text)
        )
      : null,
    // 占位：让箭头与框垂直中线对齐
    void mid
  )
}

/* ---------- 折叠行 ---------- */

/** 折叠条件严格为「已完成且无失败」。含失败/被拦下/中断的步骤永不折叠。 */
export function canCollapse(step: StepRecord): boolean {
  return step.status === 'done'
}

export function CollapsedRowView(props: {
  step: StepRecord
  expanded: boolean
  mobile: boolean
  onToggle: (index: number) => void
}): ReactElement {
  const s = props.step
  const height = props.mobile ? ROW_HEIGHT.collapsed.mobile : ROW_HEIGHT.collapsed.desktop
  return h(
    'button',
    {
      type: 'button',
      'aria-expanded': props.expanded ? 'true' : 'false',
      'aria-controls': `ws-collapsed-${s.index}`,
      onClick: () => props.onToggle(s.index),
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        width: '100%',
        height,
        padding: '0 12px',
        borderRadius: 'var(--dsw-radius-md, 8px)',
        background: props.expanded ? token.surfacePanel : token.surfaceInset,
        border: `${METRICS.stroke}px solid ${token.border}`,
        cursor: 'pointer',
        textAlign: 'left',
        ...transitionStyle
      }
    },
    h(Text, { size: 13, weight: 500 }, `第 ${s.index} 步`),
    h('span', { style: { flex: 1, ...ellipsisStyle } },
      h(Text, { size: 13, tone: 'secondary' }, ` · ${s.calls.length} 次调用 · 已完成`)),
    h(Icon, {
      name: 'chevron',
      size: 16,
      style: { color: token.textSecondary, transform: props.expanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'none' }
    })
  )
}

/** 折叠行同步骤框：step 引用没变就跳过重渲染。 */
export const CollapsedRow = memo(CollapsedRowView, (prev, next) =>
  prev.step === next.step
  && prev.expanded === next.expanded
  && prev.mobile === next.mobile
)

/* ---------- 超 8 步提示 ---------- */

export function TooManyStepsHint(props: { onSwitch: () => void }): ReactElement {
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 } },
    h(Text, { size: 12, tone: 'secondary' }, '已超过 8 步，切时序更合适'),
    h(
      'button',
      {
        type: 'button',
        onClick: props.onSwitch,
        style: {
          height: 24,
          padding: '0 6px',
          border: 'none',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'transparent',
          color: token.textPrimary,
          fontSize: 13,
          fontWeight: METRICS.weightMedium,
          cursor: 'pointer'
        }
      },
      '切到时序'
    )
  )
}
