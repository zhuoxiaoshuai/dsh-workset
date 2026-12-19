/**
 * 方案的唯一事实来源是会话日志里的 `plugin:workset/plan` 记录；`plugin:workset/retire` 记录归档动作。
 *
 * 按会话读取追加日志并缓存生效方案。归档按 seq 判定：最后一条归档记录晚于最后一条方案记录时，
 * 当前没有生效方案（历史方案记录与修订号保留，重新确认继续递增）。历史记录仍随会话持久化，
 * 重启后按原有版本选择规则重建。
 */
import { SessionLogOffset, type Session, type SessionId } from '@deepseek-ai/dsh-session'
import { PLAN_RECORD_TYPE, RETIRE_RECORD_TYPE, appendPlanRecord, appendRetireRecord, readPluginRecord } from './plugin-record.ts'
import { parsePlanData, parseRetireData, type WorksetPlanData, type WorksetRetireData } from './types.ts'

interface PlanRecord {
  readonly plan: WorksetPlanData
  readonly seq: number
}

interface PlanIndex {
  /** Exclusive end of the log prefix already visited. */
  next: number
  readonly timeline: PlanRecord[]
  /** 归档记录的事件序号，升序；payload 不合法的归档记录不记。 */
  readonly retires: number[]
}

const indexes = new WeakMap<Session, PlanIndex>()

function indexFor(session: Session): PlanIndex {
  const end = session.seq
  const tracked = Number.isSafeInteger(end) && end >= 0
  const previous = tracked ? indexes.get(session) : undefined
  const index: PlanIndex = previous !== undefined && previous.next <= end
    ? previous
    : { next: 0, timeline: [], retires: [] }
  if (tracked && index.next === end) return index

  const from = SessionLogOffset(index.next)
  const until = tracked ? SessionLogOffset(end) : undefined
  for (const event of session.snapshotEvents(from, until)) {
    const record = readPluginRecord(event)
    if (record === undefined) continue
    if (record.type === RETIRE_RECORD_TYPE) {
      if (parseRetireData(record.data) !== undefined) index.retires.push(event.seq)
      continue
    }
    if (record.type !== PLAN_RECORD_TYPE) continue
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

/** 升序 seq 列表中最后一个 ≤ seq 的项。 */
function lastSeqAtOrBefore(seqs: readonly number[], seq: number): number | undefined {
  let lo = 0
  let hi = seqs.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (seqs[mid]! <= seq) lo = mid + 1
    else hi = mid
  }
  return seqs[lo - 1]
}

/** Get the most recent effective plan at or before the call's sequence (undefined once archived). */
export function planAt(session: Session, seq: number): PlanRecord | undefined {
  const { timeline, retires } = indexFor(session)
  let lo = 0
  let hi = timeline.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (timeline[mid]!.seq <= seq) lo = mid + 1
    else hi = mid
  }
  const record = timeline[lo - 1]
  if (record === undefined) return undefined
  const retiredSeq = lastSeqAtOrBefore(retires, seq)
  if (retiredSeq !== undefined && retiredSeq > record.seq) return undefined
  return record
}

export function latestPlan(session: Session): WorksetPlanData | undefined {
  const index = indexFor(session)
  const record = index.timeline.at(-1)
  if (record === undefined) return undefined
  const retiredSeq = index.retires.at(-1)
  if (retiredSeq !== undefined && retiredSeq > record.seq) return undefined
  return record.plan
}

/** 日志里出现过的最大修订号（不受归档影响，供下一次确认续号）。 */
export function latestRevision(session: Session): number {
  return indexFor(session).timeline.at(-1)?.plan.revision ?? 0
}

export interface RetireResult {
  readonly retired: boolean
  readonly revision?: number
}

export interface PlanStoreOptions {
  /** 测试注入：替换真实写归档记录（生产缺省走 `appendRetireRecord`）。 */
  readonly appendRetire?: (session: Session, data: WorksetRetireData) => number
}

export class PlanStore {
  readonly #lookup: (id: SessionId) => Session | undefined
  readonly #appendRetire: (session: Session, data: WorksetRetireData) => number

  constructor(lookup: (id: SessionId) => Session | undefined, options: PlanStoreOptions = {}) {
    this.#lookup = lookup
    this.#appendRetire = options.appendRetire ?? appendRetireRecord
  }

  read(sessionId: string): WorksetPlanData | undefined {
    const session = this.#lookup(sessionId as SessionId)
    return session === undefined ? undefined : latestPlan(session)
  }

  write(session: Session, plan: WorksetPlanData): number {
    return appendPlanRecord(session, plan)
  }

  /** 归档当前生效方案；没有生效方案（无方案或已归档）时不写记录，返回 retired:false（幂等）。 */
  retire(session: Session): RetireResult {
    const plan = latestPlan(session)
    if (plan === undefined) return { retired: false }
    this.#appendRetire(session, { retiredRevision: plan.revision })
    return { retired: true, revision: plan.revision }
  }

  forget(sessionId: string): void {
    const session = this.#lookup(sessionId as SessionId)
    if (session !== undefined) indexes.delete(session)
  }

  nextRevision(sessionId: string): number {
    const session = this.#lookup(sessionId as SessionId)
    return (session === undefined ? 0 : latestRevision(session)) + 1
  }
}