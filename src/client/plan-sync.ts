/**
 * 工作集预设变更广播：常驻芯片（hero.options / input.left）与预设页各自持有本地状态，
 * 任一入口保存成功后通知其它入口重新拉取 `/plugins/workset/state`，避免同页两处文案不一致。
 */
const listeners = new Set<() => void>()

/** 预设被成功确认或套用模板后调用。监听者异常不影响保存流程。 */
export function notifyWorksetPlanChanged(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      // 单个入口刷新失败不影响其它入口。
    }
  }
}

/** 订阅预设变更，返回取消订阅函数。 */
export function subscribeWorksetPlan(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}