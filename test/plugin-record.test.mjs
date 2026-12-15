import test from 'node:test'
import assert from 'node:assert/strict'
import { latestPlan, planAt } from '../src/workset/plan-store.ts'
import { readPlanRecord } from '../src/workset/plugin-record.ts'

/** 0.2.3 写下的记录形状：type / seq / time / data / ignorable。 */
const record = (seq, revision) => ({
  type: 'plugin:workset/plan',
  seq,
  time: 1_700_000_000_000 + seq,
  ignorable: true,
  data: {
    revision,
    environment: { id: 'local' },
    injectedTools: ['db_query'],
    entries: [{ plugin: 'database', instance: { id: 'mysql-main' } }],
  },
})

const sessionOf = events => ({ snapshotEvents: () => events })

test('reads plans written by 0.2.3 from the session log', () => {
  const session = sessionOf([record(3, 1), record(7, 2)])
  assert.equal(latestPlan(session)?.revision, 2)
  assert.equal(planAt(session, 3)?.plan.revision, 1)
  assert.equal(planAt(session, 2), undefined)
})

test('one-plugin-record per event; other events and malformed payloads are skipped', () => {
  const broken = { ...record(5, 9), data: { revision: 9, environment: {}, injectedTools: [] } }
  const foreign = { type: 'plugin:other/state', seq: 6, time: 0, ignorable: true, data: {} }
  const message = { type: 'user/message', seq: 7, time: 0, data: { message: {} } }
  const session = sessionOf([record(4, 1), broken, foreign, message])
  assert.equal(latestPlan(session)?.revision, 1)
})

test('a plugin: event without the ignorable marker reads as no plan instead of throwing', () => {
  const noMarker = { ...record(8, 5) }
  delete noMarker.ignorable
  const session = sessionOf([noMarker])
  assert.equal(latestPlan(session), undefined)
  assert.equal(readPlanRecord(noMarker), undefined)
})

test('readPlanRecord exposes type / seq / time / data only', () => {
  const parsed = readPlanRecord(record(11, 3))
  assert.deepEqual(Object.keys(parsed).sort(), ['data', 'seq', 'time', 'type'])
  assert.equal(parsed.type, 'plugin:workset/plan')
  assert.equal(parsed.seq, 11)
})
