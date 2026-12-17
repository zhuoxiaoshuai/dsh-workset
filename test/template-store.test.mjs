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

test('更新与删除会持久化，不存在的 id 不报错', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    const saved = store.save(session, { name: 'A', snapshot: SNAPSHOT }).templates[0]
    const updated = store.update(session, { id: saved.id, name: 'B', note: '改过' })
    assert.equal(updated.templates[0].name, 'B')
    assert.equal(updated.templates[0].note, '改过')
    assert.ok(updated.templates[0].updatedAt >= saved.updatedAt)
    const missing = store.update(session, { id: 'tpl_missing', name: 'C' })
    assert.equal(missing.templates.length, 1)
    const removed = store.remove(session, saved.id)
    assert.deepEqual(removed.templates, [])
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

test('一次导入多个模板：重建 id、保留顺序和快照并拒绝非法内容', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    const existing = store.save(session, { name: '已有', snapshot: SNAPSHOT }).templates[0]
    const result = store.importTemplates(session, {
      templates: [
        { id: 'shared-id', name: '导入一', note: '说明一', snapshot: SNAPSHOT },
        { name: '导入二', snapshot: { ...SNAPSHOT, environment: { id: 'sit', displayName: 'SIT' } } },
      ],
    })
    assert.equal(result.imported, 2)
    assert.deepEqual(result.templates.map(item => item.name), ['导入一', '导入二', '已有'])
    assert.equal(result.templates[0].note, '说明一')
    assert.equal(result.templates[1].snapshot.environment.id, 'sit')
    assert.notEqual(result.templates[0].id, 'shared-id')
    assert.equal(new Set(result.templates.map(item => item.id)).size, 3)
    assert.notEqual(result.templates[0].id, existing.id)

    assert.throws(() => store.importTemplates(session, { templates: [] }), /没有模板/)
    assert.throws(() => store.importTemplates(session, { templates: [{ snapshot: SNAPSHOT }] }), /缺少名称/)
    assert.throws(() => store.importTemplates(session, {
      templates: [{ name: '坏', snapshot: { version: 1, environment: { id: 'local' }, entries: [{ plugin: '' }] } }],
    }), /plugin/)
    assert.throws(() => store.importTemplates(session, {
      templates: Array.from({ length: 101 }, (_, index) => ({ name: `T${index}`, snapshot: SNAPSHOT })),
    }), /一次最多导入 100/)

    const listed = store.list(session)
    assert.equal(listed.templates.length, 3)
  } finally { cleanup() }
})
