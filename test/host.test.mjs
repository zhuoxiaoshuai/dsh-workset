import test from 'node:test'
import assert from 'node:assert/strict'
import { WorksetEntries, validateFieldValues } from '../src/workset/entries.ts'
import { mergeCatalog } from '../src/workset/discover.ts'
import { createWorksetGuard } from '../src/workset/guard.ts'
import { PlanStore, latestPlan, planAt } from '../src/workset/plan-store.ts'
import { renderPlanPrompt } from '../src/workset/prompt.ts'
import { confirmPlan } from '../src/workset/routes.ts'
import { BLOCK_CODES, deriveRound, latestTurn, listRounds, attachDeclarations, declarationFrom, truncateArgs } from '../src/workset/round.ts'
import { buildCallDetail } from '../src/workset/call-detail.ts'
import { buildStepDetail } from '../src/workset/step-detail.ts'
import { scopeHeaderTools, summarizeHeader } from '../src/workset/header.ts'
import { isSamePlan, normalizeHint, parsePlanData } from '../src/workset/types.ts'

const SESSION = 'session-1'

/** 只实现 guard 读到的字段；宿主真实执行对象由 pipeline 构造（`host` 缺省即本机）。 */
const execution = (name, args, host) => ({
  name,
  arguments: args,
  agent: { session: { id: SESSION } },
  ...(host === undefined ? {} : { host: { id: host } }),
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
  assert.deepEqual(
    parsePlanData({
      revision: 2, environment: { id: 'local' }, injectedTools: ['a'],
      entries: [{ plugin: 'p', instances: [{ id: 'c1', children: ['db1', 'db2'] }, { id: 'c2' }] }],
    }),
    {
      revision: 2, environment: { id: 'local' }, injectedTools: ['a'],
      entries: [{
        plugin: 'p',
        instance: { id: 'c1', children: ['db1', 'db2'] },
        instances: [{ id: 'c1', children: ['db1', 'db2'] }, { id: 'c2' }],
      }],
    },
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

test('catalog merge keeps declared instances and resolves function sources per request', () => {
  const entries = new WorksetEntries()
  let live = 2
  entries.register({
    plugin: 'dsh-database', group: '数据', tools: ['database_query'], instanceArg: 'connectionId',
    instances: () => [
      { id: 'order-sit', label: '订单库 · SIT', environment: 'sit', children: [{ id: 'orders', label: 'orders' }] },
      { id: 'order-uat', label: '订单库 · UAT', environment: 'uat' },
    ].slice(0, live),
  })
  const first = mergeCatalog(entries.list(), [])
  assert.equal(first[0].instances.length, 2)
  assert.equal(first[0].instances[0].environment, 'sit')
  assert.deepEqual(first[0].instances[0].children, [{ id: 'orders', label: 'orders' }])
  assert.equal(first[0].instanceArg, 'connectionId')
  live = 0
  assert.equal(mergeCatalog(entries.list(), [])[0].instances.length, 0)
})

test('declared business fields survive catalog merge and keep their option values', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: '数据',
    label: '数据库',
    category: 'database',
    tools: ['database_execute_sql', 'database_catalog'],
    fields: [
      { key: 'schema', label: '默认 Schema', type: 'text', arg: 'schema', tools: ['database_execute_sql'] },
      { key: 'limit', label: '行数上限', type: 'number', default: 200, min: 1, max: 10000 },
      { key: 'publish', label: '结果发布', type: 'select', default: 'workbench', options: ['workbench', { value: 'model', label: '仅模型' }] },
      { key: 'brief', label: '表结构摘要', type: 'switch', default: true },
    ],
  })
  const catalog = mergeCatalog(entries.list(), [])
  assert.equal(catalog[0].label, '数据库')
  assert.equal(catalog[0].category, 'database')
  assert.equal(catalog[0].fields.length, 4)
  assert.deepEqual(catalog[0].fields[2].options.map(option => option.value), ['workbench', 'model'])
  assert.equal(catalog[0].fields[2].options[1].label, '仅模型')
  assert.equal(catalog[0].fields[1].default, 200)
})

test('field validation catches required, type and option errors', () => {
  const fields = [
    { key: 'schema', label: 'Schema', type: 'text', required: true },
    { key: 'limit', label: '上限', type: 'number', min: 1, max: 100 },
    { key: 'publish', label: '发布', type: 'select', options: [{ value: 'workbench', label: '工作台' }, { value: 'model', label: '仅模型' }] },
  ]
  const missing = validateFieldValues(fields, { limit: 10 })
  assert.equal(missing.issues[0].code, 'FIELD_REQUIRED')
  const wrongType = validateFieldValues(fields, { schema: 'public', limit: '10' })
  assert.equal(wrongType.issues[0].code, 'FIELD_INVALID')
  const wrongOption = validateFieldValues(fields, { schema: 'public', publish: 'prod' })
  assert.equal(wrongOption.issues[0].code, 'FIELD_OPTION_UNKNOWN')
  const ok = validateFieldValues(fields, { schema: 'public', limit: 10, publish: 'model', junk: true })
  assert.deepEqual(ok.values, { schema: 'public', limit: 10, publish: 'model' })
  assert.deepEqual(ok.unknown, ['junk'])
})

test('confirmation rejects a plan whose registered field is required but missing', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: '数据',
    tools: ['database_execute_sql'],
    fields: [{ key: 'schema', label: 'Schema', type: 'text', required: true }],
  })
  const store = { read: () => undefined, nextRevision: () => 1, write: () => {} }
  assert.throws(() => confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database' }],
    injectedTools: [],
  }), /必填/)
})

test('prompt renders business fields and skips expose=none', () => {
  const fields = [
    { key: 'schema', label: '默认 Schema', type: 'text', expose: 'prompt' },
    { key: 'limit', label: '行数上限', type: 'number', expose: 'prompt' },
    { key: 'secret', label: '内部值', type: 'text', expose: 'none' },
  ]
  const text = renderPlanPrompt(localPlan({
    entries: [{ plugin: 'dsh-database', fields: { schema: 'order_sit', limit: 200, secret: 'hidden' } }],
  }), () => 'connectionId', () => fields)
  assert.match(text, /业务参数/)
  assert.match(text, /默认 Schema=order_sit/)
  assert.match(text, /行数上限=200/)
  assert.doesNotMatch(text, /内部值=hidden/)
})

test('parameter guard rejects an arg that differs from the confirmed field', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: '数据',
    tools: ['database_execute_sql'],
    fields: [{ key: 'limit', label: '行数上限', type: 'number', arg: 'limit', tools: ['database_execute_sql'] }],
  })
  const plan = localPlan({
    injectedTools: ['database_execute_sql'],
    entries: [{ plugin: 'dsh-database', fields: { limit: 200 } }],
  })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  assert.equal(guard(execution('database_execute_sql', { limit: 200 })), undefined)
  assert.equal(guard(execution('database_execute_sql', {})), undefined)
  assert.equal(guard(execution('database_execute_sql', { limit: 100 })).info.code, 'PARAM_MISMATCH')
})


test('instance guard distinguishes mismatch from an undeclared instance argument', () => {
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', tools: ['database_query'], instanceArg: 'connection' })
  const plan = localPlan({ entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' } }] })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  assert.equal(guard(execution('database_query', { connection: 'order-test-mysql' })), undefined)
  assert.equal(guard(execution('database_query', { connection: 'prod-main' })).info.code, 'INSTANCE_MISMATCH')
  assert.equal(guard(execution('database_query', {})).info.code, 'INSTANCE_UNKNOWN')
})

test('instance guard accepts any selected target and enforces child selection', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database', group: '数据', tools: ['database_query'],
    instanceArg: 'connectionId', childArg: 'schema',
  })
  const plan = localPlan({
    entries: [{
      plugin: 'dsh-database',
      instances: [
        { id: 'orders', children: ['orders', 'orders_archive'] },
        { id: 'users' },
      ],
    }],
  })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  assert.equal(guard(execution('database_query', { connectionId: 'orders', schema: 'orders' })), undefined)
  assert.equal(guard(execution('database_query', { connectionId: 'orders' })), undefined)
  assert.equal(guard(execution('database_query', { connectionId: 'users' })), undefined)
  assert.equal(guard(execution('database_query', { connectionId: 'orders', schema: 'prod' })).info.code, 'PARAM_MISMATCH')
  assert.equal(guard(execution('database_query', { connectionId: 'prod' })).info.code, 'INSTANCE_MISMATCH')
  assert.equal(guard(execution('database_query', {})).info.code, 'INSTANCE_UNKNOWN')
})

test('instance guard rejects an explicit child when the target selected no child database', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database', group: '数据', tools: ['database_query'],
    instanceArg: 'connectionId', childArg: 'schema',
  })
  const plan = localPlan({
    entries: [{
      plugin: 'dsh-database',
      instances: [{ id: 'orders', children: ['orders'] }, { id: 'users' }],
    }],
  })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  assert.equal(guard(execution('database_query', { connectionId: 'orders', schema: 'orders' })), undefined)
  assert.equal(guard(execution('database_query', { connectionId: 'orders', schema: 'prod' })).info.code, 'PARAM_MISMATCH')
  // 目标下没选库时，不传子库仍按默认库放行；显式传子库等于绕过用户的选择，必须拒绝。
  assert.equal(guard(execution('database_query', { connectionId: 'users' })), undefined)
  const denial = guard(execution('database_query', { connectionId: 'users', schema: 'prod' }))
  assert.equal(denial.info.code, 'PARAM_MISMATCH')
  assert.match(denial.reason, /users/)
  assert.match(denial.reason, /没选库/)
})

test('instance guard still accepts the child value the plan confirmed as a plugin field', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database', group: '数据', tools: ['database_execute_sql'],
    instanceArg: 'connectionId', childArg: 'schema',
    fields: [{ key: 'schema', label: '默认 Schema', type: 'text', arg: 'schema', tools: ['database_execute_sql'] }],
  })
  const plan = localPlan({
    injectedTools: ['database_execute_sql'],
    entries: [{ plugin: 'dsh-database', instances: [{ id: 'users' }], fields: { schema: 'public' } }],
  })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  // 方案在插件级确认过这个参数（全局默认 schema），值一致时仍算按方案执行。
  assert.equal(guard(execution('database_execute_sql', { connectionId: 'users', schema: 'public' })), undefined)
  assert.equal(guard(execution('database_execute_sql', { connectionId: 'users', schema: 'other' })).info.code, 'PARAM_MISMATCH')
})

test('confirmation rejects an entry that leaves a target-declaring plugin without targets', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database', group: '数据', tools: ['database_query'], instanceArg: 'connectionId',
    instances: [{ id: 'orders', label: '订单库' }],
  })
  const written = []
  const store = { read: () => undefined, nextRevision: () => 2, write: (_session, plan) => { written.push(plan) } }
  // 声明了目标清单的插件在确认时就必须选好目标；实例层不再替它兜底核对。
  assert.throws(() => confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database' }],
    injectedTools: [],
  }), error => error.status === 400 && error.code === 'target-invalid' && /需要选择目标/.test(error.message))
  assert.equal(written.length, 0)

  // 声明了目标清单但当前一个目标都没有：说明「先添加目标」，而不是让人在空清单里找。
  entries.register({ plugin: 'dsh-empty', group: '数据', tools: ['empty_query'], instanceArg: 'connectionId', instances: [] })
  assert.throws(() => confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-empty' }],
    injectedTools: [],
  }), error => error.status === 400 && error.code === 'target-invalid' && /没有可用目标/.test(error.message))

  // 没有目标清单的插件（自动发现项）不受这条约束。
  assert.deepEqual(confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'auto:team' }],
    injectedTools: [],
  }).entries, [{ plugin: 'auto:team' }])

  // 选了目标的既有流程不受影响。
  assert.deepEqual(confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database', instances: [{ id: 'orders' }] }],
    injectedTools: [],
  }).entries[0].instances, [{ id: 'orders' }])
})

test('prompt renders every selected target and its child databases', () => {
  const text = renderPlanPrompt(localPlan({
    entries: [{
      plugin: 'dsh-database',
      instances: [
        { id: 'orders', children: ['orders', 'orders_archive'] },
        { id: 'users' },
      ],
    }],
  }), plugin => plugin === 'dsh-database' ? 'connectionId' : undefined, () => [], plugin => plugin === 'dsh-database' ? 'schema' : undefined)
  assert.match(text, /connectionId=orders（schema=orders、orders_archive）/)
  assert.match(text, /connectionId=users/)
})


test('confirmation rejects a target or child database missing from the registered list', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database', group: '数据', tools: ['database_query'], instanceArg: 'connectionId',
    instances: [{ id: 'orders', label: '订单库', children: [{ id: 'orders', label: 'orders' }] }],
  })
  const store = { read: () => undefined, nextRevision: () => 2, write: () => {} }
  assert.throws(() => confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database', instances: [{ id: 'prod' }] }],
    injectedTools: [],
  }), error => error.code === 'INSTANCE_UNKNOWN')
  assert.throws(() => confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database', instances: [{ id: 'orders', children: ['archive'] }] }],
    injectedTools: [],
  }), error => error.code === 'PARAM_MISMATCH')
  const plan = confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database', instances: [{ id: 'orders', children: ['orders'] }] }],
    injectedTools: [],
  })
  assert.deepEqual(plan.entries[0].instances, [{ id: 'orders', children: ['orders'] }])
})

test('prompt section renders the confirmed scope and keeps away from empty plans', () => {
  const text = renderPlanPrompt(localPlan({
    revision: 3,
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' }, hint: '只在订单库查询' }],
  }))
  assert.match(text, /修订 3/)
  assert.match(text, /本机/)
  assert.match(text, /只在订单库查询/)
  assert.doesNotMatch(text, /只读/)
})

test('prompt binds an instance to its declared argument name', () => {
  const text = renderPlanPrompt(localPlan({
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-sit' } }],
  }), plugin => plugin === 'dsh-database' ? 'connectionId' : undefined)
  assert.match(text, /目标绑定/)
  assert.match(text, /dsh-database：connectionId=order-sit/)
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

test('steps without tool calls are not rendered as empty flow nodes', () => {
  const events = [
    ...roundEvents.filter(event => event.seq <= 9),
    ev('step/start', { turn: 3, step: 3 }, 10, 1800),
    ev('step/end', { turn: 3, step: 3 }, 11, 1900),
    ev('turn/end', { turn: 3 }, 12, 1950),
  ]
  const round = deriveRound(events)
  assert.deepEqual(round.steps.map(step => step.index), [1, 2])
  assert.equal(round.steps.every(step => step.calls.length > 0), true)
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

test('declaration history distinguishes header and dynamic addition', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('request/header', { header: { tools: [{ name: 'database_query', description: 'header q', parameters: { properties: { sql: { type: 'string' } }, required: ['sql'] } }] } }, 2, 1000),
    ev('developer/message', { message: { content: [{ type: 'tool-addition', toolName: 'database_extra' }] } }, 3, 1010),
    ev('step/start', { turn: 1, step: 1 }, 4, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'a', name: 'database_query', arguments: '{"sql":"x"}' }, 5, 1030),
    ev('tool/call', { turn: 1, step: 1, callId: 'b', name: 'database_extra', arguments: '{}' }, 6, 1040),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'a', isError: false } }, 7, 1050),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'b', isError: false } }, 8, 1060),
    ev('step/end', { turn: 1, step: 1 }, 9, 1070),
    ev('turn/end', { turn: 1 }, 10, 1080),
  ]
  const round = attachDeclarations(
    deriveRound(events),
    tool => ({ description: `registry ${tool}`, params: [] }),
    events,
  )
  assert.equal(round.steps[0].calls[0].declarationSource, 'header')
  assert.equal(round.steps[0].calls[0].declaration.description, 'header q')
  assert.equal(round.steps[0].calls[1].declarationSource, 'addition')
  assert.equal(round.steps[0].calls[1].declaration.description, 'registry database_extra')
})

test('approval rejection and parameter mismatch are blocked, not ordinary failures', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'a', name: 'database_query', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'a', isError: true }, error: { name: 'ApprovalError', code: 'APPROVAL_REJECTED', reason: '用户拒绝' } }, 4, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'b', name: 'database_query', arguments: '{}' }, 5, 1030),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'b', isError: true }, error: { name: 'ToolError', code: 'PARAM_MISMATCH', reason: '参数不一致' } }, 6, 1040),
    ev('step/end', { turn: 1, step: 1 }, 7, 1050),
    ev('turn/end', { turn: 1 }, 8, 1060),
  ]
  const round = deriveRound(events)
  assert.equal(round.steps[0].calls[0].status, 'blocked')
  assert.equal(round.steps[0].calls[0].blockCode, 'APPROVAL_REJECTED')
  assert.equal(round.steps[0].calls[0].blockKind, 'approval')
  assert.equal(round.steps[0].calls[1].status, 'blocked')
  assert.equal(round.steps[0].calls[1].blockCode, 'PARAM_MISMATCH')
  assert.equal(round.steps[0].calls[1].blockKind, 'guard')
})

test('PARAM_MISSING is not a block code: an unnamed error carrying it stays a failure', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'a', name: 'database_query', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'a', isError: true }, error: { code: 'PARAM_MISSING', reason: '缺参数' } }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('turn/end', { turn: 1 }, 6, 1040),
  ]
  const round = deriveRound(events)
  // 本插件 guard 与确认路由都不产生该码，宿主也没有这个错误码：留在识别集里等于给读代码的人一条走不到的路。
  assert.equal(BLOCK_CODES.includes('PARAM_MISSING'), false)
  assert.equal(round.steps[0].calls[0].status, 'failed')
  assert.equal(round.steps[0].calls[0].blockCode, undefined)
  assert.equal(round.totals.blocked, 0)
})

test('turn/end without step/end interrupts an unanswered call', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'z', name: 'database_query', arguments: '{}' }, 3, 1010),
    ev('turn/end', { turn: 1 }, 4, 1200),
  ]
  const round = deriveRound(events)
  assert.equal(round.open, false)
  assert.equal(round.steps[0].calls[0].status, 'interrupted')
})

test('planAt resolves the revision effective at the call, not the latest revision', () => {
  const events = [
    { ...ev('plugin:workset/plan', { revision: 2, environment: { id: 'local' }, injectedTools: ['a'], entries: [] }, 1, 1000), ignorable: true },
    { ...ev('plugin:workset/plan', { revision: 1, environment: { id: 'local' }, injectedTools: ['b'], entries: [] }, 2, 1000), ignorable: true },
    { ...ev('plugin:workset/plan', { revision: 3, environment: { id: 'local' }, injectedTools: ['c'], entries: [] }, 4, 1000), ignorable: true },
  ]
  const session = { id: SESSION, snapshotEvents: () => events }
  assert.equal(planAt(session, 3).plan.revision, 2)
  assert.equal(planAt(session, 4).plan.revision, 3)
})

test('call detail joins result, presenter, approval, PTC and deliverables', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('request/header', {
      header: {
        config: { provider: 'deepseek', model: 'deepseek-chat', temperature: 0.2, maxTokens: 1000 },
        tools: [{ name: 'database_query', description: 'header q', parameters: { properties: { sql: { type: 'string', default: 'select 1', enum: ['select 1', 'select 2'] } }, required: ['sql'] } }],
      },
    }, 2, 1000),
    { ...ev('plugin:workset/plan', {
      revision: 2,
      environment: { id: 'local', displayName: '本机' },
      injectedTools: ['database_query'],
      entries: [{ plugin: 'dsh-database', instance: { id: 'db1' }, hint: '只查' }],
    }, 3, 1000), ignorable: true },
    ev('step/start', { turn: 1, step: 1 }, 4, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'database_query', arguments: '{"sql":"select 1"}' }, 5, 1050),
    ev('approval/asked', { id: 'a1', callId: 'c1', toolName: 'database_query', reason: '确认只读' }, 6, 1060),
    ev('approval/decided', { id: 'a1', callId: 'c1', outcome: 'allowed-once' }, 7, 1100),
    ev('tool/ptc-dispatch-start', { parentCallId: 'c1', subCallId: 's1', name: 'inner', arguments: { x: 1 } }, 8, 1120),
    ev('tool/ptc-dispatch', { parentCallId: 'c1', subCallId: 's1', name: 'inner', arguments: { x: 1 }, content: [{ type: 'text', text: 'inner ok' }], isError: false }, 9, 1130),
    ev('tool/result', {
      turn: 1,
      step: 1,
      message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: '{"rows":2}' }] },
      meta: { rows: 2 },
    }, 10, 1200),
    ev('deliverables/presented', { turn: 1, callId: 'c1', files: [{ path: 'C:\\tmp\\out.csv', description: '结果文件' }] }, 11, 1210),
    ev('step/end', { turn: 1, step: 1 }, 12, 1250),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 13, 1300),
  ]
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: 'data',
    label: '数据库',
    tools: ['database_query'],
    instanceArg: 'connectionId',
    instances: [{ id: 'db1', label: '订单库' }],
  })
  const toolOf = () => ({
    description: 'query',
    parameters: { properties: { sql: { type: 'string' } }, required: ['sql'] },
    presentCall: () => ({ card: 'generic', title: '查询' }),
    presentResult: () => ({ card: 'terminal', title: '查询完成', exitCode: 0, output: 'ok' }),
  })
  const session = { id: SESSION, snapshotEvents: () => events }
  const detail = buildCallDetail(session, 5, entries, toolOf, 1400)
  assert.equal(detail.identity.plugin, 'dsh-database')
  assert.equal(detail.call.status, 'success')
  assert.equal(detail.plan.revision, 2)
  assert.equal(detail.plan.injected, true)
  assert.equal(detail.plan.entry.hint, '只查')
  assert.equal(detail.declaration.source, 'header')
  assert.equal(detail.declaration.declaration.params[0].default, 'select 1')
  assert.deepEqual(detail.declaration.declaration.params[0].enum, ['select 1', 'select 2'])
  assert.equal(detail.result.title, '查询完成')
  assert.equal(detail.result.terminal.exitCode, 0)
  assert.equal(detail.result.view.card, 'terminal')
  assert.equal(detail.result.view.output, 'ok')
  assert.equal(detail.result.meta.rows, 2)
  assert.equal(detail.context.config.model, 'deepseek-chat')
  assert.equal(detail.context.approvals[0].outcome, 'allowed-once')
  assert.equal(detail.context.approvals[0].waitMs, 40)
  assert.equal(detail.context.ptc.children[0].subCallId, 's1')
  assert.equal(detail.context.ptc.children[0].status, 'success')
  assert.equal(detail.context.deliverables[0].name, 'out.csv')
  assert.equal(detail.context.turnEnd.label, '完成')
})

test('result view projects typed cards and keeps raw content as evidence', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'demo', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: 'raw body' }] } }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 6, 1040),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-demo', group: 'tool', tools: ['demo'] })
  const build = view => buildCallDetail(
    { id: SESSION, snapshotEvents: () => events }, 3, entries, () => ({ presentResult: () => view })
  )
  const search = build({ card: 'search', shape: 'matches', title: '找到 2 处', files: [{ path: 'a.ts', matches: [{ lineNumber: 3, line: 'needle' }] }], truncated: false, total: 1 })
  assert.equal(search.result.view.card, 'search')
  assert.equal(search.result.view.files[0].matches[0].line, 'needle')
  assert.equal(search.result.blocks[0].text, 'raw body')

  const read = build({ card: 'read', path: 'a.ts', offset: 1, lines: [{ number: 1, text: 'const a = 1' }], totalLines: 2, lang: 'ts' })
  assert.equal(read.result.view.card, 'read')
  assert.equal(read.result.view.lines[0].number, 1)

  const diff = build({ card: 'diff', title: '改文件', diffs: [{ path: 'a.ts', oldText: null, newText: 'new' }] })
  assert.equal(diff.result.view.card, 'diff')
  assert.equal(diff.result.view.diffs[0].oldText, null)

  const web = build({ card: 'web', kind: 'fetch', url: 'https://example.com', statusCode: 200, truncated: false })
  assert.equal(web.result.view.card, 'web')
  assert.equal(web.result.view.statusCode, 200)
})

test('round picks up the workspace/changes event seq without carrying files', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'demo', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: 'ok' }] } }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('workspace/changes', { turn: 1 }, 6, 1040),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 7, 1050),
  ]
  const round = deriveRound(events)
  assert.equal(round.changes.seq, 6)
  assert.equal('files' in round.changes, false)
})

test('call detail turns a resolved image attachment path into a host file URL', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'image_preview', arguments: '{}' }, 3, 1010),
    ev('tool/result', {
      turn: 1, step: 1,
      message: {
        role: 'tool', toolCallId: 'c1', isError: false,
        content: [{
          type: 'image',
          attachment: {
            attachmentId: 'sha256:abc', mediaType: 'image/png', bytes: 12,
            width: 2, height: 2, name: 'preview.png'
          }
        }]
      }
    }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('turn/end', { turn: 1 }, 6, 1040),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'demo', group: 'tool', tools: ['image_preview'] })
  const detail = buildCallDetail({ id: SESSION, snapshotEvents: () => events }, 3, entries, () => undefined, undefined, () => '/tmp/preview.png')
  assert.equal(detail.result.blocks[0].type, 'image')
  assert.equal(detail.result.blocks[0].url, '/api/file?path=%2Ftmp%2Fpreview.png')
  const withoutPath = buildCallDetail({ id: SESSION, snapshotEvents: () => events }, 3, entries, () => undefined)
  assert.equal(withoutPath.result.blocks[0].url, undefined)
})


test('call detail truncates oversized result and keeps the response bounded', () => {
  const huge = 'x'.repeat(100000)
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'database_query', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: huge }] } }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('turn/end', { turn: 1 }, 6, 1040),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: 'data', tools: ['database_query'] })
  const detail = buildCallDetail({ id: SESSION, snapshotEvents: () => events }, 3, entries, () => undefined)
  assert.equal(detail.result.truncated, true)
  assert.ok(detail.result.blocks[0].text.length < 33000)
  assert.ok(JSON.stringify(detail).length < 128 * 1024)
})

test('step detail carries call previews and user messages', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('user/message', { content: [{ type: 'text', text: '帮我查订单' }] }, 2, 1010),
    ev('step/start', { turn: 1, step: 1 }, 3, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'database_query', arguments: '{}' }, 4, 1030),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: '2 行' }] } }, 5, 1040),
    ev('step/end', { turn: 1, step: 1 }, 6, 1050),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 7, 1060),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: 'data', label: '数据库', tools: ['database_query'] })
  const detail = buildStepDetail({ id: SESSION, snapshotEvents: () => events }, 1, 1, entries, () => ({ presentCall: () => ({ card: 'generic', title: '查询' }) }))
  assert.equal(detail.calls[0].resultPreview, '2 行')
  assert.equal(detail.userMessages[0].text, '帮我查订单')
  assert.equal(detail.calls[0].callTitle, '查询')
  assert.equal(detail.turnEnd.label, '完成')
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

test('header scope keeps only tools used by the current call or step', () => {
  const summary = {
    at: { seq: 1, time: 1000 },
    fields: [{ path: 'config.model', bytes: 26 }],
    toolCount: 3,
    tools: [
      { name: 'database_query', bytes: 100 },
      { name: 'database_catalog', bytes: 90 },
      { name: 'api_guide', bytes: 80 },
    ],
    totalBytes: 300,
  }
  const scoped = scopeHeaderTools(summary, ['database_query', 'database_catalog'])
  assert.equal(scoped.toolCount, 2)
  assert.deepEqual(scoped.tools.map(tool => tool.name), ['database_query', 'database_catalog'])
  assert.equal(scopeHeaderTools(summary, undefined), summary)
})

test('isSamePlan normalizes entries and ignores tool order', () => {
  const plan = {
    revision: 1,
    environment: { id: 'local' },
    injectedTools: ['a', 'b'],
    entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, hint: '只查询' }]
  }
  const sameInput = {
    environment: { id: 'local' },
    injectedTools: ['b', 'a'],
    entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, hint: '只查询' }]
  }
  assert.equal(isSamePlan(plan, sameInput), true)
  assert.equal(isSamePlan(undefined, sameInput), false)

  const eA = { plugin: 'dsh-database', instance: { id: 'inst-1' } }
  const eB = { plugin: 'dsh-remote-exec', instance: { id: 'host-1' } }
  assert.equal(isSamePlan({ ...plan, entries: [eA, eB] }, { ...sameInput, entries: [eB, eA] }), true)

  assert.equal(isSamePlan(plan, { ...sameInput, environment: { id: 'remote' } }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database', instance: { id: 'inst-2' } }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-api-workbench', instance: { id: 'inst-1' }, hint: '只查询' }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' } }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, hint: '改提示' }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, injectedTools: ['a'] }), false)

  const withFields = {
    ...plan,
    entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, hint: '只查询', fields: { limit: 200, schema: 'order_sit' } }]
  }
  const sameFieldsOtherOrder = {
    ...sameInput,
    entries: [{ plugin: 'dsh-database', instance: { id: 'inst-1' }, hint: '只查询', fields: { schema: 'order_sit', limit: 200 } }]
  }
  assert.equal(isSamePlan(withFields, sameFieldsOtherOrder), true)
  assert.equal(isSamePlan(withFields, { ...sameFieldsOtherOrder, entries: [{ ...sameFieldsOtherOrder.entries[0], fields: { schema: 'order_sit', limit: 100 } }] }), false)
  assert.equal(isSamePlan(withFields, { ...sameFieldsOtherOrder, entries: [{ ...sameFieldsOtherOrder.entries[0], recordVisible: false }] }), false)

  const multi = {
    ...plan,
    entries: [{
      plugin: 'dsh-database',
      instances: [{ id: 'orders', children: ['orders', 'archive'] }, { id: 'users' }],
    }],
  }
  const multiReordered = {
    ...sameInput,
    entries: [{
      plugin: 'dsh-database',
      instances: [{ id: 'users' }, { id: 'orders', children: ['archive', 'orders'] }],
    }],
  }
  assert.equal(isSamePlan(multi, multiReordered), true)
  assert.equal(isSamePlan(multi, {
    ...multiReordered,
    entries: [{ plugin: 'dsh-database', instances: [{ id: 'orders', children: ['archive'] }, { id: 'users' }] }],
  }), false)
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
