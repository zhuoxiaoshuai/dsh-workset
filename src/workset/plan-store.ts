/**
 * 方案的唯一事实来源是会话日志里的 `plugin:workset/plan` 记录。
 *
 * 进程内的 Map 只是读取加速：首次读某会话时全量扫描日志，按 `revision` 最大取值，
 * 并列取日志靠后者；之后由本进程的确认写入维护。记录本身随日志持久化，重启后依然能重建。
 */
import { appendPluginRecord, pluginRecordOf, type Session, type SessionId } from '@deepseek-ai/dsh-session'
import { PLAN_RECORD_TYPE, parsePlanData, type WorksetPlanData } from './types.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:workset/plan': WorksetPlanData
  }
}

/**
 * 取 `seq` 时点生效的方案：只读该事件之前（含）的方案记录，按 revision 最大者生效；
 * 修订号并列时取日志中更靠后的一条。用于详情页回答“这次调用当时受什么方案约束”。
 */
export function planAt(session: Session, seq: number): { readonly plan: WorksetPlanData; readonly seq: number } | undefined {
  let best: WorksetPlanData | undefined
  let bestRevision = -1
  let bestSeq = -1
  for (const event of session.snapshotEvents()) {
    if (event.seq > seq) continue
    const record = pluginRecordOf(event)
    if (record === undefined || record.type !== PLAN_RECORD_TYPE) continue
    const plan = parsePlanData(record.data)
    if (plan === undefined) continue
    if (best === undefined || plan.revision > bestRevision || (plan.revision === bestRevision && event.seq > bestSeq)) {
      best = plan
      bestRevision = plan.revision
      bestSeq = event.seq
    }
  }
  return best === undefined ? undefined : { plan: best, seq: bestSeq }
}

/**
 * 遍历全部日志：合法方案按 `revision` 最大者生效；修订号并列时取日志中更靠后的一条。
 * 坏记录被 `parsePlanData` 丢弃，不参与比较；不从尾部命中即返回。
 */
export function latestPlan(session: Session): WorksetPlanData | undefined {
  return planAt(session, Number.MAX_SAFE_INTEGER)?.plan
}

export class PlanStore {
  readonly #plans = new Map<string, WorksetPlanData>()
  /** 已经扫过且确实没有方案的会话，避免每次工具调用都重扫日志。 */
  readonly #empty = new Set<string>()
  readonly #lookup: (id: SessionId) => Session | undefined

  constructor(lookup: (id: SessionId) => Session | undefined) {
    this.#lookup = lookup
  }

  read(sessionId: string): WorksetPlanData | undefined {
    const cached = this.#plans.get(sessionId)
    if (cached !== undefined) return cached
    if (this.#empty.has(sessionId)) return undefined
    const session = this.#lookup(sessionId as SessionId)
    if (session === undefined) return undefined
    const plan = latestPlan(session)
    if (plan === undefined) {
      this.#empty.add(sessionId)
      return undefined
    }
    this.#plans.set(sessionId, plan)
    return plan
  }

  write(session: Session, plan: WorksetPlanData): number {
    const seq = appendPluginRecord(session, PLAN_RECORD_TYPE, plan)
    this.#plans.set(String(session.id), plan)
    this.#empty.delete(String(session.id))
    return seq
  }

  forget(sessionId: string): void {
    this.#plans.delete(sessionId)
    this.#empty.delete(sessionId)
  }

  /** 下一个修订号；首次确认是 1。 */
  nextRevision(sessionId: string): number {
    return (this.read(sessionId)?.revision ?? 0) + 1
  }
}
