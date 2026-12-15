/**
 * 路由层回包：模板写操作与方案确认的错误码必须让调用方分清「改成功了」和「没有这条」。
 *
 * 这里只替宿主装配最薄的一层：`effect` 直接执行、`webServer.register` 收下 handler、
 * `connection.admit` 放行。请求体走真实的 `readBody`，回包走真实的错误信封。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { WorksetEntries } from '../src/workset/entries.ts'
import { registerWorksetRoutes } from '../src/workset/routes.ts'
import { TemplateStore } from '../src/workset/template-store.ts'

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
