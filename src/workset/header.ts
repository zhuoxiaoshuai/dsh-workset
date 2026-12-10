/**
 * 请求头摘要：只给字段名与字节数，不回传任何值。
 *
 * 记录页的"请求头"面板按 D1 口径（不渲染请求头字段值，避免右栏页把会话内容
 * 旁路暴露）；这里在宿主侧就截断成元数据，客户端拿不到原值。
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session'

export interface HeaderField {
  /** 字段路径，如 `config.model`、`adapterDefaults.temperature`。 */
  readonly path: string
  /** 该值的 JSON 字节数（`JSON.stringify` 长度）。 */
  readonly bytes: number
}

export interface HeaderTool {
  readonly name: string
  /** 该工具 schema 的 JSON 字节数。 */
  readonly bytes: number
}

export interface HeaderSummary {
  readonly at: { readonly seq: number; readonly time: number } | null
  readonly fields: readonly HeaderField[]
  readonly toolCount: number
  readonly tools: readonly HeaderTool[]
  readonly totalBytes: number
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function bytesOf(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0
  } catch {
    return 0
  }
}

function collect(prefix: string, value: unknown, into: HeaderField[]): void {
  if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      const path = prefix === '' ? key : `${prefix}.${key}`
      if (isObject(child) || Array.isArray(child)) {
        // 只展开两层：再深就失去"字段名一览"的意义，改记整体字节数
        if (path.split('.').length >= 2) into.push({ path, bytes: bytesOf(child) })
        else collect(path, child, into)
        continue
      }
      into.push({ path, bytes: bytesOf(child) })
    }
    return
  }
  into.push({ path: prefix, bytes: bytesOf(value) })
}

/**
 * 把请求头工具声明裁到当前上下文相关工具。
 * 详情页只展示当前调用/当前步骤用到的工具；未传 tools 表示保留全量。
 */
export function scopeHeaderTools(
  header: HeaderSummary,
  tools: readonly string[] | undefined,
): HeaderSummary {
  if (tools === undefined) return header
  const names = new Set(tools)
  const visible = header.tools.filter(tool => names.has(tool.name))
  if (visible.length === header.tools.length) return header
  return { ...header, toolCount: visible.length, tools: visible }
}

/**
 * 取 `seq` 之前（含）最新的请求头快照并摘要；`seq` 缺省取最后一条。
 * 没有请求头事件时返回空摘要，页面给空态。
 */
export function summarizeHeader(events: readonly SessionEvent[], beforeSeq?: number | null): HeaderSummary {
  let found: SessionEvent | undefined
  for (const event of events) {
    if (event.type !== 'request/header') continue
    if (beforeSeq !== null && beforeSeq !== undefined && event.seq > beforeSeq) continue
    found = event
  }
  if (found === undefined) return { at: null, fields: [], toolCount: 0, tools: [], totalBytes: 0 }

  const data = found.data as Record<string, unknown>
  const header = isObject(data.header) ? data.header : undefined
  const fields: HeaderField[] = []
  if (header !== undefined) {
    for (const [key, value] of Object.entries(header)) {
      if (key === 'tools') continue
      collect(key, value, fields)
    }
  }

  const toolsRaw = header !== undefined && Array.isArray(header.tools) ? header.tools : []
  const tools: HeaderTool[] = toolsRaw.map(item => {
    const record = isObject(item) ? item : {}
    return {
      name: typeof record.name === 'string' ? record.name : '(unnamed)',
      bytes: bytesOf(item)
    }
  })

  const totalBytes = bytesOf(header ?? null)
  return { at: { seq: found.seq, time: found.time }, fields, toolCount: tools.length, tools, totalBytes }
}
