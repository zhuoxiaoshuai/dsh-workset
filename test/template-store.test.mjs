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
    // 写回后的 index 必须与磁盘位置一致：save 把新模板放头部，坏条目整体后移到 2。
    assert.deepEqual(store.list(session).invalid.map(item => item.index), [2])
  } finally { cleanup() }
})

test('不可用模板按 invalid 列表位置删除：可用模板与其它坏条目原样保留', () => {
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
        'not-an-object',
        { id: 'tpl_broken', name: null, createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
      ],
    }, null, 2)}\n`, 'utf8')

    const listed = store.list(session)
    assert.equal(listed.invalid.length, 2)
    // invalid[].index 是文件里的原始位置，页面拿到的是 invalid[] 里的顺序；删除按后者寻址。
    assert.deepEqual(listed.invalid.map(item => item.index), [1, 2])

    const removed = store.removeInvalid(session, 0)
    assert.deepEqual(removed.templates.map(template => template.id), ['tpl_ok'])
    assert.equal(removed.invalid.length, 1)
    assert.match(removed.invalid[0].reason, /名称/)
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    assert.deepEqual(raw.templates.map(item => (typeof item === 'string' ? item : item.id)), ['tpl_ok', 'tpl_broken'])

    // 位置越界与「指向已删除的位置」都按不存在回，不能顺手删掉可用模板。
    assert.throws(() => store.removeInvalid(session, 9), error => error.code === 'template-not-found')
    assert.throws(() => store.removeInvalid(session, -1), /位置/)
    assert.throws(() => store.removeInvalid(session, 'x'), /位置/)
    assert.deepEqual(store.list(session).templates.map(template => template.id), ['tpl_ok'])
  } finally { cleanup() }
})

test('两个客户端各持旧列表：过期位置回 template-not-found，不删到另一条坏条目', () => {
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
        'not-an-object',
        { id: 'tpl_broken', name: null, createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
      ],
    }, null, 2)}\n`, 'utf8')

    // A、B 先后读同一份列表，各自拿到 invalid[0] = 文件位置 1 的那条。
    const clientA = store.list(session)
    const clientB = store.list(session)
    assert.deepEqual(clientA.invalid.map(item => item.index), [1, 2])
    // 页面提交的内容：位置 + 读到的那个条目 + invalid 总数（见 deleteInvalidTemplate）。
    const asPayload = (list, position) => ({ ...list.invalid[position], count: list.invalid.length })

    const first = store.removeInvalid(session, 0, asPayload(clientA, 0))
    assert.deepEqual(first.invalid.map(item => item.index), [1])

    // B 用旧位置 0 再删：那个位置现在是另一条坏条目（tpl_broken），必须拒。
    assert.throws(
      () => store.removeInvalid(session, 0, asPayload(clientB, 0)),
      error => error.code === 'template-not-found' && /已被改动/.test(error.message),
    )
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    assert.deepEqual(
      raw.templates.map(item => (typeof item === 'string' ? item : item.id)),
      ['tpl_ok', 'tpl_broken'],
      '过期位置删到了另一条坏条目',
    )
    assert.equal(store.list(session).invalid.length, 1)

    // 一致时正常删：重新读一次，用同一条的 index/reason/count 提交。
    const fresh = store.list(session)
    const removed = store.removeInvalid(session, 0, asPayload(fresh, 0))
    assert.deepEqual(removed.invalid, [])
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).templates.map(item => item.id), ['tpl_ok'])
  } finally { cleanup() }
})

test('两条坏条目原因相同、位置又顶到同一格时，靠 invalid 总数拦住过期位置', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    const path = join(root, '.dsh', 'workset', 'templates.json')
    store.list(session)
    // 两条都是「缺 id 或名称」，reason 完全一样；删掉一条后剩下那条的 index 正好顶到 1。
    writeFileSync(path, `${JSON.stringify({
      version: 1,
      projectKey: store.projectKey(session),
      templates: [
        { id: 'tpl_bad1', name: null, createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
        { id: 'tpl_bad2', name: '  ', createdAt: 1, updatedAt: 1, snapshot: SNAPSHOT },
      ],
    }, null, 2)}\n`, 'utf8')

    const clientA = store.list(session)
    const clientB = store.list(session)
    assert.deepEqual(clientA.invalid.map(item => item.reason), clientB.invalid.map(item => item.reason))

    store.removeInvalid(session, 0, { ...clientA.invalid[0], count: clientA.invalid.length })
    const shifted = store.list(session)
    assert.equal(shifted.invalid.length, 1)
    // 剩下的那条：index 与 reason 都与 B 旧列表里的第 1 条一模一样，只有总数不同。
    assert.equal(shifted.invalid[0].index, clientB.invalid[0].index)
    assert.equal(shifted.invalid[0].reason, clientB.invalid[0].reason)

    assert.throws(
      () => store.removeInvalid(session, 0, { ...clientB.invalid[0], count: clientB.invalid.length }),
      error => error.code === 'template-not-found',
    )
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).templates.length, 1)
  } finally { cleanup() }
})

test('坏条目比对：reason 不符或比对位置不合法都不删，比对通过才删', () => {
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

    assert.throws(
      () => store.removeInvalid(session, 0, { index: 1, reason: '模板条目不是对象。' }),
      error => error.code === 'template-not-found',
    )
    assert.throws(() => store.removeInvalid(session, 0, { index: -1 }), /比对位置/)
    assert.throws(() => store.removeInvalid(session, 0, { count: 1.5 }), /比对数量/)
    assert.throws(() => store.removeInvalid(session, 0, { index: 1, count: 5 }), error => error.code === 'template-not-found')
    assert.equal(store.list(session).invalid.length, 1)

    // 只带 index（缺 reason）也能比对通过并删除。
    const removed = store.removeInvalid(session, 0, { index: 1 })
    assert.deepEqual(removed.invalid, [])
    assert.deepEqual(store.list(session).templates.map(template => template.id), ['tpl_ok'])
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
