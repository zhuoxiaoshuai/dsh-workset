import test from 'node:test'
import assert from 'node:assert/strict'
import { WorksetEntries } from '../src/workset/entries.ts'
import { buildWorksetReport, MAX_REPORT_CALLS, REPORT_ARG_CHARS } from '../src/workset/report.ts'

const SESSION = 's-report'
const ev = (type, data, seq, time) => ({ type, seq, time, data })
const planEvent = (data, seq, time) => ({ ...ev('plugin:workset/plan', data, seq, time), ignorable: true })
const retireEvent = (data, seq, time) => ({ ...ev('plugin:workset/retire', data, seq, time), ignorable: true })
const sessionOf = events => ({ id: SESSION, snapshotEvents: () => events })

function registry() {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'db',
    group: '数据',
    label: '数据库',
    tools: ['database_query'],
    fields: [{ key: 'limit', label: '上限', type: 'number', arg: 'limit' }],
  })
  entries.register({ plugin: 'exec', group: '远端', label: '远端执行', tools: ['remote_exec'] })
  return entries
}

const roundOf = (turn = 1, extra = []) => [
  ev('turn/start', { turn }, 1, 1000),
  ev('step/start', { turn, step: 1 }, 2, 1000),
  ev('tool/call', { turn, step: 1, callId: 'a', name: 'database_query', arguments: '{"sql":"select 1"}' }, 3, 1050),
  ev('tool/result', { turn, step: 1, message: { role: 'tool', toolCallId: 'a', isError: false } }, 4, 1250),
  ev('tool/call', { turn, step: 1, callId: 'b', name: 'database_query', arguments: '{"sql":"select 2"}' }, 5, 1260),
  ev('tool/result', { turn, step: 1, message: { role: 'tool', toolCallId: 'b', isError: false } }, 6, 1300),
  ev('tool/call', { turn, step: 1, callId: 'c', name: 'other_tool', arguments: '{"x":1}' }, 7, 1310),
  ev('tool/result', { turn, step: 1, message: { role: 'tool', toolCallId: 'c', isError: false } }, 8, 1350),
  ...extra,
  ev('step/end', { turn, step: 1 }, 50, 1400),
  ev('turn/end', { turn }, 51, 1500),
]

/** 把自增 seq 补齐：插入方案 / 归档事件后日志仍按 seq 单调。 */
const withSeq = list => list.map((item, index) => ({ ...item, seq: index + 1 }))

test('report resolves the latest plan, revision history and coverage from the whole round', () => {
  const base = roundOf()
  const events = withSeq([
    planEvent({ revision: 1, environment: { id: 'local', displayName: '本地' }, injectedTools: ['database_query'], entries: [{ plugin: 'db' }] }, 0, 900),
    planEvent({
      revision: 2,
      environment: { id: 'local', displayName: '本地' },
      injectedTools: ['database_query', 'remote_exec'],
      entries: [{ plugin: 'db', hint: '先查小表', fields: { limit: 10 } }, { plugin: 'exec' }],
      scope: 'strict',
    }, 0, 950),
    ...base,
  ])
  const entries = registry()
  const report = buildWorksetReport(sessionOf(events), entries, { now: 1700000000000 })
  assert.ok(report !== undefined)
  const data = report.data
  assert.equal(data.turn, 1)
  assert.equal(data.plan.revision, 2)
  assert.equal(data.plan.scope, 'strict')
  assert.deepEqual(data.revisions.map(item => item.revision), [1, 2])
  assert.equal(data.revisions[1].entries[0].label, '数据库')
  assert.equal(data.archived, null)
  assert.equal(data.summary.calls, 3)
  assert.equal(data.summary.offPlanCalls, 1)
  assert.deepEqual(data.coverage.planned, [
    { plugin: 'db', label: '数据库', calls: 2, status: 'used' },
    { plugin: 'exec', label: '远端执行', calls: 0, status: 'unused' },
  ])
  assert.equal(data.coverage.offPlan.length, 1)
  assert.equal(data.coverage.offPlan[0].label, 'other')
  assert.equal(data.coverage.offPlan[0].calls, 1)
  assert.equal(data.steps[0].calls[0].plugin, 'db')
  assert.equal(data.steps[0].calls[0].pluginLabel, '数据库')

  const md = report.markdown
  assert.match(md, /^# 工作集执行报告/)
  assert.match(md, /- 方案：修订 2 · 环境 本地（local） · 范围 strict/)
  assert.match(md, /## 一、方案/)
  assert.match(md, /决策提示：先查小表/)
  assert.match(md, /业务参数：上限=10/)
  assert.match(md, /已调用 1\/2：数据库 2 次/)
  assert.match(md, /未调用：远端执行/)
  assert.match(md, /方案外调用：other 1 次/)
  assert.match(md, /`database_query` · 数据库 · 成功/)
  assert.match(md, /- 修订 1 · .*1 个插件/)
  assert.match(md, /- 修订 2 · .*2 个插件.*生效中/)
  assert.match(report.filenameBase, /^workset-report-turn1-\d{8}-\d{4}$/)
})

test('report keeps history but clears the effective plan after retirement', () => {
  const events = withSeq([
    planEvent({
      revision: 3,
      environment: { id: 'local' },
      injectedTools: ['database_query'],
      entries: [{ plugin: 'db' }],
    }, 0, 900),
    ...roundOf(),
    retireEvent({ retiredRevision: 3 }, 0, 1600),
  ])
  const report = buildWorksetReport(sessionOf(events), registry(), { now: 1700000000000 })
  assert.ok(report !== undefined)
  assert.equal(report.data.plan, null)
  assert.deepEqual(report.data.revisions.map(item => item.revision), [3])
  assert.equal(report.data.archived.revision, 3)
  assert.equal(report.data.archived.seq, events.length)
  assert.deepEqual(report.data.coverage.planned, [])
  assert.deepEqual(report.data.coverage.offPlan, [])
  assert.equal(report.data.summary.offPlanCalls, 0)
  assert.match(report.markdown, /无生效方案（修订 3 已于事件 #\d+ 归档）/)
  assert.match(report.markdown, /当前无生效方案/)
  assert.match(report.markdown, /- 修订 3 · .*已归档/)
})

test('report renders blocked calls with code and reason and clips long arguments', () => {
  const longArgs = JSON.stringify({ sql: 'x'.repeat(900) })
  const events = withSeq([
    ev('turn/start', { turn: 2 }, 0, 2000),
    ev('step/start', { turn: 2, step: 1 }, 0, 2000),
    ev('tool/call', { turn: 2, step: 1, callId: 'a', name: 'database_query', arguments: longArgs }, 0, 2010),
    ev('tool/result', { turn: 2, step: 1, message: { role: 'tool', toolCallId: 'a', isError: true }, error: { name: 'ToolError', code: 'PARAM_MISMATCH', reason: '参数超出了方案约定' } }, 0, 2090),
    ev('tool/call', { turn: 2, step: 1, callId: 'b', name: 'database_query', arguments: '{}' }, 0, 2100),
    ev('tool/result', { turn: 2, step: 1, message: { role: 'tool', toolCallId: 'b', isError: true }, error: { name: 'ApprovalError', code: 'APPROVAL_REJECTED', reason: '用户拒绝' } }, 0, 2120),
    ev('step/end', { turn: 2, step: 1 }, 0, 2200),
    ev('turn/end', { turn: 2 }, 0, 2300),
  ])
  const report = buildWorksetReport(sessionOf(events), registry(), { now: 1700000000000 })
  assert.ok(report !== undefined)
  const calls = report.data.steps[0].calls
  assert.equal(calls[0].status, 'blocked')
  assert.equal(calls[0].blockCode, 'PARAM_MISMATCH')
  assert.equal(calls[0].args.length, REPORT_ARG_CHARS)
  assert.equal(calls[0].argsTruncated, true)
  assert.equal(report.data.summary.blocked, 2)
  assert.equal(report.data.summary.failed, 0)
  assert.match(report.markdown, /（PARAM_MISMATCH）/)
  assert.match(report.markdown, /原因：参数超出了方案约定/)
  assert.match(report.markdown, /（APPROVAL_REJECTED）/)
  assert.match(report.markdown, /原因：用户拒绝/)
  // Markdown 里的参数比 JSON 再短：单行且不超过 160 字
  const argLine = report.markdown.split('\n').find(line => line.includes('参数：'))
  assert.ok(argLine !== undefined)
  assert.ok(argLine.length <= '  - 参数：'.length + 160)
})

test('report caps calls at maxCalls, reports the omitted count and stays deterministic', () => {
  const events = withSeq([
    planEvent({ revision: 1, environment: { id: 'local' }, injectedTools: ['database_query', 'remote_exec'], entries: [{ plugin: 'db' }, { plugin: 'exec' }] }, 0, 900),
    ...roundOf(1),
  ])
  const entries = registry()
  const first = buildWorksetReport(sessionOf(events), entries, { now: 1700000000000, maxCalls: 2 })
  const second = buildWorksetReport(sessionOf(events), entries, { now: 1700000000000, maxCalls: 2 })
  assert.ok(first !== undefined && second !== undefined)
  assert.equal(first.markdown, second.markdown)
  assert.deepEqual(first.data, second.data)
  const calls = first.data.steps.flatMap(step => step.calls)
  assert.equal(calls.length, 2)
  assert.deepEqual(first.data.truncated, { callsOmitted: 1 })
  assert.equal(first.data.summary.calls, 3)
  assert.match(first.markdown, /仅收录前 500 条，省略 1 条/)
  // 覆盖度不受截断影响：第三条是方案外调用，仍计入
  assert.equal(first.data.coverage.offPlan.length, 1)
  assert.equal(first.data.coverage.offPlan[0].calls, 1)
  assert.equal(first.data.summary.offPlanCalls, 1)
  assert.equal(MAX_REPORT_CALLS, 500)
})

test('report returns undefined for unknown turns and empty sessions', () => {
  const events = withSeq(roundOf(1))
  const entries = registry()
  assert.equal(buildWorksetReport(sessionOf(events), entries, { turn: 9 }), undefined)
  assert.equal(buildWorksetReport(sessionOf([]), entries), undefined)
  assert.equal(buildWorksetReport(sessionOf(events), entries).data.turn, 1)
})