import test from 'node:test'
import assert from 'node:assert/strict'
import { WorksetEntries } from '../src/workset/entries.ts'
import { createWorksetGuard } from '../src/workset/guard.ts'
import { PlanStore, latestPlan } from '../src/workset/plan-store.ts'
import { renderPlanPrompt } from '../src/workset/prompt.ts'
import { confirmPlan } from '../src/workset/routes.ts'
import { deriveRound, latestTurn, listRounds, attachDeclarations, declarationFrom, truncateArgs } from '../src/workset/round.ts'
import { summarizeHeader } from '../src/workset/header.ts'
import { isSamePlan, normalizeHint, parsePlanData } from '../src/workset/types.ts'

const SESSION = 'session-1'

/** 只实现 guard 读到的字段；宿主真实执行对象由 pipeline 构造。 */
const execution = (name, args, environment) => ({
  name,
  arguments: args,
  agent: { session: { id: SESSION } },
  ...(environment === undefined ? {} : { environment: { id: environment } }),
})

const localPlan = (over = {}) => ({
  revision: 1,
  environment: { id: 'local' },
  injectedTools: ['database_query'],
  entries: [],
  ...over,
})

test('plan data is validated on read: unknown or malformed payloads are dropped', () => {
  assert.equal(parsePlanData({ revision: 0, environment: { id: 'local' }, injectedTools: [], entries: [] }), undefined)
  assert.equal(parsePlanData({ revision: 1, environment: {}, injectedTools: [], entries: [] }), undefined)
  assert.equal(parsePlanData({ revision: 1, environment: { id: 'local' }, injectedTools: [1], entries: [] }), undefined)
  assert.deepEqual(
    parsePlanData({ revision: 2, environment: { id: 'local', extra: 'x' }, injectedTools: ['a'], entries: [{ plugin: 'p', unknown: true }], junk: true }),
    { revision: 2, environment: { id: 'local' }, injectedTools: ['a'], entries: [{ plugin: 'p' }] },
  )
})

test('decision hints are trimmed to the documented limit', () => {
  assert.equal(normalizeHint('   '), undefined)
  assert.equal(normalizeHint(undefined), undefined)
  assert.equal(normalizeHint('x'.repeat(201)).length, 200)
})

test('environment guard denies a call that leaves the confirmed environment', () => {
  const guard = createWorksetGuard({ planOf: () => localPlan(), entries: new WorksetEntries() })
  assert.equal(guard(execution('database_query', {}, undefined)), undefined)
  const denial = guard(execution('database_query', {}, 'client:remote'))
  assert.equal(denial.info.code, 'ENV_MISMATCH')
  assert.match(denial.reason, /本机/)
})

test('environment guard denies a remote plan executed locally', () => {
  const guard = createWorksetGuard({ planOf: () => localPlan({ environment: { id: 'client:1044603:1', displayName: '测试环境' } }), entries: new WorksetEntries() })
  const denial = guard(execution('database_query', {}, undefined))
  assert.equal(denial.info.code, 'ENV_MISMATCH')
  assert.match(denial.reason, /测试环境/)
})

test('instance guard distinguishes mismatch from an undeclared instance argument', () => {
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', tools: ['database_query'], instanceArg: 'connection' })
  const plan = localPlan({ entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' }, readOnly: true }] })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  assert.equal(guard(execution('database_query', { connection: 'order-test-mysql' })), undefined)
  assert.equal(guard(execution('database_query', { connection: 'prod-main' })).info.code, 'INSTANCE_MISMATCH')
  assert.equal(guard(execution('database_query', {})).info.code, 'INSTANCE_UNKNOWN')
})

test('guard ignores tools that were not injected by the confirmation', () => {
  const guard = createWorksetGuard({ planOf: () => localPlan(), entries: new WorksetEntries() })
  assert.equal(guard(execution('shell_exec', {}, 'client:remote')), undefined)
})

test('prompt section renders the confirmed scope and keeps away from empty plans', () => {
  const text = renderPlanPrompt(localPlan({
    revision: 3,
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' }, readOnly: true, hint: '只在订单库查询' }],
  }))
  assert.match(text, /修订 3/)
  assert.match(text, /本机/)
  assert.match(text, /只读：dsh-database\/order-test-mysql/)
  assert.match(text, /只在订单库查询/)
})

test('confirmation derives injected tools from registered entries and takes the next revision', () => {
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', tools: ['database_query', 'database_catalog'], instanceArg: 'connection' })
  const written = []
  const store = { read: () => undefined, nextRevision: () => 2, write: (_session, plan) => { written.push(plan) } }
  const plan = confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' } }],
    injectedTools: [],
  })
  assert.equal(plan.revision, 2)
  assert.deepEqual(plan.injectedTools, ['database_query', 'database_catalog'])
  assert.equal(written.length, 1)
})

test('plan store reads the newest valid record from the log and caches it', () => {
  const events = [
    { seq: 1, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: [], entries: [] } },
    { seq: 2, type: 'plugin:workset/plan', ignorable: true, data: { broken: true } },
    { seq: 3, type: 'plugin:workset/plan', ignorable: true, data: { revision: 2, environment: { id: 'local' }, injectedTools: ['a'], entries: [] } },
  ]
  const session = { id: SESSION, snapshotEvents: () => events }
  assert.equal(latestPlan(session).revision, 2)
  let scans = 0
  const store = new PlanStore(() => { scans += 1; return session })
  assert.equal(store.read(SESSION).revision, 2)
  assert.equal(store.read(SESSION).revision, 2)
  assert.equal(scans, 1)
})

test('latest plan wins by revision, not by log tail', () => {
  const events = [
    { seq: 1, type: 'plugin:workset/plan', ignorable: true, data: { revision: 2, environment: { id: 'local' }, injectedTools: ['a'], entries: [] } },
    { seq: 2, type: 'plugin:workset/plan', ignorable: true, data: { broken: true } },
    { seq: 3, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: [], entries: [] } },
  ]
  assert.equal(latestPlan({ id: SESSION, snapshotEvents: () => events }).revision, 2)

  const tieEvents = [
    { seq: 1, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: ['a'], entries: [] } },
    { seq: 2, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: ['b'], entries: [] } },
  ]
  assert.deepEqual(latestPlan({ id: SESSION, snapshotEvents: () => tieEvents }).injectedTools, ['b'])
})

const ev = (type, data, seq, time) => ({ type, seq, time, data })

const roundEvents = [
  ev('turn/start', { turn: 3 }, 1, 1000),
  ev('step/start', { turn: 3, step: 1 }, 2, 1000),
  ev('tool/call', { turn: 3, step: 1, callId: 'a', name: 'database_query', arguments: '{"sql":"select 1"}' }, 3, 1050),
  ev('tool/result', { turn: 3, step: 1, message: { role: 'tool', toolCallId: 'a', isError: false } }, 4, 1250),
  ev('step/end', { turn: 3, step: 1 }, 5, 1300),
  ev('step/start', { turn: 3, step: 2 }, 6, 1400),
  ev('tool/call', { turn: 3, step: 2, callId: 'b', name: 'remote_exec', arguments: '{}' }, 7, 1500),
  ev('tool/result', { turn: 3, step: 2, message: { role: 'tool', toolCallId: 'b', isError: true }, error: { name: 'ToolError', code: 'INSTANCE_MISMATCH', reason: '实例对不上' } }, 8, 1700),
  ev('step/end', { turn: 3, step: 2 }, 9, 1750),
  ev('turn/end', { turn: 3 }, 10, 1800),
]

test('round derivation pairs calls with results and keeps relative timings', () => {
  const round = deriveRound(roundEvents)
  assert.equal(round.turn, 3)
  assert.equal(round.open, false)
  assert.equal(round.originEpoch, 1000)
  assert.equal(round.durationMs, 800)
  assert.equal(round.totals.calls, 2)
  assert.deepEqual(round.steps.map(step => step.index), [1, 2])
  const first = round.steps[0]
  assert.equal(first.status, 'done')
  assert.equal(first.calls[0].status, 'success')
  assert.equal(first.calls[0].startedAt, 50)
  assert.equal(first.calls[0].durationMs, 200)
  assert.equal(first.calls[0].argsRaw, '{"sql":"select 1"}')
  assert.deepEqual(round.steps[1].edgeLabel, { text: '1 条结果', failed: false })
  const second = round.steps[1]
  assert.equal(second.status, 'has-blocked')
  assert.equal(second.calls[0].blockCode, 'INSTANCE_MISMATCH')
  assert.equal(second.calls[0].failure.reason, '实例对不上')
})

test('an unfinished turn stays open and its unanswered call is running', () => {
  const open = deriveRound(roundEvents.filter(event => event.seq <= 7))
  assert.equal(open.open, true)
  const last = open.steps.at(-1)
  assert.equal(last.status, 'running')
  assert.equal(last.calls[0].status, 'running')
  assert.equal(last.calls[0].durationMs, null)
})

test('latest turn wins and an empty log yields an empty round', () => {
  assert.equal(latestTurn(roundEvents), 3)
  const empty = deriveRound([])
  assert.equal(empty.turn, null)
  assert.deepEqual(empty.steps, [])
  assert.deepEqual(empty.totals, { calls: 0, failed: 0, blocked: 0 })
})

test('step status follows the documented priority: running beats failed', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'x', name: 'a', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'x', isError: true }, error: { name: 'E' } }, 4, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'y', name: 'b', arguments: '{}' }, 5, 1030),
  ]
  const round = deriveRound(events)
  assert.equal(round.steps[0].status, 'running')
  assert.equal(round.steps[0].calls[0].status, 'failed')
  assert.equal(round.steps[0].calls[1].status, 'running')
  assert.equal(round.steps[0].calls[1].callId, 'y')
})

test('a closed step with an unanswered call reports interrupted at both levels', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'z', name: 'c', arguments: '{}' }, 3, 1010),
    ev('step/end', { turn: 1, step: 1 }, 4, 1100),
    ev('turn/end', { turn: 1 }, 5, 1200),
  ]
  const round = deriveRound(events)
  assert.equal(round.steps[0].calls[0].status, 'interrupted')
  assert.equal(round.steps[0].calls[0].durationMs, null)
  assert.equal(round.steps[0].status, 'interrupted')
  assert.equal(round.steps[0].calls[0].callId, 'z')
})

test('round index summarises every turn, newest first', () => {
  const turns = listRounds(roundEvents)
  assert.deepEqual(turns.map(item => item.turn), [3])
  assert.equal(turns[0].steps, 2)
  assert.equal(turns[0].calls, 2)
  assert.equal(turns[0].failed, 0)
  assert.equal(turns[0].blocked, 1)
  assert.equal(turns[0].open, false)
  assert.equal(turns[0].durationMs, 800)
})

test('round index skips turns without any turn-tagged event', () => {
  assert.deepEqual(listRounds([]), [])
  assert.deepEqual(listRounds([ev('system/message', { text: 'x' }, 1, 1)]), [])
})

test('declarations come from tool schemas and are skipped when absent', () => {
  assert.equal(declarationFrom(undefined), undefined)
  assert.equal(declarationFrom({ description: '', parameters: {} }), undefined)
  assert.deepEqual(
    declarationFrom({ description: 'query rows', parameters: { properties: { sql: { type: 'string', description: 'SQL text' }, limit: { type: 'number' } }, required: ['sql'] } }),
    { description: 'query rows', params: [
      { name: 'sql', type: 'string', required: true, description: 'SQL text' },
      { name: 'limit', type: 'number', required: false },
    ] }
  )
  const round = attachDeclarations(deriveRound(roundEvents), tool => tool === 'database_query' ? { description: 'q', params: [] } : undefined)
  assert.equal(round.steps[0].calls[0].declaration.description, 'q')
  assert.equal(round.steps[1].calls[0].declaration, undefined)
})

test('request header summary exposes names and sizes only', () => {
  const events = [
    ev('request/header', { header: { config: { model: 'deepseek-chat', temperature: 0.3 }, tools: [{ name: 'database_query', description: 'x', parameters: {} }] }, reason: 'initial' }, 1, 1000),
  ]
  const summary = summarizeHeader(events)
  assert.deepEqual(summary.fields.map(field => field.path), ['config.model', 'config.temperature'])
  assert.equal(summary.toolCount, 1)
  assert.equal(summary.tools[0].name, 'database_query')
  assert.equal(JSON.stringify(summary).includes('deepseek-chat'), false)
  assert.equal(summary.at.seq, 1)
  assert.equal(summarizeHeader(events, 0).at, null)
})

test('isSamePlan normalizes entries and ignores tool order', () => {
  const plan = {
    revision: 1,
    environment: { id: 'local' },
    injectedTools: ['a', 'b'],
    entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, readOnly: true, hint: '只查询' }]
  }
  const sameInput = {
    environment: { id: 'local' },
    injectedTools: ['b', 'a'],
    entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, readOnly: true, hint: '只查询' }]
  }
  assert.equal(isSamePlan(plan, sameInput), true)
  assert.equal(isSamePlan(undefined, sameInput), false)

  const eA = { plugin: 'dsh-database', instance: { id: 'inst-1' } }
  const eB = { plugin: 'dsh-remote-exec', instance: { id: 'host-1' } }
  assert.equal(isSamePlan({ ...plan, entries: [eA, eB] }, { ...sameInput, entries: [eB, eA] }), true)

  assert.equal(isSamePlan(plan, { ...sameInput, environment: { id: 'remote' } }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database', instance: { id: 'inst-2' } }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-api-workbench', instance: { id: 'inst-1' }, readOnly: true, hint: '只查询' }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, readOnly: false }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, hint: '改提示' }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, injectedTools: ['a'] }), false)
})

test('confirm with an unchanged plan reuses the existing revision', () => {
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', tools: ['database_query'], instanceArg: 'connection' })
  const existing = {
    revision: 1,
    environment: { id: 'local' },
    injectedTools: ['database_query'],
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' } }]
  }
  const written = []
  const store = {
    read: () => existing,
    nextRevision: () => 2,
    write: (_session, plan) => { written.push(plan) }
  }
  const plan = confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' } }],
    injectedTools: ['database_query'],
  })
  assert.equal(plan.revision, 1)
  assert.equal(written.length, 0)
})

test('argsRaw stays within 4096 characters', () => {
  const out = truncateArgs('x'.repeat(5000), 4096)
  assert.equal(out.length, 4096)
  assert.equal(out.at(-1), '…')
  assert.equal(truncateArgs('{}', 4096), '{}')
  assert.equal(truncateArgs('x'.repeat(4096), 4096).length, 4096)
})
