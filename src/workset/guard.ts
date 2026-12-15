/**
 * 一致性核对：在 `pre-execute` 与审批之后、工具体之前单调拒绝（`ctx.tools.guard()`）。
 *
 * 两层：环境 → 声明过的参数。工作集不认识「目标/实例」，连接一类的范围由插件自己的字段
 * 表达，所以这里只核对确实声明了 `arg` 的字段。拒绝必须带 `info.code`，
 * 否则视图无法区分"被拦下"和"工具自己报错"。
 */
import type { ToolExecution, ToolGuard, ToolGuardDenial } from '@deepseek-ai/dsh-tools'
import type { WorksetEntries } from './entries.ts'
import { LOCAL_ENVIRONMENT_ID, type WorksetPlanData } from './types.ts'

const GUARD_NAME = 'workset'

interface HostCarrier {
  readonly host?: { readonly id: unknown } | undefined
  readonly environment?: { readonly id: unknown } | undefined
}

function environmentOf(execution: Readonly<ToolExecution>): string | undefined {
  const carrier = execution as Readonly<ToolExecution> & HostCarrier
  const target = 'host' in carrier ? carrier.host : carrier.environment
  return target === undefined ? undefined : String(target.id)
}

interface GuardOptions {
  planOf(sessionId: string): WorksetPlanData | undefined
  entries: WorksetEntries
  onError?(error: unknown): void
}

function denial(code: 'ENV_MISMATCH' | 'PARAM_MISMATCH', reason: string): ToolGuardDenial {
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

/** 参数层：声明了 `arg` 的业务字段与调用参数不一致时拒绝；调用方没带该参数不拦。 */
function parameterDenial(plan: WorksetPlanData, execution: Readonly<ToolExecution>, entries: WorksetEntries): ToolGuardDenial | undefined {
  const declaration = entries.entryForTool(execution.name)
  if (declaration === undefined) return undefined
  const planned = plan.entries.find(item => item.plugin === declaration.plugin)
  if (planned?.fields === undefined) return undefined
  const args = execution.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined
  const record = args as Record<string, unknown>
  for (const { key, arg, tools } of entries.fieldArgsOf(declaration.plugin)) {
    if (tools !== undefined && !tools.includes(execution.name)) continue
    const expected = planned.fields[key]
    const actual = record[arg]
    if (expected === undefined || actual === undefined) continue
    if (String(expected) !== String(actual)) {
      const label = entries.fieldOf(declaration.plugin, key)?.label ?? key
      return denial('PARAM_MISMATCH', `调用「${execution.name}」的「${arg}」是「${String(actual)}」，方案确认的「${label}」是「${String(expected)}」。请按方案参数调用，或回到工作集重新确认。`)
    }
  }
  return undefined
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
      return environmentDenial(plan, execution)
        ?? parameterDenial(plan, execution, options.entries)
    } catch (error) {
      // guard 抛错会拦下全部工具调用，采集或判断失败一律降级为放行并记日志。
      ;(options.onError ?? console.error)(error)
      return undefined
    }
  }
}
