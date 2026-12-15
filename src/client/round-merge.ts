/**
 * 记录页的增量合并：宿主只回传有变化的步骤，这里把增量补回已加载的整轮。
 *
 * 三条硬约束：
 * - 没变化的步骤保持原对象引用不动，下游 memo 才能跳过重渲染（这就是"局部刷新"）。
 * - 换轮次或收口状态翻转时不合并，交给页面整轮重取，避免出现半新半旧的轮次。
 * - 箭头标注（N 条结果）由宿主随步骤一起回传，合并只按 index 覆盖，不在这里重算。
 */
import type { RoundStepView, RoundView } from '../workset/round.ts'

export interface RoundDelta {
  readonly since: number
  readonly replaced: readonly number[]
}

/** 增量能安全合并的前提：同一轮、收口状态没翻转。 */
export function canMerge(previous: RoundView, next: RoundView): boolean {
  return previous.turn === next.turn && previous.open === next.open
}

/** 按 index 覆盖变化步骤、追加新步骤；其余步骤保持原对象。 */
export function mergeRound(previous: RoundView, next: RoundView, delta: RoundDelta): RoundView {
  // 一条都没变：只换轮次级字段，步骤数组继续复用上一次的引用。
  if (delta.replaced.length === 0) return { ...next, steps: previous.steps }
  // 只认 delta.replaced 点名的步骤：即便宿主多回了步骤，也不会把未声明的更新悄悄合进来。
  const replaced = new Set(delta.replaced)
  const incoming = new Map<number, RoundStepView>()
  for (const step of next.steps) if (replaced.has(step.index)) incoming.set(step.index, step)
  const merged: RoundStepView[] = previous.steps.map(step => {
    const updated = incoming.get(step.index)
    if (updated === undefined) return step
    incoming.delete(step.index)
    return updated
  })
  if (incoming.size > 0) {
    merged.push(...incoming.values())
    merged.sort((left, right) => left.index - right.index)
  }
  return { ...next, steps: merged }
}

/**
 * 是否需要在界面上重新渲染：只看会产生视觉变化的方向（轮次、收口、统计、步骤引用、
 * 改动 seq、结束原因、游标）。耗时之类的派生量变化时不重挂整页。
 */
export function sameRound(left: RoundView, right: RoundView): boolean {
  if (left === right) return true
  if (left.turn !== right.turn || left.open !== right.open) return false
  if (left.totals.calls !== right.totals.calls
    || left.totals.failed !== right.totals.failed
    || left.totals.blocked !== right.totals.blocked) return false
  if ((left.lastSeq ?? 0) !== (right.lastSeq ?? 0)) return false
  if ((left.changes?.seq ?? -1) !== (right.changes?.seq ?? -1)) return false
  if ((left.endReason ?? '') !== (right.endReason ?? '')) return false
  if (left.steps.length !== right.steps.length) return false
  return left.steps.every((step, index) => step === right.steps[index])
}