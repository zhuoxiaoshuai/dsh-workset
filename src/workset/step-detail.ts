/**
 * 一个步骤的详情：本步输入、调用清单、用量与上下文。
 * 只在步骤被选中且没有选中调用时加载；调用详情仍走 `buildCallDetail`。
 */
import type { Session } from '@deepseek-ai/dsh-session'
import type { TokenUsage } from '@deepseek-ai/dsh-llm'
import type { WorksetEntries } from './entries.ts'
import type { PresentationDefinition } from './call-detail.ts'
import { clipByBytes } from './call-detail.ts'
import { scopeHeaderTools, summarizeHeader, type HeaderSummary } from './header.ts'
import { deriveRound } from './round.ts'
import { TURN_END_LABELS } from './labels.ts'

export const CAP_STEP_MESSAGES = 3
export const CAP_STEP_MESSAGE_BYTES = 2 * 1024

export interface WorksetStepDetail {
  readonly identity: {
    readonly turn: number
    readonly step: number
    readonly status: string
    readonly startedAt: number | null
    readonly durationMs: number | null
  }
  readonly usage?: TokenUsage & { readonly scope: 'step' }
  readonly userMessages: readonly {
    readonly seq: number
    readonly source?: string
    readonly text: string
    readonly truncated: boolean
  }[]
  readonly previous: null | {
    readonly step: number
    readonly calls: number
    readonly failed: number
    readonly blocked: number
  }
  readonly injected: readonly {
    readonly kind: 'addition' | 'removal'
    readonly tool: string
    readonly seq: number
  }[]
  readonly calls: readonly {
    readonly seq: number
    readonly callId: string
    readonly plugin: string
    readonly pluginLabel?: string
    readonly tool: string
    readonly status: string
    readonly resultBytes?: number
    readonly resultPreview?: string
    readonly callTitle?: string
  }[]
  readonly header: HeaderSummary
  readonly contextWindow?: number
  readonly turnEnd?: { readonly reason: string; readonly label: string }
}

type EventLog = ReturnType<Session['snapshotEvents']>
type RawEvent = { readonly type: string; readonly seq: number; readonly time: number; readonly data: unknown }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function rawEvent(event: EventLog[number]): RawEvent {
  return event as unknown as RawEvent
}

function messageText(value: unknown): string {
  if (!isObject(value) || !Array.isArray(value.content)) return ''
  return value.content.flatMap(block =>
    isObject(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
  ).join('\n')
}

function sourceOf(value: unknown): string | undefined {
  if (!isObject(value) || !isObject(value.source)) return undefined
  return typeof value.source.kind === 'string' ? value.source.kind : undefined
}

function contextWindowAt(events: EventLog, seq: number): number | undefined {
  let found: number | undefined
  for (const event of events) {
    const raw = rawEvent(event)
    if (raw.type !== 'request/context' || raw.seq > seq) continue
    const data = raw.data as Record<string, unknown>
    if (typeof data.contextWindow === 'number') found = data.contextWindow
  }
  return found
}

/**
 * 构造步骤详情；步骤不存在或没有调用时返回 undefined。
 */
export function buildStepDetail(
  session: Session,
  turn: number,
  stepIndex: number,
  entries: WorksetEntries,
  definitionOf: (tool: string) => PresentationDefinition | undefined,
): WorksetStepDetail | undefined {
  const events = session.snapshotEvents()
  const round = deriveRound(events, turn)
  const step = round.steps.find(item => item.index === stepIndex)
  if (step === undefined) return undefined

  let stepStart: number | undefined
  let stepEnd: number | undefined
  for (const event of events) {
    if (event.type !== 'step/start' && event.type !== 'step/end') continue
    const data = event.data as Record<string, unknown>
    if (data.turn !== turn || data.step !== stepIndex) continue
    if (event.type === 'step/start') stepStart ??= event.seq
    else stepEnd = event.seq
  }
  const lastSeq = stepEnd ?? stepStart ?? 0

  const turnStart = events.find(event => {
    if (event.type !== 'turn/start') return false
    return (event.data as Record<string, unknown>).turn === turn
  })
  const previousStep = round.steps.filter(item => item.index < stepIndex).at(-1)
  const previousEnd = previousStep === undefined
    ? undefined
    : events.find(event => {
        if (event.type !== 'step/end') return false
        const data = event.data as Record<string, unknown>
        return data.turn === turn && data.step === previousStep.index
      })?.seq
  const lower = previousEnd ?? turnStart?.seq ?? 0
  const upper = stepStart ?? lastSeq
  const messages = events
    .filter(event => event.type === 'user/message' && event.seq >= lower && event.seq <= upper)
    .slice(-CAP_STEP_MESSAGES)
    .map(event => {
      const clipped = clipByBytes(messageText(event.data), CAP_STEP_MESSAGE_BYTES)
      return {
        seq: event.seq,
        ...(sourceOf(event.data) === undefined ? {} : { source: sourceOf(event.data) }),
        text: clipped.text,
        truncated: clipped.truncated,
      }
    })

  const injected: Array<{ kind: 'addition' | 'removal'; tool: string; seq: number }> = []
  for (const event of events) {
    if (event.type !== 'developer/message') continue
    const data = event.data as Record<string, unknown>
    if (data.turn !== turn || data.step !== stepIndex || !isObject(data.message) || !Array.isArray(data.message.content)) continue
    for (const block of data.message.content) {
      if (!isObject(block) || typeof block.toolName !== 'string') continue
      if (block.type === 'tool-addition') injected.push({ kind: 'addition', tool: block.toolName, seq: event.seq })
      if (block.type === 'tool-removal') injected.push({ kind: 'removal', tool: block.toolName, seq: event.seq })
    }
  }

  const calls = step.calls.map(call => {
    const entry = entries.entryForTool(call.tool)
    const presentation = definitionOf(call.tool)
    let callTitle: string | undefined
    if (presentation?.presentCall !== undefined) {
      try {
        const parsed = call.argsRaw === undefined ? undefined : JSON.parse(call.argsRaw) as unknown
        if (parsed !== undefined) callTitle = presentation.presentCall(parsed)?.title
      } catch { /* 参数截断或不是 JSON 时不呈现调用标题 */ }
    }
    const resultEvent = events.find(event => {
      if (event.type !== 'tool/result') return false
      const data = event.data as Record<string, unknown>
      return isObject(data.message) && data.message.toolCallId === call.callId
    })
    const resultText = resultEvent === undefined
      ? undefined
      : messageText((resultEvent.data as Record<string, unknown>).message)
    const clipped = resultText === undefined ? undefined : clipByBytes(resultText, 500)
    return {
      seq: call.seq,
      callId: call.callId,
      plugin: entry?.plugin ?? 'unknown',
      ...(entry?.label === undefined ? {} : { pluginLabel: entry.label }),
      tool: call.tool,
      status: call.status,
      ...(call.resultBytes === undefined ? {} : { resultBytes: call.resultBytes }),
      ...(clipped?.text === undefined ? {} : { resultPreview: clipped.text }),
      ...(callTitle === undefined ? {} : { callTitle }),
    }
  })

  const turnEndEvent = events.find(event => {
    if (event.type !== 'turn/end') return false
    const data = event.data as Record<string, unknown>
    return data.turn === turn && isObject(data.reason) && typeof data.reason.kind === 'string'
  })
  const reason = turnEndEvent === undefined
    ? undefined
    : (turnEndEvent.data as Record<string, unknown>).reason as Record<string, unknown>

  return {
    identity: {
      turn,
      step: step.index,
      status: step.status,
      startedAt: step.startedAt,
      durationMs: step.durationMs,
    },
    ...(step.usage === undefined ? {} : { usage: { ...step.usage, scope: 'step' as const } }),
    userMessages: messages,
    previous: previousStep === undefined
      ? null
      : {
          step: previousStep.index,
          calls: previousStep.calls.length,
          failed: previousStep.calls.filter(call => call.status === 'failed').length,
          blocked: previousStep.calls.filter(call => call.status === 'blocked').length,
        },
    injected,
    calls,
    header: scopeHeaderTools(summarizeHeader(events, lastSeq), calls.map(call => call.tool)),
    ...(contextWindowAt(events, lastSeq) === undefined ? {} : { contextWindow: contextWindowAt(events, lastSeq) }),
    ...(reason === undefined || typeof reason.kind !== 'string'
      ? {}
      : { turnEnd: { reason: reason.kind, label: TURN_END_LABELS[reason.kind] ?? reason.kind } }),
  }
}
