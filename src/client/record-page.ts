/**
 * 执行记录页（只读）：从会话日志重建一轮，画"步骤 → 调用"。
 *
 * 对齐设计（视觉规范 §5.13–5.19 / 体验规范 §1、§4）：
 * - 顶栏：标题 + 统计 + 视图切换 + 轮次下拉；移动端统计换第二行
 * - 常驻条：进行中/已结束/被拦下三态，用户手动滚动后出「回到当前」
 * - 流程视图：>8 步时已完成步骤折叠（失败/被拦下/中断永不折叠），末端挂提示
 * - 时序视图：整轮泳道 + 缩放；调用 >200 条退回虚拟列表
 * - 检查器：四标签（概览 / 参数或输入 / 结果 / 上下文），步骤级与调用级两种内容
 */
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import type { WorksetView } from './view-tabs.ts'
import { viewPanelProps } from './view-tabs.ts'
import { WorksetTopbar } from './ui/workset-header.ts'
import type { RoundStepView, RoundView as HostRound, RoundCallView as HostCall } from '../workset/round.ts'
import type { WorksetCallDetail } from '../workset/call-detail.ts'
import type { WorksetStepDetail } from '../workset/step-detail.ts'
import { getJson, HostRequestError, postNoContent, WorksetRoot } from './host.ts'
import { pluginResolver, toCatalogEntry, type HostEntry, type PluginRef } from './catalog.ts'
import type { CatalogEntry } from './ui/plan-canvas.ts'
import type { WorksetPlanData } from '../workset/types.ts'
import { buildPluginDetail, type PluginDetailView } from './plugin-detail.ts'
import { Button, EmptyState, Select, Segmented, Skeleton, Text } from './ui/controls.ts'
import { METRICS } from './ui/metrics.ts'
import { CollapsedRow, Edge, StepNode, canCollapse, type CallRecord, type StepRecord } from './ui/record-flow.ts'
import { LiveBar, type LiveBarMode } from './ui/live-bar.ts'
import { LaneView, type LaneRow } from './ui/record-timeline.ts'
import { RecordInspector, type InspectorDetail } from './record-inspector.ts'
import { VirtualList } from './ui/virtual-list.ts'
import { useContainerWidth } from './ui/container-width.ts'
import { readViewMemory, rememberActiveSession, writeViewMemory } from './ui/view-memory.ts'
import { Notice } from './ui/detail-section.ts'
import { Icon, ellipsisStyle, formatDuration, skipLinkProps, skipLinks } from './ui/primitives.ts'
import { token } from './ui/theme.ts'
import { groupColor } from './ui/theme.ts'

interface RoundPayload { readonly round: HostRound; readonly latestTurn: number | null; readonly plan: WorksetPlanData | null }
interface CatalogPayload { readonly entries: readonly HostEntry[] }
interface RoundsPayload { readonly turns: readonly { turn: number; steps: number; calls: number; failed: number; blocked: number; open: boolean }[] }
interface ChangesSummaryFile {
  readonly path: string
  readonly display: string
  readonly added: number
  readonly deleted: number
  readonly binary?: boolean
  readonly oversized?: boolean
}
interface ChangesSummary {
  readonly turn: number
  readonly files: readonly ChangesSummaryFile[]
  readonly total: number
  readonly added: number
  readonly deleted: number
}
interface ChangesState {
  readonly summary: ChangesSummary
  readonly seq: number
}
interface CallDetailPayload { readonly detail: WorksetCallDetail }
interface StepDetailPayload { readonly detail: WorksetStepDetail }

type Tier = 'wide' | 'mid' | 'narrow'
type View = 'flow' | 'timeline'

interface CallRow {
  readonly step: RoundStepView
  readonly call: HostCall
}

interface Ready {
  readonly round: HostRound
  readonly latestTurn: number | null
  readonly plan: WorksetPlanData | null
  readonly entries: readonly CatalogEntry[]
  readonly resolve: (tool: string) => PluginRef
}

type ViewState = { kind: 'loading' } | { kind: 'ready'; ready: Ready } | { kind: 'error'; message: string }

const POLL_MS = 500
const DETAIL_POLL_MS = 2000
const DETAIL_CACHE_SIZE = 50
/** 首屏打开时宿主可能还没把会话挂到当前进程，先短等再报错。 */
const SESSION_RETRY_MS = 600
const SESSION_RETRIES = 8

/** 跳过链接锚点：流程容器 / 检查器 id。 */
export const RECORD_FLOW_ID = 'ws-record-flow'
export const RECORD_INSPECTOR_ID = 'ws-record-inspector'
const MAX_VISIBLE_CALLS = 200
const STEP_SEED = 8

function tierOf(width: number): Tier {
  return width >= 1200 ? 'wide' : width >= 720 ? 'mid' : 'narrow'
}

/**
 * 时序默认适配视口：不让固定 40px/s 把 30 秒的一轮撑到 1200px 以外。
 * 返回每毫秒像素数；用户放大时再按 zoom 叠乘。
 */
export function fitPxPerMs(totalMs: number, viewportWidth: number, maxPxPerMs: number): number {
  if (totalMs <= 0) return maxPxPerMs
  return Math.min(maxPxPerMs, Math.max(160, viewportWidth - 40) / totalMs)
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

/** 改动文件动作的 query；index 必须是 summary files 里的原始下标。 */
export function changesActionPath(sessionId: string, seq: number, index: number, action: 'open' | 'reveal'): string {
  const query = new URLSearchParams({
    sessionId,
    seq: String(seq),
    index: String(index),
    action
  })
  return `/api/changes.open?${query.toString()}`
}

/** 宿主 409/404/400 的局部提示：不把整条改动摘要打成错误态。 */
export function changesActionNotice(error: unknown, action: 'open' | 'reveal'): string {
  const verb = action === 'open' ? '打开' : '定位'
  if (error instanceof HostRequestError) {
    if (error.code === 'http-409') return `宿主桌面端不可用，无法${verb}文件；请在桌面端操作，或直接复制路径。`
    if (error.code === 'http-404') return '改动摘要或文件已失效，请刷新后重试。'
    if (error.code === 'http-400') return '文件参数不合法，无法执行这个动作。'
  }
  return error instanceof Error ? error.message : `${verb}失败`
}

/** 轮次附加：宿主 workspace/changes 汇总；一次改动一个文件行，每个文件可打开/定位。 */
export function ChangesBar(props: {
  readonly changes: ChangesSummary
  readonly seq: number
  readonly sessionId: string
  readonly mobile: boolean
}): ReturnType<typeof h> {
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const names = props.changes.files.slice(0, 3).map(file => file.display)
  const more = Math.max(0, props.changes.files.length - names.length)
  const run = (index: number, action: 'open' | 'reveal'): void => {
    const key = `${index}:${action}`
    setPending(key)
    setError(null)
    void postNoContent(changesActionPath(props.sessionId, props.seq, index, action))
      .catch((reason: unknown) => setError(changesActionNotice(reason, action)))
      .finally(() => setPending(current => current === key ? null : current))
  }
  return h(
    'div',
    {
      role: 'status',
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        padding: props.mobile ? '4px 16px' : '4px 24px',
        flex: 'none',
        borderBottom: `${METRICS.stroke}px solid ${token.border}`,
        background: token.surfaceInset,
        minWidth: 0
      }
    },
    h(
      'details',
      { style: { minWidth: 0 } },
      h(
        'summary',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
            cursor: 'pointer',
            listStyle: 'none'
          }
        },
        h(Text, { size: 12, tone: 'secondary' }, `本轮改动 ${props.changes.total} 文件`),
        h(Text, { size: 11, mono: true, tone: 'secondary' }, `+${props.changes.added} −${props.changes.deleted}`),
        names.length === 0
          ? null
          : h(Text, { size: 11, mono: true, tone: 'secondary', style: { ...ellipsisStyle, flex: 1 } },
            `${names.join('、')}${more > 0 ? ` +${more}` : ''}`),
        h('span', { style: { flex: 1 } }),
        names.length === 0
          ? null
          : h(Icon, { name: 'chevron', size: 12, style: { color: token.textSecondary, transform: 'rotate(90deg)' } })
      ),
      props.changes.files.length === 0
        ? null
        : h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 0 2px' } },
            props.changes.files.map((file, index) =>
              h(
                'div',
                {
                  key: `${file.path}:${index}`,
                  style: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 6, minWidth: 0 }
                },
                h('span', {
                  title: file.path,
                  style: {
                    flex: '1 1 180px',
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)',
                    fontSize: 11,
                    color: token.textPrimary
                  }
                }, file.display),
                h(Text, { size: 11, mono: true, tone: 'secondary' }, `+${file.added} −${file.deleted}`),
                file.binary === true ? h(Text, { size: 12, tone: 'secondary' }, '二进制') : null,
                file.oversized === true ? h(Text, { size: 12, tone: 'secondary' }, '过大') : null,
                h(Button, {
                  variant: 'text',
                  label: `打开 ${file.display}`,
                  loading: pending === `${index}:open`,
                  onClick: () => run(index, 'open'),
                  children: '打开'
                }),
                h(Button, {
                  variant: 'text',
                  label: `定位 ${file.display}`,
                  loading: pending === `${index}:reveal`,
                  onClick: () => run(index, 'reveal'),
                  children: '定位'
                })
              )
            )
          ),
      error === null ? null : h(Notice, { text: error, tone: 'error' })
    )
  )
}

/** 泳道图：一次调用一行，每行一个块；同插件也分行，不再按插件合并成一条泳道。 */
function Lanes(props: {
  readonly calls: readonly HostCall[]
  readonly totalMs: number
  readonly pxPerMs: number
  readonly open: boolean
  readonly originEpoch: number | null
  readonly mobile: boolean
  readonly width: number
  readonly selectedSeq: number | null
  readonly resolve: (tool: string) => PluginRef
  readonly onSelect: (seq: number) => void
  /** 横向滚动位置（W-27）：由页面持有，缩放后按时间位置恢复。 */
  readonly scrollLeft: number
  readonly onScrollLeftChange: (next: number) => void
  readonly onPluginDetail?: (plugin: string) => void
}): ReturnType<typeof h> {
  const rows: LaneRow[] = props.calls.map(call => {
    const ref = props.resolve(call.tool)
    return {
      id: `${ref.plugin}:${call.seq}`,
      plugin: ref.plugin,
      displayName: ref.displayName,
      group: ref.group,
      icon: ref.icon,
      calls: [toCallRecord(call, ref)],
    }
  })
  return h(LaneView, {
    rows,
    totalMs: props.totalMs,
    pxPerMs: props.pxPerMs,
    nowMs: props.open ? Math.max(0, Date.now() - (props.originEpoch ?? Date.now())) : props.totalMs,
    mode: props.open ? 'running' : 'ended',
    approvals: [],
    selectedSeq: props.selectedSeq,
    mobile: props.mobile,
    scrollLeft: props.scrollLeft,
    // 视口宽由页面量容器后给（W-27），这里不再二次扣减
    viewportWidth: Math.max(320, props.width),
    onScrollLeftChange: props.onScrollLeftChange,
    onSelect: props.onSelect,
    ...(props.onPluginDetail === undefined ? {} : { onPluginDetail: props.onPluginDetail })
  })
}

interface PluginTotal {
  readonly plugin: string
  readonly label: string
  readonly calls: number
  readonly failed: number
  readonly tools: readonly string[]
  readonly icon: PluginRef['icon']
  readonly group: PluginRef['group']
}

/** 预设里关闭“在记录页显示”的插件；缺省全部可见。 */
export function hiddenPluginsOf(plan: WorksetPlanData | null): readonly string[] {
  if (plan === null) return []
  return plan.entries.filter(entry => entry.recordVisible === false).map(entry => entry.plugin)
}

/** 按插件集合裁剪步骤；没有调用的步骤整条移除，状态按剩余调用重算。 */
export function filterSteps(steps: readonly RoundStepView[], hide: ReadonlySet<string>, resolve: (tool: string) => PluginRef): readonly RoundStepView[] {
  if (hide.size === 0) return steps
  return steps
    .map((step): RoundStepView | null => {
      const calls = step.calls.filter(call => !hide.has(resolve(call.tool).plugin))
      if (calls.length === 0) return null
      const status: RoundStepView['status'] = calls.some(call => call.status === 'running')
        ? 'running'
        : calls.some(call => call.status === 'blocked')
          ? 'has-blocked'
          : calls.some(call => call.status === 'failed')
            ? 'has-failed'
            : 'done'
      return { ...step, status, calls }
    })
    .filter((step): step is RoundStepView => step !== null)
}

/** 本轮按插件聚合；调用数为 0 的插件不进摘要，避免方案里没执行的插件占位。 */
export function pluginTotals(steps: readonly RoundStepView[], resolve: (tool: string) => PluginRef): readonly PluginTotal[] {
  const byPlugin = new Map<string, PluginTotal>()
  for (const step of steps) {
    for (const call of step.calls) {
      const ref = resolve(call.tool)
      const current = byPlugin.get(ref.plugin) ?? {
        plugin: ref.plugin,
        label: ref.displayName,
        calls: 0,
        failed: 0,
        tools: [],
        icon: ref.icon,
        group: ref.group
      }
      byPlugin.set(ref.plugin, {
        ...current,
        calls: current.calls + 1,
        failed: current.failed + (call.status === 'failed' ? 1 : 0),
        tools: current.tools.includes(call.tool) ? current.tools : [...current.tools, call.tool]
      })
    }
  }
  return [...byPlugin.values()].sort((a, b) => b.calls - a.calls || a.label.localeCompare(b.label))
}

/**
 * 插件摘要：一行一个插件，展示调用数、失败数与工具清单；点击按插件筛选。
 * 「未归类工具」不是真实插件，只是无法按命名空间归属的工具集合，卡片里直接把工具名列出来。
 */
function PluginFilterBar(props: {
  readonly totals: readonly PluginTotal[]
  readonly value: string | null
  readonly totalCalls: number
  readonly onChange: (plugin: string | null) => void
}): ReturnType<typeof h> | null {
  if (props.totals.length === 0) return null
  const card = (
    plugin: string | null,
    label: string,
    calls: number,
    failed: number,
    tools: readonly string[],
    icon: PluginRef['icon'],
    group: PluginRef['group']
  ): ReturnType<typeof h> => {
    const active = props.value === plugin
    const toolText = tools.length === 0
      ? '本轮全部插件'
      : `${tools.slice(0, 2).join('、')}${tools.length > 2 ? ` +${tools.length - 2}` : ''}`
    return h(
      'button',
      {
        type: 'button',
        'aria-pressed': active ? 'true' : 'false',
        title: tools.length > 0 ? tools.join('、') : undefined,
        onClick: () => props.onChange(plugin),
        style: {
          flex: 'none',
          width: plugin === null ? 148 : 188,
          padding: '8px 10px',
          borderRadius: 'var(--ws-radius-md)',
          border: `${active ? METRICS.strokeStrong : METRICS.stroke}px solid ${active ? token.textPrimary : token.border}`,
          background: active ? token.surfaceInset : token.surfacePanel,
          color: token.textPrimary,
          fontFamily: 'inherit',
          cursor: 'pointer',
          textAlign: 'left',
          display: 'flex',
          flexDirection: 'column',
          gap: 3
        }
      },
      h('span', { style: { display: 'flex', alignItems: 'center', gap: 6, width: '100%' } },
        plugin === null
          ? h(Text, { size: 13, weight: 500 }, label)
          : h(Icon, { name: icon, size: 14, style: { color: groupColor[group], flex: 'none' } }),
        plugin === null ? null : h('span', { style: { ...ellipsisStyle, flex: 1 } }, h(Text, { size: 13, weight: 500 }, label)),
        h('span', { style: { flex: 'none' } },
          h(Text, { size: 11, mono: true, tabular: true, tone: 'secondary' }, `${calls} 次`))
      ),
      h('span', { style: { display: 'flex', alignItems: 'center', gap: 4, width: '100%' } },
        h('span', { style: { ...ellipsisStyle, flex: 1 } },
          h(Text, { size: 11, mono: plugin !== null && plugin !== 'other', tone: 'secondary' }, toolText)),
        failed > 0
          ? h(Text, { size: 12, weight: 500, style: { color: token.stateError } }, `${failed} 失败`)
          : null
      )
    )
  }
  return h(
    'div',
    {
      role: 'group',
      'aria-label': '插件执行摘要',
      style: {
        display: 'flex',
        alignItems: 'stretch',
        gap: 8,
        padding: '8px 16px',
        flex: 'none',
        overflowX: 'auto',
        borderBottom: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    card(null, '全部', props.totalCalls, props.totals.reduce((sum, item) => sum + item.failed, 0), [], 'plugin-tool-search', 'tool'),
    ...props.totals.map(item => card(item.plugin, item.label, item.calls, item.failed, item.tools, item.icon, item.group))
  )
}

function RecordBody(props: {
  readonly ctx: PluginPageContext
  readonly worksetView?: WorksetView
  readonly onViewChange?: (next: WorksetView) => void
}): ReturnType<typeof h> {
  const sessionId = props.ctx.conversationId
  const [turn, setTurn] = useState<number | null>(null)
  const [state, setState] = useState<ViewState>({ kind: 'loading' })
  const [turns, setTurns] = useState<RoundsPayload['turns']>([])
  const [view, setView] = useState<View>('flow')
  // 窄宽档量的是视图根容器（W-05），不是 window：侧栏折叠/分栏都不触发 window resize
  const rootRef = useRef<HTMLDivElement | null>(null)
  const width = useContainerWidth(rootRef)
  const [selectedStep, setSelectedStep] = useState<number | null>(null)
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null)
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set<number>())
  const [expandedStep, setExpandedStep] = useState<number | null>(null)
  const [follow, setFollow] = useState(true)
  const [tick, setTick] = useState(0)
  const [zoom, setZoom] = useState(1)
  // 时序横向滚动（W-27）：位置以「时间」为准，缩放后按 anchorMs 复原（VX-02 第 3 点）
  const [laneScroll, setLaneScroll] = useState(0)
  const laneAnchorMs = useRef(0)
  const [announcement, setAnnouncement] = useState('')
  const [callDetail, setCallDetail] = useState<InspectorDetail>({ kind: 'loading' })
  const [stepDetail, setStepDetail] = useState<InspectorDetail>({ kind: 'loading' })
  const [detailTick, setDetailTick] = useState(0)
  const [pluginFilter, setPluginFilter] = useState<string | null>(null)
  const [selectedPlugin, setSelectedPlugin] = useState<string | null>(null)
  const [showHidden, setShowHidden] = useState(false)
  const [changes, setChanges] = useState<ChangesState | null>(null)

  const flowRef = useRef<HTMLDivElement | null>(null)
  const stepRefs = useRef(new Map<number, HTMLDivElement | null>())
  const callDetailCache = useRef(new Map<number, WorksetCallDetail>())
  const stepDetailCache = useRef(new Map<string, WorksetStepDetail>())
  const programmaticScroll = useRef(false)
  const lastFailures = useRef(0)
  const announcedTurn = useRef<number | null>(null)
  const tier = tierOf(width)
  const mobile = tier === 'narrow'

  // 视图保活（W-04）：待恢复的视图态。挂载时读一次，首次数据落地后才消费。
  const [pendingRestore, setPendingRestore] = useState(() => readViewMemory(sessionId, 'record'))
  /** 恢复后要抑制一次自动跟随，否则本轮未收口时会被跟随逻辑拉回底部。 */
  const suppressFollow = useRef(false)
  /** 当前 `state` 里的数据属于哪个会话：切会话后到新数据落地前，别拿旧数据写记忆或恢复位置。 */
  const loadedSession = useRef<string | null>(null)
  const landedTurn = state.kind === 'ready' ? state.ready.round.turn : null

  // 换会话时 seq 可能重复；缓存必须清掉，否则会拿上一个会话的同号调用冒充。
  // 同一次切换里也把上一个会话的视图记忆清掉，并重新读一次本会话的记忆。
  useEffect(() => {
    callDetailCache.current.clear()
    stepDetailCache.current.clear()
    rememberActiveSession(sessionId)
    setPendingRestore(readViewMemory(sessionId, 'record'))
  }, [sessionId])

  // 取数：一轮 + 目录；目录同时用于把工具名映射到插件
  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    let retries = 0
    let retryTimer: number | undefined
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
        loadedSession.current = sessionId
        setTurns(index.turns)
        setState({
          kind: 'ready',
          ready: {
            round: payload.round,
            latestTurn: payload.latestTurn,
            plan: payload.plan,
            entries,
            resolve: pluginResolver(entries)
          }
        })
      } catch (error) {
        if (!alive) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        const sessionMissing = error instanceof HostRequestError && error.code === 'session-not-found'
        if (sessionMissing && retries < SESSION_RETRIES) {
          retries += 1
          setState({ kind: 'loading' })
          retryTimer = window.setTimeout(() => {
            if (alive) void load(true)
          }, SESSION_RETRY_MS)
          return
        }
        setState({
          kind: 'error',
          message: error instanceof HostRequestError ? error.message : error instanceof Error ? error.message : '取数失败'
        })
      }
    }
    void load(false)
    return () => {
      alive = false
      controller.abort()
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
    }
  }, [sessionId, turn, tick])

  const open = state.kind === 'ready' && state.ready.round.open
  const visible = props.ctx.visible !== false
  useEffect(() => {
    if (!open || !visible) return
    const id = window.setTimeout(() => setTick(value => value + 1), POLL_MS)
    return () => window.clearTimeout(id)
  }, [open, visible, tick, state])

  const round = state.kind === 'ready' ? state.ready.round : null
  const plan = state.kind === 'ready' ? state.ready.plan : null
  const rawSteps = round?.steps ?? []
  const resolve = state.kind === 'ready' ? state.ready.resolve : pluginResolver([])
  const hiddenPlugins = useMemo(() => hiddenPluginsOf(plan), [plan])
  const hiddenSet = useMemo(
    () => new Set(showHidden ? [] : hiddenPlugins),
    [hiddenPlugins, showHidden]
  )
  const steps = useMemo(() => filterSteps(rawSteps, hiddenSet, resolve), [rawSteps, hiddenSet, resolve])

  /** 插件聚合：只从当前轮已加载的列表、目录与方案派生，不再额外打宿主接口。 */
  const pluginDetail = useMemo((): PluginDetailView | null => {
    if (selectedPlugin === null || state.kind !== 'ready') return null
    const entry = state.ready.entries.find(item => item.plugin === selectedPlugin)
    const ref: PluginRef = entry === undefined
      ? { plugin: selectedPlugin, displayName: selectedPlugin === 'other' ? '未归类工具' : selectedPlugin, group: 'tool', icon: 'plugin-tool-search' }
      : { plugin: entry.plugin, displayName: entry.displayName, group: entry.group, icon: entry.icon }
    return buildPluginDetail({
      ref,
      entry,
      plan: state.ready.plan,
      turn: state.ready.round.turn,
      steps: rawSteps,
      resolve
    })
  }, [selectedPlugin, state, rawSteps, resolve])

  const pluginAggregates = useMemo(() => pluginTotals(steps, resolve), [steps, resolve])

  /** 轮次工作区改动：宿主有 `/api/changes.summary` 才显示；没有路由就静默不显示。 */
  useEffect(() => {
    setChanges(null)
    const changesSeq = round?.changes?.seq
    if (state.kind !== 'ready' || changesSeq === undefined) return
    const controller = new AbortController()
    let alive = true
    getJson<ChangesSummary>(
      `/api/changes.summary?sessionId=${encodeURIComponent(sessionId)}&seq=${changesSeq}`,
      controller.signal
    )
      .then(summary => { if (alive) setChanges({ summary, seq: changesSeq }) })
      .catch(error => {
        if (!alive) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        setChanges(null)
      })
    return () => { alive = false; controller.abort() }
  }, [sessionId, state.kind, round?.changes?.seq])

  /** 筛选只作用于展示：步骤按插件裁剪，无该插件调用的步骤整条隐藏。 */
  const viewSteps = useMemo(() => {
    if (pluginFilter === null) return steps
    return steps
      .map((step): RoundStepView | null => {
        const calls = step.calls.filter(call => resolve(call.tool).plugin === pluginFilter)
        if (calls.length === 0) return null
        const status: RoundStepView['status'] = calls.some(call => call.status === 'running')
          ? 'running'
          : calls.some(call => call.status === 'blocked')
            ? 'has-blocked'
            : calls.some(call => call.status === 'failed')
              ? 'has-failed'
              : 'done'
        return { ...step, status, calls }
      })
      .filter((step): step is RoundStepView => step !== null)
  }, [steps, pluginFilter, resolve])

  const stepRecords = useMemo(() => viewSteps.map(step => ({
    record: {
      index: step.index,
      status: step.status,
      startedAt: step.startedAt,
      durationMs: step.durationMs,
      calls: step.calls.map(call => toCallRecord(call, resolve(call.tool))),
      ...(step.edgeLabel === undefined ? {} : { edgeLabel: step.edgeLabel })
    } satisfies StepRecord,
    source: step
  })), [viewSteps, resolve])

  // 视图保活恢复（W-04）：等首次数据落地再还原选中与流程纵向滚动。
  // 轮次对不上就不恢复——数据已变，位置没有意义（跨轮次不恢复）。
  useEffect(() => {
    const pending = pendingRestore
    if (pending === null || landedTurn === null || loadedSession.current !== sessionId) return
    setPendingRestore(null)
    if (pending.turn !== null && pending.turn !== landedTurn) return
    if (pending.selectedStep !== null) setSelectedStep(pending.selectedStep)
    const el = flowRef.current
    if (el === null || pending.scrollTop <= 0) return
    // 恢复写入不是用户滚动：先记成程序滚动，别让 onScroll 把 follow 关掉
    programmaticScroll.current = true
    el.scrollTop = pending.scrollTop
    suppressFollow.current = true
    // 不挂 cleanup：这个 effect 的依赖在下一帧就会变（pendingRestore 置空），
    // 一旦 cleanup 里 clearTimeout，标志位就永远回不到 false，用户滚动再也关不掉跟随。
    window.setTimeout(() => { programmaticScroll.current = false }, 120)
  }, [pendingRestore, landedTurn])

  // 「回到当前」：本轮未收口时，新调用出现后滚到最后一个进行中的步骤
  const currentStepIndex = ((): number | null => {
    if (round === null || !round.open) return null
    for (const step of round.steps) if (step.calls.some(call => call.status === 'running')) return step.index
    return round.steps.at(-1)?.index ?? null
  })()
  useEffect(() => {
    if (!follow || currentStepIndex === null) return
    // 刚恢复过来的那一帧让位给记忆位置，只抑制一次；后续新调用照常跟随
    if (suppressFollow.current) {
      suppressFollow.current = false
      return
    }
    const el = stepRefs.current.get(currentStepIndex)
    if (el === null || el === undefined) return
    programmaticScroll.current = true
    el.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'auto' })
    const id = window.setTimeout(() => { programmaticScroll.current = false }, 120)
    return () => window.clearTimeout(id)
  }, [follow, currentStepIndex, steps.length])

  // 写入视图记忆：选中变化时落一份，滚动位置由 onFlowScroll 顺带更新。
  // 还在等恢复时不写，免得把记忆覆盖成初始值。
  useEffect(() => {
    if (landedTurn === null || pendingRestore !== null || loadedSession.current !== sessionId) return
    writeViewMemory(sessionId, 'record', {
      selectedStep,
      turn: landedTurn,
      scrollTop: flowRef.current?.scrollTop ?? 0
    })
  }, [sessionId, selectedStep, landedTurn, pendingRestore])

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

  const selectedCall = ((): { call: HostCall; pluginRef: PluginRef } | null => {
    if (round === null || selectedSeq === null) return null
    for (const step of steps) {
      for (const call of step.calls) if (call.seq === selectedSeq) return { call, pluginRef: resolve(call.tool) }
    }
    return null
  })()

  const selectedStepView: RoundStepView | null = round !== null && selectedStep !== null
    ? (viewSteps.find(step => step.index === selectedStep) ?? null)
    : null

  const selectedCallSeq = selectedCall?.call.seq ?? null
  const selectedCallStatus = selectedCall?.call.status

  // 调用详情按 seq 懒加载；完成调用缓存 50 条，运行中每 2s 重取一份。
  useEffect(() => {
    if (state.kind !== 'ready' || selectedCallSeq === null) return
    const cached = callDetailCache.current.get(selectedCallSeq)
    if (cached !== undefined && cached.call.status !== 'running') {
      setCallDetail({ kind: 'ready', call: cached })
      return
    }
    setCallDetail(previous =>
      previous.kind === 'ready' && previous.call?.call.seq === selectedCallSeq
        ? previous
        : { kind: 'loading' })
    const controller = new AbortController()
    let alive = true
    let timer: number | undefined
    const load = (): void => {
      getJson<CallDetailPayload>(`/plugins/workset/call?sessionId=${encodeURIComponent(sessionId)}&seq=${selectedCallSeq}`, controller.signal)
        .then(payload => {
          if (!alive) return
          callDetailCache.current.set(selectedCallSeq, payload.detail)
          if (callDetailCache.current.size > DETAIL_CACHE_SIZE) {
            const oldest = callDetailCache.current.keys().next().value
            if (oldest !== undefined) callDetailCache.current.delete(oldest)
          }
          setCallDetail({ kind: 'ready', call: payload.detail })
          if (selectedCallStatus === 'running') timer = window.setTimeout(load, DETAIL_POLL_MS)
        })
        .catch(error => {
          if (!alive) return
          if (error instanceof DOMException && error.name === 'AbortError') return
          setCallDetail({
            kind: 'error',
            message: error instanceof HostRequestError ? error.message : error instanceof Error ? error.message : '详情取数失败',
            ref: `call:${selectedCallSeq}`
          })
        })
    }
    load()
    return () => {
      alive = false
      controller.abort()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [state.kind, selectedCallSeq, selectedCallStatus, detailTick, sessionId])

  const selectedStepKey = selectedCallSeq === null && selectedStepView !== null && round !== null
    ? `${round.turn}:${selectedStepView.index}`
    : null

  // 步骤详情同样懒加载；只有没有选中调用时才取。
  useEffect(() => {
    if (state.kind !== 'ready' || selectedStepKey === null || round === null || selectedStepView === null) return
    const cached = stepDetailCache.current.get(selectedStepKey)
    if (cached !== undefined && !round.open && cached.identity.status !== 'running') {
      setStepDetail({ kind: 'ready', step: cached })
      return
    }
    setStepDetail(previous =>
      previous.kind === 'ready' && previous.step?.identity.step === selectedStepView.index
        ? previous
        : { kind: 'loading' })
    const controller = new AbortController()
    let alive = true
    let timer: number | undefined
    const load = (): void => {
      getJson<StepDetailPayload>(
        `/plugins/workset/step?sessionId=${encodeURIComponent(sessionId)}&turn=${round.turn}&step=${selectedStepView.index}`,
        controller.signal
      )
        .then(payload => {
          if (!alive) return
          stepDetailCache.current.set(selectedStepKey, payload.detail)
          if (stepDetailCache.current.size > DETAIL_CACHE_SIZE) {
            const oldest = stepDetailCache.current.keys().next().value
            if (oldest !== undefined) stepDetailCache.current.delete(oldest)
          }
          setStepDetail({ kind: 'ready', step: payload.detail })
          if (round.open) timer = window.setTimeout(load, DETAIL_POLL_MS)
        })
        .catch(error => {
          if (!alive) return
          if (error instanceof DOMException && error.name === 'AbortError') return
          setStepDetail({
            kind: 'error',
            message: error instanceof HostRequestError ? error.message : error instanceof Error ? error.message : '详情取数失败',
            ref: `step:${selectedStepView.index}`
          })
        })
    }
    load()
    return () => {
      alive = false
      controller.abort()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [state.kind, selectedStepKey, round?.turn, round?.open, selectedStepView?.index, detailTick, sessionId])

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
          setPluginFilter(null)
          setShowHidden(false)
          setSelectedCallSeqReset()
        }
      })
    )
  )

  function setSelectedCallSeqReset(): void {
    setSelectedStep(null)
    setSelectedSeq(null)
    setSelectedPlugin(null)
  }

  function openPlugin(plugin: string): void {
    setSelectedPlugin(plugin)
    setSelectedSeq(null)
    setSelectedStep(null)
  }

  const topbar = h(WorksetTopbar, {
    view: 'record',
    onViewChange: next => props.onViewChange?.(next),
    mobile,
    right: h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 12, flex: 'none', minWidth: 0 } },
      // 移动端标题行只留视图切换与轮次；统计移到正文上方，避免 390px 下三项挤一行
      mobile || round === null
        ? null
        : h(Stats, { steps: steps.length, calls: round.totals.calls, failed: round.totals.failed, blocked: round.totals.blocked }),
      controls
    )
  })

  const onFlowScroll = (): void => {
    if (programmaticScroll.current) return
    setFollow(false)
    // 视图保活：纵向滚动位置随滚动落内存，切走再切回时还原
    writeViewMemory(sessionId, 'record', { scrollTop: flowRef.current?.scrollTop ?? 0 })
  }

  const onFlowKeyDown = (event: KeyboardEvent): void => {
    if (viewSteps.length === 0) return
    const index = selectedStep === null ? -1 : viewSteps.findIndex(step => step.index === selectedStep)
    if (event.key === 'Escape') {
      setSelectedCallSeqReset()
      return
    }
    if (event.key === 'Home') { setSelectedStep(viewSteps[0]!.index); setSelectedPlugin(null); return }
    if (event.key === 'End') { setSelectedStep(viewSteps.at(-1)!.index); setSelectedPlugin(null); return }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      const delta = event.key === 'ArrowRight' ? 1 : -1
      const nextIndex = index === -1 ? 0 : Math.min(viewSteps.length - 1, Math.max(0, index + delta))
      const next = viewSteps[nextIndex]!.index
      setSelectedStep(next)
      setSelectedSeq(null)
      setSelectedPlugin(null)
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
          tone: 'error',
          icon: 'warning',
          text: '取不到这一轮',
          sub: state.message,
          action: h(Button, { variant: 'secondary', onClick: () => setTick(value => value + 1), children: '重试' })
        })
      )
    }
    if (steps.length === 0) {
      const allHidden = hiddenPlugins.length > 0 && !showHidden && (round?.totals.calls ?? 0) > 0
      return h('div', { style: { padding: 24 } },
        h(EmptyState, {
          icon: 'plugin-tool-search',
          text: allHidden ? '这一轮的调用都被预设隐藏了' : '这一轮还没有工具调用',
          sub: allHidden ? '预设里关闭了这些插件的记录显示。' : '先在预设页确认一次工作集，模型才会按方案去选工具。',
          action: h(Button, {
            variant: 'secondary',
            onClick: () => allHidden ? setShowHidden(true) : props.onViewChange?.('plan'),
            children: allHidden ? '查看全部' : '先去配置预设'
          })
        })
      )
    }
    if (viewSteps.length === 0) {
      return h('div', { style: { padding: 24 } },
        h(EmptyState, {
          icon: 'search',
          text: '这个来源本轮没有调用',
          sub: '切换到「全部」查看其它插件的调用。',
          action: h(Button, { variant: 'secondary', onClick: () => setPluginFilter(null), children: '查看全部' })
        })
      )
    }

    const renderStep = (step: RoundStepView, fill: boolean): ReturnType<typeof h> => {
      const record = stepRecords.find(item => item.source.index === step.index)?.record
      if (record === undefined) return h('span', {})
      const isCollapsed = collapsed.has(step.index)
      if (viewSteps.length > STEP_SEED && canCollapse(record) && !isCollapsed) {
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
        fill,
        onSelect: (index: number) => { setSelectedStep(index); setSelectedSeq(null); setSelectedPlugin(null) },
        onSelectCall: (seq: number) => { setSelectedSeq(seq); setSelectedStep(step.index); setSelectedPlugin(null) },
        onToggleExpand: (index: number) => { setSelectedStep(index); setSelectedPlugin(null); setExpandedStep(current => current === index ? null : index) },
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

    // 横向流程只在宽屏且不超过 3 步时使用；超过 3 步或中等宽度改为纵向，
    // 否则 4 个 200px 节点加箭头必然横向溢出，一页看不全。
    const horizontalFlow = !mobile && tier === 'wide' && viewSteps.length <= 3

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
          overflowX: horizontalFlow ? 'auto' : 'hidden',
          overflowY: 'auto',
          padding: 24,
          display: 'flex',
          flexDirection: horizontalFlow ? 'row' : 'column',
          alignItems: horizontalFlow ? 'center' : (mobile ? 'stretch' : 'center')
        }
      },
      ...viewSteps.flatMap((step, index) => {
        const record = stepRecords.find(item => item.source.index === step.index)?.record
        const node = renderStep(step, !horizontalFlow)
        if (index === 0) return [node]
        return [
          h(Edge, {
            key: `edge-${step.index}`,
            label: record?.edgeLabel,
            length: mobile ? METRICS.stepGapTablet : METRICS.edgeLength,
            orientation: horizontalFlow ? 'horizontal' : 'vertical'
          }),
          node
        ]
      }),
      viewSteps.length > STEP_SEED
        ? h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8, marginLeft: 16, flex: 'none' } },
            h(Text, { size: 13, tone: 'secondary' }, `已超过 ${STEP_SEED} 步，切时序更合适`),
            h(Button, { variant: 'text', onClick: () => setView('timeline'), children: '切到时序' })
          )
        : null
    )

    const panelWidth = tier === 'wide' ? 360 : tier === 'mid' ? 300 : 0
    // 视口宽用 `useContainerWidth` 量出来的根宽减掉齐平的检查器列（W-27），不再猜 96
    const laneViewport = Math.max(320, width - panelWidth)

    // 「展开甘特」就地铺开（不换视图），与顶栏的整轮视图切换是两件事
    const stepPxPerMs = expandedCalls === null ? 0 : fitPxPerMs(expandedCalls.totalMs, laneViewport, 0.08) * zoom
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
              pxPerMs: stepPxPerMs,
              open: round.open,
              originEpoch: round.originEpoch,
              mobile,
              width: laneViewport,
              selectedSeq,
              resolve,
              scrollLeft: laneScroll,
              onScrollLeftChange: next => {
                laneAnchorMs.current = stepPxPerMs > 0 ? next / stepPxPerMs : 0
                setLaneScroll(next)
              },
              onSelect: seq => { setSelectedSeq(seq); setSelectedPlugin(null) }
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
      for (const step of viewSteps) for (const call of step.calls) rows.push({ step, call })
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
            onFocusIndexChange: index => { const row = callRows[index]; if (row !== undefined) { setSelectedSeq(row.call.seq); setSelectedStep(row.step.index); setSelectedPlugin(null) } },
            renderRow: (item: CallRow) => {
              const ref = resolve(item.call.tool)
              return h(
                'button',
                {
                  type: 'button',
                  onClick: () => { setSelectedSeq(item.call.seq); setSelectedStep(item.step.index); setSelectedPlugin(null) },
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
                    fontSize: 13,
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
      const pxPerMs = fitPxPerMs(totalMs, laneViewport, 0.04) * zoom
      const pluginCount = new Set(callRows.map(row => resolve(row.call.tool).plugin)).size
      // 同一 scrollLeft 在不同 zoom 下对应不同时间：换档时按 anchorMs 复原，滚动位置与缩放一起恢复
      const zoomTo = (next: number): void => {
        const nextPxPerMs = fitPxPerMs(totalMs, laneViewport, 0.04) * next
        setZoom(next)
        setLaneScroll(Math.max(0, laneAnchorMs.current * nextPxPerMs))
      }
      return h(
        'div',
        { style: { flex: 1, minHeight: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h(Text, { size: 12, tone: 'secondary' }, `整轮时序 · ${pluginCount} 个来源`),
          h('span', { style: { flex: 1 } }),
          mobile ? null : h(Button, { variant: 'text', onClick: () => zoomTo(1), children: '适配' }),
          mobile ? null : h(Button, { variant: 'text', onClick: () => zoomTo(Math.max(0.5, zoom / 1.5)), children: '缩小' }),
          mobile ? null : h(Button, { variant: 'text', onClick: () => zoomTo(Math.min(4, zoom * 1.5)), children: '放大' })
        ),
        h('div', { style: { overflow: 'hidden', flex: 1, minHeight: 0 } },
          h(Lanes, {
            calls: callRows.map(row => row.call),
            totalMs,
            pxPerMs,
            open: round.open,
            originEpoch: round.originEpoch,
            mobile,
            width: laneViewport,
            selectedSeq,
            resolve,
            scrollLeft: laneScroll,
            onScrollLeftChange: next => {
              laneAnchorMs.current = pxPerMs > 0 ? next / pxPerMs : 0
              setLaneScroll(next)
            },
            onSelect: seq => { setSelectedSeq(seq); setSelectedPlugin(null) },
            onPluginDetail: openPlugin
          })
        )
      )
    })()

    const inspectorLevel: 'call' | 'step' | 'plugin' | null = selectedCall !== null
      ? 'call'
      : selectedStepView !== null
        ? 'step'
        : pluginDetail !== null
          ? 'plugin'
          : null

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
        ? h('div', { style: { padding: 16 } }, h(Text, { size: 13, tone: 'secondary' }, '选中一个插件、步骤或调用查看细节。'))
        : h(RecordInspector, {
            level: inspectorLevel,
            call: selectedCall,
            step: selectedStepView,
            plugin: pluginDetail,
            mobile,
            resolve,
            sessionId,
            detail: inspectorLevel === 'call' ? callDetail : inspectorLevel === 'step' ? stepDetail : { kind: 'loading' },
            onRetry: () => setDetailTick(value => value + 1),
            onSelectCall: seq => {
              setSelectedSeq(seq)
              setSelectedPlugin(null)
              if (selectedStepView !== null) setSelectedStep(selectedStepView.index)
            }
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

  return h(WorksetRoot, { rootRef, panel: viewPanelProps(props.worksetView ?? 'record') },
    ...recordSkipLinks.map(link => h('a', skipLinkProps(link.href, link.label))),
    topbar,
    changes === null || round?.changes === undefined
      ? null
      : h(ChangesBar, {
          changes: changes.summary,
          seq: changes.seq,
          sessionId,
          mobile
        }),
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
    h(PluginFilterBar, {
      totals: pluginAggregates,
      value: pluginFilter,
      totalCalls: round?.totals.calls ?? 0,
      onChange: next => {
        setPluginFilter(next)
        setSelectedStep(null)
        setSelectedSeq(null)
        setSelectedPlugin(null)
      }
    }),
    hiddenPlugins.length === 0
      ? null
      : h('div', {
          role: 'status',
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 16px',
            flex: 'none',
            borderBottom: `${METRICS.stroke}px solid ${token.border}`,
            background: token.surfaceInset
          }
        },
        h(Text, { size: 13, tone: 'secondary' },
          showHidden
            ? `已显示全部：预设隐藏了 ${hiddenPlugins.length} 个插件`
            : `已按预设隐藏 ${hiddenPlugins.length} 个插件：${hiddenPlugins.join('、')}`),
        h('span', { style: { flex: 1 } }),
        h(Button, {
          variant: 'text',
          onClick: () => {
            setShowHidden(value => !value)
            setSelectedStep(null)
            setSelectedSeq(null)
            setSelectedPlugin(null)
          },
          children: showHidden ? '按预设隐藏' : '查看全部'
        })
        ),
    body,
    h('div', { role: 'status', 'aria-live': 'polite', style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' } }, announcement)
  )
}

export type WorksetRecordPageProps = PluginPageContext & {
  readonly worksetView?: WorksetView
  readonly onViewChange?: (next: WorksetView) => void
}

export function Page(props: WorksetRecordPageProps): ReturnType<typeof h> {
  return h(RecordBody, {
    ctx: props,
    worksetView: props.worksetView ?? 'record',
    ...(props.onViewChange === undefined ? {} : { onViewChange: props.onViewChange })
  })
}
