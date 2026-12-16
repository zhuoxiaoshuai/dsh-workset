/**
 * 方案的唯一事实来源是会话日志里的 `plugin:workset/plan` 记录。
 *
 * 按会话读取追加日志并缓存生效方案。历史记录仍随会话持久化，重启后按原有版本选择规则重建。
 */
import { SessionLogOffset, type Session, type SessionId } from '@deepseek-ai/dsh-session'
import { PLAN_RECORD_TYPE, appendPlanRecord, readPluginRecord } from './plugin-record.ts'
import { parsePlanData, type WorksetPlanData } from './types.ts'

interface PlanRecord {
  readonly plan: WorksetPlanData
  readonly seq: number
}

interface PlanIndex {
  /** Exclusive end of the log prefix already visited. */
  next: number
  readonly timeline: PlanRecord[]
}

const indexes = new WeakMap<Session, PlanIndex>()

function indexFor(session: Session): PlanIndex {
  const end = session.seq
  const tracked = Number.isSafeInteger(end) && end >= 0
  const previous = tracked ? indexes.get(session) : undefined
  const index: PlanIndex = previous !== undefined && previous.next <= end
    ? previous
    : { next: 0, timeline: [] }
  if (tracked && index.next === end) return index

  const from = SessionLogOffset(index.next)
  const until = tracked ? SessionLogOffset(end) : undefined
  for (const event of session.snapshotEvents(from, until)) {
    const record = readPluginRecord(event)
    if (record === undefined || record.type !== PLAN_RECORD_TYPE) continue
    const plan = parsePlanData(record.data)
    if (plan === undefined) continue
    const current = index.timeline.at(-1)
    if (current === undefined || plan.revision >= current.plan.revision) {
      index.timeline.push({ plan, seq: event.seq })
    }
  }
  if (tracked) {
    index.next = end
    indexes.set(session, index)
  }
  return index
}

/** Get the most recent effective plan at or before the call's sequence. */
export function planAt(session: Session, seq: number): PlanRecord | undefined {
  const { timeline } = indexFor(session)
  let lo = 0
  let hi = timeline.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (timeline[mid]!.seq <= seq) lo = mid + 1
    else hi = mid
  }
  return timeline[lo - 1]
}

export function latestPlan(session: Session): WorksetPlanData | undefined {
  return indexFor(session).timeline.at(-1)?.plan
}

export class PlanStore {
  readonly #lookup: (id: SessionId) => Session | undefined

  constructor(lookup: (id: SessionId) => Session | undefined) {
    this.#lookup = lookup
  }

  read(sessionId: string): WorksetPlanData | undefined {
    const session = this.#lookup(sessionId as SessionId)
    return session === undefined ? undefined : latestPlan(session)
  }

  write(session: Session, plan: WorksetPlanData): number {
    return appendPlanRecord(session, plan)
  }

  forget(sessionId: string): void {
    const session = this.#lookup(sessionId as SessionId)
    if (session !== undefined) indexes.delete(session)
  }

  nextRevision(sessionId: string): number {
    return (this.read(sessionId)?.revision ?? 0) + 1
  }
}