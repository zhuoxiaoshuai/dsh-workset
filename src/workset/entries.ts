/**
 * 选项提供方（可选接缝）。
 *
 * 设计：每个插件可选注册一条，声明它贡献哪些工具、有哪些业务字段。
 * 工作集不预设「目标/实例」这类维度——需要选连接、选库，插件就用字段表达。
 * 未注册的插件不出现在目录里，功能照常；注册随插件卸载注销。
 */

/** 字段值的 JSON 形状：业务参数只允许标量或字符串数组，禁止对象/二进制。 */
export type WorksetFieldValue = string | number | boolean | readonly string[]

/** 与 dsh-plugin-kit 的 WorksetFieldType 同构；新增类型两边一起改。 */
export type WorksetFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'switch'
  | 'select'
  | 'multi-select'
  | 'tree-multi-select'
  /** 单选树：只能选叶子，父节点只展开。 */
  | 'tree-select'
  | 'radio'
  | 'checkbox'
  | 'json'

/** 字符串数组类字段：声明了 arg 时默认按子集核对（subset）。 */
export function isStringArrayFieldType(type: WorksetFieldType): boolean {
  return type === 'multi-select' || type === 'tree-multi-select' || type === 'checkbox'
}

/** arg 的核对语义：exact 全等；subset 实际传参必须是方案值的子集。 */
export type WorksetArgMatch = 'exact' | 'subset'

/** 一组字段的排版描述；只影响界面，不影响取值。 */
export interface WorksetFieldGroup {
  readonly key: string
  /** 组标题；缺省只留间距，不画标题。 */
  readonly label?: string
  readonly description?: string
  readonly order?: number
  /** 组内单列或两列。 */
  readonly columns?: 1 | 2
  readonly collapsible?: boolean
}

/**
 * 插件交给工作集的树节点。
 * label 可省（缺省回退 value）；children 可省；层级与节点数不设业务上限。
 */
export interface WorksetFieldOption {
  /** 真正写进方案的值；同一字段内全树唯一。 */
  readonly value: string
  readonly label?: string
  /** 提示词路径里代替 label 的名称；空串表示该层不上送。不填时用 label。 */
  readonly promptLabel?: string
  readonly children?: readonly WorksetFieldOption[]
  /** false 表示纯分组：自己不进值，只承载子项。缺省 true。 */
  readonly selectable?: boolean
  /** 只展示不可勾；值仍然合法。缺省 false。 */
  readonly disabled?: boolean
}

/** 归一化后的节点：label 必填、带父指针与前序位置，供索引/收敛/提示词共用。 */
export interface WorksetOptionNode {
  readonly value: string
  readonly label: string
  /** 插件提供的提示词专用名称；未提供时提示词仍用 label。 */
  readonly promptLabel?: string
  readonly parentId: string | null
  readonly depth: number
  readonly children: readonly string[]
  readonly selectable: boolean
  readonly disabled: boolean
}

/** 一棵树的前序索引：list 是前序数组（父一定在子之前），byId 用于回查。 */
export interface OptionIndex {
  readonly list: readonly WorksetOptionNode[]
  readonly byId: ReadonlyMap<string, WorksetOptionNode>
}

/** 展开后的选项：path 是从顶层到本项的标签链，用于提示词与读屏名。 */
export interface FlatFieldOption {
  readonly value: string
  readonly label: string
  readonly path: readonly string[]
}

/** 现查选项时的上下文：哪个插件、哪个字段。需要连接范围就由插件从自己的字段值里取。 */
export interface WorksetFieldOptionContext {
  readonly plugin: string
  readonly field: string
}

/** 选项来源：静态数组，或插件提供的实时读取函数（可异步，带上下文）。 */
export type WorksetFieldOptionSource =
  | readonly WorksetFieldOption[]
  | ((context: WorksetFieldOptionContext) => readonly WorksetFieldOption[] | Promise<readonly WorksetFieldOption[]>)

/** 动态选项快照的有效期；超过后确认校验按「未知」处理，不误杀新值。 */
const OPTION_SNAPSHOT_TTL_MS = 5 * 60_000

/** 快照最多留几份（插件 + 字段 各一份）；超出按最旧写入淘汰。 */
const OPTION_SNAPSHOT_MAX_ENTRIES = 8
/** 快照总字节预算，避免大树的快照把进程内存吃满。 */
const OPTION_SNAPSHOT_MAX_BYTES = 8 * 1024 * 1024

/** 选项快照的粗略字节数；只用来卡预算，不要求精确。 */
function optionBytes(options: readonly WorksetFieldOption[]): number {
  let total = 0
  for (const node of indexFieldOptions(options).list) {
    total += node.value.length + node.label.length + (node.promptLabel?.length ?? 0) + 16
  }
  return total
}

/** 选项快照按「插件 + 字段」隔离。 */
function snapshotKey(plugin: string, key: string): string {
  return `${plugin}\u0000${key}`
}

/**
 * 选项读取超时。大树一次查全量本来就慢，3 秒会把正常查询打成 502，
 * 所以放到 10 秒；插件确实慢到这一步，应该自己收敛数据而不是靠超时兜底。
 */
export const FIELD_OPTIONS_TIMEOUT_MS = 10_000

export interface WorksetFieldDeclaration {
  /** 方案里的稳定键；同一插件内唯一。 */
  readonly key: string
  readonly label: string
  readonly type: WorksetFieldType
  readonly description?: string
  readonly placeholder?: string
  readonly options?: WorksetFieldOptionSource
  /** 目录序列化标记：选项由插件实时提供，客户端刷新时向宿主现查。 */
  readonly dynamicOptions?: true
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
  /**
   * arg 的核对语义：标量缺省 exact；字符串数组类型（multi-select / tree-multi-select / checkbox）
   * 缺省 subset（实际传参必须是方案值的子集），显式写 exact 则按集合全等。json 字段不参与核对。
   */
  readonly argMatch?: WorksetArgMatch
  /** 为 true 时，调用没带该参数（数组字段含传空数组）报 PARAM_MISSING；缺省 false 不拦。 */
  readonly argRequired?: boolean
  /** 该字段只对这些工具生效；缺省表示插件全部工具。 */
  readonly tools?: readonly string[]
  /** prompt 表示进入提示词；none 表示只留在方案里。 */
  readonly expose?: 'prompt' | 'none'
  /** 归到哪个组（groups[].key）；不写就排在所有组之后平铺。 */
  readonly group?: string
}

/** guard 用的参数核对描述：已解析出 match 与 required 的最终值。 */
export interface WorksetArgCheck {
  readonly key: string
  readonly arg: string
  readonly match: WorksetArgMatch
  readonly required: boolean
  readonly tools?: readonly string[]
}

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
  /**
   * 本插件只在需要外部环境/连接时才有意义：即使调用没有携带非本机 host/environment，
   * 工作集也会在首次调用前请用户确认环境（如数据库、接口调试类插件）。
   */
  readonly needsEnvironment?: boolean
  /** 字段分组（只影响排版）：字段用 group 引用，没引用的字段排在所有组之后。 */
  readonly groups?: readonly WorksetFieldGroup[]
  /** 插件自定义的业务字段；工作集只按声明渲染，不写死任何插件。 */
  readonly fields?: readonly WorksetFieldDeclaration[]
  /** 目录里做一次可用性判断；不注册视为可用。 */
  validate?(id: string): { ok: boolean; reason?: string }
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`workset entry ${field} must be a non-empty string`)
  return value.trim()
}

const FIELD_TYPES: readonly WorksetFieldType[] = [
  'text', 'textarea', 'number', 'switch', 'select', 'multi-select', 'tree-multi-select', 'tree-select', 'radio', 'checkbox', 'json',
]

/**
 * 选项树体积预算（按 value + label 长度估算，约对应序列化后 2MB）。
 * 超了明确报错，绝不静默截断——插件侧需要自己收敛。
 */
export const MAX_OPTION_BYTES = 2 * 1024 * 1024
/** 节点数兜底：防止极短 value 绕过体积检查。 */
export const MAX_OPTION_NODES = 100_000

/** 树结构或树语义非法（重复 value、环、超预算、tree-select 默认值不可选）。整批拒绝，不做部分保留。 */
export class OptionTreeError extends Error {}

/** 单一字段默认值/输入值的类型收敛；不合法返回 undefined（不抛出，脏字段只丢自己）。 */
export function normalizeFieldValue(type: WorksetFieldType, value: unknown): WorksetFieldValue | undefined {
  switch (type) {
    case 'switch':
      return typeof value === 'boolean' ? value : undefined
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined
    case 'multi-select':
    case 'tree-multi-select':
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
    case 'tree-select':
    case 'radio':
      return typeof value === 'string' ? value : undefined
  }
}

/**
 * 读一棵树并归一化：**迭代**实现，深树不会爆栈。
 * 同一批数据里 value 必须唯一、不能有环（含对象自引用）、不能超体积/节点预算；
 * 任何一条不满足就整批拒绝——不做「丢掉脏节点继续跑」的半吊子处理。
 */
export function readOptionTree(raw: unknown): readonly WorksetOptionNode[] {
  if (!Array.isArray(raw)) throw new OptionTreeError('选项必须是数组。')
  interface Frame { readonly item: unknown; readonly parentId: string | null; readonly depth: number }
  const stack: Frame[] = []
  for (let index = raw.length - 1; index >= 0; index -= 1) {
    stack.push({ item: raw[index], parentId: null, depth: 0 })
  }
  const records: WorksetOptionNode[] = []
  const childrenOf = new Map<string, string[]>()
  const seen = new Set<string>()
  const seenObjects = new WeakSet<object>()
  let bytes = 0
  while (stack.length > 0) {
    const frame = stack.pop() as Frame
    const item = frame.item
    let value: string
    let label: string
    let promptLabel: string | undefined
    let selectable = true
    let disabled = false
    let kids: readonly unknown[] = []
    if (typeof item === 'string' || typeof item === 'number') {
      value = String(item).trim()
      label = value
    } else if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
      // 同一个对象再次出现只可能是自引用或共享子树，两种都拒绝。
      if (seenObjects.has(item)) throw new OptionTreeError('选项里存在循环引用或重复引用。')
      seenObjects.add(item)
      const record = item as Record<string, unknown>
      if (typeof record.value !== 'string' && typeof record.value !== 'number') {
        throw new OptionTreeError('选项节点缺少 value。')
      }
      value = String(record.value).trim()
      const rawLabel = record.label
      label = typeof rawLabel === 'string' && rawLabel.trim() ? rawLabel.trim() : value
      if (typeof record.promptLabel === 'string') promptLabel = record.promptLabel.trim()
      selectable = record.selectable !== false
      disabled = record.disabled === true
      if (Array.isArray(record.children)) kids = record.children
    } else {
      throw new OptionTreeError('选项节点必须是字符串或对象。')
    }
    if (value.length === 0) throw new OptionTreeError('选项节点的 value 不能为空。')
    if (seen.has(value)) throw new OptionTreeError(`选项 value 重复：${value}`)
    seen.add(value)
    if (records.length >= MAX_OPTION_NODES) {
      throw new OptionTreeError(`选项节点超过 ${MAX_OPTION_NODES} 个，请插件侧收敛。`)
    }
    bytes += value.length + label.length + (promptLabel?.length ?? 0) + 16
    if (bytes > MAX_OPTION_BYTES) {
      throw new OptionTreeError(`选项体积超过 ${Math.round(MAX_OPTION_BYTES / 1024 / 1024)}MB，请插件侧收敛后再提供。`)
    }
    records.push({
      value,
      label,
      ...(promptLabel === undefined ? {} : { promptLabel }),
      parentId: frame.parentId,
      depth: frame.depth,
      children: [],
      selectable,
      disabled,
    })
    if (frame.parentId !== null) {
      const siblings = childrenOf.get(frame.parentId)
      if (siblings === undefined) childrenOf.set(frame.parentId, [value])
      else siblings.push(value)
    }
    for (let index = kids.length - 1; index >= 0; index -= 1) {
      stack.push({ item: kids[index], parentId: value, depth: frame.depth + 1 })
    }
  }
  return records.map(node => ({ ...node, children: childrenOf.get(node.value) ?? [] }))
}

/** 建索引：list 保持前序（父在子前），byId 用于 O(1) 回查。 */
export function indexFieldOptions(options: readonly WorksetFieldOption[] | undefined): OptionIndex {
  const list = options === undefined || options.length === 0 ? [] : readOptionTree(options)
  return { list, byId: new Map(list.map(node => [node.value, node])) }
}

/** 可选节点：节点存在且未被标记不可选。树里任何一层都可选，不再限定叶子。 */
export function isSelectableNode(index: OptionIndex, value: string): boolean {
  const node = index.byId.get(value)
  return node !== undefined && node.selectable !== false
}

/** 从任意节点往上拼标签链；缩进/提示词/悬停提示都用它。 */
export function pathOfNode(index: OptionIndex, value: string): readonly string[] {
  const out: string[] = []
  let cursor = index.byId.get(value)
  let guard = 0
  while (cursor !== undefined && guard <= index.list.length) {
    out.unshift(cursor.label)
    cursor = cursor.parentId === null ? undefined : index.byId.get(cursor.parentId)
    guard += 1
  }
  return out
}

/**
 * 提示词上送的树节点路径：从顶层祖先拼到当前节点。
 * 每层优先用插件推过来的 `promptLabel`，没给就回退 `label`；
 * `promptLabel: ""` 表示该层不上送（例如只为了排版而存在的分组）。
 * 整条路径都被空串消掉时兜底用当前节点 label，避免上送空值。
 */
export function promptPathOfNode(index: OptionIndex, value: string): readonly string[] {
  const node = index.byId.get(value)
  if (node === undefined) return []
  const out: string[] = []
  let cursor: WorksetOptionNode | undefined = node
  let guard = 0
  while (cursor !== undefined && guard <= index.list.length) {
    const name = cursor.promptLabel !== undefined ? cursor.promptLabel : cursor.label
    if (name !== '') out.unshift(name)
    cursor = cursor.parentId === null ? undefined : index.byId.get(cursor.parentId)
    guard += 1
  }
  return out.length > 0 ? out : [node.label]
}

/**
 * 分组节点下最靠上的可选节点：选中其中一个即可覆盖它自己的整棵子树。
 * 分组自己不进值，所以整组勾选时用这些节点来落地；空分组返回空数组。
 */
export function selectableRootsUnder(index: OptionIndex, node: WorksetOptionNode): readonly string[] {
  const out: string[] = []
  const stack: string[] = []
  for (let cursor = node.children.length - 1; cursor >= 0; cursor -= 1) stack.push(node.children[cursor] as string)
  while (stack.length > 0) {
    const value = stack.pop() as string
    const child = index.byId.get(value)
    if (child === undefined) continue
    if (child.selectable !== false) {
      out.push(value)
      continue
    }
    for (let cursor = child.children.length - 1; cursor >= 0; cursor -= 1) stack.push(child.children[cursor] as string)
  }
  return out
}

/**
 * 勾选态只看「显式勾了谁」，不做任何收敛：
 * checked —— 自己在值里，或某个祖先在值里（子项显示跟随祖先，但值里不含它）；
 *            非可选分组在组内全部可选后代都被覆盖时也算 checked（整组勾上）。
 * partial —— 自己没被勾住，但子树里有显式勾选的项（父项显示半选）。
 *
 * 值的语义就是用户点过的节点集合：父项在值里不影响子项自己进值或退值。
 */
export function treeSelectionOf(index: OptionIndex, selected: ReadonlySet<string>): {
  readonly checked: ReadonlySet<string>
  readonly partial: ReadonlySet<string>
} {
  const checked = new Set<string>()
  for (const node of index.list) {
    const inherited = node.parentId !== null && checked.has(node.parentId)
    if (inherited || selected.has(node.value)) checked.add(node.value)
  }
  // 自底向上判断分组是否整组勾满：组内每个有可选节点的分支都必须被覆盖。
  const branchCovered = new Map<string, boolean>()
  const hasSelectable = new Map<string, boolean>()
  for (let cursor = index.list.length - 1; cursor >= 0; cursor -= 1) {
    const node = index.list[cursor] as WorksetOptionNode
    if (node.selectable !== false) {
      hasSelectable.set(node.value, true)
      branchCovered.set(node.value, checked.has(node.value))
      continue
    }
    let any = false
    let all = true
    for (const childValue of node.children) {
      if (hasSelectable.get(childValue) !== true) continue
      any = true
      if (branchCovered.get(childValue) !== true) all = false
    }
    hasSelectable.set(node.value, any)
    const covered = checked.has(node.value) || (any && all)
    branchCovered.set(node.value, covered)
    if (covered) checked.add(node.value)
  }
  const partial = new Set<string>()
  for (let cursor = index.list.length - 1; cursor >= 0; cursor -= 1) {
    const node = index.list[cursor] as WorksetOptionNode
    if (checked.has(node.value)) continue
    if (node.children.some(child => checked.has(child) || partial.has(child))) partial.add(node.value)
  }
  return { checked, partial }
}

/** 展开选项树（含分支节点）；提示词、读屏名与确认校验共用。 */
export function flattenFieldOptions(options: readonly WorksetFieldOption[] | undefined): readonly FlatFieldOption[] {
  const index = indexFieldOptions(options)
  return index.list.map(node => ({
    value: node.value,
    label: node.label,
    path: pathOfNode(index, node.value),
  }))
}

/** 静态选项；动态字段（provider）没有快照，返回 undefined。 */
export function staticFieldOptions(field: WorksetFieldDeclaration): readonly WorksetFieldOption[] | undefined {
  return Array.isArray(field.options) ? field.options : undefined
}

/** 字段选项是否由插件实时提供（服务端函数，或目录序列化后的标记）。 */
export function isDynamicField(field: WorksetFieldDeclaration): boolean {
  return typeof field.options === 'function' || field.dynamicOptions === true
}

/** 字段允许的选项值集合；树形字段取整棵树。 */
function optionValuesOf(options: readonly WorksetFieldOption[] | undefined, tree: boolean): ReadonlySet<string> {
  return new Set(tree
    ? indexFieldOptions(options).byId.keys()
    : (options ?? []).map(option => option.value))
}

/** 归一化后的节点再折回嵌套结构（翻错了方向也无所谓，索引是唯一事实来源）。 */
function nestOptionTree(nodes: readonly WorksetOptionNode[]): readonly WorksetFieldOption[] {
  interface Mutable { value: string; label: string; promptLabel?: string; selectable?: boolean; disabled?: boolean; children?: WorksetFieldOption[] }
  const byValue = new Map<string, Mutable>()
  const roots: WorksetFieldOption[] = []
  for (const node of nodes) {
    const item: Mutable = {
      value: node.value,
      label: node.label,
      ...(node.promptLabel === undefined ? {} : { promptLabel: node.promptLabel }),
      ...(node.selectable ? {} : { selectable: false }),
      ...(node.disabled ? { disabled: true } : {}),
    }
    byValue.set(node.value, item)
    if (node.parentId === null) {
      roots.push(item)
      continue
    }
    const parent = byValue.get(node.parentId)
    if (parent === undefined) continue
    if (parent.children === undefined) parent.children = []
    parent.children.push(item)
  }
  return roots
}

/** 选项树归一化：单层/多层共用同一套唯一性、防环、体积和节点预算。 */
function normalizeOptionList(raw: readonly unknown[]): readonly WorksetFieldOption[] {
  return nestOptionTree(readOptionTree(raw))
}

/**
 * 现查一个动态字段的选项。provider 抛错、超时或返回非数组都会抛出，
 * 由路由转成可读错误，不影响其它字段。
 */
export async function resolveFieldOptions(
  field: WorksetFieldDeclaration,
  init: { readonly timeoutMs?: number; readonly context?: WorksetFieldOptionContext } = {},
): Promise<readonly WorksetFieldOption[]> {
  const source = field.options
  if (typeof source !== 'function') return staticFieldOptions(field) ?? []
  const timeoutMs = init.timeoutMs ?? FIELD_OPTIONS_TIMEOUT_MS
  const context = init.context ?? { plugin: '', field: field.key }
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`读取选项超时（${timeoutMs}ms）。`)), timeoutMs)
  })
  try {
    const raw = await Promise.race([Promise.resolve().then(() => source(context)), timeout])
    if (!Array.isArray(raw)) throw new TypeError('选项提供方必须返回数组。')
    return normalizeOptionList(raw)
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function normalizeField(field: WorksetFieldDeclaration): WorksetFieldDeclaration {
  if (typeof field !== 'object' || field === null) throw new TypeError('workset field must be an object')
  const key = requiredText(field.key, 'field.key')
  const label = requiredText(field.label, 'field.label')
  if (!FIELD_TYPES.includes(field.type)) throw new TypeError(`workset field ${key} type is not supported`)
  const type = field.type
  const source = field.options
  let options: WorksetFieldOptionSource | undefined
  if (typeof source === 'function') {
    // 实时字段目前只开放给树形控件；其它控件需要先把异步选项接进渲染层。
    if (type !== 'tree-multi-select' && type !== 'tree-select') {
      throw new TypeError(`workset field ${key} only supports dynamic options for tree fields`)
    }
    options = source
  } else if (Array.isArray(source)) {
    options = normalizeOptionList(source)
  }
  if ((type === 'select' || type === 'multi-select' || type === 'tree-multi-select' || type === 'tree-select' || type === 'radio' || type === 'checkbox')
    && (options === undefined || (Array.isArray(options) && options.length === 0))) {
    throw new TypeError(`workset field ${key} needs options`)
  }
  const defaultValue = field.default === undefined ? undefined : normalizeFieldValue(type, field.default)
  if (field.default !== undefined && defaultValue === undefined) throw new TypeError(`workset field ${key} default is invalid`)
  if (defaultValue !== undefined && (type === 'select' || type === 'radio') && options !== undefined && Array.isArray(options)
    && !options.some(option => option.value === defaultValue)) {
    throw new TypeError(`workset field ${key} default is not in options`)
  }
  if (defaultValue !== undefined && type === 'tree-multi-select' && Array.isArray(defaultValue) && Array.isArray(options)) {
    const allowed = optionValuesOf(options, true)
    if (defaultValue.some(item => !allowed.has(item))) throw new TypeError(`workset field ${key} default is not in options`)
  }
  if (defaultValue !== undefined && type === 'tree-select' && Array.isArray(options)) {
    const index = indexFieldOptions(options)
    if (typeof defaultValue === 'string' && !isSelectableNode(index, defaultValue)) {
      throw new OptionTreeError(`workset field ${key} default is not a selectable node`)
    }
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
  const arg = typeof field.arg === 'string' && field.arg.trim() ? field.arg.trim() : undefined
  // json 字段不参与自动核对，不落 argMatch/argRequired；数组字段缺省 subset，显式 exact 才落盘。
  const argMatch: WorksetArgMatch | undefined = arg === undefined || type === 'json'
    ? undefined
    : isStringArrayFieldType(type)
      ? (field.argMatch === 'exact' ? 'exact' : undefined)
      : undefined
  const argRequired = arg !== undefined && type !== 'json' && field.argRequired === true
  return {
    key,
    label,
    type,
    ...(typeof field.description === 'string' && field.description.trim() ? { description: field.description.trim() } : {}),
    ...(typeof field.placeholder === 'string' && field.placeholder.trim() ? { placeholder: field.placeholder.trim() } : {}),
    ...(options === undefined ? {} : { options }),
    ...(typeof options === 'function' ? { dynamicOptions: true as const } : {}),
    ...(defaultValue === undefined ? {} : { default: defaultValue }),
    ...(field.required === true ? { required: true } : {}),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(pattern === undefined ? {} : { pattern }),
    ...(typeof field.section === 'string' && field.section.trim() ? { section: field.section.trim() } : {}),
    ...(typeof field.group === 'string' && field.group.trim() ? { group: field.group.trim() } : {}),
    ...(order === undefined ? {} : { order }),
    ...(span === undefined ? {} : { span }),
    ...(arg === undefined ? {} : { arg }),
    ...(argMatch === undefined ? {} : { argMatch }),
    ...(argRequired ? { argRequired: true as const } : {}),
    ...(tools === undefined || tools.length === 0 ? {} : { tools }),
    ...(field.expose === 'none' ? { expose: 'none' as const } : { expose: 'prompt' as const }),
  }
}

/** 分组只做排版，脏数据一律跳过，不因为一个坏组把整页拦下来。 */
function normalizeGroups(groups: unknown): readonly WorksetFieldGroup[] | undefined {
  if (groups === undefined) return undefined
  if (!Array.isArray(groups)) throw new TypeError('workset groups must be an array')
  const seen = new Set<string>()
  const out: WorksetFieldGroup[] = []
  for (const item of groups) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as Record<string, unknown>
    const key = typeof record.key === 'string' ? record.key.trim() : ''
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push({
      key,
      ...(typeof record.label === 'string' && record.label.trim() ? { label: record.label.trim() } : {}),
      ...(typeof record.description === 'string' && record.description.trim() ? { description: record.description.trim() } : {}),
      ...(typeof record.order === 'number' && Number.isFinite(record.order) ? { order: record.order } : {}),
      ...(record.columns === 1 || record.columns === 2 ? { columns: record.columns } : {}),
      ...(record.collapsible === true ? { collapsible: true } : {}),
    })
  }
  return out.length === 0 ? undefined : out.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

export function normalizeFields(fields: unknown): readonly WorksetFieldDeclaration[] {
  if (fields === undefined) return []
  if (!Array.isArray(fields)) throw new TypeError('workset fields must be an array')
  if (fields.length > 20) throw new TypeError('workset fields exceeds 20')
  const out: WorksetFieldDeclaration[] = []
  for (const field of fields) {
    try {
      out.push(normalizeField(field))
    } catch (error) {
      // 树结构非法（重复 value、环、超预算）必须抛出去：静默丢字段会让插件以为接好了。
      if (error instanceof OptionTreeError) throw error
      /* 其它单个脏字段不影响其余字段 */
    }
  }
  const seen = new Set<string>()
  const filtered = out
    .filter(field => {
      if (seen.has(field.key)) return false
      seen.add(field.key)
      return true
    })
  // 参数名是装配工具参数时的键，同插件内重复会互相覆盖，直接拒。
  const args = new Set<string>()
  for (const field of filtered) {
    if (field.arg === undefined) continue
    if (args.has(field.arg)) throw new TypeError(`workset field arg duplicated: ${field.arg}`)
    args.add(field.arg)
  }
  return filtered
}

/**
 * 把方案里的字段值装配成工具参数：声明了 arg 就用 arg，否则用字段 key。
 * 值原样透传，不做字符串化；空值（null/空串/空数组）不写。
 */
export function buildFieldArgs(
  fields: readonly WorksetFieldDeclaration[],
  values: Readonly<Record<string, WorksetFieldValue>>,
): Readonly<Record<string, WorksetFieldValue>> {
  const out: Record<string, WorksetFieldValue> = {}
  for (const field of fields) {
    const value = values[field.key]
    if (value === undefined) continue
    if ((value as unknown) === null) continue
    if (typeof value === 'string' && value.length === 0) continue
    if (Array.isArray(value) && value.length === 0) continue
    out[field.arg ?? field.key] = value
  }
  return out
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
export function validateFieldValues(
  fields: readonly WorksetFieldDeclaration[],
  input: unknown,
  optionsOf?: (field: WorksetFieldDeclaration) => readonly WorksetFieldOption[] | undefined,
): FieldValuesResult {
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
      if (!staticFieldOptions(field)?.some(option => option.value === value)) {
        issues.push({ code: 'FIELD_OPTION_UNKNOWN', key: field.key, message: `「${field.label}」的选项无效。` })
        continue
      }
    }
    if (field.type === 'multi-select' || field.type === 'checkbox' || field.type === 'tree-multi-select') {
      // 动态字段用最近一次查询快照校验；没有快照或已过期就跳过，避免误杀刚变化的数据。
      const options = isDynamicField(field) ? optionsOf?.(field) : staticFieldOptions(field)
      if (options !== undefined && Array.isArray(value)) {
        const tree = field.type === 'tree-multi-select'
        const allowed = optionValuesOf(options, tree)
        const index = tree ? indexFieldOptions(options) : undefined
        // 分组节点（selectable:false）不能出现在值里：它长得像值，但下游认不出来。
        const invalid = value.some(item => !allowed.has(item)
          || (index !== undefined && index.byId.get(item)?.selectable !== true))
        if (invalid) {
          issues.push({ code: 'FIELD_OPTION_UNKNOWN', key: field.key, message: `「${field.label}」包含无效选项。` })
          continue
        }
      }
    }
    if (field.type === 'tree-select') {
      // 动态字段用最近一次查询快照校验；没有快照或已过期就跳过，避免误杀刚变化的数据。
      const options = isDynamicField(field) ? optionsOf?.(field) : staticFieldOptions(field)
      if (options !== undefined && typeof value === 'string') {
        const index = indexFieldOptions(options)
        const node = index.byId.get(value)
        if (node === undefined) {
          issues.push({ code: 'FIELD_OPTION_UNKNOWN', key: field.key, message: `「${field.label}」的选项无效。` })
          continue
        }
        if (!isSelectableNode(index, value)) {
          issues.push({ code: 'FIELD_INVALID', key: field.key, message: `「${field.label}」选中的节点不可选。` })
          continue
        }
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
  /** 最近一次动态选项快照；确认校验和提示词路径用它，过期即视为未知。 */
  readonly #optionSnapshots = new Map<string, { readonly at: number; readonly options: readonly WorksetFieldOption[]; readonly bytes: number }>()

  rememberOptions(plugin: string, key: string, options: readonly WorksetFieldOption[]): void {
    const mapKey = snapshotKey(plugin, key)
    const bytes = optionBytes(options)
    // 重新写入要排到队尾，否则频繁刷新的字段会被当成最旧的一份淘汰。
    this.#optionSnapshots.delete(mapKey)
    this.#optionSnapshots.set(mapKey, { at: Date.now(), options, bytes })
    const now = Date.now()
    for (const [entryKey, entry] of this.#optionSnapshots) {
      if (now - entry.at > OPTION_SNAPSHOT_TTL_MS) this.#optionSnapshots.delete(entryKey)
    }
    let total = 0
    for (const entry of this.#optionSnapshots.values()) total += entry.bytes
    while (this.#optionSnapshots.size > OPTION_SNAPSHOT_MAX_ENTRIES || total > OPTION_SNAPSHOT_MAX_BYTES) {
      const oldest = this.#optionSnapshots.keys().next()
      if (oldest.done === true) break
      const victim = this.#optionSnapshots.get(oldest.value)
      if (victim !== undefined) total -= victim.bytes
      this.#optionSnapshots.delete(oldest.value)
      // 刚写进来的这一份自己就超预算：删掉它就停，别把队列清空。
      if (oldest.value === mapKey) break
    }
  }

  optionsSnapshot(plugin: string, key: string): readonly WorksetFieldOption[] | undefined {
    const hit = this.#optionSnapshots.get(snapshotKey(plugin, key))
    if (hit === undefined || Date.now() - hit.at > OPTION_SNAPSHOT_TTL_MS) return undefined
    return hit.options
  }

  #clearSnapshots(plugin: string): void {
    const prefix = `${plugin}\u0000`
    for (const key of this.#optionSnapshots.keys()) if (key.startsWith(prefix)) this.#optionSnapshots.delete(key)
  }

  register(declaration: WorksetEntryDeclaration): () => void {
    const plugin = requiredText(declaration?.plugin, 'plugin')
    if (!Array.isArray(declaration.tools) || declaration.tools.some(tool => typeof tool !== 'string' || !tool.trim())) {
      throw new TypeError(`workset entry ${plugin} tools must be tool names`)
    }
    const groups = normalizeGroups(declaration.groups)
    const normalized: WorksetEntryDeclaration = {
      plugin,
      group: requiredText(declaration.group, 'group'),
      ...(typeof declaration.label === 'string' && declaration.label.trim() ? { label: declaration.label.trim() } : {}),
      ...(typeof declaration.category === 'string' && declaration.category.trim() ? { category: declaration.category.trim() } : {}),
      ...(typeof declaration.order === 'number' && Number.isFinite(declaration.order) ? { order: declaration.order } : {}),
      tools: declaration.tools.map(tool => tool.trim()),
      ...(declaration.needsEnvironment === true ? { needsEnvironment: true } : {}),
      ...(groups === undefined ? {} : { groups }),
      fields: normalizeFields(declaration.fields),
      ...(typeof declaration.validate === 'function' ? { validate: declaration.validate } : {}),
    }
    // 同插件重复注册视为刷新（插件重连、字段变化），旧 disposer 不能误删新声明。
    this.#entries.set(plugin, normalized)
    this.#clearSnapshots(plugin)
    return () => {
      if (this.#entries.get(plugin) === normalized) {
        this.#entries.delete(plugin)
        this.#clearSnapshots(plugin)
      }
    }
  }

  list(): readonly WorksetEntryDeclaration[] {
    return [...this.#entries.values()]
  }

  declarationOf(plugin: string): WorksetEntryDeclaration | undefined {
    return this.#entries.get(plugin)
  }

  fieldsOf(plugin: string): readonly WorksetFieldDeclaration[] {
    return this.#entries.get(plugin)?.fields ?? []
  }

  fieldOf(plugin: string, key: string): WorksetFieldDeclaration | undefined {
    return this.fieldsOf(plugin).find(field => field.key === key)
  }

  /** guard 用：声明了 arg 的非 json 字段；数组字段缺省按 subset 核对。 */
  argChecksOf(plugin: string): readonly WorksetArgCheck[] {
    return this.fieldsOf(plugin)
      .filter(field => field.arg !== undefined && field.type !== 'json')
      .map(field => ({
        key: field.key,
        arg: field.arg!,
        match: field.argMatch ?? (isStringArrayFieldType(field.type) ? 'subset' : 'exact'),
        required: field.argRequired === true,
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
