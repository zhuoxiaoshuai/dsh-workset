/**
 * 决策提示的落地位置只有系统提示词段：
 * 工具描述在调用开始时就被捕获，页面改不动；能改的只有动态提示词文本。
 *
 * 代价是文本变化会改变请求前缀、使 prompt 缓存失效，所以：
 * - 只在确认后写一次（执行中不逐轮改写）；
 * - order 靠后，避免压过部署 persona 与工具说明。
 */
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import { LOCAL_ENVIRONMENT_ID, type WorksetPlanData } from './types.ts'

export const PROMPT_SECTION_NAME = 'plugin:workset'
export const PROMPT_SECTION_ORDER = 190

function environmentLabel(plan: WorksetPlanData): string {
  const name = plan.environment.displayName
  return name === undefined ? plan.environment.id : `${name}（${plan.environment.id}）`
}

/** Deterministic text: same plan value renders the same string. */
export function renderPlanPrompt(plan: WorksetPlanData): string {
  const lines = [
    `本会话已确认「工作集」方案（修订 ${plan.revision}）。下列范围由用户确认，执行时不要越过：`,
    `- 环境：${environmentLabel(plan)}${plan.environment.id === LOCAL_ENVIRONMENT_ID ? '（本机）' : ''}`,
  ]
  const readOnly = plan.entries
    .filter(entry => entry.readOnly === true)
    .map(entry => entry.instance === undefined ? entry.plugin : `${entry.plugin}/${entry.instance.id}`)
  if (readOnly.length > 0) lines.push(`- 只读：${readOnly.join('、')}`)
  const hints = plan.entries.filter(entry => entry.hint !== undefined)
  if (hints.length > 0) {
    lines.push('决策提示（用户原话，仅在本任务内有效）：')
    for (const entry of hints) lines.push(`- ${entry.plugin}：${entry.hint}`)
  }
  lines.push('超出上述范围的调用会在执行前被拦下，并带上 ENV_MISMATCH / INSTANCE_MISMATCH / INSTANCE_UNKNOWN 之一。需要改范围时，请让用户回到工作集重新确认，不要自行换环境或换实例。')
  return lines.join('\n')
}

export function createPromptSection(planOf: (sessionId: string) => WorksetPlanData | undefined): PromptSection {
  return {
    name: PROMPT_SECTION_NAME,
    order: PROMPT_SECTION_ORDER,
    text: (context) => {
      const session = context.session
      if (session === undefined) return ''
      const plan = planOf(String(session.id))
      return plan === undefined ? '' : renderPlanPrompt(plan)
    },
    retirement: '工作集方案已取消，此前的环境与实例约束不再生效。',
  }
}
