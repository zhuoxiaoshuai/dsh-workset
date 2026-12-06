/**
 * 一致性核对：在 `pre-execute` 与审批之后、工具体之前单调拒绝（`ctx.tools.guard()`）。
 *
 * 三层按强度递减：环境 → 实例 → 未声明。拒绝必须带 `info.code`，
 * 否则视图无法区分"被拦下"和"工具自己报错"。
 */
import type { ToolExecution, ToolGuard, ToolGuardDenial } from '@deepseek-ai/dsh-tools'
import type { WorksetEntries } from './entries.ts'
import { LOCAL_ENVIRONMENT_ID, type WorksetPlanData } from './types.ts'

const GUARD_NAME = 'workset'

/** 0.2.3-alpha.2 的 ToolExecution 还没有 `environment`；alpha.4 起才有。按结构读取，旧线上等于"本机"。 */
interface EnvironmentCarrier {
  readonly environment?: { readonly id: unknown }
}

function environmentOf(execution: Readonly<ToolExecution>): string | undefined {
  const target = (execution as Readonly<ToolExecution> & EnvironmentCarrier).environment
  return target === undefined ? undefined : String(target.id)
}

interface GuardOptions {
  planOf(sessionId: string): WorksetPlanData | undefined
  entries: WorksetEntries
  onError?(error: unknown): void
}

function denial(code: 'ENV_MISMATCH' | 'INSTANCE_MISMATCH' | 'INSTANCE_UNKNOWN', reason: string): ToolGuardDenial {
  return { reason, info: { name: GUARD_NAME, code, reason } }
}

/** 环境层：方案绑定的环境与实际执行环境不一致就直接拒绝。 */
function environmentDenial(plan: WorksetPlanData, execution: Readonly<ToolExecution>): ToolGuardDenial | undefined {
  const planned = plan.environment.id
  const actual = environmentOf(execution)
  if (planned === LOCAL_ENVIRONMENT_ID) {
    if (actual === undefined) return undefined
    return denial('ENV_MISMATCH', `工作集方案要求在本机执行，但这次调用被绑定到环境「${actual}」。请切回本机，或重新确认方案。`)
  }
  if (actual === planned) return undefined
  const label = plan.environment.displayName ?? planned
  return denial('ENV_MISMATCH', `工作集方案绑定的是环境「${label}」（${planned}），但这次调用实际落在「${actual ?? '本机'}」。请切到该环境后重新确认，不要在方案外执行。`)
}

/** 实例层：只对自报了 `instanceArg` 的插件生效；读不到参数时按"未声明"提示而不是拒绝。 */
function instanceDenial(plan: WorksetPlanData, execution: Readonly<ToolExecution>, entries: WorksetEntries): ToolGuardDenial | undefined {
  const declaration = entries.entryForTool(execution.name)
  if (declaration === undefined) return undefined
  const planned = plan.entries.find(item => item.plugin === declaration.plugin)
  if (planned?.instance === undefined) return undefined
  const arg = declaration.instanceArg
  if (arg === undefined) return undefined
  const args = execution.arguments
  const value = typeof args === 'object' && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>)[arg] : undefined
  if (value === undefined) {
    return denial('INSTANCE_UNKNOWN', `调用「${execution.name}」没有带实例标识「${arg}」；方案要求落在「${planned.instance.id}」。请在参数里写明实例，或重新确认方案。`)
  }
  if (String(value) === planned.instance.id) return undefined
  return denial('INSTANCE_MISMATCH', `调用「${execution.name}」的「${arg}」是「${String(value)}」，方案确认的是「${planned.instance.id}」。同一插件内不要跨实例执行。`)
}

export function createWorksetGuard(options: GuardOptions): ToolGuard {
  return (execution) => {
    try {
      const sessionId = execution.agent?.session.id
      if (sessionId === undefined) return undefined
      const plan = options.planOf(String(sessionId))
      if (plan === undefined) return undefined
      // 只核对确认时注入过的工具；未注入的工具按宿主原有策略处理。
      if (!plan.injectedTools.includes(execution.name)) return undefined
      return environmentDenial(plan, execution) ?? instanceDenial(plan, execution, options.entries)
    } catch (error) {
      // guard 抛错会拦下全部工具调用，采集或判断失败一律降级为放行并记日志。
      ;(options.onError ?? console.error)(error)
      return undefined
    }
  }
}
