import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPluginDetail } from '../src/client/plugin-detail.ts'

const ref = { plugin: 'dsh-database', displayName: '数据库', group: 'data', icon: 'plugin-database' }
const entry = {
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  tools: ['db_query', 'db_schema'],
  instances: [{ id: 'conn-1', label: '主库' }],
  instanceArg: 'connection',
  fields: [{ key: 'table', label: '数据表', type: 'text', required: true }],
  registered: true,
  available: true
}
const plan = {
  revision: 3,
  environment: { id: 'local', displayName: '本机' },
  injectedTools: ['db_query', 'db_schema'],
  entries: [{ plugin: 'dsh-database', instance: { id: 'conn-1' }, fields: { table: 'users' }, recordVisible: false, hint: '只查不写' }]
}
const resolve = tool => tool.startsWith('db_')
  ? ref
  : { plugin: 'other', displayName: '未归类工具', group: 'tool', icon: 'plugin-tool-search' }
const steps = [
  {
    index: 1,
    status: 'has-failed',
    calls: [
      { seq: 10, tool: 'db_query', status: 'success', durationMs: 1200, argsRaw: JSON.stringify({ connection: 'conn-1', table: 'users' }), resultBytes: 1024 },
      { seq: 11, tool: 'db_query', status: 'failed', durationMs: 300, argsRaw: JSON.stringify({ connection: 'conn-2' }), failure: { name: 'DatabaseError', code: 'QUERY_FAILED' } }
    ]
  },
  { index: 2, status: 'has-blocked', calls: [{ seq: 12, tool: 'db_schema', status: 'blocked', durationMs: 20, argsRaw: JSON.stringify({ connection: 'conn-1' }), blockCode: 'PARAM_MISMATCH' }] }
]

test('plugin detail aggregates calls by tool and reads instances from args', () => {
  const detail = buildPluginDetail({ ref, entry, plan, turn: 2, steps, resolve })
  assert.equal(detail.totals.calls, 3)
  assert.equal(detail.totals.failed, 1)
  assert.equal(detail.totals.blocked, 1)
  assert.equal(detail.totals.durationMs, 1520)
  assert.equal(detail.tools.length, 2)
  assert.equal(detail.tools.find(tool => tool.name === 'db_query').calls, 2)
  assert.equal(detail.longest.seq, 10)
  assert.equal(detail.planEntry.instance.id, 'conn-1')
  assert.deepEqual(detail.instances, [
    { value: 'conn-1', inPlan: true },
    { value: 'conn-2', inPlan: false }
  ])
})

test('plugin detail keeps an unknown plugin bucket without inventing a plan entry', () => {
  const other = { plugin: 'other', displayName: '未归类工具', group: 'tool', icon: 'plugin-tool-search' }
  const detail = buildPluginDetail({
    ref: other,
    entry: undefined,
    plan,
    turn: 2,
    steps: [{ index: 1, status: 'done', calls: [{ seq: 20, tool: 'mystery_tool', status: 'success', durationMs: 50, argsRaw: '{}' }] }],
    resolve
  })
  assert.equal(detail.totals.calls, 1)
  assert.equal(detail.planEntry, undefined)
  assert.deepEqual(detail.actualTools, ['mystery_tool'])
})
