import test from 'node:test'
import assert from 'node:assert/strict'
import { WorksetEntries } from '../src/workset/entries.ts'
import { createWorksetGuard } from '../src/workset/guard.ts'

const SESSION = 'session-1'

/**
 * 只实现 guard 读到的字段。宿主的 `ToolExecution` 只有 `host`（`ToolHostTarget = { id, cwd? }`），
 * 本地调用没有这个字段；这里不塞不存在的 `environment`。
 */
const execution = (hostId, over = {}) => ({
  name: 'database_query',
  arguments: {},
  agent: { session: { id: SESSION } },
  ...(hostId === undefined ? {} : { host: { id: hostId } }),
  ...over,
})

const plan = (environment, over = {}) => ({
  revision: 1,
  environment,
  injectedTools: ['database_query'],
  entries: [],
  ...over,
})

test('local plan denies a call bound to a remote host and names that host', () => {
  const guard = createWorksetGuard({ planOf: () => plan({ id: 'local' }), entries: new WorksetEntries() })
  assert.equal(guard(execution(undefined)), undefined)
  const denial = guard(execution('remote-1'))
  assert.equal(denial.info.code, 'ENV_MISMATCH')
  assert.match(denial.reason, /remote-1/)
})

test('remote plan admits the call on that host and reports the actual host on a mismatch', () => {
  const guard = createWorksetGuard({
    planOf: () => plan({ id: 'client:1044603:1', displayName: '测试环境' }),
    entries: new WorksetEntries(),
  })
  assert.equal(guard(execution('client:1044603:1')), undefined)
  const denial = guard(execution('client:9999:2'))
  assert.equal(denial.info.code, 'ENV_MISMATCH')
  assert.match(denial.reason, /client:9999:2/)
  assert.doesNotMatch(denial.reason, /实际落在「本机」/)
})

test('remote plan denies a call that runs on this machine', () => {
  const guard = createWorksetGuard({
    planOf: () => plan({ id: 'client:1044603:1', displayName: '测试环境' }),
    entries: new WorksetEntries(),
  })
  const denial = guard(execution(undefined))
  assert.equal(denial.info.code, 'ENV_MISMATCH')
  assert.match(denial.reason, /测试环境/)
  assert.match(denial.reason, /本机/)
})

test('a session without a confirmed plan is not constrained by host', () => {
  const guard = createWorksetGuard({ planOf: () => undefined, entries: new WorksetEntries() })
  assert.equal(guard(execution('remote-1')), undefined)
})

test('tools outside the confirmed set stay on the host policy', () => {
  const guard = createWorksetGuard({ planOf: () => plan({ id: 'local' }), entries: new WorksetEntries() })
  assert.equal(guard(execution('remote-1', { name: 'database_catalog' })), undefined)
})
