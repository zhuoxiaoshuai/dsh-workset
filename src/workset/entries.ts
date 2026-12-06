/**
 * 选项提供方（可选接缝）。
 *
 * 设计：每个插件可选注册一条，声明它贡献哪些工具、有哪些实例、实例字段叫什么。
 * 未注册的插件不出现在目录里，功能照常；注册随插件卸载注销。
 */

export interface WorksetInstanceDeclaration {
  readonly id: string
  readonly label: string
  readonly readOnly?: boolean
  readonly sensitive?: boolean
}

export interface WorksetEntryDeclaration {
  /** 显示与分组用的插件名。 */
  readonly plugin: string
  /** 数据 / 接口 / 代码与执行 / 工具。 */
  readonly group: string
  /** 本插件贡献的工具名。 */
  readonly tools: readonly string[]
  readonly instances?: readonly WorksetInstanceDeclaration[]
  /** 该实例在本插件工具参数里的字段名，用于实例级核对。 */
  readonly instanceArg?: string
  /** 目录里做一次可用性判断；不注册视为可用。 */
  validate?(id: string): { ok: boolean; reason?: string }
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`workset entry ${field} must be a non-empty string`)
  return value.trim()
}

/** The registry itself is the service other plugins see. */
export class WorksetEntries {
  readonly #entries = new Map<string, WorksetEntryDeclaration>()

  register(declaration: WorksetEntryDeclaration): () => void {
    const plugin = requiredText(declaration?.plugin, 'plugin')
    if (this.#entries.has(plugin)) throw new Error(`workset entry already registered: ${plugin}`)
    if (!Array.isArray(declaration.tools) || declaration.tools.some(tool => typeof tool !== 'string' || !tool.trim())) {
      throw new TypeError(`workset entry ${plugin} tools must be tool names`)
    }
    if (declaration.instanceArg !== undefined) requiredText(declaration.instanceArg, 'instanceArg')
    const normalized: WorksetEntryDeclaration = {
      plugin,
      group: requiredText(declaration.group, 'group'),
      tools: declaration.tools.map(tool => tool.trim()),
      ...(declaration.instances === undefined ? {} : {
        instances: declaration.instances.map(instance => ({
          id: requiredText(instance?.id, 'instance.id'),
          label: requiredText(instance?.label, 'instance.label'),
          ...(typeof instance.readOnly === 'boolean' ? { readOnly: instance.readOnly } : {}),
          ...(typeof instance.sensitive === 'boolean' ? { sensitive: instance.sensitive } : {}),
        })),
      }),
      ...(declaration.instanceArg === undefined ? {} : { instanceArg: declaration.instanceArg.trim() }),
      ...(typeof declaration.validate === 'function' ? { validate: declaration.validate } : {}),
    }
    this.#entries.set(plugin, normalized)
    return () => { this.#entries.delete(plugin) }
  }

  list(): readonly WorksetEntryDeclaration[] {
    return [...this.#entries.values()]
  }

  declarationOf(plugin: string): WorksetEntryDeclaration | undefined {
    return this.#entries.get(plugin)
  }

  instanceArgOf(plugin: string): string | undefined {
    return this.#entries.get(plugin)?.instanceArg
  }

  /** 反查：某个工具名属于哪个已登记的插件。 */
  entryForTool(toolName: string): WorksetEntryDeclaration | undefined {
    for (const entry of this.#entries.values()) if (entry.tools.includes(toolName)) return entry
    return undefined
  }

  /** 确认时记录的工具集合：取已登记入口里实际存在的工具名。 */
  toolsFor(plugins: readonly string[]): readonly string[] {
    const names: string[] = []
    for (const plugin of plugins) {
      const entry = this.#entries.get(plugin)
      if (entry === undefined) continue
      for (const tool of entry.tools) if (!names.includes(tool)) names.push(tool)
    }
    return names
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** 工作集的选项提供方接缝；工作集加载后才存在。 */
    worksetEntries?: WorksetEntries
  }
}
