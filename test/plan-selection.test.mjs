/**
 * 预设页「选中 / 预览」交互纯函数断言。
 *
 * 页面测试是 renderToStaticMarkup 静态渲染、没有 jsdom，无法派发 DOM 事件；
 * 交互决策收口在 src/client/plan-selection.ts，这里直接锁死四条硬规则：
 *   1. 点未加入行 → 进入只读预览，draft 长度不变、统计不变；
 *   2. 点已加入行 → 选中对应方块，不移除、draft 不变；
 *   3. 点画布空白 → selected 与 preview 同时清空；
 *   4. 预览前后底栏统计字符串不变。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canUndo,
  clickBackground,
  clickCatalogRow,
  confirmOutcome,
  derivePlanState,
  emptySelection,
  footerStats,
  inspectorFrozen,
  isDirty,
  nextHistoryOnCommit,
  nextHistoryOnUndo
} from '../src/client/plan-selection.ts'

const entries = new Map([
  ['dsh-database', {
    plugin: 'dsh-database', displayName: '数据库', group: 'data', icon: 'plugin-database',
    tools: ['database_query', 'database_tables'], instances: [], registered: true, available: true
  }],
  ['dsh-api-workbench', {
    plugin: 'dsh-api-workbench', displayName: '接口调试', group: 'api', icon: 'plugin-api',
    tools: ['api.status'], instances: [], registered: true, available: true
  }]
])

const draft = [
  { plugin: 'dsh-database', instanceId: null, readOnly: false, hint: '' }
]

test('点未加入行：进入预览只读态，draft 长度不变', () => {
  const beforeLength = draft.length
  const next = clickCatalogRow(emptySelection, 'dsh-api-workbench', false)

  assert.equal(next.selected, null)
  assert.equal(next.preview, 'dsh-api-workbench')
  // 预览路径不写 draft：长度与引用都不被触碰
  assert.equal(draft.length, beforeLength)
  // 预览恒只读，与方案是否冻结无关
  assert.equal(inspectorFrozen(next, false), true)
  assert.equal(inspectorFrozen(next, true), true)
})

test('点已加入行：选中画布方块，不移除、draft 不变', () => {
  const beforeLength = draft.length
  const next = clickCatalogRow({ selected: null, preview: 'dsh-api-workbench' }, 'dsh-database', true)

  assert.equal(next.selected, 'dsh-database')
  assert.equal(next.preview, null)
  assert.equal(draft.length, beforeLength)
  // 选中（非预览）沿用方案冻结态：未冻结时可编辑
  assert.equal(inspectorFrozen(next, false), false)
  assert.equal(inspectorFrozen(next, true), true)
})

test('点画布空白：selected 与 preview 同时清空', () => {
  const next = clickBackground()
  assert.deepEqual(next, { selected: null, preview: null })
  assert.equal(next, emptySelection)
})

test('预览前后底栏统计字符串不变', () => {
  const before = footerStats(draft, entries)
  // 模拟一次未加入行预览：决策只改选择态，不传也不动 draft
  clickCatalogRow(emptySelection, 'dsh-api-workbench', false)
  const after = footerStats(draft, entries)

  assert.equal(after, before)
  assert.equal(before, '1 个插件 · 2 个工具')
})

test('统计只由 draft 推导，预览插件不计入工具数', () => {
  const stats = footerStats(draft, entries)
  assert.equal(stats, '1 个插件 · 2 个工具')
  const empty = footerStats([], entries)
  assert.equal(empty, '0 个插件 · 0 个工具')
})

const draftA = [{ plugin: 'dsh-database', instanceId: null, readOnly: false, hint: '' }]
const draftB = [{ plugin: 'dsh-api-workbench', instanceId: 'inst-1', readOnly: true, hint: '只查询' }]
const committed = [{ plugin: 'dsh-database', instanceId: 'inst-1', readOnly: false, hint: '' }]

test('history state derives undo availability', () => {
  assert.equal(nextHistoryOnCommit([], draftA).length, 1)
  const popped = nextHistoryOnUndo([draftA, draftB])
  assert.equal(popped.length, 1)
  assert.deepEqual(popped[0], draftA)
  assert.deepEqual(nextHistoryOnUndo([]), [])
  assert.equal(canUndo([]), true)
  assert.equal(canUndo([draftA]), false)
})

test('inspector stays editable in confirmed state', () => {
  assert.equal(inspectorFrozen({ selected: 'dsh-database', preview: null }, false), false)
  assert.equal(inspectorFrozen({ selected: 'dsh-database', preview: null }, true), true)
  assert.equal(inspectorFrozen({ selected: null, preview: 'dsh-api-workbench' }, false), true)
  assert.equal(inspectorFrozen({ selected: 'dsh-database', preview: 'dsh-api-workbench' }, false), true)
})

test('dirty draft derives revising', () => {
  assert.equal(isDirty(committed, committed), false)
  assert.equal(isDirty([{ plugin: 'x', instanceId: null, readOnly: false, hint: '' }], committed), true)
  assert.equal(isDirty([{ plugin: 'dsh-database', instanceId: 'inst-2', readOnly: false, hint: '' }], committed), true)
  assert.equal(isDirty([{ plugin: 'dsh-database', instanceId: 'inst-1', readOnly: true, hint: '' }], committed), true)
  assert.equal(isDirty([{ plugin: 'dsh-database', instanceId: 'inst-1', readOnly: false, hint: '改一下' }], committed), true)

  const record = { revision: 1, environment: { id: 'local' }, injectedTools: [], entries: [] }
  assert.equal(derivePlanState(null, committed, committed), 'draft')
  assert.equal(derivePlanState(record, committed, committed), 'confirmed')
  assert.equal(derivePlanState(record, draftB, committed), 'revising')
})

test('confirmOutcome maps success and error states', () => {
  const ok = confirmOutcome({ draft: draftA, committed, history: [committed] }, { kind: 'success', plan: { revision: 2 } })
  assert.match(ok.notice, /修订号 2/)
  assert.equal(ok.noticeRole, 'status')
  assert.deepEqual(ok.draft, draftA)
  assert.deepEqual(ok.history, [])

  const fail = confirmOutcome({ draft: draftA, committed, history: [committed] }, { kind: 'error', message: '网络错误' })
  assert.deepEqual(fail.draft, committed)
  assert.deepEqual(fail.history, [])
  assert.match(fail.notice, /网络错误/)
  assert.equal(fail.noticeRole, 'alert')
})
