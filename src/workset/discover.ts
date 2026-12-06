/**
 * 目录自动发现（过渡方案）。
 *
 * 六个插件目前都没有注册 `worksetEntries`，目录会空着、预设页无法使用。
 * 这里按工具名的命名空间（第一个 `.` 或 `_` 之前那一段）把它们归组：
 * `api.status` / `request.get` → 接口调试，`env.list` → 远程执行……
 *
 * 归不进已知插件的工具统一进「其他工具」一行 —— 一行一个插件是设计的口径，
 * 绝不能把每个陌生工具名都摊成一行（那会让目录变成 27 行原生名字）。
 *
 * 样式与技术细节归插件自己声明；一旦插件接上 `ctx.worksetEntries.register`，
 * 本函数的结果会被注册声明替换。
 */
import type { WorksetEntryDeclaration } from './entries.ts'

interface GroupRule {
  readonly plugin: string
  readonly group: string
}

const NAMESPACE_RULES: Record<string, GroupRule> = {
  database: { plugin: 'dsh-database', group: '数据' },
  db: { plugin: 'dsh-database', group: '数据' },
  sql: { plugin: 'dsh-database', group: '数据' },
  remote: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  shell: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  exec: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  terminal: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  env: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  process: { plugin: 'dsh-remote-exec', group: '代码与执行' },
  code: { plugin: 'dsh-code-search', group: '代码与执行' },
  tool: { plugin: 'dsh-tool-search', group: '工具' },
  catalog: { plugin: 'dsh-tool-search', group: '工具' },
  api: { plugin: 'dsh-api-workbench', group: '接口' },
  request: { plugin: 'dsh-api-workbench', group: '接口' },
  http: { plugin: 'dsh-api-workbench', group: '接口' },
  chart: { plugin: 'dsh-visualization', group: '工具' },
  diagram: { plugin: 'dsh-visualization', group: '工具' },
  visual: { plugin: 'dsh-visualization', group: '工具' }
}

/** 归不进已知插件的一切，收成一行。 */
const OTHER: GroupRule = { plugin: 'other', group: '工具' }

/** 自己注册的工具不进目录（工作集本身不是可编排对象）。 */
const OWN_NAMESPACE = 'workset'

export interface DeclaredCatalog {
  readonly plugin: string
  readonly group: string
  readonly tools: readonly string[]
  readonly auto?: boolean
}

function namespaceOf(toolName: string): string {
  const cut = toolName.search(/[._]/)
  return (cut > 0 ? toolName.slice(0, cut) : toolName).toLowerCase()
}

export function discoverGroups(names: readonly string[]): readonly DeclaredCatalog[] {
  const buckets = new Map<string, { plugin: string; group: string; tools: string[] }>()
  for (const name of names) {
    const namespace = namespaceOf(name)
    if (namespace === OWN_NAMESPACE) continue
    const rule = NAMESPACE_RULES[namespace] ?? OTHER
    let bucket = buckets.get(rule.plugin)
    if (bucket === undefined) {
      bucket = { plugin: rule.plugin, group: rule.group, tools: [] }
      buckets.set(rule.plugin, bucket)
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
