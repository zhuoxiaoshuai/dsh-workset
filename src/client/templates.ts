/**
 * 模板客户端：项目级模板的读写与“应用前差异校验”。
 *
 * 服务端只认 sessionId，项目 key 由 session.header.cwd 推导；客户端不传路径。
 */
import type { CatalogEntry } from './ui/plan-canvas.ts'
import type { WorksetPlanInstance, WorksetPlanFieldValue } from '../workset/types.ts'
import { validateFieldValues } from '../workset/entries.ts'
import { targetOptions } from './targets.ts'
import { getJson, postJson } from './host.ts'

export interface TemplateEntrySnapshot {
  readonly plugin: string
  readonly instances?: readonly WorksetPlanInstance[]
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

export interface TemplateDraftEntry {
  readonly plugin: string
  readonly targets: readonly WorksetPlanInstance[]
  readonly hint: string
  readonly fields: Readonly<Record<string, WorksetPlanFieldValue>>
  readonly recordVisible: boolean
}

export interface TemplateIssue {
  readonly kind: 'plugin-missing' | 'target-invalid' | 'child-invalid' | 'field-invalid' | 'environment-invalid'
  readonly plugin: string
  readonly message: string
}

export interface TemplateApplyResult {
  readonly entries: readonly TemplateDraftEntry[]
  readonly issues: readonly TemplateIssue[]
}

const BASE = '/plugins/workset/templates'

export async function loadTemplates(sessionId: string, signal?: AbortSignal): Promise<TemplateList> {
  return await getJson<TemplateList>(`${BASE}?sessionId=${encodeURIComponent(sessionId)}`, signal)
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

/**
 * 把模板快照按当前目录重建成草稿。
 *
 * 规则：
 * - 插件不在目录：记 issue，不加入；
 * - 目标不在当前目标清单：记 issue，丢掉失效目标，保留仍有效的；
 * - 子库失效：记 issue，丢掉失效子库；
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

    const options = targetOptions(entry)
    const targets: WorksetPlanInstance[] = []
    for (const target of snapshotEntry.instances ?? []) {
      const option = options.find(item => item.value === target.id)
      if (option === undefined) {
        issues.push({
          kind: 'target-invalid',
          plugin: snapshotEntry.plugin,
          message: `「${entry.displayName}」的目标「${target.id}」已失效，已清空。`,
        })
        continue
      }
      const children: string[] = []
      for (const child of target.children ?? []) {
        if (option.children?.some(item => item.value === child) === true) children.push(child)
        else {
          issues.push({
            kind: 'child-invalid',
            plugin: snapshotEntry.plugin,
            message: `「${entry.displayName}」的目标「${option.label}」下没有「${child}」，已清空。`,
          })
        }
      }
      targets.push({
        id: target.id,
        ...(children.length === 0 ? {} : { children }),
      })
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
      targets,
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
    'target-invalid': '目标失效',
    'child-invalid': '子库失效',
    'field-invalid': '字段失效',
    'environment-invalid': '环境变化',
  }
  return Object.entries(labels)
    .filter(([kind]) => (counts.get(kind) ?? 0) > 0)
    .map(([kind, label]) => `${label} ${counts.get(kind)}`)
    .join(' · ')
}
