/**
 * 工作集的持久化形状与读取校验。
 *
 * 设计约束：读取方必须自行校验 `data` —— `PluginRecord` 里可能是更早版本写的内容，
 * 或者是 V3→V4 迁移改名进来的未知事件。这里只保留认识的字段，遇到不认识的就丢弃。
 */

/** 本地环境在方案里用这个保留 id 表示；宿主侧对应 `execution.environment === undefined`。 */
export const LOCAL_ENVIRONMENT_ID = 'local'

/** 决策提示的上限，超出截断而不是拒绝。 */
export const HINT_LIMIT = 200

/** 业务参数的 JSON 标量/字符串数组；与服务端注册声明共享同一形状。 */
export type WorksetPlanFieldValue = string | number | boolean | readonly string[]

export interface WorksetEnvironment {
  readonly id: string
  readonly displayName?: string
}

export interface WorksetPlanEntry {
  readonly plugin: string
  /** 用户填的决策提示，进入系统提示词段。 */
  readonly hint?: string
  /** 插件自定义业务参数；确认时按当前注册 schema 校验。 */
  readonly fields?: Readonly<Record<string, WorksetPlanFieldValue>>
  /** 预设级开关：该插件是否出现在执行记录里；缺省显示。 */
  readonly recordVisible?: boolean
}

export interface WorksetPlanData {
  readonly revision: number
  readonly environment: WorksetEnvironment
  /** 确认那一刻模型可见的工具名；guard 只对这些工具做核对。 */
  readonly injectedTools: readonly string[]
  readonly entries: readonly WorksetPlanEntry[]
  /** strict：guard 额外拦下「已登记但不在方案 entries 里」的插件工具。预设页确认时带上；环境确认条的最小方案不带。 */
  readonly scope?: 'strict'
}

/** 归档记录：任务结束后停用方案（历史保留，读取方按 seq 判定归档）。 */
export interface WorksetRetireData {
  /** 被归档的生效方案修订号。 */
  readonly retiredRevision: number
}

export function parseRetireData(value: unknown): WorksetRetireData | undefined {
  if (!isRecord(value)) return undefined
  const retiredRevision = value.retiredRevision
  if (typeof retiredRevision !== 'number' || !Number.isSafeInteger(retiredRevision) || retiredRevision < 1) return undefined
  return { retiredRevision }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** Trim a hint to the documented limit; blank hints disappear. */
export function normalizeHint(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text) return undefined
  return text.length > HINT_LIMIT ? text.slice(0, HINT_LIMIT) : text
}

/** Parse one environment snapshot; unknown fields are dropped. */
export function parseEnvironment(value: unknown): WorksetEnvironment | undefined {
  if (!isRecord(value) || !nonEmptyString(value.id)) return undefined
  const id = value.id.trim()
  const displayName = nonEmptyString(value.displayName) ? value.displayName.trim() : undefined
  return { id, ...(displayName === undefined ? {} : { displayName }) }
}

/** Parse one business-parameter bag; invalid values are dropped, unknown keys are kept for confirm-time pruning. */
export function parsePlanFields(value: unknown): Readonly<Record<string, WorksetPlanFieldValue>> | undefined {
  if (!isRecord(value)) return undefined
  const fields: Record<string, WorksetPlanFieldValue> = {}
  for (const [key, raw] of Object.entries(value)) {
    if (!key.trim() || key.length > 80) continue
    if (typeof raw === 'string') {
      if (raw.length <= 5000) fields[key] = raw
      continue
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      fields[key] = raw
      continue
    }
    if (typeof raw === 'boolean') {
      fields[key] = raw
      continue
    }
    if (Array.isArray(raw) && raw.every(item => typeof item === 'string' && item.length <= 500)) {
      fields[key] = [...new Set(raw.map(item => item.trim()).filter(Boolean))]
    }
  }
  return Object.keys(fields).length === 0 ? undefined : fields
}

/** 稳定序列化：键排序后再比较，避免对象插入顺序造成假 dirty。 */
export function stableFields(fields: Readonly<Record<string, WorksetPlanFieldValue>> | undefined): string {
  if (fields === undefined) return ''
  return JSON.stringify(Object.keys(fields).sort().map(key => [key, fields[key]]))
}

/** Parse one plan entry; an entry without a plugin name is unusable. */
export function parsePlanEntry(value: unknown): WorksetPlanEntry | undefined {
  if (!isRecord(value) || !nonEmptyString(value.plugin)) return undefined
  const plugin = value.plugin.trim()
  const hint = normalizeHint(value.hint)
  const fields = parsePlanFields(value.fields)
  return {
    plugin,
    ...(hint === undefined ? {} : { hint }),
    ...(fields === undefined ? {} : { fields }),
    ...(value.recordVisible === false ? { recordVisible: false } : {}),
  }
}

/** Validate a stored plan payload. Returns a normalized copy, or undefined when it is not a plan. */
export function parsePlanData(value: unknown): WorksetPlanData | undefined {
  if (!isRecord(value)) return undefined
  const revision = value.revision
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) return undefined
  const environment = parseEnvironment(value.environment)
  if (environment === undefined) return undefined
  if (!Array.isArray(value.injectedTools)) return undefined
  const injectedTools = value.injectedTools.filter(nonEmptyString)
  if (injectedTools.length !== value.injectedTools.length) return undefined
  if (!Array.isArray(value.entries)) return undefined
  const entries: WorksetPlanEntry[] = []
  for (const raw of value.entries) {
    const entry = parsePlanEntry(raw)
    if (entry === undefined) return undefined
    entries.push(entry)
  }
  return {
    revision,
    environment,
    injectedTools,
    entries,
    ...(value.scope === 'strict' ? { scope: 'strict' as const } : {}),
  }
}

/** The plan a confirm route accepts before revision is assigned. */
export interface WorksetConfirmInput {
  readonly environment: WorksetEnvironment
  readonly entries: readonly WorksetPlanEntry[]
  readonly injectedTools: readonly string[]
  readonly scope?: 'strict'
}

/** 待确认方案的形状（尚未分配修订号）。 */
export interface PlanInputShape {
  readonly environment: WorksetEnvironment
  readonly entries: readonly WorksetPlanEntry[]
  readonly injectedTools: readonly string[]
  readonly scope?: 'strict'
}

interface NormalizedEntry {
  readonly plugin: string
  readonly hint: string
  readonly fields: string
  readonly recordVisible: boolean
}

function normalizePlanEntries(entries: readonly WorksetPlanEntry[]): NormalizedEntry[] {
  return entries
    .map(entry => ({
      plugin: entry.plugin,
      hint: normalizeHint(entry.hint) ?? '',
      fields: stableFields(entry.fields),
      recordVisible: entry.recordVisible !== false,
    }))
    .sort((a, b) => a.plugin.localeCompare(b.plugin))
}

function samePlanEntry(a: NormalizedEntry, b: NormalizedEntry): boolean {
  return a.plugin === b.plugin
    && a.hint.trim() === b.hint.trim()
    && a.fields === b.fields
    && a.recordVisible === b.recordVisible
}

/**
 * 两条方案是否实质相同：环境 id 一致；条目按 插件 归一排序后逐项比对
 * 提示 / 业务参数 / 记录开关；注入工具按集合比较（顺序无关）。`undefined` 视为首次确认，不短路。
 */
export function isSamePlan(a: WorksetPlanData | undefined, b: PlanInputShape): boolean {
  if (a === undefined) return false
  if (a.environment.id !== b.environment.id) return false
  if ((a.scope ?? 'open') !== (b.scope ?? 'open')) return false
  const left = normalizePlanEntries(a.entries)
  const right = normalizePlanEntries(b.entries)
  if (left.length !== right.length) return false
  if (!left.every((entry, index) => samePlanEntry(entry, right[index]!))) return false
  const leftTools = new Set(a.injectedTools)
  const rightTools = new Set(b.injectedTools)
  if (leftTools.size !== rightTools.size) return false
  for (const tool of leftTools) {
    if (!rightTools.has(tool)) return false
  }
  return true
}

/** Validate a confirm body; `sessionId` is authorized separately by the route. */
export function parseConfirmInput(value: unknown): WorksetConfirmInput | undefined {
  if (!isRecord(value)) return undefined
  const environment = parseEnvironment(value.environment)
  if (environment === undefined || !Array.isArray(value.entries)) return undefined
  const entries: WorksetPlanEntry[] = []
  for (const raw of value.entries) {
    const entry = parsePlanEntry(raw)
    if (entry === undefined) return undefined
    entries.push(entry)
  }
  const injected = value.injectedTools
  let injectedTools: readonly string[]
  if (injected === undefined) injectedTools = []
  else {
    if (!Array.isArray(injected) || injected.some(item => !nonEmptyString(item))) return undefined
    injectedTools = injected.map(item => item.trim())
  }
  return { environment, entries, injectedTools, ...(value.scope === 'strict' ? { scope: 'strict' as const } : {}) }
}
