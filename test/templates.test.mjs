import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTemplateDraft,
  builtinTemplates,
  parseTemplateImport,
  serializeTemplateExport,
  templateExportFileName,
  templateNameFromPlan,
  templateSnapshotFromPlan,
  templateSummary,
} from '../src/client/templates.ts'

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

test('模板应用：字段合法时重建草稿', () => {
  const result = buildTemplateDraft(template([{
    plugin: 'dsh-database',
    fields: { schema: 'public' },
    hint: '先查订单',
    recordVisible: false,
  }]), CATALOG, ENV)
  assert.deepEqual(result.issues, [])
  assert.equal(result.entries.length, 1)
  assert.deepEqual(result.entries[0].fields, { schema: 'public' })
  assert.equal(result.entries[0].hint, '先查订单')
  assert.equal(result.entries[0].recordVisible, false)
})

test('模板应用：插件缺失不加入并给出差异', () => {
  const result = buildTemplateDraft(template([{ plugin: 'gone' }]), CATALOG, ENV)
  assert.equal(result.entries.length, 0)
  assert.equal(result.issues[0].kind, 'plugin-missing')
  assert.match(result.issues[0].message, /gone/)
})

test('模板应用：旧快照里的目标字样被忽略，只按字段重建', () => {
  const result = buildTemplateDraft(template([{
    plugin: 'dsh-database',
    instances: [{ id: 'uat', children: ['missing'] }],
    fields: { schema: 'public' },
  }]), CATALOG, ENV)
  assert.deepEqual(result.issues, [])
  assert.equal('targets' in result.entries[0], false)
  assert.equal('instances' in result.entries[0], false)
  assert.deepEqual(result.entries[0].fields, { schema: 'public' })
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

test('six built-in scenarios start a draft in the current environment without saved parameters', () => {
  const environment = { id: 'remote-a', displayName: '测试环境' }
  const suggestions = builtinTemplates(environment)
  assert.equal(suggestions.length, 6)
  assert.equal(new Set(suggestions.map(item => item.id)).size, 6)
  for (const suggestion of suggestions) {
    assert.equal(suggestion.builtin, true)
    assert.deepEqual(suggestion.snapshot.environment, environment)
    assert.ok(suggestion.snapshot.entries.length >= 2)
    assert.ok(suggestion.snapshot.entries.every(entry => Object.keys(entry).join(',') === 'plugin'))
  }
  const draft = buildTemplateDraft(suggestions[0], [], environment)
  assert.deepEqual(draft.entries, [])
  assert.ok(draft.issues.every(issue => issue.kind === 'plugin-missing'))
})

test('模板导出：多个模板序列化去掉本地 id 与时间戳，文件名带时间', () => {
  const bundle = serializeTemplateExport([
    template([{ plugin: 'dsh-database', fields: { schema: 'public' } }]),
    { ...template([{ plugin: 'gone' }]), id: 'tpl_2', name: '空壳', note: '备注' },
  ])
  assert.deepEqual(bundle, {
    version: 1,
    templates: [
      {
        name: '回归',
        snapshot: { version: 1, environment: ENV, entries: [{ plugin: 'dsh-database', fields: { schema: 'public' } }] },
      },
      {
        name: '空壳',
        note: '备注',
        snapshot: { version: 1, environment: ENV, entries: [{ plugin: 'gone' }] },
      },
    ],
  })
  assert.equal(templateExportFileName(new Date(2026, 11, 17, 9, 5)), 'workset-templates-20261217-0905.json')
})

test('模板导入解析：支持导出包和数组，坏文件给出可读错误', () => {
  const exported = serializeTemplateExport([template([{ plugin: 'dsh-database' }])])
  const parsed = parseTemplateImport(JSON.stringify(exported), 'a.json')
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].name, '回归')
  assert.deepEqual(parsed[0].snapshot, exported.templates[0].snapshot)

  const array = parseTemplateImport(JSON.stringify([{ name: '单个', snapshot: exported.templates[0].snapshot }]))
  assert.equal(array[0].name, '单个')

  assert.throws(() => parseTemplateImport('{bad', 'x.json'), /x\.json 不是合法 JSON/)
  assert.throws(() => parseTemplateImport('{"version":2,"templates":[]}', 'v2.json'), /导出版本不受支持/)
  assert.throws(() => parseTemplateImport('{"templates":[]}', 'empty.json'), /里没有模板/)
  assert.throws(() => parseTemplateImport('{"templates":[{"snapshot":{}}]}', 'noname.json'), /第 1 个模板缺少名称/)
  assert.throws(() => parseTemplateImport('{"templates":[{"name":"A"}]}', 'nosnap.json'), /第 1 个模板缺少快照/)
})

test('方案转模板快照：带入环境、提示、参数与记录开关，空值不落盘', () => {
  const snapshot = templateSnapshotFromPlan({
    environment: { id: 'local', displayName: '本机' },
    entries: [
      { plugin: 'dsh-database', hint: '先查小表', fields: { schema: 'public', tables: ['users'] }, recordVisible: false },
      { plugin: 'dsh-remote-exec', hint: '   ', fields: {} },
      { plugin: 'dsh-code-search', recordVisible: true },
    ],
  })
  assert.deepEqual(snapshot, {
    version: 1,
    environment: { id: 'local', displayName: '本机' },
    entries: [
      { plugin: 'dsh-database', hint: '先查小表', fields: { schema: 'public', tables: ['users'] }, recordVisible: false },
      { plugin: 'dsh-remote-exec' },
      { plugin: 'dsh-code-search' },
    ],
  })
  // 生成的快照可直接作为模板应用（与草稿重建口径兼容）
  const catalog = [{
    ...CATALOG[0],
    fields: [
      { key: 'schema', label: 'Schema', type: 'text' },
      { key: 'tables', label: '数据表', type: 'multi-select', options: [{ value: 'users', label: 'users' }] },
    ],
  }]
  const draft = buildTemplateDraft({ id: 'tpl_x', name: 'x', createdAt: 1, updatedAt: 1, snapshot }, catalog, ENV)
  // 其余两个插件不在测试目录里，按既有口径记为缺失；命中的条目字段原样应用
  assert.deepEqual(draft.issues.map(issue => issue.kind), ['plugin-missing', 'plugin-missing'])
  assert.equal(draft.entries[0].plugin, 'dsh-database')
  assert.equal(draft.entries[0].hint, '先查小表')
  assert.deepEqual(draft.entries[0].fields, { schema: 'public', tables: ['users'] })
  assert.equal(draft.entries[0].recordVisible, false)
})

test('模板命名：第 N 轮 + 最多两个插件，超长截断，无轮次用当前方案', () => {
  assert.equal(templateNameFromPlan(['数据库', '远端执行'], 3), '第 3 轮 · 数据库+远端执行')
  assert.equal(templateNameFromPlan(['数据库', '远端执行', '代码检索', '可视化'], 2), '第 2 轮 · 数据库+远端执行 等 4 个')
  assert.equal(templateNameFromPlan(['数据库'], null), '当前方案 · 数据库')
  assert.equal(templateNameFromPlan([], 4), '第 4 轮')
  assert.equal(templateNameFromPlan(['  '], null), '当前方案')
  const long = templateNameFromPlan(['很长的插件名称'.repeat(6), '另一个很长的插件'.repeat(6)], 12)
  assert.equal(long.length, 60)
  assert.ok(long.endsWith('…'))
})
