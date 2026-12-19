/**
 * 目录自动发现（过渡方案）。
 *
 * 插件没有注册 `worksetEntries` 时，按工具名的命名空间（第一个 `.` 或 `_` 之前
 * 那一段）归组，**不按插件硬编码**。一个命名空间一行：`team.spawn` → `auto:team`，
 * `database_query` → `auto:database`。插件一旦注册，正式声明会替换掉同插件自动项；
 * 未注册的工具始终有地方出现，也不会因为新增插件而改这里。
 */
import type { WorksetEntryDeclaration, WorksetFieldDeclaration, WorksetFieldGroup } from './entries.ts'

/** 自己注册的工具不进目录（工作集本身不是可编排对象）。 */
const OWN_NAMESPACE = 'workset'

export interface DeclaredCatalog {
  readonly plugin: string
  readonly group: string
  readonly label?: string
  readonly category?: string
  readonly order?: number
  readonly tools: readonly string[]
  /** Null means no verifiable session tool catalog. */
  readonly availableTools?: readonly string[] | null
  readonly fields?: readonly WorksetFieldDeclaration[]
  readonly groups?: readonly WorksetFieldGroup[]
  /** 插件声明需要外部环境（仅正式注册可由插件声明）。 */
  readonly needsEnvironment?: true
  /** 正式注册或自动发现。 */
  readonly source: 'registered' | 'auto'
  readonly auto?: boolean
}

export function namespaceOf(toolName: string): string {
  const cut = toolName.search(/[._]/)
  return (cut > 0 ? toolName.slice(0, cut) : toolName).toLowerCase()
}

export function discoverGroups(names: readonly string[]): readonly DeclaredCatalog[] {
  const buckets = new Map<string, { tools: string[] }>()
  for (const name of names) {
    const namespace = namespaceOf(name)
    if (namespace === OWN_NAMESPACE) continue
    let bucket = buckets.get(namespace)
    if (bucket === undefined) {
      bucket = { tools: [] }
      buckets.set(namespace, bucket)
    }
    if (!bucket.tools.includes(name)) bucket.tools.push(name)
  }
  return [...buckets.entries()]
    .filter(([, bucket]) => bucket.tools.length > 0)
    .map(([namespace, bucket]) => ({
      plugin: `auto:${namespace}`,
      group: '自动发现',
      // 命名空间本身是标识符；尾部再拼「工具」会和行内「N 个工具」重复成「load 工具 1 个工具」。
      label: namespace,
      category: '自动发现',
      order: 1000,
      tools: bucket.tools,
      source: 'auto' as const,
      auto: true
    }))
}

/** 正式注册的声明优先；自动发现只补没有注册过的插件。 */
export function mergeCatalog(
  declared: readonly WorksetEntryDeclaration[],
  discovered: readonly DeclaredCatalog[]
): readonly DeclaredCatalog[] {
  const registeredTools = new Set(declared.flatMap(entry => entry.tools))
  const out: DeclaredCatalog[] = declared.map(entry => ({
    plugin: entry.plugin,
    group: entry.group,
    ...(entry.label === undefined ? {} : { label: entry.label }),
    ...(entry.category === undefined ? {} : { category: entry.category }),
    ...(entry.order === undefined ? {} : { order: entry.order }),
    tools: entry.tools,
    fields: entry.fields ?? [],
    ...(entry.needsEnvironment === true ? { needsEnvironment: true as const } : {}),
    ...(entry.groups === undefined ? {} : { groups: entry.groups }),
    source: 'registered'
  }))
  for (const entry of discovered) {
    const tools = entry.tools.filter(tool => !registeredTools.has(tool))
    if (tools.length === 0) continue
    out.push({ ...entry, tools })
  }
  return out
}

interface RegistryView {
  definitions?(scope: unknown): readonly { readonly name: string }[]
  getAll?(scope: unknown): readonly { readonly name: string }[]
}

/** Read only the active Agent catalog. A run_code root does not expose its bindings here. */
export function scopedToolNames(rawRegistry: unknown, scope: unknown): ReadonlySet<string> | undefined {
  if (scope === undefined || scope === null) return undefined
  const registry = rawRegistry as RegistryView
  try {
    const entries = registry.getAll?.(scope) ?? registry.definitions?.(scope)
    if (entries === undefined || entries.some(tool => tool.name === 'run_code')) return undefined
    return new Set(entries.map(tool => tool.name))
  } catch {
    return undefined
  }
}

export function byScope(entries: readonly DeclaredCatalog[], names: ReadonlySet<string> | undefined): readonly DeclaredCatalog[] {
  return entries.map(entry => ({
    ...entry,
    availableTools: names === undefined ? null : entry.tools.filter(name => names.has(name)),
  }))
}
