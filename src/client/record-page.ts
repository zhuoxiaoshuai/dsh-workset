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
import { worksetDestination } from '../action-card.ts'
import type { WorksetView } from './view-tabs.ts'
import { WorksetTopbar } from './ui/workset-header.ts'
import type { RoundStepView, RoundView as HostRound, RoundCallView as HostCall } from '../workset/round.ts'
import type { WorksetCallDetail } from '../workset/call-detail.ts'
import type { WorksetStepDetail } from '../workset/step-detail.ts'
import { getJson, HostRequestError, postNoContent, WorksetRoot } from './host.ts'
import { saveTemplate, templateNameFromPlan, templateSnapshotFromPlan } from './templates.ts'
import { pluginResolver, toCatalogEntry, type HostEntry, type PluginRef } from './catalog.ts'
import type { CatalogEntry } from './ui/plan-canvas.ts'
import type { WorksetPlanData } from '../workset/types.ts'
import { buildPluginDetail, type PluginDetailView } from './plugin-detail.ts'
import { canMerge, mergeRound, sameRound, type RoundDelta } from './round-merge.ts'
import { Button, EmptyState, Select, Segmented, Skeleton, Text } from './ui/controls.ts'
import { METRICS } from './ui/metrics.ts'
import { CollapsedRow, Edge, StepNode, canCollapse, type CallRecord, type StepRecord } from './ui/record-flow.ts'
import { LiveBar, type LiveBarMode } from './ui/live-bar.ts'
import { LaneView, type LaneRow } from './ui/record-timeline.ts'
import { RecordInspector, type InspectorDetail } from './record-inspector.ts'
import { VirtualList } from './ui/virtual-list.ts'
import { Notice } from './ui/detail-section.ts'
import { Icon, ellipsisStyle, formatDuration, skipLinkProps, skipLinks } from './ui/primitives.ts'
import { token } from './ui/theme.ts'
import { groupColor } from './ui/theme.ts'

interface RoundPayload {
  readonly round: HostRound
  readonly latestTurn: number | null
  readonly plan: WorksetPlanData | null
  /** 带 `since` 请求时才有：`round.steps` 只含这些下标对应的步骤。 */
  readonly delta?: RoundDelta
}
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

const POLL_MS = 500
/** 轮询失败后的退避：不打断已加载的记录，静默重试。 */
const POLL_RETRY_MS = 2000
/** 连续失败上限：超过就停下，保留最后一份快照，不再无休止打宿主。 */
const POLL_MAX_FAILURES = 10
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
                    fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)',
                    fontSize: 11,
                    color: token.textPrimary
                  }
                }, file.display),
                h(Text, { size: 11, mono: true, tone: 'secondary' }, `+${file.added} −${file.deleted}`),
                file.binary === true ? h(Text, { size: 11, tone: 'secondary' }, '二进制') : null,
                file.oversized === true ? h(Text, { size: 11, tone: 'secondary' }, '过大') : null,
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
  readonly tier: Tier
  readonly width: number
  readonly selectedSeq: number | null
  readonly resolve: (tool: string) => PluginRef
  readonly onSelect: (seq: number) => void
  readonly onPluginDetail?: (plugin: string) => void
}): ReturnType<typeof h> {
  // 运行中自己走一个 250ms 的时钟画「当前线」：页面不必为了这条线整轮重取、整轮重渲染。
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!props.open) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [props.open])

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
  const panelWidth = props.tier === 'wide' ? 360 : props.tier === 'mid' ? 300 : 0
  return h(LaneView, {
    rows,
    totalMs: props.totalMs,
    pxPerMs: props.pxPerMs,
    nowMs: props.open ? Math.max(0, now - (props.originEpoch ?? now)) : props.totalMs,
    mode: props.open ? 'running' : 'ended',
    approvals: [],
    selectedSeq: props.selectedSeq,
    mobile: props.mobile,
    scrollLeft: 0,
    viewportWidth: Math.max(320, props.width - panelWidth - 96),
    onScrollLeftChange: () => {},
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

/** 预设选中的插件集合；没有方案（或方案为空）时返回 null，表示不按预设裁剪。 */
export function presetPluginsOf(plan: WorksetPlanData | null): ReadonlySet<string> | null {
  if (plan === null || plan.entries.length === 0) return null
  return new Set(plan.entries.map(entry => entry.plugin))
}

/**
 * 「查看全部 / 按预设隐藏」的手动选择按会话记住。
 * 宿主切走页签会卸载本页，模块级 Map 才能跨挂载保留；
 * 没选过时为 auto：预设把整轮调用都藏光时先显示全部，不让每次切回页签都撞上空页。
 */
export type HiddenChoice = 'auto' | 'show' | 'hide'
const hiddenChoiceBySession = new Map<string, 'show' | 'hide'>()

export function hiddenChoiceOf(sessionId: string): 'show' | 'hide' | undefined {
  return hiddenChoiceBySession.get(sessionId)
}

export function rememberHiddenChoice(sessionId: string, choice: 'show' | 'hide'): void {
  hiddenChoiceBySession.set(sessionId, choice)
}

/** 预设隐藏集是否把这一轮所有调用都过滤掉了（有调用，但一条都留不下）。 */
export function hidesAllCalls(
  steps: readonly RoundStepView[],
  hidden: readonly string[],
  resolve: (tool: string) => PluginRef
): boolean {
  if (hidden.length === 0) return false
  const hide = new Set(hidden)
  let calls = 0
  for (const step of steps) {
    for (const call of step.calls) {
      calls += 1
      if (!hide.has(resolve(call.tool).plugin)) return false
    }
  }
  return calls > 0
}

/** 轮次索引里空态要用的字段（`/rounds` 的 turns 条目子集）。 */
export interface RoundTurnBrief {
  readonly turn: number
  readonly calls: number
}

export interface EmptyRoundAction {
  readonly kind: 'reveal-all' | 'open-plan' | 'switch-turn'
  readonly label: string
  /** 仅 `switch-turn`：要切到的轮次。 */
  readonly turn?: number
}

export interface EmptyRoundView {
  readonly icon: 'plugin-tool-search'
  readonly text: string
  readonly sub: string
  readonly action: EmptyRoundAction | null
}

/**
 * 「这一轮没有调用」的空态口径（体验规范 §7.1 / §7.3）。
 *
 * 三种情况分开，不拿「去配置预设」当通用空态：
 * - 整轮调用都被预设隐藏 → 复位「查看全部」；
 * - 本会话还没有确认过工作集 → 只有这一种才引导去预设；
 * - 已确认工作集、这一轮没有调用 → 陈述事实（预设已确认），
 *   并从轮次索引里找出最近一轮有调用的轮次给切换动作。
 */
export function emptyRoundView(input: {
  readonly round: HostRound | null
  readonly plan: WorksetPlanData | null
  readonly turns: readonly RoundTurnBrief[]
  readonly allHidden: boolean
  readonly presetLabels: readonly string[]
}): EmptyRoundView {
  const icon = 'plugin-tool-search' as const
  if (input.allHidden) {
    return {
      icon,
      text: '这一轮的调用都被预设隐藏了',
      sub: '预设只显示已选插件，可切到「查看全部」。',
      action: { kind: 'reveal-all', label: '查看全部' }
    }
  }
  const hasPlan = input.plan !== null && input.plan.entries.length > 0
  if (!hasPlan) {
    return {
      icon,
      text: '本会话还没有确认过工作集',
      sub: '先在预设页确认一次工作集，把方案里的提示和建议带给模型。',
      action: { kind: 'open-plan', label: '去预设' }
    }
  }
  const names = input.presetLabels.slice(0, 4)
  const preset = names.length === 0
    ? '预设已确认'
    : `预设已确认：${names.join('、')}${input.presetLabels.length > names.length ? ` 等 ${input.presetLabels.length} 个` : ''}`
  const current = input.round?.turn ?? null
  if (current === null) {
    return {
      icon,
      text: '还没有工具调用',
      sub: `${preset}。在对话里调用工具后会出现在这里。`,
      action: null
    }
  }
  const text = input.round?.open === true ? `第 ${current} 轮还没有工具调用` : `第 ${current} 轮没有工具调用`
  let target: RoundTurnBrief | null = null
  for (const item of input.turns) {
    if (item.turn === current || item.calls <= 0) continue
    if (target === null || item.turn > target.turn) target = item
  }
  if (target === null) {
    return { icon, text, sub: `${preset}。`, action: null }
  }
  return {
    icon,
    text,
    sub: `${preset}；第 ${target.turn} 轮有 ${target.calls} 次调用。`,
    action: { kind: 'switch-turn', label: `查看第 ${target.turn} 轮`, turn: target.turn }
  }
}

/**
 * 预设之外的插件：本轮出现过、但不在预设里的来源。
 * 记录页默认只显示预设里的插件——模型顺带调了别的工具时，摘要行不该冒出预设之外的来源。
 * `present` 是本轮出现过的插件名（去重即可，顺序由调用方决定）。
 */
export function offPlanPluginsOf(present: readonly string[], preset: ReadonlySet<string> | null): readonly string[] {
  if (preset === null) return []
  return present.filter(plugin => !preset.has(plugin))
}

export interface UsedPlugin {
  readonly plugin: string
  readonly label: string
  readonly calls: number
}

/**
 * 本轮用到的插件：按**整轮未过滤**的调用计数，调用多的在前（同数保持出现顺序）。
 * 只陈述实际发生的事实，不拿方案当清单去核对「未调用 / 方案外」。
 */
export function usedPluginsOf(
  rawSteps: readonly RoundStepView[],
  resolve: (tool: string) => PluginRef,
  labelOf?: (plugin: string) => string | undefined,
): readonly UsedPlugin[] {
  const counts = new Map<string, number>()
  const labels = new Map<string, string>()
  for (const step of rawSteps) {
    for (const call of step.calls) {
      const ref = resolve(call.tool)
      counts.set(ref.plugin, (counts.get(ref.plugin) ?? 0) + 1)
      if (!labels.has(ref.plugin)) labels.set(ref.plugin, ref.displayName)
    }
  }
  return [...counts.entries()]
    .map(([plugin, calls]) => {
      const known = labels.get(plugin) ?? labelOf?.(plugin)
      const label = known !== undefined && known !== '' ? known : plugin.startsWith('auto:') ? plugin.slice('auto:'.length) : plugin
      return { plugin, label, calls }
    })
    .sort((a, b) => b.calls - a.calls)
}

/**
 * 裁剪结果的缓存：同一个步骤对象 + 同一套裁剪口径，复用上一次裁出来的步骤。
 *
 * 为什么需要：轮询每次都会换一个新的 steps 数组，混合了被隐藏调用的步骤每次都要重裁。
 * 缓存住裁出来的对象，引用就能一直稳定，StepNode 的 memo 才不会被这种步骤反复击穿。
 * 键是步骤对象本身（WeakMap，步骤被换掉就自动释放），值里再按口径区分。
 */
const narrowCache = new WeakMap<RoundStepView, { key: string; step: RoundStepView }>()
const resolveIds = new WeakMap<(tool: string) => PluginRef, number>()
let nextResolveId = 1

/** 把解析器与隐藏集合压成一个缓存键：解析器换了（目录重载）或集合变了都要重裁。 */
function narrowKey(resolve: (tool: string) => PluginRef, hide: ReadonlySet<string> | string): string {
  let id = resolveIds.get(resolve)
  if (id === undefined) {
    id = nextResolveId
    nextResolveId += 1
    resolveIds.set(resolve, id)
  }
  const suffix = typeof hide === 'string' ? hide : `hide:${[...hide].sort().join('\u0000')}`
  return `${id}|${suffix}`
}

/**
 * 按调用谓词裁剪步骤：没有剩余调用的步骤整条移除，状态按剩余调用重算。
 * 一步都没被裁掉时返回原对象引用，下游 memo 才能跳过重渲染；裁过的按 `key` 缓存复用。
 */
function narrowSteps(
  steps: readonly RoundStepView[],
  keep: (call: HostCall) => boolean,
  key: string
): readonly RoundStepView[] {
  const out: RoundStepView[] = []
  let changed = false
  for (const step of steps) {
    const cached = narrowCache.get(step)
    if (cached !== undefined && cached.key === key) {
      out.push(cached.step)
      if (cached.step !== step) changed = true
      continue
    }
    const calls = step.calls.filter(keep)
    if (calls.length === 0) { changed = true; continue }
    if (calls.length === step.calls.length) {
      narrowCache.set(step, { key, step })
      out.push(step)
      continue
    }
    changed = true
    const status: RoundStepView['status'] = calls.some(call => call.status === 'running')
      ? 'running'
      : calls.some(call => call.status === 'blocked')
        ? 'has-blocked'
        : calls.some(call => call.status === 'failed')
          ? 'has-failed'
          : 'done'
    const narrowed: RoundStepView = { ...step, status, calls }
    narrowCache.set(step, { key, step: narrowed })
    out.push(narrowed)
  }
  return changed ? out : steps
}

/** 按插件集合裁剪步骤；没有调用的步骤整条移除，状态按剩余调用重算。 */
export function filterSteps(steps: readonly RoundStepView[], hide: ReadonlySet<string>, resolve: (tool: string) => PluginRef): readonly RoundStepView[] {
  if (hide.size === 0) return steps
  return narrowSteps(steps, call => !hide.has(resolve(call.tool).plugin), narrowKey(resolve, hide))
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
          ? h(Text, { size: 12, weight: 500 }, label)
          : h(Icon, { name: icon, size: 14, style: { color: groupColor[group], flex: 'none' } }),
        plugin === null ? null : h('span', { style: { ...ellipsisStyle, flex: 1 } }, h(Text, { size: 12, weight: 500 }, label)),
        h('span', { style: { flex: 'none' } },
          h(Text, { size: 11, mono: true, tabular: true, tone: 'secondary' }, `${calls} 次`))
      ),
      h('span', { style: { display: 'flex', alignItems: 'center', gap: 4, width: '100%' } },
        h('span', { style: { ...ellipsisStyle, flex: 1 } },
          h(Text, { size: 11, mono: plugin !== null && plugin !== 'other', tone: 'secondary' }, toolText)),
        failed > 0
          ? h(Text, { size: 11, weight: 500, style: { color: token.stateError } }, `${failed} 失败`)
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

export interface CoverageNotice {
  readonly text: string
  readonly role: 'status' | 'alert'
}

export interface CoverageBarProps {
  readonly used: readonly UsedPlugin[]
  readonly hasPlan: boolean
  readonly notice: CoverageNotice | null
  readonly busy: 'template' | null
  readonly canSaveTemplate: boolean
  readonly onSaveTemplate: () => void
}

/**
 * 记录操作条：左文案陈述「本轮用到哪些插件」，右操作只有「存为模板」。
 * 临时提示（存模板成功 / 失败原因）临时顶替左文案，不另起一行挤压流程区。
 */
export function CoverageBar(props: CoverageBarProps): ReturnType<typeof h> {
  let summary: string
  if (!props.hasPlan) {
    summary = '未确认方案'
  } else if (props.used.length === 0) {
    summary = '本轮尚未调用工具'
  } else {
    const shown = props.used.slice(0, 4).map(item => `${item.label} ${item.calls} 次`).join('、')
    summary = `本轮用到：${shown}${props.used.length > 4 ? ` 等 ${props.used.length} 个` : ''}`
  }
  const busy = props.busy !== null
  return h(
    'div',
    {
      role: 'group',
      'aria-label': '记录操作',
      style: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        padding: '4px 16px',
        flex: 'none',
        borderBottom: `${METRICS.stroke}px solid ${token.border}`,
        background: token.surfaceInset
      }
    },
    props.notice === null
      ? h(Text, { size: 12, tone: 'secondary', style: { ...ellipsisStyle, flex: '0 1 auto', minWidth: 0 } }, summary)
      : h('span', {
          role: props.notice.role,
          style: {
            flex: '0 1 auto',
            minWidth: 0,
            ...ellipsisStyle,
            fontSize: 12,
            color: props.notice.role === 'alert' ? `var(${token.textPrimary})` : `var(${token.textSecondary})`
          }
        }, props.notice.text),
    h('span', { style: { flex: 1 } }),
    props.canSaveTemplate
      ? h(Button, {
          variant: 'text',
          disabled: busy,
          onClick: props.onSaveTemplate,
          children: props.busy === 'template' ? '保存中…' : '存为模板'
        })
      : null
  )
}

/** 插件键 → 可读名：目录里有登记用显示名；未归类桶、自动发现项退回去掉内部前缀的键名。 */
function pluginLabel(plugin: string, catalog: readonly CatalogEntry[]): string {
  if (plugin === 'other') return '未归类工具'
  const entry = catalog.find(item => item.plugin === plugin)
  if (entry !== undefined) return entry.displayName
  return plugin.startsWith('auto:') ? plugin.slice('auto:'.length) : plugin
}

function RecordBody(props: { readonly ctx: PluginPageContext; readonly onViewChange?: (next: WorksetView) => void }): ReturnType<typeof h> {
  const sessionId = props.ctx.conversationId
  const [turn, setTurn] = useState<number | null>(null)
  const [round, setRound] = useState<HostRound | null>(null)
  const [plan, setPlan] = useState<WorksetPlanData | null>(null)
  const [catalog, setCatalog] = useState<readonly CatalogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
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
  const [callDetail, setCallDetail] = useState<InspectorDetail>({ kind: 'loading' })
  const [stepDetail, setStepDetail] = useState<InspectorDetail>({ kind: 'loading' })
  const [detailTick, setDetailTick] = useState(0)
  const [pluginFilter, setPluginFilter] = useState<string | null>(null)
  const [selectedPlugin, setSelectedPlugin] = useState<string | null>(null)
  const [hiddenChoice, setHiddenChoice] = useState<HiddenChoice>(() => hiddenChoiceOf(sessionId) ?? 'auto')
  const [changes, setChanges] = useState<ChangesState | null>(null)
  const [actionBusy, setActionBusy] = useState<'template' | null>(null)
  const [actionNotice, setActionNotice] = useState<CoverageNotice | null>(null)

  const flowRef = useRef<HTMLDivElement | null>(null)
  const stepRefs = useRef(new Map<number, HTMLDivElement | null>())
  const callDetailCache = useRef(new Map<number, WorksetCallDetail>())
  const stepDetailCache = useRef(new Map<string, WorksetStepDetail>())
  const stepRecordCache = useRef(new Map<number, { source: RoundStepView; record: StepRecord }>())
  const roundRef = useRef<HostRound | null>(null)
  const programmaticScroll = useRef(false)
  const lastFailures = useRef(0)
  const announcedTurn = useRef<number | null>(null)
  const tier = tierOf(width)
  const mobile = tier === 'narrow'
  const visible = props.ctx.visible !== false
  const resolve = useMemo(() => pluginResolver(catalog), [catalog])

  // 换会话时 seq 可能重复；缓存必须清掉，否则会拿上一个会话的同号调用冒充。
  // 隐藏开关的选择也按会话分开取回（页签切回来是重新挂载，不取回就丢）。
  useEffect(() => {
    callDetailCache.current.clear()
    stepDetailCache.current.clear()
    stepRecordCache.current.clear()
    setHiddenChoice(hiddenChoiceOf(sessionId) ?? 'auto')
  }, [sessionId])

  useEffect(() => {
    const onResize = (): void => { setWidth(window.innerWidth) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  /**
   * 取数：首屏一整轮（含目录、轮次索引），运行中只按 `since` 拉变化的那几步。
   *
   * 两个硬约束：
   * - 轮询绝不把页面打回骨架屏，也不再整页重挂：没变的步骤保持原对象引用，
   *   只让变化的那一步重渲染（局部刷新）。
   * - 换轮次、收口翻转、宿主不给增量时退回整轮重取一次，保证不会出现半新半旧的记录。
   */
  useEffect(() => {
    let alive = true
    let retries = 0
    let pollFailures = 0
    let timer: number | undefined
    let controller = new AbortController()
    const base = `sessionId=${encodeURIComponent(sessionId)}${turn === null ? '' : `&turn=${turn}`}`
    roundRef.current = null

    const schedule = (ms: number, run: () => void): void => {
      if (timer !== undefined) window.clearTimeout(timer)
      timer = window.setTimeout(() => { if (alive) run() }, ms)
    }

    const fail = (error: unknown, quiet: boolean): void => {
      const sessionMissing = error instanceof HostRequestError && error.code === 'session-not-found'
      if (sessionMissing && retries < SESSION_RETRIES) {
        retries += 1
        setLoading(true)
        schedule(SESSION_RETRY_MS, () => { void full(true) })
        return
      }
      // 轮询失败不打断已经画出来的记录：静默退避重试，页面保持上一份快照。
      if (quiet && roundRef.current !== null) {
        pollFailures += 1
        if (pollFailures > POLL_MAX_FAILURES) {
          setLoading(false)
          return
        }
        schedule(POLL_RETRY_MS, () => { void poll() })
        return
      }
      setLoading(false)
      setLoadError(error instanceof HostRequestError ? error.message : error instanceof Error ? error.message : '取数失败')
    }

    const full = async (quiet: boolean): Promise<void> => {
      if (!alive) return
      if (!quiet) {
        setLoading(true)
        setLoadError(null)
      }
      controller.abort()
      controller = new AbortController()
      try {
        const [payload, catalogPayload, index] = await Promise.all([
          getJson<RoundPayload>(`/plugins/workset/round?${base}`, controller.signal),
          getJson<CatalogPayload>('/plugins/workset/catalog', controller.signal),
          getJson<RoundsPayload>(`/plugins/workset/rounds?sessionId=${encodeURIComponent(sessionId)}`, controller.signal)
        ])
        if (!alive) return
        retries = 0
        pollFailures = 0
        setCatalog(catalogPayload.entries.map(toCatalogEntry))
        setTurns(index.turns)
        roundRef.current = payload.round
        setRound(payload.round)
        setPlan(previous => previous?.revision === payload.plan?.revision ? previous : payload.plan)
        setLoading(false)
        setLoadError(null)
        if (payload.round.open && visible) schedule(POLL_MS, () => { void poll() })
      } catch (error) {
        if (!alive) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        fail(error, quiet)
      }
    }

    const poll = async (): Promise<void> => {
      if (!alive) return
      const current = roundRef.current
      if (current === null) {
        void full(true)
        return
      }
      controller.abort()
      controller = new AbortController()
      try {
        const payload = await getJson<RoundPayload>(`/plugins/workset/round?${base}&since=${current.lastSeq ?? 0}`, controller.signal)
        if (!alive) return
        const previous = roundRef.current
        if (previous === null || payload.delta === undefined || !canMerge(previous, payload.round)) {
          void full(true)
          return
        }
        const merged = mergeRound(previous, payload.round, payload.delta)
        pollFailures = 0
        roundRef.current = merged
        if (!sameRound(previous, merged)) setRound(merged)
        setPlan(previousPlan => previousPlan?.revision === payload.plan?.revision ? previousPlan : payload.plan)
        if (merged.open && visible) schedule(POLL_MS, () => { void poll() })
      } catch (error) {
        if (!alive) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        fail(error, true)
      }
    }

    void full(false)
    return () => {
      alive = false
      controller.abort()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [sessionId, turn, tick, visible])

  const rawSteps = round?.steps ?? []
  const explicitHidden = useMemo(() => hiddenPluginsOf(plan), [plan])
  const preset = useMemo(() => presetPluginsOf(plan), [plan])

  /**
   * 本轮出现过的插件名（排序后拼成签名）。
   * 用签名而不是 `rawSteps` 做依赖：轮询每 500ms 换一个新的 steps 数组，
   * 直接依赖它会让隐藏集、裁剪后的步骤、步骤记录每次全部重建，memo 全部失效。
   */
  const pluginSignature = useMemo(() => {
    const seen = new Set<string>()
    for (const step of rawSteps) for (const call of step.calls) seen.add(resolve(call.tool).plugin)
    return [...seen].sort().join('\u0000')
  }, [rawSteps, resolve])

  const offPlan = useMemo(() => {
    const present = pluginSignature === '' ? [] : pluginSignature.split('\u0000')
    return offPlanPluginsOf(present, preset)
  }, [pluginSignature, preset])

  /** 预设里关掉显示的 + 预设之外被调用的插件；两者都默认不出现。 */
  const hiddenPlugins = useMemo(() => {
    const out = [...explicitHidden]
    for (const plugin of offPlan) if (!out.includes(plugin)) out.push(plugin)
    return out
  }, [explicitHidden, offPlan])
  /** 预设把整轮调用都藏光时自动先显示全部，避免默认落在一张空页上。 */
  const presetEmptiesRound = useMemo(
    () => hidesAllCalls(rawSteps, hiddenPlugins, resolve),
    [rawSteps, hiddenPlugins, resolve]
  )
  const showHidden = hiddenChoice === 'show' || (hiddenChoice === 'auto' && presetEmptiesRound)
  const hiddenSet = useMemo(
    () => new Set(showHidden ? [] : hiddenPlugins),
    [hiddenPlugins, showHidden]
  )
  const steps = useMemo(() => filterSteps(rawSteps, hiddenSet, resolve), [rawSteps, hiddenSet, resolve])

  const chooseHidden = (next: 'show' | 'hide'): void => {
    rememberHiddenChoice(sessionId, next)
    setHiddenChoice(next)
  }
  const revealAll = (): void => { chooseHidden('show') }
  const toggleHidden = (): void => {
    chooseHidden(showHidden ? 'hide' : 'show')
    setSelectedStep(null)
    setSelectedSeq(null)
    setSelectedPlugin(null)
  }

  /**
   * 可见调用的统计口径。
   * 顶栏、常驻条、来源卡片都按它计数：预设之外的调用既然不显示，就不该在数字里出现，
   * 否则「2 步 · 12 次调用」和列表里能数出来的调用对不上。
   */
  const visibleTotals = useMemo(() => {
    let calls = 0
    let failed = 0
    let blocked = 0
    for (const step of steps) {
      for (const call of step.calls) {
        calls += 1
        if (call.status === 'failed') failed += 1
        if (call.status === 'blocked') blocked += 1
      }
    }
    return { calls, failed, blocked }
  }, [steps])

  /** 隐藏插件的可读名：目录里没登记的（含未归类桶、自动发现项）退回插件键本身，不展示内部前缀。 */
  const hiddenNames = useMemo(() => {
    const names = hiddenPlugins.map(plugin => pluginLabel(plugin, catalog))
    return names.length <= 4 ? names.join('、') : `${names.slice(0, 4).join('、')} 等`
  }, [catalog, hiddenPlugins])

  /** 已确认预设里的插件可读名：空态里告诉用户「预设已确认」，而不是继续让人去配置。 */
  const presetLabels = useMemo(() => {
    if (plan === null) return []
    return [...new Set(plan.entries.map(entry => pluginLabel(entry.plugin, catalog)))]
  }, [plan, catalog])

  /** 插件聚合：只从当前轮已加载的列表、目录与方案派生，不再额外打宿主接口。 */
  const pluginDetail = useMemo((): PluginDetailView | null => {
    if (selectedPlugin === null || round === null) return null
    const entry = catalog.find(item => item.plugin === selectedPlugin)
    const ref: PluginRef = entry === undefined
      ? { plugin: selectedPlugin, displayName: selectedPlugin === 'other' ? '未归类工具' : selectedPlugin, group: 'tool', icon: 'plugin-tool-search' }
      : { plugin: entry.plugin, displayName: entry.displayName, group: entry.group, icon: entry.icon }
    return buildPluginDetail({
      ref,
      entry,
      plan,
      turn: round.turn,
      steps: rawSteps,
      resolve
    })
  }, [selectedPlugin, round, catalog, plan, rawSteps, resolve])

  const pluginAggregates = useMemo(() => pluginTotals(steps, resolve), [steps, resolve])

  /** 使用统计按整轮原始步骤算：不受「隐藏预设外来源」与「按插件筛选」影响。 */
  const used = useMemo(
    () => usedPluginsOf(rawSteps, resolve, plugin => catalog.find(item => item.plugin === plugin)?.displayName),
    [rawSteps, resolve, catalog]
  )

  useEffect(() => {
    if (actionNotice === null || actionNotice.role !== 'status') return
    const timer = window.setTimeout(() => setActionNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [actionNotice])

  const savePlanAsTemplate = async (): Promise<void> => {
    if (plan === null || actionBusy !== null) return
    setActionBusy('template')
    setActionNotice(null)
    try {
      const turnNo = round?.turn ?? turn
      const labels = plan.entries.map(entry => catalog.find(item => item.plugin === entry.plugin)?.displayName ?? entry.plugin)
      const name = templateNameFromPlan(labels, turnNo)
      const note = turnNo === null
        ? `来自执行记录 · 修订 r${plan.revision}`
        : `来自执行记录第 ${turnNo} 轮 · 修订 r${plan.revision}`
      await saveTemplate(sessionId, { name, note, snapshot: templateSnapshotFromPlan(plan) })
      setActionNotice({ text: `已存为模板「${name}」，可在预设页「模板」里应用`, role: 'status' })
    } catch (error) {
      setActionNotice({
        text: error instanceof HostRequestError ? error.message : error instanceof Error ? error.message : '存为模板失败',
        role: 'alert'
      })
    } finally {
      setActionBusy(null)
    }
  }

  const changesSeq = round?.changes?.seq

  /**
   * 轮次工作区改动：宿主有 `/api/changes.summary` 才显示；没有路由就静默不显示。
   * 依赖只有「会话 + 轮次 + 改动 seq」：同一轮轮询时 seq 不变，就不会清空重取，
   * 改动栏不会跟着 500ms 的刷新闪一下。
   */
  useEffect(() => {
    if (changesSeq === undefined) {
      setChanges(null)
      return
    }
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
  }, [sessionId, turn, changesSeq])

  /** 筛选只作用于展示：步骤按插件裁剪，无该插件调用的步骤整条隐藏。 */
  const viewSteps = useMemo(() => {
    if (pluginFilter === null) return steps
    return narrowSteps(
      steps,
      call => resolve(call.tool).plugin === pluginFilter,
      narrowKey(resolve, `plugin:${pluginFilter}`)
    )
  }, [steps, pluginFilter, resolve])

  /**
   * 步骤 → 画布记录：同一个步骤对象只算一次。
   * 增量合并后没变的步骤引用不变，这里直接命中缓存，StepNode 的 memo 才生效。
   */
  const stepRecords = useMemo(() => {
    const cache = stepRecordCache.current
    return viewSteps.map(step => {
      const hit = cache.get(step.index)
      if (hit !== undefined && hit.source === step) return hit
      const entry = {
        source: step,
        record: {
          index: step.index,
          status: step.status,
          startedAt: step.startedAt,
          durationMs: step.durationMs,
          calls: step.calls.map(call => toCallRecord(call, resolve(call.tool))),
          ...(step.edgeLabel === undefined ? {} : { edgeLabel: step.edgeLabel })
        } satisfies StepRecord
      }
      cache.set(step.index, entry)
      return entry
    })
  }, [viewSteps, resolve])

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
  const failures = visibleTotals.failed
  useEffect(() => {
    if (round === null || round.turn === null) return
    if (announcedTurn.current === round.turn) return
    announcedTurn.current = round.turn
    setAnnouncement(`第 ${round.turn} 轮，${steps.length} 步，${visibleTotals.calls} 次调用${visibleTotals.failed === 0 ? '' : `，${visibleTotals.failed} 失败`}`)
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
    if (round === null || selectedCallSeq === null) return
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
  }, [round === null, selectedCallSeq, selectedCallStatus, detailTick, sessionId])

  const selectedStepKey = selectedCallSeq === null && selectedStepView !== null && round !== null
    ? `${round.turn}:${selectedStepView.index}`
    : null

  // 步骤详情同样懒加载；只有没有选中调用时才取。
  useEffect(() => {
    if (round === null || selectedStepKey === null || selectedStepView === null) return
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
  }, [round === null, selectedStepKey, round?.turn, round?.open, selectedStepView?.index, detailTick, sessionId])

  const liveMode: LiveBarMode = round === null
    ? 'idle'
    : round.open
      ? (visibleTotals.blocked > 0 ? 'has-blocked' : 'running')
      : (visibleTotals.blocked > 0 ? 'has-blocked' : 'idle')
  const runningCall = ((): { seq: number; pluginDisplayName: string; tool: string; startedAt: number } | null => {
    if (round === null || !round.open) return null
    // 优先报可见的调用；当前进行中的调用恰好被预设隐藏时回退到真实调用，常驻条不至于空转。
    const pick = (list: readonly RoundStepView[]): HostCall | null => {
      for (const step of list) for (const call of step.calls) if (call.status === 'running') return call
      return null
    }
    const call = pick(steps) ?? pick(round.steps)
    if (call === null) return null
    return {
      seq: call.seq,
      pluginDisplayName: resolve(call.tool).displayName,
      tool: call.tool,
      startedAt: (round.originEpoch ?? Date.now()) + (call.startedAt ?? 0)
    }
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
        : h(Stats, { steps: steps.length, calls: visibleTotals.calls, failed: visibleTotals.failed, blocked: visibleTotals.blocked }),
      controls
    )
  })

  const onFlowScroll = (): void => {
    if (programmaticScroll.current) return
    setFollow(false)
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
    if (loading) {
      return h('div', { style: { padding: 24 } }, h(Skeleton, { rows: 3, height: METRICS.stepHeaderHeight }))
    }
    if (loadError !== null) {
      return h('div', { style: { padding: 24 } },
        h(EmptyState, {
          icon: 'warning',
          text: '取不到这一轮',
          sub: loadError,
          action: h(Button, { variant: 'secondary', onClick: () => setTick(value => value + 1), children: '重试' })
        })
      )
    }
    if (steps.length === 0) {
      const allHidden = hiddenPlugins.length > 0 && !showHidden && (round?.totals.calls ?? 0) > 0
      const empty = emptyRoundView({ round, plan, turns, allHidden, presetLabels })
      const action = empty.action
      const onAction = (): void => {
        if (action === null) return
        if (action.kind === 'reveal-all') {
          revealAll()
          return
        }
        if (action.kind === 'open-plan') {
          props.onViewChange?.('plan')
          return
        }
        if (action.turn === undefined) return
        setTurn(action.turn)
        setPluginFilter(null)
        setSelectedCallSeqReset()
      }
      return h('div', { style: { padding: 24 } },
        h(EmptyState, {
          icon: empty.icon,
          text: empty.text,
          sub: empty.sub,
          action: action === null
            ? null
            : h(Button, { variant: 'secondary', onClick: onAction, children: action.label })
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
          alignItems: horizontalFlow ? 'center' : (mobile ? 'stretch' : 'center'),
          outline: 'none'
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
            h(Text, { size: 12, tone: 'secondary' }, `已超过 ${STEP_SEED} 步，切时序更合适`),
            h(Button, { variant: 'text', onClick: () => setView('timeline'), children: '切到时序' })
          )
        : null
    )

    const panelWidth = tier === 'wide' ? 360 : tier === 'mid' ? 300 : 0
    const laneViewport = Math.max(320, width - panelWidth - 96)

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
              pxPerMs: fitPxPerMs(expandedCalls.totalMs, laneViewport, 0.08) * zoom,
              open: round.open,
              originEpoch: round.originEpoch,
              mobile,
              tier,
              width,
              selectedSeq,
              resolve,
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
      const pxPerMs = fitPxPerMs(totalMs, laneViewport, 0.04) * zoom
      const pluginCount = new Set(callRows.map(row => resolve(row.call.tool).plugin)).size
      return h(
        'div',
        { style: { flex: 1, minHeight: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h(Text, { size: 12, tone: 'secondary' }, `整轮时序 · ${pluginCount} 个来源`),
          h('span', { style: { flex: 1 } }),
          mobile ? null : h(Button, { variant: 'text', onClick: () => setZoom(1), children: '适配' }),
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
        ? h('div', { style: { padding: 16 } }, h(Text, { size: 12, tone: 'secondary' }, '选中一个插件、步骤或调用查看细节。'))
        : h(RecordInspector, {
            level: inspectorLevel,
            preferResult: worksetDestination(props.ctx.navigation?.params) === 'results',
            navigationRevision: props.ctx.navigation?.revision,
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

  const recordReady = round !== null && steps.length > 0
  const recordSkipLinks = skipLinks(recordReady, [
    { href: `#${RECORD_FLOW_ID}`, label: '跳到流程' },
    { href: `#${RECORD_INSPECTOR_ID}`, label: '跳到检查器' }
  ])

  return h(WorksetRoot, {},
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
          totalCalls: visibleTotals.calls,
          blockedCount: visibleTotals.blocked,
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
      totalCalls: visibleTotals.calls,
      onChange: next => {
        setPluginFilter(next)
        setSelectedStep(null)
        setSelectedSeq(null)
        setSelectedPlugin(null)
      }
    }),
    round === null
      ? null
      : h(CoverageBar, {
          used,
          hasPlan: plan !== null && plan.entries.length > 0,
          notice: actionNotice,
          busy: actionBusy,
          canSaveTemplate: plan !== null,
          onSaveTemplate: () => { void savePlanAsTemplate() }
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
        h(Text, { size: 12, tone: 'secondary', style: { ...ellipsisStyle, flex: '0 1 auto', minWidth: 0 } },
          showHidden
            ? `已显示全部：按预设本应隐藏 ${hiddenPlugins.length} 个来源`
            : `只显示预设里的 ${pluginAggregates.length} 个来源；已隐藏 ${hiddenPlugins.length} 个：${hiddenNames}`),
        h('span', { style: { flex: 1 } }),
        h(Button, {
          variant: 'text',
          onClick: toggleHidden,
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
    ...(props.onViewChange === undefined ? {} : { onViewChange: props.onViewChange })
  })
}
