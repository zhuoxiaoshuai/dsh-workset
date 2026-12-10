import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultTargetId, targetOptions, targetSummary } from '../src/client/targets.ts'

const entry = instances => ({
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  tools: ['database_query'],
  instances,
  registered: true,
  targetRegistered: true,
  available: true,
})

test('target options keep environment as the secondary line', () => {
  const options = targetOptions(entry([
    { id: 'order-sit', label: '订单库 · SIT', environment: 'sit', children: [{ id: 'orders', label: 'orders' }] },
    { id: 'order-uat', label: '订单库 · UAT', environment: 'uat' },
  ]))
  assert.equal(options.length, 2)
  assert.deepEqual(options[0], {
    value: 'order-sit', label: '订单库 · SIT', sub: 'SIT',
    children: [{ value: 'orders', label: 'orders' }],
  })
  assert.equal(options[1].sub, 'UAT')
})

test('single target is auto-selected; multiple targets stay empty', () => {
  assert.equal(defaultTargetId(targetOptions(entry([{ id: 'only', label: '唯一连接' }]))), 'only')
  assert.equal(defaultTargetId(targetOptions(entry([
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ]))), null)
  assert.equal(defaultTargetId(targetOptions(null)), null)
})

test('block summary reads as a value next to the 目标 label', () => {
  const options = targetOptions(entry([
    { id: 'a', label: '订单库 · SIT' },
    { id: 'b', label: '用户库 · UAT' },
  ]))
  // 多选不说「2 个目标」，否则会和左侧标签读成「目标 2 个目标」
  assert.equal(targetSummary([{ id: 'a', children: [] }, { id: 'b', children: [] }], options), '已选 2 个')
  assert.equal(targetSummary([{ id: 'a', children: ['orders'] }], options), '订单库 · SIT · 1 库')
  assert.equal(targetSummary([], options), null)
})
