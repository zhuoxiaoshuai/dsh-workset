/**
 * 方案记录在会话日志里的形状与读写。
 *
 * 0.3 把 `appendPluginRecord` / `pluginRecordOf` 从 `@deepseek-ai/dsh-session` 挪进了
 * `@deepseek-ai/dsh-session-store`，`PluginRecord` / `PluginRecordMap` 仍留在 `dsh-session/types`。
 * 事件信封没变：`{ type: 'plugin:workset/plan', seq, time, data, ignorable: true }`。
 *
 * 写只能走 store 的 `appendPluginRecord`：它落到日志里的记录固定带 `ignorable: true`，
 * 而 `Session.append(inputs)` 的入参形状（`[type, data, opts?]`）没有这个标志位，
 * 用它写 `plugin:` 事件会得到一条“未知且不可忽略”的事件，persistence 恢复会话时
 * 会按未知必需事件整条拒读。读则本地结构化实现：只认 `ignorable: true` + `plugin:` 语法，
 * 字段与 `PluginRecord` 一致，0.2 写下的老日志照样能读；payload 由 `parsePlanData` 校验，
 * 坏记录丢弃而不是抛错。
 */
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store'
import type { PluginRecord, PluginRecordType, Session, SessionEvent, SessionSeq } from '@deepseek-ai/dsh-session'
import { PLAN_RECORD_TYPE, type WorksetPlanData } from './types.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:workset/plan': WorksetPlanData
  }
}

/** `plugin:` + 小写斜杠分段；与宿主侧记录语法一致，用来排除其它可忽略事件。 */
const PLUGIN_RECORD_TYPE = /^plugin:[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/u

function isPluginRecordType(type: string): type is PluginRecordType {
  return PLUGIN_RECORD_TYPE.test(type)
}

/** 读一条已提交事件；不是可忽略的 plugin 记录就返回 undefined，调用方按“没有方案”降级。 */
export function readPlanRecord(event: SessionEvent): PluginRecord | undefined {
  const type: string = event.type
  if (event.ignorable !== true || !isPluginRecordType(type)) return undefined
  return { type, seq: event.seq, time: event.time, data: event.data }
}

/** 写一条方案记录，返回它落进日志的 seq。 */
export function writePlanRecord(session: Session, plan: WorksetPlanData): SessionSeq {
  return appendPluginRecord(session, PLAN_RECORD_TYPE, plan)
}
