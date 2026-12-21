import test from 'node:test'
import assert from 'node:assert/strict'
import { fitPxPerMs, pluginTotals, hiddenPluginsOf, filterSteps, hidesAllCalls, hiddenChoiceOf, rememberHiddenChoice, usedPluginsOf } from '../src/client/record-page.ts'

const ref = (plugin, displayName, group = 'code') => ({ plugin, displayName, group, icon: 'plugin-tool-search' })
const resolve = tool => tool.startsWith('database') ? ref('dsh-database', '数据库', 'data') : ref('dsh-remote-exec', '远程执行')

const step = (index, calls) => ({ index, status: 'done', startedAt: index * 100, durationMs: 50, calls })

test('plugin totals aggregate calls and failures per plugin', () => {
  const totals = pluginTotals([
    step(1, [
      { seq: 1, tool: 'database_query', status: 'success' },
      { seq: 2, tool: 'database_query', status: 'failed' },
    ]),
    step(2, [{ seq: 3, tool: 'remote_exec', status: 'success' }]),
  ], resolve)
  assert.deepEqual(totals.map(item => [item.plugin, item.calls, item.failed]), [
    ['dsh-database', 2, 1],
    ['dsh-remote-exec', 1, 0],
  ])
})

test('plugin totals ignore empty steps and sort by call count', () => {
  const totals = pluginTotals([
    step(1, []),
    step(2, [{ seq: 1, tool: 'remote_exec', status: 'success' }]),
    step(3, [
      { seq: 2, tool: 'database_query', status: 'success' },
      { seq: 3, tool: 'database_query', status: 'success' },
    ]),
  ], resolve)
  assert.equal(totals[0].plugin, 'dsh-database')
  assert.equal(totals[0].calls, 2)
  assert.equal(totals.length, 2)
})

test('plugin totals keep the tool names, including the unclassified bucket', () => {
  const multi = tool => tool === 'catalog_search'
    ? ref('dsh-tool-search', '工具检索', 'tool')
    : tool === 'request_get'
      ? ref('dsh-api-workbench', '接口调试', 'api')
      : ref('other', '未归类工具', 'tool')
  const totals = pluginTotals([
    step(1, [
      { seq: 1, tool: 'catalog_search', status: 'success' },
      { seq: 2, tool: 'request_get', status: 'success' },
      { seq: 3, tool: 'history_list', status: 'success' },
    ]),
  ], multi)
  assert.deepEqual(totals.map(item => item.tools), [['catalog_search'], ['request_get'], ['history_list']])
  assert.equal(totals.find(item => item.plugin === 'other')?.label, '未归类工具')
})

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
  assert.equal(pluginTotals(filtered, resolve).some(item => item.plugin === 'dsh-database'), false)
})

test('preset hiding every call of the round is detected for auto reveal', () => {
  const source = [
    step(1, [{ seq: 1, tool: 'remote_exec', status: 'success' }]),
    step(2, [{ seq: 2, tool: 'some_tool', status: 'failed' }]),
  ]
  assert.equal(hidesAllCalls(source, ['dsh-remote-exec'], resolve), true)
  assert.equal(hidesAllCalls(source, ['dsh-database'], resolve), false)
  assert.equal(hidesAllCalls(source, ['dsh-remote-exec', 'dsh-database'], resolve), true)
  assert.equal(hidesAllCalls(source, [], resolve), false)
  assert.equal(hidesAllCalls([step(1, [])], ['dsh-remote-exec'], resolve), false)
})

test('hidden choice is remembered per session across remounts', () => {
  assert.equal(hiddenChoiceOf('session-a'), undefined)
  rememberHiddenChoice('session-a', 'show')
  assert.equal(hiddenChoiceOf('session-a'), 'show')
  assert.equal(hiddenChoiceOf('session-b'), undefined)
  rememberHiddenChoice('session-a', 'hide')
  assert.equal(hiddenChoiceOf('session-a'), 'hide')
})

test('used plugins count calls across the whole round, sorted by call count', () => {
  const source = [
    step(1, [
      { seq: 1, tool: 'database_query', status: 'success' },
      { seq: 2, tool: 'remote_exec', status: 'blocked' },
      { seq: 3, tool: 'database_query', status: 'success' },
    ]),
  ]
  assert.deepEqual(usedPluginsOf(source, resolve), [
    { plugin: 'dsh-database', label: '数据库', calls: 2 },
    { plugin: 'dsh-remote-exec', label: '远程执行', calls: 1 },
  ])
})

test('used plugins keep unknown sources and fall back to labelOf', () => {
  const source = [
    step(1, [{ seq: 1, tool: 'database_query', status: 'success' }]),
    step(2, [{ seq: 2, tool: 'mystery_tool', status: 'success' }]),
  ]
  const mixedResolve = tool => tool.startsWith('database')
    ? ref('dsh-database', '数据库', 'data')
    : tool === 'mystery_tool'
      ? { plugin: 'auto:mystery', displayName: 'mystery', group: 'tool', icon: 'plugin-tool-search' }
      : ref('dsh-remote-exec', '远程执行')
  assert.deepEqual(usedPluginsOf(source, mixedResolve, plugin => plugin === 'dsh-remote-exec' ? '远程执行' : undefined), [
    { plugin: 'dsh-database', label: '数据库', calls: 1 },
    { plugin: 'auto:mystery', label: 'mystery', calls: 1 },
  ])
})

