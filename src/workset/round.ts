/**
 * 记录页的数据源：把一轮的会话日志派生成"步骤 + 调用"结构。
 *
 * 原则（与前端落地方案 §5 一致）：
 * - 只读日志，不另立存储；首屏整轮派生，运行中由 `sliceRound` 只回传有变化的步骤。
 * - 时间统一换算成"相对本轮起点"的毫秒；缺开始时间就不编结束时间。
 * - 调用与结果按 callId 配对；没结果时在步骤或轮次已收口后判为中断。
 * - 调用级只放轻摘要；结果正文、审批、PTC、产物由详情接口按 seq 懒加载。
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { TokenUsage } from '@deepseek-ai/dsh-llm'
import { capDeclaration, declarationFrom, type ToolDeclaration, type ToolDeclarationSource } from './declaration.ts'
import { buildDeclarationHistory } from './declaration-history.ts'

export type { ToolDeclaration, ToolParam, ToolDeclarationSource } from './declaration.ts'
export { declarationFrom } from './declaration.ts'

/**
 * 被拦下的错误码。`APPROVAL_DENIED` 是旧日志兼容；alpha.2 的真实码是
 * APPROVAL_REJECTED / APPROVAL_CANCELLED / APPROVAL_UNAVAILABLE。
 * 工作集只做建议，不再产生 guard 拦截码；ENV_MISMATCH / PLAN_SCOPE / PARAM_MISMATCH /
 * PARAM_MISSING / INSTANCE_* 保留只为读旧日志时仍能把方块识别成历史 guard 拦截。
 */
export const BLOCK_CODES = [
  'ENV_MISMATCH',
  'PLAN_SCOPE',
  'INSTANCE_MISMATCH',
  'INSTANCE_UNKNOWN',
  'PARAM_MISMATCH',
  'PARAM_MISSING',
  'APPROVAL_REJECTED',
  'APPROVAL_CANCELLED',
  'APPROVAL_UNAVAILABLE',
  'APPROVAL_DENIED',
] as const
export type BlockCode = (typeof BLOCK_CODES)[number] | string
export type BlockKind = 'guard' | 'approval'

export interface RoundCallView {
  readonly seq: number
  readonly callId: string
  readonly tool: string
  readonly status: 'success' | 'failed' | 'blocked' | 'running' | 'interrupted'
  readonly startedAt: number | null
  readonly durationMs: number | null
  readonly blockCode?: BlockCode
  readonly blockKind?: BlockKind
  /** 参数原文（已按 MAX_ARG_CHARS 截断），供列表兜底展示；完整参数走详情接口。 */
  readonly argsRaw?: string
  /** 失败原因：错误名、错误码 + 宿主给的用户可读 reason。 */
  readonly failure?: { readonly name: string; readonly code?: string; readonly reason?: string }
  /** 调用时点的工具声明（由 attachDeclarations 补），不是当前注册表。 */
  readonly declaration?: ToolDeclaration
  readonly declarationSource?: ToolDeclarationSource
  /** 结果事件的 seq / 模型可见内容字节数；结果正文不在列表层。 */
  readonly resultSeq?: number
  readonly resultBytes?: number
}

export interface RoundStepView {
  readonly index: number
  readonly status: 'done' | 'running' | 'has-failed' | 'has-blocked' | 'interrupted'
  readonly startedAt: number | null
  readonly durationMs: number | null
  readonly calls: readonly RoundCallView[]
  readonly edgeLabel?: { readonly text: string; readonly failed: boolean }
  /** 本步 assistant/message 上报的用量；只能归因到整步，不能归因单次工具。 */
  readonly usage?: TokenUsage
  /** 本步内最后一个事件的 seq；增量拉取（`since`）只回传比它之后的步骤。 */
  readonly lastSeq?: number
}

export interface RoundView {
  readonly turn: number | null
  readonly open: boolean
  /** 本轮起点（epoch ms）：相对时间加它就是绝对时间。 */
  readonly originEpoch: number | null
  readonly startedAt: number | null
  readonly durationMs: number | null
  readonly steps: readonly RoundStepView[]
  readonly totals: { readonly calls: number; readonly failed: number; readonly blocked: number }
  /** 本轮最后一个事件的 seq；页面拿它作为增量拉取的游标。 */
  readonly lastSeq?: number
  /** 本轮 `workspace/changes` 事件的 seq；P2 由页面再取汇总，不把文件清单塞进列表。 */
  readonly changes?: { readonly seq: number }
  /** turn/end 的 reason.kind；没有收口时缺省。 */
  readonly endReason?: string
}

/** 参数原文上限，超出只留前段（页面不需要完整参数）。 */
const MAX_ARG_CHARS = 4096

/** 超长截断：保留 max-1 字符再加省略号，总长恰为 max；未超限原样返回。 */
export function truncateArgs(raw: string, max: number = MAX_ARG_CHARS): string {
  if (raw.length <= max) return raw
  return `${raw.slice(0, max - 1)}…`
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length
}

/** 结果正文的模型可见字节数；只用于列表摘要，不把正文带出日志层。 */
function resultBytesOf(message: Record<string, unknown>): number {
  const content = Array.isArray(message.content) ? message.content : []
  return utf8Bytes(JSON.stringify(content))
}

function blockOf(error: unknown): { code: string; kind: BlockKind } | undefined {
  if (!isObject(error) || typeof error.code !== 'string' || !error.code) return undefined
  const code = error.code
  const name = typeof error.name === 'string' ? error.name : ''
  // name 是宿主给出的失败身份：workset / ApprovalError 优先，缺 name 的旧日志再按码兜底。
  if (name === 'workset') return { code, kind: 'guard' }
  if (name === 'ApprovalError') return { code, kind: 'approval' }
  if ((BLOCK_CODES as readonly string[]).includes(code)) {
    return { code, kind: code.startsWith('APPROVAL_') ? 'approval' : 'guard' }
  }
  return undefined
}

interface Pairing {
  readonly step: number
  readonly callId: string
  readonly tool: string
  readonly callSeq: number
  readonly callTime: number
  readonly argsRaw?: string
  resultSeq?: number
  resultBytes?: number
  resultTime?: number
  isError: boolean
  blockCode?: BlockCode
  blockKind?: BlockKind
  failure?: { name: string; code?: string; reason?: string }
}

/** 最近一轮的编号：以 turn/start、step/start、tool/call 三种事件里出现的最大 turn 为准。 */
export function latestTurn(events: readonly SessionEvent[]): number | null {
  let latest: number | null = null
  for (const event of events) {
    const data = event.data as unknown
    if (!isObject(data) || typeof data.turn !== 'number') continue
    if (latest === null || data.turn > latest) latest = data.turn
  }
  return latest
}

function turnEndReasonOf(event: SessionEvent | undefined): string | undefined {
  if (event === undefined) return undefined
  const data = event.data as unknown
  if (!isObject(data) || !isObject(data.reason)) return undefined
  return typeof data.reason.kind === 'string' ? data.reason.kind : undefined
}

export function deriveRound(events: readonly SessionEvent[], turn?: number | null): RoundView {
  const target = turn ?? latestTurn(events)
  if (target === null) {
    return { turn: null, open: false, originEpoch: null, startedAt: null, durationMs: null, steps: [], totals: { calls: 0, failed: 0, blocked: 0 }, lastSeq: 0 }
  }

  const inTurn: SessionEvent[] = []
  for (const event of events) {
    const data = event.data as unknown
    if (isObject(data) && typeof data.turn === 'number' && data.turn === target) inTurn.push(event)
  }

  let turnStart: SessionEvent | undefined
  let turnEnd: SessionEvent | undefined
  let changes: SessionEvent | undefined
  for (const event of inTurn) {
    if (event.type === 'turn/start' && turnStart === undefined) turnStart = event
    if (event.type === 'turn/end') turnEnd = event
    if ((event as { readonly type: string }).type === 'workspace/changes') changes = event
  }
  const origin = (turnStart ?? inTurn[0])?.time ?? 0
  const rel = (time: number): number => Math.max(0, time - origin)
  const turnEnded = turnEnd !== undefined

  const stepStart = new Map<number, number>()
  const stepEnd = new Map<number, number>()
  const usage = new Map<number, TokenUsage>()
  /** 每一步最后一条事件的 seq：增量拉取按它判断哪些步骤需要重传。 */
  const stepLastSeq = new Map<number, number>()
  const pairs = new Map<string, Pairing>()
  const order: Pairing[] = []
  let turnLastSeq = 0

  for (const event of inTurn) {
    if (event.seq > turnLastSeq) turnLastSeq = event.seq
    const data = event.data as Record<string, unknown>
    if (typeof data.step !== 'number') continue
    stepLastSeq.set(data.step, Math.max(stepLastSeq.get(data.step) ?? 0, event.seq))
    if (event.type === 'step/start') {
      if (!stepStart.has(data.step)) stepStart.set(data.step, event.time)
      continue
    }
    if (event.type === 'step/end') {
      stepEnd.set(data.step, event.time)
      continue
    }
    if (event.type === 'assistant/message') {
      const reported = isObject(data.usage) ? data.usage as unknown as TokenUsage : undefined
      if (reported !== undefined) usage.set(data.step, reported)
      continue
    }
    if (event.type === 'tool/call') {
      if (typeof data.callId !== 'string') continue
      const args = typeof data.arguments === 'string' ? data.arguments : undefined
      const pairing: Pairing = {
        step: data.step,
        callId: data.callId,
        tool: typeof data.name === 'string' ? data.name : 'unknown',
        callSeq: event.seq,
        callTime: event.time,
        ...(args === undefined ? {} : { argsRaw: truncateArgs(args) }),
        isError: false,
      }
      pairs.set(data.callId, pairing)
      order.push(pairing)
      continue
    }
    if (event.type === 'tool/result') {
      const message = isObject(data.message) ? data.message : undefined
      if (message === undefined || typeof message.toolCallId !== 'string') continue
      const pairing = pairs.get(message.toolCallId)
      if (pairing === undefined) continue
      pairing.resultSeq = event.seq
      pairing.resultBytes = resultBytesOf(message)
      pairing.resultTime = event.time
      if (message.isError === true) pairing.isError = true
      const block = blockOf(data.error)
      pairing.blockCode = block?.code
      pairing.blockKind = block?.kind
      if (isObject(data.error)) {
        const name = typeof data.error.name === 'string' ? data.error.name : 'Error'
        const code = typeof data.error.code === 'string' ? data.error.code : undefined
        const reason = typeof data.error.reason === 'string' ? data.error.reason : undefined
        pairing.failure = { name, ...(code === undefined ? {} : { code }), ...(reason === undefined ? {} : { reason }) }
      }
    }
  }

  const stepNumbers: number[] = []
  const collect = (step: number): void => { if (!stepNumbers.includes(step)) stepNumbers.push(step) }
  for (const step of stepStart.keys()) collect(step)
  for (const step of stepEnd.keys()) collect(step)
  for (const pairing of order) collect(pairing.step)
  stepNumbers.sort((a, b) => a - b)

  const steps: RoundStepView[] = []
  let calls = 0
  let failedTotal = 0
  let blockedTotal = 0
  let previous: RoundStepView | undefined

  for (const index of stepNumbers) {
    const stepCalls = order.filter(pairing => pairing.step === index)
    // 只有文本、没有工具调用的收口步骤（典型是本轮最后一段回答）不是工作流节点；
    // 留在流程里会变成一个没有内容、也没有耗时的空框。
    if (stepCalls.length === 0) continue
    const start = stepStart.get(index)
    const end = stepEnd.get(index)
    let failedInStep = 0
    let blockedInStep = 0
    let interruptedInStep = 0
    let runningInStep = 0

    const rendered: RoundCallView[] = stepCalls.map(pairing => {
      const status: RoundCallView['status'] = pairing.blockCode !== undefined
        ? 'blocked'
        : pairing.resultTime !== undefined
          ? (pairing.isError ? 'failed' : 'success')
          : (end !== undefined || turnEnded)
            ? 'interrupted'
            : 'running'
      calls += 1
      if (status === 'failed') { failedInStep += 1; failedTotal += 1 }
      if (status === 'blocked') { blockedInStep += 1; blockedTotal += 1 }
      if (status === 'interrupted') interruptedInStep += 1
      if (status === 'running') runningInStep += 1
      return {
        seq: pairing.callSeq,
        callId: pairing.callId,
        tool: pairing.tool,
        status,
        startedAt: rel(pairing.callTime),
        durationMs: pairing.resultTime === undefined ? null : Math.max(0, pairing.resultTime - pairing.callTime),
        ...(pairing.blockCode === undefined ? {} : { blockCode: pairing.blockCode }),
        ...(pairing.blockKind === undefined ? {} : { blockKind: pairing.blockKind }),
        ...(pairing.argsRaw === undefined ? {} : { argsRaw: pairing.argsRaw }),
        ...(pairing.failure === undefined ? {} : { failure: pairing.failure }),
        ...(pairing.resultSeq === undefined ? {} : { resultSeq: pairing.resultSeq }),
        ...(pairing.resultBytes === undefined ? {} : { resultBytes: pairing.resultBytes }),
      }
    })

    // 设计口径（落地方案 §5.4）：running > has-failed > has-blocked > interrupted > done
    const status: RoundStepView['status'] = runningInStep > 0 || (end === undefined && stepCalls.length === 0)
      ? 'running'
      : failedInStep > 0
        ? 'has-failed'
        : blockedInStep > 0
          ? 'has-blocked'
          : interruptedInStep > 0
            ? 'interrupted'
            : 'done'

    const view: RoundStepView = {
      index,
      status,
      startedAt: start === undefined ? null : rel(start),
      durationMs: start === undefined || end === undefined ? null : Math.max(0, end - start),
      calls: rendered,
      lastSeq: stepLastSeq.get(index) ?? 0,
      ...(usage.has(index) ? { usage: usage.get(index) } : {}),
      ...(previous === undefined ? {} : { edgeLabel: edgeOf(previous) }),
    }
    steps.push(view)
    previous = view
  }

  const open = turnEnd === undefined
  const endReason = turnEndReasonOf(turnEnd)

  return {
    turn: target,
    open,
    originEpoch: turnStart === undefined ? (inTurn.length === 0 ? null : inTurn[0]!.time) : origin,
    startedAt: turnStart === undefined ? (inTurn.length === 0 ? null : rel(inTurn[0]!.time)) : 0,
    durationMs: turnEnd === undefined ? null : Math.max(0, turnEnd.time - origin),
    steps,
    totals: { calls, failed: failedTotal, blocked: blockedTotal },
    lastSeq: turnLastSeq,
    ...(changes === undefined ? {} : { changes: { seq: changes.seq } }),
    ...(endReason === undefined ? {} : { endReason }),
  }
}

function edgeOf(step: RoundStepView): { text: string; failed: boolean } {
  const count = step.calls.length
  const failed = step.calls.some(call => call.status === 'failed' || call.status === 'blocked')
  return { text: `${count} 条结果`, failed }
}

/**
 * 增量切片：只留自 `since` 之后有事件的步骤，并把紧随其后的那一步一起带上。
 *
 * 后一步必须带上的原因：箭头上的「N 条结果」标注由前一步派生，前一步的调用数变了，
 * 后一步的标注也跟着变；少传一步，前端合并后箭头就会停在旧数字上。
 * 轮次级字段（totals / open / durationMs / changes / endReason）始终是整轮的当前值。
 */
export function sliceRound(round: RoundView, since: number): { round: RoundView; replaced: readonly number[] } {
  const changed = new Set<number>()
  round.steps.forEach((step, index) => {
    if ((step.lastSeq ?? 0) <= since) return
    changed.add(step.index)
    const next = round.steps[index + 1]
    if (next !== undefined) changed.add(next.index)
  })
  const steps = round.steps.filter(step => changed.has(step.index))
  return { round: { ...round, steps }, replaced: steps.map(step => step.index) }
}

/** 轮次索引：下拉用，只给统计，不铺开每一步。 */
export interface RoundIndexEntry {
  readonly turn: number
  readonly steps: number
  readonly calls: number
  readonly failed: number
  readonly blocked: number
  readonly startEpoch: number | null
  readonly durationMs: number | null
  readonly open: boolean
}

export function listRounds(events: readonly SessionEvent[]): readonly RoundIndexEntry[] {
  const turns: number[] = []
  for (const event of events) {
    const data = event.data as unknown
    if (!isObject(data) || typeof data.turn !== 'number') continue
    if (!turns.includes(data.turn)) turns.push(data.turn)
  }
  return turns
    .sort((a, b) => b - a)
    .map(turn => {
      const round = deriveRound(events, turn)
      return {
        turn,
        steps: round.steps.length,
        calls: round.totals.calls,
        failed: round.totals.failed,
        blocked: round.totals.blocked,
        startEpoch: round.originEpoch,
        durationMs: round.durationMs,
        open: round.open
      }
    })
}

/**
 * 给已派生的调用补上调用时点的工具声明。
 * - 有 events 时按日志重放，区分 header / addition / removed / missing；
 * - 无 events 时保留旧行为，用当前注册表兜底（source=registry）。
 */
export function attachDeclarations(
  round: RoundView,
  lookup: (tool: string) => ToolDeclaration | undefined,
  events?: readonly SessionEvent[],
): RoundView {
  const at = events === undefined ? undefined : buildDeclarationHistory(events, lookup)
  return {
    ...round,
    steps: round.steps.map(step => ({
      ...step,
      calls: step.calls.map(call => {
        const found = at === undefined
          ? (() => {
              const declaration = lookup(call.tool)
              return declaration === undefined
                ? { source: 'missing' as const }
                : { declaration: capDeclaration(declaration), source: 'registry' as const }
            })()
          : at(call.seq, call.tool)
        return {
          ...call,
          ...(found.declaration === undefined ? {} : { declaration: capDeclaration(found.declaration) }),
          declarationSource: found.source,
        }
      })
    }))
  }
}
