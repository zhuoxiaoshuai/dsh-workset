/** 记录页共用的中文文案：状态、拦截来源、声明来源、审批结果、轮次收口原因。 */

export const CALL_STATUS_LABELS: Record<string, string> = {
  success: '成功',
  failed: '失败',
  blocked: '被拦下',
  running: '进行中',
  interrupted: '中断',
}

export const STEP_STATUS_LABELS: Record<string, string> = {
  done: '完成',
  running: '进行中',
  'has-failed': '有失败',
  'has-blocked': '有拦截',
  interrupted: '中断',
}

export const BLOCK_KIND_LABELS: Record<string, string> = {
  guard: '工作集拦截',
  approval: '审批拒绝',
}

export const DECLARATION_SOURCE_LABELS: Record<string, string> = {
  header: '请求头',
  addition: '动态增补',
  removed: '已移除',
  registry: '当前注册表',
  missing: '缺失',
}

export const APPROVAL_OUTCOME_LABELS: Record<string, string> = {
  'allowed-once': '允许一次',
  rejected: '拒绝',
  cancelled: '已取消',
  unavailable: '无人应答',
  pending: '等待中',
}

export const TURN_END_LABELS: Record<string, string> = {
  completed: '完成',
  aborted: '已取消',
  blocked: '被拦下',
  error: '出错',
  'max-tokens': '达到输出上限',
  interrupted: '崩溃补收口',
  forked: '分叉收口',
  legacy: '旧记录收口',
}

/** `aborted` 的 cause 比 reason.kind 更具体；详情里优先显示这个。 */
export const ABORT_CAUSE_LABELS: Record<string, string> = {
  user: '用户取消',
  parent: '父会话取消',
  hook: '钩子取消',
  disposed: '进程释放',
  legacy: '旧记录',
}
