/**
 * 方案记录的读写口径：读方只看 `ignorable === true` 且类型符合 `plugin:` 语法的记录，
 * 其余一律当作「没有方案」降级，不抛错；写方走 session store，信封由它固定带标记。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { PLAN_RECORD_TYPE, PLUGIN_RECORD_TYPE, readPluginRecord } from '../src/workset/plugin-record.ts'
import { PlanStore, latestPlan } from '../src/workset/plan-store.ts'

const SESSION = 'session-1'

const plan = (over = {}) => ({
  revision: 1,
  environment: { id: 'local' },
  injectedTools: ['database_query'],
  entries: [{ plugin: 'dsh-database', instance: { id: 'order-sit' } }],
  ...over,
})

/** 0.2.3 写下的日志形状：没有 surface 字段，只有 type/seq/time/data + ignorable。 */
const record = (seq, data, over = {}) => ({ type: PLAN_RECORD_TYPE, seq, time: 1000 + seq, data, ignorable: true, ...over })

const sessionOf = events => ({ id: SESSION, snapshotEvents: () => events })

test('plan store reads a log written by the 0.2.3 line without migration', () => {
  const events = [record(1, plan({ revision: 1 })), record(2, plan({ revision: 2, injectedTools: ['a'] }))]
  assert.equal(latestPlan(sessionOf(events)).revision, 2)
  assert.deepEqual(new PlanStore(() => sessionOf(events)).read(SESSION).injectedTools, ['a'])
})

test('other owners records, ordinary events and broken payloads are skipped', () => {
  const events = [
    { type: 'turn/start', seq: 1, time: 1001, data: { turn: 1 } },
    { type: 'plugin:other-plugin/plan', seq: 2, time: 1002, data: plan({ revision: 9 }), ignorable: true },
    record(3, { revision: 'x' }),
    record(4, plan({ revision: 1 })),
  ]
  // 语法上它是一条合法插件记录，只是不属于本插件，所以被方案读取跳过。
  assert.equal(readPluginRecord(events[1]).type, 'plugin:other-plugin/plan')
  assert.equal(latestPlan(sessionOf(events)).revision, 1)
})

test('a record without ignorable reads as no plan instead of throwing', () => {
  const events = [{ type: PLAN_RECORD_TYPE, seq: 1, time: 1001, data: plan() }]
  assert.equal(readPluginRecord(events[0]), undefined)
  assert.equal(latestPlan(sessionOf(events)), undefined)
  const store = new PlanStore(() => sessionOf(events))
  assert.equal(store.read(SESSION), undefined)
  assert.equal(store.nextRevision(SESSION), 1)
})

test('a type outside the plugin record grammar is not a record', () => {
  for (const type of ['plugin:', 'plugin:workset/', 'plugin:Workset/plan', 'plugin:workset plan', 'workset/plan']) {
    assert.equal(readPluginRecord({ type, seq: 1, time: 1001, data: plan(), ignorable: true }), undefined, type)
  }
  assert.ok(PLUGIN_RECORD_TYPE.test(PLAN_RECORD_TYPE))
  assert.ok(PLUGIN_RECORD_TYPE.test('plugin:workset/plan.v2_draft-1'))
})

test('a read record carries only type, seq, time and the committed payload', () => {
  const data = plan()
  assert.deepEqual(readPluginRecord(record(7, data)), { type: PLAN_RECORD_TYPE, seq: 7, time: 1007, data })
})
