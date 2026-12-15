/**
 * 决策提示的落地位置只有系统提示词段：
 * 工具描述在调用开始时就被捕获，页面改不动；能改的只有动态提示词文本。
 *
 * 代价是文本变化会改变请求前缀、使 prompt 缓存失效，所以：
 * - 只在确认后写一次（执行中不逐轮改写）；
 * - order 靠后，避免压过部署 persona 与工具说明。
 */
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import { flattenFieldOptions, staticFieldOptions, type WorksetFieldDeclaration, type WorksetFieldOption } from './entries.ts'
import { LOCAL_ENVIRONMENT_ID, type WorksetPlanData, type WorksetPlanFieldValue } from './types.ts'

export const PROMPT_SECTION_NAME = 'plugin:workset'
export const PROMPT_SECTION_ORDER = 190

function environmentLabel(plan: WorksetPlanData): string {
  const name = plan.environment.displayName
  return name === undefined ? plan.environment.id : `${name}（${plan.environment.id}）`
}

/** 提示词里树形字段最多列几项。注意：这只影响展示，工具参数里的数组始终完整。 */
const TREE_PROMPT_LIMIT = 20

function fieldText(value: WorksetPlanFieldValue, field?: WorksetFieldDeclaration, options?: readonly WorksetFieldOption[]): string {
  if (Array.isArray(value)) {
    // 树形多选按「库/表」路径输出，模型才能把叶子挂回所属分支。
    // 动态字段用最近一次查询快照；没有快照时退回原始 value。
    if (field?.type === 'tree-multi-select') {
      const paths = new Map(flattenFieldOptions(options ?? staticFieldOptions(field)).map(option => [option.value, option.path.join('/')]))
      const shown = value.slice(0, TREE_PROMPT_LIMIT).map(item => paths.get(item) ?? item).join('、')
      return value.length > TREE_PROMPT_LIMIT
        ? `${shown}…（共 ${value.length} 项，此处只列前 ${TREE_PROMPT_LIMIT} 项）`
        : shown
    }
    return value.join('、')
  }
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (field?.type === 'tree-select' && typeof value === 'string') {
    // 单选树按「库/表」路径输出；动态字段用最近一次查询快照，查不到就退回原始 value。
    const paths = new Map(flattenFieldOptions(options ?? staticFieldOptions(field)).map(option => [option.value, option.path.join('/')]))
    return paths.get(value) ?? value
  }
  return String(value)
}

/** Deterministic text: same plan value renders the same string. */
export function renderPlanPrompt(
  plan: WorksetPlanData,
  fieldsOf: (plugin: string) => readonly WorksetFieldDeclaration[] = () => [],
  optionsOf: (plugin: string, key: string) => readonly WorksetFieldOption[] | undefined = () => undefined,
): string {
  const lines = [
    `本会话已确认「工作集」方案（修订 ${plan.revision}）。下列范围由用户确认，执行时不要越过：`,
    `- 环境：${environmentLabel(plan)}${plan.environment.id === LOCAL_ENVIRONMENT_ID ? '（本机）' : ''}`,
  ]
  const parameterLines: string[] = []
  for (const entry of plan.entries) {
    if (entry.fields === undefined) continue
    const declared = fieldsOf(entry.plugin)
    const keys = declared.length > 0
      ? declared.filter(field => field.expose !== 'none').map(field => field.key)
      : Object.keys(entry.fields)
    const parts: string[] = []
    for (const key of keys) {
      const value = entry.fields[key]
      if (value === undefined) continue
      const field = declared.find(item => item.key === key)
      const toolHint = field?.tools === undefined || field.tools.length === 0 ? '' : `（仅 ${field.tools.join('/')}）`
      parts.push(`${field?.label ?? key}=${fieldText(value, field, optionsOf(entry.plugin, key))}${toolHint}`)
    }
    if (parts.length > 0) parameterLines.push(`- ${entry.plugin}：${parts.join('；')}`)
  }
  if (parameterLines.length > 0) {
    lines.push('业务参数（用户已确认，调用时按这些值执行；没有声明的参数保持默认）：')
    lines.push(...parameterLines)
  }
  const hints = plan.entries.filter(entry => entry.hint !== undefined)
  if (hints.length > 0) {
    lines.push('决策提示（用户原话，仅在本任务内有效）：')
    for (const entry of hints) lines.push(`- ${entry.plugin}：${entry.hint}`)
  }
  const text = lines.join('\n')
  return text.length > 2400 ? `${text.slice(0, 2400)}…` : text
}

export function createPromptSection(
  planOf: (sessionId: string) => WorksetPlanData | undefined,
  fieldsOf: (plugin: string) => readonly WorksetFieldDeclaration[] = () => [],
  optionsOf: (plugin: string, key: string) => readonly WorksetFieldOption[] | undefined = () => undefined,
): PromptSection {
  return {
    name: PROMPT_SECTION_NAME,
    order: PROMPT_SECTION_ORDER,
    text: (context) => {
      const session = context.session
      if (session === undefined) return ''
      const plan = planOf(String(session.id))
      return plan === undefined ? '' : renderPlanPrompt(plan, fieldsOf, optionsOf)
    },
    retirement: '工作集方案已取消，此前的环境与业务参数约束不再生效。',
  }
}
