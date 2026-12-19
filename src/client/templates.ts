/**
 * 模板客户端：项目级模板的读写与“应用前差异校验”。
 *
 * 服务端只认 sessionId，项目 key 由 session.header.cwd 推导；客户端不传路径。
 */
import type { CatalogEntry } from './ui/plan-canvas.ts'
import type { WorksetPlanFieldValue } from '../workset/types.ts'
import { validateFieldValues } from '../workset/entries.ts'
import { getJson, postJson } from './host.ts'

export interface TemplateEntrySnapshot {
  readonly plugin: string
  readonly hint?: string
  readonly recordVisible?: boolean
  readonly fields?: Readonly<Record<string, WorksetPlanFieldValue>>
}

export interface TemplateSnapshot {
  readonly version: 1
  readonly environment: { readonly id: string; readonly displayName?: string }
  readonly entries: readonly TemplateEntrySnapshot[]
}

export interface WorksetTemplate {
  readonly id: string
  readonly builtin?: true
  readonly name: string
  readonly note?: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly snapshot: TemplateSnapshot
}

export interface TemplateList {
  readonly projectKey: string
  readonly storage: 'project' | 'user'
  readonly templates: readonly WorksetTemplate[]
}

export interface TemplateImportResult extends TemplateList {
  readonly imported: number
}

export interface PortableTemplate {
  readonly name: string
  readonly note?: string
  readonly snapshot: TemplateSnapshot
}

export interface TemplateExportBundle {
  readonly version: 1
  readonly templates: readonly PortableTemplate[]
}

export interface TemplateDraftEntry {
  readonly plugin: string
  readonly hint: string
  readonly fields: Readonly<Record<string, WorksetPlanFieldValue>>
  readonly recordVisible: boolean
}

export interface TemplateIssue {
  readonly kind: 'plugin-missing' | 'field-invalid' | 'environment-invalid'
  readonly plugin: string
  readonly message: string
}

export interface TemplateApplyResult {
  readonly entries: readonly TemplateDraftEntry[]
  readonly issues: readonly TemplateIssue[]
}

const BASE = '/plugins/workset/templates'

const BUILTIN_SCENARIOS = [
  { id: 'api-troubleshoot', name: '接口问题排查', plugins: ['dsh-api-workbench', 'dsh-code-search', 'dsh-remote-exec', 'dsh-db-suite'] },
  { id: 'data-analysis', name: '数据查询与分析', plugins: ['dsh-db-suite', 'dsh-visualization'] },
  { id: 'code-impact', name: '代码影响分析', plugins: ['dsh-code-search', 'dsh-visualization'] },
  { id: 'api-regression', name: 'API 回归测试', plugins: ['dsh-api-workbench', 'dsh-db-suite'] },
  { id: 'log-analysis', name: '应用日志分析', plugins: ['dsh-remote-exec', 'dsh-code-search'] },
  { id: 'architecture', name: '技术架构梳理', plugins: ['dsh-code-search', 'dsh-visualization'] },
] as const

/** The built-in choices prepare a draft. Parameters remain unset. */
export function builtinTemplates(environment: TemplateSnapshot['environment']): readonly WorksetTemplate[] {
  return BUILTIN_SCENARIOS.map(({ id, name, plugins }) => ({
    id: 'builtin:' + id,
    builtin: true,
    name,
    createdAt: 0,
    updatedAt: 0,
    snapshot: { version: 1, environment, entries: plugins.map(plugin => ({ plugin })) },
  }))
}

export async function loadTemplates(sessionId: string, signal?: AbortSignal): Promise<TemplateList> {
  return await getJson<TemplateList>(`${BASE}?sessionId=${encodeURIComponent(sessionId)}`, signal)
}

/**
 * 从生效方案生成模板快照（记录页「存为模板」用）：
 * 环境、插件、决策提示、业务参数与记录开关原样带入；空提示 / 空参数不落。
 */
export function templateSnapshotFromPlan(plan: {
  readonly environment: { readonly id: string; readonly displayName?: string }
  readonly entries: readonly {
    readonly plugin: string
    readonly hint?: string
    readonly fields?: Readonly<Record<string, WorksetPlanFieldValue>>
    readonly recordVisible?: boolean
  }[]
}): TemplateSnapshot {
  return {
    version: 1,
    environment: {
      id: plan.environment.id,
      ...(plan.environment.displayName === undefined ? {} : { displayName: plan.environment.displayName }),
    },
    entries: plan.entries.map(entry => ({
      plugin: entry.plugin,
      ...(entry.hint === undefined || entry.hint.trim() === '' ? {} : { hint: entry.hint }),
      ...(entry.fields === undefined || Object.keys(entry.fields).length === 0 ? {} : { fields: { ...entry.fields } }),
      ...(entry.recordVisible === false ? { recordVisible: false } : {}),
    })),
  }
}

/** 模板名：`第 N 轮 · 插件A+插件B`，最多列 2 个插件，总长超 60 字符截断；无轮次用「当前方案」。 */
export function templateNameFromPlan(labels: readonly string[], turn: number | null): string {
  const head = turn === null ? '当前方案' : `第 ${turn} 轮`
  const names = labels.map(label => label.trim()).filter(label => label !== '')
  const joined = names.length === 0
    ? ''
    : `${names.slice(0, 2).join('+')}${names.length > 2 ? ` 等 ${names.length} 个` : ''}`
  const raw = joined === '' ? head : `${head} · ${joined}`
  return raw.length > 60 ? `${raw.slice(0, 59)}…` : raw
}

export async function saveTemplate(
  sessionId: string,
  input: { readonly name: string; readonly note?: string; readonly snapshot: TemplateSnapshot },
  signal?: AbortSignal
): Promise<TemplateList> {
  return await postJson<TemplateList>(`${BASE}/create`, { sessionId, ...input }, signal)
}

export async function updateTemplate(
  sessionId: string,
  input: { readonly id: string; readonly name?: string; readonly note?: string; readonly snapshot?: TemplateSnapshot },
  signal?: AbortSignal
): Promise<TemplateList> {
  return await postJson<TemplateList>(`${BASE}/update`, { sessionId, ...input }, signal)
}

export async function deleteTemplate(sessionId: string, id: string, signal?: AbortSignal): Promise<TemplateList> {
  return await postJson<TemplateList>(`${BASE}/delete`, { sessionId, id }, signal)
}

export async function importTemplates(
  sessionId: string,
  templates: readonly PortableTemplate[],
  signal?: AbortSignal,
): Promise<TemplateImportResult> {
  return await postJson<TemplateImportResult>(`${BASE}/import`, { sessionId, templates }, signal)
}

/** 导出为可携带文件：不包含本地 id 与时间戳，导入时由目标端重建。 */
export function serializeTemplateExport(templates: readonly WorksetTemplate[]): TemplateExportBundle {
  return {
    version: 1,
    templates: templates.map(template => ({
      name: template.name,
      ...(template.note === undefined ? {} : { note: template.note }),
      snapshot: template.snapshot,
    })),
  }
}

export function templateExportFileName(now = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}`
  return `workset-templates-${date}-${time}.json`
}

export function downloadTemplateExport(templates: readonly WorksetTemplate[]): string {
  const filename = templateExportFileName()
  const json = `${JSON.stringify(serializeTemplateExport(templates), null, 2)}\n`
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return filename
  }
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return filename
}

/** 解析一个模板导出文件：支持 `{ version: 1, templates: [...] }` 或模板数组。 */
export function parseTemplateImport(text: string, source = '模板文件'): readonly PortableTemplate[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`${source} 不是合法 JSON。`)
  }
  let rawTemplates: readonly unknown[]
  if (Array.isArray(parsed)) {
    rawTemplates = parsed
  } else if (isRecord(parsed) && Array.isArray(parsed.templates)) {
    if (parsed.version !== undefined && parsed.version !== 1) {
      throw new Error(`${source} 的导出版本不受支持。`)
    }
    rawTemplates = parsed.templates
  } else {
    throw new Error(`${source} 不是模板导出文件。`)
  }
  if (rawTemplates.length === 0) throw new Error(`${source} 里没有模板。`)
  return rawTemplates.map((raw, index) => {
    if (!isRecord(raw)) throw new Error(`${source} 第 ${index + 1} 个模板格式不正确。`)
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    if (name === '') throw new Error(`${source} 第 ${index + 1} 个模板缺少名称。`)
    if (!isRecord(raw.snapshot)) throw new Error(`${source} 第 ${index + 1} 个模板缺少快照。`)
    const note = typeof raw.note === 'string' && raw.note.trim() !== '' ? raw.note.trim() : undefined
    return {
      name,
      ...(note === undefined ? {} : { note }),
      snapshot: raw.snapshot as unknown as TemplateSnapshot,
    }
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 把模板快照按当前目录重建成草稿。
 *
 * 规则：
 * - 插件不在目录：记 issue，不加入；
 * - 字段按当前 schema 校验：未知 key 丢弃，必填/选项/类型问题逐条记 issue；
 * - 环境不是本机：记 issue，仍按当前本机环境应用。
 */
export function buildTemplateDraft(
  template: WorksetTemplate,
  catalog: readonly CatalogEntry[],
  currentEnvironment: { readonly id: string; readonly displayName?: string }
): TemplateApplyResult {
  const issues: TemplateIssue[] = []
  const entries: TemplateDraftEntry[] = []

  if (template.snapshot.environment.id !== currentEnvironment.id) {
    issues.push({
      kind: 'environment-invalid',
      plugin: '',
      message: `模板环境「${template.snapshot.environment.displayName ?? template.snapshot.environment.id}」当前不可用，按「${currentEnvironment.displayName ?? currentEnvironment.id}」应用。`,
    })
  }

  for (const snapshotEntry of template.snapshot.entries) {
    const entry = catalog.find(item => item.plugin === snapshotEntry.plugin)
    if (entry === undefined) {
      issues.push({
        kind: 'plugin-missing',
        plugin: snapshotEntry.plugin,
        message: `插件「${snapshotEntry.plugin}」不在当前目录，未加入。`,
      })
      continue
    }

    const checked = validateFieldValues(entry.fields ?? [], snapshotEntry.fields)
    for (const issue of checked.issues) {
      issues.push({ kind: 'field-invalid', plugin: snapshotEntry.plugin, message: issue.message })
    }
    for (const key of checked.unknown) {
      issues.push({
        kind: 'field-invalid',
        plugin: snapshotEntry.plugin,
        message: `「${entry.displayName}」的字段「${key}」已不存在，已丢弃。`,
      })
    }

    entries.push({
      plugin: snapshotEntry.plugin,
      hint: snapshotEntry.hint ?? '',
      fields: checked.values,
      recordVisible: snapshotEntry.recordVisible !== false,
    })
  }

  return { entries, issues }
}

export function templateSummary(issues: readonly TemplateIssue[]): string {
  if (issues.length === 0) return '模板与当前目录一致。'
  const counts = new Map<string, number>()
  for (const issue of issues) counts.set(issue.kind, (counts.get(issue.kind) ?? 0) + 1)
  const labels: Record<TemplateIssue['kind'], string> = {
    'plugin-missing': '插件缺失',
    'field-invalid': '字段失效',
    'environment-invalid': '环境变化',
  }
  return Object.entries(labels)
    .filter(([kind]) => (counts.get(kind) ?? 0) > 0)
    .map(([kind, label]) => `${label} ${counts.get(kind)}`)
    .join(' · ')
}
