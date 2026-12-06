/**
 * 宿主声明 → 页面目录行。
 *
 * 分组文案由插件注册时声明（数据 / 接口 / 代码与执行 / 工具），这里只做收敛；
 * 图标与显示名宿主不提供，按插件名推断，推断不出来就退回「工具」。
 */
import type { CatalogEntry, PluginGroup } from './ui/plan-canvas.ts'
import type { IconName } from './ui/primitives.ts'

export interface HostEntry {
  readonly plugin: string
  readonly group: string
  readonly tools: readonly string[]
  readonly instances?: readonly { readonly id: string; readonly label: string; readonly readOnly?: boolean; readonly sensitive?: boolean }[]
  readonly instanceArg?: string
}

const DISPLAY_NAMES: Record<string, string> = {
  'dsh-database': '数据库',
  'dsh-tool-search': '工具检索',
  'dsh-remote-exec': '远程执行',
  'dsh-code-search': '代码检索',
  'dsh-api-workbench': '接口调试',
  'dsh-diagram': '图表',
  'dsh-visualization': '可视化',
  other: '其他工具',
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

export function toCatalogEntry(host: HostEntry): CatalogEntry {
  return {
    plugin: host.plugin,
    displayName: DISPLAY_NAMES[host.plugin] ?? host.plugin,
    group: groupOf(host.group),
    icon: iconOf(host.plugin),
    tools: host.tools,
    instances: host.instances ?? [],
    ...(host.instanceArg === undefined ? {} : { instanceArg: host.instanceArg }),
    registered: true,
    available: true
  }
}

export interface PluginRef {
  readonly plugin: string
  readonly displayName: string
  readonly group: PluginGroup
  readonly icon: IconName
}

const FALLBACK: PluginRef = { plugin: 'other', displayName: '其他工具', group: 'tool', icon: 'plugin-tool-search' }

/** 工具 → 插件：只认已登记入口声明的工具名，其余归入「其他工具」。 */
export function pluginResolver(entries: readonly CatalogEntry[]): (tool: string) => PluginRef {
  const byTool = new Map<string, PluginRef>()
  for (const entry of entries) {
    const ref: PluginRef = { plugin: entry.plugin, displayName: entry.displayName, group: entry.group, icon: entry.icon }
    for (const tool of entry.tools) if (!byTool.has(tool)) byTool.set(tool, ref)
  }
  return (tool: string) => byTool.get(tool) ?? FALLBACK
}
