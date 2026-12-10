/**
 * 宿主声明 → 页面目录行。
 *
 * 分组文案由插件注册时声明（数据 / 接口 / 代码与执行 / 工具），这里只做收敛；
 * 图标与显示名宿主不提供，按插件名推断，推断不出来就退回「工具」。
 */
import type { CatalogEntry, PluginGroup } from './ui/plan-canvas.ts'
import { GROUP_LABEL } from './ui/plan-canvas.ts'
import type { WorksetFieldDeclaration } from '../workset/entries.ts'
import type { IconName } from './ui/primitives.ts'

export interface HostEntry {
  readonly plugin: string
  readonly group: string
  readonly label?: string
  readonly category?: string
  readonly order?: number
  readonly tools: readonly string[]
  readonly fields?: readonly WorksetFieldDeclaration[]
  readonly instances?: readonly {
    readonly id: string
    readonly label: string
    readonly environment?: string
    readonly kind?: string
    readonly sensitive?: boolean
    readonly children?: readonly { readonly id: string; readonly label: string; readonly kind?: string }[]
  }[]
  readonly instanceArg?: string
  readonly auto?: boolean
}

const DISPLAY_NAMES: Record<string, string> = {
  'dsh-database': '数据库',
  'dsh-tool-search': '工具检索',
  'dsh-remote-exec': '远程执行',
  'dsh-code-search': '代码检索',
  'dsh-api-workbench': '接口调试',
  'dsh-diagram': '图表',
  'dsh-visualization': '可视化',
  other: '未归类工具',
}

const GROUP_OF: Record<string, PluginGroup> = {
  数据: 'data',
  接口: 'api',
  '代码与执行': 'code',
  工具: 'tool'
}

function groupOf(text: string): PluginGroup {
  return GROUP_OF[text.trim()] ?? 'tool'
}

function iconOf(plugin: string): IconName {
  const lower = plugin.toLowerCase()
  if (/database|sql|db/.test(lower)) return 'plugin-database'
  if (/remote|exec|shell|terminal/.test(lower)) return 'plugin-remote-exec'
  if (/code/.test(lower)) return 'plugin-code-search'
  if (/diagram|chart|visual/.test(lower)) return 'plugin-diagram'
  if (/api|http|request/.test(lower)) return 'plugin-api'
  return 'plugin-tool-search'
}

/** 开发键名（纯小写 ASCII）不当界面文案用：显示时退回分组中文名。 */
const KEY_LIKE = /^[a-z][a-z0-9_-]*$/

/**
 * 分类标题。插件声明 `category: 'database'` 这种键名时，界面显示分组中文名「数据」，
 * 而不是把内部键泄漏成目录标题；声明了中文分类（「接口调试」）则原样保留。
 */
export function catalogCategory(raw: string | undefined, group: PluginGroup): string {
  const text = raw?.trim() ?? ''
  if (text === '' || KEY_LIKE.test(text)) return GROUP_LABEL[group]
  return text
}

export function toCatalogEntry(host: HostEntry): CatalogEntry {
  const group = groupOf(host.group)
  return {
    plugin: host.plugin,
    displayName: host.label ?? DISPLAY_NAMES[host.plugin] ?? host.plugin,
    group,
    category: catalogCategory(host.category, group),
    order: typeof host.order === 'number' && Number.isFinite(host.order) ? host.order : (host.auto === true ? 1000 : 0),
    source: host.auto === true ? 'auto' : 'registered',
    icon: iconOf(host.plugin),
    tools: host.tools,
    instances: host.instances ?? [],
    fields: host.fields ?? [],
    ...(host.instanceArg === undefined ? {} : { instanceArg: host.instanceArg }),
    // 自动发现项没有正式注册（discover.ts 的 `auto:true`），不能当作可拖入的插件；
    // 否则目录里会出现一圈没目标清单、不可执行的“插件”。
    registered: host.auto !== true,
    targetRegistered: host.auto !== true,
    available: true
  }
}

export interface CatalogCategoryGroup {
  readonly category: string
  readonly entries: readonly CatalogEntry[]
}

/** 按分类归组；同分类按 order、再按显示名排序。 */
export function groupCatalogByCategory(entries: readonly CatalogEntry[]): readonly CatalogCategoryGroup[] {
  const categories = new Map<string, CatalogEntry[]>()
  for (const entry of entries) {
    const bucket = categories.get(entry.category)
    if (bucket === undefined) categories.set(entry.category, [entry])
    else bucket.push(entry)
  }
  return [...categories.entries()].map(([category, rows]) => ({
    category,
    entries: [...rows].sort((left, right) => left.order - right.order || left.displayName.localeCompare(right.displayName))
  }))
}

export interface PluginRef {
  readonly plugin: string
  readonly displayName: string
  readonly group: PluginGroup
  readonly icon: IconName
  /** 目录声明里的工具集；用于把请求头里的 100+ 条工具裁到当前插件。 */
  readonly tools?: readonly string[]
}

const FALLBACK: PluginRef = { plugin: 'other', displayName: '未归类工具', group: 'tool', icon: 'plugin-tool-search' }

/** 工具 → 插件：只认已登记入口声明的工具名，其余归入「其他工具」。 */
export function pluginResolver(entries: readonly CatalogEntry[]): (tool: string) => PluginRef {
  const byTool = new Map<string, PluginRef>()
  for (const entry of entries) {
    const ref: PluginRef = { plugin: entry.plugin, displayName: entry.displayName, group: entry.group, icon: entry.icon, tools: entry.tools }
    for (const tool of entry.tools) if (!byTool.has(tool)) byTool.set(tool, ref)
  }
  return (tool: string) => byTool.get(tool) ?? FALLBACK
}
