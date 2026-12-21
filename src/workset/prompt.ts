/**
 * 决策提示的落地位置只有系统提示词段：
 * 工具描述在调用开始时就被捕获，页面改不动；能改的只有动态提示词文本。
 *
 * 代价是文本变化会改变请求前缀、使 prompt 缓存失效，所以：
 * - 只在确认后写一次（执行中不逐轮改写）；
 * - order 靠后，避免压过部署 persona 与工具说明。
 */
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import { indexFieldOptions, promptPathOfNode, staticFieldOptions, type WorksetFieldDeclaration, type WorksetFieldOption } from './entries.ts'
import { LOCAL_ENVIRONMENT_ID, type WorksetPlanData, type WorksetPlanFieldValue } from './types.ts'

export const PROMPT_SECTION_NAME = 'plugin:workset'
export const PROMPT_SECTION_ORDER = 190

export const GUIDE_SECTION_NAME = 'plugin:workset/guide'
export const GUIDE_SECTION_ORDER = 189

/**
 * 常驻薄提示词：只在确认后才出现的 `plugin:workset` 无法覆盖未确认方案的会话，
 * 所以单独放一段固定短文；不描述界面细节，只说明方案是参考建议，并提醒模型不要猜参数。
 */
export function createGuideSection(): PromptSection {
  return {
    name: GUIDE_SECTION_NAME,
    order: GUIDE_SECTION_ORDER,
    text: () => [
      '工作集：用户确认的方案会以「工作集」段出现在提示里，内容是用户选择的插件、环境、业务参数与决策提示，作为执行时的建议参考。',
      '尚未确认方案时直接按任务需要发起工具调用即可，不要自行编造连接参数、地址或凭证，也不要反复在正文追问用户环境。',
    ].join(''),
  }
}

function environmentLabel(plan: WorksetPlanData): string {
  const name = plan.environment.displayName
  return name === undefined ? plan.environment.id : `${name}（${plan.environment.id}）`
}

/** 提示词里树形字段最多列几项。注意：这只影响展示，工具参数里的数组始终完整。 */
const TREE_PROMPT_LIMIT = 20

function fieldText(value: WorksetPlanFieldValue, field?: WorksetFieldDeclaration, options?: readonly WorksetFieldOption[]): string {
  if (Array.isArray(value)) {
    // 树形多选按「上级目录/当前节点」路径输出，模型才能把叶子挂回所属分支。
    // 动态字段用最近一次查询快照；没有快照时退回原始 value。
    // 路径名称优先用插件提供的 promptLabel；分组 label 里的数字可能只是目录计数，
    // 所以额外标出「已选 N 项」，避免模型把目录文案当成选中数量。
    if (field?.type === 'tree-multi-select') {
      const index = indexFieldOptions(options ?? staticFieldOptions(field))
      const paths = new Map(index.list.map(node => [node.value, promptPathOfNode(index, node.value).join('/')]))
      const shown = value.slice(0, TREE_PROMPT_LIMIT).map(item => paths.get(item) ?? item).join('、')
      return value.length > TREE_PROMPT_LIMIT
        ? `${shown}…（已选 ${value.length} 项，此处只列前 ${TREE_PROMPT_LIMIT} 项）`
        : `${shown}（已选 ${value.length} 项）`
    }
    return value.join('、')
  }
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (field?.type === 'tree-select' && typeof value === 'string') {
    // 单选树按「库/表」路径输出；动态字段用最近一次查询快照，查不到就退回原始 value。
    const index = indexFieldOptions(options ?? staticFieldOptions(field))
    const paths = new Map(index.list.map(node => [node.value, promptPathOfNode(index, node.value).join('/')]))
    return paths.get(value) ?? value
  }
  return String(value)
}

/** 方案提示词上限：超限时按优先级整行丢弃，不切半句。 */
export const PLAN_PROMPT_LIMIT = 2400

/** 有内容被丢弃时的尾注；count 是丢弃的行数。 */
export function planPromptTruncationNote(count: number): string {
  return `- （另有 ${count} 项已确认内容未列出）`
}

/** Deterministic text: same plan value renders the same string. */
export function renderPlanPrompt(
  plan: WorksetPlanData,
  fieldsOf: (plugin: string) => readonly WorksetFieldDeclaration[] = () => [],
  optionsOf: (plugin: string, key: string) => readonly WorksetFieldOption[] | undefined = () => undefined,
): string {
  const head = [
    `本会话已确认「工作集」方案（修订 ${plan.revision}）。以下是用户在工作集里的选择，供执行参考：`,
    `- 环境：${environmentLabel(plan)}${plan.environment.id === LOCAL_ENVIRONMENT_ID ? '（本机）' : ''}`,
  ]
  const paramTitle = '业务参数（用户已确认的值，供参考）：'
  const hintTitle = '决策提示（用户原话，仅在本任务内有效）：'
  const fieldLines: string[] = []
  for (const entry of plan.entries) {
    if (entry.fields === undefined) continue
    const declared = fieldsOf(entry.plugin)
    const keys = declared.length > 0
      ? declared.filter(field => field.expose !== 'none').map(field => field.key)
      : Object.keys(entry.fields)
    const fieldParts: string[] = []
    for (const key of keys) {
      const value = entry.fields[key]
      if (value === undefined) continue
      const field = declared.find(item => item.key === key)
      const toolHint = field?.tools === undefined || field.tools.length === 0 ? '' : `（仅 ${field.tools.join('/')}）`
      const part = `${field?.label ?? key}=${fieldText(value, field, optionsOf(entry.plugin, key))}${toolHint}`
      fieldParts.push(part)
    }
    if (fieldParts.length > 0) fieldLines.push(`- ${entry.plugin}：${fieldParts.join('；')}`)
  }
  const hints = plan.entries.filter(entry => entry.hint !== undefined)
  const hintLines = hints.map(entry => `- ${entry.plugin}：${entry.hint}`)

  const kept = { fields: [...fieldLines], hints: [...hintLines] }
  const compose = (): string => {
    const lines = [...head]
    if (kept.fields.length > 0) lines.push(paramTitle, ...kept.fields)
    if (kept.hints.length > 0) lines.push(hintTitle, ...kept.hints)
    return lines.join('\n')
  }
  let dropped = 0
  for (;;) {
    const text = compose()
    const withNote = dropped > 0 ? `${text}\n${planPromptTruncationNote(dropped)}` : text
    if (withNote.length <= PLAN_PROMPT_LIMIT) return withNote
    // 丢弃顺序：hint（从后往前）→ 字段行（极端情况才会走到这里）。
    if (kept.hints.length > 0) { kept.hints.pop(); dropped += 1 }
    else if (kept.fields.length > 0) { kept.fields.pop(); dropped += 1 }
    else return text
  }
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
    retirement: '工作集方案已归档，相关提示不再提供。',
  }
}
