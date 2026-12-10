/**
 * 一次插件调用的详情：把 `tool/call` + `tool/result` 以及它们周边的日志事实收敛成
 * 一个可渲染对象。列表层只给轻摘要，这里才读结果正文、meta、审批、PTC、产物。
 *
 * 关键边界：
 * - `presentCall` / `presentResult` 是当前注册表的呈现规则，不是历史快照；只能当建议。
 * - 证据始终是 `content` / `meta` / `error` / 日志事件；presenter 抛错时回退原文。
 * - 结果正文只按块返回，不重复返回一份 text；客户端按块拼接。
 */
import type { Session } from '@deepseek-ai/dsh-session'
import type { ContentBlock, TokenUsage } from '@deepseek-ai/dsh-llm'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import type { ToolResultView } from '@deepseek-ai/dsh-tools'
import type { WorksetEntries, WorksetFieldValue } from './entries.ts'
import { capDeclaration, declarationFrom, type ToolDeclaration, type ToolDeclarationSource } from './declaration.ts'
import { buildDeclarationHistory } from './declaration-history.ts'
import { scopeHeaderTools, summarizeHeader, type HeaderSummary } from './header.ts'
import { ABORT_CAUSE_LABELS, APPROVAL_OUTCOME_LABELS, BLOCK_KIND_LABELS, TURN_END_LABELS } from './labels.ts'
import { planAt } from './plan-store.ts'
import { deriveRound, type BlockKind, type RoundCallView } from './round.ts'
import { instancesFor, type WorksetPlanData } from './types.ts'

/** 详情容量上限；所有截断都带字节数和标记，不把截断伪装成原文。 */
export const CAP_ARGS_BYTES = 24 * 1024
export const CAP_RESULT_BYTES = 32 * 1024
export const CAP_META_BYTES = 8 * 1024
export const CAP_RESULT_BLOCKS = 50
export const CAP_PTC_CALLS = 20
export const CAP_APPROVALS = 5
export const CAP_DELIVERABLES = 20
export const CAP_DECLARATION_PARAMS = 64

export interface PresentationDefinition {
  description?: string
  parameters?: unknown
  presentCall?(args: unknown): { card: string; title?: string } | undefined
  presentResult?(args: unknown, result: ToolResult): ToolResultView | undefined
}

export interface WorksetResultBlockView {
  readonly type: 'text' | 'image' | 'file' | 'unknown'
  readonly bytes: number
  readonly text?: string
  readonly truncated?: boolean
  readonly format?: 'text' | 'json'
  readonly name?: string
  readonly mediaType?: string
  readonly width?: number
  readonly height?: number
  /** 宿主 `/api/file` 图片地址；只由服务端从 attachment 路径生成。 */
  readonly url?: string
  /** 附件标识（sha256 或宿主 id），不是文件内容。 */
  readonly ref?: string
}

export interface WorksetDiffView {
  readonly path: string
  readonly oldText: string | null
  readonly newText: string
  readonly truncated?: boolean
}

/** P2：只是 ToolResultView 的安全投影，不替代原始 content。 */
export type WorksetResultView =
  | { readonly card: 'generic'; readonly title?: string }
  | {
      readonly card: 'terminal'
      readonly title?: string
      readonly output?: string
      readonly outputTruncated?: boolean
      readonly exitCode?: number
      readonly signal?: string
    }
  | {
      readonly card: 'diff'
      readonly title?: string
      readonly diffs: readonly WorksetDiffView[]
      readonly truncated?: boolean
    }
  | {
      readonly card: 'search'
      readonly shape: 'matches'
      readonly title?: string
      readonly files: readonly {
        readonly path: string
        readonly matches: readonly { readonly lineNumber: number; readonly line: string }[]
      }[]
      readonly truncated: boolean
      readonly total: number
    }
  | {
      readonly card: 'search'
      readonly shape: 'paths'
      readonly title?: string
      readonly paths: readonly string[]
      readonly truncated: boolean
      readonly total: number
    }
  | {
      readonly card: 'read'
      readonly title?: string
      readonly path: string
      readonly offset: number
      readonly lines: readonly { readonly number: number; readonly text: string }[]
      readonly totalLines: number
      readonly lang?: string
    }
  | {
      readonly card: 'web'
      readonly kind: 'search'
      readonly title?: string
      readonly sources: readonly {
        readonly url: string
        readonly title?: string
        readonly snippet?: string
        readonly publishedAt?: string
      }[]
      readonly answer?: string
      readonly truncated: boolean
    }
  | {
      readonly card: 'web'
      readonly kind: 'fetch'
      readonly title?: string
      readonly url: string
      readonly statusCode: number
      readonly truncated: boolean
    }

export interface WorksetApprovalView {
  readonly id: string
  readonly askedSeq: number
  readonly decidedSeq?: number
  readonly reason?: string
  readonly outcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' | 'pending'
  readonly outcomeLabel: string
  readonly waitMs: number | null
  readonly state: 'approved' | 'denied' | 'pending'
}

export interface WorksetPtcChildView {
  readonly subCallId: string
  readonly name: string
  readonly status: 'success' | 'failed' | 'running' | 'interrupted'
  readonly argsPreview: string
  readonly resultPreview?: string
  readonly resultBytes?: number
}

export interface WorksetDeliverableView {
  readonly index: number
  readonly seq: number
  readonly name: string
  readonly description?: string
}

export interface WorksetCallPlanView {
  readonly revision: number
  readonly seq: number
  readonly environment: { readonly id: string; readonly displayName?: string }
  readonly injected: boolean
  readonly entry?: {
    /** 单目标兼容字段：等于 instances[0]。 */
    readonly instance?: { readonly id: string; readonly children?: readonly string[] }
    readonly instances?: readonly { readonly id: string; readonly children?: readonly string[] }[]
    readonly recordVisible?: boolean
    readonly hint?: string
    readonly fields?: Readonly<Record<string, WorksetFieldValue>>
  }
}

export interface WorksetCallDetail {
  readonly identity: {
    readonly plugin: string
    readonly pluginLabel?: string
    readonly tool: string
    readonly turn: number
    readonly step: number
    readonly callId: string
    readonly seq: number
  }
  readonly call: {
    readonly seq: number
    readonly callId: string
    readonly tool: string
    readonly status: RoundCallView['status']
    readonly startedAt: number | null
    readonly durationMs: number | null
    readonly argsText: string
    readonly argsBytes: number
    readonly argsTruncated: boolean
    readonly callTitle?: string
    readonly callCard?: string
    readonly block?: { readonly code: string; readonly kind: BlockKind }
    readonly failure?: { readonly name: string; readonly code?: string; readonly reason?: string }
  }
  readonly plan: WorksetCallPlanView | null
  readonly declaration: null | {
    readonly declaration: ToolDeclaration
    readonly source: ToolDeclarationSource
    readonly headerSeq?: number
  }
  readonly result: null | {
    readonly seq: number
    readonly isError: boolean
    readonly error?: { readonly name: string; readonly code?: string; readonly reason?: string }
    readonly title?: string
    readonly card?: string
    readonly view?: WorksetResultView
    readonly terminal?: { readonly exitCode?: number; readonly signal?: string }
    readonly bytes: number
    readonly truncated: boolean
    readonly blocks: readonly WorksetResultBlockView[]
    readonly meta?: unknown
    readonly metaBytes: number
    readonly metaTruncated: boolean
  }
  readonly context: {
    readonly header: HeaderSummary
    readonly headerSeq?: number
    readonly config?: {
      readonly provider?: string
      readonly model?: string
      readonly reasoningEffort?: string
      readonly temperature?: number
      readonly maxTokens?: number
    }
    readonly contextWindow?: number
    readonly usage?: TokenUsage & { readonly scope: 'step' }
    readonly approvals: readonly WorksetApprovalView[]
    readonly ptc: {
      readonly parentCallId?: string
      readonly children: readonly WorksetPtcChildView[]
    }
    readonly deliverables: readonly WorksetDeliverableView[]
    readonly turnEnd?: { readonly reason: string; readonly label: string; readonly seq?: number; readonly abortCause?: string }
  }
  readonly related: {
    readonly resultSeq?: number
    readonly resultBytes?: number
    readonly approvalSeqs: readonly number[]
    readonly ptcSeqs: readonly number[]
    readonly deliverablesSeq?: number
  }
}

type EventLog = ReturnType<Session['snapshotEvents']>
type RawEvent = { readonly type: string; readonly seq: number; readonly time: number; readonly data: unknown }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function rawEvent(event: EventLog[number]): RawEvent {
  return event as unknown as RawEvent
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length
}

/** 按 UTF-8 字节裁切；返回裁切后的文本和是否发生截断。 */
export function clipByBytes(text: string, maxBytes: number): { text: string; truncated: boolean; bytes: number } {
  const total = utf8Bytes(text)
  if (total <= maxBytes) return { text, truncated: false, bytes: total }
  let out = ''
  let bytes = 0
  for (const char of text) {
    const size = utf8Bytes(char)
    if (bytes + size > maxBytes) break
    out += char
    bytes += size
  }
  return { text: out, truncated: true, bytes: total }
}

function parseJson(raw: string): unknown {
  try { return JSON.parse(raw) as unknown } catch { return undefined }
}

function prettyJson(value: unknown): string {
  try { return JSON.stringify(value, null, 2) } catch { return String(value) }
}

const SENSITIVE = ['password', 'token', 'secret', 'authorization', 'apikey', 'api_key', 'cookie', 'credential', 'private_key']

function sensitiveKey(key: string): boolean {
  const lower = key.toLowerCase()
  return SENSITIVE.some(item => lower === item || lower.endsWith(item) || lower.includes(item))
}

/** JSON 值的展示脱敏：敏感键换成 `••••`，深度/数组长度有限制，避免大对象撑爆响应。 */
function redactText(text: string): string {
  return text
    .replace(/(authorization|cookie|password|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1: ••••')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ••••')
    .replace(/([?&](?:access_token|token|secret|password|key)=)[^&\s]+/gi, '$1••••')
}

export const CAP_VIEW_FILES = 10
export const CAP_VIEW_LINES = 300
export const CAP_VIEW_PATHS = 100
export const CAP_VIEW_SOURCES = 20
export const CAP_VIEW_TEXT_BYTES = 16 * 1024
export const CAP_VIEW_ANSWER_BYTES = 8 * 1024

function viewText(value: string, max = CAP_VIEW_TEXT_BYTES): { readonly text: string; readonly truncated: boolean } {
  const clipped = clipByBytes(redactText(value), max)
  return { text: clipped.text, truncated: clipped.truncated }
}

/**
 * 把宿主 `ToolResultView` 收敛成页面可渲染的安全投影。
 * 只取结构化字段；`content` 不在这里重复返回，正文始终以日志为准。
 */
function resultViewOf(value: unknown): WorksetResultView | undefined {
  if (!isObject(value) || typeof value.card !== 'string') return undefined
  const title = typeof value.title === 'string' && value.title.trim() !== '' ? redactText(value.title) : undefined
  const withTitle = title === undefined ? {} : { title }
  switch (value.card) {
    case 'generic':
      return { card: 'generic', ...withTitle }
    case 'terminal': {
      const output = typeof value.output === 'string' ? viewText(value.output, CAP_VIEW_TEXT_BYTES) : undefined
      return {
        card: 'terminal',
        ...withTitle,
        ...(output === undefined ? {} : { output: output.text, outputTruncated: output.truncated }),
        ...(typeof value.exitCode === 'number' && Number.isFinite(value.exitCode) ? { exitCode: value.exitCode } : {}),
        ...(typeof value.signal === 'string' ? { signal: value.signal } : {}),
      }
    }
    case 'diff': {
      const raw = Array.isArray(value.diffs) ? value.diffs : []
      const diffs = raw.slice(0, CAP_VIEW_FILES).flatMap((item): WorksetDiffView[] => {
        if (!isObject(item) || typeof item.path !== 'string' || item.path === '') return []
        const oldText = typeof item.oldText === 'string'
          ? viewText(item.oldText)
          : item.oldText === null ? null : undefined
        const newText = typeof item.newText === 'string' ? viewText(item.newText) : undefined
        if (newText === undefined) return []
        const oldTruncated = oldText !== null && oldText !== undefined && oldText.truncated === true
        return [{
          path: item.path,
          oldText: oldText === undefined || oldText === null ? null : oldText.text,
          newText: newText.text,
          ...(oldTruncated || newText.truncated ? { truncated: true } : {}),
        }]
      })
      return { card: 'diff', ...withTitle, diffs, ...(raw.length > diffs.length || diffs.some(item => item.truncated === true) ? { truncated: true } : {}) }
    }
    case 'search': {
      const total = typeof value.total === 'number' && Number.isSafeInteger(value.total) ? value.total : 0
      const truncated = value.truncated === true
      if (value.shape === 'paths') {
        const paths = Array.isArray(value.paths)
          ? value.paths.filter((item): item is string => typeof item === 'string').slice(0, CAP_VIEW_PATHS)
          : []
        return { card: 'search', shape: 'paths', ...withTitle, paths, truncated, total: Math.max(total, paths.length) }
      }
      const rawFiles = Array.isArray(value.files) ? value.files : []
      const files = rawFiles.slice(0, CAP_VIEW_FILES).flatMap(item => {
        if (!isObject(item) || typeof item.path !== 'string') return []
        const rawMatches = Array.isArray(item.matches) ? item.matches : []
        const matches = rawMatches.slice(0, 50).flatMap(match => {
          if (!isObject(match) || typeof match.lineNumber !== 'number' || typeof match.line !== 'string') return []
          return [{ lineNumber: match.lineNumber, line: viewText(match.line, 1024).text }]
        })
        return [{ path: viewText(item.path, 1024).text, matches }]
      })
      const retained = files.reduce((sum, file) => sum + file.matches.length, 0)
      return {
        card: 'search', shape: 'matches', ...withTitle, files,
        truncated: truncated || retained < total,
        total: Math.max(total, retained),
      }
    }
    case 'read': {
      if (typeof value.path !== 'string') return undefined
      const offset = typeof value.offset === 'number' && Number.isSafeInteger(value.offset) ? value.offset : 1
      const rawLines = Array.isArray(value.lines) ? value.lines : []
      const lines = rawLines.slice(0, CAP_VIEW_LINES).flatMap(line => {
        if (!isObject(line) || typeof line.number !== 'number' || typeof line.text !== 'string') return []
        return [{ number: line.number, text: viewText(line.text, 2048).text }]
      })
      return {
        card: 'read', ...withTitle,
        path: value.path,
        offset,
        lines,
        totalLines: typeof value.totalLines === 'number' && Number.isSafeInteger(value.totalLines) ? value.totalLines : lines.length,
        ...(typeof value.lang === 'string' ? { lang: value.lang } : {}),
      }
    }
    case 'web': {
      if (value.kind === 'fetch') {
        if (typeof value.url !== 'string') return undefined
        return {
          card: 'web', kind: 'fetch', ...withTitle,
          url: value.url,
          statusCode: typeof value.statusCode === 'number' ? value.statusCode : 0,
          truncated: value.truncated === true,
        }
      }
      if (value.kind !== 'search') return undefined
      const sources = Array.isArray(value.sources) ? value.sources.slice(0, CAP_VIEW_SOURCES).flatMap(source => {
        if (!isObject(source) || typeof source.url !== 'string') return []
        return [{
          url: source.url,
          ...(typeof source.title === 'string' ? { title: viewText(source.title, 1024).text } : {}),
          ...(typeof source.snippet === 'string' ? { snippet: viewText(source.snippet, 1024).text } : {}),
          ...(typeof source.publishedAt === 'string' ? { publishedAt: source.publishedAt } : {}),
        }]
      }) : []
      return {
        card: 'web', kind: 'search', ...withTitle, sources,
        ...(typeof value.answer === 'string' ? { answer: viewText(value.answer, CAP_VIEW_ANSWER_BYTES).text } : {}),
        truncated: value.truncated === true || sources.length < (Array.isArray(value.sources) ? value.sources.length : sources.length),
      }
    }
    default:
      return undefined
  }
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '…'
  if (typeof value === 'string') {
    // 纯文本里的 Authorization / Cookie / Bearer 也要遮，不只 JSON 键。
    return value
      .replace(/(authorization|cookie|password|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1: ••••')
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ••••')
  }
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.slice(0, 50).map(item => redactValue(item, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    out[key] = sensitiveKey(key) ? '••••' : redactValue(child, depth + 1)
  }
  return out
}

function clipJson(value: unknown, maxBytes: number): { value?: unknown; bytes: number; truncated: boolean } {
  let raw: string
  try { raw = JSON.stringify(value) } catch { raw = '' }
  const bytes = utf8Bytes(raw)
  if (bytes <= maxBytes) return { value, bytes, truncated: false }
  return { bytes, truncated: true }
}

function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content.flatMap(block => {
    if (!isObject(block)) return []
    if (block.type === 'text' && typeof block.text === 'string') return [block.text]
    return []
  }).join('\n')
}

function errorOf(value: unknown): { name: string; code?: string; reason?: string } | undefined {
  if (!isObject(value)) return undefined
  const name = typeof value.name === 'string' ? value.name : 'Error'
  return {
    name,
    ...(typeof value.code === 'string' ? { code: value.code } : {}),
    ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
  }
}

function resultBlocksOf(message: Record<string, unknown>, imagePathOf?: (ref: unknown) => string | undefined): {
  blocks: WorksetResultBlockView[]
  bytes: number
  truncated: boolean
} {
  const content = Array.isArray(message.content) ? message.content : []
  const totalBytes = utf8Bytes(JSON.stringify(content))
  const blocks: WorksetResultBlockView[] = []
  let remaining = CAP_RESULT_BYTES
  let truncated = totalBytes > CAP_RESULT_BYTES || content.length > CAP_RESULT_BLOCKS

  for (const raw of content.slice(0, CAP_RESULT_BLOCKS)) {
    if (!isObject(raw)) {
      blocks.push({ type: 'unknown', bytes: utf8Bytes(JSON.stringify(raw)), text: '（未知结果块）' })
      continue
    }
    const type = typeof raw.type === 'string' ? raw.type : 'unknown'
    if (type === 'text' && typeof raw.text === 'string') {
      const original = raw.text
      const originalBytes = utf8Bytes(original)
      const parsed = (original.trimStart().startsWith('{') || original.trimStart().startsWith('['))
        ? parseJson(original)
        : undefined
      const format: 'text' | 'json' = parsed === undefined ? 'text' : 'json'
      const display = format === 'json' ? prettyJson(parsed) : original
      const clipped = clipByBytes(display, Math.max(0, remaining))
      remaining -= Math.min(remaining, utf8Bytes(clipped.text))
      if (clipped.truncated) truncated = true
      blocks.push({
        type: 'text',
        bytes: originalBytes,
        ...(clipped.text === '' ? {} : { text: clipped.text }),
        ...(clipped.truncated ? { truncated: true } : {}),
        format,
      })
      continue
    }
    if (type === 'image' && isObject(raw.attachment)) {
      const attachment = raw.attachment
      const bytes = typeof attachment.bytes === 'number' ? attachment.bytes : 0
      let path: string | undefined
      try { path = imagePathOf?.(attachment) } catch { path = undefined }
      blocks.push({
        type: 'image',
        bytes,
        ...(typeof attachment.name === 'string' ? { name: attachment.name } : {}),
        ...(typeof attachment.mediaType === 'string' ? { mediaType: attachment.mediaType } : {}),
        ...(typeof attachment.width === 'number' ? { width: attachment.width } : {}),
        ...(typeof attachment.height === 'number' ? { height: attachment.height } : {}),
        ...(typeof attachment.attachmentId === 'string' ? { ref: attachment.attachmentId } : {}),
        ...(path === undefined ? {} : { url: `/api/file?${new URLSearchParams({ path }).toString()}` })
      })
      continue
    }
    if (type === 'file' && isObject(raw.attachment)) {
      const attachment = raw.attachment
      blocks.push({
        type: 'file',
        bytes: typeof attachment.bytes === 'number' ? attachment.bytes : 0,
        ...(typeof attachment.name === 'string' ? { name: attachment.name } : {}),
        ...(typeof attachment.mediaType === 'string' ? { mediaType: attachment.mediaType } : {}),
        ...(typeof attachment.attachmentId === 'string' ? { ref: attachment.attachmentId } : {}),
      })
      continue
    }
    blocks.push({
      type: 'unknown',
      bytes: utf8Bytes(JSON.stringify(raw)),
      text: `（未知结果块：${type}）`,
    })
  }
  return { blocks, bytes: totalBytes, truncated }
}

function findCallEvent(events: EventLog, seq: number): Record<string, unknown> | undefined {
  const event = events.find(item => item.seq === seq && item.type === 'tool/call')
  return event === undefined ? undefined : event.data as Record<string, unknown>
}

function findResultEvent(events: EventLog, callId: string): { data: Record<string, unknown>; seq: number } | undefined {
  for (const event of events) {
    if (event.type !== 'tool/result') continue
    const data = event.data as Record<string, unknown>
    const message = isObject(data.message) ? data.message : undefined
    if (message?.toolCallId === callId) return { data, seq: event.seq }
  }
  return undefined
}

function headerConfigAt(events: EventLog, seq: number): {
  config?: WorksetCallDetail['context']['config']
  headerSeq?: number
} {
  let header: Record<string, unknown> | undefined
  let headerSeq: number | undefined
  for (const event of events) {
    if (event.type !== 'request/header' || event.seq > seq) continue
    const data = event.data as Record<string, unknown>
    if (isObject(data.header)) {
      header = data.header
      headerSeq = event.seq
    }
  }
  if (header === undefined) return {}
  const config = isObject(header.config) ? header.config : undefined
  if (config === undefined) return { headerSeq }
  return {
    headerSeq,
    config: {
      ...(typeof config.provider === 'string' ? { provider: config.provider } : {}),
      ...(typeof config.model === 'string' ? { model: config.model } : {}),
      ...(typeof config.reasoningEffort === 'string' ? { reasoningEffort: config.reasoningEffort } : {}),
      ...(typeof config.temperature === 'number' ? { temperature: config.temperature } : {}),
      ...(typeof config.maxTokens === 'number' ? { maxTokens: config.maxTokens } : {}),
    },
  }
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

function approvalsOf(events: EventLog, callId: string, now: number): WorksetApprovalView[] {
  const asks = new Map<string, { seq: number; time: number; reason?: string }>()
  for (const event of events) {
    const raw = rawEvent(event)
    if (raw.type !== 'approval/asked') continue
    const data = raw.data as Record<string, unknown>
    if (data.callId !== callId || typeof data.id !== 'string') continue
    asks.set(data.id, {
      seq: raw.seq,
      time: raw.time,
      ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
    })
  }
  const decisions = new Map<string, { seq: number; time: number; outcome: string }>()
  for (const event of events) {
    const raw = rawEvent(event)
    if (raw.type !== 'approval/decided') continue
    const data = raw.data as Record<string, unknown>
    if (typeof data.id !== 'string' || typeof data.outcome !== 'string') continue
    decisions.set(data.id, { seq: raw.seq, time: raw.time, outcome: data.outcome })
  }
  return [...asks.entries()].slice(0, CAP_APPROVALS).map(([id, asked]) => {
    const decided = decisions.get(id)
    const outcome = decided?.outcome
      ?? 'pending'
    const state: WorksetApprovalView['state'] = outcome === 'allowed-once'
      ? 'approved'
      : outcome === 'pending'
        ? 'pending'
        : 'denied'
    return {
      id,
      askedSeq: asked.seq,
      ...(decided === undefined ? {} : { decidedSeq: decided.seq }),
      ...(asked.reason === undefined ? {} : { reason: asked.reason }),
      outcome: (outcome as WorksetApprovalView['outcome']),
      outcomeLabel: APPROVAL_OUTCOME_LABELS[outcome] ?? outcome,
      waitMs: decided === undefined ? Math.max(0, now - asked.time) : Math.max(0, decided.time - asked.time),
      state,
    }
  })
}

function ptcOf(events: EventLog, callId: string, ended: boolean): {
  parentCallId?: string
  children: WorksetPtcChildView[]
  seqs: number[]
} {
  const children = new Map<string, {
    subCallId: string
    name: string
    args: string
    startSeq?: number
    settled?: Record<string, unknown>
    settledSeq?: number
  }>()
  let parentCallId: string | undefined
  const seqs: number[] = []
  for (const event of events) {
    const raw = rawEvent(event)
    if (raw.type !== 'tool/ptc-dispatch-start' && raw.type !== 'tool/ptc-dispatch') continue
    const data = raw.data as Record<string, unknown>
    if (typeof data.parentCallId !== 'string' || typeof data.subCallId !== 'string') continue
    if (data.subCallId === callId) parentCallId = data.parentCallId
    if (data.parentCallId !== callId) continue
    seqs.push(raw.seq)
    const current = children.get(data.subCallId) ?? {
      subCallId: data.subCallId,
      name: typeof data.name === 'string' ? data.name : 'unknown',
      args: typeof data.arguments === 'string'
        ? data.arguments
        : isObject(data.arguments)
          ? JSON.stringify(data.arguments)
          : '{}',
    }
    if (raw.type === 'tool/ptc-dispatch-start') {
      children.set(data.subCallId, { ...current, startSeq: raw.seq })
    } else {
      children.set(data.subCallId, {
        ...current,
        settled: data,
        settledSeq: raw.seq,
      })
    }
  }
  return {
    ...(parentCallId === undefined ? {} : { parentCallId }),
    children: [...children.values()].slice(0, CAP_PTC_CALLS).map(child => {
      const settled = child.settled
      const status: WorksetPtcChildView['status'] = settled === undefined
        ? (ended ? 'interrupted' : 'running')
        : settled.isError === true
          ? 'failed'
          : 'success'
      const preview = clipByBytes(child.args, 200).text
      const resultText = settled === undefined ? undefined : textOfContent(settled.content)
      const resultPreview = resultText === undefined ? undefined : clipByBytes(resultText, 200).text
      return {
        subCallId: child.subCallId,
        name: child.name,
        status,
        argsPreview: preview,
        ...(resultPreview === undefined ? {} : { resultPreview }),
        ...(resultText === undefined ? {} : { resultBytes: utf8Bytes(resultText) }),
      }
    }),
    seqs,
  }
}

function deliverablesOf(events: EventLog, turn: number, callId: string): {
  items: WorksetDeliverableView[]
  seq?: number
} {
  let seq: number | undefined
  for (const event of events) {
    const raw = rawEvent(event)
    if (raw.type !== 'deliverables/presented') continue
    const data = raw.data as Record<string, unknown>
    if (data.turn !== turn || data.callId !== callId || !Array.isArray(data.files)) continue
    seq = raw.seq
    return {
      seq,
      items: data.files.slice(0, CAP_DELIVERABLES).flatMap((rawFile, index) => {
        if (!isObject(rawFile) || typeof rawFile.path !== 'string' || !rawFile.path) return []
        const path = rawFile.path
        const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
        return [{
          index,
          seq: raw.seq,
          name: at === -1 ? path : path.slice(at + 1),
          ...(typeof rawFile.description === 'string' ? { description: rawFile.description } : {}),
        }]
      }),
    }
  }
  return { items: [] }
}

function turnEndOf(events: EventLog, turn: number): {
  reason: string
  label: string
  seq?: number
  abortCause?: string
} | undefined {
  let found: Record<string, unknown> | undefined
  let seq: number | undefined
  for (const event of events) {
    if (event.type !== 'turn/end') continue
    const data = event.data as Record<string, unknown>
    if (data.turn !== turn || !isObject(data.reason)) continue
    found = data.reason
    seq = event.seq
  }
  if (found === undefined || typeof found.kind !== 'string') return undefined
  const kind = found.kind
  const cause = isObject(found.reason) && typeof found.reason.kind === 'string'
    ? ABORT_CAUSE_LABELS[found.reason.kind] ?? found.reason.kind
    : undefined
  return {
    reason: kind,
    label: cause ?? TURN_END_LABELS[kind] ?? kind,
    ...(seq === undefined ? {} : { seq }),
    ...(cause === undefined ? {} : { abortCause: cause }),
  }
}

function planViewOf(plan: WorksetPlanData | undefined, seq: number, plugin: string, tool: string): WorksetCallPlanView | null {
  if (plan === undefined) return null
  const entry = plan.entries.find(item => item.plugin === plugin)
  return {
    revision: plan.revision,
    seq,
    environment: {
      id: plan.environment.id,
      ...(plan.environment.displayName === undefined ? {} : { displayName: plan.environment.displayName }),
    },
    injected: plan.injectedTools.includes(tool),
    ...(entry === undefined ? {} : {
      entry: {
        ...(instancesFor(entry).length === 0 ? {} : {
          instance: { id: instancesFor(entry)[0]!.id },
          instances: instancesFor(entry).map(target => ({
            id: target.id,
            ...(target.children === undefined ? {} : { children: target.children }),
          })),
        }),
        ...(entry.recordVisible === undefined ? {} : { recordVisible: entry.recordVisible }),
        ...(entry.hint === undefined ? {} : { hint: entry.hint }),
        ...(entry.fields === undefined ? {} : { fields: redactValue(entry.fields) as Record<string, WorksetFieldValue> }),
      },
    }),
  }
}

/**
 * 构造一次调用的详情。调用不存在时返回 undefined，由路由给 404。
 */
export function buildCallDetail(
  session: Session,
  seq: number,
  entries: WorksetEntries,
  definitionOf: (tool: string) => PresentationDefinition | undefined,
  now: number = Date.now(),
  imagePathOf?: (ref: unknown) => string | undefined,
): WorksetCallDetail | undefined {
  const events = session.snapshotEvents()
  const call = findCallEvent(events, seq)
  if (call === undefined || typeof call.callId !== 'string' || typeof call.turn !== 'number' || typeof call.step !== 'number') {
    return undefined
  }
  const callId = call.callId
  const tool = typeof call.name === 'string' ? call.name : 'unknown'
  const rawArgs = typeof call.arguments === 'string' ? call.arguments : ''
  const entry = entries.entryForTool(tool)
  const plugin = entry?.plugin ?? 'unknown'
  const entryLabel = entry?.label
  const round = deriveRound(events, call.turn)
  const callView = round.steps.flatMap(step => step.calls).find(item => item.seq === seq)
  if (callView === undefined) return undefined

  const resultEvent = findResultEvent(events, callId)
  const resultData = resultEvent?.data
  const message = resultData !== undefined && isObject(resultData.message) ? resultData.message : undefined
  const rawMeta = resultData?.meta
  const meta = rawMeta === undefined ? undefined : clipJson(redactValue(rawMeta), CAP_META_BYTES)
  const args = parseJson(rawArgs)
  const presentation = definitionOf(tool)
  let callTitle: string | undefined
  let callCard: string | undefined
  if (presentation?.presentCall !== undefined && args !== undefined) {
    try {
      const view = presentation.presentCall(args)
      if (view !== undefined) {
        callTitle = view.title === undefined ? undefined : redactText(view.title)
        callCard = view.card
      }
    } catch { /* presenter 抛错只回退，不影响证据 */ }
  }

  const result = (() => {
    if (message === undefined || resultEvent === undefined || resultData === undefined) return null
    const content = message.content
    const blocks = resultBlocksOf(message, imagePathOf)
    const toolResult: ToolResult = {
      content: (Array.isArray(content) ? content : []) as ContentBlock[],
      isError: message.isError === true,
      ...(rawMeta === undefined ? {} : { meta: rawMeta as never }),
    }
    let title: string | undefined
    let card: string | undefined
    let typedView: WorksetResultView | undefined
    let terminal: { exitCode?: number; signal?: string } | undefined
    if (presentation?.presentResult !== undefined && args !== undefined) {
      try {
        const view = presentation.presentResult(args, toolResult)
        if (view !== undefined) {
          title = view.title === undefined ? undefined : redactText(view.title)
          card = view.card
          typedView = resultViewOf(view)
          if (view.card === 'terminal') terminal = {
            ...(typeof view.exitCode === 'number' ? { exitCode: view.exitCode } : {}),
            ...(typeof view.signal === 'string' ? { signal: view.signal } : {}),
          }
        }
      } catch { /* 当前 presenter 与旧结果不兼容时只回退原文 */ }
    }
    return {
      seq: resultEvent.seq,
      isError: message.isError === true,
      ...(errorOf(resultData.error) === undefined ? {} : { error: errorOf(resultData.error) }),
      ...(title === undefined ? {} : { title }),
      ...(card === undefined ? {} : { card }),
      ...(typedView === undefined ? {} : { view: typedView }),
      ...(terminal === undefined ? {} : { terminal }),
      bytes: blocks.bytes,
      truncated: blocks.truncated || (meta?.truncated ?? false),
      blocks: blocks.blocks,
      ...(meta?.value === undefined ? {} : { meta: meta.value }),
      metaBytes: meta?.bytes ?? 0,
      metaTruncated: meta?.truncated ?? false,
    }
  })()

  const planRecord = planAt(session, seq)
  const declarationAt = buildDeclarationHistory(events, toolName => declarationFrom(definitionOf(toolName)))(seq, tool)
  const header = scopeHeaderTools(
    summarizeHeader(events, seq),
    [...new Set([tool, ...(entry?.tools ?? [])])],
  )
  const config = headerConfigAt(events, seq)
  const approvals = approvalsOf(events, callId, now)
  const ptc = ptcOf(events, callId, round.endReason !== undefined || !round.open)
  const deliverables = deliverablesOf(events, call.turn, callId)
  const turnEnd = turnEndOf(events, call.turn)
  const stepView = round.steps.find(step => step.index === call.step)
  const usage = stepView?.usage

  return {
    identity: {
      plugin,
      ...(entryLabel === undefined ? {} : { pluginLabel: entryLabel }),
      tool,
      turn: call.turn,
      step: call.step,
      callId,
      seq,
    },
    call: {
      seq,
      callId,
      tool,
      status: callView.status,
      startedAt: callView.startedAt,
      durationMs: callView.durationMs,
      argsText: clipByBytes(rawArgs, CAP_ARGS_BYTES).text,
      argsBytes: utf8Bytes(rawArgs),
      argsTruncated: utf8Bytes(rawArgs) > CAP_ARGS_BYTES,
      ...(callTitle === undefined ? {} : { callTitle }),
      ...(callCard === undefined ? {} : { callCard }),
      ...(callView.blockCode === undefined ? {} : { block: { code: callView.blockCode, kind: callView.blockKind ?? 'guard' } }),
      ...(callView.failure === undefined ? {} : { failure: callView.failure }),
    },
    plan: planViewOf(planRecord?.plan, planRecord?.seq ?? 0, plugin, tool),
    declaration: declarationAt.declaration === undefined
      ? null
      : {
          declaration: capDeclaration(declarationAt.declaration),
          source: declarationAt.source,
          ...(declarationAt.headerSeq === undefined ? {} : { headerSeq: declarationAt.headerSeq }),
        },
    result,
    context: {
      header,
      ...(config.headerSeq === undefined ? {} : { headerSeq: config.headerSeq }),
      ...(config.config === undefined ? {} : { config: config.config }),
      ...(contextWindowAt(events, seq) === undefined ? {} : { contextWindow: contextWindowAt(events, seq) }),
      ...(usage === undefined ? {} : { usage: { ...usage, scope: 'step' as const } }),
      approvals,
      ptc: { ...ptc, children: ptc.children },
      deliverables: deliverables.items,
      ...(turnEnd === undefined ? {} : { turnEnd }),
    },
    related: {
      ...(callView.resultSeq === undefined ? {} : { resultSeq: callView.resultSeq }),
      ...(callView.resultBytes === undefined ? {} : { resultBytes: callView.resultBytes }),
      approvalSeqs: approvals.flatMap(item => [item.askedSeq, ...(item.decidedSeq === undefined ? [] : [item.decidedSeq])]),
      ptcSeqs: ptc.seqs,
      ...(deliverables.seq === undefined ? {} : { deliverablesSeq: deliverables.seq }),
    },
  }
}
