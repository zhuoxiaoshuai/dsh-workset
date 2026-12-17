import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { WorksetEntries } from '../src/workset/entries.ts'
import {
  autoPluginOf,
  defaultsOf,
  ENV_OFFER_LONG_TIMEOUT_MS,
  ENV_OFFER_SHORT_TIMEOUT_MS,
  EnvOfferService,
  environmentOf,
  LOCAL_ENV,
  parseEnvPolicy,
  readEnvPolicy,
} from '../src/workset/env-offer.ts'
import { registerWorksetRoutes } from '../src/workset/routes.ts'
import { createGuideSection, GUIDE_SECTION_NAME } from '../src/workset/prompt.ts'

function memoryPolicy() {
  const map = new Map()
  return {
    map,
    read(sessionId) { return map.get(sessionId) },
    markOffered(session, now = 100) {
      const current = map.get(String(session.id))
      const next = { ...current, offeredAt: current?.offeredAt ?? now }
      map.set(String(session.id), next)
      return next
    },
    markSkipped(session, now = 100) {
      const current = map.get(String(session.id))
      const next = { ...current, offeredAt: current?.offeredAt ?? now, skipped: true }
      map.set(String(session.id), next)
      return next
    },
  }
}

function makeEntries() {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-db',
    group: 'data',
    label: '数据库',
    tools: ['dsh-db.query'],
    needsEnvironment: true,
    fields: [
      { key: 'schema', label: 'Schema', type: 'text' },
      { key: 'limit', label: '上限', type: 'number', default: 10 },
    ],
  })
  return entries
}

function makeService(overrides = {}) {
  const entries = overrides.entries ?? makeEntries()
  const policy = overrides.policy ?? memoryPolicy()
  const service = new EnvOfferService({
    planOf: overrides.planOf ?? (() => undefined),
    entries,
    sessionOf: id => ({ id }),
    policy,
    shortTimeoutMs: overrides.shortTimeoutMs ?? ENV_OFFER_SHORT_TIMEOUT_MS,
    longTimeoutMs: overrides.longTimeoutMs ?? ENV_OFFER_LONG_TIMEOUT_MS,
    ...(overrides.now === undefined ? {} : { now: overrides.now }),
  })
  return { service, entries, policy }
}

function makeExec(overrides = {}) {
  const controller = overrides.controller ?? new AbortController()
  return {
    agent: { session: { id: overrides.sessionId ?? 'sess-1' } },
    name: overrides.name ?? 'dsh-db.query',
    arguments: overrides.arguments ?? {},
    callId: overrides.callId ?? 'call-1',
    signal: controller.signal,
    ...(overrides.host === undefined ? {} : { host: overrides.host }),
    ...(overrides.environment === undefined ? {} : { environment: overrides.environment }),
  }
}

async function waitFor(predicate, timeoutMs = 500) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise(resolve => setTimeout(resolve, 2))
  }
}

function routeHarness({ entries, envOffer, envPolicy, store, sessions }) {
  const routes = new Map()
  registerWorksetRoutes({
    connection: { admit: () => ({ peer: {} }) },
    effect: setup => { setup(); return () => {} },
    webServer: { register: route => { routes.set(route.path, route.handler); return () => {} } },
  }, {
    entries,
    store: store ?? { read: () => undefined },
    sessions: sessions ?? { get: id => (id === 'sess-1' || id === 'sess-2' ? { id } : undefined) },
    templates: {},
    declarationOf: () => undefined,
    toolOf: () => undefined,
    toolNames: () => ['dsh-db.query', 'p_run'],
    ...(envOffer === undefined ? {} : { envOffer }),
    ...(envPolicy === undefined ? {} : { envPolicy }),
  })
  const call = async (method, path, body) => {
    const handler = routes.get(path.split('?')[0])
    assert.equal(typeof handler, 'function', `route ${path}`)
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
    req.method = method
    req.url = path
    const res = {
      destroyed: false,
      writableEnded: false,
      status: 0,
      body: '',
      writeHead(status) { this.status = status },
    }
    let finish
    const done = new Promise(resolve => { finish = resolve })
    res.end = function (payload) { this.body = payload ?? ''; this.writableEnded = true; finish() }
    handler(req, res)
    await done
    return { status: res.status, body: res.body === '' ? null : JSON.parse(res.body) }
  }
  return { call }
}

function fakeStore(initial) {
  let current = initial
  return {
    read: () => current,
    nextRevision: () => (current?.revision ?? 0) + 1,
    write: (_session, plan) => { current = plan; return plan },
  }
}

test('env-offer helpers read host environment, namespace and policy records', () => {
  assert.equal(environmentOf({ host: { id: 'local' } }), undefined)
  assert.equal(environmentOf({}), undefined)
  assert.deepEqual(environmentOf({ host: { id: 'ssh-1', displayName: '测试机' } }), { id: 'ssh-1', displayName: '测试机' })
  assert.deepEqual(environmentOf({ environment: { id: 'remote' } }), { id: 'remote', displayName: 'remote' })
  assert.equal(autoPluginOf('database_query'), 'auto:database')
  assert.equal(autoPluginOf('api.status'), 'auto:api')
  assert.equal(autoPluginOf('workset_status'), undefined)
  assert.deepEqual(parseEnvPolicy({ offeredAt: 5, skipped: true, junk: 1 }), { offeredAt: 5, skipped: true })
  assert.equal(parseEnvPolicy({}), undefined)
  assert.deepEqual(defaultsOf([{ key: 'a', default: 'x' }, { key: 'b' }]), { a: 'x' })
  const events = [
    { seq: 1, type: 'plugin:workset/env-policy', ignorable: true, data: { offeredAt: 10 } },
    { seq: 2, type: 'plugin:workset/env-policy', ignorable: true, data: { offeredAt: 10, skipped: true } },
  ]
  assert.deepEqual(readEnvPolicy(events), { offeredAt: 10, skipped: true })
})

test('env-offer guide section is always available and warns against guessing credentials', () => {
  const section = createGuideSection()
  assert.equal(section.name, GUIDE_SECTION_NAME)
  const text = section.text()
  assert.match(text, /直接发起对应的工具调用/)
  assert.match(text, /不要自行编造/)
  assert.match(text, /plugin|工作集/)
})

test('no watcher means no hold: pre-execute passes straight through', async () => {
  const { service, policy } = makeService()
  let nextCalls = 0
  const result = await service.handlePreExecute(
    makeExec({ host: { id: 'ssh-1', displayName: '测试机' } }),
    async () => { nextCalls += 1; return 'ok' },
  )
  assert.equal(result, 'ok')
  assert.equal(nextCalls, 1)
  assert.equal(service.snapshot('sess-1'), undefined)
  assert.equal(policy.read('sess-1'), undefined)
  // 但环境已经被记下来，供 environments 接口展示。
  assert.deepEqual(service.environments('sess-1').options.map(item => item.id), ['local', 'ssh-1'])
})

test('watcher opens one shared gate, parallel calls wait and settle releases all', async () => {
  const { service, policy } = makeService()
  await service.watch('sess-1', 0)
  let firstNext = 0
  let secondNext = 0
  const first = service.handlePreExecute(
    makeExec({ callId: 'c1', host: { id: 'ssh-1', displayName: '测试机' } }),
    async () => { firstNext += 1; return 'first' },
  )
  await waitFor(() => service.snapshot('sess-1') !== undefined)
  const view = service.snapshot('sess-1')
  assert.equal(view.tool, 'dsh-db.query')
  assert.equal(view.plugin, 'dsh-db')
  assert.equal(view.pluginLabel, '数据库')
  assert.equal(view.environment.id, 'ssh-1')
  assert.deepEqual(view.hosts.map(item => item.id), ['local', 'ssh-1'])
  assert.deepEqual(view.fields.map(item => item.key), ['schema', 'limit'])
  assert.equal(firstNext, 0)
  assert.equal(typeof policy.read('sess-1').offeredAt, 'number')

  const second = service.handlePreExecute(
    makeExec({ callId: 'c2', arguments: { sql: 'select 1' }, host: { id: 'ssh-1', displayName: '测试机' } }),
    async () => { secondNext += 1; return 'second' },
  )
  await waitFor(() => service.pendingWaiters('sess-1') === 2)
  assert.equal(firstNext, 0)
  assert.equal(secondNext, 0)
  assert.equal(service.settle('sess-1'), true)
  assert.equal(await first, 'first')
  assert.equal(await second, 'second')
  assert.equal(firstNext, 1)
  assert.equal(secondNext, 1)
  assert.equal(service.snapshot('sess-1'), undefined)

  // 每会话最多提示一次：之后即使 watcher 在线也不再挂起。
  await service.watch('sess-1', 0)
  let laterNext = 0
  const later = await service.handlePreExecute(
    makeExec({ callId: 'c3', host: { id: 'ssh-1' } }),
    async () => { laterNext += 1; return 'later' },
  )
  assert.equal(later, 'later')
  assert.equal(laterNext, 1)
  assert.equal(service.snapshot('sess-1'), undefined)
})

test('skipped policy never opens a gate again; plan skips gate too', async () => {
  const { service, policy } = makeService()
  await service.watch('sess-1', 0)
  const held = service.handlePreExecute(
    makeExec({ host: { id: 'ssh-1' } }),
    async () => 'allowed',
  )
  await waitFor(() => service.snapshot('sess-1') !== undefined)
  policy.markSkipped({ id: 'sess-1' }, 200)
  assert.equal(service.settle('sess-1'), true)
  assert.equal(await held, 'allowed')
  assert.equal(policy.read('sess-1').skipped, true)

  // 无方案但已跳过：直接放行。
  assert.equal(await service.handlePreExecute(makeExec({ callId: 'c2', host: { id: 'ssh-1' } }), async () => 'pass'), 'pass')

  // 有真实预设（entries 非空）：不再提示。
  const planned = makeService({ planOf: () => ({ revision: 1, environment: LOCAL_ENV, injectedTools: [], entries: [{ plugin: 'p' }] }) })
  await planned.service.watch('sess-1', 0)
  assert.equal(await planned.service.handlePreExecute(makeExec({ host: { id: 'ssh-1' } }), async () => 'plan'), 'plan')
  assert.equal(planned.service.snapshot('sess-1'), undefined)

  // 存量空方案（entries=[]）仍按未设处理，不应吞掉自动确认条。
  const emptyPlan = makeService({ planOf: () => ({ revision: 1, environment: LOCAL_ENV, injectedTools: [], entries: [] }) })
  await emptyPlan.service.watch('sess-1', 0)
  const heldEmpty = emptyPlan.service.handlePreExecute(makeExec({ callId: 'c3', host: { id: 'ssh-1' } }), async () => 'empty-plan')
  await waitFor(() => emptyPlan.service.snapshot('sess-1') !== undefined)
  assert.notEqual(emptyPlan.service.snapshot('sess-1'), undefined)
  assert.equal(emptyPlan.service.settle('sess-1'), true)
  assert.equal(await heldEmpty, 'empty-plan')
})

test('short timeout releases the call and records the session as offered', async () => {
  const { service, policy } = makeService({ shortTimeoutMs: 25, longTimeoutMs: 200 })
  await service.watch('sess-1', 0)
  const started = Date.now()
  const held = service.handlePreExecute(makeExec({ host: { id: 'ssh-1' } }), async () => 'timed-out')
  await waitFor(() => service.snapshot('sess-1') === undefined && policy.read('sess-1')?.offeredAt !== undefined)
  assert.equal(await held, 'timed-out')
  assert.ok(Date.now() - started >= 15)
  assert.equal(service.snapshot('sess-1'), undefined)
  assert.notEqual(policy.read('sess-1')?.offeredAt, undefined)
})

test('engage switches to the long timeout and keeps the offer pending', async () => {
  const { service } = makeService({ shortTimeoutMs: 20, longTimeoutMs: 80 })
  await service.watch('sess-1', 0)
  const held = service.handlePreExecute(makeExec({ host: { id: 'ssh-1' } }), async () => 'done')
  await waitFor(() => service.snapshot('sess-1') !== undefined)
  assert.equal(service.engage('sess-1'), true)
  assert.equal(service.snapshot('sess-1').engaged, true)
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.notEqual(service.snapshot('sess-1'), undefined, 'short timeout must be replaced by the long one')
  assert.equal(service.settle('sess-1'), true)
  assert.equal(await held, 'done')
})

test('aborting the execution drops the offer and releases the waiter', async () => {
  const { service } = makeService()
  await service.watch('sess-1', 0)
  const controller = new AbortController()
  const held = service.handlePreExecute(makeExec({ host: { id: 'ssh-1' }, controller }), async () => 'aborted')
  await waitFor(() => service.pendingWaiters('sess-1') === 1)
  controller.abort()
  assert.equal(await held, 'aborted')
  assert.equal(service.snapshot('sess-1'), undefined)
  assert.equal(service.pendingWaiters('sess-1'), 0)
})

test('environments route falls back to local without a service', async () => {
  const entries = makeEntries()
  const { call } = routeHarness({ entries })
  const res = await call('GET', '/plugins/workset/environments?sessionId=sess-1')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { current: LOCAL_ENV, options: [LOCAL_ENV] })
})

test('offer routes: long-poll -> continue confirms minimal plan and releases the call', async () => {
  const entries = makeEntries()
  const policy = memoryPolicy()
  const store = fakeStore(undefined)
  const service = new EnvOfferService({
    planOf: () => store.read('sess-1'),
    entries,
    sessionOf: id => ({ id }),
    policy,
    shortTimeoutMs: 2000,
    longTimeoutMs: 5000,
  })
  const sessions = new Map([['sess-1', { id: 'sess-1' }], ['sess-2', { id: 'sess-2' }]])
  const { call } = routeHarness({
    entries,
    envOffer: service,
    envPolicy: policy,
    store,
    sessions: { get: id => sessions.get(id) },
  })

  // watcher 注册
  const empty = await call('GET', '/plugins/workset/env-offer?sessionId=sess-1&wait=0')
  assert.equal(empty.status, 200)
  assert.equal(empty.body.offer, null)

  let nextCalls = 0
  const held = service.handlePreExecute(
    makeExec({ host: { id: 'ssh-1', displayName: '测试机' } }),
    async () => { nextCalls += 1; return 'continued' },
  )
  await waitFor(() => service.snapshot('sess-1') !== undefined)
  const polled = await call('GET', '/plugins/workset/env-offer?sessionId=sess-1&wait=0')
  assert.equal(polled.status, 200)
  assert.equal(polled.body.offer.tool, 'dsh-db.query')
  const offerId = polled.body.offer.id

  // 未授权环境不在 hosts 中被拒
  const badEnv = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: 'sess-1', offerId, action: 'continue', environment: { id: 'unknown' },
  })
  assert.equal(badEnv.status, 400)
  assert.equal(badEnv.body.error.code, 'invalid-environment')

  const stale = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: 'sess-1', offerId: 'env-offer-999', action: 'continue',
  })
  assert.equal(stale.status, 409)
  assert.equal(stale.body.error.code, 'OFFER_STALE')

  const confirmed = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: 'sess-1', offerId, action: 'continue', environment: { id: 'ssh-1', displayName: '测试机' },
  })
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.body.status, 'confirmed')
  assert.equal(confirmed.body.plan.environment.id, 'ssh-1')
  assert.deepEqual(confirmed.body.plan.entries, [{ plugin: 'dsh-db', fields: { limit: 10 } }])
  assert.deepEqual(confirmed.body.plan.injectedTools, ['dsh-db.query'])
  assert.equal(await held, 'continued')
  assert.equal(nextCalls, 1)
  assert.equal(service.snapshot('sess-1'), undefined)
  const after = await call('GET', '/plugins/workset/env-offer?sessionId=sess-1&wait=0')
  assert.equal(after.body.offer, null)
})

test('offer routes: skip persists policy; jump engages; manual validates and confirms', async () => {
  const entries = makeEntries()
  const policy = memoryPolicy()
  const store = fakeStore(undefined)
  const service = new EnvOfferService({
    planOf: id => (id === 'sess-1' ? store.read('sess-1') : undefined),
    entries,
    sessionOf: id => ({ id }),
    policy,
    shortTimeoutMs: 2000,
    longTimeoutMs: 5000,
  })
  const sessions = new Map([['sess-1', { id: 'sess-1' }], ['sess-2', { id: 'sess-2' }]])
  const { call } = routeHarness({
    entries,
    envOffer: service,
    envPolicy: policy,
    store,
    sessions: { get: id => sessions.get(id) },
  })

  const start = async (sessionId, callId = 'call-1') => {
    await call('GET', `/plugins/workset/env-offer?sessionId=${sessionId}&wait=0`)
    const held = service.handlePreExecute(
      makeExec({ sessionId, callId, host: { id: 'ssh-1', displayName: '测试机' } }),
      async () => 'released',
    )
    await waitFor(() => service.snapshot(sessionId) !== undefined)
    return { held, offer: service.snapshot(sessionId) }
  }

  // jump -> engaged; confirm route settles and releases
  const first = await start('sess-1')
  const jumped = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: 'sess-1', offerId: first.offer.id, action: 'jump',
  })
  assert.equal(jumped.status, 200)
  assert.equal(jumped.body.status, 'pending')
  assert.equal(service.snapshot('sess-1').engaged, true)
  const confirmRes = await call('POST', '/plugins/workset/confirm', {
    sessionId: 'sess-1', environment: { id: 'local', displayName: '本机' }, entries: [{ plugin: 'dsh-db' }], injectedTools: [],
  })
  assert.equal(confirmRes.status, 200)
  assert.equal(await first.held, 'released')
  assert.equal(service.snapshot('sess-1'), undefined)

  // skip persists and releases
  const second = await start('sess-2')
  const skipped = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: 'sess-2', offerId: second.offer.id, action: 'skip',
  })
  assert.equal(skipped.status, 200)
  assert.equal(skipped.body.status, 'skipped')
  assert.equal(await second.held, 'released')
  assert.equal(policy.read('sess-2').skipped, true)

  // manual: validation error keeps offer pending; valid input confirms minimal plan
  const thirdSession = 'sess-3'
  sessions.set(thirdSession, { id: thirdSession })
  const third = await start(thirdSession)
  const invalid = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: thirdSession, offerId: third.offer.id, action: 'manual', fields: { limit: 'not-a-number' },
  })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.error.code, 'FIELD_INVALID')
  assert.notEqual(service.snapshot(thirdSession), undefined, 'invalid manual input must keep the offer pending')
  const manual = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: thirdSession, offerId: third.offer.id, action: 'manual',
    fields: { schema: 'public', limit: 20 }, hint: '只查订单',
  })
  assert.equal(manual.status, 200)
  assert.equal(manual.body.status, 'confirmed')
  assert.deepEqual(manual.body.plan.entries, [{ plugin: 'dsh-db', hint: '只查订单', fields: { schema: 'public', limit: 20 } }])
  assert.equal(await third.held, 'released')
  assert.equal(service.snapshot(thirdSession), undefined)
})

test('auto-discovered tools trigger through host/environment signal and support hint-only manual input', async () => {
  const entries = new WorksetEntries()
  const policy = memoryPolicy()
  const store = fakeStore(undefined)
  const service = new EnvOfferService({
    planOf: () => store.read('sess-1'),
    entries,
    sessionOf: id => ({ id }),
    policy,
    shortTimeoutMs: 2000,
    longTimeoutMs: 5000,
  })
  const { call } = routeHarness({ entries, envOffer: service, envPolicy: policy, store })
  await call('GET', '/plugins/workset/env-offer?sessionId=sess-1&wait=0')
  const held = service.handlePreExecute(
    makeExec({ name: 'database_query', host: { id: 'ssh-9' } }),
    async () => 'auto-done',
  )
  await waitFor(() => service.snapshot('sess-1') !== undefined)
  const offer = service.snapshot('sess-1')
  assert.equal(offer.plugin, 'auto:database')
  assert.equal(offer.pluginLabel, 'database')
  assert.deepEqual(offer.fields, [])
  const res = await call('POST', '/plugins/workset/env-offer/decision', {
    sessionId: 'sess-1', offerId: offer.id, action: 'manual',
    environment: { id: 'ssh-9' }, hint: '只读查询',
  })
  assert.equal(res.status, 200)
  assert.equal(res.body.status, 'confirmed')
  assert.deepEqual(res.body.plan.entries, [{ plugin: 'auto:database', hint: '只读查询' }])
  assert.equal(await held, 'auto-done')
})