import { createElement as h, useEffect, useRef } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, ellipsisStyle, middleEllipsis, monoFont, tabularStyle, transitionStyle, type IconName } from './primitives.ts'
import { ELLIPSIS, LANE_MAX_ROWS, METRICS, ROW_HEIGHT, TICK_NODE_MAX, TICK_STEPS_SECONDS } from './metrics.ts'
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

/** 相邻两个 11px 等宽标签的最小水平间距：标签最宽约 30px + 8 间隙 + 2 容差。 */
const TICK_MIN_LABEL_PX = 40

/**
 * 步长（秒）：从 `TICK_STEPS_SECONDS` 里挑第一个「每格像素 ≥40」的档。
 * 可视时长越长、pxPerMs 越小，挑到的档越粗，等价于按可视时长降采样（W-28）。
 * 梯级到顶仍过密（一小时以上的轮次挤在窄侧栏里）就继续翻倍，别让标签叠死。
 */
export function tickStepSeconds(pxPerMs: number): number {
  let last: number = TICK_STEPS_SECONDS[0]
  for (const step of TICK_STEPS_SECONDS) {
    last = step
    if (step * 1000 * pxPerMs >= TICK_MIN_LABEL_PX) return step
  }
  let widened = last
  while (widened * 1000 * pxPerMs < TICK_MIN_LABEL_PX && widened < 3600) widened *= 2
  return widened
}

/**
 * 刻度标签随轮次时长换格式：不足 1 分钟仍用 `Ns`（与改动前逐字相同），
 * 一分钟以上用 `mm:ss`，一小时以上用 `h:mm`——长轮次不会再把 `3600s` 摆上去。
 */
export function tickLabel(ms: number, totalMs: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (totalMs >= 3600_000) {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return `${hours}:${String(minutes).padStart(2, '0')}`
  }
  if (totalMs >= 60_000) {
    const minutes = Math.floor(seconds / 60)
    return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
  }
  return `${seconds}s`
}

/**
 * 高 28px，sticky 于泳道滚动容器顶部；刻度按内容坐标定位，横向滚动由容器带着走。
 * 步长按像素密度选档（1s / 5s / 15s / 60s），主刻度 = 步长（线高 6 + 11px mono 标签），
 * 次刻度 = 步长 ÷5（线高 3，无数字；像素间距 <4 或节点数超上限时整层不渲染）。
 * 基线只在刻度范围内，不全宽。标签字号始终 11px，不随缩放变化。
 */
export function TimeAxis(props: {
  totalMs: number
  pxPerMs: number
  scrollLeft: number
  viewportWidth: number
}): ReactElement {
  const { totalMs, pxPerMs } = props
  const stepMs = tickStepSeconds(pxPerMs) * 1000
  const minorMs = stepMs / 5
  const ticks: ReactElement[] = []

  // 只渲染视口附近的刻度（窗口按内容坐标换算回毫秒）
  const startMs = Math.max(0, Math.floor((props.scrollLeft - 100) / pxPerMs / minorMs) * minorMs)
  const endMs = Math.min(totalMs, (props.scrollLeft + props.viewportWidth + 100) / pxPerMs)
  const majorCount = Math.max(0, Math.floor((endMs - startMs) / stepMs))
  const minorCount = Math.max(0, Math.floor((endMs - startMs) / minorMs))
  const drawMinor = minorMs * pxPerMs >= 4 && minorCount + majorCount <= TICK_NODE_MAX

  for (let t = startMs; t <= endMs; t += drawMinor ? minorMs : stepMs) {
    const isMajor = t % stepMs === 0
    const x = xOf(t, pxPerMs)
    if (!isMajor) {
      ticks.push(
        h('div', {
          key: t,
          'aria-hidden': 'true',
          style: {
            position: 'absolute',
            left: x,
            bottom: 0,
            width: METRICS.stroke,
            height: 3,
            background: token.border
          }
        })
      )
      continue
    }
    ticks.push(
      h('div', {
        key: t,
        'aria-hidden': 'true',
        style: {
          position: 'absolute',
          left: x,
          bottom: 0,
          width: METRICS.stroke,
          height: 6,
          background: token.textSecondary
        }
      }),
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
        tickLabel(t, totalMs)
      )
    )
  }

  return h(
    'div',
    {
      role: 'row',
      style: {
        position: 'relative',
        width: '100%',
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
  // 块内文案：「中断」「未落盘」是中文，按 G1 取 12；拉丁工具名等宽 11 保持不动
  const chineseLabel = status === 'interrupted' || status === 'unlogged'
  const label = `#${c.seq} · ${c.pluginDisplayName} · ${c.tool} · ${c.durationMs !== null ? `${(c.durationMs / 1000).toFixed(1)}s` : '未结束'} · ${statusText(status)}`

  return h(
    'button',
    {
      type: 'button',
      // 失败块强制色下靠 outline 兜底
      className: status === 'failed' ? 'ws-fail' : undefined,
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
        borderRadius: 'var(--ws-radius-sm)',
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
        ...transitionStyle()
      }
    },
    // 分组色竖条：贴块左缘，高 = 块高
    h('span', { 'aria-hidden': 'true', style: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, background: groupColor[c.pluginGroup] } }),
    status === 'failed' ? h(Icon, { name: 'cross', size: 12, style: { color: token.stateError, flex: 'none' } }) : null,
    status === 'blocked' ? h(Icon, { name: 'blocked', size: 12, style: { color: token.textPrimary, flex: 'none' } }) : null,
    showText
      ? h('span', { style: { ...ellipsisStyle, fontFamily: monoFont, fontSize: chineseLabel ? 12 : METRICS.fontMin, color: token.textPrimary } },
          status === 'interrupted' ? '中断' : status === 'unlogged' ? '未落盘' : middleEllipsis(c.tool, ELLIPSIS.monoHead, ELLIPSIS.monoTail))
      : null,
    // 进行中：右端外 4px 处 8px 圆点
    status === 'running'
      ? h('span', { className: 'ws-dot', 'aria-hidden': 'true', style: { position: 'absolute', right: -12, top: (blockH - 8) / 2, width: 8, height: 8, borderRadius: 4, background: token.stateBusiness } })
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
          borderRadius: 'var(--ws-radius-sm)',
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
          borderRadius: 'var(--ws-radius-sm)',
          background: props.mode === 'running' ? token.stateBusiness : token.surfaceInset,
          color: props.mode === 'running' ? token.textOnColor : token.textSecondary,
          fontSize: 12,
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

/** 行命中区要选中的块：优先行内已选中的那一块，否则取行内第一块（W-29）。 */
export function rowTargetSeq(row: LaneRow, selectedSeq: number | null): number | null {
  const hit = row.calls.find(call => call.seq === selectedSeq)
  if (hit !== undefined) return hit.seq
  const first = row.calls[0]
  return first === undefined ? null : first.seq
}

export function LaneView(props: LaneViewProps): ReactElement {
  const rowH = props.mobile ? ROW_HEIGHT.lane.mobile : ROW_HEIGHT.lane.desktop
  const headerW = props.mobile ? METRICS.laneHeaderWidthMobile : METRICS.laneHeaderWidth
  const trackH = props.rows.length * rowH
  const totalW = xOf(props.totalMs, props.pxPerMs) + 40
  const sep = `${METRICS.stroke}px solid ${token.border}`
  /** 纵向可见容量：至少可见 LANE_MAX_ROWS 行，行数超出只在容器内滚动，不再把页面撑长（W-26）。 */
  const laneViewportH = METRICS.timeAxisHeight + LANE_MAX_ROWS * rowH
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const element = scrollRef.current
    if (element === null) return
    // 只在受控值与真实滚动位置不一致时写回：缩放后的按时间位置恢复才动 DOM，用户滚动不回写
    if (Math.abs(element.scrollLeft - props.scrollLeft) > 0.5) element.scrollLeft = props.scrollLeft
  }, [props.scrollLeft, props.pxPerMs])

  return h(
    'div',
    {
      role: 'table',
      'aria-label': '插件泳道',
      'aria-rowcount': props.rows.length,
      style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }
    },
    // 唯一的滚动容器：纵向滚行、横向滚时间；顶轴与行首列靠 sticky 留在原地
    h(
      'div',
      {
        ref: scrollRef,
        'data-lane-scroller': 'true',
        style: {
          flex: '1 1 auto',
          minHeight: `min(100%, ${laneViewportH}px)`,
          maxHeight: '100%',
          overflow: 'auto',
          position: 'relative'
        },
        onScroll: (ev: Event) => props.onScrollLeftChange((ev.currentTarget as HTMLElement).scrollLeft)
      },
      h(
        'div',
        { style: { position: 'relative', width: headerW + totalW, minWidth: '100%' } },
        // 时间轴：sticky 顶，随内容横向移动；左侧留出与行首列等宽的角格
        h(
          'div',
          {
            role: 'row',
            style: {
              position: 'sticky',
              top: 0,
              zIndex: 3,
              display: 'flex',
              height: METRICS.timeAxisHeight,
              background: token.surfacePage
            }
          },
          h('div', {
            'aria-hidden': 'true',
            style: {
              position: 'sticky',
              left: 0,
              zIndex: 4,
              width: headerW,
              flex: 'none',
              background: token.surfacePage,
              borderBottom: sep
            }
          }),
          h(
            'div',
            { style: { flex: 'none', width: totalW } },
            h(TimeAxis, { totalMs: props.totalMs, pxPerMs: props.pxPerMs, scrollLeft: props.scrollLeft, viewportWidth: props.viewportWidth })
          )
        ),
        // 行：行首列 sticky 左，轨道跟着横向滚；一行一调用
        props.rows.map(row => {
          const targetSeq = rowTargetSeq(row, props.selectedSeq)
          return h(
            'div',
            {
              key: row.id ?? row.plugin,
              role: 'row',
              // 整行是命中区兜底（D-9#1）：只挂点击，不进 Tab 序、不加按键处理，键盘通道仍在块上
              ...(targetSeq === null ? {} : {
                onClick: (ev: Event) => {
                  // 块本身是独立命中区：点块时不要再被行覆盖成「行内第一块」
                  const target = ev.target as HTMLElement | null
                  if (target !== null && typeof target.closest === 'function' && target.closest('button') !== null) return
                  props.onSelect(targetSeq)
                }
              }),
              style: { display: 'flex', height: rowH, cursor: targetSeq === null ? 'default' : 'pointer' }
            },
            h(
              'div',
              {
                style: {
                  position: 'sticky',
                  left: 0,
                  zIndex: 2,
                  width: headerW,
                  height: rowH,
                  flex: 'none',
                  boxSizing: 'border-box',
                  display: 'flex',
                  alignItems: 'center',
                  background: token.surfacePage,
                  borderBottom: sep
                }
              },
              h(LaneRowHeader, { row, mobile: props.mobile, ...(props.onPluginDetail === undefined ? {} : { onDetail: props.onPluginDetail }) })
            ),
            h(
              'div',
              {
                style: {
                  position: 'relative',
                  zIndex: 1,
                  width: totalW,
                  height: rowH,
                  flex: 'none',
                  boxSizing: 'border-box',
                  borderBottom: sep
                }
              },
              row.calls.map(c =>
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
            )
          )
        }),
        // 跨行图元：审批竖带与当前线压在块下（zIndex 0），随内容滚动
        h(
          'div',
          {
            'aria-hidden': 'true',
            style: {
              position: 'absolute',
              left: headerW,
              top: METRICS.timeAxisHeight,
              zIndex: 0,
              width: totalW,
              height: trackH,
              pointerEvents: 'none'
            }
          },
          props.approvals.map(a =>
            h(ApprovalBand, {
              key: `ap${a.callSeq}`,
              span: a,
              x: xOf(a.startMs, props.pxPerMs),
              w: a.endMs !== null ? xOf(a.endMs - a.startMs, props.pxPerMs) : 8,
              height: trackH
            })
          ),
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
