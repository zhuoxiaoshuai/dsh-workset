/**
 * 选项提供方（可选接缝）。
 *
 * 设计：每个插件可选注册一条，声明它贡献哪些工具、有哪些实例、实例字段叫什么。
 * 未注册的插件不出现在目录里，功能照常；注册随插件卸载注销。
 */

export interface WorksetInstanceChild {
  readonly id: string
  readonly label: string
  readonly kind?: string
}

export interface WorksetInstanceDeclaration {
  readonly id: string
  readonly label: string
  /** 该目标所属的环境标签（sit / uat / pvt / 本机…），只用于展示与过滤。 */
  readonly environment?: string
  /** 目标类型，供页面选控件形态。 */
  readonly kind?: string
  readonly sensitive?: boolean
  /** 目标下的二级选项，例如连接下的数据库/schema；没有就不展示第二级。 */
  readonly children?: readonly WorksetInstanceChild[]
}

/** 字段值的 JSON 形状：业务参数只允许标量或字符串数组，禁止对象/二进制。 */
export type WorksetFieldValue = string | number | boolean | readonly string[]

export type WorksetFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'switch'
  | 'select'
  | 'multi-select'
  | 'radio'
  | 'checkbox'
  | 'json'

export interface WorksetFieldOption {
  /** 真正写进方案的值；显示只用 label。 */
  readonly value: string
  readonly label: string
}

export interface WorksetFieldDeclaration {
  /** 方案里的稳定键；同一插件内唯一。 */
  readonly key: string
  readonly label: string
  readonly type: WorksetFieldType
  readonly description?: string
  readonly placeholder?: string
  readonly options?: readonly WorksetFieldOption[]
  readonly default?: WorksetFieldValue
  readonly required?: boolean
  readonly min?: number
  readonly max?: number
  readonly maxLength?: number
  readonly pattern?: string
  /** 分组标题；同组字段连续渲染。 */
  readonly section?: string
  readonly order?: number
  readonly span?: 1 | 2
  /** 绑定到工具参数名；执行前做 PARAM_MISMATCH 核对。 */
  readonly arg?: string
  /** 该字段只对这些工具生效；缺省表示插件全部工具。 */
  readonly tools?: readonly string[]
  /** prompt 表示进入提示词；none 表示只留在方案里。 */
  readonly expose?: 'prompt' | 'none'
}

/** 目标既可以在注册时给静态数组，也可以在目录请求时现取（连接增删后无需重启）。 */
export type WorksetInstanceSource =
  | readonly WorksetInstanceDeclaration[]
  | (() => readonly WorksetInstanceDeclaration[])

export interface WorksetEntryDeclaration {
  /** 显示与分组用的插件名。 */
  readonly plugin: string
  /** 数据 / 接口 / 代码与执行 / 工具。 */
  readonly group: string
  /** 左侧分类的显示名；缺省回退 group。 */
  readonly label?: string
  /** 左侧分类键；缺省回退 group。 */
  readonly category?: string
  /** 同类内排序，越小越靠前。 */
  readonly order?: number
  /** 本插件贡献的工具名。 */
  readonly tools: readonly string[]
  readonly instances?: WorksetInstanceSource
  /** 该实例在本插件工具参数里的字段名，用于实例级核对。 */
  readonly instanceArg?: string
  /** 二级选项（库/schema）在工具参数里的字段名；用于目标级核对。 */
  readonly childArg?: string
  /** 插件自定义的业务字段；工作集只按声明渲染，不写死任何插件。 */
  readonly fields?: readonly WorksetFieldDeclaration[]
  /** 目录里做一次可用性判断；不注册视为可用。 */
  validate?(id: string): { ok: boolean; reason?: string }
}

function normalizeChild(child: WorksetInstanceChild): WorksetInstanceChild {
  return {
    id: requiredText(child?.id, 'instance.children.id'),
    label: requiredText(child?.label, 'instance.children.label'),
    ...(typeof child.kind === 'string' && child.kind.trim() ? { kind: child.kind.trim() } : {}),
  }
}

function normalizeInstance(instance: WorksetInstanceDeclaration): WorksetInstanceDeclaration {
  const children = Array.isArray(instance.children)
    ? instance.children.map(normalizeChild).filter((child, index, all) => all.findIndex(item => item.id === child.id) === index).slice(0, 200)
    : []
  return {
    id: requiredText(instance?.id, 'instance.id'),
    label: requiredText(instance?.label, 'instance.label'),
    ...(typeof instance.environment === 'string' && instance.environment.trim() ? { environment: instance.environment.trim() } : {}),
    ...(typeof instance.kind === 'string' && instance.kind.trim() ? { kind: instance.kind.trim() } : {}),
    ...(typeof instance.sensitive === 'boolean' ? { sensitive: instance.sensitive } : {}),
    ...(children.length === 0 ? {} : { children }),
  }
}

/**
 * 把声明的目标来源收敛成数组。 provider 抛错或返回脏数据时只丢这一条，
 * 不能让一次目录请求把整个工作集页打挂。
 */
export function instancesOf(declaration: WorksetEntryDeclaration): readonly WorksetInstanceDeclaration[] {
  const source = declaration.instances
  if (source === undefined) return []
  let raw: readonly WorksetInstanceDeclaration[]
  try {
    raw = typeof source === 'function' ? source() : source
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const out: WorksetInstanceDeclaration[] = []
  for (const item of raw) {
    try { out.push(normalizeInstance(item)) } catch { /* 单条脏数据不影响其余目标 */ }
  }
  return out
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`workset entry ${field} must be a non-empty string`)
  return value.trim()
}

const FIELD_TYPES: readonly WorksetFieldType[] = [
  'text', 'textarea', 'number', 'switch', 'select', 'multi-select', 'radio', 'checkbox', 'json',
]

/** 单一字段默认值/输入值的类型收敛；不合法返回 undefined（不抛出，脏字段只丢自己）。 */
export function normalizeFieldValue(type: WorksetFieldType, value: unknown): WorksetFieldValue | undefined {
  switch (type) {
    case 'switch':
      return typeof value === 'boolean' ? value : undefined
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined
    case 'multi-select':
    case 'checkbox':
      return Array.isArray(value) && value.every(item => typeof item === 'string')
        ? [...new Set(value.map(item => item.trim()).filter(Boolean))]
        : undefined
    case 'json':
      if (typeof value === 'string') return value
      if (value === undefined || value === null) return undefined
      try { return JSON.stringify(value) } catch { return undefined }
    case 'text':
    case 'textarea':
    case 'select':
    case 'radio':
      return typeof value === 'string' ? value : undefined
  }
}

function normalizeOption(value: unknown): WorksetFieldOption | undefined {
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim()
    return text ? { value: text, label: text } : undefined
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const item = value as Record<string, unknown>
  if (typeof item.value !== 'string' && typeof item.value !== 'number') return undefined
  const optionValue = String(item.value).trim()
  if (!optionValue) return undefined
  const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : optionValue
  return { value: optionValue, label }
}

function normalizeField(field: WorksetFieldDeclaration): WorksetFieldDeclaration {
  if (typeof field !== 'object' || field === null) throw new TypeError('workset field must be an object')
  const key = requiredText(field.key, 'field.key')
  const label = requiredText(field.label, 'field.label')
  if (!FIELD_TYPES.includes(field.type)) throw new TypeError(`workset field ${key} type is not supported`)
  const type = field.type
  const options = Array.isArray(field.options)
    ? [...new Map(field.options.map(normalizeOption).filter((item): item is WorksetFieldOption => item !== undefined)
      .map(item => [item.value, item])).values()].slice(0, 100)
    : undefined
  if ((type === 'select' || type === 'multi-select' || type === 'radio' || type === 'checkbox') && (options === undefined || options.length === 0)) {
    throw new TypeError(`workset field ${key} needs options`)
  }
  const defaultValue = field.default === undefined ? undefined : normalizeFieldValue(type, field.default)
  if (field.default !== undefined && defaultValue === undefined) throw new TypeError(`workset field ${key} default is invalid`)
  if (defaultValue !== undefined && (type === 'select' || type === 'radio') && options !== undefined
    && !options.some(option => option.value === defaultValue)) {
    throw new TypeError(`workset field ${key} default is not in options`)
  }
  const min = typeof field.min === 'number' && Number.isFinite(field.min) ? field.min : undefined
  const max = typeof field.max === 'number' && Number.isFinite(field.max) ? field.max : undefined
  if (min !== undefined && max !== undefined && min > max) throw new TypeError(`workset field ${key} min > max`)
  const maxLength = typeof field.maxLength === 'number' && Number.isInteger(field.maxLength) && field.maxLength > 0
    ? field.maxLength
    : undefined
  let pattern: string | undefined
  if (typeof field.pattern === 'string' && field.pattern.trim()) {
    try { new RegExp(field.pattern) } catch { throw new TypeError(`workset field ${key} pattern is invalid`) }
    pattern = field.pattern.trim()
  }
  const order = typeof field.order === 'number' && Number.isFinite(field.order) ? field.order : undefined
  const span = field.span === 1 || field.span === 2 ? field.span : undefined
  const tools = Array.isArray(field.tools)
    ? [...new Set(field.tools.filter((tool): tool is string => typeof tool === 'string' && Boolean(tool.trim())).map(tool => tool.trim()))]
    : undefined
  return {
    key,
    label,
    type,
    ...(typeof field.description === 'string' && field.description.trim() ? { description: field.description.trim() } : {}),
    ...(typeof field.placeholder === 'string' && field.placeholder.trim() ? { placeholder: field.placeholder.trim() } : {}),
    ...(options === undefined ? {} : { options }),
    ...(defaultValue === undefined ? {} : { default: defaultValue }),
    ...(field.required === true ? { required: true } : {}),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(pattern === undefined ? {} : { pattern }),
    ...(typeof field.section === 'string' && field.section.trim() ? { section: field.section.trim() } : {}),
    ...(order === undefined ? {} : { order }),
    ...(span === undefined ? {} : { span }),
    ...(typeof field.arg === 'string' && field.arg.trim() ? { arg: field.arg.trim() } : {}),
    ...(tools === undefined || tools.length === 0 ? {} : { tools }),
    ...(field.expose === 'none' ? { expose: 'none' as const } : { expose: 'prompt' as const }),
  }
}

export function normalizeFields(fields: unknown): readonly WorksetFieldDeclaration[] {
  if (fields === undefined) return []
  if (!Array.isArray(fields)) throw new TypeError('workset fields must be an array')
  if (fields.length > 20) throw new TypeError('workset fields exceeds 20')
  const out: WorksetFieldDeclaration[] = []
  for (const field of fields) {
    try { out.push(normalizeField(field)) } catch { /* 单个脏字段不影响其它字段 */ }
  }
  const seen = new Set<string>()
  return out.filter(field => {
    if (seen.has(field.key)) return false
    seen.add(field.key)
    return true
  })
}

export interface FieldIssue {
  readonly code: 'FIELD_REQUIRED' | 'FIELD_INVALID' | 'FIELD_OPTION_UNKNOWN'
  readonly key: string
  readonly message: string
}

export interface FieldValuesResult {
  readonly values: Readonly<Record<string, WorksetFieldValue>>
  readonly issues: readonly FieldIssue[]
  /** 注册里不认识的键；确认时丢弃。 */
  readonly unknown: readonly string[]
}

/** 按注册字段校验一组业务参数；未知键丢弃，必填/类型/选项逐项报错。 */
export function validateFieldValues(fields: readonly WorksetFieldDeclaration[], input: unknown): FieldValuesResult {
  const raw = typeof input === 'object' && input !== null && !Array.isArray(input) ? input as Record<string, unknown> : {}
  const values: Record<string, WorksetFieldValue> = {}
  const issues: FieldIssue[] = []
  const known = new Set(fields.map(field => field.key))
  const unknown = Object.keys(raw).filter(key => !known.has(key))
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(raw, field.key) || raw[field.key] === undefined) {
      if (field.required === true) {
        issues.push({ code: 'FIELD_REQUIRED', key: field.key, message: `「${field.label}」是必填项。` })
      }
      continue
    }
    const value = normalizeFieldValue(field.type, raw[field.key])
    if (value === undefined) {
      issues.push({ code: 'FIELD_INVALID', key: field.key, message: `「${field.label}」的值类型不正确。` })
      continue
    }
    if (field.type === 'number' && typeof value === 'number') {
      if (field.min !== undefined && value < field.min) {
        issues.push({ code: 'FIELD_INVALID', key: field.key, message: `「${field.label}」不能小于 ${field.min}。` })
        continue
      }
      if (field.max !== undefined && value > field.max) {
        issues.push({ code: 'FIELD_INVALID', key: field.key, message: `「${field.label}」不能大于 ${field.max}。` })
        continue
      }
    }
    if (field.type === 'text' || field.type === 'textarea') {
      if (field.maxLength !== undefined && String(value).length > field.maxLength) {
        issues.push({ code: 'FIELD_INVALID', key: field.key, message: `「${field.label}」不能超过 ${field.maxLength} 个字符。` })
        continue
      }
      if (field.pattern !== undefined && !new RegExp(field.pattern).test(String(value))) {
        issues.push({ code: 'FIELD_INVALID', key: field.key, message: `「${field.label}」格式不符合要求。` })
        continue
      }
    }
    if (field.type === 'select' || field.type === 'radio') {
      if (!field.options?.some(option => option.value === value)) {
        issues.push({ code: 'FIELD_OPTION_UNKNOWN', key: field.key, message: `「${field.label}」的选项无效。` })
        continue
      }
    }
    if (field.type === 'multi-select' || field.type === 'checkbox') {
      const allowed = new Set(field.options?.map(option => option.value) ?? [])
      if (Array.isArray(value) && value.some(item => !allowed.has(item))) {
        issues.push({ code: 'FIELD_OPTION_UNKNOWN', key: field.key, message: `「${field.label}」包含无效选项。` })
        continue
      }
    }
    if (field.type === 'json') {
      try { JSON.parse(String(value)) } catch {
        issues.push({ code: 'FIELD_INVALID', key: field.key, message: `「${field.label}」不是合法 JSON。` })
        continue
      }
    }
    values[field.key] = value
  }
  return { values, issues, unknown }
}

/** The registry itself is the service other plugins see. */
export class WorksetEntries {
  readonly #entries = new Map<string, WorksetEntryDeclaration>()

  register(declaration: WorksetEntryDeclaration): () => void {
    const plugin = requiredText(declaration?.plugin, 'plugin')
    if (!Array.isArray(declaration.tools) || declaration.tools.some(tool => typeof tool !== 'string' || !tool.trim())) {
      throw new TypeError(`workset entry ${plugin} tools must be tool names`)
    }
    if (declaration.instanceArg !== undefined) requiredText(declaration.instanceArg, 'instanceArg')
    if (declaration.childArg !== undefined) requiredText(declaration.childArg, 'childArg')
    const instances = declaration.instances === undefined
      ? undefined
      : typeof declaration.instances === 'function'
        ? declaration.instances
        : declaration.instances.map(normalizeInstance)
    const normalized: WorksetEntryDeclaration = {
      plugin,
      group: requiredText(declaration.group, 'group'),
      ...(typeof declaration.label === 'string' && declaration.label.trim() ? { label: declaration.label.trim() } : {}),
      ...(typeof declaration.category === 'string' && declaration.category.trim() ? { category: declaration.category.trim() } : {}),
      ...(typeof declaration.order === 'number' && Number.isFinite(declaration.order) ? { order: declaration.order } : {}),
      tools: declaration.tools.map(tool => tool.trim()),
      ...(instances === undefined ? {} : { instances }),
      ...(declaration.instanceArg === undefined ? {} : { instanceArg: declaration.instanceArg.trim() }),
      ...(declaration.childArg === undefined ? {} : { childArg: declaration.childArg.trim() }),
      fields: normalizeFields(declaration.fields),
      ...(typeof declaration.validate === 'function' ? { validate: declaration.validate } : {}),
    }
    // 同插件重复注册视为刷新（插件重连、实例源变化），旧 disposer 不能误删新声明。
    this.#entries.set(plugin, normalized)
    return () => {
      if (this.#entries.get(plugin) === normalized) this.#entries.delete(plugin)
    }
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

  childArgOf(plugin: string): string | undefined {
    return this.#entries.get(plugin)?.childArg
  }

  fieldsOf(plugin: string): readonly WorksetFieldDeclaration[] {
    return this.#entries.get(plugin)?.fields ?? []
  }

  fieldOf(plugin: string, key: string): WorksetFieldDeclaration | undefined {
    return this.fieldsOf(plugin).find(field => field.key === key)
  }

  /** guard 用：只取声明了 arg 的标量字段；数组/JSON 不参与自动比对。 */
  fieldArgsOf(plugin: string): readonly { readonly key: string; readonly arg: string; readonly tools?: readonly string[] }[] {
    return this.fieldsOf(plugin)
      .filter(field => field.arg !== undefined
        && field.type !== 'multi-select'
        && field.type !== 'checkbox'
        && field.type !== 'json')
      .map(field => ({
        key: field.key,
        arg: field.arg!,
        ...(field.tools === undefined ? {} : { tools: field.tools }),
      }))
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
