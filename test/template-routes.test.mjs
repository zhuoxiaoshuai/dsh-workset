/**
 * 路由层回包：模板写操作与方案确认的错误码必须让调用方分清「改成功了」和「没有这条」。
 *
 * 这里只替宿主装配最薄的一层：`effect` 直接执行、`webServer.register` 收下 handler、
 * `connection.admit` 放行。请求体走真实的 `readBody`，回包走真实的错误信封。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { WorksetEntries } from '../src/workset/entries.ts'
import { registerWorksetRoutes } from '../src/workset/routes.ts'
import { TemplateStore } from '../src/workset/template-store.ts'
import { buildTemplateDraft } from '../src/client/templates.ts'
import { confirmOutcome } from '../src/client/plan-selection.ts'
import { toCatalogEntry } from '../src/client/catalog.ts'

const SNAPSHOT = { version: 1, environment: { id: 'local' }, entries: [{ plugin: 'database' }] }
const SESSION = 'session-1'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'workset-routes-'))
  const session = { id: SESSION, header: { cwd: root } }
  const routes = new Map()
  const ctx = {
    effect: body => { body() },
    connection: { admit: () => ({ peer: { id: 'peer-1' } }) },
    webServer: { register: ({ path, handler }) => { routes.set(path, handler) } },
  }
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database', group: '数据', label: '数据库',
    tools: ['database_query'], instanceArg: 'connectionId',
    instances: [{ id: 'orders', label: '订单库' }],
  })
  const templates = new TemplateStore(root)
  registerWorksetRoutes(ctx, {
    store: { read: () => undefined, nextRevision: () => 1, write: () => {} },
    entries,
    sessions: { get: id => (id === SESSION ? session : undefined) },
    templates,
    declarationOf: () => undefined,
    toolOf: () => undefined,
    toolNames: () => [],
  })

  const call = async (path, body) => {
    const handler = routes.get(path)
    assert.ok(handler !== undefined, `路由未注册：${path}`)
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.url = path
    req.method = 'POST'
    let settle
    const done = new Promise(resolve => { settle = resolve })
    const res = {
      destroyed: false,
      writableEnded: false,
      status: 0,
      payload: undefined,
      writeHead(status) { this.status = status },
      end(payload) { this.payload = payload; this.writableEnded = true; settle() },
    }
    handler(req, res, { id: 'peer-1' })
    await done
    return { status: res.status, body: JSON.parse(res.payload) }
  }
  return { root, session, templates, call, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

test('模板更新与删除：不存在的 id 回 404 template-not-found，列表不变', async () => {
  const { session, templates, call, cleanup } = fixture()
  try {
    const saved = templates.save(session, { name: 'A', snapshot: SNAPSHOT }).templates[0]
    const updated = await call('/plugins/workset/templates/update', { sessionId: SESSION, id: saved.id, name: 'B' })
    assert.equal(updated.status, 200)
    assert.deepEqual(updated.body.templates.map(template => template.name), ['B'])

    const missingUpdate = await call('/plugins/workset/templates/update', { sessionId: SESSION, id: 'tpl_missing', name: 'C' })
    assert.equal(missingUpdate.status, 404)
    assert.equal(missingUpdate.body.error.code, 'template-not-found')

    const missingDelete = await call('/plugins/workset/templates/delete', { sessionId: SESSION, id: 'tpl_missing' })
    assert.equal(missingDelete.status, 404)
    assert.equal(missingDelete.body.error.code, 'template-not-found')

    assert.deepEqual(templates.list(session).templates.map(template => template.name), ['B'])
  } finally { cleanup() }
})

test('模板更新：显式传空名回 400 template-invalid，与保存同口径', async () => {
  const { session, templates, call, cleanup } = fixture()
  try {
    const saved = templates.save(session, { name: 'A', snapshot: SNAPSHOT }).templates[0]
    const response = await call('/plugins/workset/templates/update', { sessionId: SESSION, id: saved.id, name: '  ' })
    assert.equal(response.status, 400)
    assert.equal(response.body.error.code, 'template-invalid')
    assert.match(response.body.error.message, /模板名称不能为空/)
    assert.deepEqual(templates.list(session).templates.map(template => template.name), ['A'])
  } finally { cleanup() }
})

test('方案确认：无目标条目回 400 target-invalid，并写清要选目标', async () => {
  const { call, cleanup } = fixture()
  try {
    const response = await call('/plugins/workset/confirm', {
      sessionId: SESSION,
      environment: { id: 'local' },
      entries: [{ plugin: 'dsh-database' }],
      injectedTools: [],
    })
    assert.equal(response.status, 400)
    assert.equal(response.body.error.code, 'target-invalid')
    assert.match(response.body.error.message, /dsh-database/)
    assert.match(response.body.error.message, /需要选择目标/)
  } finally { cleanup() }
})

/** 页面 submit() 的同口径映射：没有目标就不传 instances，空提示不传 hint。 */
function planBody(entries) {
  return {
    sessionId: SESSION,
    environment: { id: 'local' },
    entries: entries.map(entry => ({
      plugin: entry.plugin,
      ...(entry.targets.length === 0 ? {} : {
        instances: entry.targets.map(target => ({
          id: target.id,
          ...(target.children === undefined || target.children.length === 0 ? {} : { children: target.children }),
        })),
      }),
      ...(entry.hint.trim() === '' ? {} : { hint: entry.hint }),
    })),
    injectedTools: [],
  }
}

test('模板应用后确认被 400 拒：草稿仍在，补选目标后原地重试成功', async () => {
  const { call, cleanup } = fixture()
  try {
    const catalog = [toCatalogEntry({
      plugin: 'dsh-database', group: '数据', label: '数据库', category: '数据', order: 10,
      tools: ['database_query'], instances: [{ id: 'orders', label: '订单库' }], auto: false,
    })]
    const applied = buildTemplateDraft({
      id: 'tpl_1',
      name: '回归',
      createdAt: 1,
      updatedAt: 1,
      snapshot: {
        version: 1,
        environment: { id: 'local' },
        // 模板记的是已下线的连接；应用后条目会变成 targets: []
        entries: [{ plugin: 'dsh-database', instances: [{ id: 'uat' }], hint: '先查订单' }],
      },
    }, catalog, { id: 'local', displayName: '本机' })

    assert.deepEqual(applied.entries[0].targets, [])
    // 应用阶段就要提示「需要重新选择目标」，不能等到确认被拒
    assert.ok(applied.issues.some(issue => issue.kind === 'target-required'))

    const rejected = await call('/plugins/workset/confirm', planBody(applied.entries))
    assert.equal(rejected.status, 400)
    assert.equal(rejected.body.error.code, 'target-invalid')

    const outcome = confirmOutcome(
      { draft: applied.entries, committed: [], history: [] },
      { kind: 'error', message: rejected.body.error.message }
    )
    assert.equal(outcome.draft.length, 1, '确认失败后草稿被打回空画布')
    assert.deepEqual(outcome.draft[0].targets, [])
    assert.match(outcome.notice, /需要选择目标/)

    // 用户原地补选目标（检查器多选），不改其它内容，重新确认
    const patched = outcome.draft.map(entry => ({ ...entry, targets: [{ id: 'orders' }] }))
    const accepted = await call('/plugins/workset/confirm', planBody(patched))
    assert.equal(accepted.status, 200)
    assert.deepEqual(accepted.body.plan.entries[0].instances, [{ id: 'orders' }])
    assert.equal(accepted.body.plan.entries[0].hint, '先查订单')
  } finally { cleanup() }
})

test('删除不可用模板：位置过期（另一客户端先删）回 404 且文件不变，比对一致时正常删', async () => {
  const { root, session, templates, call, cleanup } = fixture()
  try {
    const path = join(root, '.dsh', 'workset', 'templates.json')
    mkdirSync(join(root, '.dsh', 'workset'), { recursive: true })
    writeFileSync(path, `${JSON.stringify({
      version: 1,
      projectKey: templates.projectKey(session),
      templates: [
        { id: 'tpl_ok', name: '好模板', createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
        'not-an-object',
        { id: 'tpl_broken', name: null, createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
      ],
    }, null, 2)}\n`, 'utf8')

    // 两个客户端各读一次，拿到的是同一份 invalid[]（index 1 与 2）。
    const clientA = templates.list(session)
    const clientB = templates.list(session)
    assert.deepEqual(clientB.invalid.map(entry => entry.index), [1, 2])

    const first = await call('/plugins/workset/templates/delete', {
      sessionId: SESSION,
      invalidIndex: 0,
      invalidFileIndex: clientA.invalid[0].index,
      invalidReason: clientA.invalid[0].reason,
      invalidCount: clientA.invalid.length,
    })
    assert.equal(first.status, 200)
    assert.deepEqual(first.body.invalid.map(entry => entry.index), [1])

    // B 用过期位置提交：回 404，剩下的那条坏条目原样留在文件里。
    const stale = await call('/plugins/workset/templates/delete', {
      sessionId: SESSION,
      invalidIndex: 0,
      invalidFileIndex: clientB.invalid[0].index,
      invalidReason: clientB.invalid[0].reason,
      invalidCount: clientB.invalid.length,
    })
    assert.equal(stale.status, 404)
    assert.equal(stale.body.error.code, 'template-not-found')
    assert.match(stale.body.error.message, /已被改动/)
    const afterStale = JSON.parse(readFileSync(path, 'utf8'))
    assert.deepEqual(afterStale.templates.map(item => (typeof item === 'string' ? item : item.id)), ['tpl_ok', 'tpl_broken'])

    // 重读后用一致的信息删同一条：正常 200。
    const fresh = templates.list(session)
    const removed = await call('/plugins/workset/templates/delete', {
      sessionId: SESSION,
      invalidIndex: 0,
      invalidFileIndex: fresh.invalid[0].index,
      invalidReason: fresh.invalid[0].reason,
      invalidCount: fresh.invalid.length,
    })
    assert.equal(removed.status, 200)
    assert.deepEqual(removed.body.invalid, [])
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).templates.map(item => item.id), ['tpl_ok'])
  } finally { cleanup() }
})

test('删除不可用模板：缺省 invalidIndex 仍按 id 删（退路未变）', async () => {
  const { session, templates, call, cleanup } = fixture()
  try {
    const saved = templates.save(session, { name: 'A', snapshot: SNAPSHOT }).templates[0]
    const removed = await call('/plugins/workset/templates/delete', { sessionId: SESSION, id: saved.id })
    assert.equal(removed.status, 200)
    assert.deepEqual(removed.body.templates, [])

    const again = await call('/plugins/workset/templates/delete', { sessionId: SESSION, id: saved.id })
    assert.equal(again.status, 404)
    assert.equal(again.body.error.code, 'template-not-found')
  } finally { cleanup() }
})

test('删除不可用模板：带 invalidIndex 却缺 invalidCount 回 400 template-invalid，不写盘', async () => {
  const { root, session, templates, call, cleanup } = fixture()
  try {
    const path = join(root, '.dsh', 'workset', 'templates.json')
    mkdirSync(join(root, '.dsh', 'workset'), { recursive: true })
    writeFileSync(path, `${JSON.stringify({
      version: 1,
      projectKey: templates.projectKey(session),
      templates: [
        { id: 'tpl_ok', name: '好模板', createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
        { id: 'tpl_broken', name: null, createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
      ],
    }, null, 2)}\n`, 'utf8')
    const before = readFileSync(path, 'utf8')

    // 老 bundle 只传 invalidIndex（也许还带了辅助比对的 index/reason），缺总数就不能按位置删。
    const response = await call('/plugins/workset/templates/delete', {
      sessionId: SESSION,
      invalidIndex: 0,
      invalidFileIndex: 1,
      invalidReason: '模板条目缺少 id 或名称。',
    })
    assert.equal(response.status, 400)
    assert.equal(response.body.error.code, 'template-invalid')
    assert.match(response.body.error.message, /invalidCount/)
    assert.equal(readFileSync(path, 'utf8'), before, '缺伴生字段时不得写盘')
    assert.equal(templates.list(session).invalid.length, 1)
  } finally { cleanup() }
})

test('删除不可用模板：比对位置类型不合法回 400 template-invalid，不写盘', async () => {
  const { session, templates, call, cleanup } = fixture()
  try {
    const saved = templates.save(session, { name: 'A', snapshot: SNAPSHOT }).templates[0]
    const response = await call('/plugins/workset/templates/delete', {
      sessionId: SESSION,
      invalidIndex: 0,
      invalidFileIndex: '1',
      invalidCount: 1,
    })
    assert.equal(response.status, 400)
    assert.equal(response.body.error.code, 'template-invalid')
    assert.match(response.body.error.message, /比对位置/)
    assert.deepEqual(templates.list(session).templates.map(template => template.id), [saved.id])
  } finally { cleanup() }
})

test('删除不可用模板：按 invalid 位置删，回包与磁盘同步；位置不存在回 404', async () => {
  const { root, session, templates, call, cleanup } = fixture()
  try {
    const path = join(root, '.dsh', 'workset', 'templates.json')
    mkdirSync(join(root, '.dsh', 'workset'), { recursive: true })
    writeFileSync(path, `${JSON.stringify({
      version: 1,
      projectKey: templates.projectKey(session),
      templates: [
        { id: 'tpl_ok', name: '好模板', createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
        { id: 'tpl_broken', name: null, createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
      ],
    }, null, 2)}\n`, 'utf8')

    const removed = await call('/plugins/workset/templates/delete', { sessionId: SESSION, invalidIndex: 0, invalidCount: 1 })
    assert.equal(removed.status, 200)
    assert.deepEqual(removed.body.templates.map(template => template.id), ['tpl_ok'])
    assert.deepEqual(removed.body.invalid, [])

    const missing = await call('/plugins/workset/templates/delete', { sessionId: SESSION, invalidIndex: 0, invalidCount: 0 })
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error.code, 'template-not-found')
    assert.deepEqual(templates.list(session).templates.map(template => template.id), ['tpl_ok'])
  } finally { cleanup() }
})
