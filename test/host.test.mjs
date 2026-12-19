import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { byScope, scopedToolNames, discoverGroups, mergeCatalog } from '../src/workset/discover.ts'
import { WorksetEntries, buildFieldArgs, resolveFieldOptions, validateFieldValues } from '../src/workset/entries.ts'
import { createWorksetGuard } from '../src/workset/guard.ts'
import { PlanStore, latestPlan, planAt } from '../src/workset/plan-store.ts'
import { createWorksetPlansService } from '../src/workset/plans-service.ts'
import { createPromptSection, renderPlanPrompt } from '../src/workset/prompt.ts'
import { confirmPlan, registerWorksetRoutes } from '../src/workset/routes.ts'
import { deriveRound, latestTurn, listRounds, attachDeclarations, declarationFrom, truncateArgs } from '../src/workset/round.ts'
import { buildCallDetail } from '../src/workset/call-detail.ts'
import { buildStepDetail } from '../src/workset/step-detail.ts'
import { scopeHeaderTools, summarizeHeader } from '../src/workset/header.ts'
import { isSamePlan, normalizeHint, parsePlanData } from '../src/workset/types.ts'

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
  assert.deepEqual(
    parsePlanData({
      revision: 2, environment: { id: 'local' }, injectedTools: ['a'],
      entries: [{ plugin: 'p', instances: [{ id: 'c1', children: ['db1'] }], instance: { id: 'c1' } }],
    }),
    {
      revision: 2, environment: { id: 'local' }, injectedTools: ['a'],
      // 旧记录里的目标字样在读取时直接丢掉：工作集不再有「目标」概念。
      entries: [{ plugin: 'p' }],
    },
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

test('catalog merge drops legacy target sources and keeps the rest of the declaration', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database', group: '数据', tools: ['database_query'],
    fields: [{ key: 'schema', label: '默认 Schema', type: 'text' }],
    // 旧插件仍可能带这两个字段：注册时直接忽略，不进目录。
    instances: [{ id: 'order-sit', label: '订单库 · SIT' }],
    instanceArg: 'connectionId',
  })
  const first = mergeCatalog(entries.list(), [])
  assert.equal('instances' in first[0], false)
  assert.equal('instanceArg' in first[0], false)
  assert.deepEqual(first[0].fields?.map(field => field.key), ['schema'])
})

test('declared business fields survive catalog merge and keep their option values', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: '数据',
    label: '数据库',
    category: 'database',
    tools: ['database_execute_sql', 'database_catalog'],
    fields: [
      { key: 'schema', label: '默认 Schema', type: 'text', arg: 'schema', tools: ['database_execute_sql'] },
      { key: 'limit', label: '行数上限', type: 'number', default: 200, min: 1, max: 10000 },
      { key: 'publish', label: '结果发布', type: 'select', default: 'workbench', options: ['workbench', { value: 'model', label: '仅模型' }] },
      { key: 'brief', label: '表结构摘要', type: 'switch', default: true },
    ],
  })
  const catalog = mergeCatalog(entries.list(), [])
  assert.equal(catalog[0].label, '数据库')
  assert.equal(catalog[0].category, 'database')
  assert.equal(catalog[0].fields.length, 4)
  assert.deepEqual(catalog[0].fields[2].options.map(option => option.value), ['workbench', 'model'])
  assert.equal(catalog[0].fields[2].options[1].label, '仅模型')
  assert.equal(catalog[0].fields[1].default, 200)
})

test('tree multi-select keeps nested options and validates against the whole tree', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'tables',
      label: '数据表',
      type: 'tree-multi-select',
      options: [
        {
          value: 'c1',
          label: '订单库',
          children: [
            { value: 'orders', label: 'orders' },
            { value: 'db1', label: '库1', children: [{ value: 'users', label: 'users' }] },
          ],
        },
        { value: 'c2', label: '用户库' },
      ],
    }],
  })
  const field = mergeCatalog(entries.list(), [])[0].fields[0]
  assert.equal(field.options[0].children.length, 2)
  assert.deepEqual(field.options[0].children[1].children.map(item => item.value), ['users'])
  const ok = validateFieldValues([field], { tables: ['orders', 'users', 'c2'] })
  assert.deepEqual(ok.values.tables, ['orders', 'users', 'c2'])
  const bad = validateFieldValues([field], { tables: ['missing'] })
  assert.equal(bad.issues[0].code, 'FIELD_OPTION_UNKNOWN')
})

/** 自上而下串成一条选项链，层级与节点数不设业务上限。 */
function chainOptions(keys) {
  let current = { value: keys[keys.length - 1], label: keys[keys.length - 1] }
  for (let index = keys.length - 2; index >= 0; index -= 1) {
    current = { value: keys[index], label: keys[index], children: [current] }
  }
  return [current]
}

test('tree options keep deep nesting and reject duplicated values in one batch', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'path',
      label: '层级',
      type: 'tree-multi-select',
      options: chainOptions(['a', 'b', 'c', 'd', 'e', 'f', 'g']),
    }],
  })
  const field = mergeCatalog(entries.list(), [])[0].fields[0]
  // 六层以上嵌套不截断，最深的叶子 g 仍可取到。
  let cursor = field.options[0]
  for (let level = 0; level < 6; level += 1) cursor = cursor.children[0]
  assert.equal(cursor.value, 'g')

  const dup = new WorksetEntries()
  assert.throws(() => dup.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'path',
      label: '层级',
      type: 'tree-multi-select',
      options: [{ value: 'a', label: 'a' }, { value: 'a', label: '重复 a' }],
    }],
  }), /选项 value 重复：a/)
})

test('dynamic tree options register a loader, serialize a marker and resolve on demand', async () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'tables',
      label: '数据表',
      type: 'tree-multi-select',
      options: async () => [{
        value: 'db1',
        label: '库1',
        children: [
          { value: 'users', label: 'users' },
          { value: 'orders', label: 'orders' },
        ],
      }],
    }],
  })
  const field = mergeCatalog(entries.list(), [])[0].fields[0]
  assert.equal(field.dynamicOptions, true)
  assert.equal(typeof field.options, 'function')
  const serialized = JSON.parse(JSON.stringify(field))
  assert.equal(serialized.dynamicOptions, true)
  assert.equal(serialized.options, undefined)
  const options = await resolveFieldOptions(field)
  assert.deepEqual(options[0].children.map(item => item.value), ['users', 'orders'])
  const checked = validateFieldValues([field], { tables: ['anything'] })
  assert.deepEqual(checked.issues, [])
  assert.deepEqual(checked.values.tables, ['anything'])
  entries.rememberOptions('p', 'tables', options)
  const live = fieldKey => entries.optionsSnapshot('p', fieldKey.key)
  const bad = validateFieldValues([field], { tables: ['missing'] }, live)
  assert.equal(bad.issues[0].code, 'FIELD_OPTION_UNKNOWN')
  const good = validateFieldValues([field], { tables: ['users'] }, live)
  assert.equal(good.issues.length, 0)
  const text = renderPlanPrompt(
    localPlan({ entries: [{ plugin: 'p', fields: { tables: ['users'] } }] }),
    () => [field],
    () => options,
  )
  assert.match(text, /数据表=库1\/users/)
})

test('dynamic provider returning duplicated values rejects the whole batch', async () => {
  const field = {
    key: 'tables', label: '数据表', type: 'tree-multi-select',
    options: async () => [{ value: 'a', label: 'A' }, { value: 'a', label: '重复 a' }],
  }
  await assert.rejects(resolveFieldOptions(field), /选项 value 重复：a/)
})

test('tree-select accepts any selectable node, rejects grouping nodes', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'table',
      label: '数据表',
      type: 'tree-select',
      options: [{
        value: 'c1', label: '订单库', selectable: false,
        children: [
          { value: 'orders', label: 'orders' },
          { value: 'users', label: 'users' },
        ],
      }],
    }],
  })
  const field = entries.fieldsOf('p')[0]
  const ok = validateFieldValues([field], { table: 'orders' })
  assert.deepEqual(ok.values.table, 'orders')
  // 分组节点（selectable:false）不是可取值，哪怕它有子节点。
  const parent = validateFieldValues([field], { table: 'c1' })
  assert.equal(parent.issues[0].code, 'FIELD_INVALID')
  assert.match(parent.issues[0].message, /不可选/)
  const missing = validateFieldValues([field], { table: 'missing' })
  assert.equal(missing.issues[0].code, 'FIELD_OPTION_UNKNOWN')
  assert.match(missing.issues[0].message, /选项无效/)

  // 父节点可选：中间层直接当值合法，default 同样放行。
  const nested = new WorksetEntries()
  nested.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'table', label: '数据表', type: 'tree-select', default: 'c1',
      options: [{ value: 'c1', label: '订单库', children: [{ value: 'orders', label: 'orders' }] }],
    }],
  })
  const nestedField = nested.fieldsOf('p')[0]
  assert.equal(nestedField.default, 'c1')
  assert.deepEqual(validateFieldValues([nestedField], { table: 'c1' }).values.table, 'c1')

  // default 指向分组节点：注册直接抛 OptionTreeError。
  const badDefault = new WorksetEntries()
  assert.throws(() => badDefault.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'table', label: '数据表', type: 'tree-select', default: 'c1',
      options: [{ value: 'c1', label: '订单库', selectable: false, children: [{ value: 'orders', label: 'orders' }] }],
    }],
  }), /default is not a selectable node/)
})

test('dynamic tree-select skips validation without a snapshot and validates after rememberOptions', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'table',
      label: '数据表',
      type: 'tree-select',
      options: async () => [{
        value: 'c1', label: '订单库',
        children: [{ value: 'orders', label: 'orders' }],
      }],
    }],
  })
  const field = entries.fieldsOf('p')[0]
  // 没有快照：校验跳过，未知值也不拦。
  const fresh = validateFieldValues([field], { table: 'anything' }, () => undefined)
  assert.deepEqual(fresh.issues, [])

  const options = [{
    value: 'c1', label: '订单库',
    children: [{ value: 'orders', label: 'orders' }],
  }]
  entries.rememberOptions('p', 'table', options)
  const live = () => entries.optionsSnapshot('p', 'table')
  const missing = validateFieldValues([field], { table: 'missing' }, live)
  assert.equal(missing.issues[0].code, 'FIELD_OPTION_UNKNOWN')
  // 快照里的父节点同样可选，不再限制叶子。
  const parent = validateFieldValues([field], { table: 'c1' }, live)
  assert.deepEqual(parent.values.table, 'c1')
  assert.deepEqual(parent.issues, [])
})

test('groups are normalized, sorted, dirty groups skipped, and passed through the catalog', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    groups: [
      { key: 'z', label: '后置组', order: 20 },
      { key: 'base', label: '基础', order: 10 },
      { key: 'base', label: '重复 key', order: 5 },
      null,
      { label: '没有 key' },
      { key: 'describe', label: '说明组', description: '只影响排版', order: 30, columns: 2, collapsible: true },
    ],
    fields: [{ key: 'name', label: '名称', type: 'text', group: 'base' }],
  })
  const declaration = entries.declarationOf('p')
  assert.deepEqual(declaration.groups.map(group => group.key), ['base', 'z', 'describe'])
  assert.equal(declaration.groups[2].description, '只影响排版')
  assert.equal(declaration.groups[2].columns, 2)
  assert.equal(declaration.groups[2].collapsible, true)

  const catalog = mergeCatalog(entries.list(), [])
  assert.deepEqual(catalog[0].groups.map(group => group.key), ['base', 'z', 'describe'])

  // 自动发现条目没有 groups。
  const withAuto = mergeCatalog(entries.list(), discoverGroups(['demo_run']))
  const autoEntry = withAuto.find(item => item.plugin === 'auto:demo')
  assert.equal(autoEntry.groups, undefined)
})

test('duplicate args are rejected and buildFieldArgs maps values by arg or key', () => {
  const entries = new WorksetEntries()
  assert.throws(() => entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [
      { key: 'schema', label: 'Schema', type: 'text', arg: 'schema' },
      { key: 'schema2', label: 'Schema2', type: 'text', arg: 'schema' },
    ],
  }), /workset field arg duplicated: schema/)

  const fields = [
    { key: 'schema', label: 'Schema', type: 'text', arg: 'schemaName' },
    { key: 'limit', label: '上限', type: 'number' },
    { key: 'brief', label: '摘要', type: 'switch' },
    { key: 'tables', label: '表', type: 'tree-multi-select' },
    { key: 'note', label: '备注', type: 'text' },
  ]
  const args = buildFieldArgs(fields, {
    schema: 'public', limit: 200, brief: true, tables: ['orders'], note: '',
  })
  assert.deepEqual(args, { schemaName: 'public', limit: 200, brief: true, tables: ['orders'] })
  // 空串 / 空数组不写；number / boolean / string[] 原样透传。
  assert.deepEqual(buildFieldArgs(fields, { tables: [] }), {})
})

/** 批量选项路由的最小 mock：照现有 field-options 用例的 routes.get(path) + 假 req/res 写法。 */
function batchRouteHarness(entries) {
  const routes = new Map()
  registerWorksetRoutes({
    connection: { admit: () => ({ peer: {} }) },
    effect: setup => { setup(); return () => {} },
    webServer: { register: route => { routes.set(route.path, route.handler); return () => {} } },
  }, {
    entries,
    store: {},
    sessions: {},
    templates: {},
    declarationOf: () => undefined,
    toolOf: () => undefined,
    toolNames: () => ['p_run'],
  })
  const call = async body => {
    const handler = routes.get('/plugins/workset/field-options/batch')
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'
    req.url = '/plugins/workset/field-options/batch'
    const res = {
      destroyed: false,
      writableEnded: false,
      status: 0,
      body: '',
      writeHead(status) { this.status = status },
    }
    let finish
    const done = new Promise(resolve => { finish = resolve })
    res.end = function (payload) { this.body = payload; this.writableEnded = true; finish() }
    handler(req, res)
    await done
    return { status: res.status, body: JSON.parse(res.body) }
  }
  return { call }
}

test('batch route resolves dynamic fields, remembers snapshots and isolates per-field errors', async () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [
      {
        key: 'tables', label: '数据表', type: 'tree-multi-select',
        options: async () => [{ value: 'db1', label: '库1', children: [{ value: 'users', label: 'users' }] }],
      },
      { key: 'mode', label: '模式', type: 'select', options: [{ value: 'a', label: 'A' }] },
      {
        key: 'broken', label: '坏掉的字段', type: 'tree-multi-select',
        options: async () => { throw new Error('连接断了') },
      },
    ],
  })
  const { call } = batchRouteHarness(entries)
  const out = await call({ plugin: 'p', fields: ['tables', 'mode', 'missing', 'broken'] })
  assert.equal(out.status, 200)
  assert.deepEqual(out.body.options.tables[0].children.map(item => item.value), ['users'])
  assert.equal(out.body.errors.mode, '该字段的选项是静态声明的。')
  assert.equal(out.body.errors.missing, '该插件没有这个字段。')
  assert.match(out.body.errors.broken, /连接断了/)
  // 成功字段写了快照。
  assert.deepEqual(
    entries.optionsSnapshot('p', 'tables').map(item => item.value),
    ['db1'],
  )
})

test('batch route rejects unknown plugin, malformed fields and oversize field list', async () => {
  const entries = new WorksetEntries()
  const { call } = batchRouteHarness(entries)
  const unknown = await call({ plugin: 'missing', fields: ['tables'] })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error.code, 'PLUGIN_UNKNOWN')
  const malformed = await call({ plugin: 'p', fields: ['tables', 1] })
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.error.code, 'invalid-input')
  const oversize = await call({ plugin: 'p', fields: Array.from({ length: 21 }, (_, index) => `f${index}`) })
  assert.equal(oversize.status, 400)
  assert.equal(oversize.body.error.code, 'invalid-input')
})

test('prompt renders tree-select as a single path and caps tree-multi-select at 20 items', () => {
  const fields = [{
    key: 'table', label: '数据表', type: 'tree-select',
    options: [{ value: 'db1', label: '库1', children: [{ value: 'users', label: 'users' }] }],
  }]
  const text = renderPlanPrompt(localPlan({
    entries: [{ plugin: 'p', fields: { table: 'users' } }],
  }), () => fields)
  assert.match(text, /数据表=库1\/users/)

  const many = Array.from({ length: 25 }, (_, index) => ({ value: `t${index}`, label: `表${index}` }))
  const multiFields = [{
    key: 'tables', label: '数据表', type: 'tree-multi-select',
    options: [{ value: 'db1', label: '库1', children: many }],
  }]
  const multiText = renderPlanPrompt(localPlan({
    entries: [{ plugin: 'p', fields: { tables: many.map(item => item.value) } }],
  }), () => multiFields)
  assert.match(multiText, /数据表=库1\/表0、库1\/表1.*（已选 25 项，此处只列前 20 项）/)
})

test('plan prompt trims whole lines by priority: hints first, then non-arg fields, arg fields never cut', () => {
  const fields = [
    { key: 'limit', label: '行数上限', type: 'number', arg: 'limit' },
    { key: 'schema', label: '默认 Schema', type: 'text', arg: 'schema' },
    { key: 'note', label: '说明', type: 'text' },
  ]
  const totalBudget = 2400
  const plan = localPlan({
    entries: [
      { plugin: 'dsh-database', fields: { limit: 200, schema: 'order_sit', note: '说'.repeat(1700) }, hint: '只'.repeat(200) },
      { plugin: 'p2', fields: { other: '其'.repeat(400) } },
    ],
  })
  const text = renderPlanPrompt(plan, plugin => plugin === 'p2'
    ? [{ key: 'other', label: '其它', type: 'text' }]
    : fields)
  assert.ok(text.length <= totalBudget, `方案提示词 ${text.length} 字符超过 ${totalBudget}`)
  assert.match(text, /行数上限=200/)
  assert.match(text, /默认 Schema=order_sit/)
  assert.match(text, /另有 \d+ 项已确认内容未列出/)
  assert.match(text, /PARAM_MISMATCH/)
  // 被丢弃的是整行（hint 先被丢），留下的长字段必须整值保留、不出现半句或省略号
  assert.equal(text.includes('只'.repeat(200)), false)
  assert.equal(text.includes('说'.repeat(1700)), true)
  assert.equal(text.includes('说'.repeat(1701)), false)
  assert.equal(text.includes('…'), false)
})

test('plan prompt keeps every arg field and reports the dropped line count when over budget', () => {
  const fields = [
    { key: 'schema', label: '默认 Schema', type: 'text', arg: 'schema' },
    { key: 'limit', label: '行数上限', type: 'number', arg: 'limit' },
  ]
  const entries = Array.from({ length: 4 }, (_, index) => ({
    plugin: `p${index}`,
    fields: { schema: `schema_${index}`, limit: 100 + index },
    hint: `提示 ${index} `.repeat(200),
  }))
  const text = renderPlanPrompt(localPlan({ entries }), () => fields)
  assert.ok(text.length <= 2400, `方案提示词 ${text.length} 字符超过 2400`)
  for (let index = 0; index < 4; index += 1) {
    assert.match(text, new RegExp(`默认 Schema=schema_${index}`))
    assert.match(text, new RegExp(`行数上限=${100 + index}`))
  }
  assert.match(text, /另有 \d+ 项已确认内容未列出/)
})

test('dynamic options fail fast on timeout and provider errors', async () => {
  const never = { key: 'x', label: 'X', type: 'tree-multi-select', options: () => new Promise(() => {}) }
  await assert.rejects(resolveFieldOptions(never, { timeoutMs: 20 }), /超时/)
  const broken = { key: 'x', label: 'X', type: 'tree-multi-select', options: async () => { throw new Error('连接断了') } }
  await assert.rejects(resolveFieldOptions(broken), /连接断了/)
})

test('dynamic options receive only the plugin and field as context', async () => {
  let seen
  const field = {
    key: 'tables',
    label: '数据表',
    type: 'tree-multi-select',
    options: async context => {
      seen = context
      // 工作集不再下发目标：需要连接范围就由插件从自己的字段值里取。
      return [{ value: `${context.plugin}:${context.field}`, label: '库1' }]
    },
  }
  const context = { plugin: 'p', field: 'tables' }
  const options = await resolveFieldOptions(field, { context })
  assert.deepEqual(seen, { plugin: 'p', field: 'tables' })
  assert.deepEqual(options.map(item => item.value), ['p:tables'])
})

test('field-options route queries the provider with plugin and field only and remembers the snapshot', async () => {
  let seen
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'tables',
      label: '数据表',
      type: 'tree-multi-select',
      options: async context => {
        seen = context
        return [{ value: 'db1', label: '库1', children: [{ value: 'users', label: 'users' }] }]
      },
    }],
  })
  const routes = new Map()
  registerWorksetRoutes({
    connection: { admit: () => ({ peer: {} }) },
    effect: setup => {
      setup()
      return () => {}
    },
    webServer: { register: route => {
      routes.set(route.path, route.handler)
      return () => {}
    } },
  }, {
    entries,
    store: {},
    sessions: {},
    templates: {},
    declarationOf: () => undefined,
    toolOf: () => undefined,
    toolNames: () => ['p_run'],
  })
  const handler = routes.get('/plugins/workset/field-options')
  assert.equal(typeof handler, 'function')
  // 旧客户端可能还会带上 instances：路由只认 plugin + field，多余键一律忽略。
  const req = Readable.from([Buffer.from(JSON.stringify({
    plugin: 'p',
    field: 'tables',
    instances: [{ id: 'conn-1', children: ['db1'] }],
  }))])
  req.method = 'POST'
  req.url = '/plugins/workset/field-options'
  const res = {
    destroyed: false,
    writableEnded: false,
    status: 0,
    body: '',
    writeHead(status) { this.status = status },
  }
  let finish
  const done = new Promise(resolve => { finish = resolve })
  res.end = function (body) { this.body = body; this.writableEnded = true; finish() }
  handler(req, res)
  await done
  assert.equal(res.status, 200)
  assert.deepEqual(seen, { plugin: 'p', field: 'tables' })
  assert.deepEqual(JSON.parse(res.body).options[0].children.map(item => item.value), ['users'])
  assert.deepEqual(entries.optionsSnapshot('p', 'tables').map(item => item.value), ['db1'])
})

test('field-options route rejects static fields and unknown plugins', async () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{ key: 'mode', label: '模式', type: 'select', options: [{ value: 'a', label: 'A' }] }],
  })
  const routes = new Map()
  registerWorksetRoutes({
    connection: { admit: () => ({ peer: {} }) },
    effect: setup => { setup(); return () => {} },
    webServer: { register: route => { routes.set(route.path, route.handler); return () => {} } },
  }, {
    entries,
    store: {},
    sessions: {},
    templates: {},
    declarationOf: () => undefined,
    toolOf: () => undefined,
    toolNames: () => ['p_run'],
  })
  const handler = routes.get('/plugins/workset/field-options')
  const call = async body => {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'
    req.url = '/plugins/workset/field-options'
    const res = {
      destroyed: false,
      writableEnded: false,
      status: 0,
      body: '',
      writeHead(status) { this.status = status },
    }
    let finish
    const done = new Promise(resolve => { finish = resolve })
    res.end = function (payload) { this.body = payload; this.writableEnded = true; finish() }
    handler(req, res)
    await done
    return { status: res.status, body: JSON.parse(res.body) }
  }
  const staticField = await call({ plugin: 'p', field: 'mode' })
  assert.equal(staticField.status, 400)
  assert.equal(staticField.body.error.code, 'FIELD_STATIC')
  const unknown = await call({ plugin: 'missing', field: 'tables' })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error.code, 'PLUGIN_UNKNOWN')
})

test('dynamic options are only allowed for tree-multi-select', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'mode',
      label: '模式',
      type: 'select',
      options: async () => [{ value: 'a', label: 'A' }],
    }],
  })
  assert.equal(mergeCatalog(entries.list(), [])[0].fields.length, 0)
})

test('field validation catches required, type and option errors', () => {
  const fields = [
    { key: 'schema', label: 'Schema', type: 'text', required: true },
    { key: 'limit', label: '上限', type: 'number', min: 1, max: 100 },
    { key: 'publish', label: '发布', type: 'select', options: [{ value: 'workbench', label: '工作台' }, { value: 'model', label: '仅模型' }] },
  ]
  const missing = validateFieldValues(fields, { limit: 10 })
  assert.equal(missing.issues[0].code, 'FIELD_REQUIRED')
  const wrongType = validateFieldValues(fields, { schema: 'public', limit: '10' })
  assert.equal(wrongType.issues[0].code, 'FIELD_INVALID')
  const wrongOption = validateFieldValues(fields, { schema: 'public', publish: 'prod' })
  assert.equal(wrongOption.issues[0].code, 'FIELD_OPTION_UNKNOWN')
  const ok = validateFieldValues(fields, { schema: 'public', limit: 10, publish: 'model', junk: true })
  assert.deepEqual(ok.values, { schema: 'public', limit: 10, publish: 'model' })
  assert.deepEqual(ok.unknown, ['junk'])
})

test('confirmation rejects a plan whose registered field is required but missing', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: '数据',
    tools: ['database_execute_sql'],
    fields: [{ key: 'schema', label: 'Schema', type: 'text', required: true }],
  })
  const store = { read: () => undefined, nextRevision: () => 1, write: () => {} }
  assert.throws(() => confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database' }],
    injectedTools: [],
  }), /必填/)
})

test('prompt renders business fields and skips expose=none', () => {
  const fields = [
    { key: 'schema', label: '默认 Schema', type: 'text', expose: 'prompt' },
    { key: 'limit', label: '行数上限', type: 'number', expose: 'prompt' },
    { key: 'secret', label: '内部值', type: 'text', expose: 'none' },
  ]
  const text = renderPlanPrompt(localPlan({
    entries: [{ plugin: 'dsh-database', fields: { schema: 'order_sit', limit: 200, secret: 'hidden' } }],
  }), () => fields)
  assert.match(text, /业务参数/)
  assert.match(text, /默认 Schema=order_sit/)
  assert.match(text, /行数上限=200/)
  assert.doesNotMatch(text, /内部值=hidden/)
})

test('prompt renders tree selections as label paths', () => {
  const fields = [{
    key: 'tables',
    label: '数据表',
    type: 'tree-multi-select',
    options: [{
      value: 'db1',
      label: '库1',
      children: [
        { value: 'users', label: 'users' },
        { value: 'orders', label: 'orders' },
      ],
    }],
  }]
  const text = renderPlanPrompt(localPlan({
    entries: [{ plugin: 'dsh-database', fields: { tables: ['users'] } }],
  }), () => fields)
  assert.match(text, /数据表=库1\/users/)
})

test('prompt tree paths include group labels by default and prefer plugin promptLabel', () => {
  const makeFields = (promptLabels = {}) => [{
    key: 'scope',
    label: '连接与库',
    type: 'tree-multi-select',
    options: [{
      value: 'folder:sql',
      label: 'sql · 9 个连接',
      ...(('sql' in promptLabels) ? { promptLabel: promptLabels.sql } : {}),
      selectable: false,
      children: [{
        value: 'folder:uat',
        label: 'uat · 3 个连接',
        ...(('uat' in promptLabels) ? { promptLabel: promptLabels.uat } : {}),
        selectable: false,
        children: [{
          value: 'conn-1',
          label: 'Oracle · 127.0.0.1:1521 · UAT',
          ...(('conn' in promptLabels) ? { promptLabel: promptLabels.conn } : {}),
          children: [{
            value: 'conn-1/TEXT',
            label: 'TEXT',
            ...(('db' in promptLabels) ? { promptLabel: promptLabels.db } : {}),
          }],
        }],
      }],
    }],
  }]
  const render = (fields, value) => renderPlanPrompt(localPlan({
    entries: [{ plugin: 'dsh-db-suite', fields: { scope: [value] } }],
  }), () => fields)

  const defaultFields = makeFields()
  const defaultConnection = render(defaultFields, 'conn-1')
  assert.match(defaultConnection, /连接与库=sql · 9 个连接\/uat · 3 个连接\/Oracle · 127\.0\.0\.1:1521 · UAT（已选 1 项）/)
  assert.match(render(defaultFields, 'conn-1/TEXT'), /连接与库=sql · 9 个连接\/uat · 3 个连接\/Oracle · 127\.0\.0\.1:1521 · UAT\/TEXT（已选 1 项）/)

  const customFields = makeFields({ sql: 'sql', uat: 'uat', conn: 'Oracle UAT', db: 'TEXT 库' })
  const customConnection = render(customFields, 'conn-1')
  assert.match(customConnection, /连接与库=sql\/uat\/Oracle UAT（已选 1 项）/)
  assert.doesNotMatch(customConnection, /9 个连接|3 个连接/)
  assert.match(render(customFields, 'conn-1/TEXT'), /连接与库=sql\/uat\/Oracle UAT\/TEXT 库（已选 1 项）/)

  const omitFields = makeFields({ sql: '' })
  const omitted = render(omitFields, 'conn-1')
  assert.match(omitted, /连接与库=uat · 3 个连接\/Oracle · 127\.0\.0\.1:1521 · UAT（已选 1 项）/)
  assert.doesNotMatch(omitted, /9 个连接/)

  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p',
    group: 'test',
    tools: ['p_run'],
    fields: [{
      key: 'scope',
      label: '连接与库',
      type: 'tree-multi-select',
      options: [{
        value: 'folder:sql',
        label: 'sql · 9 个连接',
        promptLabel: 'sql',
        selectable: false,
        children: [{ value: 'conn-1', label: 'Oracle UAT', promptLabel: 'Oracle' }],
      }],
    }],
  })
  const normalized = entries.fieldOf('p', 'scope')
  assert.equal(normalized.options[0].promptLabel, 'sql')
  assert.equal(normalized.options[0].children[0].promptLabel, 'Oracle')
  const normalizedPrompt = renderPlanPrompt(localPlan({
    entries: [{ plugin: 'p', fields: { scope: ['conn-1'] } }],
  }), plugin => entries.fieldsOf(plugin))
  assert.match(normalizedPrompt, /连接与库=sql\/Oracle（已选 1 项）/)
})

test('parameter guard rejects an arg that differs from the confirmed field', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: '数据',
    tools: ['database_execute_sql'],
    fields: [{ key: 'limit', label: '行数上限', type: 'number', arg: 'limit', tools: ['database_execute_sql'] }],
  })
  const plan = localPlan({
    injectedTools: ['database_execute_sql'],
    entries: [{ plugin: 'dsh-database', fields: { limit: 200 } }],
  })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  assert.equal(guard(execution('database_execute_sql', { limit: 200 })), undefined)
  assert.equal(guard(execution('database_execute_sql', {})), undefined)
  assert.equal(guard(execution('database_execute_sql', { limit: 100 })).info.code, 'PARAM_MISMATCH')
})

test('collection arg fields are checked by subset by default and exact when declared', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: '数据',
    tools: ['database_query'],
    fields: [
      { key: 'tables', label: '数据表', type: 'multi-select', arg: 'tables', options: ['orders', 'users', 'logs'] },
      { key: 'schemas', label: 'Schema 集', type: 'multi-select', arg: 'schemas', options: ['public', 'audit'], argMatch: 'exact' },
      { key: 'payload', label: '附加', type: 'json', arg: 'payload' },
    ],
  })
  assert.equal(entries.fieldOf('dsh-database', 'tables').argMatch, undefined)
  assert.equal(entries.fieldOf('dsh-database', 'schemas').argMatch, 'exact')
  const checks = entries.argChecksOf('dsh-database')
  assert.equal(checks.find(check => check.key === 'tables').match, 'subset')
  assert.equal(checks.find(check => check.key === 'schemas').match, 'exact')
  assert.equal(checks.some(check => check.key === 'payload'), false)
  const plan = localPlan({
    injectedTools: ['database_query'],
    entries: [{ plugin: 'dsh-database', fields: { tables: ['orders', 'users'], schemas: ['public', 'audit'] } }],
  })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  // subset：子集放行、空数组合法（非 required）、越界拒绝并点出越界项与字段名
  assert.equal(guard(execution('database_query', { tables: ['orders'] })), undefined)
  assert.equal(guard(execution('database_query', { tables: [] })), undefined)
  const outOfRange = guard(execution('database_query', { tables: ['orders', 'logs'] }))
  assert.equal(outOfRange.info.code, 'PARAM_MISMATCH')
  assert.match(outOfRange.reason, /logs/)
  assert.match(outOfRange.reason, /数据表/)
  assert.equal(guard(execution('database_query', { tables: 'orders' })).info.code, 'PARAM_MISMATCH')
  // exact：集合全等（顺序无关），缺项 / 多项拒绝
  assert.equal(guard(execution('database_query', { schemas: ['audit', 'public'] })), undefined)
  assert.equal(guard(execution('database_query', { schemas: ['public'] })).info.code, 'PARAM_MISMATCH')
  assert.equal(guard(execution('database_query', { schemas: ['public', 'audit', 'extra'] })).info.code, 'PARAM_MISMATCH')
  // json 字段声明了 arg 也不参与核对
  assert.equal(guard(execution('database_query', { payload: '{"x":1}' })), undefined)

  // 非数组字段写 subset 视为无效，回退 exact；拆分到独立插件避免与上面重复 arg 冲突
  const scalarEntries = new WorksetEntries()
  scalarEntries.register({
    plugin: 'p', group: 'test', tools: ['p_run'],
    fields: [{ key: 'schema', label: 'Schema', type: 'text', arg: 'schema', argMatch: 'subset' }],
  })
  assert.equal(scalarEntries.fieldOf('p', 'schema').argMatch, undefined)
  assert.equal(scalarEntries.argChecksOf('p')[0].match, 'exact')
})

test('argRequired rejects calls that omit the confirmed argument', () => {
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'p', group: 'test', tools: ['p_run'],
    fields: [
      { key: 'format', label: '输出格式', type: 'select', arg: 'format', options: ['csv', 'json'], argRequired: true },
      { key: 'tables', label: '数据表', type: 'multi-select', arg: 'tables', options: ['orders', 'users'], argRequired: true },
      { key: 'note', label: '备注', type: 'text', arg: 'note' },
      { key: 'doc', label: '文档', type: 'json', arg: 'doc', argRequired: true },
    ],
  })
  assert.equal(entries.fieldOf('p', 'doc').argRequired, undefined)
  const plan = localPlan({
    injectedTools: ['p_run'],
    entries: [{ plugin: 'p', fields: { format: 'csv', tables: ['orders'], note: 'x' } }],
  })
  const guard = createWorksetGuard({ planOf: () => plan, entries })
  assert.equal(guard(execution('p_run', { format: 'csv', tables: ['orders'] })), undefined)
  const missing = guard(execution('p_run', { tables: ['orders'] }))
  assert.equal(missing.info.code, 'PARAM_MISSING')
  assert.match(missing.reason, /format/)
  assert.equal(guard(execution('p_run', { format: null, tables: ['orders'] })).info.code, 'PARAM_MISSING')
  assert.equal(guard(execution('p_run', { format: 'csv', tables: [] })).info.code, 'PARAM_MISSING')
  assert.equal(guard(execution('p_run', { format: 'csv', tables: 'orders' })).info.code, 'PARAM_MISMATCH')
  // 方案没确认值的字段不拦
  const partial = localPlan({ injectedTools: ['p_run'], entries: [{ plugin: 'p', fields: { note: 'x' } }] })
  const relaxed = createWorksetGuard({ planOf: () => partial, entries })
  assert.equal(relaxed(execution('p_run', {})), undefined)
})

test('strict plans reject registered plugins outside the confirmed entries', () => {
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', label: '数据库', tools: ['database_query'] })
  entries.register({ plugin: 'dsh-api', group: '接口', label: '接口调试', tools: ['api_call'] })
  const strict = localPlan({
    scope: 'strict',
    injectedTools: ['database_query'],
    entries: [{ plugin: 'dsh-database' }],
  })
  const guard = createWorksetGuard({ planOf: () => strict, entries })
  assert.equal(guard(execution('database_query', {})), undefined)
  const denial = guard(execution('api_call', {}))
  assert.equal(denial.info.code, 'PLAN_SCOPE')
  assert.match(denial.reason, /接口调试/)
  assert.match(denial.reason, /修订 1/)
  // 未登记工具不归工作集管
  assert.equal(guard(execution('todo_write', {})), undefined)
  // open 方案（环境确认条的最小方案）不拦方案外插件
  const open = createWorksetGuard({ planOf: () => localPlan({ entries: [{ plugin: 'dsh-database' }] }), entries })
  assert.equal(open(execution('api_call', {})), undefined)
  // strict 但 entries 为空（旧记录）不拦
  const empty = createWorksetGuard({ planOf: () => localPlan({ scope: 'strict', entries: [] }), entries })
  assert.equal(empty(execution('api_call', {})), undefined)
})

test('plan scope survives parsing and comparison while old records stay open', () => {
  const parsed = parsePlanData({ revision: 1, environment: { id: 'local' }, injectedTools: ['a'], entries: [], scope: 'strict' })
  assert.equal(parsed.scope, 'strict')
  assert.equal(parsePlanData({ revision: 1, environment: { id: 'local' }, injectedTools: ['a'], entries: [], scope: 'other' }).scope, undefined)
  const base = { environment: { id: 'local' }, entries: [], injectedTools: ['a'] }
  assert.equal(isSamePlan(parsed, base), false)
  assert.equal(isSamePlan(parsed, { ...base, scope: 'strict' }), true)
  assert.equal(isSamePlan({ revision: 1, ...base }, base), true)

  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', tools: ['database_query'] })
  const written = []
  const store = { read: () => undefined, nextRevision: () => 1, write: (_session, plan) => { written.push(plan) } }
  const confirmed = confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database' }],
    injectedTools: [],
    scope: 'strict',
  })
  assert.equal(confirmed.scope, 'strict')
  const open = confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database' }],
    injectedTools: [],
  })
  assert.equal('scope' in open, false)
})

test('prompt section renders the confirmed scope and keeps away from empty plans', () => {
  const text = renderPlanPrompt(localPlan({
    revision: 3,
    entries: [{ plugin: 'dsh-database', hint: '只在订单库查询' }],
  }))
  assert.match(text, /修订 3/)
  assert.match(text, /本机/)
  assert.match(text, /只在订单库查询/)
  assert.doesNotMatch(text, /只读/)
})

test('confirmation derives injected tools from registered entries and takes the next revision', () => {
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', tools: ['database_query', 'database_catalog'] })
  const written = []
  const store = { read: () => undefined, nextRevision: () => 2, write: (_session, plan) => { written.push(plan) } }
  const plan = confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database' }],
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
  let scans = 0
  const session = { id: SESSION, seq: 4, snapshotEvents: () => { scans += 1; return events } }
  assert.equal(latestPlan(session).revision, 2)
  const store = new PlanStore(() => session)
  assert.equal(store.read(SESSION).revision, 2)
  assert.equal(store.read(SESSION).revision, 2)
  assert.equal(scans, 1)
})

test('latest plan wins by revision, not by log tail', () => {
  const events = [
    { seq: 1, type: 'plugin:workset/plan', ignorable: true, data: { revision: 2, environment: { id: 'local' }, injectedTools: ['a'], entries: [] } },
    { seq: 2, type: 'plugin:workset/plan', ignorable: true, data: { broken: true } },
    { seq: 3, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: [], entries: [] } },
  ]
  assert.equal(latestPlan({ id: SESSION, snapshotEvents: () => events }).revision, 2)

  const tieEvents = [
    { seq: 1, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: ['a'], entries: [] } },
    { seq: 2, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: ['b'], entries: [] } },
  ]
  assert.deepEqual(latestPlan({ id: SESSION, snapshotEvents: () => tieEvents }).injectedTools, ['b'])
})

test('retire archives the effective plan and re-confirm continues revision numbering', () => {
  const events = [
    { seq: 0, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: ['a'], entries: [] } },
  ]
  const session = {
    id: SESSION,
    get seq() { return events.length },
    snapshotEvents(from = 0, until = events.length) { return events.slice(from, until) },
  }
  const store = new PlanStore(() => session, {
    appendRetire: (_session, data) => {
      events.push({ seq: events.length, type: 'plugin:workset/retire', ignorable: true, data })
      return events.length - 1
    },
  })
  assert.equal(store.read(SESSION).revision, 1)
  assert.deepEqual(store.retire(session), { retired: true, revision: 1 })
  assert.equal(store.read(SESSION), undefined)
  assert.equal(latestPlan(session), undefined)
  // 归档前的调用仍能回看到当时生效的方案；归档之后的调用看不到
  assert.equal(planAt(session, 0).plan.revision, 1)
  assert.equal(planAt(session, 1), undefined)
  // 重复归档幂等，不追加记录
  assert.deepEqual(store.retire(session), { retired: false })
  assert.equal(events.length, 2)
  // 重新确认：修订号从上次的最大值继续，不回到 1
  assert.equal(store.nextRevision(SESSION), 2)
  events.push({ seq: events.length, type: 'plugin:workset/plan', ignorable: true, data: { revision: 2, environment: { id: 'local' }, injectedTools: ['a'], entries: [] } })
  assert.equal(store.read(SESSION).revision, 2)
  assert.equal(planAt(session, 1), undefined)
  assert.equal(planAt(session, 2).plan.revision, 2)
  assert.equal(store.nextRevision(SESSION), 3)
  // payload 不合法的归档记录被跳过
  const broken = [
    { seq: 0, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: [], entries: [] } },
    { seq: 1, type: 'plugin:workset/retire', ignorable: true, data: { retiredRevision: 0 } },
  ]
  assert.equal(latestPlan({ id: SESSION, snapshotEvents: () => broken }).revision, 1)
})

test('retire makes the prompt section empty and the guard inactive', () => {
  const events = [
    { seq: 0, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: ['database_query'], entries: [{ plugin: 'p', fields: { limit: 200 } }] } },
  ]
  const session = {
    id: SESSION,
    get seq() { return events.length },
    snapshotEvents(from = 0, until = events.length) { return events.slice(from, until) },
  }
  const store = new PlanStore(() => session, {
    appendRetire: (_session, data) => {
      events.push({ seq: events.length, type: 'plugin:workset/retire', ignorable: true, data })
      return events.length - 1
    },
  })
  const entries = new WorksetEntries()
  entries.register({ plugin: 'p', group: 'test', tools: ['database_query'], fields: [{ key: 'limit', label: '上限', type: 'number', arg: 'limit' }] })
  const planOf = id => (id === SESSION ? store.read(id) : undefined)
  const guard = createWorksetGuard({ planOf, entries })
  const section = createPromptSection(planOf, plugin => entries.fieldsOf(plugin))
  const mismatched = execution('database_query', { limit: 100 }, 'client:remote')
  assert.equal(guard(mismatched).info.code, 'ENV_MISMATCH')
  assert.match(section.text({ session }), /修订 1/)
  store.retire(session)
  assert.equal(guard(mismatched), undefined)
  assert.equal(section.text({ session }), '')
})

test('retire route archives the plan, is idempotent and validates the session', async () => {
  const events = [
    { seq: 0, type: 'plugin:workset/plan', ignorable: true, data: { revision: 1, environment: { id: 'local' }, injectedTools: [], entries: [{ plugin: 'p' }] } },
  ]
  const session = {
    id: SESSION,
    get seq() { return events.length },
    snapshotEvents(from = 0, until = events.length) { return events.slice(from, until) },
  }
  const store = new PlanStore(id => (id === SESSION ? session : undefined), {
    appendRetire: (_session, data) => {
      events.push({ seq: events.length, type: 'plugin:workset/retire', ignorable: true, data })
      return events.length - 1
    },
  })
  const routes = new Map()
  registerWorksetRoutes({
    connection: { admit: () => ({ peer: {} }) },
    effect: setup => { setup(); return () => {} },
    webServer: { register: route => { routes.set(route.path, route.handler); return () => {} } },
  }, {
    entries: new WorksetEntries(),
    store,
    sessions: { get: id => (id === SESSION ? session : undefined) },
    templates: {},
    declarationOf: () => undefined,
    toolOf: () => undefined,
    toolNames: () => [],
  })
  const call = async body => {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'
    req.url = '/plugins/workset/retire'
    const res = { destroyed: false, writableEnded: false, status: 0, body: '', writeHead(status) { this.status = status } }
    let finish
    const done = new Promise(resolve => { finish = resolve })
    res.end = function (payload) { this.body = payload; this.writableEnded = true; finish() }
    routes.get('/plugins/workset/retire')(req, res)
    await done
    return { status: res.status, body: JSON.parse(res.body) }
  }
  const first = await call({ sessionId: SESSION })
  assert.equal(first.status, 200)
  assert.deepEqual(first.body, { retired: true, revision: 1 })
  const again = await call({ sessionId: SESSION })
  assert.equal(again.status, 200)
  assert.deepEqual(again.body, { retired: false })
  const missing = await call({})
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, 'session-id-required')
  const unknown = await call({ sessionId: 'other' })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error.code, 'session-not-found')
})

test('report route returns a report for the latest or a chosen turn and validates the query', async () => {
  const events = [
    { type: 'turn/start', seq: 1, time: 1000, data: { turn: 1 } },
    { type: 'step/start', seq: 2, time: 1000, data: { turn: 1, step: 1 } },
    { type: 'tool/call', seq: 3, time: 1010, data: { turn: 1, step: 1, callId: 'a', name: 'database_query', arguments: '{"sql":"select 1"}' } },
    { type: 'tool/result', seq: 4, time: 1050, data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'a', isError: false } } },
    { type: 'step/end', seq: 5, time: 1060, data: { turn: 1, step: 1 } },
    { type: 'turn/end', seq: 6, time: 1100, data: { turn: 1 } },
  ]
  const session = { id: SESSION, snapshotEvents: () => events }
  const entries = new WorksetEntries()
  entries.register({ plugin: 'db', group: '数据', label: '数据库', tools: ['database_query'] })
  const routes = new Map()
  registerWorksetRoutes({
    connection: { admit: () => ({ peer: {} }) },
    effect: setup => { setup(); return () => {} },
    webServer: { register: route => { routes.set(route.path, route.handler); return () => {} } },
  }, {
    entries,
    store: {},
    sessions: { get: id => (id === SESSION ? session : undefined) },
    templates: {},
    declarationOf: () => undefined,
    toolOf: () => undefined,
    toolNames: () => [],
  })
  const call = async url => {
    const req = Readable.from([])
    req.method = 'GET'
    req.url = url
    const res = { destroyed: false, writableEnded: false, status: 0, body: '', writeHead(status) { this.status = status } }
    let finish
    const done = new Promise(resolve => { finish = resolve })
    res.end = function (payload) { this.body = payload; this.writableEnded = true; finish() }
    routes.get('/plugins/workset/report')(req, res)
    await done
    return { status: res.status, body: JSON.parse(res.body) }
  }
  const latest = await call(`/plugins/workset/report?sessionId=${SESSION}`)
  assert.equal(latest.status, 200)
  assert.equal(latest.body.report.data.turn, 1)
  assert.match(latest.body.report.markdown, /# 工作集执行报告/)
  assert.equal(latest.body.report.data.steps[0].calls[0].plugin, 'db')
  const chosen = await call(`/plugins/workset/report?sessionId=${SESSION}&turn=1`)
  assert.equal(chosen.status, 200)
  assert.equal(chosen.body.report.data.turn, 1)
  const badTurn = await call(`/plugins/workset/report?sessionId=${SESSION}&turn=-1`)
  assert.equal(badTurn.status, 400)
  assert.equal(badTurn.body.error.code, 'invalid-turn')
  const missing = await call('/plugins/workset/report')
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, 'session-id-required')
  const noRound = await call(`/plugins/workset/report?sessionId=${SESSION}&turn=9`)
  assert.equal(noRound.status, 404)
  assert.equal(noRound.body.error.code, 'round-not-found')
})

const ev = (type, data, seq, time) => ({ type, seq, time, data })

const roundEvents = [
  ev('turn/start', { turn: 3 }, 1, 1000),
  ev('step/start', { turn: 3, step: 1 }, 2, 1000),
  ev('tool/call', { turn: 3, step: 1, callId: 'a', name: 'database_query', arguments: '{"sql":"select 1"}' }, 3, 1050),
  ev('tool/result', { turn: 3, step: 1, message: { role: 'tool', toolCallId: 'a', isError: false } }, 4, 1250),
  ev('step/end', { turn: 3, step: 1 }, 5, 1300),
  ev('step/start', { turn: 3, step: 2 }, 6, 1400),
  ev('tool/call', { turn: 3, step: 2, callId: 'b', name: 'remote_exec', arguments: '{}' }, 7, 1500),
  ev('tool/result', { turn: 3, step: 2, message: { role: 'tool', toolCallId: 'b', isError: true }, error: { name: 'ToolError', code: 'INSTANCE_MISMATCH', reason: '实例对不上' } }, 8, 1700),
  ev('step/end', { turn: 3, step: 2 }, 9, 1750),
  ev('turn/end', { turn: 3 }, 10, 1800),
]

test('round derivation pairs calls with results and keeps relative timings', () => {
  const round = deriveRound(roundEvents)
  assert.equal(round.turn, 3)
  assert.equal(round.open, false)
  assert.equal(round.originEpoch, 1000)
  assert.equal(round.durationMs, 800)
  assert.equal(round.totals.calls, 2)
  assert.deepEqual(round.steps.map(step => step.index), [1, 2])
  const first = round.steps[0]
  assert.equal(first.status, 'done')
  assert.equal(first.calls[0].status, 'success')
  assert.equal(first.calls[0].startedAt, 50)
  assert.equal(first.calls[0].durationMs, 200)
  assert.equal(first.calls[0].argsRaw, '{"sql":"select 1"}')
  assert.deepEqual(round.steps[1].edgeLabel, { text: '1 条结果', failed: false })
  const second = round.steps[1]
  assert.equal(second.status, 'has-blocked')
  assert.equal(second.calls[0].blockCode, 'INSTANCE_MISMATCH')
  assert.equal(second.calls[0].failure.reason, '实例对不上')
})

test('steps without tool calls are not rendered as empty flow nodes', () => {
  const events = [
    ...roundEvents.filter(event => event.seq <= 9),
    ev('step/start', { turn: 3, step: 3 }, 10, 1800),
    ev('step/end', { turn: 3, step: 3 }, 11, 1900),
    ev('turn/end', { turn: 3 }, 12, 1950),
  ]
  const round = deriveRound(events)
  assert.deepEqual(round.steps.map(step => step.index), [1, 2])
  assert.equal(round.steps.every(step => step.calls.length > 0), true)
})

test('an unfinished turn stays open and its unanswered call is running', () => {
  const open = deriveRound(roundEvents.filter(event => event.seq <= 7))
  assert.equal(open.open, true)
  const last = open.steps.at(-1)
  assert.equal(last.status, 'running')
  assert.equal(last.calls[0].status, 'running')
  assert.equal(last.calls[0].durationMs, null)
})

test('latest turn wins and an empty log yields an empty round', () => {
  assert.equal(latestTurn(roundEvents), 3)
  const empty = deriveRound([])
  assert.equal(empty.turn, null)
  assert.deepEqual(empty.steps, [])
  assert.deepEqual(empty.totals, { calls: 0, failed: 0, blocked: 0 })
})

test('step status follows the documented priority: running beats failed', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'x', name: 'a', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'x', isError: true }, error: { name: 'E' } }, 4, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'y', name: 'b', arguments: '{}' }, 5, 1030),
  ]
  const round = deriveRound(events)
  assert.equal(round.steps[0].status, 'running')
  assert.equal(round.steps[0].calls[0].status, 'failed')
  assert.equal(round.steps[0].calls[1].status, 'running')
  assert.equal(round.steps[0].calls[1].callId, 'y')
})

test('a closed step with an unanswered call reports interrupted at both levels', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'z', name: 'c', arguments: '{}' }, 3, 1010),
    ev('step/end', { turn: 1, step: 1 }, 4, 1100),
    ev('turn/end', { turn: 1 }, 5, 1200),
  ]
  const round = deriveRound(events)
  assert.equal(round.steps[0].calls[0].status, 'interrupted')
  assert.equal(round.steps[0].calls[0].durationMs, null)
  assert.equal(round.steps[0].status, 'interrupted')
  assert.equal(round.steps[0].calls[0].callId, 'z')
})

test('round index summarises every turn, newest first', () => {
  const turns = listRounds(roundEvents)
  assert.deepEqual(turns.map(item => item.turn), [3])
  assert.equal(turns[0].steps, 2)
  assert.equal(turns[0].calls, 2)
  assert.equal(turns[0].failed, 0)
  assert.equal(turns[0].blocked, 1)
  assert.equal(turns[0].open, false)
  assert.equal(turns[0].durationMs, 800)
})

test('round index skips turns without any turn-tagged event', () => {
  assert.deepEqual(listRounds([]), [])
  assert.deepEqual(listRounds([ev('system/message', { text: 'x' }, 1, 1)]), [])
})

test('declarations come from tool schemas and are skipped when absent', () => {
  assert.equal(declarationFrom(undefined), undefined)
  assert.equal(declarationFrom({ description: '', parameters: {} }), undefined)
  assert.deepEqual(
    declarationFrom({ description: 'query rows', parameters: { properties: { sql: { type: 'string', description: 'SQL text' }, limit: { type: 'number' } }, required: ['sql'] } }),
    { description: 'query rows', params: [
      { name: 'sql', type: 'string', required: true, description: 'SQL text' },
      { name: 'limit', type: 'number', required: false },
    ] }
  )
  const round = attachDeclarations(deriveRound(roundEvents), tool => tool === 'database_query' ? { description: 'q', params: [] } : undefined)
  assert.equal(round.steps[0].calls[0].declaration.description, 'q')
  assert.equal(round.steps[1].calls[0].declaration, undefined)
})

test('declaration history distinguishes header and dynamic addition', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('request/header', { header: { tools: [{ name: 'database_query', description: 'header q', parameters: { properties: { sql: { type: 'string' } }, required: ['sql'] } }] } }, 2, 1000),
    ev('developer/message', { message: { content: [{ type: 'tool-addition', toolName: 'database_extra' }] } }, 3, 1010),
    ev('step/start', { turn: 1, step: 1 }, 4, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'a', name: 'database_query', arguments: '{"sql":"x"}' }, 5, 1030),
    ev('tool/call', { turn: 1, step: 1, callId: 'b', name: 'database_extra', arguments: '{}' }, 6, 1040),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'a', isError: false } }, 7, 1050),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'b', isError: false } }, 8, 1060),
    ev('step/end', { turn: 1, step: 1 }, 9, 1070),
    ev('turn/end', { turn: 1 }, 10, 1080),
  ]
  const round = attachDeclarations(
    deriveRound(events),
    tool => ({ description: `registry ${tool}`, params: [] }),
    events,
  )
  assert.equal(round.steps[0].calls[0].declarationSource, 'header')
  assert.equal(round.steps[0].calls[0].declaration.description, 'header q')
  assert.equal(round.steps[0].calls[1].declarationSource, 'addition')
  assert.equal(round.steps[0].calls[1].declaration.description, 'registry database_extra')
})

test('approval rejection and parameter mismatch are blocked, not ordinary failures', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'a', name: 'database_query', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'a', isError: true }, error: { name: 'ApprovalError', code: 'APPROVAL_REJECTED', reason: '用户拒绝' } }, 4, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'b', name: 'database_query', arguments: '{}' }, 5, 1030),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'b', isError: true }, error: { name: 'ToolError', code: 'PARAM_MISMATCH', reason: '参数不一致' } }, 6, 1040),
    ev('step/end', { turn: 1, step: 1 }, 7, 1050),
    ev('turn/end', { turn: 1 }, 8, 1060),
  ]
  const round = deriveRound(events)
  assert.equal(round.steps[0].calls[0].status, 'blocked')
  assert.equal(round.steps[0].calls[0].blockCode, 'APPROVAL_REJECTED')
  assert.equal(round.steps[0].calls[0].blockKind, 'approval')
  assert.equal(round.steps[0].calls[1].status, 'blocked')
  assert.equal(round.steps[0].calls[1].blockCode, 'PARAM_MISMATCH')
  assert.equal(round.steps[0].calls[1].blockKind, 'guard')
})

test('turn/end without step/end interrupts an unanswered call', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'z', name: 'database_query', arguments: '{}' }, 3, 1010),
    ev('turn/end', { turn: 1 }, 4, 1200),
  ]
  const round = deriveRound(events)
  assert.equal(round.open, false)
  assert.equal(round.steps[0].calls[0].status, 'interrupted')
})

test('planAt resolves the revision effective at the call, not the latest revision', () => {
  const events = [
    { ...ev('plugin:workset/plan', { revision: 2, environment: { id: 'local' }, injectedTools: ['a'], entries: [] }, 1, 1000), ignorable: true },
    { ...ev('plugin:workset/plan', { revision: 1, environment: { id: 'local' }, injectedTools: ['b'], entries: [] }, 2, 1000), ignorable: true },
    { ...ev('plugin:workset/plan', { revision: 3, environment: { id: 'local' }, injectedTools: ['c'], entries: [] }, 4, 1000), ignorable: true },
  ]
  const session = { id: SESSION, snapshotEvents: () => events }
  assert.equal(planAt(session, 3).plan.revision, 2)
  assert.equal(planAt(session, 4).plan.revision, 3)
})

test('call detail joins result, presenter, approval, PTC and deliverables', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('request/header', {
      header: {
        config: { provider: 'deepseek', model: 'deepseek-chat', temperature: 0.2, maxTokens: 1000 },
        tools: [{ name: 'database_query', description: 'header q', parameters: { properties: { sql: { type: 'string', default: 'select 1', enum: ['select 1', 'select 2'] } }, required: ['sql'] } }],
      },
    }, 2, 1000),
    { ...ev('plugin:workset/plan', {
      revision: 2,
      environment: { id: 'local', displayName: '本机' },
      injectedTools: ['database_query'],
      entries: [{ plugin: 'dsh-database', instance: { id: 'db1' }, hint: '只查' }],
    }, 3, 1000), ignorable: true },
    ev('step/start', { turn: 1, step: 1 }, 4, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'database_query', arguments: '{"sql":"select 1"}' }, 5, 1050),
    ev('approval/asked', { id: 'a1', callId: 'c1', toolName: 'database_query', reason: '确认只读' }, 6, 1060),
    ev('approval/decided', { id: 'a1', callId: 'c1', outcome: 'allowed-once' }, 7, 1100),
    ev('tool/ptc-dispatch-start', { parentCallId: 'c1', subCallId: 's1', name: 'inner', arguments: { x: 1 } }, 8, 1120),
    ev('tool/ptc-dispatch', { parentCallId: 'c1', subCallId: 's1', name: 'inner', arguments: { x: 1 }, content: [{ type: 'text', text: 'inner ok' }], isError: false }, 9, 1130),
    ev('tool/result', {
      turn: 1,
      step: 1,
      message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: '{"rows":2}' }] },
      meta: { rows: 2 },
    }, 10, 1200),
    ev('deliverables/presented', { turn: 1, callId: 'c1', files: [{ path: 'C:\\tmp\\out.csv', description: '结果文件' }] }, 11, 1210),
    ev('step/end', { turn: 1, step: 1 }, 12, 1250),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 13, 1300),
  ]
  const entries = new WorksetEntries()
  entries.register({
    plugin: 'dsh-database',
    group: 'data',
    label: '数据库',
    tools: ['database_query'],
    instanceArg: 'connectionId',
    instances: [{ id: 'db1', label: '订单库' }],
  })
  const toolOf = () => ({
    description: 'query',
    parameters: { properties: { sql: { type: 'string' } }, required: ['sql'] },
    presentCall: () => ({ card: 'generic', title: '查询' }),
    presentResult: () => ({ card: 'terminal', title: '查询完成', exitCode: 0, output: 'ok' }),
  })
  const session = { id: SESSION, snapshotEvents: () => events }
  const detail = buildCallDetail(session, 5, entries, toolOf, 1400)
  assert.equal(detail.identity.plugin, 'dsh-database')
  assert.equal(detail.call.status, 'success')
  assert.equal(detail.plan.revision, 2)
  assert.equal(detail.plan.injected, true)
  assert.equal(detail.plan.entry.hint, '只查')
  assert.equal(detail.declaration.source, 'header')
  assert.equal(detail.declaration.declaration.params[0].default, 'select 1')
  assert.deepEqual(detail.declaration.declaration.params[0].enum, ['select 1', 'select 2'])
  assert.equal(detail.result.title, '查询完成')
  assert.equal(detail.result.terminal.exitCode, 0)
  assert.equal(detail.result.view.card, 'terminal')
  assert.equal(detail.result.view.output, 'ok')
  assert.equal(detail.result.meta.rows, 2)
  assert.equal(detail.context.config.model, 'deepseek-chat')
  assert.equal(detail.context.approvals[0].outcome, 'allowed-once')
  assert.equal(detail.context.approvals[0].waitMs, 40)
  assert.equal(detail.context.ptc.children[0].subCallId, 's1')
  assert.equal(detail.context.ptc.children[0].status, 'success')
  assert.equal(detail.context.deliverables[0].name, 'out.csv')
  assert.equal(detail.context.turnEnd.label, '完成')
})

test('result view projects typed cards and keeps raw content as evidence', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'demo', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: 'raw body' }] } }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 6, 1040),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-demo', group: 'tool', tools: ['demo'] })
  const build = view => buildCallDetail(
    { id: SESSION, snapshotEvents: () => events }, 3, entries, () => ({ presentResult: () => view })
  )
  const search = build({ card: 'search', shape: 'matches', title: '找到 2 处', files: [{ path: 'a.ts', matches: [{ lineNumber: 3, line: 'needle' }] }], truncated: false, total: 1 })
  assert.equal(search.result.view.card, 'search')
  assert.equal(search.result.view.files[0].matches[0].line, 'needle')
  assert.equal(search.result.blocks[0].text, 'raw body')

  const read = build({ card: 'read', path: 'a.ts', offset: 1, lines: [{ number: 1, text: 'const a = 1' }], totalLines: 2, lang: 'ts' })
  assert.equal(read.result.view.card, 'read')
  assert.equal(read.result.view.lines[0].number, 1)

  const diff = build({ card: 'diff', title: '改文件', diffs: [{ path: 'a.ts', oldText: null, newText: 'new' }] })
  assert.equal(diff.result.view.card, 'diff')
  assert.equal(diff.result.view.diffs[0].oldText, null)

  const web = build({ card: 'web', kind: 'fetch', url: 'https://example.com', statusCode: 200, truncated: false })
  assert.equal(web.result.view.card, 'web')
  assert.equal(web.result.view.statusCode, 200)
})

test('round picks up the workspace/changes event seq without carrying files', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'demo', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: 'ok' }] } }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('workspace/changes', { turn: 1 }, 6, 1040),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 7, 1050),
  ]
  const round = deriveRound(events)
  assert.equal(round.changes.seq, 6)
  assert.equal('files' in round.changes, false)
})

test('call detail turns a resolved image attachment path into a host file URL', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'image_preview', arguments: '{}' }, 3, 1010),
    ev('tool/result', {
      turn: 1, step: 1,
      message: {
        role: 'tool', toolCallId: 'c1', isError: false,
        content: [{
          type: 'image',
          attachment: {
            attachmentId: 'sha256:abc', mediaType: 'image/png', bytes: 12,
            width: 2, height: 2, name: 'preview.png'
          }
        }]
      }
    }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('turn/end', { turn: 1 }, 6, 1040),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'demo', group: 'tool', tools: ['image_preview'] })
  const detail = buildCallDetail({ id: SESSION, snapshotEvents: () => events }, 3, entries, () => undefined, undefined, () => '/tmp/preview.png')
  assert.equal(detail.result.blocks[0].type, 'image')
  assert.equal(detail.result.blocks[0].url, '/api/file?path=%2Ftmp%2Fpreview.png')
  const withoutPath = buildCallDetail({ id: SESSION, snapshotEvents: () => events }, 3, entries, () => undefined)
  assert.equal(withoutPath.result.blocks[0].url, undefined)
})


test('call detail truncates oversized result and keeps the response bounded', () => {
  const huge = 'x'.repeat(100000)
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('step/start', { turn: 1, step: 1 }, 2, 1000),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'database_query', arguments: '{}' }, 3, 1010),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: huge }] } }, 4, 1020),
    ev('step/end', { turn: 1, step: 1 }, 5, 1030),
    ev('turn/end', { turn: 1 }, 6, 1040),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: 'data', tools: ['database_query'] })
  const detail = buildCallDetail({ id: SESSION, snapshotEvents: () => events }, 3, entries, () => undefined)
  assert.equal(detail.result.truncated, true)
  assert.ok(detail.result.blocks[0].text.length < 33000)
  assert.ok(JSON.stringify(detail).length < 128 * 1024)
})

test('step detail carries call previews and user messages', () => {
  const events = [
    ev('turn/start', { turn: 1 }, 1, 1000),
    ev('user/message', { content: [{ type: 'text', text: '帮我查订单' }] }, 2, 1010),
    ev('step/start', { turn: 1, step: 1 }, 3, 1020),
    ev('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'database_query', arguments: '{}' }, 4, 1030),
    ev('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', isError: false, content: [{ type: 'text', text: '2 行' }] } }, 5, 1040),
    ev('step/end', { turn: 1, step: 1 }, 6, 1050),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 7, 1060),
  ]
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: 'data', label: '数据库', tools: ['database_query'] })
  const detail = buildStepDetail({ id: SESSION, snapshotEvents: () => events }, 1, 1, entries, () => ({ presentCall: () => ({ card: 'generic', title: '查询' }) }))
  assert.equal(detail.calls[0].resultPreview, '2 行')
  assert.equal(detail.userMessages[0].text, '帮我查订单')
  assert.equal(detail.calls[0].callTitle, '查询')
  assert.equal(detail.turnEnd.label, '完成')
})

test('request header summary exposes names and sizes only', () => {
  const events = [
    ev('request/header', { header: { config: { model: 'deepseek-chat', temperature: 0.3 }, tools: [{ name: 'database_query', description: 'x', parameters: {} }] }, reason: 'initial' }, 1, 1000),
  ]
  const summary = summarizeHeader(events)
  assert.deepEqual(summary.fields.map(field => field.path), ['config.model', 'config.temperature'])
  assert.equal(summary.toolCount, 1)
  assert.equal(summary.tools[0].name, 'database_query')
  assert.equal(JSON.stringify(summary).includes('deepseek-chat'), false)
  assert.equal(summary.at.seq, 1)
  assert.equal(summarizeHeader(events, 0).at, null)
})

test('header scope keeps only tools used by the current call or step', () => {
  const summary = {
    at: { seq: 1, time: 1000 },
    fields: [{ path: 'config.model', bytes: 26 }],
    toolCount: 3,
    tools: [
      { name: 'database_query', bytes: 100 },
      { name: 'database_catalog', bytes: 90 },
      { name: 'api_guide', bytes: 80 },
    ],
    totalBytes: 300,
  }
  const scoped = scopeHeaderTools(summary, ['database_query', 'database_catalog'])
  assert.equal(scoped.toolCount, 2)
  assert.deepEqual(scoped.tools.map(tool => tool.name), ['database_query', 'database_catalog'])
  assert.equal(scopeHeaderTools(summary, undefined), summary)
})

test('isSamePlan normalizes entries and ignores tool order', () => {
  const plan = {
    revision: 1,
    environment: { id: 'local' },
    injectedTools: ['a', 'b'],
    entries: [{ plugin: 'dsh-database', hint: '只查询' }]
  }
  const sameInput = {
    environment: { id: 'local' },
    injectedTools: ['b', 'a'],
    entries: [{ plugin: 'dsh-database', hint: '只查询' }]
  }
  assert.equal(isSamePlan(plan, sameInput), true)
  assert.equal(isSamePlan(undefined, sameInput), false)

  const eA = { plugin: 'dsh-database' }
  const eB = { plugin: 'dsh-remote-exec' }
  assert.equal(isSamePlan({ ...plan, entries: [eA, eB] }, { ...sameInput, entries: [eB, eA] }), true)

  assert.equal(isSamePlan(plan, { ...sameInput, environment: { id: 'remote' } }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database' }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-api-workbench', hint: '只查询' }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, entries: [{ plugin: 'dsh-database', hint: '改提示' }] }), false)
  assert.equal(isSamePlan(plan, { ...sameInput, injectedTools: ['a'] }), false)

  const withFields = {
    ...plan,
    entries: [{ plugin: 'dsh-database', hint: '只查询', fields: { limit: 200, schema: 'order_sit' } }]
  }
  const sameFieldsOtherOrder = {
    ...sameInput,
    entries: [{ plugin: 'dsh-database', hint: '只查询', fields: { schema: 'order_sit', limit: 200 } }]
  }
  assert.equal(isSamePlan(withFields, sameFieldsOtherOrder), true)
  assert.equal(isSamePlan(withFields, { ...sameFieldsOtherOrder, entries: [{ ...sameFieldsOtherOrder.entries[0], fields: { schema: 'order_sit', limit: 100 } }] }), false)
  assert.equal(isSamePlan(withFields, { ...sameFieldsOtherOrder, entries: [{ ...sameFieldsOtherOrder.entries[0], recordVisible: false }] }), false)
  // 旧记录里的目标字样不参与判等：读到的方案里根本不会有这些键。
  assert.equal(isSamePlan({ ...withFields, entries: [{ ...withFields.entries[0], instances: [{ id: 'orders', children: ['orders'] }] }] }, sameFieldsOtherOrder), true)
})

test('confirm with an unchanged plan reuses the existing revision', () => {
  const entries = new WorksetEntries()
  entries.register({ plugin: 'dsh-database', group: '数据', tools: ['database_query'], instanceArg: 'connection' })
  const existing = {
    revision: 1,
    environment: { id: 'local' },
    injectedTools: ['database_query'],
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' } }]
  }
  const written = []
  const store = {
    read: () => existing,
    nextRevision: () => 2,
    write: (_session, plan) => { written.push(plan) }
  }
  const plan = confirmPlan({ store, entries }, { id: SESSION }, {
    environment: { id: 'local' },
    entries: [{ plugin: 'dsh-database', instance: { id: 'order-test-mysql' } }],
    injectedTools: ['database_query'],
  })
  assert.equal(plan.revision, 1)
  assert.equal(written.length, 0)
})

test('argsRaw stays within 4096 characters', () => {
  const out = truncateArgs('x'.repeat(5000), 4096)
  assert.equal(out.length, 4096)
  assert.equal(out.at(-1), '…')
  assert.equal(truncateArgs('{}', 4096), '{}')
  assert.equal(truncateArgs('x'.repeat(4096), 4096).length, 4096)
})

test('current host target takes precedence over the legacy execution field', () => {
  const entries = new WorksetEntries()
  const local = createWorksetGuard({ planOf: () => localPlan(), entries })
  const remote = createWorksetGuard({ planOf: () => localPlan({ environment: { id: 'remote-a' } }), entries })
  const execution = { name: 'db_query', agent: { session: { id: 'session-1' } }, arguments: {} }
  const withPlan = guard => target => guard({ ...execution, name: localPlan().injectedTools[0], ...target })
  assert.equal(withPlan(local)({ host: { id: 'remote-a' } })?.info.code, 'ENV_MISMATCH')
  assert.equal(withPlan(remote)({ host: { id: 'remote-a' } }), undefined)
  assert.equal(withPlan(remote)({ host: { id: 'remote-b' } })?.info.code, 'ENV_MISMATCH')
  assert.equal(withPlan(local)({ host: undefined, environment: { id: 'legacy' } }), undefined)
})

test('historical plan index visits only appended log events and isolates reopened sessions', () => {
  const event = (seq, revision, tool) => ({
    seq, type: 'plugin:workset/plan', ignorable: true,
    data: { revision, environment: { id: 'local' }, injectedTools: [tool], entries: [] },
  })
  const events = [event(0, 1, 'a'), event(1, 2, 'b')]
  const reads = []
  const session = {
    id: SESSION,
    get seq() { return events.length },
    snapshotEvents(from = 0, until = events.length) {
      reads.push([from, until])
      return events.slice(from, until)
    },
  }
  assert.equal(planAt(session, 0).plan.revision, 1)
  assert.equal(planAt(session, 1).plan.revision, 2)
  assert.deepEqual(reads, [[0, 2]])
  events.push(event(2, 1, 'older'), event(3, 2, 'tie'), event(4, 3, 'new'))
  assert.equal(planAt(session, 2).seq, 1)
  assert.deepEqual(planAt(session, 3).plan.injectedTools, ['tie'])
  assert.equal(planAt(session, 4).plan.revision, 3)
  assert.deepEqual(reads, [[0, 2], [2, 5]])
  let active = session
  const store = new PlanStore(() => active)
  assert.equal(store.read(SESSION).revision, 3)
  active = { id: SESSION, seq: 1, snapshotEvents: () => [event(0, 1, 'reopened')] }
  assert.deepEqual(store.read(SESSION).injectedTools, ['reopened'])
})

test('tool directory keeps declarations independent from session availability', () => {
  const catalog = [{ plugin: 'provider', group: '工具', source: 'registered', tools: ['ready', 'restricted'] }]
  const agent = {}
  const legacy = { definitions(scope) { assert.equal(scope, agent); return [{ name: 'ready' }, { name: 'unrelated' }] } }
  assert.deepEqual(byScope(catalog, scopedToolNames(legacy, agent))[0].availableTools, ['ready'])
  const current = { getAll(scope) { assert.equal(scope, agent); return [] } }
  assert.deepEqual(byScope(catalog, scopedToolNames(current, agent))[0].availableTools, [])
  const ptc = { getAll: () => [{ name: 'run_code' }] }
  assert.equal(byScope(catalog, scopedToolNames(ptc, agent))[0].availableTools, null)
  assert.equal(byScope(catalog, scopedToolNames(current, undefined))[0].availableTools, null)
  assert.deepEqual(catalog[0].tools, ['ready', 'restricted'])
})

test('worksetPlans.read returns undefined until a plan is confirmed', () => {
  const service = createWorksetPlansService({ read: () => undefined })

  assert.equal(service.read(SESSION), undefined)
})

test('worksetPlans.read projects revision, environment, targets and fields from the session log', () => {
  // Arrange：真实 PlanStore 读一条确认记录，服务只做投影与副本。
  const events = [{
    seq: 0, type: 'plugin:workset/plan', ignorable: true,
    data: {
      revision: 3,
      environment: { id: 'local', displayName: '本机' },
      injectedTools: ['db_read', 'db_execute'],
      entries: [{
        plugin: 'dsh-db-suite',
        // 旧记录可能还带着目标字样：读出来就丢掉，下游只认字段。
        instances: [{ id: 'sql-a', children: ['orders', 'payroll'] }],
        instance: { id: 'sql-a' },
        fields: { limit: 200, schema: 'shop', publish: 'model' },
      }],
    },
  }]
  const service = createWorksetPlansService(new PlanStore(id => (id === SESSION ? { id: SESSION, seq: 1, snapshotEvents: () => events } : undefined)))

  // Act
  const snapshot = service.read(SESSION)

  // Assert：下游插件按 plugin 名取条目，范围只来自插件自己的业务字段。
  assert.equal(snapshot.revision, 3)
  assert.equal(snapshot.environment.id, 'local')
  assert.equal(snapshot.entries.length, 1)
  assert.equal(snapshot.entries[0].plugin, 'dsh-db-suite')
  assert.equal('instances' in snapshot.entries[0], false)
  assert.equal('instance' in snapshot.entries[0], false)
  assert.deepEqual(snapshot.entries[0].fields, { limit: 200, schema: 'shop', publish: 'model' })
  assert.equal(service.read('another-session'), undefined)
})

test('worksetPlans.read hands every caller an isolated copy', () => {
  // Arrange：同一份已确认方案被两次读取，调用方可能就地改数组。
  const plan = {
    revision: 5,
    environment: { id: 'local' },
    injectedTools: ['db_read'],
    entries: [{ plugin: 'dsh-db-suite', instances: [{ id: 'sql-a' }] }],
  }
  const service = createWorksetPlansService({ read: id => (id === SESSION ? plan : undefined) })

  // Act
  const first = service.read(SESSION)
  first.revision = 99
  first.entries.push({ plugin: 'other' })
  const second = service.read(SESSION)

  // Assert：改副本不影响后续读取，也不回写到会话事实来源。
  assert.notEqual(first, second)
  assert.equal(second.revision, 5)
  assert.equal(second.entries.length, 1)
  assert.equal(plan.revision, 5)
  assert.equal(plan.entries.length, 1)
})

test('worksetPlans.read exposes a newer revision once the plan is confirmed again', () => {
  // Arrange：同一会话先确认，再改目标重新确认。
  let current = {
    revision: 1,
    environment: { id: 'local' },
    injectedTools: ['db_read'],
    entries: [{ plugin: 'dsh-db-suite', instances: [{ id: 'sql-a' }] }],
  }
  const service = createWorksetPlansService({ read: id => (id === SESSION ? current : undefined) })
  const before = service.read(SESSION)

  // Act
  current = { ...current, revision: 2, entries: [{ plugin: 'dsh-db-suite', instances: [{ id: 'sql-b' }] }] }
  const after = service.read(SESSION)

  // Assert：数据库侧靠 revision 判断等待期间是否换版。
  assert.equal(before.revision, 1)
  assert.equal(before.entries[0].instances[0].id, 'sql-a')
  assert.equal(after.revision, 2)
  assert.equal(after.entries[0].instances[0].id, 'sql-b')
})
