/**
 * 插件记录详情（P1）：只从已加载的 `/round`、`/catalog`、`/state` 聚合，不新增宿主路由。
 *
 * 这里的“实例”只从调用参数里读，读不到就标“未读取”；不猜、不根据插件名写死。
 */
import type { CatalogEntry, PluginGroup } from './ui/plan-canvas.ts'
import type { RoundCallView, RoundStepView } from '../workset/round.ts'
import type { WorksetPlanEntry, WorksetPlanData } from '../workset/types.ts'
import type { PluginRef } from './catalog.ts'

export interface PluginCallView {
  readonly seq: number
  readonly step: number
  readonly tool: string
  readonly status: RoundCallView['status']
  readonly durationMs: number | null
  readonly resultBytes?: number
  readonly blockCode?: string
  readonly failure?: RoundCallView['failure']
}

export interface PluginToolView {
  readonly name: string
  readonly calls: number
  readonly failed: number
  readonly blocked: number
  readonly interrupted: number
  readonly running: number
  readonly durationMs: number
  /** 最多 CAP_PLUGIN_CALLS 条，超出用 hidden 计数。 */
  readonly callList: readonly PluginCallView[]
  readonly hidden: number
}

export interface PluginInstanceUse {
  readonly value: string
  readonly inPlan: boolean
}

export interface PluginDetailView {
  readonly ref: PluginRef
  readonly turn: number | null
  readonly entry: CatalogEntry | undefined
  readonly planEntry: WorksetPlanEntry | undefined
  readonly planRevision: number | null
  readonly planEnvironment: string | null
  readonly totals: {
    readonly calls: number
    readonly failed: number
    readonly blocked: number
    readonly interrupted: number
    readonly running: number
    readonly durationMs: number
  }
  readonly tools: readonly PluginToolView[]
  readonly calls: readonly PluginCallView[]
  readonly longest: PluginCallView | null
  readonly actualTools: readonly string[]
  /** 从调用参数读取的实例；未声明 instanceArg 时为空。 */
  readonly instances: readonly PluginInstanceUse[]
  readonly instanceArg: string | undefined
}

export const CAP_PLUGIN_CALLS = 50

function countStatus(calls: readonly PluginCallView[], status: RoundCallView['status']): number {
  return calls.filter(call => call.status === status).length
}

function sumDuration(calls: readonly PluginCallView[]): number {
  return calls.reduce((sum, call) => sum + (call.durationMs ?? 0), 0)
}

function parseArgs(raw: string | undefined): Record<string, unknown> | undefined {
  if (raw === undefined || raw.trim() === '') return undefined
  try {
    const value: unknown = JSON.parse(raw)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : undefined
  } catch {
    return undefined
  }
}

/** 读调用参数里的实例值；只认标量字符串/数字，不展开嵌套对象。 */
function instanceOf(raw: string | undefined, arg: string): string | undefined {
  const parsed = parseArgs(raw)
  const value = parsed?.[arg]
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

export function buildPluginDetail(input: {
  readonly ref: PluginRef
  readonly entry: CatalogEntry | undefined
  readonly plan: WorksetPlanData | null
  readonly turn: number | null
  readonly steps: readonly RoundStepView[]
  readonly resolve: (tool: string) => PluginRef
}): PluginDetailView {
  const plugin = input.ref.plugin
  const calls: PluginCallView[] = []
  for (const step of input.steps) {
    for (const call of step.calls) {
      if (input.resolve(call.tool).plugin !== plugin) continue
      calls.push({
        seq: call.seq,
        step: step.index,
        tool: call.tool,
        status: call.status,
        durationMs: call.durationMs,
        ...(call.resultBytes === undefined ? {} : { resultBytes: call.resultBytes }),
        ...(call.blockCode === undefined ? {} : { blockCode: call.blockCode }),
        ...(call.failure === undefined ? {} : { failure: call.failure }),
      })
    }
  }
  calls.sort((a, b) => a.seq - b.seq)

  const byTool = new Map<string, PluginCallView[]>()
  for (const call of calls) {
    const list = byTool.get(call.tool) ?? []
    list.push(call)
    byTool.set(call.tool, list)
  }
  const tools: PluginToolView[] = [...byTool.entries()]
    .map(([name, list]) => ({
      name,
      calls: list.length,
      failed: countStatus(list, 'failed'),
      blocked: countStatus(list, 'blocked'),
      interrupted: countStatus(list, 'interrupted'),
      running: countStatus(list, 'running'),
      durationMs: sumDuration(list),
      callList: list.slice(0, CAP_PLUGIN_CALLS),
      hidden: Math.max(0, list.length - CAP_PLUGIN_CALLS),
    }))
    .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name))

  const planEntry = input.plan?.entries.find(entry => entry.plugin === plugin)
  const instanceArg = input.entry?.instanceArg
  const instances: PluginInstanceUse[] = []
  if (instanceArg !== undefined) {
    for (const step of input.steps) {
      for (const call of step.calls) {
        if (input.resolve(call.tool).plugin !== plugin) continue
        const value = instanceOf(call.argsRaw, instanceArg)
        if (value === undefined || instances.some(item => item.value === value)) continue
        const plannedIds = planEntry?.instances ?? (planEntry?.instance === undefined ? [] : [planEntry.instance])
        instances.push({ value, inPlan: plannedIds.some(target => target.id === value) })
      }
    }
  }

  const longest = calls.reduce<PluginCallView | null>(
    (best, call) => (best === null || (call.durationMs ?? -1) > (best.durationMs ?? -1) ? call : best),
    null
  )

  return {
    ref: input.ref,
    turn: input.turn,
    entry: input.entry,
    planEntry,
    planRevision: input.plan?.revision ?? null,
    planEnvironment: input.plan?.environment.displayName ?? input.plan?.environment.id ?? null,
    totals: {
      calls: calls.length,
      failed: countStatus(calls, 'failed'),
      blocked: countStatus(calls, 'blocked'),
      interrupted: countStatus(calls, 'interrupted'),
      running: countStatus(calls, 'running'),
      durationMs: sumDuration(calls),
    },
    tools,
    calls,
    longest,
    actualTools: [...new Set(calls.map(call => call.tool))],
    instances,
    instanceArg,
  }
}
