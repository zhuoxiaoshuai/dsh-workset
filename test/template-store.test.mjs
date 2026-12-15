import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TemplateStore } from '../src/workset/template-store.ts'

const SNAPSHOT = {
  version: 1,
  environment: { id: 'local', displayName: '本机' },
  entries: [
    { plugin: 'database', instances: [{ id: 'sit', children: ['orders'] }], fields: { schema: 'public' }, recordVisible: true },
  ],
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'workset-template-'))
  return {
    root,
    session: { header: { cwd: root } },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

test('模板按项目目录保存并在另一个会话里可见', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    const empty = store.list(session)
    assert.equal(empty.projectKey, root.replaceAll('\\', '/'))
    assert.equal(empty.storage, 'project')
    assert.deepEqual(empty.templates, [])

    const saved = store.save(session, { name: '发布前回归', note: '只跑数据库', snapshot: SNAPSHOT })
    assert.equal(saved.templates.length, 1)
    assert.equal(saved.templates[0].name, '发布前回归')
    assert.equal(saved.templates[0].snapshot.entries.length, 1)
    assert.ok(existsSync(join(root, '.dsh', 'workset', 'templates.json')))

    const otherSession = { header: { cwd: root } }
    const secondStore = new TemplateStore(join(root, 'other-home'))
    const shared = secondStore.list(otherSession)
    assert.equal(shared.storage, 'project')
    assert.equal(shared.templates.length, 1)
    assert.equal(shared.templates[0].id, saved.templates[0].id)
  } finally { cleanup() }
})

test('更新与删除会持久化；不存在的 id 报 template-not-found，列表不变', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    const saved = store.save(session, { name: 'A', snapshot: SNAPSHOT }).templates[0]
    const updated = store.update(session, { id: saved.id, name: 'B', note: '改过' })
    assert.equal(updated.templates[0].name, 'B')
    assert.equal(updated.templates[0].note, '改过')
    assert.ok(updated.templates[0].updatedAt >= saved.updatedAt)
    // 不存在的 id 不能回「改成功了」。
    assert.throws(() => store.update(session, { id: 'tpl_missing', name: 'C' }), error => error.code === 'template-not-found')
    // 显式传空名与 save 同口径。
    assert.throws(() => store.update(session, { id: saved.id, name: '   ' }), /模板名称不能为空/)
    assert.throws(() => store.remove(session, 'tpl_missing'), error => error.code === 'template-not-found')
    assert.deepEqual(store.list(session).templates.map(template => template.name), ['B'])
    const removed = store.remove(session, saved.id)
    assert.deepEqual(removed.templates, [])
  } finally { cleanup() }
})

test('无法解析的模板条目在列表里标成不可用，下一次写入时原样保留', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    const path = join(root, '.dsh', 'workset', 'templates.json')
    store.list(session)
    writeFileSync(path, `${JSON.stringify({
      version: 1,
      projectKey: store.projectKey(session),
      templates: [
        { id: 'tpl_ok', name: '好模板', createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
        { id: 'tpl_broken', name: null, createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
      ],
    }, null, 2)}\n`, 'utf8')

    const listed = store.list(session)
    assert.deepEqual(listed.templates.map(template => template.id), ['tpl_ok'])
    assert.equal(listed.invalid.length, 1)
    assert.equal(listed.invalid[0].index, 1)
    assert.match(listed.invalid[0].reason, /名称/)

    store.save(session, { name: '新模板', snapshot: SNAPSHOT })
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(raw.templates.length, 3)
    assert.ok(raw.templates.some(item => item.id === 'tpl_broken' && item.name === null), '非法条目被写操作永久删除')
    assert.deepEqual(store.list(session).templates.map(template => template.name), ['新模板', '好模板'])
  } finally { cleanup() }
})

test('坏模板文件备份后返回空列表，不阻断页面', () => {
  const { root, session, cleanup } = fixture()
  try {
    const path = join(root, '.dsh', 'workset', 'templates.json')
    const store = new TemplateStore(root)
    store.list(session)
    writeFileSync(path, '{ bad json', 'utf8')
    const listed = store.list(session)
    assert.deepEqual(listed.templates, [])
    assert.ok(existsSync(path + '.bak'))
  } finally { cleanup() }
})

test('模板快照校验：缺 plugin、字段类型不合法会被拒绝', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    assert.throws(() => store.save(session, {
      name: '坏模板',
      snapshot: { version: 1, environment: { id: 'local' }, entries: [{ instances: [] }] },
    }), /plugin/)
    assert.throws(() => store.save(session, {
      name: '坏字段',
      snapshot: { version: 1, environment: { id: 'local' }, entries: [{ plugin: 'database', fields: { schema: { x: 1 } } }] },
    }), /不是合法值/)
  } finally { cleanup() }
})

test('全局项目（无 cwd）落到用户目录', () => {
  const root = mkdtempSync(join(tmpdir(), 'workset-template-global-'))
  try {
    const store = new TemplateStore(root)
    const session = { header: {} }
    const result = store.save(session, { name: '全局', snapshot: SNAPSHOT })
    assert.equal(result.projectKey, 'global')
    assert.equal(result.storage, 'user')
    assert.ok(existsSync(join(root, '.dsh', 'workset', 'templates', 'global.json')))
    const raw = JSON.parse(readFileSync(join(root, '.dsh', 'workset', 'templates', 'global.json'), 'utf8'))
    assert.equal(raw.templates.length, 1)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
