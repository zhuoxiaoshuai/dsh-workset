/**
 * 视图级保活（W-04 / R2-D1）：切走再切回时把「视图态」还给用户。
 *
 * 只存视图态（选中、滚动、缩放），不存业务态（草稿、撤销栈归 N4，不进这里）。
 * 四条约束同时成立才算合规：
 *   1. 只在内存里，不落盘、不进 `panes/*`；
 *   2. key = `sessionId + view`，切会话清掉上一个会话的全部条目；
 *   3. 有容量上限，超出按最早写入淘汰，不做无界增长；
 *   4. 不动 `workbench-page.ts` 的组件树与挂载条件。
 *
 * 跨轮次不恢复：数据一变，位置就没有意义，所以写入时把轮次一起记下，回读时对不上就丢。
 */
import type { WorksetView } from '../view-tabs.ts'

export interface ViewMemory {
  /** 记录页选中的步骤序号。 */
  readonly selectedStep: number | null
  /** 预设页选中的插件（画布块）。 */
  readonly selectedPlugin: string | null
  /** 记录页流程视图的纵向滚动位置（px）。 */
  readonly scrollTop: number
  /** 预设页画布缩放。 */
  readonly zoom: number
  /** 写入时的轮次：回读时对不上就不恢复（跨轮次不恢复）。 */
  readonly turn: number | null
}

const EMPTY: ViewMemory = { selectedStep: null, selectedPlugin: null, scrollTop: 0, zoom: 1, turn: null }

/** 容量上限：两个视图 × 常见并发会话数，超出的按最早写入淘汰。 */
export const VIEW_MEMORY_LIMIT = 32

const store = new Map<string, ViewMemory>()
let activeSession: string | null = null

export function viewKey(sessionId: string, view: WorksetView): string {
  return `${sessionId}::${view}`
}

export function readViewMemory(sessionId: string, view: WorksetView): ViewMemory | null {
  return store.get(viewKey(sessionId, view)) ?? null
}

/**
 * 合并写入。命中已有键时不改插入顺序（Map 语义），
 * 所以「最早写入」的淘汰口径不会被同一会话的反复写刷新。
 */
export function writeViewMemory(sessionId: string, view: WorksetView, patch: Partial<ViewMemory>): void {
  const key = viewKey(sessionId, view)
  const next: ViewMemory = { ...(store.get(key) ?? EMPTY), ...patch }
  store.set(key, next)
  while (store.size > VIEW_MEMORY_LIMIT) {
    const oldest = store.keys().next().value
    if (oldest === undefined) break
    store.delete(oldest)
  }
}

/** 清掉一个会话的全部条目（离开该会话时调用）。 */
export function clearSessionViewMemory(sessionId: string): void {
  const prefix = `${sessionId}::`
  for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key)
}

/** 切会话：上一个会话的条目一律清掉；同一会话重复调用无副作用。 */
export function rememberActiveSession(sessionId: string): void {
  if (sessionId === '' || activeSession === sessionId) return
  if (activeSession !== null) clearSessionViewMemory(activeSession)
  activeSession = sessionId
}

/** 当前条目数（诊断与断言用）。 */
export function viewMemorySize(): number {
  return store.size
}

/** 清空全部记忆（断言用，不在页面里调用）。 */
export function resetViewMemory(): void {
  store.clear()
  activeSession = null
}
