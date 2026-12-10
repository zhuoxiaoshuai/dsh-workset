import { createElement as h } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, ellipsisStyle, middleEllipsis, monoFont, tabularStyle, transitionStyle, type IconName } from './primitives.ts'
import { ELLIPSIS, METRICS, ROW_HEIGHT } from './metrics.ts'
import { derived, groupColor, token } from './theme.ts'
import { Text, Tooltip } from './controls.ts'
import type { CallRecord } from './record-flow.ts'
import type { PluginGroup } from './plan-canvas.ts'

/**
 * 执行记录页 · 时序视图（泳道 + 顺序甘特）。
 *
 * 定位方式：绝对定位 + transform: translateX()，块宽由时间换算，最小 4px。
 * 不画全宽网格：纵向参考只有泳道行间的行分隔线。
 * 泳道行数 = 本次调用数，一行一个块；同插件也分行，不按插件合并。
 */

export interface LaneRow {
  /** 行唯一键：默认按插件一行；P2 改为一调用一行时用 plugin:seq 区分同插件。 */
  id?: string
  plugin: string
  displayName: string
  group: PluginGroup
  icon: IconName
  calls: readonly CallRecord[]
}

export interface ApprovalSpan {
  startMs: number
  endMs: number | null
  state: 'waiting' | 'approved' | 'denied'
  callSeq: number
}

/** pxPerMs：由缩放决定。1s = pxPerMs*1000。 */
export function xOf(ms: number, pxPerMs: number): number {
  return ms * pxPerMs
}

export function widthOf(durationMs: number, pxPerMs: number): number {
  return Math.max(METRICS.laneBlockMinWidth, durationMs * pxPerMs)
}

/* ---------- 时间轴刻度 ---------- */

/**
 * 高 28px，sticky 于画布区顶部。
 * 主刻度每 5s（线高 6px + 11px mono 标签），次刻度每 1s（线高 3px，无数字）。
 * 基线只在刻度范围内，不全宽。
 * 标签字号始终 11px，不随缩放变化。
 */
export function TimeAxis(props: {
  totalMs: number
  pxPerMs: number
  scrollLeft: number
  viewportWidth: number
}): ReactElement {
  const { totalMs, pxPerMs } = props
  const majorMs = METRICS.majorTickSeconds * 1000
  const minorMs = METRICS.minorTickSeconds * 1000
  const ticks: ReactElement[] = []

  // 只渲染视口附近的刻度
  const startMs = Math.max(0, Math.floor((props.scrollLeft - 100) / pxPerMs / minorMs) * minorMs)
  const endMs = Math.min(totalMs, props.scrollLeft + props.viewportWidth + 100)

  for (let t = startMs; t <= endMs; t += minorMs) {
    const isMajor = t % majorMs === 0
    const x = xOf(t, pxPerMs) - props.scrollLeft
    ticks.push(
      h('div', {
        key: t,
        'aria-hidden': 'true',
        style: {
          position: 'absolute',
          left: x,
          bottom: 0,
          width: METRICS.stroke,
          height: isMajor ? 6 : 3,
          background: isMajor ? token.textSecondary : token.border
        }
      })
    )
    if (isMajor) {
      ticks.push(
        h(
          'div',
          {
            key: `l${t}`,
            role: 'columnheader',
            'aria-label': `${t / 1000} 秒`,
            style: {
              position: 'absolute',
              left: x + 4,
              bottom: 0,
              fontFamily: monoFont,
              fontSize: 11,
              lineHeight: '16px',
              color: token.textSecondary,
              ...tabularStyle
            }
          },
          `${t / 1000}s`
        )
      )
    }
  }

  return h(
    'div',
    {
      role: 'row',
      style: {
        position: 'relative',
        height: METRICS.timeAxisHeight,
        overflow: 'hidden',
        borderBottom: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    ticks
  )
}

/* ---------- 泳道块 ---------- */

export interface LaneBlockProps {
  call: CallRecord
  x: number
  w: number
  mobile: boolean
  selected: boolean
  onSelect: (seq: number) => void
}

export function LaneBlock(props: LaneBlockProps): ReactElement {
  const c = props.call
  const blockH = props.mobile ? METRICS.laneBlockHeightMobile : METRICS.laneBlockHeight
  const rowH = props.mobile ? ROW_HEIGHT.lane.mobile : ROW_HEIGHT.lane.desktop
  const top = (rowH - blockH) / 2
  const status = c.status

  let background: string = derived.blockFill
  let borderColor: string = token.border
  let borderWidth: number = METRICS.stroke
  let borderStyle: 'solid' | 'dashed' = 'solid'

  if (status === 'failed') { background = derived.failFill; borderColor = token.stateError }
  else if (status === 'blocked') { background = 'transparent'; borderColor = token.textPrimary; borderWidth = METRICS.strokeStrong }
  else if (status === 'unlogged') { background = 'transparent'; borderColor = token.textSecondary; borderStyle = 'dashed' }
  else if (status === 'interrupted') { background = derived.norecordFill; borderColor = token.border }
  else if (status === 'running') { borderColor = token.stateBusiness; borderWidth = METRICS.strokeStrong }
  if (props.selected) { borderColor = token.textPrimary; borderWidth = METRICS.strokeStrong }
  if (props.selected && status !== 'blocked' && status !== 'failed') background = derived.blockFillSelected

  const openRight = status === 'running' || status === 'interrupted'
  const showText = props.w >= METRICS.laneBlockTextMinWidth
  const label = `#${c.seq} · ${c.pluginDisplayName} · ${c.tool} · ${c.durationMs !== null ? `${(c.durationMs / 1000).toFixed(1)}s` : '未结束'} · ${statusText(status)}`

  return h(
    'button',
    {
      type: 'button',
      'aria-label': label,
      'aria-current': props.selected ? 'true' : undefined,
      onClick: () => props.onSelect(c.seq),
      style: {
        position: 'absolute',
        left: 0,
        top,
        // 绝对定位 + translateX
        transform: `translateX(${props.x}px)`,
        width: props.w,
        height: blockH,
        padding: 0,
        boxSizing: 'border-box',
        borderRadius: 'var(--dsw-radius-md, 8px)',
        background,
        border: `${borderWidth}px ${borderStyle} ${borderColor}`,
        // 进行中/中断：右端开口（右边框不画、右端无圆角）
        borderRight: openRight ? 'none' : undefined,
        borderTopRightRadius: openRight ? 0 : undefined,
        borderBottomRightRadius: openRight ? 0 : undefined,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        paddingLeft: 6,
        overflow: 'hidden',
        ...transitionStyle
      }
    },
    // 分组色竖条：贴块左缘，高 = 块高
    h('span', { 'aria-hidden': 'true', style: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, background: groupColor[c.pluginGroup] } }),
    status === 'failed' ? h(Icon, { name: 'cross', size: 12, style: { color: token.stateError, flex: 'none' } }) : null,
    status === 'blocked' ? h(Icon, { name: 'blocked', size: 12, style: { color: token.textPrimary, flex: 'none' } }) : null,
    showText
      ? h('span', { style: { ...ellipsisStyle, fontFamily: monoFont, fontSize: 11, color: token.textPrimary } },
          status === 'interrupted' ? '中断' : status === 'unlogged' ? '未落盘' : middleEllipsis(c.tool, ELLIPSIS.monoHead, ELLIPSIS.monoTail))
      : null,
    // 进行中：右端外 4px 处 8px 圆点
    status === 'running'
      ? h('span', { 'aria-hidden': 'true', style: { position: 'absolute', right: -12, top: (blockH - 8) / 2, width: 8, height: 8, borderRadius: 4, background: token.stateBusiness } })
      : null,
    // 中断：右端外 4px 处 12px「?」图标
    status === 'interrupted'
      ? h('span', { 'aria-hidden': 'true', style: { position: 'absolute', right: -16, top: (blockH - 12) / 2, fontSize: 11, lineHeight: '12px', color: token.textSecondary } }, '?')
      : null
  )
}

function statusText(s: CallRecord['status']): string {
  switch (s) {
    case 'success': return '成功'
    case 'failed': return '失败'
    case 'blocked': return '被拦下'
    case 'running': return '进行中'
    case 'interrupted': return '中断'
    case 'unlogged': return '未落盘'
  }
}

/* ---------- 审批竖带 ---------- */

/**
 * 全页唯一暖色。宽 = 审批时长对应像素，最小 8px。
 * 从时间轴下缘贯穿到末行下缘（跨全部行）。三态只换图标与文案，颜色不变。
 * 带顶胶囊必须是真实 DOM 文本（非纯 SVG）。
 */
export function ApprovalBand(props: {
  span: ApprovalSpan
  x: number
  w: number
  height: number
}): ReactElement {
  const s = props.span
  const width = Math.max(8, props.w)
  const icon: IconName = s.state === 'waiting' ? 'pause' : s.state === 'approved' ? 'check' : 'cross'
  const text = s.state === 'waiting' ? '等待审批' : s.state === 'approved' ? '审批通过' : '审批拒绝'
  const dur = s.endMs !== null ? `${((s.endMs - s.startMs) / 1000).toFixed(1)}s` : '进行中'
  const iconColor = s.state === 'waiting' ? token.stateWarn : s.state === 'approved' ? token.stateSuccess : token.stateError

  return h(
    'div',
    {
      role: 'presentation',
      'aria-hidden': 'true',
      style: {
        position: 'absolute',
        left: 0,
        top: 0,
        transform: `translateX(${props.x}px)`,
        width,
        height: props.height,
        background: derived.approvalFill,
        borderLeft: `${METRICS.stroke}px solid ${token.stateWarn}`,
        borderRight: `${METRICS.stroke}px solid ${token.stateWarn}`,
        pointerEvents: 'none'
      }
    },
    h(
      'div',
      {
        style: {
          position: 'absolute',
          top: 0,
          // 带窄于标签时标签左对齐并向右溢出（不裁切）
          left: 0,
          height: 20,
          padding: '0 8px',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: token.surfaceWarn,
          border: `${METRICS.stroke}px solid ${token.stateWarn}`,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          whiteSpace: 'nowrap'
        }
      },
      h(Icon, { name: icon, size: 12, style: { color: iconColor } }),
      h(Text, { size: 12, weight: 500 }, `${text} · ${dur}`)
    )
  )
}

/* ---------- 当前线 ---------- */

/**
 * 宽 1px，从时间轴下缘贯穿到末行下缘。颜色 stateBusiness（100%）。
 * 顶端标签：执行中 = business 底 + onColor 文字「当前」；本轮已结束 = 不画线，标签改「已结束」。
 */
export function NowLine(props: {
  x: number
  height: number
  mode: 'running' | 'ended' | 'interrupted'
}): ReactElement {
  const label = props.mode === 'running' ? '当前' : props.mode === 'ended' ? '已结束' : '中断'
  const showLine = props.mode !== 'ended'
  return h(
    'div',
    {
      role: 'presentation',
      style: {
        position: 'absolute',
        left: 0,
        top: 0,
        transform: `translateX(${props.x}px)`,
        height: props.height,
        pointerEvents: 'none'
      }
    },
    showLine
      ? h('div', { 'aria-hidden': 'true', style: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 1, background: token.stateBusiness } })
      : null,
    h(
      'div',
      {
        style: {
          position: 'absolute',
          top: 0,
          left: 0,
          height: 20,
          padding: '0 6px',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: props.mode === 'running' ? token.stateBusiness : token.surfaceInset,
          color: props.mode === 'running' ? token.textOnColor : token.textSecondary,
          fontSize: 11,
          lineHeight: '20px',
          whiteSpace: 'nowrap'
        }
      },
      label
    )
  )
}

/* ---------- 泳道行首 ---------- */

export function LaneRowHeader(props: {
  row: LaneRow
  mobile: boolean
  onDetail?: (plugin: string) => void
}): ReactElement {
  const width = props.mobile ? METRICS.laneHeaderWidthMobile : METRICS.laneHeaderWidth
  const content = [
    h(Icon, { key: 'icon', name: props.row.icon, size: 16, style: { color: groupColor[props.row.group], flex: 'none' } }),
    h(
      Tooltip,
      { key: 'name', text: props.row.displayName },
      h('span', { style: { ...ellipsisStyle, maxWidth: ELLIPSIS.laneNamePx } },
        h(Text, { size: 13, weight: 500 }, props.row.displayName))
    )
  ]
  return h(
    'div',
    {
      role: 'rowheader',
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        width,
        flex: 'none',
        padding: '0 8px',
        boxSizing: 'border-box'
      }
    },
    props.onDetail === undefined
      ? h('span', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, width: '100%' } }, ...content)
      : h(
        'button',
        {
          type: 'button',
          title: `查看「${props.row.displayName}」的插件记录详情`,
          'aria-label': `查看「${props.row.displayName}」的插件记录详情`,
          onClick: () => props.onDetail?.(props.row.plugin),
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
            width: '100%',
            padding: 0,
            border: 'none',
            background: 'transparent',
            color: token.textPrimary,
            fontFamily: 'inherit',
            cursor: 'pointer',
            textAlign: 'left'
          }
        },
        ...content
      )
  )
}

/* ---------- 泳道视图 ---------- */

export interface LaneViewProps {
  rows: readonly LaneRow[]
  totalMs: number
  pxPerMs: number
  nowMs: number
  mode: 'running' | 'ended' | 'interrupted'
  approvals: readonly ApprovalSpan[]
  selectedSeq: number | null
  mobile: boolean
  scrollLeft: number
  viewportWidth: number
  onScrollLeftChange: (next: number) => void
  onSelect: (seq: number) => void
  /** P1：点行首进入该插件在本轮的聚合详情；不传则行首保持纯标签。 */
  onPluginDetail?: (plugin: string) => void
}

export function LaneView(props: LaneViewProps): ReactElement {
  const rowH = props.mobile ? ROW_HEIGHT.lane.mobile : ROW_HEIGHT.lane.desktop
  const headerW = props.mobile ? METRICS.laneHeaderWidthMobile : METRICS.laneHeaderWidth
  const trackH = props.rows.length * rowH
  const totalW = xOf(props.totalMs, props.pxPerMs) + 40

  return h(
    'div',
    { role: 'table', 'aria-label': '插件泳道', 'aria-rowcount': props.rows.length, style: { display: 'flex', flexDirection: 'column' } },
    // 时间轴：sticky 在画布区顶
    h(
      'div',
      { style: { position: 'sticky', top: 0, zIndex: 3, display: 'flex', background: token.surfacePage } },
      h('div', { style: { width: headerW, flex: 'none' } }),
      h(
        'div',
        { style: { flex: 1, overflow: 'hidden' } },
        h(TimeAxis, { totalMs: props.totalMs, pxPerMs: props.pxPerMs, scrollLeft: props.scrollLeft, viewportWidth: props.viewportWidth })
      )
    ),
    h(
      'div',
      { style: { display: 'flex' } },
      // 行首列
      h(
        'div',
        { style: { width: headerW, flex: 'none' } },
        props.rows.map(r =>
          h(
            'div',
            {
              key: r.id ?? r.plugin,
              role: 'row',
              style: { height: rowH, display: 'flex', alignItems: 'center', borderBottom: `${METRICS.stroke}px solid ${token.border}` }
            },
            h(LaneRowHeader, { row: r, mobile: props.mobile, ...(props.onPluginDetail === undefined ? {} : { onDetail: props.onPluginDetail }) })
          )
        )
      ),
      // 轨道区：横向滚动
      h(
        'div',
        {
          style: { flex: 1, overflowX: 'auto', overflowY: 'hidden', position: 'relative' },
          onScroll: (ev: Event) => props.onScrollLeftChange((ev.currentTarget as HTMLElement).scrollLeft)
        },
        h(
          'div',
          { style: { position: 'relative', width: totalW, height: trackH } },
          // 行分隔线（仅行间，不画全宽网格）
          props.rows.map((r, i) =>
            h('div', {
              key: `sep${r.id ?? r.plugin}`,
              'aria-hidden': 'true',
              style: {
                position: 'absolute',
                left: 0,
                right: 0,
                top: (i + 1) * rowH - METRICS.stroke,
                height: METRICS.stroke,
                background: token.border
              }
            })
          ),
          // 审批竖带：贯穿全部行
          props.approvals.map(a =>
            h(ApprovalBand, {
              key: `ap${a.callSeq}`,
              span: a,
              x: xOf(a.startMs, props.pxPerMs),
              w: a.endMs !== null ? xOf(a.endMs - a.startMs, props.pxPerMs) : 8,
              height: trackH
            })
          ),
          // 块
          props.rows.map((r, ri) =>
            r.calls.map(c =>
              h(LaneBlock, {
                key: c.seq,
                call: c,
                x: xOf(c.startedAt ?? 0, props.pxPerMs),
                w: c.durationMs !== null ? widthOf(c.durationMs, props.pxPerMs) : 8,
                mobile: props.mobile,
                selected: props.selectedSeq === c.seq,
                onSelect: props.onSelect
              })
            )
          ),
          // 当前线：常驻，跨所有行
          h(NowLine, { x: xOf(props.nowMs, props.pxPerMs), height: trackH, mode: props.mode })
        )
      )
    )
  )
}

/* ---------- 顺序甘特 ---------- */

export function GanttRow(props: {
  call: CallRecord
  index: number
  mobile: boolean
  selected: boolean
  onSelect: (seq: number) => void
}): ReactElement {
  const rowH = props.mobile ? ROW_HEIGHT.gantt.mobile : ROW_HEIGHT.gantt.desktop
  return h(
    'div',
    {
      role: 'row',
      style: { display: 'flex', height: rowH, borderBottom: `${METRICS.stroke}px solid ${token.border}` }
    },
    h(
      'div',
      {
        role: 'rowheader',
        style: { width: METRICS.ganttHeaderWidth, flex: 'none', display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', boxSizing: 'border-box' }
      },
      h(Text, { size: 11, mono: true, tone: 'secondary', tabular: true }, `#${props.call.seq}`),
      h('span', { style: { ...ellipsisStyle, fontFamily: monoFont, fontSize: 12 } },
        h(Text, { size: 12, mono: true }, middleEllipsis(props.call.tool, ELLIPSIS.monoHead, ELLIPSIS.monoTail)))
    )
  )
}
