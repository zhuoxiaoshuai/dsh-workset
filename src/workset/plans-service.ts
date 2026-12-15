/**
 * 只读方案服务：其它插件通过 `ctx.get('worksetPlans')` 读取当前会话方案。
 *
 * 契约（数据库插件侧依赖）：
 * - 同步、只读、无网络 IO：只读内存里的会话日志索引，不登录、不查库；
 * - 未确认方案返回 `undefined`；
 * - 同一 `revision` 内容稳定，任何变化都由确认流程递增 revision；
 * - 每次调用返回独立副本，调用方改动不会污染后续读取或会话里的原件。
 */
import type { PlanStore } from './plan-store.ts'
import type { WorksetPlanData } from './types.ts'

export interface WorksetPlansService {
  read(sessionId: string): WorksetPlanData | undefined
}

/** 只读投影本身；`store.read` 已带会话日志索引，这里只补隔离副本。 */
export function createWorksetPlansService(store: Pick<PlanStore, 'read'>): WorksetPlansService {
  return {
    read(sessionId: string): WorksetPlanData | undefined {
      const plan = store.read(sessionId)
      return plan === undefined ? undefined : structuredClone(plan)
    },
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** 工作集的只读方案服务；工作集加载后才存在。 */
    worksetPlans?: WorksetPlansService
  }
}
