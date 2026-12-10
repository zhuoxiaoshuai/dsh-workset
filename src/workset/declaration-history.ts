/**
 * 调用时点的工具声明：按会话日志重放 `request/header` 与 `developer/message` 的
 * tool-addition / tool-removal，回答“这次调用发生时模型看到的 schema 是什么”。
 *
 * 不复用宿主的 ToolHistoryProjection：该符号没有从包根导出，且这里需要每个
 * 快照的来源（header/addition/removed），而不只是最终 schema 列表。
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { declarationFrom, type ToolDeclaration, type ToolDeclarationSource } from './declaration.ts'

interface SchemaRecord {
  readonly name: string
  readonly description?: string
  readonly parameters?: unknown
}

interface Snapshot {
  readonly seq: number
  readonly headerSeq?: number
  readonly headerNames: ReadonlySet<string>
  readonly available: ReadonlySet<string>
  readonly declared: ReadonlyMap<string, SchemaRecord>
}

export interface DeclarationAt {
  readonly declaration?: ToolDeclaration
  readonly source: ToolDeclarationSource
  readonly headerSeq?: number
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function schemaOf(value: unknown): SchemaRecord | undefined {
  if (!isObject(value) || typeof value.name !== 'string' || !value.name) return undefined
  return {
    name: value.name,
    ...(typeof value.description === 'string' ? { description: value.description } : {}),
    ...(value.parameters === undefined ? {} : { parameters: value.parameters }),
  }
}

function toolsOf(value: unknown): readonly SchemaRecord[] {
  if (!Array.isArray(value)) return []
  return value.flatMap(item => {
    const schema = schemaOf(item)
    return schema === undefined ? [] : [schema]
  })
}

function addedToolNames(message: unknown): readonly string[] {
  if (!isObject(message) || !Array.isArray(message.content)) return []
  return message.content.flatMap(block =>
    isObject(block) && block.type === 'tool-addition' && typeof block.toolName === 'string' && block.toolName
      ? [block.toolName]
      : []
  )
}

function removedToolNames(message: unknown): readonly string[] {
  if (!isObject(message) || !Array.isArray(message.content)) return []
  return message.content.flatMap(block =>
    isObject(block) && block.type === 'tool-removal' && typeof block.toolName === 'string' && block.toolName
      ? [block.toolName]
      : []
  )
}

/**
 * 预计算每个声明快照；查询时二分到调用 seq 之前最后一个快照。
 * 每个 `request/header` 都是完整工具快照，因此直接重置，不模拟宿主的增量合并。
 */
export function buildDeclarationHistory(
  events: readonly SessionEvent[],
  fallback: (tool: string) => ToolDeclaration | undefined,
): (seq: number, tool: string) => DeclarationAt {
  const snapshots: Snapshot[] = []
  let declared = new Map<string, SchemaRecord>()
  let available = new Set<string>()
  let headerNames = new Set<string>()
  let headerSeq: number | undefined
  let headerTools = new Map<string, SchemaRecord>()
  const headersBySeq = new Map<number, ReadonlyMap<string, SchemaRecord>>()

  const push = (seq: number): void => {
    snapshots.push({
      seq,
      ...(headerSeq === undefined ? {} : { headerSeq }),
      headerNames: new Set(headerNames),
      available: new Set(available),
      declared: new Map(declared),
    })
  }

  for (const event of events) {
    if (event.type === 'request/header') {
      const data = event.data as unknown
      const header = isObject(data) && isObject(data.header) ? data.header : undefined
      const tools = toolsOf(header?.tools)
      headerTools = new Map(tools.map(tool => [tool.name, tool]))
      headersBySeq.set(event.seq, headerTools)
      declared = new Map(headerTools)
      headerNames = new Set(headerTools.keys())
      available = new Set(headerTools.keys())
      headerSeq = event.seq
      push(event.seq)
      continue
    }
    if (event.type !== 'developer/message') continue
    const data = event.data as unknown
    if (!isObject(data)) continue
    const message = data.message
    const referenced = typeof data.headerSeq === 'number'
      ? headersBySeq.get(data.headerSeq)
      : headerTools
    for (const name of addedToolNames(message)) {
      const schema = referenced?.get(name)
      if (schema !== undefined) declared.set(name, schema)
      available.add(name)
    }
    for (const name of removedToolNames(message)) available.delete(name)
    push(event.seq)
  }

  const at = (seq: number, tool: string): DeclarationAt => {
    let low = 0
    let high = snapshots.length - 1
    let found: Snapshot | undefined
    while (low <= high) {
      const mid = (low + high) >> 1
      const snapshot = snapshots[mid]!
      if (snapshot.seq <= seq) {
        found = snapshot
        low = mid + 1
      } else {
        high = mid - 1
      }
    }
    if (found === undefined) {
      const declaration = fallback(tool)
      return declaration === undefined
        ? { source: 'missing' }
        : { source: 'registry', declaration }
    }
    const schema = found.declared.get(tool)
    if (found.available.has(tool)) {
      const source: ToolDeclarationSource = found.headerNames.has(tool) ? 'header' : 'addition'
      const declaration = schema === undefined
        ? (source === 'addition' ? fallback(tool) : undefined)
        : declarationFrom(schema)
      return {
        ...(declaration === undefined ? {} : { declaration }),
        source,
        ...(found.headerSeq === undefined ? {} : { headerSeq: found.headerSeq }),
      }
    }
    if (schema !== undefined) {
      return {
        declaration: declarationFrom(schema),
        source: 'removed',
        ...(found.headerSeq === undefined ? {} : { headerSeq: found.headerSeq }),
      }
    }
    return {
      source: 'missing',
      ...(found.headerSeq === undefined ? {} : { headerSeq: found.headerSeq }),
    }
  }
  return at
}
