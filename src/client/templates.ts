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
  /** 文件里认得但结构不合法的条目：列表里标成不可用，只能删、不能应用。 */
  readonly invalid?: readonly TemplateInvalidEntry[]
}

export interface TemplateInvalidEntry {
  /** 该条目在模板文件里的原始位置，仅供人工定位；删除按它在 `invalid[]` 里的顺序寻址。 */
  readonly index: number
  /** 为什么这条模板不可用。 */
  readonly reason: string
}

export interface TemplateDraftEntry {
  readonly plugin: string
  readonly targets: readonly WorksetPlanInstance[]
  readonly hint: string
  readonly fields: Readonly<Record<string, WorksetPlanFieldValue>>
  readonly recordVisible: boolean
}

export interface TemplateIssue {
  readonly kind: 'plugin-missing' | 'target-invalid' | 'target-required' | 'child-invalid' | 'field-invalid' | 'environment-invalid'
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
 * 删除坏条目：按它在 `invalid[]` 里的位置寻址（坏条目没有 id）。
 *
 * `invalidCount`（读到的 `invalid[]` 总数）是伴生必填：Host 缺它就回 400，不退化按位置删。
 * `invalidFileIndex` / `invalidReason` 只是辅助比对，位置已经换人时 Host 回 404，
 * 页面重读列表即可，不会删到另一条坏条目。
 */
export async function deleteInvalidTemplate(
  sessionId: string,
  invalidIndex: number,
  list: Pick<TemplateList, 'invalid'>,
  signal?: AbortSignal
): Promise<TemplateList> {
  const entry = list.invalid?.[invalidIndex]
  return await postJson<TemplateList>(`${BASE}/delete`, {
    sessionId,
    invalidIndex,
    invalidCount: list.invalid?.length ?? 0,
    ...(entry === undefined ? {} : { invalidFileIndex: entry.index, invalidReason: entry.reason }),
  }, signal)
}

/**
 * 把模板快照按当前目录重建成草稿。
 *
 * 规则：
 * - 插件不在目录：记 issue，不加入；
 * - 目标不在当前目标清单：记 issue，丢掉失效目标，保留仍有效的；
 * - 模板里的目标全失效：除逐条 `target-invalid` 外再记一条 `target-required`，
 *   否则这名用户只会在点「确认」时被 Host 以 400 `target-invalid` 拦下；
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
    const snapshotTargets = snapshotEntry.instances ?? []
    const targets: WorksetPlanInstance[] = []
    for (const target of snapshotTargets) {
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

    // 模板里记了目标、重建成空：Host 会在确认时按 target-invalid 早拒，
    // 所以应用阶段就点名「该插件需要重新选择目标」，别让用户到确认才知道。
    if (snapshotTargets.length > 0 && targets.length === 0) {
      issues.push({
        kind: 'target-required',
        plugin: snapshotEntry.plugin,
        message: options.length === 0
          ? `「${entry.displayName}」需要重新选择目标，但当前没有可用目标：请先添加目标，或从画布移除该插件后再确认。`
          : `「${entry.displayName}」需要重新选择目标：模板里的目标都已失效，请应用后为该插件选一个目标再确认。`,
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
    'target-required': '需补选目标',
    'child-invalid': '子库失效',
    'field-invalid': '字段失效',
    'environment-invalid': '环境变化',
  }
  return Object.entries(labels)
    .filter(([kind]) => (counts.get(kind) ?? 0) > 0)
    .map(([kind, label]) => `${label} ${counts.get(kind)}`)
    .join(' · ')
}
