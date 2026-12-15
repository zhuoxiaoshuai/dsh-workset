import test from 'node:test'
import assert from 'node:assert/strict'
import { fitPxPerMs, hiddenPluginsOf, filterSteps } from '../src/client/record-page.ts'

const ref = (plugin, displayName, group = 'code') => ({ plugin, displayName, group, icon: 'plugin-tool-search' })
const resolve = tool => tool.startsWith('database') ? ref('dsh-database', '数据库', 'data') : ref('dsh-remote-exec', '远程执行')

const step = (index, calls) => ({ index, status: 'done', startedAt: index * 100, durationMs: 50, calls })

// 插件过滤条（PluginFilterBar / pluginTotals）随本轮改版从记录页移除，只留预设开关与时间轴刻度。

test('timeline fits a 30-second round into the visible lane width', () => {
  assert.equal(fitPxPerMs(30_000, 500, 0.04), (500 - 40) / 30_000)
  assert.equal(fitPxPerMs(1_000, 500, 0.04), 0.04)
  assert.equal(fitPxPerMs(0, 500, 0.04), 0.04)
})

test('preset recordVisible=false hides only that plugin and drops empty steps', () => {
  assert.deepEqual(hiddenPluginsOf({ entries: [{ plugin: 'dsh-database', recordVisible: false }, { plugin: 'dsh-remote-exec' }] }), ['dsh-database'])
  assert.deepEqual(hiddenPluginsOf(null), [])
  const source = [
    step(1, [{ seq: 1, tool: 'database_query', status: 'success' }]),
    step(2, [{ seq: 2, tool: 'remote_exec', status: 'success' }]),
  ]
  const filtered = filterSteps(source, new Set(['dsh-database']), resolve)
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].index, 2)
  assert.deepEqual(filtered[0].calls.map(call => call.tool), ['remote_exec'])
})

test('hiding a plugin does not create zero-call rows', () => {
  const source = [
    step(1, [
      { seq: 1, tool: 'database_query', status: 'success' },
      { seq: 2, tool: 'remote_exec', status: 'success' },
    ]),
  ]
  const filtered = filterSteps(source, new Set(['dsh-database']), resolve)
  assert.equal(filtered[0].calls.length, 1)
  assert.equal(filtered.some(item => item.calls.some(call => call.tool === 'database_query')), false)
})
