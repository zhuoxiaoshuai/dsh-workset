/**
 * 目录自动发现（过渡方案）。
 *
 * 六个插件目前都没有注册 `worksetEntries`，目录会空着、预设页无法使用。
 * 这里按工具名前缀把它们归组，作为"自动发现"的目录行；同一插件如果已经
 * 正式注册，注册声明优先（自动发现只补空缺）。
 *
 * 样式与技术细节归插件自己声明；这里只给出可用的分组与工具集合，
 * 一旦插件接上 `ctx.worksetEntries.register`，本函数的结果会被自然替换。
 */
import type { WorksetEntryDeclaration } from './entries.ts'

interface GroupRule {
  readonly plugin: string
  readonly group: string
}

const PREFIX_RULES: Record<string, GroupRule> = {
  database: { plugin: 'dsh-database', group: '数据' },
  db: { plugin: 'dsh-database', group: '数据' },
  sql: { plugin: 'dsh-database', group: '数据' },
  remote: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  shell: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  exec: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  terminal: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  code: { plugin: 'dsh-code-search', group: '代码与执行' },
  search: { plugin: 'dsh-tool-search', group: '工具' },
  tool: { plugin: 'dsh-tool-search', group: '工具' },
  api: { plugin: 'dsh-api-workbench', group: '接口' },
  http: { plugin: 'dsh-api-workbench', group: '接口' },
  chart: { plugin: 'dsh-visualization', group: '工具' },
  diagram: { plugin: 'dsh-visualization', group: '工具' }
}

/** 自己注册的工具不进目录（工作集本身不是可编排对象）。 */
const OWN_PREFIX = 'workset'

export interface DeclaredCatalog {
  readonly plugin: string
  readonly group: string
  readonly tools: readonly string[]
  readonly auto?: boolean
}

export function discoverGroups(names: readonly string[]): readonly DeclaredCatalog[] {
  const buckets = new Map<string, { plugin: string; group: string; tools: string[] }>()
  for (const name of names) {
    const prefix = name.split('_')[0]?.toLowerCase() ?? ''
    if (prefix === OWN_PREFIX || name === OWN_PREFIX) continue
    const rule = PREFIX_RULES[prefix]
    const plugin = rule?.plugin ?? prefix
    const group = rule?.group ?? '工具'
    if (plugin === '') continue
    let bucket = buckets.get(plugin)
    if (bucket === undefined) {
      bucket = { plugin, group, tools: [] }
      buckets.set(plugin, bucket)
    }
    if (!bucket.tools.includes(name)) bucket.tools.push(name)
  }
  return [...buckets.values()]
    .filter(bucket => bucket.tools.length > 0)
    .map(bucket => ({ plugin: bucket.plugin, group: bucket.group, tools: bucket.tools, auto: true }))
}

/** 正式注册的声明优先；自动发现只补没有注册过的插件。 */
export function mergeCatalog(
  declared: readonly WorksetEntryDeclaration[],
  discovered: readonly DeclaredCatalog[]
): readonly DeclaredCatalog[] {
  const seen = new Set(declared.map(entry => entry.plugin))
  const out: DeclaredCatalog[] = declared.map(entry => ({
    plugin: entry.plugin,
    group: entry.group,
    tools: entry.tools,
    ...(entry.instanceArg === undefined ? {} : { instanceArg: entry.instanceArg })
  }))
  for (const entry of discovered) {
    if (seen.has(entry.plugin)) continue
    seen.add(entry.plugin)
    out.push(entry)
  }
  return out
}
