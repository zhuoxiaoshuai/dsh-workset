import test from 'node:test'
import assert from 'node:assert/strict'
import { deriveRound, sliceRound } from '../src/workset/round.ts'
import { canMerge, mergeRound, sameRound } from '../src/client/round-merge.ts'
import { filterSteps, offPlanPluginsOf, presetPluginsOf } from '../src/client/record-page.ts'

const ev = (type, data, seq, time) => ({ type, seq, time, data })

const events = [
  ev('turn/start', { turn: 3 }, 1, 1000),
  ev('step/start', { turn: 3, step: 1 }, 2, 1000),
  ev('tool/call', { turn: 3, step: 1, callId: 'a', name: 'database_query', arguments: '{"sql":"select 1"}' }, 3, 1050),
  ev('tool/result', { turn: 3, step: 1, message: { role: 'tool', toolCallId: 'a', isError: false } }, 4, 1250),
  ev('step/end', { turn: 3, step: 1 }, 5, 1300),
  ev('step/start', { turn: 3, step: 2 }, 6, 1400),
  ev('tool/call', { turn: 3, step: 2, callId: 'b', name: 'remote_exec', arguments: '{}' }, 7, 1500),
  ev('tool/result', { turn: 3, step: 2, message: { role: 'tool', toolCallId: 'b', isError: false } }, 8, 1700),
  ev('step/end', { turn: 3, step: 2 }, 9, 1750),
  ev('turn/end', { turn: 3 }, 10, 1800),
]

const upto = seq => events.filter(event => event.seq <= seq)

test('每一步记下自己最后的事件 seq，轮次记整轮游标', () => {
  const round = deriveRound(events)
  assert.equal(round.lastSeq, 10)
  assert.deepEqual(round.steps.map(step => step.lastSeq), [5, 9])
})

test('增量只回传 since 之后变过的步骤，并把紧随其后的一步一起带上', () => {
  const round = deriveRound(events)
  assert.deepEqual(sliceRound(round, 0).replaced, [1, 2])
  // 第 1 步的 step/end 在 seq 5：它变了，箭头标注也跟着变，所以第 2 步要一起回传
  assert.deepEqual(sliceRound(round, 4).replaced, [1, 2])
  assert.deepEqual(sliceRound(round, 5).replaced, [2])
  assert.deepEqual(sliceRound(round, 9).replaced, [])
  const tail = sliceRound(round, 5)
  assert.deepEqual(tail.round.steps.map(step => step.index), [2])
  // 轮次级字段始终是整轮的当前值，不受切片影响
  assert.equal(tail.round.totals.calls, 2)
  assert.equal(tail.round.open, false)
  assert.equal(tail.round.turn, 3)
})

test('合并增量时没变的步骤保持原对象引用', () => {
  const first = deriveRound(upto(4))
  const second = deriveRound(upto(7))
  const ahead = deriveRound(upto(9))

  const step1 = mergeRound(first, second, { since: first.lastSeq, replaced: sliceRound(second, first.lastSeq).replaced })
  assert.deepEqual(step1.steps.map(step => step.index), [1, 2])
  assert.equal(step1.steps[0], second.steps[0])

  const step2 = mergeRound(second, ahead, { since: second.lastSeq, replaced: sliceRound(ahead, second.lastSeq).replaced })
  assert.equal(step2.steps[0], second.steps[0])
  assert.notEqual(step2.steps[1], second.steps[1])
  assert.equal(step2.steps.length, 2)
})

test('一条都没变时只换轮次级字段，步骤数组继续复用', () => {
  const round = deriveRound(upto(7))
  const merged = mergeRound(round, { ...round, lastSeq: 99 }, { since: round.lastSeq, replaced: [] })
  assert.equal(merged.steps, round.steps)
  assert.equal(merged.lastSeq, 99)
})

test('换轮次或收口翻转时不做增量合并', () => {
  const open = deriveRound(upto(7))
  assert.equal(canMerge(open, deriveRound(upto(10))), false)
  assert.equal(canMerge(open, { ...open, turn: 4 }), false)
  assert.equal(canMerge(open, deriveRound(upto(9))), true)
})

test('只有耗时这类派生量变化时不算需要重渲染', () => {
  const round = deriveRound(upto(7))
  assert.equal(sameRound(round, round), true)
  assert.equal(sameRound(round, { ...round, durationMs: 12_345 }), true)
  assert.equal(sameRound(round, { ...round, totals: { ...round.totals, calls: round.totals.calls + 1 } }), false)
  assert.equal(sameRound(round, { ...round, open: false }), false)
  assert.equal(sameRound(round, { ...round, steps: [...round.steps, round.steps[0]] }), false)
  assert.equal(sameRound(round, { ...round, lastSeq: round.lastSeq + 1 }), false)
})

const plan = {
  revision: 1,
  environment: { id: 'local' },
  injectedTools: [],
  entries: [{ plugin: 'dsh-database' }, { plugin: 'dsh-remote-exec' }]
}

test('记录页只把预设里选中的插件当自己人', () => {
  const preset = presetPluginsOf(plan)
  assert.deepEqual([...preset], ['dsh-database', 'dsh-remote-exec'])
  assert.equal(presetPluginsOf(null), null)
  assert.equal(presetPluginsOf({ ...plan, entries: [] }), null)
  assert.deepEqual(offPlanPluginsOf(['dsh-database', 'other'], preset), ['other'])
  assert.deepEqual(offPlanPluginsOf(['other'], null), [])
})

const ref = (plugin, displayName, group = 'tool') => ({ plugin, displayName, group, icon: 'plugin-tool-search' })
const resolve = tool => tool === 'database_query'
  ? ref('dsh-database', '数据库', 'data')
  : ref('other', '未归类工具')
const step = (index, calls) => ({ index, status: 'done', startedAt: 0, durationMs: 1, calls })

test('裁剪时没被动到的步骤保留原对象引用，memo 才有机会跳过', () => {
  const pure = step(1, [{ seq: 1, tool: 'database_query', status: 'success' }])
  const mixed = step(2, [
    { seq: 2, tool: 'database_query', status: 'success' },
    { seq: 3, tool: 'history_list', status: 'success' },
  ])
  const source = [pure, mixed]
  assert.equal(filterSteps(source, new Set(), resolve), source)
  const out = filterSteps(source, new Set(['other']), resolve)
  assert.equal(out[0], pure)
  assert.notEqual(out[1], mixed)
  assert.deepEqual(out[1].calls.map(call => call.seq), [2])
})

test('同一份步骤换一个新数组再裁一次，裁出来仍是同一个对象', () => {
  const mixed = step(2, [
    { seq: 2, tool: 'database_query', status: 'success' },
    { seq: 3, tool: 'history_list', status: 'success' },
  ])
  const hide = new Set(['other'])
  const first = filterSteps([mixed], hide, resolve)
  const second = filterSteps([mixed], hide, resolve)
  assert.equal(first[0], second[0])
  // 口径变了（换插件筛选）就要重裁，不能沿用旧结果
  const other = filterSteps([mixed], new Set(['dsh-database']), resolve)
  assert.notEqual(other[0], first[0])
})