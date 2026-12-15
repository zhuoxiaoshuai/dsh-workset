import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTemplateDraft, deleteInvalidTemplate, templateSummary } from '../src/client/templates.ts'

const ENV = { id: 'local', displayName: '本机' }

const CATALOG = [{
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  category: '数据',
  order: 10,
  source: 'registered',
  tools: ['database_query'],
  instances: [{ id: 'sit', label: 'SIT', children: [{ id: 'orders', label: 'orders' }] }],
  fields: [{ key: 'schema', label: 'Schema', type: 'text', required: true }],
  registered: true,
  available: true,
}]

function template(entries) {
  return {
    id: 'tpl_1',
    name: '回归',
    createdAt: 1,
    updatedAt: 1,
    snapshot: { version: 1, environment: ENV, entries },
  }
}

test('模板应用：目标与字段合法时重建草稿', () => {
  const result = buildTemplateDraft(template([{
    plugin: 'dsh-database',
    instances: [{ id: 'sit', children: ['orders'] }],
    fields: { schema: 'public' },
    hint: '先查订单',
    recordVisible: false,
  }]), CATALOG, ENV)
  assert.deepEqual(result.issues, [])
  assert.equal(result.entries.length, 1)
  assert.deepEqual(result.entries[0].targets, [{ id: 'sit', children: ['orders'] }])
  assert.equal(result.entries[0].fields.schema, 'public')
  assert.equal(result.entries[0].hint, '先查订单')
  assert.equal(result.entries[0].recordVisible, false)
})

test('模板应用：插件缺失不加入并给出差异', () => {
  const result = buildTemplateDraft(template([{ plugin: 'gone' }]), CATALOG, ENV)
  assert.equal(result.entries.length, 0)
  assert.equal(result.issues[0].kind, 'plugin-missing')
  assert.match(result.issues[0].message, /gone/)
})

test('模板应用：失效目标和失效子库被清空并逐条提示', () => {
  const result = buildTemplateDraft(template([{
    plugin: 'dsh-database',
    instances: [{ id: 'uat', children: ['missing'] }, { id: 'sit', children: ['orders', 'missing'] }],
  }]), CATALOG, ENV)
  assert.deepEqual(result.entries[0].targets, [{ id: 'sit', children: ['orders'] }])
  assert.ok(result.issues.some(issue => issue.kind === 'target-invalid'))
  assert.ok(result.issues.some(issue => issue.kind === 'child-invalid'))
})

test('模板应用：字段缺失、未知字段与环境变化都会被标出', () => {
  const result = buildTemplateDraft({
    ...template([{ plugin: 'dsh-database', fields: { old: 'x' } }]),
    snapshot: { version: 1, environment: { id: 'sit', displayName: 'SIT' }, entries: [{ plugin: 'dsh-database', fields: { old: 'x' } }] },
  }, CATALOG, ENV)
  assert.ok(result.issues.some(issue => issue.kind === 'environment-invalid'))
  assert.ok(result.issues.some(issue => issue.kind === 'field-invalid' && issue.message.includes('Schema')))
  assert.ok(result.issues.some(issue => issue.kind === 'field-invalid' && issue.message.includes('old')))
  assert.equal(templateSummary(result.issues), '字段失效 2 · 环境变化 1')
})

test('模板应用：目标全失效时明确要求重新选目标，而不是留下一条无目标条目', () => {
  // 模板里只写了已下线的 uat，当前目录只有 sit：应用后这条会变成 targets: []，
  // 确认时被 Host 以 400 target-invalid 拒。应用阶段就必须说清「该插件需要重新选择目标」。
  const result = buildTemplateDraft(template([{
    plugin: 'dsh-database',
    instances: [{ id: 'uat' }],
  }]), CATALOG, ENV)
  assert.deepEqual(result.entries[0].targets, [])
  const required = result.issues.filter(issue => issue.kind === 'target-required')
  assert.equal(required.length, 1)
  assert.equal(required[0].plugin, 'dsh-database')
  assert.match(required[0].message, /「数据库」需要重新选择目标/)
  assert.match(required[0].message, /再确认/)
  assert.match(templateSummary(result.issues), /需补选目标 1/)
})

test('模板应用：目标全失效且插件当前没有可选项时，给出可执行的出口', () => {
  const emptyCatalog = [{ ...CATALOG[0], instances: [] }]
  const result = buildTemplateDraft(template([{
    plugin: 'dsh-database',
    instances: [{ id: 'uat' }],
  }]), emptyCatalog, ENV)
  const required = result.issues.filter(issue => issue.kind === 'target-required')
  assert.equal(required.length, 1)
  assert.match(required[0].message, /需要重新选择目标/)
  assert.match(required[0].message, /没有可用目标/)
  assert.match(required[0].message, /添加目标|移除该插件/)
})

test('模板应用：只要还留着一个有效目标，就不报「需要重新选目标」', () => {
  const result = buildTemplateDraft(template([{
    plugin: 'dsh-database',
    instances: [{ id: 'uat' }, { id: 'sit' }],
  }]), CATALOG, ENV)
  assert.deepEqual(result.entries[0].targets, [{ id: 'sit' }])
  assert.equal(result.issues.some(issue => issue.kind === 'target-required'), false)
})

test('删除不可用模板按 invalid 位置提交，不再要求 id；即使列表里没有这条也要带 invalidCount', async () => {
  const original = globalThis.fetch
  const seen = []
  try {
    globalThis.fetch = async (path, init) => {
      seen.push([path, JSON.parse(init.body)])
      return new Response(JSON.stringify({ projectKey: '/p', storage: 'project', templates: [], invalid: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    // 连 `invalid` 字段都没有（= 读到的坏条目为空）也必须带上总数，Host 不接受缺伴生字段的按位置删。
    const next = await deleteInvalidTemplate('session-1', 1, {})
    // 位置删除的伴生必填：Host 缺 invalidCount 直接 400，所以请求体里永远有它。
    assert.deepEqual(seen, [['/plugins/workset/templates/delete', { sessionId: 'session-1', invalidIndex: 1, invalidCount: 0 }]])
    assert.deepEqual(next.invalid, [])
  } finally {
    globalThis.fetch = original
  }
})

test('删除不可用模板把读到的 index/reason 与 invalid 总数一并回传，供 Host 判断位置是否过期', async () => {
  const original = globalThis.fetch
  const seen = []
  try {
    globalThis.fetch = async (path, init) => {
      seen.push([path, JSON.parse(init.body)])
      return new Response(JSON.stringify({ projectKey: '/p', storage: 'project', templates: [], invalid: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    await deleteInvalidTemplate('session-1', 0, {
      invalid: [
        { index: 2, reason: '模板条目不是对象。' },
        { index: 5, reason: '模板条目缺少 id 或名称。' },
      ],
    })
    assert.deepEqual(seen, [['/plugins/workset/templates/delete', {
      sessionId: 'session-1',
      invalidIndex: 0,
      invalidFileIndex: 2,
      invalidReason: '模板条目不是对象。',
      invalidCount: 2,
    }]])
  } finally {
    globalThis.fetch = original
  }
})
