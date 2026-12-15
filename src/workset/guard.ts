/**
 * 一致性核对：在 `pre-execute` 与审批之后、工具体之前单调拒绝（`ctx.tools.guard()`）。
 *
 * 四层，按 环境 → 实例 → 未声明 → 参数 核对，前一层拒绝即返回；层按对外拒绝码划分，
 * 一个码一层，与内部核对函数的个数（三个）无关：
 * 环境 `ENV_MISMATCH`、实例 `INSTANCE_MISMATCH`、未声明 `INSTANCE_UNKNOWN`、参数 `PARAM_MISMATCH`。
 *
 * 两处容易读错，先写明：
 * - `childArg` 一个参数名被实例层与参数层共用、互相让位，不是重复校验：方案里目标声明了子项时
 *   `childArg` 归实例层核、参数层跳过；目标下没选库时，若插件级已确认同名字段则实例层放行、
 *   交参数层复核，否则实例层直接按 `PARAM_MISMATCH` 拒。
 * - 「未声明」有两义：闸门里的「未声明工具」（不在 `injectedTools` 里）是**放行**；第四层的
 *   未声明指「没带实例标识」（`INSTANCE_UNKNOWN`），属**拒绝**。另有未确认方案与核对自身
 *   出错，同样放行，都不算层。
 *
 * 拒绝必须带 `info.code`，否则视图无法区分"被拦下"和"工具自己报错"。
 */
import type { ToolExecution, ToolGuard, ToolGuardDenial } from '@deepseek-ai/dsh-tools'
import type { WorksetEntries } from './entries.ts'
import { instancesFor, LOCAL_ENVIRONMENT_ID, type WorksetPlanData } from './types.ts'

const GUARD_NAME = 'workset'

/**
 * 宿主的 `ToolExecution` 只有 `host?: ToolHostTarget`（`{ id, cwd? }`），没有 `environment`；
 * 没有 `host` 就等于本机。这里把 `host.id` 当作实际环境 id，与方案里的 `environment.id` 对齐。
 */
function environmentOf(execution: Readonly<ToolExecution>): string | undefined {
  const host = execution.host
  return host === undefined ? undefined : String(host.id)
}

interface GuardOptions {
  planOf(sessionId: string): WorksetPlanData | undefined
  entries: WorksetEntries
  onError?(error: unknown): void
}

function denial(code: 'ENV_MISMATCH' | 'INSTANCE_MISMATCH' | 'INSTANCE_UNKNOWN' | 'PARAM_MISMATCH', reason: string): ToolGuardDenial {
  return { reason, info: { name: GUARD_NAME, code, reason } }
}

/** 环境层：方案绑定的环境与实际执行环境不一致就直接拒绝。 */
function environmentDenial(plan: WorksetPlanData, execution: Readonly<ToolExecution>): ToolGuardDenial | undefined {
  const planned = plan.environment.id
  const actual = environmentOf(execution)
  if (planned === LOCAL_ENVIRONMENT_ID) {
    if (actual === undefined) return undefined
    return denial('ENV_MISMATCH', `工作集方案要求在本机执行，但这次调用落在主机「${actual}」。请切回本机，或重新确认方案。`)
  }
  if (actual === planned) return undefined
  const label = plan.environment.displayName ?? planned
  return denial('ENV_MISMATCH', `工作集方案绑定的是环境「${label}」（${planned}），但这次调用实际落在「${actual ?? '本机'}」。请切到该环境后重新确认，不要在方案外执行。`)
}

/** 实例层：只对自报了 `instanceArg` 的插件生效；多选目标按集合核对，子库再按 `childArg` 核对。 */
function instanceDenial(plan: WorksetPlanData, execution: Readonly<ToolExecution>, entries: WorksetEntries): ToolGuardDenial | undefined {
  const declaration = entries.entryForTool(execution.name)
  if (declaration === undefined) return undefined
  const planned = plan.entries.find(item => item.plugin === declaration.plugin)
  const targets = planned === undefined ? [] : instancesFor(planned)
  if (targets.length === 0) return undefined
  const arg = declaration.instanceArg
  if (arg === undefined) return undefined
  const args = execution.arguments
  const record = typeof args === 'object' && args !== null && !Array.isArray(args) ? args as Record<string, unknown> : undefined
  const value = record?.[arg]
  if (value === undefined) {
    const names = targets.map(target => target.id).join('、')
    return denial('INSTANCE_UNKNOWN', `调用「${execution.name}」没有带实例标识「${arg}」；方案允许的目标是「${names}」。请在参数里写明实例，或重新确认方案。`)
  }
  const matched = targets.find(target => String(target.id) === String(value))
  if (matched === undefined) {
    const names = targets.map(target => target.id).join('、')
    return denial('INSTANCE_MISMATCH', `调用「${execution.name}」的「${arg}」是「${String(value)}」，不在方案选中的目标「${names}」里。同一插件内不要跨目标执行。`)
  }
  const childArg = declaration.childArg
  if (childArg === undefined) return undefined
  const child = record?.[childArg]
  const provided = child !== undefined && child !== null && String(child) !== ''
  const selected = matched.children ?? []
  // 子项不是必填：没选子库（或该目标本来没有子项）时不传就按默认库/schema 执行。
  if (selected.length === 0) {
    if (!provided) return undefined
    // 方案在插件级确认过这个参数（如全局默认 schema）且值一致时仍算按方案执行，交参数层再核一遍；
    // 其余情况「目标下没选库」等于没锁库，显式传子库就是绕过用户的选择。
    const fieldKey = entries.fieldArgsOf(declaration.plugin).find(field => field.arg === childArg)?.key
    const confirmed = fieldKey === undefined ? undefined : planned?.fields?.[fieldKey]
    if (confirmed !== undefined && String(confirmed) === String(child)) return undefined
    return denial('PARAM_MISMATCH', `调用「${execution.name}」的「${childArg}」是「${String(child)}」，但方案在目标「${matched.id}」下没选库。请回工作集为该目标选库，或按默认库调用（不传「${childArg}」）。`)
  }
  if (!provided) return undefined
  if (selected.includes(String(child))) return undefined
  return denial('PARAM_MISMATCH', `调用「${execution.name}」的「${childArg}」是「${String(child)}」，方案在目标「${matched.id}」下只选了「${selected.join('、')}」。请按方案调用，或回到工作集重新确认。`)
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
  const childArg = declaration.childArg
  const hasChildTargets = instancesFor(planned).some(target => (target.children?.length ?? 0) > 0)
  for (const { key, arg, tools } of entries.fieldArgsOf(declaration.plugin)) {
    if (tools !== undefined && !tools.includes(execution.name)) continue
    // 目标下已选子库时，由目标级核对负责 schema；全局字段只作兜底，避免两个开关互相打架。
    if (hasChildTargets && childArg !== undefined && arg === childArg) continue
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
        ?? instanceDenial(plan, execution, options.entries)
        ?? parameterDenial(plan, execution, options.entries)
    } catch (error) {
      // guard 抛错会拦下全部工具调用，采集或判断失败一律降级为放行并记日志。
      ;(options.onError ?? console.error)(error)
      return undefined
    }
  }
}
