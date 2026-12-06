import test from 'node:test'
import assert from 'node:assert/strict'
import { WorksetEntries } from '../src/workset/entries.ts'
import { createWorksetGuard } from '../src/workset/guard.ts'
import { PlanStore, latestPlan } from '../src/workset/plan-store.ts'
import { renderPlanPrompt } from '../src/workset/prompt.ts'
import { confirmPlan } from '../src/workset/routes.ts'
import { normalizeHint, parsePlanData } from '../src/workset/types.ts'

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
  const store = { nextRevision: () => 2, write: (_session, plan) => { written.push(plan) } }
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
