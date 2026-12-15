/**
 * 插件记录详情（P1）：只从已加载的 `/round`、`/catalog`、`/state` 聚合，不新增宿主路由。
 *
 * 这里不推断连接一类的维度：工作集只认插件声明的业务字段，参数里的实际值请走调用详情。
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
}

export const CAP_PLUGIN_CALLS = 50

function countStatus(calls: readonly PluginCallView[], status: RoundCallView['status']): number {
  return calls.filter(call => call.status === status).length
}

function sumDuration(calls: readonly PluginCallView[]): number {
  return calls.reduce((sum, call) => sum + (call.durationMs ?? 0), 0)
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

  const longest = calls.reduce<PluginCallView | null>(
    (best, call) => (best === null || (call.durationMs ?? -1) > (best.durationMs ?? -1) ? call : best),
    null
  )
  const planEntry = input.plan?.entries.find(entry => entry.plugin === plugin)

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
  }
}
