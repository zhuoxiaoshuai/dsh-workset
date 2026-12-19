/**
 * `plugin:` 记录的类型名、语法、读与写。
 *
 * 0.3 把插件记录的接收方搬到 session-store，写也只能走它：`Session.append` 的入参类型
 * 是 `SessionEventInput`，里面没有 `ignorable` 位，写进去的 `plugin:` 事件会被
 * `dsh-session-persistence` 当成「未知且必需」的记录，整条会话拒读。store 的
 * `appendPluginRecord` 提交的信封固定带 `ignorable: true`，所以写统一从这里进。
 *
 * 读是本地实现，不复用 store 的 `pluginRecordOf`：读方只认 `ignorable === true` 且类型
 * 符合 `plugin:` 语法的记录，其余（普通事件、缺标记、类型不合语法）一律当作没有记录，
 * 由调用方降级，不抛错。
 */
import type { PluginRecord, Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store'
import { type WorksetPlanData, type WorksetRetireData } from './types.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:workset/plan': WorksetPlanData
    'plugin:workset/retire': WorksetRetireData
  }
}

/** 方案记录的类型名：`plugin:` + 小写斜杠分段。 */
export const PLAN_RECORD_TYPE = 'plugin:workset/plan'

/** 方案归档记录的类型名。 */
export const RETIRE_RECORD_TYPE = 'plugin:workset/retire'

/** 宿主 `plugin:` 记录语法；每段以小写字母或数字开头。 */
export const PLUGIN_RECORD_TYPE = /^plugin:[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/

/**
 * 把一条已提交事件读成插件记录。缺 `ignorable: true` 或类型不符语法时返回
 * `undefined`（该事件对插件记录不可见）；payload 不做校验，由记录所有者自行解析。
 */
export function readPluginRecord(event: SessionEvent): PluginRecord | undefined {
  if (event.ignorable !== true || !PLUGIN_RECORD_TYPE.test(event.type)) return undefined
  // `SessionEventType` 只列宿主已知类型，`plugin:` 记录靠上面的语法判定进入这里。
  return { type: event.type as PluginRecord['type'], seq: event.seq, time: event.time, data: event.data }
}

/** 提交一条方案记录，返回它在日志里的序号；信封的 `ignorable` 由 store 固定写入。 */
export function appendPlanRecord(session: Session, plan: WorksetPlanData): number {
  return appendPluginRecord(session, PLAN_RECORD_TYPE, plan)
}

/** 提交一条方案归档记录（停用当前生效方案，不改写历史方案记录）。 */
export function appendRetireRecord(session: Session, data: WorksetRetireData): number {
  return appendPluginRecord(session, RETIRE_RECORD_TYPE, data)
}
