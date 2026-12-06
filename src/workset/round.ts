/**
 * 记录页的数据源：把一轮的会话日志派生成"步骤 + 调用"结构。
 *
 * 原则（与前端落地方案 §5 一致）：
 * - 只读日志，不另立存储；页面刷新即重算，不做增量补丁。
 * - 时间统一换算成"相对本轮起点"的毫秒；缺开始时间就不编结束时间。
 * - 调用与结果按 callId 配对；没结果时只有在步骤已收口后才判为中断。
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session'

const BLOCK_CODES = ['ENV_MISMATCH', 'INSTANCE_MISMATCH', 'INSTANCE_UNKNOWN', 'APPROVAL_DENIED'] as const
export type BlockCode = (typeof BLOCK_CODES)[number]

export interface RoundCallView {
  readonly seq: number
  readonly callId: string
  readonly tool: string
  readonly status: 'success' | 'failed' | 'blocked' | 'running' | 'interrupted'
  readonly startedAt: number | null
  readonly durationMs: number | null
  readonly blockCode?: BlockCode
  /** 参数原文（已按 MAX_ARG_CHARS 截断），供详情面板展示。 */
  readonly argsRaw?: string
  /** 失败原因：错误名 + 宿主给的用户可读 reason。 */
  readonly failure?: { readonly name: string; readonly reason?: string }
}

export interface RoundStepView {
  readonly index: number
  readonly status: 'done' | 'running' | 'has-failed' | 'has-blocked' | 'interrupted'
  readonly startedAt: number | null
  readonly durationMs: number | null
  readonly calls: readonly RoundCallView[]
  readonly edgeLabel?: { readonly text: string; readonly failed: boolean }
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
}

/** 参数原文上限，超出只留前段（页面不需要完整参数）。 */
const MAX_ARG_CHARS = 4096

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function blockCodeOf(error: unknown): BlockCode | undefined {
  if (!isObject(error) || typeof error.code !== 'string') return undefined
  return BLOCK_CODES.find(code => code === error.code)
}

interface Pairing {
  readonly step: number
  readonly tool: string
  readonly callSeq: number
  readonly callTime: number
  readonly argsRaw?: string
  resultTime?: number
  isError: boolean
  blockCode?: BlockCode
  failure?: { name: string; reason?: string }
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

export function deriveRound(events: readonly SessionEvent[], turn?: number | null): RoundView {
  const target = turn ?? latestTurn(events)
  if (target === null) {
    return { turn: null, open: false, originEpoch: null, startedAt: null, durationMs: null, steps: [], totals: { calls: 0, failed: 0, blocked: 0 } }
  }

  const inTurn: SessionEvent[] = []
  for (const event of events) {
    const data = event.data as unknown
    if (isObject(data) && typeof data.turn === 'number' && data.turn === target) inTurn.push(event)
  }

  let turnStart: SessionEvent | undefined
  let turnEnd: SessionEvent | undefined
  for (const event of inTurn) {
    if (event.type === 'turn/start' && turnStart === undefined) turnStart = event
    if (event.type === 'turn/end') turnEnd = event
  }
  const origin = (turnStart ?? inTurn[0])?.time ?? 0
  const rel = (time: number): number => Math.max(0, time - origin)

  const stepStart = new Map<number, number>()
  const stepEnd = new Map<number, number>()
  const pairs = new Map<string, Pairing>()
  const order: Pairing[] = []

  for (const event of inTurn) {
    const data = event.data as Record<string, unknown>
    if (typeof data.step !== 'number') continue
    if (event.type === 'step/start') {
      if (!stepStart.has(data.step)) stepStart.set(data.step, event.time)
      continue
    }
    if (event.type === 'step/end') {
      stepEnd.set(data.step, event.time)
      continue
    }
    if (event.type === 'tool/call') {
      if (typeof data.callId !== 'string') continue
      const args = typeof data.arguments === 'string' ? data.arguments : undefined
      const pairing: Pairing = {
        step: data.step,
        tool: typeof data.name === 'string' ? data.name : 'unknown',
        callSeq: event.seq,
        callTime: event.time,
        ...(args === undefined ? {} : { argsRaw: args.length > MAX_ARG_CHARS ? `${args.slice(0, MAX_ARG_CHARS)}…` : args }),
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
      pairing.resultTime = event.time
      if (message.isError === true) pairing.isError = true
      pairing.blockCode = blockCodeOf(data.error)
      if (isObject(data.error)) {
        const name = typeof data.error.name === 'string' ? data.error.name : 'Error'
        const reason = typeof data.error.reason === 'string' ? data.error.reason : undefined
        pairing.failure = { name, ...(reason === undefined ? {} : { reason }) }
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
  const lastIndex = stepNumbers.at(-1)

  for (const index of stepNumbers) {
    const stepCalls = order.filter(pairing => pairing.step === index)
    const start = stepStart.get(index)
    const end = stepEnd.get(index)
    let failedInStep = 0
    let blockedInStep = 0

    const rendered: RoundCallView[] = stepCalls.map(pairing => {
      const status: RoundCallView['status'] = pairing.blockCode !== undefined
        ? 'blocked'
        : pairing.resultTime !== undefined
          ? (pairing.isError ? 'failed' : 'success')
          : end !== undefined
            ? 'interrupted'
            : 'running'
      calls += 1
      if (status === 'failed') { failedInStep += 1; failedTotal += 1 }
      if (status === 'blocked') { blockedInStep += 1; blockedTotal += 1 }
      return {
        seq: pairing.callSeq,
        callId: '',
        tool: pairing.tool,
        status,
        startedAt: rel(pairing.callTime),
        durationMs: pairing.resultTime === undefined ? null : Math.max(0, pairing.resultTime - pairing.callTime),
        ...(pairing.blockCode === undefined ? {} : { blockCode: pairing.blockCode }),
        ...(pairing.argsRaw === undefined ? {} : { argsRaw: pairing.argsRaw }),
        ...(pairing.failure === undefined ? {} : { failure: pairing.failure }),
      }
    })

    const status: RoundStepView['status'] = blockedInStep > 0
      ? 'has-blocked'
      : failedInStep > 0
        ? 'has-failed'
        : end === undefined && index === lastIndex
          ? 'running'
          : 'done'

    const view: RoundStepView = {
      index,
      status,
      startedAt: start === undefined ? null : rel(start),
      durationMs: start === undefined || end === undefined ? null : Math.max(0, end - start),
      calls: rendered,
      ...(previous === undefined ? {} : { edgeLabel: edgeOf(previous) }),
    }
    steps.push(view)
    previous = view
  }

  const open = turnEnd === undefined

  return {
    turn: target,
    open,
    originEpoch: turnStart === undefined ? (inTurn.length === 0 ? null : inTurn[0]!.time) : origin,
    startedAt: turnStart === undefined ? (inTurn.length === 0 ? null : rel(inTurn[0]!.time)) : 0,
    durationMs: turnEnd === undefined ? null : Math.max(0, turnEnd.time - origin),
    steps,
    totals: { calls, failed: failedTotal, blocked: blockedTotal },
  }
}

function edgeOf(step: RoundStepView): { text: string; failed: boolean } {
  const count = step.calls.length
  const failed = step.calls.some(call => call.status === 'failed' || call.status === 'blocked')
  return { text: `${count} 条结果`, failed }
}
