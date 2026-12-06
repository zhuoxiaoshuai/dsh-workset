/**
 * 方案的唯一事实来源是会话日志里的 `plugin:workset/plan` 记录。
 *
 * 进程内的 Map 只是读取加速：首次读某会话时扫一次日志（从尾部往前找最新一条），
 * 之后由本进程的确认写入维护。记录本身随日志持久化，重启后依然能重建。
 */
import { appendPluginRecord, pluginRecordOf, type Session, type SessionId } from '@deepseek-ai/dsh-session'
import { PLAN_RECORD_TYPE, parsePlanData, type WorksetPlanData } from './types.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:workset/plan': WorksetPlanData
  }
}

/** 从日志尾部找最新的合法方案记录；更早版本写的内容按 `parsePlanData` 丢弃。 */
export function latestPlan(session: Session): WorksetPlanData | undefined {
  const events = session.snapshotEvents()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const record = pluginRecordOf(events[index]!)
    if (record === undefined || record.type !== PLAN_RECORD_TYPE) continue
    const plan = parsePlanData(record.data)
    if (plan !== undefined) return plan
  }
  return undefined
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
