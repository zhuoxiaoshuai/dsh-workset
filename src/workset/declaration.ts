/**
 * 工具声明的只读投影：从 JSON Schema 的 properties/required 收敛成参数表。
 *
 * 这里只保留展示需要的字段；不复制 schema 的嵌套结构，也不把默认值当事实——
 * 默认值只是注册声明的一部分，调用时到底传了什么仍以 `tool/call` 为准。
 */

export interface ToolParam {
  readonly name: string
  readonly type: string
  readonly required: boolean
  readonly description?: string
  /** JSON Schema 的 default；只用于详情里提示“未传时注册默认值”。 */
  readonly default?: unknown
  /** JSON Schema 的 enum；只用于详情里提示可选值。 */
  readonly enum?: readonly unknown[]
}

export interface ToolDeclaration {
  readonly description: string
  readonly params: readonly ToolParam[]
}

/** 声明体积上限：`/round` 与详情接口都不能因为一个大 schema 撑爆响应。 */
export const CAP_DECLARATION_PARAMS = 64
export const CAP_DECLARATION_DESCRIPTION = 2048
export const CAP_PARAM_DESCRIPTION = 512

function clipText(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}

/** 收敛声明体积；只保留展示需要的文本，不把整段 JSON Schema 回传。 */
export function capDeclaration(declaration: ToolDeclaration): ToolDeclaration {
  return {
    description: clipText(declaration.description, CAP_DECLARATION_DESCRIPTION),
    params: declaration.params.slice(0, CAP_DECLARATION_PARAMS).map(param => ({
      ...param,
      ...(param.description === undefined ? {} : { description: clipText(param.description, CAP_PARAM_DESCRIPTION) }),
    })),
  }
}

/** 调用时点声明的来源：请求头 / 动态增补 / 已移除 / 当前注册表 / 缺失。 */
export type ToolDeclarationSource = 'header' | 'addition' | 'removed' | 'registry' | 'missing'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 把工具定义收敛成只读声明（参数表来自 JSON Schema 的 properties/required）。 */
export function declarationFrom(definition: { description?: unknown; parameters?: unknown } | undefined): ToolDeclaration | undefined {
  if (definition === undefined) return undefined
  const description = typeof definition.description === 'string' ? definition.description : ''
  const parameters = definition.parameters
  const params: ToolParam[] = []
  if (isObject(parameters)) {
    const properties = isObject(parameters.properties) ? parameters.properties : {}
    const requiredRaw = Array.isArray(parameters.required) ? parameters.required : []
    for (const [name, schema] of Object.entries(properties)) {
      const record = isObject(schema) ? schema : {}
      const type = typeof record.type === 'string'
        ? record.type
        : (isObject(record.items) ? 'array' : 'unknown')
      params.push({
        name,
        type,
        required: requiredRaw.includes(name),
        ...(typeof record.description === 'string' ? { description: record.description } : {}),
        ...(record.default === undefined ? {} : { default: record.default }),
        ...(Array.isArray(record.enum) ? { enum: record.enum } : {}),
      })
    }
  }
  if (description === '' && params.length === 0) return undefined
  return { description, params }
}
