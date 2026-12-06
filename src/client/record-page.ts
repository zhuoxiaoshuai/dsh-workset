/**
 * 执行记录页（只读）：从会话日志重建一轮，画"步骤 → 调用"。
 *
 * 对齐设计（视觉规范 §5.13–5.19 / 体验规范 §1、§4）：
 * - 顶栏：标题 + 统计 + 视图切换 + 轮次下拉；移动端统计换第二行
 * - 常驻条：进行中/已结束/被拦下三态，用户手动滚动后出「回到当前」
 * - 流程视图：>8 步时已完成步骤折叠（失败/被拦下/中断永不折叠），末端挂提示
 * - 时序视图：整轮泳道 + 缩放；调用 >200 条退回虚拟列表
 * - 检查器：三标签（参数 / 声明 / 请求头），步骤级与调用级两种内容
 */
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import type { RoundStepView, RoundView as HostRound, RoundCallView as HostCall } from '../workset/round.ts'
import type { HeaderSummary } from '../workset/header.ts'
import { getJson, HostRequestError, WorksetRoot } from './host.ts'
import { pluginResolver, toCatalogEntry, type HostEntry, type PluginRef } from './catalog.ts'
import { Button, EmptyState, Select, Segmented, Skeleton, Text } from './ui/controls.ts'
import { METRICS } from './ui/metrics.ts'
import { CollapsedRow, Edge, StepNode, canCollapse, type CallRecord, type StepRecord } from './ui/record-flow.ts'
import { LiveBar, type LiveBarMode } from './ui/live-bar.ts'
import { LaneView, type LaneRow } from './ui/record-timeline.ts'
import { RecordInspector } from './record-inspector.ts'
import { VirtualList } from './ui/virtual-list.ts'
import { Icon, formatDuration, skipLinkProps, skipLinks } from './ui/primitives.ts'
import { token } from './ui/theme.ts'

interface RoundPayload { readonly round: HostRound; readonly latestTurn: number | null }
interface CatalogPayload { readonly entries: readonly HostEntry[] }
interface RoundsPayload { readonly turns: readonly { turn: number; steps: number; calls: number; failed: number; blocked: number; open: boolean }[] }
interface HeaderPayload { readonly header: HeaderSummary }

type Tier = 'wide' | 'mid' | 'narrow'
type View = 'flow' | 'timeline'

interface CallRow {
  readonly step: RoundStepView
  readonly call: HostCall
}

interface Ready {
  readonly round: HostRound
  readonly latestTurn: number | null
  readonly resolve: (tool: string) => PluginRef
}

type ViewState = { kind: 'loading' } | { kind: 'ready'; ready: Ready } | { kind: 'error'; message: string }

const POLL_MS = 500

/** 跳过链接锚点：流程容器 / 检查器 id。 */
export const RECORD_FLOW_ID = 'ws-record-flow'
export const RECORD_INSPECTOR_ID = 'ws-record-inspector'
const HEADER_CACHE_SIZE = 3
const MAX_VISIBLE_CALLS = 200
const STEP_SEED = 8

function tierOf(width: number): Tier {
  return width >= 1200 ? 'wide' : width >= 720 ? 'mid' : 'narrow'
}

function mmss(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return m === 0 ? `${s}s` : `${m}m${String(s).padStart(2, '0')}s`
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

/** 顶栏统计：`3 步 · 22 次调用` + 失败段（500 字重 + ✕ 图标）。 */
function Stats(props: { readonly steps: number; readonly calls: number; readonly failed: number; readonly blocked: number }): ReturnType<typeof h> {
  return h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit', fontSize: 13, color: token.textPrimary } },
    h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, `${props.steps} 步 · ${props.calls} 次调用`),
    props.failed === 0
      ? null
      : h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
          h('span', { style: { color: token.textSecondary } }, '·'),
          h(Icon, { name: 'cross', size: 12, style: { color: token.stateError } }),
          h('span', { style: { fontWeight: METRICS.weightMedium, fontVariantNumeric: 'tabular-nums' } }, `${props.failed} 失败`)),
    props.blocked === 0
      ? null
      : h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
          h('span', { style: { color: token.textSecondary } }, '·'),
          h(Icon, { name: 'blocked', size: 12, style: { color: token.textPrimary } }),
          h('span', { style: { fontWeight: METRICS.weightMedium, fontVariantNumeric: 'tabular-nums' } }, `${props.blocked} 被拦下`))
  )
}

/** 泳道图：整轮或单步共用，行 = 插件（≤6），块 = 调用。 */
function Lanes(props: {
  readonly calls: readonly HostCall[]
  readonly totalMs: number
  readonly pxPerMs: number
  readonly open: boolean
  readonly originEpoch: number | null
  readonly mobile: boolean
  readonly tier: Tier
  readonly width: number
  readonly selectedSeq: number | null
  readonly resolve: (tool: string) => PluginRef
  readonly onSelect: (seq: number) => void
}): ReturnType<typeof h> {
  const rows: LaneRow[] = []
  const byPlugin = new Map<string, LaneRow>()
  for (const call of props.calls) {
    const ref = props.resolve(call.tool)
    let row = byPlugin.get(ref.plugin)
    if (row === undefined) {
      row = { plugin: ref.plugin, displayName: ref.displayName, group: ref.group, icon: ref.icon, calls: [] }
      byPlugin.set(ref.plugin, row)
      rows.push(row)
    }
    (row.calls as CallRecord[]).push(toCallRecord(call, ref))
  }
  const panelWidth = props.tier === 'wide' ? 360 : props.tier === 'mid' ? 300 : 0
  return h(LaneView, {
    rows,
    totalMs: props.totalMs,
    pxPerMs: props.pxPerMs,
    nowMs: props.open ? Math.max(0, Date.now() - (props.originEpoch ?? Date.now())) : props.totalMs,
    mode: props.open ? 'running' : 'ended',
    approvals: [],
    selectedSeq: props.selectedSeq,
    mobile: props.mobile,
    scrollLeft: 0,
    viewportWidth: Math.max(320, props.width - panelWidth - 96),
    onScrollLeftChange: () => {},
    onSelect: props.onSelect
  })
}

function RecordBody(props: { readonly ctx: PluginPageContext }): ReturnType<typeof h> {
  const sessionId = props.ctx.conversationId
  const [turn, setTurn] = useState<number | null>(null)
  const [state, setState] = useState<ViewState>({ kind: 'loading' })
  const [turns, setTurns] = useState<RoundsPayload['turns']>([])
  const [view, setView] = useState<View>('flow')
  const [width, setWidth] = useState<number>(() => (typeof window === 'undefined' ? 1280 : window.innerWidth))
  const [selectedStep, setSelectedStep] = useState<number | null>(null)
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null)
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set<number>())
  const [expandedStep, setExpandedStep] = useState<number | null>(null)
  const [follow, setFollow] = useState(true)
  const [tick, setTick] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [announcement, setAnnouncement] = useState('')
  const [header, setHeader] = useState<HeaderSummary | null>(null)
  const [headerLoading, setHeaderLoading] = useState(false)

  const flowRef = useRef<HTMLDivElement | null>(null)
  const stepRefs = useRef(new Map<number, HTMLDivElement | null>())
  const headerCache = useRef(new Map<number, HeaderSummary>())
  const programmaticScroll = useRef(false)
  const lastFailures = useRef(0)
  const announcedTurn = useRef<number | null>(null)
  const tier = tierOf(width)
  const mobile = tier === 'narrow'

  useEffect(() => {
    const onResize = (): void => { setWidth(window.innerWidth) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // 取数：一轮 + 目录；目录同时用于把工具名映射到插件
  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    const load = async (quiet: boolean): Promise<void> => {
      if (!quiet) setState({ kind: 'loading' })
      try {
        const query = `sessionId=${encodeURIComponent(sessionId)}${turn === null ? '' : `&turn=${turn}`}`
        const [payload, catalog, index] = await Promise.all([
          getJson<RoundPayload>(`/plugins/workset/round?${query}`, controller.signal),
          getJson<CatalogPayload>('/plugins/workset/catalog', controller.signal),
          getJson<RoundsPayload>(`/plugins/workset/rounds?sessionId=${encodeURIComponent(sessionId)}`, controller.signal)
        ])
        if (!alive) return
        const entries = catalog.entries.map(toCatalogEntry)
        setTurns(index.turns)
        setState({
          kind: 'ready',
          ready: { round: payload.round, latestTurn: payload.latestTurn, resolve: pluginResolver(entries) }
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

  const open = state.kind === 'ready' && state.ready.round.open
  const visible = props.ctx.visible !== false
  useEffect(() => {
    if (!open || !visible) return
    const id = window.setTimeout(() => setTick(value => value + 1), POLL_MS)
    return () => window.clearTimeout(id)
  }, [open, visible, tick, state])

  const round = state.kind === 'ready' ? state.ready.round : null
  const steps = round?.steps ?? []
  const resolve = state.kind === 'ready' ? state.ready.resolve : pluginResolver([])

  const stepRecords = useMemo(() => steps.map(step => ({
    record: {
      index: step.index,
      status: step.status,
      startedAt: step.startedAt,
      durationMs: step.durationMs,
      calls: step.calls.map(call => toCallRecord(call, resolve(call.tool))),
      ...(step.edgeLabel === undefined ? {} : { edgeLabel: step.edgeLabel })
    } satisfies StepRecord,
    source: step
  })), [steps, resolve])

  // 「回到当前」：本轮未收口时，新调用出现后滚到最后一个进行中的步骤
  const currentStepIndex = ((): number | null => {
    if (round === null || !round.open) return null
    for (const step of round.steps) if (step.calls.some(call => call.status === 'running')) return step.index
    return round.steps.at(-1)?.index ?? null
  })()
  useEffect(() => {
    if (!follow || currentStepIndex === null) return
    const el = stepRefs.current.get(currentStepIndex)
    if (el === null || el === undefined) return
    programmaticScroll.current = true
    el.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'auto' })
    const id = window.setTimeout(() => { programmaticScroll.current = false }, 120)
    return () => window.clearTimeout(id)
  }, [follow, currentStepIndex, steps.length])

  // 播报：轮次切换（普通）、失败出现（立即）、折叠切换（普通）
  const failures = round?.totals.failed ?? 0
  useEffect(() => {
    if (round === null || round.turn === null) return
    if (announcedTurn.current === round.turn) return
    announcedTurn.current = round.turn
    setAnnouncement(`第 ${round.turn} 轮，${round.steps.length} 步，${round.totals.calls} 次调用${round.totals.failed === 0 ? '' : `，${round.totals.failed} 失败`}`)
  }, [round])

  useEffect(() => {
    if (round === null) return
    if (failures > lastFailures.current) {
      setAnnouncement('')
      setAnnouncement(`第 ${round.turn ?? 0} 轮出现失败，共 ${failures} 次`)
    }
    lastFailures.current = failures
  }, [failures, round])

  const headerFor = (seq: number | null): void => {
    if (state.kind !== 'ready') return
    if (seq === null) return
    const cached = headerCache.current.get(seq)
    if (cached !== undefined) { setHeader(cached); return }
    setHeaderLoading(true)
    void getJson<HeaderPayload>(`/plugins/workset/header?sessionId=${encodeURIComponent(sessionId)}&seq=${seq}`)
      .then(payload => {
        headerCache.current.set(seq, payload.header)
        if (headerCache.current.size > HEADER_CACHE_SIZE) {
          const oldest = headerCache.current.keys().next().value
          if (oldest !== undefined) headerCache.current.delete(oldest)
        }
        setHeader(payload.header)
      })
      .catch(() => { setHeader(null) })
      .finally(() => { setHeaderLoading(false) })
  }

  const selectedCall = ((): { call: HostCall; pluginRef: PluginRef } | null => {
    if (round === null || selectedSeq === null) return null
    for (const step of round.steps) {
      for (const call of step.calls) if (call.seq === selectedSeq) return { call, pluginRef: resolve(call.tool) }
    }
    return null
  })()

  const selectedStepView: RoundStepView | null = round !== null && selectedStep !== null
    ? (round.steps.find(step => step.index === selectedStep) ?? null)
    : null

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
        return {
          seq: call.seq,
          pluginDisplayName: resolve(call.tool).displayName,
          tool: call.tool,
          startedAt: (round.originEpoch ?? Date.now()) + (call.startedAt ?? 0)
        }
      }
    }
    return null
  })()

  const turnOptions = turns.map(item => ({
    value: String(item.turn),
    label: `第 ${item.turn} 轮${item.open ? ' · 进行中' : ''}`,
    sub: `${item.calls} 次调用${item.failed === 0 ? '' : ` · ${item.failed} 失败`}`
  }))
  const currentTurnValue = String(round?.turn ?? turn ?? '')

  // 视图切换与轮次下拉（桌面在顶栏右侧；移动端标题行只有轮次）
  const controls = h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flex: 'none' } },
    mobile
      ? null
      : h(Segmented, {
          label: '视图',
          width: 128,
          value: view,
          onChange: next => setView(next as View),
          options: [{ value: 'flow', label: '流程' }, { value: 'timeline', label: '时序' }]
        }),
    h('span', { style: { width: mobile ? 120 : 140 } },
      h(Select, {
        label: '轮次',
        placeholder: '最新一轮',
        value: currentTurnValue === '' ? null : currentTurnValue,
        options: turnOptions,
        width: '100%',
        onChange: next => {
          setTurn(Number(next))
          setSelectedCallSeqReset()
        }
      })
    )
  )

  function setSelectedCallSeqReset(): void {
    setSelectedStep(null)
    setSelectedSeq(null)
    setHeader(null)
  }

  const topbar = h(
    'header',
    {
      style: {
        display: 'flex',
        flexDirection: mobile ? 'column' : 'row',
        alignItems: mobile ? 'stretch' : 'center',
        gap: mobile ? 0 : 12,
        height: mobile ? undefined : METRICS.topbarHeight,
        padding: mobile ? '0 16px' : '0 24px',
        flex: 'none',
        boxSizing: 'border-box',
        borderBottom: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 8, height: mobile ? METRICS.topbarHeightMobile : undefined } },
      h(Text, { size: 15, weight: 500 }, '执行记录'),
      mobile ? null : h('span', { style: { flex: 1 } }),
      mobile ? h('span', { style: { flex: 1 } }) : null,
      controls
    ),
    mobile
      ? h('div', { style: { height: 28, display: 'flex', alignItems: 'center' } },
          round === null ? null : h(Stats, { steps: steps.length, calls: round.totals.calls, failed: round.totals.failed, blocked: round.totals.blocked }))
      : round === null ? null : h(Stats, { steps: steps.length, calls: round.totals.calls, failed: round.totals.failed, blocked: round.totals.blocked })
  )

  const onFlowScroll = (): void => {
    if (programmaticScroll.current) return
    setFollow(false)
  }

  const onFlowKeyDown = (event: KeyboardEvent): void => {
    if (steps.length === 0) return
    const index = selectedStep === null ? -1 : steps.findIndex(step => step.index === selectedStep)
    if (event.key === 'Escape') {
      setSelectedCallSeqReset()
      return
    }
    if (event.key === 'Home') { setSelectedStep(steps[0]!.index); return }
    if (event.key === 'End') { setSelectedStep(steps.at(-1)!.index); return }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      const delta = event.key === 'ArrowRight' ? 1 : -1
      const nextIndex = index === -1 ? 0 : Math.min(steps.length - 1, Math.max(0, index + delta))
      const next = steps[nextIndex]!.index
      setSelectedStep(next)
      stepRefs.current.get(next)?.focus()
    }
  }

  const body = ((): ReturnType<typeof h> => {
    if (state.kind === 'loading') {
      return h('div', { style: { padding: 24 } }, h(Skeleton, { rows: 3, height: METRICS.stepHeaderHeight }))
    }
    if (state.kind === 'error') {
      return h('div', { style: { padding: 24 } },
        h(EmptyState, {
          icon: 'warning',
          text: '取不到这一轮',
          sub: state.message,
          action: h(Button, { variant: 'secondary', onClick: () => setTick(value => value + 1), children: '重试' })
        })
      )
    }
    if (steps.length === 0) {
      return h('div', { style: { padding: 24 } },
        h(EmptyState, {
          icon: 'plugin-tool-search',
          text: '这一轮还没有工具调用',
          sub: '先在预设页确认一次工作集，模型才会按方案去选工具。',
          action: h(Button, { variant: 'secondary', onClick: () => props.ctx.actions?.openTab?.('plan'), children: '先去配置预设' })
        })
      )
    }

    const renderStep = (step: RoundStepView): ReturnType<typeof h> => {
      const record = stepRecords.find(item => item.source.index === step.index)?.record
      if (record === undefined) return h('span', {})
      const isCollapsed = collapsed.has(step.index)
      if (steps.length > STEP_SEED && canCollapse(record) && !isCollapsed) {
        return h(CollapsedRow, {
          key: `collapsed-${step.index}`,
          step: record,
          expanded: false,
          mobile,
          onToggle: (index: number) => {
            setCollapsed(previous => new Set([...previous, index]))
            setAnnouncement(`第 ${index} 步已折叠`)
          }
        })
      }
      return h(StepNode, {
        key: `step-${step.index}`,
        step: record,
        selected: selectedStep === step.index && selectedSeq === null,
        selectedCallSeq: selectedSeq,
        mobile,
        expanded: expandedStep === step.index,
        onSelect: (index: number) => { setSelectedStep(index); setSelectedSeq(null) },
        onSelectCall: (seq: number) => { setSelectedSeq(seq); setSelectedStep(step.index) },
        onToggleExpand: (index: number) => { setSelectedStep(index); setExpandedStep(current => current === index ? null : index) },
        nodeRef: (el: HTMLDivElement | null) => { stepRefs.current.set(step.index, el) }
      })
    }

    const expandedCalls = ((): { calls: readonly HostCall[]; totalMs: number } | null => {
      if (expandedStep === null) return null
      const step = steps.find(item => item.index === expandedStep)
      if (step === undefined) return null
      const totalMs = Math.max(600, step.durationMs ?? 0, ...step.calls.map(call => (call.startedAt ?? 0) + (call.durationMs ?? 0)))
      return { calls: step.calls, totalMs }
    })()

    const stepRow = h(
      'div',
      {
        ref: flowRef,
        tabIndex: 0,
        onScroll: onFlowScroll,
        onKeyDown: onFlowKeyDown,
        role: 'region',
        'aria-label': '步骤流程',
        style: {
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: 24,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          outline: 'none'
        }
      },
      ...steps.flatMap((step, index) => {
        const record = stepRecords.find(item => item.source.index === step.index)?.record
        const node = renderStep(step)
        if (index === 0) return [node]
        return [h(Edge, { key: `edge-${step.index}`, label: record?.edgeLabel, length: mobile ? METRICS.stepGapTablet : METRICS.edgeLength }), node]
      }),
      steps.length > STEP_SEED
        ? h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8, marginLeft: 16, flex: 'none' } },
            h(Text, { size: 12, tone: 'secondary' }, `已超过 ${STEP_SEED} 步，切时序更合适`),
            h(Button, { variant: 'text', onClick: () => setView('timeline'), children: '切到时序' })
          )
        : null
    )

    // 「展开甘特」就地铺开（不换视图），与顶栏的整轮视图切换是两件事
    const stepGantt = expandedCalls === null || round === null
      ? null
      : h(
          'div',
          {
            style: {
              flex: 'none',
              borderTop: `${METRICS.stroke}px solid ${token.border}`,
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              height: 200,
              boxSizing: 'border-box',
              background: token.surfacePage
            }
          },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h(Text, { size: 12, tone: 'secondary' }, `第 ${expandedStep} 步 · 时序`),
            h('span', { style: { flex: 1 } }),
            h(Button, { variant: 'text', onClick: () => setExpandedStep(null), children: '收起甘特' })
          ),
          h('div', { style: { flex: 1, minHeight: 0, overflow: 'hidden' } },
            h(Lanes, {
              calls: expandedCalls.calls,
              totalMs: expandedCalls.totalMs,
              pxPerMs: 0.08 * zoom,
              open: round.open,
              originEpoch: round.originEpoch,
              mobile,
              tier,
              width,
              selectedSeq,
              resolve,
              onSelect: seq => setSelectedSeq(seq)
            })
          )
        )

    const flowPane = h(
      'div',
      { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
      stepRow,
      stepGantt
    )

    const callRows = (() => {
      const rows: CallRow[] = []
      for (const step of steps) for (const call of step.calls) rows.push({ step, call })
      return rows
    })()

    const timelinePane = ((): ReturnType<typeof h> => {
      if (round === null) return h('span', {})
      if (callRows.length > MAX_VISIBLE_CALLS) {
        // 超过 200 条：顺序列表虚拟化（设计 §6.1），仍可选中调用看检查器
        return h(
          'div',
          { style: { flex: 1, minHeight: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 8 } },
          h(Text, { size: 12, tone: 'secondary' }, `本轮 ${callRows.length} 次调用，已启用虚拟列表`),
          h(VirtualList<CallRow>, {
            items: callRows,
            rowHeight: 32,
            viewportHeight: 520,
            label: '调用列表',
            getKey: item => String(item.call.seq),
            focusedIndex: selectedSeq === null ? null : callRows.findIndex(item => item.call.seq === selectedSeq),
            onFocusIndexChange: index => { const row = callRows[index]; if (row !== undefined) { setSelectedSeq(row.call.seq); setSelectedStep(row.step.index) } },
            renderRow: (item: CallRow) => {
              const ref = resolve(item.call.tool)
              return h(
                'button',
                {
                  type: 'button',
                  onClick: () => { setSelectedSeq(item.call.seq); setSelectedStep(item.step.index) },
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    width: '100%',
                    height: 32,
                    padding: '0 8px',
                    border: 'none',
                    borderBottom: `${METRICS.stroke}px solid ${token.border}`,
                    background: item.call.seq === selectedSeq ? token.surfaceInset : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: 'inherit',
                    fontSize: 12,
                    color: token.textPrimary
                  }
                },
                h('span', { style: { width: 40, color: token.textSecondary } }, `#${item.call.seq}`),
                h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${ref.displayName} · ${item.call.tool}`),
                h('span', { style: { fontVariantNumeric: 'tabular-nums', color: token.textSecondary } },
                  item.call.durationMs === null ? item.call.status : formatDuration(item.call.durationMs))
              )
            }
          })
        )
      }

      const totalMs = Math.max(1000, round.durationMs ?? 0, ...callRows.map(row => (row.call.startedAt ?? 0) + (row.call.durationMs ?? 0)))
      const pxPerMs = 0.04 * zoom
      const pluginCount = new Set(callRows.map(row => resolve(row.call.tool).plugin)).size
      return h(
        'div',
        { style: { flex: 1, minHeight: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h(Text, { size: 12, tone: 'secondary' }, `整轮时序 · ${pluginCount} 个插件`),
          h('span', { style: { flex: 1 } }),
          mobile ? null : h(Button, { variant: 'text', onClick: () => setZoom(value => Math.max(0.5, value / 1.5)), children: '缩小' }),
          mobile ? null : h(Button, { variant: 'text', onClick: () => setZoom(value => Math.min(4, value * 1.5)), children: '放大' })
        ),
        h('div', { style: { overflow: 'hidden', flex: 1, minHeight: 0 } },
          h(Lanes, {
            calls: callRows.map(row => row.call),
            totalMs,
            pxPerMs,
            open: round.open,
            originEpoch: round.originEpoch,
            mobile,
            tier,
            width,
            selectedSeq,
            resolve,
            onSelect: seq => setSelectedSeq(seq)
          })
        )
      )
    })()

    const inspectorLevel: 'call' | 'step' | null = selectedCall !== null ? 'call' : (selectedStepView !== null ? 'step' : null)

    const inspector = h(
      'aside',
      {
        id: RECORD_INSPECTOR_ID,
        'aria-label': '检查器',
        style: {
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          background: token.surfacePanel,
          borderLeft: mobile ? 'none' : `${METRICS.stroke}px solid ${token.border}`,
          borderTop: mobile ? `${METRICS.stroke}px solid ${token.border}` : 'none',
          borderTopLeftRadius: mobile ? 'var(--ws-radius-lg)' : undefined,
          borderTopRightRadius: mobile ? 'var(--ws-radius-lg)' : undefined,
          height: mobile ? '60vh' : undefined
        }
      },
      mobile
        ? h('div', { style: { display: 'flex', justifyContent: 'center', padding: '8px 0 0' } },
            h('span', { 'aria-hidden': 'true', style: { width: 36, height: 4, borderRadius: 2, background: token.border } }))
        : null,
      inspectorLevel === null
        ? h('div', { style: { padding: 16 } }, h(Text, { size: 12, tone: 'secondary' }, '选中一个步骤或调用查看细节。'))
        : h(RecordInspector, {
            level: inspectorLevel,
            call: selectedCall,
            step: selectedStepView,
            mobile,
            resolve,
            header,
            headerLoading,
            onRequestHeader: () => headerFor(selectedCall?.call.seq ?? null)
          })
    )

    return h(
      'div',
      {
        style: {
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: mobile ? '1fr' : (tier === 'mid' ? METRICS.recordGridTablet : METRICS.recordGrid),
          gridTemplateRows: mobile ? 'minmax(0, 1fr) auto' : undefined
        }
      },
      h('div', { id: RECORD_FLOW_ID, style: { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 } },
        view === 'flow' ? flowPane : timelinePane
      ),
      inspector
    )
  })()

  const recordReady = state.kind === 'ready' && steps.length > 0
  const recordSkipLinks = skipLinks(recordReady, [
    { href: `#${RECORD_FLOW_ID}`, label: '跳到流程' },
    { href: `#${RECORD_INSPECTOR_ID}`, label: '跳到检查器' }
  ])

  return h(WorksetRoot, {},
    ...recordSkipLinks.map(link => h('a', skipLinkProps(link.href, link.label))),
    topbar,
    round === null
      ? null
      : h(LiveBar, {
          mode: liveMode,
          current: runningCall,
          totalCalls: round.totals.calls,
          blockedCount: round.totals.blocked,
          showBackToCurrent: !follow && currentStepIndex !== null,
          mobile,
          onBackToCurrent: () => {
            setFollow(true)
            stepRefs.current.get(currentStepIndex ?? 0)?.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'auto' })
          }
        }),
    body,
    h('div', { role: 'status', 'aria-live': 'polite', style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' } }, announcement)
  )
}

export function Page(ctx: PluginPageContext): ReturnType<typeof h> {
  return h(RecordBody, { ctx })
}
