/**
 * 一致性核对：在 `pre-execute` 与审批之后、工具体之前单调拒绝（`ctx.tools.guard()`）。
 *
 * 三层：方案范围（仅 `scope: 'strict'` 的方案）→ 环境 → 声明过的参数。
 * 工作集不认识「目标/实例」，连接一类的范围由插件自己的字段表达，所以这里只核对确实声明了 `arg` 的字段。
 * 拒绝必须带 `info.code`，否则视图无法区分"被拦下"和"工具自己报错"。
 */
import type { ToolExecution, ToolGuard, ToolGuardDenial } from '@deepseek-ai/dsh-tools'
import type { WorksetArgCheck, WorksetEntries, WorksetEntryDeclaration } from './entries.ts'
import { LOCAL_ENVIRONMENT_ID, type WorksetPlanData } from './types.ts'

const GUARD_NAME = 'workset'
const LIST_LIMIT = 5
const REASON_LIMIT = 300

type GuardCode = 'ENV_MISMATCH' | 'PARAM_MISMATCH' | 'PARAM_MISSING' | 'PLAN_SCOPE'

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

function denial(code: GuardCode, reason: string): ToolGuardDenial {
  const clipped = reason.length > REASON_LIMIT ? `${reason.slice(0, REASON_LIMIT - 1)}…` : reason
  return { reason: clipped, info: { name: GUARD_NAME, code, reason: clipped } }
}

/** 把方案值/传参转成可读短文；数组用顿号连接，对象退到 JSON。 */
function valueText(value: unknown): string {
  if (Array.isArray(value)) return value.map(item => valueText(item)).join('、')
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/** 列表文案：最多列 5 项，超出追加「等 N 项」。 */
function listText(items: readonly string[]): string {
  const shown = items.slice(0, LIST_LIMIT).join('、')
  return items.length > LIST_LIMIT ? `${shown} 等 ${items.length} 项` : shown
}

/** 方案范围层：strict 方案下，已登记但不在方案 entries 里的插件工具直接拒绝。未登记工具不归工作集管。 */
function scopeDenial(plan: WorksetPlanData, execution: Readonly<ToolExecution>, entries: WorksetEntries): ToolGuardDenial | undefined {
  if (plan.scope !== 'strict' || plan.entries.length === 0) return undefined
  const declaration = entries.entryForTool(execution.name)
  if (declaration === undefined) return undefined
  if (plan.entries.some(item => item.plugin === declaration.plugin)) return undefined
  const label = declaration.label ?? declaration.plugin
  return denial('PLAN_SCOPE', `调用「${execution.name}」属于插件「${label}」，不在本次工作集方案（修订 ${plan.revision}）确认的插件里。请回到工作集把它加入方案并重新确认。`)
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

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function sameStringSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  const allowed = new Set(left)
  return right.every(item => allowed.has(item))
}

/** 缺参：未传 / null；数组类字段还包含空数组。 */
function isMissing(actual: unknown, arrayExpected: boolean): boolean {
  if (actual === undefined || actual === null) return true
  return arrayExpected && Array.isArray(actual) && actual.length === 0
}

/** 参数层：声明了 `arg` 的业务字段与调用参数不一致时拒绝；`argRequired` 管「没带参数」。 */
function parameterDenial(
  plan: WorksetPlanData,
  execution: Readonly<ToolExecution>,
  entries: WorksetEntries,
  declaration: WorksetEntryDeclaration,
): ToolGuardDenial | undefined {
  const planned = plan.entries.find(item => item.plugin === declaration.plugin)
  if (planned?.fields === undefined) return undefined
  const args = execution.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined
  const record = args as Record<string, unknown>
  for (const check of entries.argChecksOf(declaration.plugin)) {
    if (check.tools !== undefined && !check.tools.includes(execution.name)) continue
    const expected = planned.fields[check.key]
    if (expected === undefined) continue
    const label = entries.fieldOf(declaration.plugin, check.key)?.label ?? check.key
    const actual = record[check.arg]
    const arrayExpected = check.match === 'subset' || Array.isArray(expected)
    if (isMissing(actual, arrayExpected)) {
      if (!check.required) continue
      return denial('PARAM_MISSING', `调用「${execution.name}」缺少「${check.arg}」参数（方案确认的「${label}」是「${valueText(expected)}」）。请按方案参数调用，或回到工作集重新确认。`)
    }
    const mismatch = checkArg(check, expected, actual, execution.name, label)
    if (mismatch !== undefined) return denial('PARAM_MISMATCH', mismatch)
  }
  return undefined
}

/** 单字段核对：返回拒绝原因，通过返回 undefined。 */
function checkArg(check: WorksetArgCheck, expected: unknown, actual: unknown, tool: string, label: string): string | undefined {
  if (check.match === 'subset') {
    const allowed = new Set(Array.isArray(expected) ? expected.map(item => String(item)) : [String(expected)])
    if (!Array.isArray(actual)) {
      return `调用「${tool}」的「${check.arg}」应为列表，实际是「${valueText(actual)}」。请按方案范围调用，或回到工作集重新确认。`
    }
    const extras = actual.filter(item => typeof item !== 'string' || !allowed.has(item)).map(item => valueText(item))
    if (extras.length > 0) {
      return `调用「${tool}」的「${check.arg}」包含方案范围外的项：${listText(extras)}。方案确认的「${label}」只允许：${listText([...allowed])}。请按方案范围调用，或回到工作集重新确认。`
    }
    return undefined
  }
  if (Array.isArray(expected)) {
    if (!isStringArray(actual) || !sameStringSet(expected.map(item => String(item)), actual)) {
      return `调用「${tool}」的「${check.arg}」是「${valueText(actual)}」，方案确认的「${label}」是「${valueText(expected)}」。请按方案参数调用，或回到工作集重新确认。`
    }
    return undefined
  }
  if (String(expected) !== String(actual)) {
    return `调用「${tool}」的「${check.arg}」是「${valueText(actual)}」，方案确认的「${label}」是「${valueText(expected)}」。请按方案参数调用，或回到工作集重新确认。`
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
      const scope = scopeDenial(plan, execution, options.entries)
      if (scope !== undefined) return scope
      // 只核对确认时注入过的工具；未注入的工具按宿主原有策略处理。
      if (!plan.injectedTools.includes(execution.name)) return undefined
      const environment = environmentDenial(plan, execution)
      if (environment !== undefined) return environment
      const declaration = options.entries.entryForTool(execution.name)
      if (declaration === undefined) return undefined
      return parameterDenial(plan, execution, options.entries, declaration)
    } catch (error) {
      // guard 抛错会拦下全部工具调用，采集或判断失败一律降级为放行并记日志。
      ;(options.onError ?? console.error)(error)
      return undefined
    }
  }
}