/**
 * 执行报告：把一轮执行按「方案 → 覆盖 → 步骤与调用 → 修订史」整理成确定性 Markdown + 结构化 JSON。
 *
 * 报告只在用户主动导出时生成、下载到本地，不进系统提示词；参数按上限截断，
 * 过长的调用列表截到 `maxCalls` 并标 `truncated.callsOmitted`。
 */
import type { Session } from '@deepseek-ai/dsh-session'
import { namespaceOf } from './discover.ts'
import type { WorksetEntries } from './entries.ts'
import { PLAN_RECORD_TYPE, RETIRE_RECORD_TYPE, readPluginRecord } from './plugin-record.ts'
import { deriveRound, latestTurn } from './round.ts'
import { parsePlanData, parseRetireData, type WorksetPlanData, type WorksetPlanFieldValue } from './types.ts'

export const REPORT_VERSION = 1
/** 单份报告最多收录的调用条数，超出部分记入 `truncated.callsOmitted`。 */
export const MAX_REPORT_CALLS = 500
/** JSON 里单条调用参数的字符上限。 */
export const REPORT_ARG_CHARS = 500
/** Markdown 里单条调用参数的字符上限。 */
export const REPORT_MD_ARG_CHARS = 160

export interface WorksetReportPlanEntry {
  readonly plugin: string
  readonly label: string
  readonly hint?: string
  readonly fields?: Readonly<Record<string, WorksetPlanFieldValue>>
}

export interface WorksetReportPlanRevision {
  readonly revision: number
  readonly seq: number
  readonly time: number | null
  readonly environment: { readonly id: string; readonly displayName?: string }
  readonly entries: readonly WorksetReportPlanEntry[]
  readonly injectedTools: readonly string[]
  readonly scope?: 'strict'
}

export interface WorksetReportCall {
  readonly seq: number
  readonly tool: string
  readonly plugin: string
  readonly pluginLabel: string
  readonly status: 'success' | 'failed' | 'blocked' | 'running' | 'interrupted'
  readonly durationMs: number | null
  readonly blockCode?: string
  readonly blockKind?: string
  readonly failure?: { readonly name: string; readonly code?: string; readonly reason?: string }
  readonly args?: string
  readonly argsTruncated?: boolean
}

export interface WorksetReportStep {
  readonly index: number
  readonly status: 'done' | 'running' | 'has-failed' | 'has-blocked' | 'interrupted'
  readonly durationMs: number | null
  readonly calls: readonly WorksetReportCall[]
}

export interface WorksetReportCoverageEntry {
  readonly plugin: string
  readonly label: string
  readonly calls: number
  readonly status: 'used' | 'unused'
}

export interface WorksetReportModel {
  readonly version: typeof REPORT_VERSION
  readonly generatedAt: string
  readonly turn: number
  readonly roundOpen: boolean
  readonly endReason?: string
  readonly durationMs: number | null
  readonly plan: {
    readonly revision: number
    readonly environment: { readonly id: string; readonly displayName?: string }
    readonly entries: readonly WorksetReportPlanEntry[]
    readonly injectedTools: readonly string[]
    readonly scope?: 'strict'
  } | null
  readonly archived: { readonly seq: number; readonly time: number | null; readonly revision: number } | null
  readonly revisions: readonly WorksetReportPlanRevision[]
  readonly summary: {
    readonly steps: number
    readonly calls: number
    readonly failed: number
    readonly blocked: number
    readonly offPlanCalls: number
  }
  readonly coverage: {
    readonly planned: readonly WorksetReportCoverageEntry[]
    readonly offPlan: readonly { readonly plugin: string; readonly label: string; readonly calls: number }[]
  }
  readonly steps: readonly WorksetReportStep[]
  readonly truncated?: { readonly callsOmitted: number }
}

export interface WorksetReport {
  readonly filenameBase: string
  readonly markdown: string
  readonly data: WorksetReportModel
}

export interface BuildReportOptions {
  readonly turn?: number | null
  readonly now?: number
  readonly maxCalls?: number
}

interface AttributedPlugin {
  readonly plugin: string
  readonly label: string
}

function attributePlugin(entries: WorksetEntries, tool: string): AttributedPlugin {
  const declaration = entries.entryForTool(tool)
  if (declaration !== undefined) return { plugin: declaration.plugin, label: declaration.label ?? declaration.plugin }
  const namespace = namespaceOf(tool)
  return { plugin: `auto:${namespace}`, label: namespace }
}

function planEntryLabel(entries: WorksetEntries, plugin: string): string {
  return entries.declarationOf(plugin)?.label ?? plugin
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface PlanHistory {
  readonly revisions: readonly WorksetReportPlanRevision[]
  readonly latest: (WorksetReportPlanRevision & { readonly raw: WorksetPlanData }) | null
  readonly archived: { readonly seq: number; readonly time: number | null; readonly revision: number } | null
}

/** 扫日志里的方案与归档记录：修订史（按 revision 去重保留最后一条同号）+ 当前生效方案 + 最后归档。 */
function planHistoryOf(
  events: ReadonlyArray<{ readonly seq: number; readonly time: number | null; readonly type: string; readonly ignorable?: boolean; readonly data?: unknown }>,
  entries: WorksetEntries,
): PlanHistory {
  const timeline: Array<{ readonly seq: number; readonly time: number | null; readonly raw: WorksetPlanData; readonly entry: WorksetReportPlanRevision }> = []
  let lastRetire: { readonly seq: number; readonly time: number | null; readonly revision: number } | null = null
  for (const event of events) {
    const record = readPluginRecord(event as Parameters<typeof readPluginRecord>[0])
    if (record === undefined) continue
    if (record.type === RETIRE_RECORD_TYPE) {
      const parsed = parseRetireData(record.data)
      if (parsed !== undefined) lastRetire = { seq: record.seq, time: record.time, revision: parsed.retiredRevision }
      continue
    }
    if (record.type !== PLAN_RECORD_TYPE) continue
    const plan = parsePlanData(record.data)
    if (plan === undefined) continue
    const current = timeline.at(-1)
    if (current !== undefined && plan.revision < current.raw.revision) continue
    const entry: WorksetReportPlanRevision = {
      revision: plan.revision,
      seq: record.seq,
      time: record.time,
      environment: plan.environment,
      entries: plan.entries.map(item => ({
        plugin: item.plugin,
        label: planEntryLabel(entries, item.plugin),
        ...(item.hint === undefined ? {} : { hint: item.hint }),
        ...(item.fields === undefined ? {} : { fields: item.fields }),
      })),
      injectedTools: plan.injectedTools,
      ...(plan.scope === undefined ? {} : { scope: plan.scope }),
    }
    timeline.push({ seq: record.seq, time: record.time, raw: plan, entry })
  }
  const last = timeline.at(-1)
  const retired = lastRetire !== null && (last === undefined || lastRetire.seq > last.seq)
  return {
    revisions: timeline.map(item => item.entry),
    latest: last !== undefined && !retired ? { ...last.entry, raw: last.raw } : null,
    archived: retired ? lastRetire : null,
  }
}

function hasTurn(events: ReadonlyArray<{ readonly data?: unknown }>, turn: number): boolean {
  return events.some(event => isRecord(event.data) && event.data.turn === turn)
}

const CALL_STATUS_LABEL: Record<WorksetReportCall['status'], string> = {
  success: '成功',
  failed: '失败',
  blocked: '被拦下',
  running: '运行中',
  interrupted: '中断',
}

const STEP_STATUS_LABEL: Record<WorksetReportStep['status'], string> = {
  done: '完成',
  running: '进行中',
  'has-failed': '有失败',
  'has-blocked': '有被拦下',
  interrupted: '中断',
}

function timeText(time: number | null): string {
  return time === null ? '—' : new Date(time).toISOString()
}

function durationText(ms: number | null): string {
  if (ms === null) return '—'
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`
}

function stamp(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

function fieldValueText(value: WorksetPlanFieldValue): string {
  return Array.isArray(value) ? value.join('、') : String(value)
}

function fieldsText(
  entries: WorksetEntries,
  plugin: string,
  fields: Readonly<Record<string, WorksetPlanFieldValue>>,
): string {
  return Object.entries(fields)
    .map(([key, value]) => `${entries.fieldOf(plugin, key)?.label ?? key}=${fieldValueText(value)}`)
    .join('；')
}

function clip(raw: string, max: number): { readonly text: string; readonly truncated: boolean } {
  return raw.length > max ? { text: `${raw.slice(0, max - 1)}…`, truncated: true } : { text: raw, truncated: false }
}

function environmentText(environment: { readonly id: string; readonly displayName?: string }): string {
  return environment.displayName !== undefined && environment.displayName !== environment.id
    ? `${environment.displayName}（${environment.id}）`
    : environment.id
}

function renderMarkdown(model: WorksetReportModel, entries: WorksetEntries): string {
  const lines: string[] = []
  lines.push('# 工作集执行报告', '')
  lines.push(`- 生成时间：${model.generatedAt}`)
  lines.push(`- 轮次：第 ${model.turn} 轮（${model.roundOpen ? '进行中' : '已结束'}）· 时长 ${durationText(model.durationMs)}`)
  if (model.plan !== null) {
    lines.push(`- 方案：修订 ${model.plan.revision} · 环境 ${environmentText(model.plan.environment)}${model.plan.scope === 'strict' ? ' · 范围 strict' : ''}`)
  } else if (model.archived !== null) {
    lines.push(`- 方案：无生效方案（修订 ${model.archived.revision} 已于事件 #${model.archived.seq} 归档）`)
  } else {
    lines.push('- 方案：未确认')
  }
  lines.push(`- 统计：${model.summary.steps} 步 · ${model.summary.calls} 次调用 · ${model.summary.failed} 失败 · ${model.summary.blocked} 被拦 · ${model.summary.offPlanCalls} 次方案外调用`)
  if (model.truncated !== undefined) lines.push(`- 注：调用过多，仅收录前 ${MAX_REPORT_CALLS} 条，省略 ${model.truncated.callsOmitted} 条`)

  lines.push('', '## 一、方案', '')
  if (model.plan !== null) {
    lines.push(`- 环境：${environmentText(model.plan.environment)}`)
    lines.push(`- 范围：${model.plan.scope === 'strict' ? 'strict（方案外插件会被拦截）' : '宽松（仅记录，不拦截方案外插件）'}`)
    lines.push(`- 插件条目（${model.plan.entries.length}）：`)
    for (const entry of model.plan.entries) {
      lines.push(`  - ${entry.label}（${entry.plugin}）`)
      if (entry.hint !== undefined) lines.push(`    - 决策提示：${entry.hint}`)
      if (entry.fields !== undefined) lines.push(`    - 业务参数：${fieldsText(entries, entry.plugin, entry.fields)}`)
    }
  } else {
    lines.push('- 当前无生效方案')
  }

  lines.push('', '## 二、方案覆盖', '')
  const planned = model.coverage.planned
  if (planned.length > 0) {
    const used = planned.filter(item => item.status === 'used')
    const unused = planned.filter(item => item.status === 'unused')
    lines.push(`- 已调用 ${used.length}/${planned.length}${used.length === 0 ? '' : `：${used.map(item => `${item.label} ${item.calls} 次`).join('；')}`}`)
    lines.push(`- 未调用：${unused.length === 0 ? '无' : unused.map(item => item.label).join('、')}`)
  } else {
    lines.push('- 未确认方案，不做覆盖比对')
  }
  lines.push(`- 方案外调用：${model.coverage.offPlan.length === 0 ? '无' : model.coverage.offPlan.map(item => `${item.label} ${item.calls} 次`).join('；')}`)

  lines.push('', '## 三、步骤与调用', '')
  if (model.steps.length === 0) {
    lines.push('（本轮没有工具调用）')
  }
  for (const step of model.steps) {
    lines.push(`### 第 ${step.index} 步 · ${STEP_STATUS_LABEL[step.status]} · ${durationText(step.durationMs)}`, '')
    for (const call of step.calls) {
      const blocked = call.blockCode === undefined ? '' : `（${call.blockCode}）`
      lines.push(`- \`${call.tool}\` · ${call.pluginLabel} · ${CALL_STATUS_LABEL[call.status]}${blocked} · ${durationText(call.durationMs)}`)
      if (call.args !== undefined) lines.push(`  - 参数：${markdownArgText(call.args).replace(/\s+/g, ' ')}`)
      if (call.failure !== undefined) lines.push(`  - 原因：${call.failure.reason ?? call.failure.name}`)
    }
    lines.push('')
  }

  lines.push('## 四、方案修订历史', '')
  if (model.revisions.length === 0) {
    lines.push('（无）')
  }
  for (const revision of model.revisions) {
    const state = model.plan !== null && model.plan.revision === revision.revision
      ? ' · 生效中'
      : (model.archived !== null && model.archived.revision === revision.revision ? ' · 已归档' : '')
    lines.push(`- 修订 ${revision.revision} · ${timeText(revision.time)} · ${revision.entries.length} 个插件 · 环境 ${environmentText(revision.environment)}${state}`)
  }
  return `${lines.join('\n').replace(/\n+$/, '')}\n`
}

export function buildWorksetReport(
  session: Pick<Session, 'snapshotEvents'>,
  entries: WorksetEntries,
  options: BuildReportOptions = {},
): WorksetReport | undefined {
  const events = session.snapshotEvents()
  const turn = options.turn ?? latestTurn(events)
  if (turn === null || turn === undefined || !hasTurn(events, turn)) return undefined
  const now = options.now ?? Date.now()
  const maxCalls = options.maxCalls ?? MAX_REPORT_CALLS
  const round = deriveRound(events, turn)
  const history = planHistoryOf(events, entries)
  const plan = history.latest

  const kept: WorksetReportStep[] = []
  let keptCalls = 0
  for (const step of round.steps) {
    const calls: WorksetReportCall[] = []
    for (const call of step.calls) {
      if (keptCalls >= maxCalls) continue
      keptCalls += 1
      const attributed = attributePlugin(entries, call.tool)
      let args: Pick<WorksetReportCall, 'args' | 'argsTruncated'> = {}
      if (call.argsRaw !== undefined) {
        const clipped = clip(call.argsRaw, REPORT_ARG_CHARS)
        args = { args: clipped.text, ...(clipped.truncated ? { argsTruncated: true } : {}) }
      }
      calls.push({
        seq: call.seq,
        tool: call.tool,
        plugin: attributed.plugin,
        pluginLabel: attributed.label,
        status: call.status,
        durationMs: call.durationMs,
        ...(call.blockCode === undefined ? {} : { blockCode: call.blockCode }),
        ...(call.blockKind === undefined ? {} : { blockKind: call.blockKind }),
        ...(call.failure === undefined ? {} : { failure: call.failure }),
        ...args,
      })
    }
    if (calls.length > 0) kept.push({ index: step.index, status: step.status, durationMs: step.durationMs, calls })
  }
  // 被截断的步骤若一条调用都没保留，也要从展示里去掉；省略数按整轮调用总数算准。
  const totalCalls = round.steps.reduce((sum, step) => sum + step.calls.length, 0)
  const omittedCount = Math.max(0, totalCalls - keptCalls)

  // 覆盖度基于整轮（未截断）的全部调用，避免截断影响「有没有用过」。
  const callCountByPlugin = new Map<string, { plugin: string; label: string; calls: number }>()
  let offPlanCalls = 0
  const plannedPlugins = new Set((plan?.raw.entries ?? []).map(entry => entry.plugin))
  for (const step of round.steps) {
    for (const call of step.calls) {
      const attributed = attributePlugin(entries, call.tool)
      const current = callCountByPlugin.get(attributed.plugin)
      if (current === undefined) callCountByPlugin.set(attributed.plugin, { ...attributed, calls: 1 })
      else callCountByPlugin.set(attributed.plugin, { ...current, calls: current.calls + 1 })
      if (plan !== null && !plannedPlugins.has(attributed.plugin)) offPlanCalls += 1
    }
  }
  const planned: WorksetReportCoverageEntry[] = plan === null
    ? []
    : plan.raw.entries.map(entry => {
        const count = callCountByPlugin.get(entry.plugin)?.calls ?? 0
        return { plugin: entry.plugin, label: planEntryLabel(entries, entry.plugin), calls: count, status: count > 0 ? 'used' : 'unused' }
      })
  const offPlan = plan === null
    ? []
    : [...callCountByPlugin.values()].filter(item => !plannedPlugins.has(item.plugin))

  const model: WorksetReportModel = {
    version: REPORT_VERSION,
    generatedAt: new Date(now).toISOString(),
    turn,
    roundOpen: round.open,
    ...(round.endReason === undefined ? {} : { endReason: round.endReason }),
    durationMs: round.durationMs,
    plan: plan === null
      ? null
      : {
          revision: plan.revision,
          environment: plan.environment,
          entries: plan.entries,
          injectedTools: plan.injectedTools,
          ...(plan.scope === undefined ? {} : { scope: plan.scope }),
        },
    archived: history.archived,
    revisions: history.revisions,
    summary: {
      steps: round.steps.length,
      calls: round.totals.calls,
      failed: round.totals.failed,
      blocked: round.totals.blocked,
      offPlanCalls,
    },
    coverage: { planned, offPlan },
    steps: kept,
    ...(omittedCount > 0 ? { truncated: { callsOmitted: omittedCount } } : {}),
  }
  return {
    filenameBase: `workset-report-turn${turn}-${stamp(now)}`,
    markdown: renderMarkdown(model, entries),
    data: model,
  }
}

/** 逐条调用参数在 Markdown 里的截断上限（导出时给渲染层用）。 */
export function markdownArgText(raw: string): string {
  return clip(raw, REPORT_MD_ARG_CHARS).text
}