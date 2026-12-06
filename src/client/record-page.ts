/**
 * 执行记录页（只读）：从会话日志重建一轮，画"步骤 → 调用"。
 *
 * 数据只走 `GET /plugins/workset/round`：前端不拼日志、不缓存结论，
 * 刷新即重算；本轮未收口时轮询，页面不可见时停止。
 */
import { createElement as h, useEffect, useRef, useState } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import type { RoundView as HostRound, RoundCallView as HostCall } from '../workset/round.ts'
import { getJson, HostRequestError, WorksetRoot } from './host.ts'
import { pluginResolver, toCatalogEntry, type HostEntry, type PluginRef } from './catalog.ts'
import { Button, EmptyState, Skeleton, Text } from './ui/controls.ts'
import { METRICS } from './ui/metrics.ts'
import { Edge, StepNode, type CallRecord, type StepRecord } from './ui/record-flow.ts'
import { LiveBar, type LiveBarMode } from './ui/live-bar.ts'
import { ParamBlock } from './ui/param-block.ts'
import { LaneView, type LaneRow } from './ui/record-timeline.ts'
import { token } from './ui/theme.ts'

interface RoundPayload {
  readonly round: HostRound
  readonly latestTurn: number | null
}

interface CatalogPayload {
  readonly entries: readonly HostEntry[]
}

interface Ready {
  readonly round: HostRound
  readonly latestTurn: number | null
  readonly refs: readonly PluginRef[]
  readonly resolve: (tool: string) => PluginRef
  readonly catalog: readonly HostEntry[]
}

type ViewState = { kind: 'loading' } | { kind: 'ready'; ready: Ready } | { kind: 'error'; message: string }

const POLL_MS = 1500
const MOBILE_BREAKPOINT = 720

function isMobile(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < MOBILE_BREAKPOINT
}

function mmss(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return m === 0 ? `${s}s` : `${m}m${String(s).padStart(2, '0')}s`
}

const STATUS_TEXT: Record<HostCall['status'], string> = {
  success: '已完成',
  failed: '失败',
  blocked: '被拦下',
  running: '进行中',
  interrupted: '中断'
}

function toCallRecord(call: HostCall, ref: PluginRef): CallRecord {
  return {
    seq: call.seq,
    callId: call.callId,
    plugin: ref.plugin,
    pluginDisplayName: ref.displayName,
    pluginGroup: ref.group,
    pluginIcon: ref.icon,
    tool: call.tool,
    status: call.status,
    startedAt: call.startedAt,
    durationMs: call.durationMs,
    ...(call.blockCode === undefined ? {} : { blockCode: call.blockCode })
  }
}

function toStepRecord(step: HostRound['steps'][number], resolve: (tool: string) => PluginRef): StepRecord {
  return {
    index: step.index,
    status: step.status,
    startedAt: step.startedAt,
    durationMs: step.durationMs,
    calls: step.calls.map(call => toCallRecord(call, resolve(call.tool))),
    ...(step.edgeLabel === undefined ? {} : { edgeLabel: step.edgeLabel })
  }
}

/** 详情面板：参数只读展开，失败给码与原因，不展示结果正文。 */
function CallInspector(props: {
  readonly call: HostCall
  readonly ref: PluginRef
  readonly mobile: boolean
}): ReturnType<typeof h> {
  const call = props.call
  const raw = call.argsRaw ?? ''
  const parsed = ((): { parsed: unknown | null; failed: boolean } => {
    if (raw === '') return { parsed: null, failed: false }
    try { return { parsed: JSON.parse(raw) as unknown, failed: false } } catch { return { parsed: null, failed: true } }
  })()

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
      h(Text, { size: 13, weight: 500, style: { flex: 'none' } }, props.ref.displayName),
      h(Text, { size: 12, mono: true, tone: 'secondary', style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, call.tool)
    ),
    h('div', { style: { display: 'flex', gap: 12, flexWrap: 'wrap' } },
      h(Text, { size: 12, tone: 'secondary' }, STATUS_TEXT[call.status]),
      h(Text, { size: 12, mono: true, tone: 'secondary', tabular: true },
        call.durationMs === null ? '耗时 —' : `耗时 ${mmss(call.durationMs)}`),
      call.blockCode === undefined
        ? null
        : h(Text, { size: 12, mono: true, style: { color: token.stateError } }, call.blockCode)
    ),
    call.failure === undefined
      ? null
      : h('div', {
          style: {
            padding: '8px 10px',
            borderRadius: 'var(--ws-radius-md)',
            background: token.surfaceInset,
            border: `${METRICS.stroke}px solid ${token.border}`
          }
        },
        h(Text, { size: 12, weight: 500 }, call.failure.name),
        call.failure.reason === undefined
          ? null
          : h('div', { style: { marginTop: 4 } }, h(Text, { size: 12, tone: 'secondary' }, call.failure.reason))
        ),
    raw === ''
      ? h(Text, { size: 12, tone: 'secondary' }, '这条调用没有参数。')
      : h(ParamBlock, { parsed: parsed.parsed, raw, parseFailed: parsed.failed })
  )
}

function Gantt(props: {
  readonly step: HostRound['steps'][number]
  readonly resolve: (tool: string) => PluginRef
  readonly open: boolean
  readonly originEpoch: number | null
  readonly mobile: boolean
  readonly selectedSeq: number | null
  readonly onSelect: (seq: number) => void
  readonly onClose: () => void
}): ReturnType<typeof h> {
  const [scrollLeft, setScrollLeft] = useState(0)
  const [width, setWidth] = useState(600)
  const boxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = boxRef.current
    if (el === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      const next = entries[0]?.contentRect.width
      if (typeof next === 'number' && next > 0) setWidth(next)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const calls = props.step.calls
  const totalMs = Math.max(1000,
    props.step.durationMs ?? 0,
    ...calls.map(call => (call.startedAt ?? 0) + (call.durationMs ?? 0))
  )
  const pxPerMs = Math.max(0.02, Math.min(0.2, (width - 80) / totalMs))

  const rows: LaneRow[] = []
  const byPlugin = new Map<string, LaneRow>()
  for (const call of calls) {
    const ref = props.resolve(call.tool)
    let row = byPlugin.get(ref.plugin)
    if (row === undefined) {
      row = { plugin: ref.plugin, displayName: ref.displayName, group: ref.group, icon: ref.icon, calls: [] }
      byPlugin.set(ref.plugin, row)
      rows.push(row)
    }
    (row.calls as CallRecord[]).push(toCallRecord(call, ref))
  }

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      h(Text, { size: 13, weight: 500 }, `第 ${props.step.index} 步 · 时序`),
      h('span', { style: { flex: 1 } }),
      h(Button, { variant: 'text', onClick: props.onClose, children: '收起甘特' })
    ),
    h('div', { ref: boxRef, style: { overflow: 'hidden' } },
      h(LaneView, {
        rows,
        totalMs,
        pxPerMs,
        nowMs: props.open ? Math.max(0, Date.now() - (props.originEpoch ?? Date.now())) : totalMs,
        mode: props.step.status === 'running' ? 'running' : props.step.status === 'interrupted' ? 'interrupted' : 'ended',
        approvals: [],
        selectedSeq: props.selectedSeq,
        mobile: props.mobile,
        scrollLeft,
        viewportWidth: width,
        onScrollLeftChange: setScrollLeft,
        onSelect: props.onSelect
      })
    )
  )
}

function RecordBody(props: { readonly ctx: PluginPageContext }): ReturnType<typeof h> {
  const sessionId = props.ctx.conversationId
  const [turn, setTurn] = useState<number | null>(null)
  const [state, setState] = useState<ViewState>({ kind: 'loading' })
  const [selectedStep, setSelectedStep] = useState<number | null>(null)
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null)
  const [ganttStep, setGanttStep] = useState<number | null>(null)
  const [mobile, setMobile] = useState<boolean>(() => isMobile())
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const onResize = (): void => { setMobile(isMobile()) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    const load = async (quiet: boolean): Promise<void> => {
      if (!quiet) setState({ kind: 'loading' })
      try {
        const query = `sessionId=${encodeURIComponent(sessionId)}${turn === null ? '' : `&turn=${turn}`}`
        const [payload, catalog] = await Promise.all([
          getJson<RoundPayload>(`/plugins/workset/round?${query}`, controller.signal),
          getJson<CatalogPayload>('/plugins/workset/catalog', controller.signal)
        ])
        if (!alive) return
        const entries = catalog.entries.map(toCatalogEntry)
        setState({
          kind: 'ready',
          ready: {
            round: payload.round,
            latestTurn: payload.latestTurn,
            refs: entries,
            resolve: pluginResolver(entries),
            catalog: catalog.entries
          }
        })
      } catch (error) {
        if (!alive) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        setState({
          kind: 'error',
          message: error instanceof HostRequestError ? error.message : error instanceof Error ? error.message : '取数失败'
        })
      }
    }
    void load(false)
    return () => { alive = false; controller.abort() }
  }, [sessionId, turn, tick])

  // 本轮未收口 → 轮询；页面不可见时不跑
  const open = state.kind === 'ready' && state.ready.round.open
  const visible = props.ctx.visible !== false
  useEffect(() => {
    if (!open || !visible) return
    const id = window.setTimeout(() => { setTick(value => value + 1) }, POLL_MS)
    return () => window.clearTimeout(id)
  }, [open, visible, tick, state])

  const round = state.kind === 'ready' ? state.ready.round : null
  const steps = round === null ? [] : round.steps
  const selectedCall = ((): { call: HostCall; ref: PluginRef } | null => {
    if (state.kind !== 'ready' || selectedSeq === null) return null
    for (const step of state.ready.round.steps) {
      for (const call of step.calls) {
        if (call.seq === selectedSeq) return { call, ref: state.ready.resolve(call.tool) }
      }
    }
    return null
  })()

  const liveMode: LiveBarMode = round === null
    ? 'idle'
    : round.open
      ? (round.totals.blocked > 0 ? 'has-blocked' : 'running')
      : (round.totals.blocked > 0 ? 'has-blocked' : 'idle')
  const runningCall = ((): { seq: number; pluginDisplayName: string; tool: string; startedAt: number } | null => {
    if (round === null || !round.open) return null
    for (const step of round.steps) {
      for (const call of step.calls) {
        if (call.status !== 'running') continue
        const ref = state.kind === 'ready' ? state.ready.resolve(call.tool) : { displayName: '工具' } as PluginRef
        return {
          seq: call.seq,
          pluginDisplayName: ref.displayName,
          tool: call.tool,
          startedAt: (round.originEpoch ?? Date.now()) + (call.startedAt ?? 0)
        }
      }
    }
    return null
  })()

  const header = h(
    'div',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        height: mobile ? METRICS.topbarHeightMobile : METRICS.topbarHeight,
        padding: '0 16px',
        flex: 'none',
        borderBottom: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    h(Text, { size: 14, weight: 500 }, round !== null && round.turn !== null ? `第 ${round.turn} 轮` : '执行记录'),
    round !== null && round.durationMs !== null
      ? h(Text, { size: 12, mono: true, tabular: true, tone: 'secondary' }, mmss(round.durationMs))
      : null,
    h('span', { style: { flex: 1 } }),
    round === null
      ? null
      : h(Text, { size: 12, tone: 'secondary' },
          `${round.totals.calls} 次调用${round.totals.failed === 0 ? '' : ` · ${round.totals.failed} 失败`}${round.totals.blocked === 0 ? '' : ` · ${round.totals.blocked} 被拦下`}`),
    state.kind === 'ready' && state.ready.latestTurn !== null && turn !== null && turn !== state.ready.latestTurn
      ? h(Button, { variant: 'text', onClick: () => { setTurn(null); setSelectedSeq(null); setSelectedStep(null); setGanttStep(null) }, children: '回到最新' })
      : null,
    h(Button, { variant: 'text', onClick: () => { setTick(value => value + 1) }, children: '刷新' })
  )

  const body = ((): ReturnType<typeof h> => {
    if (state.kind === 'loading') {
      return h('div', { style: { padding: 16 } }, h(Skeleton, { rows: 3, height: METRICS.stepHeaderHeight }))
    }
    if (state.kind === 'error') {
      return h('div', { style: { padding: 16 } },
        h(EmptyState, { icon: 'warning', text: '取不到这一轮', sub: state.message, action: h(Button, { variant: 'secondary', onClick: () => setTick(value => value + 1), children: '重试' }) })
      )
    }
    if (steps.length === 0) {
      return h('div', { style: { padding: 16 } },
        h(EmptyState, { icon: 'plugin-tool-search', text: '这一轮没有工具调用', sub: '换个会话或让模型先调用工具。' })
      )
    }

    const flow = h(
      'div',
      {
        style: {
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: 16,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 0
        }
      },
      ...steps.flatMap((step, index) => {
        const record = toStepRecord(step, (toolName: string) => state.kind === 'ready' ? state.ready.resolve(toolName) : { plugin: 'other', displayName: '其他工具', group: 'tool', icon: 'plugin-tool-search' } as PluginRef)
        const node = h(StepNode, {
          key: `step-${step.index}`,
          step: record,
          selected: selectedStep === step.index,
          selectedCallSeq: selectedSeq,
          mobile,
          expanded: ganttStep === step.index,
          onSelect: (next: number) => { setSelectedStep(next) },
          onSelectCall: (seq: number) => { setSelectedSeq(seq); setSelectedStep(step.index) },
          onToggleExpand: (next: number) => { setGanttStep(current => current === next ? null : next) }
        })
        if (index === 0) return [node]
        return [h(Edge, { key: `edge-${step.index}`, label: record.edgeLabel, length: mobile ? METRICS.stepGapTablet : METRICS.edgeLength }), node]
      })
    )

    const gantt = ganttStep !== null
      ? ((): ReturnType<typeof h> | null => {
          const step = steps.find(item => item.index === ganttStep)
          if (step === undefined) return null
          return h(Gantt, {
            step,
            resolve: (toolName: string) => state.kind === 'ready' ? state.ready.resolve(toolName) : ({ plugin: 'other', displayName: '其他工具', group: 'tool', icon: 'plugin-tool-search' } as PluginRef),
            open: state.kind === 'ready' && state.ready.round.open,
            originEpoch: state.kind === 'ready' ? state.ready.round.originEpoch : null,
            mobile,
            selectedSeq,
            onSelect: (seq: number) => { setSelectedSeq(seq) },
            onClose: () => { setGanttStep(null) }
          })
        })()
      : null

    const left = h('div', { style: { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 } },
      gantt === null ? null : h('div', { style: { padding: '12px 16px', borderBottom: `${METRICS.stroke}px solid ${token.border}` } }, gantt),
      flow
    )

    const panel = h(
      'div',
      {
        style: {
          padding: 16,
          overflow: 'auto',
          minHeight: 0,
          borderLeft: mobile ? 'none' : `${METRICS.stroke}px solid ${token.border}`,
          borderTop: mobile ? `${METRICS.stroke}px solid ${token.border}` : 'none',
          maxHeight: mobile ? METRICS.inspectorHeight : undefined
        }
      },
      selectedCall === null
        ? h(Text, { size: 12, tone: 'secondary' }, '选一个调用查看参数与失败原因。')
        : h(CallInspector, { call: selectedCall.call, ref: selectedCall.ref, mobile })
    )

    return h(
      'div',
      {
        style: {
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: mobile ? '1fr' : METRICS.recordGrid,
          gridTemplateRows: mobile ? 'minmax(0, 1fr) auto' : undefined
        }
      },
      left,
      panel
    )
  })()

  return h(WorksetRoot, {},
    header,
    round === null
      ? null
      : h(LiveBar, {
          mode: liveMode,
          current: runningCall,
          totalCalls: round.totals.calls,
          blockedCount: round.totals.blocked,
          showBackToCurrent: false,
          mobile,
          onBackToCurrent: () => {}
        }),
    body
  )
}

export function Page(ctx: PluginPageContext): ReturnType<typeof h> {
  return h(RecordBody, { ctx })
}
