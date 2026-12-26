/**
 * 渲染一致性断言：把组件渲成静态标记，逐条对设计口径。
 *
 * 没有活宿主时，这是"照设计做"的可执行证据：标签文案、折叠规则、
 * 检查器四标签、状态位文案、常驻条三态都在这里锁住。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CollapsedRow, StepNode, canCollapse, Edge, selectCallFromPill } from '../src/client/ui/record-flow.ts'
import { LaneView, LaneRowHeader } from '../src/client/ui/record-timeline.ts'
import { LiveBar } from '../src/client/ui/live-bar.ts'
import { RecordInspector, HeaderPanel, navigateTab, CallResult } from '../src/client/record-inspector.ts'
import { Page as RecordPage, RECORD_FLOW_ID, RECORD_INSPECTOR_ID, ChangesBar, changesActionPath, changesActionNotice, CoverageBar, emptyRoundView } from '../src/client/record-page.ts'
import { HostRequestError, postNoContent, WorksetRoot } from '../src/client/host.ts'
import { skipLinks } from '../src/client/ui/primitives.ts'
import { CanvasBlock } from '../src/client/ui/plan-canvas.ts'
import { Select } from '../src/client/ui/controls.ts'
import { ParamBlock } from '../src/client/ui/param-block.ts'
import { ResultView } from '../src/client/ui/result-view.ts'
import { ResultBlockList, resultCopyText } from '../src/client/ui/result-block.ts'
import { ResultOverlay } from '../src/client/ui/result-overlay.ts'
import { Inspector } from '../src/client/ui/plan-inspector.ts'
import { TemplateDialog } from '../src/client/ui/template-dialog.ts'
import { FieldControls } from '../src/client/ui/field-controls.ts'
import { chipWindow, expandedAfterCheck, toggleTreeValue, visibleRows } from '../src/client/ui/tree-select.ts'
import { indexFieldOptions, treeSelectionOf } from '../src/workset/entries.ts'
import { themeVars, token } from '../src/client/ui/theme.ts'

const ref = { plugin: 'dsh-database', displayName: '数据库', group: 'data', icon: 'plugin-database' }

const call = (over = {}) => ({
  seq: 6,
  callId: 'call-6',
  plugin: 'dsh-database',
  pluginDisplayName: '数据库',
  pluginGroup: 'data',
  pluginIcon: 'plugin-database',
  tool: 'database_query',
  status: 'success',
  startedAt: 120,
  durationMs: 300,
  ...over,
})

const step = (over = {}) => ({
  index: 2,
  status: 'done',
  startedAt: 100,
  durationMs: 400,
  calls: [call()],
  ...over,
})

const callDetail = (over = {}) => ({
  identity: { plugin: 'dsh-database', pluginLabel: '数据库', tool: 'database_query', turn: 1, step: 1, callId: 'call-6', seq: 6 },
  call: {
    seq: 6, callId: 'call-6', tool: 'database_query', status: 'success',
    startedAt: 120, durationMs: 300, argsText: '{}', argsBytes: 2, argsTruncated: false,
  },
  plan: null,
  declaration: null,
  result: {
    seq: 7, isError: false, bytes: 2, truncated: false,
    blocks: [{ type: 'text', bytes: 2, text: 'ok', format: 'text' }],
    metaBytes: 0, metaTruncated: false,
  },
  context: {
    header: { at: { seq: 1, time: 1000 }, fields: [], totalBytes: 0, toolCount: 0, tools: [] },
    approvals: [], ptc: { children: [] }, deliverables: [],
  },
  related: { approvalSeqs: [], ptcSeqs: [] },
  ...over,
})

function render(node) {
  return renderToStaticMarkup(node)
}

test('step node carries its status, pill and expand control', () => {
  const html = render(h(StepNode, {
    step: step(),
    selected: false,
    selectedCallSeq: null,
    mobile: false,
    expanded: false,
    onSelect: () => {},
    onSelectCall: () => {},
    onToggleExpand: () => {}
  }))
  assert.match(html, /第 2 步/)
  assert.match(html, /database_query/)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /展开甘特/)
  assert.match(html, /role="button"/)
})

test('call pill stops propagation before selecting the call', () => {
  let stopped = 0
  let selected
  selectCallFromPill({ stopPropagation: () => { stopped++ } }, seq => { selected = seq }, 20)
  assert.equal(stopped, 1)
  assert.equal(selected, 20)
})

test('failed pills keep the error wording and the failing count', () => {
  const html = render(h(StepNode, {
    step: step({ status: 'has-failed', calls: [call({ status: 'failed' })] }),
    selected: false,
    selectedCallSeq: null,
    mobile: false,
    expanded: false,
    onSelect: () => {},
    onSelectCall: () => {},
    onToggleExpand: () => {}
  }))
  assert.match(html, /1 失败/)
})

test('only done steps collapse; the row says so', () => {
  assert.equal(canCollapse({ index: 1, status: 'done', startedAt: 0, durationMs: 1, calls: [] }), true)
  for (const status of ['has-failed', 'has-blocked', 'interrupted', 'running']) {
    assert.equal(canCollapse({ index: 1, status, startedAt: 0, durationMs: 1, calls: [] }), false, status)
  }
  const html = render(h(CollapsedRow, { step: step(), expanded: false, mobile: false, onToggle: () => {} }))
  assert.match(html, /已完成/)
  assert.match(html, /aria-expanded="false"/)
})

test('edge is decorative and never carries the failure colour on the line', () => {
  const html = render(h(Edge, { label: { text: '2 条结果', failed: true }, length: 80 }))
  assert.match(html, /aria-hidden="true"/)
  assert.match(html, /2 条结果/)
  assert.match(html, /stroke-width="1"/)
})

test('live bar speaks the documented three states', () => {
  const idle = render(h(LiveBar, { mode: 'idle', totalCalls: 22, blockedCount: 0, showBackToCurrent: false, mobile: false, onBackToCurrent: () => {} }))
  assert.match(idle, /本轮已结束/)
  const running = render(h(LiveBar, {
    mode: 'running',
    current: { seq: 6, pluginDisplayName: '数据库', tool: 'database_query', startedAt: Date.now() },
    totalCalls: 22,
    blockedCount: 0,
    showBackToCurrent: true,
    mobile: false,
    onBackToCurrent: () => {}
  }))
  assert.match(running, /正在执行/)
  assert.match(running, /回到当前/)
  assert.match(running, /role="status"/)
})

test('inspector exposes four tabs and switches wording by level', () => {
  const callLevel = render(h(RecordInspector, {
    level: 'call',
    call: { call: { seq: 6, callId: 'call-6', tool: 'database_query', status: 'success', startedAt: 10, durationMs: 20, argsRaw: '{"sql":"select 1"}' }, pluginRef: ref },
    step: null,
    mobile: false,
    resolve: () => ref,
    detail: { kind: 'ready', call: callDetail() },
    onRetry: () => {}
  }))
  assert.match(callLevel, /role="tablist"/)
  assert.match(callLevel, /概览/)
  assert.match(callLevel, /参数/)
  assert.match(callLevel, /结果/)
  assert.match(callLevel, /上下文/)
  assert.match(callLevel, /aria-selected="true"/)
  assert.match(callLevel, /call-6/)

  const stepLevel = render(h(RecordInspector, {
    level: 'step',
    call: null,
    step: { index: 2, status: 'done', calls: [{ seq: 6, callId: 'call-6', tool: 'database_query', status: 'success', startedAt: 10, durationMs: 20, argsRaw: '{}' }] },
    plugin: null,
    mobile: false,
    resolve: () => ref,
    detail: { kind: 'loading' },
    onRetry: () => {}
  }))
  assert.match(stepLevel, /输入/)
})

test('plugin inspector exposes plugin, calls and plan tabs', () => {
  const plugin = {
    ref,
    turn: 1,
    entry: { ...dbEntry, fields: [{ key: 'table', label: '数据表', type: 'text', required: true }] },
    planEntry: { plugin: 'dsh-database', fields: { table: 'users' }, recordVisible: false, hint: '只查不写' },
    planRevision: 3,
    planEnvironment: '本机',
    totals: { calls: 2, failed: 1, blocked: 0, interrupted: 0, running: 0, durationMs: 500 },
    tools: [{
      name: 'database_query', calls: 2, failed: 1, blocked: 0, interrupted: 0, running: 0, durationMs: 500,
      callList: [{ seq: 6, step: 1, tool: 'database_query', status: 'failed', durationMs: 300, resultBytes: 12, failure: { name: 'DatabaseError' } }],
      hidden: 0
    }],
    calls: [],
    longest: { seq: 6, step: 1, tool: 'database_query', status: 'failed', durationMs: 300 },
    actualTools: ['database_query']
  }
  const markup = render(h(RecordInspector, {
    level: 'plugin', call: null, step: null, plugin, mobile: false, resolve: () => ref, onRetry: () => {}
  }))
  assert.match(markup, /role="tablist"/)
  assert.match(markup, /概览/)
  assert.match(markup, /调用/)
  assert.match(markup, /方案/)
  assert.match(markup, /插件身份/)
  assert.match(markup, /只查不写/)
  // 「目标」不再是工作集维度：插件概览只讲身份、声明、方案绑定与统计。
  assert.equal(/目标/.test(markup), false)
})

test('typed result cards render terminal and search shapes', () => {
  const terminal = render(h(ResultView, {
    view: { card: 'terminal', title: '查询完成', output: 'ok', exitCode: 0 }
  }))
  assert.match(terminal, /查询完成/)
  assert.match(terminal, /ok/)
  const search = render(h(ResultView, {
    view: { card: 'search', shape: 'paths', title: '找到路径', paths: ['a.ts'], truncated: false, total: 1 }
  }))
  assert.match(search, /找到路径/)
  assert.match(search, /a\.ts/)
  const read = render(h(ResultView, {
    view: { card: 'read', path: 'a.ts', offset: 1, lines: [{ number: 1, text: 'const a = 1' }], totalLines: 2, lang: 'ts' }
  }))
  assert.match(read, /a\.ts/)
  assert.match(read, /const a = 1/)
  const diff = render(h(ResultView, {
    view: { card: 'diff', title: '改文件', diffs: [{ path: 'a.ts', oldText: null, newText: 'new' }], truncated: false }
  }))
  assert.match(diff, /改文件/)
  assert.match(diff, /new/)
  const web = render(h(ResultView, {
    view: { card: 'web', kind: 'fetch', url: 'https://example.com', statusCode: 200, truncated: false }
  }))
  assert.match(web, /https:\/\/example\.com/)
  assert.match(web, /200/)
})

test('timeline keeps one row and one box per call even for the same plugin', () => {
  const call = seq => ({
    seq, callId: `call-${seq}`, plugin: 'dsh-database', pluginDisplayName: '数据库',
    pluginGroup: 'data', pluginIcon: 'plugin-database', tool: 'database_query',
    status: 'success', startedAt: 0, durationMs: 100,
  })
  const row = seq => ({
    id: `dsh-database:${seq}`, plugin: 'dsh-database', displayName: '数据库',
    group: 'data', icon: 'plugin-database', calls: [call(seq)],
  })
  const markup = render(h(LaneView, {
    rows: [row(1), row(2)],
    totalMs: 1000, pxPerMs: 0.2, nowMs: 1000, mode: 'ended',
    approvals: [], selectedSeq: null, mobile: false, scrollLeft: 0,
    viewportWidth: 400, onScrollLeftChange: () => {}, onSelect: () => {},
  }))
  assert.match(markup, /aria-label="插件泳道"/)
  assert.match(markup, /aria-rowcount="2"/)
  assert.match(markup, /#1/)
  assert.match(markup, /#2/)
})


test('header panel hides tools unrelated to the selected plugin', () => {
  const header = {
    at: { seq: 12, time: 1000 },
    fields: [{ path: 'config.model', bytes: 26 }],
    totalBytes: 33,
    toolCount: 3,
    tools: [
      { name: 'database_execute_sql', bytes: 1024 },
      { name: 'database_catalog', bytes: 912 },
      { name: 'api_guide', bytes: 121 },
    ],
  }
  const scoped = render(h(HeaderPanel, {
    header,
    tools: ['database_execute_sql', 'database_catalog']
  }))
  assert.match(scoped, /本插件工具声明 2 项/)
  assert.match(scoped, /database_execute_sql/)
  assert.equal(scoped.includes('api_guide'), false)
})


test('result overlay renders a modal dialog at the 900px reading width', () => {
  const overlay = render(h(ResultOverlay, {
    title: '结果全文',
    onClose: () => {},
    children: h('pre', {}, 'raw body')
  }))
  assert.match(overlay, /role="dialog"/)
  assert.match(overlay, /aria-modal="true"/)
  assert.match(overlay, /min\(900px, calc\(100vw - 32px\)\)/)
  assert.match(overlay, /raw body/)
})

test('template dialog supports multi-select export and multi-file import', () => {
  const templateProps = {
    mode: 'pick',
    list: {
      projectKey: '/project',
      storage: 'project',
      templates: [{
        id: 'tpl_1',
        name: '发布前回归',
        note: '只跑数据库',
        createdAt: 1,
        updatedAt: 1,
        snapshot: { version: 1, environment: { id: 'local' }, entries: [{ plugin: 'dsh-database' }] },
      }],
    },
    builtins: [{
      id: 'builtin:data-analysis',
      builtin: true,
      name: '数据查询与分析',
      createdAt: 0,
      updatedAt: 0,
      snapshot: { version: 1, environment: { id: 'local' }, entries: [{ plugin: 'dsh-database' }] },
    }],
    loading: false,
    error: null,
    name: '',
    note: '',
    draftCount: 0,
    applying: null,
    onClose: () => {},
    onName: () => {},
    onNote: () => {},
    onSave: () => {},
    onApply: () => {},
    onDelete: () => {},
    onExport: () => {},
    onImportFiles: () => {},
    onConfirmApply: () => {},
  }
  const html = render(h(TemplateDialog, templateProps))
  assert.match(html, /type="checkbox"/)
  assert.match(html, /选择模板「数据查询与分析」/)
  assert.match(html, /选择模板「发布前回归」/)
  assert.match(html, /导出所选/)
  assert.match(html, /导入模板/)
  assert.match(html, /type="file"[^>]*multiple/)
  assert.match(html, /项目目录 · 1 个已保存模板/)

  const empty = render(h(TemplateDialog, {
    ...templateProps,
    list: { projectKey: '/project', storage: 'project', templates: [] },
    builtins: [],
  }))
  assert.match(empty, /还没有模板/)
  assert.match(empty, /导入模板/)
})

test('explicit copy uses only visible text and keeps redaction', () => {
  const blocks = [
    { type: 'text', bytes: 22, text: 'Authorization: Bearer abc123\npassword: hunter2' },
    { type: 'image', bytes: 12, name: 'preview.png', mediaType: 'image/png' }
  ]
  const text = resultCopyText(blocks)
  assert.match(text, /Authorization: ••••/)
  assert.match(text, /password: ••••/)
  assert.equal(text.includes('preview.png'), false)
  assert.equal(resultCopyText([]), undefined)

  const withText = render(h(CallResult, { detail: callDetail() }))
  assert.match(withText, /复制原文/)

  const withoutText = render(h(CallResult, {
    detail: callDetail({ result: { ...callDetail().result, blocks: [{ type: 'image', bytes: 12, name: 'preview.png' }] } })
  }))
  assert.equal(withoutText.includes('复制原文'), false)

  const overlay = render(h(ResultOverlay, {
    title: '结果全文',
    onClose: () => {},
    copyText: text,
    copyTruncated: true,
    children: h('pre', {}, 'raw body')
  }))
  assert.match(overlay, /复制原文/)
})

test('lane header exposes the plugin detail entry only when wired', () => {
  const row = { plugin: 'dsh-database', displayName: '数据库', group: 'data', icon: 'plugin-database', calls: [] }
  const wired = render(h(LaneRowHeader, { row, mobile: false, onDetail: () => {} }))
  assert.match(wired, /查看「数据库」的插件记录详情/)
  const plain = render(h(LaneRowHeader, { row, mobile: false }))
  assert.equal(/查看「数据库」的插件记录详情/.test(plain), false)
})

test('themeVars exposes radiusSm mapped to host token', () => {
  assert.equal(themeVars(false)['--ws-radius-sm'], 'var(--dsw-radius-sm)')
  assert.equal(themeVars(true)['--ws-radius-sm'], 'var(--dsw-radius-sm)')
  assert.equal(token.radiusSm, 'var(--ws-radius-sm)')
})

const dbEntry = {
  plugin: 'dsh-database', displayName: '数据库', group: 'data', icon: 'plugin-database',
  tools: ['database_query'], fields: [], registered: true, available: true
}

test('error copy does not use state-error as text color', () => {
  const block = render(h(CanvasBlock, {
    entry: dbEntry, x: 24, y: 24, selected: false, state: 'plugin-unavailable',
    onSelect: () => {}, onRemove: () => {}
  }))
  assert.match(block, /插件不可用/)
  assert.equal(/color:var\(--ws-state-error\)/.test(block), false)

  const select = render(h(Select, {
    options: [], value: null, onChange: () => {}, label: '环境', placeholder: '选择环境',
    invalid: true, errorText: '环境已失效，请重选'
  }))
  assert.match(select, /环境已失效，请重选/)
  assert.match(select, /role="alert"/)
  assert.equal(/color:var\(--ws-state-error\)/.test(select), false)

  const params = render(h(ParamBlock, { parsed: null, raw: '{broken', parseFailed: true }))
  assert.match(params, /无法解析为 JSON，显示原文/)
  assert.match(params, /role="alert"/)
  assert.match(params, /M8 2\.2l6\.3 11H1\.7z/)
  assert.equal(/color:var\(--ws-state-error\)/.test(params), false)

  const inspector = render(h(Inspector, {
    entry: dbEntry, hint: 'x'.repeat(201), frozen: false, onHintChange: () => {}
  }))
  assert.match(inspector, /超出 1 字，无法确认/)
  assert.equal(/color:var\(--ws-state-error\)/.test(inspector), false)
})

test('block keeps a single labelled tool-count fact row', () => {
  const entry = { ...dbEntry, tools: ['database_query', 'database_tables', 'database_catalog'] }
  const block = render(h(CanvasBlock, {
    entry, x: 24, y: 24, selected: false, state: 'normal',
    onSelect: () => {}, onRemove: () => {}
  }))
  // 标签在左列、数字带单位，避免两个裸数字并排
  assert.match(block, /工具/)
  assert.match(block, /3 个/)
  // 目标不再是工作集维度：方块上不再有「目标」行或目标数
  assert.equal(/目标/.test(block), false)
})

test('inspector renders plugin-declared business fields and the record switch', () => {
  const fields = [
    { key: 'schema', label: '默认 Schema', type: 'text', placeholder: 'public' },
    { key: 'limit', label: '结果行数上限', type: 'number', min: 1, max: 10000, default: 200 },
    { key: 'publish', label: '结果发布', type: 'select', options: [{ value: 'workbench', label: '工作台' }, { value: 'model', label: '仅模型' }] },
    { key: 'brief', label: '表结构摘要', type: 'switch', default: true },
  ]
  const html = render(h(Inspector, {
    entry: dbEntry,
    hint: '',
    fields,
    fieldValues: { limit: 200, publish: 'workbench', brief: true },
    recordVisible: false,
    frozen: false
  }))
  assert.match(html, /业务参数/)
  assert.match(html, /默认 Schema/)
  assert.match(html, /结果行数上限/)
  assert.match(html, /结果发布/)
  assert.match(html, /工作台/)
  assert.match(html, /仅模型/)
  assert.match(html, /表结构摘要/)
  assert.match(html, /在记录页显示/)
  assert.match(html, /aria-checked="false"/)
})

test('tree multi-select renders branches collapsed with tri-state checks', () => {
  const html = render(h(FieldControls, {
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
    values: { tables: ['users'] },
    disabled: false,
    onChange: () => {}
  }))
  assert.match(html, /数据表/)
  assert.match(html, /role="checkbox"/)
  // 深层 users 被勾住，但父项没展开：父项显示半选，且不渲染 users 这一行。
  assert.match(html, /aria-checked="mixed"/)
  assert.match(html, /aria-expanded="false"/)
  // 深层 users 只在 chips 里出现，树里没有它的行。
  assert.doesNotMatch(html, /aria-label="订单库 \/ 库1 \/ users"/)
  assert.match(html, /已选 1 项/)
  assert.match(html, /清空/)
  assert.doesNotMatch(html, /刷新/)
})

test('tree starts fully collapsed and only checks expand a node', () => {
  const options = [{
    value: 'c1',
    label: '订单库',
    children: [
      { value: 'orders', label: 'orders' },
      { value: 'db1', label: '库1', children: [{ value: 'users', label: 'users' }] },
    ],
  }, { value: 'c2', label: '用户库' }]
  const collapsed = render(h(FieldControls, {
    fields: [{ key: 'tables', label: '数据表', type: 'tree-multi-select', options }],
    values: {},
    disabled: false,
    onChange: () => {}
  }))
  // 没有已选值时全收起：深层节点一个都不渲染，根行都是收起态。
  assert.match(collapsed, /订单库/)
  assert.match(collapsed, /用户库/)
  assert.doesNotMatch(collapsed, /库1/)
  assert.doesNotMatch(collapsed, /users/)
  assert.match(collapsed, /aria-expanded="false"/)

  // 单选树选中深层节点也不自动展开：值留在 chips/计数里，树保持收起。
  const single = render(h(FieldControls, {
    fields: [{ key: 'table', label: '数据表', type: 'tree-select', options }],
    values: { table: 'users' },
    disabled: false,
    onChange: () => {}
  }))
  assert.doesNotMatch(single, /aria-label="订单库 \/ 库1 \/ users"/)
  assert.match(single, /aria-expanded="false"/)
  assert.match(single, /data-ws-chips/)
  assert.match(single, /users/)
})

test('checking a node expands it; unchecking or collapsing never re-expands', () => {
  // 勾上：expanded 加这一项（这是唯一会自动展开的情形）。
  const checkedParent = expandedAfterCheck(new Set(), 'c1', ['c1'])
  assert.deepEqual([...checkedParent], ['c1'])
  // 取消勾选：展开状态不动，也不会自动收起。
  assert.deepEqual([...expandedAfterCheck(new Set(['c1']), 'c1', [])], ['c1'])
  // 勾上子项也记进 expanded，但叶子没有子项，可见行不变。
  assert.deepEqual([...expandedAfterCheck(new Set(), 'orders', ['orders'])], ['orders'])
  // 点子项导致父项散开（值里没有父项）：不展开父项。
  assert.deepEqual([...expandedAfterCheck(new Set(), 'c1', ['orders'])], [])
})

test('manual expand and collapse only changes visibility, never the value', () => {
  const options = [{
    value: 'c1',
    label: '订单库',
    children: [{ value: 'orders', label: 'orders' }, { value: 'users', label: 'users' }],
  }]
  const index = indexFieldOptions(options)
  const labels = rows => rows.map(node => node.value)
  const selected = new Set(['c1'])
  const { checked } = treeSelectionOf(index, selected)

  // 首次渲染：只有根。
  assert.deepEqual(labels(visibleRows(index, new Set(), 'all', '', checked, selected)), ['c1'])
  // 勾上后自动展开一层（组件在点击时把 c1 加进 expanded）。
  assert.deepEqual(labels(visibleRows(index, new Set(['c1']), 'all', '', checked, selected)), ['c1', 'orders', 'users'])
  // 勾完再手动收起：子项隐藏，但值还在（checked 不影响可见行计算）。
  assert.deepEqual(labels(visibleRows(index, new Set(), 'all', '', checked, selected)), ['c1'])
  const collapsed = render(h(FieldControls, {
    fields: [{ key: 'tables', label: '数据表', type: 'tree-multi-select', options }],
    values: { tables: ['c1', 'orders'] },
    disabled: false,
    onChange: () => {}
  }))
  // 收起态下不自动展开回来：子项行不渲染，值照旧列在 chips 与计数里。
  assert.doesNotMatch(collapsed, /aria-label="订单库 \/ users"/)
  assert.match(collapsed, /aria-expanded="false"/)
  assert.match(collapsed, /已选 2 项/)
})

test('tree values stay literal: no collapsing, children can be dropped one by one', () => {
  const options = [
    { value: 'c1', label: '订单库', children: [
      { value: 'orders', label: 'orders' },
      { value: 'users', label: 'users' },
    ]},
    { value: 'c2', label: '用户库' },
  ]
  // 选子项：值就是这一项，不补父项。
  assert.deepEqual(toggleTreeValue(options, [], 'orders'), ['orders'])
  // 两个子项都选：仍是两项，不收敛成父项。
  assert.deepEqual(toggleTreeValue(options, ['orders'], 'users'), ['orders', 'users'])
  // 选父项：值里只有父项，子项显示上跟随（treeSelectionOf）。
  assert.deepEqual(toggleTreeValue(options, [], 'c1'), ['c1'])
  const index = indexFieldOptions(options)
  const implied = treeSelectionOf(index, new Set(['c1']))
  assert.deepEqual([...implied.checked], ['c1', 'orders', 'users'])
  assert.deepEqual([...implied.partial], [])
  // 父 + 一个显式子项同时存在，是合法组合（先点子项、再点父项）。
  assert.deepEqual(toggleTreeValue(options, ['orders'], 'c1'), ['c1', 'orders'])
  // 勾父项后单独取消一个子项 → 父 + 其余子。
  assert.deepEqual(toggleTreeValue(options, ['c1'], 'orders'), ['c1', 'users'])
  // 取消父项后子项保留。
  assert.deepEqual(toggleTreeValue(options, ['c1', 'users'], 'c1'), ['users'])
})

test('grouping nodes toggle all selectable descendants without entering the value', () => {
  const grouped = [
    { value: 'g', label: '分组', selectable: false, children: [
      { value: 'x', label: 'x' },
      { value: 'y', label: 'y' }
    ] },
    { value: 'nested', label: '嵌套', selectable: false, children: [
      { value: 'sub', label: '子分组', selectable: false, children: [{ value: 'z', label: 'z' }] },
      { value: 'p', label: '父', children: [{ value: 'p1', label: 'p1' }] }
    ] }
  ]
  // 点分组 = 勾上组内最上层可选节点；分组自己永不进值。
  assert.deepEqual(toggleTreeValue(grouped, [], 'g'), ['x', 'y'])
  // 半选点分组补齐全组；全选再点清空整组。
  assert.deepEqual(toggleTreeValue(grouped, ['x'], 'g'), ['x', 'y'])
  assert.deepEqual(toggleTreeValue(grouped, ['x', 'y'], 'g'), [])
  // 穿过嵌套分组；可选父项只加父项（父项覆盖自己的子树）。
  assert.deepEqual(toggleTreeValue(grouped, [], 'nested'), ['z', 'p'])
  assert.deepEqual(toggleTreeValue(grouped, ['z', 'p'], 'nested'), [])
  // 取消被可选祖先覆盖的分组分支：先铺开祖先旁支，再清空本分支。
  const rooted = [{ value: 'r', label: 'r', children: [
    { value: 'g', label: '分组', selectable: false, children: [{ value: 'x', label: 'x' }, { value: 'y', label: 'y' }] },
    { value: 'z', label: 'z' }
  ] }]
  assert.deepEqual(toggleTreeValue(rooted, ['r'], 'g'), ['z'])
  assert.deepEqual(toggleTreeValue(rooted, ['z'], 'g'), ['x', 'y', 'z'])
})

test('grouping nodes report full and partial selection state', () => {
  const options = [{ value: 'g', label: '分组', selectable: false, children: [
    { value: 'x', label: 'x' },
    { value: 'y', label: 'y' }
  ] }]
  const index = indexFieldOptions(options)
  const partial = treeSelectionOf(index, new Set(['x']))
  assert.equal(partial.checked.has('g'), false)
  assert.equal(partial.partial.has('g'), true)
  const full = treeSelectionOf(index, new Set(['x', 'y']))
  assert.equal(full.checked.has('g'), true)
  assert.equal(full.partial.has('g'), false)
})

test('grouping node renders an enabled tri-state checkbox; empty groups stay locked', () => {
  const options = [
    { value: 'g', label: '分组', selectable: false, children: [{ value: 'x', label: 'x' }, { value: 'y', label: 'y' }] },
    { value: 'empty', label: '空分组', selectable: false, children: [] }
  ]
  const buttonOf = (html, label) => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return html.match(new RegExp(`<button[^>]*aria-label="${escaped}"[^>]*>`))?.[0] ?? ''
  }
  const partialHtml = render(h(FieldControls, {
    fields: [{ key: 'tables', label: '数据表', type: 'tree-multi-select', options }],
    values: { tables: ['x'] },
    disabled: false,
    onChange: () => {}
  }))
  const partialButton = buttonOf(partialHtml, '分组')
  assert.match(partialButton, /aria-checked="mixed"/)
  assert.doesNotMatch(partialButton, /disabled/)
  assert.match(buttonOf(partialHtml, '空分组'), /disabled/)

  const fullHtml = render(h(FieldControls, {
    fields: [{ key: 'tables', label: '数据表', type: 'tree-multi-select', options }],
    values: { tables: ['x', 'y'] },
    disabled: false,
    onChange: () => {}
  }))
  assert.match(buttonOf(fullHtml, '分组'), /aria-checked="true"/)
})

test('chips collapse past the preview count instead of truncating', () => {
  const many = Array.from({ length: 20 }, (_, index) => `v${index}`)
  assert.deepEqual(chipWindow(many, false).shown.length, 12)
  assert.equal(chipWindow(many, false).extra, 8)
  assert.deepEqual(chipWindow(many, true).shown.length, 20)
  assert.equal(chipWindow(many, true).extra, 0)
  assert.deepEqual(chipWindow(['a', 'b'], false), { shown: ['a', 'b'], extra: 0 })

  const options = many.map(value => ({ value, label: value }))
  const html = render(h(FieldControls, {
    fields: [{ key: 'tables', label: '数据表', type: 'tree-multi-select', options }],
    values: { tables: many },
    disabled: false,
    onChange: () => {}
  }))
  assert.match(html, /还有 8 项/)
  assert.equal((html.match(/aria-label="移除 /g) ?? []).length, 12)
})

test('dynamic tree field renders loading state and a refresh control', () => {
  const html = render(h(FieldControls, {
    fields: [{ key: 'tables', label: '数据表', type: 'tree-multi-select', dynamicOptions: true }],
    values: {},
    disabled: false,
    plugin: 'demo',
    onChange: () => {}
  }))
  assert.match(html, /正在读取选项/)
  assert.match(html, /刷新中/)
  assert.match(html, /刷新「数据表」选项/)
})

test('inspector has no target section and keeps the business-parameter one', () => {
  // 连接一类的范围由插件用自己的字段表达：检查器里不应再有「目标」段，也不再按目标分节。
  const html = render(h(Inspector, {
    entry: dbEntry,
    hint: '',
    fields: [{ key: 'scope', label: '连接与库', type: 'text' }],
    fieldValues: { scope: 'orders' },
    frozen: false,
    onFieldChange: () => {}
  }))
  assert.match(html, /业务参数/)
  assert.match(html, /连接与库/)
  assert.equal(/目标/.test(html), false)
  assert.equal(/实例/.test(html), false)
})

test('inspector tabs wire controls to tabpanel', () => {
  const markup = render(h(RecordInspector, {
    level: 'call',
    call: { call: { seq: 1, callId: 'call-1', tool: 'database_query', status: 'success', startedAt: 10, durationMs: 20, argsRaw: '{}' }, pluginRef: ref },
    step: null,
    mobile: false,
    resolve: () => ref,
    detail: { kind: 'ready', call: callDetail() },
    onRetry: () => {}
  }))
  assert.match(markup, /role="tabpanel"/)
  const panelId = markup.match(/id="([^"]*-panel)"/)?.[1]
  const labelledBy = markup.match(/aria-labelledby="([^"]*)"/)?.[1]
  const activeTabId = markup.match(/id="([^"]*-tab-overview)"[^>]*aria-selected="true"/)?.[1]
  assert.ok(panelId)
  assert.equal(labelledBy, activeTabId)
  assert.match(markup, new RegExp(`aria-controls="${panelId}"`))
})

test('navigateTab moves focus without activating', () => {
  const tabs = ['overview', 'args', 'result', 'context']
  assert.equal(navigateTab(tabs, 'overview', 'ArrowRight'), 'args')
  assert.equal(navigateTab(tabs, 'context', 'ArrowRight'), 'overview')
  assert.equal(navigateTab(tabs, 'overview', 'ArrowLeft'), 'context')
  assert.equal(navigateTab(tabs, 'context', 'ArrowLeft'), 'result')
  assert.equal(navigateTab(tabs, 'overview', 'ArrowDown'), 'args')
  assert.equal(navigateTab(tabs, 'args', 'ArrowUp'), 'overview')
  assert.equal(navigateTab(tabs, 'args', 'Home'), 'overview')
  assert.equal(navigateTab(tabs, 'args', 'End'), 'context')
  assert.equal(navigateTab([], 'overview', 'ArrowRight'), 'overview')
  assert.equal(navigateTab(['overview'], 'overview', 'ArrowRight'), 'overview')
})

test('record page exposes skip links to flow and inspector', () => {
  const defs = [
    { href: `#${RECORD_FLOW_ID}`, label: '跳到流程' },
    { href: `#${RECORD_INSPECTOR_ID}`, label: '跳到检查器' }
  ]
  assert.equal(skipLinks(false, defs).length, 0)
  const links = skipLinks(true, defs)
  assert.equal(links.length, 2)
  assert.equal(links[0].href.slice(1), RECORD_FLOW_ID)
  assert.equal(links[1].href.slice(1), RECORD_INSPECTOR_ID)
  assert.equal(links[0].label, '跳到流程')
  assert.equal(links[1].label, '跳到检查器')

  const skeleton = renderToStaticMarkup(h(RecordPage, {
    conversationId: 'session-1',
    tabId: 'record',
    visible: true,
    signal: new AbortController().signal
  }))
  assert.equal(skeleton.includes('ws-skip-link'), false)
  assert.equal(skeleton.includes('跳到流程'), false)
  assert.equal(skeleton.includes('跳到检查器'), false)
})

test('image result block renders a real thumbnail when the host exposes a path', () => {
  const html = render(h(ResultBlockList, {
    blocks: [{
      type: 'image',
      bytes: 12,
      name: 'preview.png',
      mediaType: 'image/png',
      width: 2,
      height: 2,
      ref: 'sha256:abc',
      url: '/api/file?path=%2Ftmp%2Fpreview.png'
    }]
  }))
  assert.match(html, /<img /)
  assert.match(html, /src="\/api\/file\?path=%2Ftmp%2Fpreview.png"/)
  assert.match(html, /alt="preview\.png"/)
  assert.match(html, /打开原图/)
  const fallback = render(h(ResultBlockList, {
    blocks: [{ type: 'image', bytes: 12, name: 'preview.png', mediaType: 'image/png' }]
  }))
  assert.equal(fallback.includes('<img '), false)
  assert.match(fallback, /宿主未提供可读路径/)
})

test('changes bar lists every file with original index and open/reveal actions', () => {
  const changes = {
    turn: 1,
    files: [
      { path: 'src/a.ts', display: 'src/a.ts', added: 3, deleted: 1 },
      { path: 'src/b.ts', display: 'src/b.ts', added: 0, deleted: 2, binary: true }
    ],
    total: 2,
    added: 3,
    deleted: 3
  }
  const html = render(h(ChangesBar, { changes, seq: 11, sessionId: 'session-1', mobile: false }))
  assert.match(html, /本轮改动 2 文件/)
  assert.match(html, /src\/a\.ts/)
  assert.match(html, /src\/b\.ts/)
  assert.match(html, /aria-label="打开 src\/a\.ts"/)
  assert.match(html, /aria-label="定位 src\/b\.ts"/)
  assert.match(html, /二进制/)
  assert.equal(changesActionPath('session-1', 11, 1, 'reveal'), '/api/changes.open?sessionId=session-1&seq=11&index=1&action=reveal')
  assert.equal(changesActionPath('session-1', 11, 0, 'open'), '/api/changes.open?sessionId=session-1&seq=11&index=0&action=open')
})

test('changes actions keep host failures local and explain them', () => {
  assert.match(changesActionNotice(new HostRequestError('http-409', '操作失败（409）'), 'open'), /宿主桌面端不可用/)
  assert.match(changesActionNotice(new HostRequestError('http-404', '操作失败（404）'), 'reveal'), /文件已失效/)
  assert.match(changesActionNotice(new HostRequestError('http-400', '操作失败（400）'), 'open'), /参数不合法/)
})

test('postNoContent maps non-2xx statuses to host error codes', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(null, { status: 204 })
    await postNoContent('/api/changes.open')
    globalThis.fetch = async () => new Response(null, { status: 409 })
    await assert.rejects(() => postNoContent('/api/changes.open'), error => error instanceof HostRequestError && error.code === 'http-409')
    globalThis.fetch = async () => new Response(null, { status: 404 })
    await assert.rejects(() => postNoContent('/api/changes.open'), error => error instanceof HostRequestError && error.code === 'http-404')
  } finally {
    globalThis.fetch = original
  }
})

test('single-select tree puts a radio on every level and stays collapsed by default', () => {
  const html = render(h(FieldControls, {
    fields: [{
      key: 'table', label: '数据表', type: 'tree-select',
      options: [{
        value: 'c1', label: '订单库',
        children: [
          { value: 'orders', label: 'orders' },
          { value: 'users', label: 'users' },
        ],
      }],
    }],
    values: { table: 'orders' },
    disabled: false,
    onChange: () => {},
  }))
  // 单选树根是 radiogroup；父节点既能展开（aria-expanded），也能被选中（radio）。
  assert.match(html, /role="radiogroup"/)
  assert.match(html, /aria-expanded=/)
  assert.match(html, /role="radio"/)
  assert.match(html, /aria-label="订单库"/)
  // 收起态不渲染子行，但已选值仍在底部显示完整路径。
  assert.doesNotMatch(html, /aria-label="订单库 \/ orders"/)
  assert.match(html, /已选 订单库 \/ orders/)
  assert.match(html, /清空/)
})

test('field groups render as section cards with titles, descriptions and two-column layout', () => {
  const groups = [
    { key: 'base', label: '基础', description: '连接与模式', order: 1 },
    { key: 'extra', label: '高级', columns: 2, order: 2 },
  ]
  const html = render(h(FieldControls, {
    fields: [
      { key: 'name', label: '名称', type: 'text', group: 'base' },
      { key: 'mode', label: '模式', type: 'select', group: 'extra', options: [{ value: 'a', label: 'A' }] },
      { key: 'note', label: '备注', type: 'text' },
    ],
    groups,
    values: {},
    disabled: false,
    onChange: () => {},
  }))
  assert.match(html, /data-ws-group="base"/)
  assert.match(html, /基础/)
  assert.match(html, /连接与模式/)
  assert.match(html, /data-ws-group="extra"/)
  // columns:2 的组内出两列网格。
  assert.match(html, /grid-template-columns:1fr 1fr/)
  // 未分组字段不进任何卡片：备注控件仍留在面板里。
  assert.match(html, /备注/)
})

test('selected chips expose remove labels and collapse past the preview count', () => {
  const many = Array.from({ length: 25 }, (_, index) => ({ value: `t${index}`, label: `表${index}` }))
  const html = render(h(FieldControls, {
    fields: [{
      key: 'tables', label: '数据表', type: 'tree-multi-select',
      options: [{ value: 'db1', label: '库1', children: many }],
    }],
    values: { tables: many.map(item => item.value) },
    disabled: false,
    onChange: () => {},
  }))
  assert.match(html, /data-ws-chips/)
  assert.match(html, /aria-label="移除 库1 \/ 表0"/)
  // 没有 20 个的硬上限：先折叠成「还有 N 项」，点开能看全部。
  assert.equal((html.match(/aria-label="移除 /g) ?? []).length, 12)
  assert.match(html, /还有 13 项/)
  assert.match(html, /data-ws-chips-more/)
})

test('panel exposes a refresh-all action when the plugin has dynamic fields', () => {
  const html = render(h(Inspector, {
    entry: dbEntry,
    instanceOptions: [],
    instanceId: null,
    instanceInvalid: false,
    environmentUnreachable: false,
    hint: '',
    frozen: false,
    fields: [{ key: 'tables', label: '数据表', type: 'tree-multi-select', dynamicOptions: true }],
    fieldValues: {},
    onInstanceChange: () => {},
    onHintChange: () => {},
    onFieldChange: () => {},
  }))
  assert.match(html, /aria-label="刷新全部动态选项"/)
})

test('panel marks stale values and offers a cleanup action', () => {
  const html = render(h(Inspector, {
    entry: dbEntry,
    instanceOptions: [],
    instanceId: null,
    instanceInvalid: false,
    environmentUnreachable: false,
    hint: '',
    frozen: false,
    fields: [
      // 动态字段只为挂出面板动作行；失效判定落在下面这个静态 select 上。
      { key: 'tables', label: '数据表', type: 'tree-multi-select', dynamicOptions: true },
      {
        key: 'mode', label: '模式', type: 'select',
        options: [{ value: 'a', label: 'A' }],
      },
    ],
    fieldValues: { mode: 'missing' },
    onInstanceChange: () => {},
    onHintChange: () => {},
    onFieldChange: () => {},
  }))
  assert.match(html, /1 项已失效/)
  assert.match(html, /aria-label="清理失效值"/)
})

test('workset root claims the host full-height view contract and reserves composer space', () => {
  const html = render(h(WorksetRoot, {}, 'x'))
  assert.match(html, /data-conversation-composer-overlay=""/)
  assert.match(html, /padding-bottom:var\(--dsh-composer-height,\s*0px\)/)
})

test('workset root overlay variant drops the host page contract and composer padding', () => {
  const html = render(h(WorksetRoot, { overlay: true }, 'x'))
  assert.equal(html.includes('data-conversation-composer-overlay'), false)
  assert.equal(html.includes('--dsh-composer-height'), false)
  assert.match(html, /padding-bottom:0/)
})

// —— 入口收口：一个侧栏页签 + 默认执行记录页 + 空态引导去预设 ——

/** 记录页的宿主上下文：与上面冒烟用例同形，只多一个可观测的视图切换回调。 */
const recordCtx = (over = {}) => ({
  conversationId: 'session-1',
  tabId: 'workbench',
  visible: true,
  signal: new AbortController().signal,
  ...over
})

// 空态与「有调用不出现引导」两条没有进测试：
// `renderToStaticMarkup` 不 flush useEffect，而记录页 ready 态只能由 effect 里的 getJson 写入，
// 静态渲染永远停在骨架屏，空态分支（record-page.ts 的 L784–805）在测试里到不了。
// 要覆盖得先把空态分支抽成导出的纯函数，或上 jsdom 做 client render —— 都会动实现或加依赖，本轮不做，记在排期说明里。

test('入口收口：空态按钮切到预设页签', () => {
  // renderToStaticMarkup 只出静态标记，事件回调一律丢掉，拿不到空态按钮的 onClick。
  // 退一步断言可观测的 props 透传：Page 把 onViewChange 原样交给它渲染的执行记录页，
  // 并且没传回调时不编造默认回调（否则空态按钮会"看起来能切"，实际没接线）。
  // 局限：这只能证明「回调进了记录页」，证不到空态按钮的 onClick 真的调它 ——
  // 空态在 ready 态才渲染，而 ready 态要靠 effect 取数，静态渲染停不到那里（见上一条）。
  const views = []
  const element = RecordPage(recordCtx({ onViewChange: next => { views.push(next) } }))
  assert.equal(typeof element.props.onViewChange, 'function')
  element.props.onViewChange('plan')
  assert.deepEqual(views, ['plan'])
  assert.equal('onViewChange' in RecordPage(recordCtx()).props, false)
})

test('空态口径：已确认预设时不再引导去配置预设，指向最近一轮有调用的轮次', () => {
  const plan = { revision: 2, environment: { id: 'local' }, injectedTools: ['code'], entries: [{ plugin: 'dsh-code-search' }] }
  const round = (over = {}) => ({
    turn: 2, open: false, originEpoch: 0, startedAt: 0, durationMs: 0, steps: [],
    totals: { calls: 0, failed: 0, blocked: 0 }, ...over
  })

  // 未确认过工作集：唯一保留「去预设」的分支
  const noPlan = emptyRoundView({ round: round(), plan: null, turns: [{ turn: 1, calls: 3 }], allHidden: false, presetLabels: [] })
  assert.equal(noPlan.text, '本会话还没有确认过工作集')
  assert.deepEqual(noPlan.action, { kind: 'open-plan', label: '去预设' })

  // 已确认预设、最新一轮没调用：陈述预设已确认，并给最近一轮有调用的轮次
  const other = emptyRoundView({
    round: round(),
    plan,
    turns: [{ turn: 1, calls: 3 }, { turn: 2, calls: 0 }],
    allHidden: false,
    presetLabels: ['代码检索']
  })
  assert.equal(other.text, '第 2 轮没有工具调用')
  assert.match(other.sub, /预设已确认：代码检索/)
  assert.match(other.sub, /第 1 轮有 3 次调用/)
  assert.deepEqual(other.action, { kind: 'switch-turn', label: '查看第 1 轮', turn: 1 })
  assert.equal(JSON.stringify(other).includes('去预设'), false)

  // 多轮都有调用时取最近一轮；没有其它有调用的轮次时只陈述事实，不给动作
  const nearest = emptyRoundView({
    round: round({ turn: 3 }),
    plan,
    turns: [{ turn: 1, calls: 2 }, { turn: 2, calls: 5 }, { turn: 3, calls: 0 }],
    allHidden: false,
    presetLabels: ['代码检索']
  })
  assert.deepEqual(nearest.action, { kind: 'switch-turn', label: '查看第 2 轮', turn: 2 })
  const none = emptyRoundView({
    round: round(),
    plan,
    turns: [{ turn: 1, calls: 0 }, { turn: 2, calls: 0 }],
    allHidden: false,
    presetLabels: ['代码检索']
  })
  assert.equal(none.text, '第 2 轮没有工具调用')
  assert.equal(none.action, null)
  assert.match(none.sub, /预设已确认：代码检索/)

  // 进行中的空轮用「还没有」；会话还没有任何一轮时不说「第 N 轮」
  const running = emptyRoundView({
    round: round({ open: true }),
    plan,
    turns: [{ turn: 2, calls: 0, open: true }],
    allHidden: false,
    presetLabels: ['代码检索']
  })
  assert.equal(running.text, '第 2 轮还没有工具调用')
  const blank = emptyRoundView({ round: round({ turn: null }), plan, turns: [], allHidden: false, presetLabels: ['代码检索'] })
  assert.equal(blank.text, '还没有工具调用')
  assert.equal(blank.action, null)

  // 整轮都被预设隐藏：仍是查看全部，与预设是否存在无关
  const hidden = emptyRoundView({ round: round(), plan, turns: [], allHidden: true, presetLabels: ['代码检索'] })
  assert.equal(hidden.text, '这一轮的调用都被预设隐藏了')
  assert.deepEqual(hidden.action, { kind: 'reveal-all', label: '查看全部' })

  // 预设名多于 4 个时截断并报总数
  const many = emptyRoundView({ round: round({ turn: null }), plan, turns: [], allHidden: false, presetLabels: ['A', 'B', 'C', 'D', 'E'] })
  assert.match(many.sub, /预设已确认：A、B、C、D 等 5 个/)
})

test('record action bar shows used plugins and template action only', () => {
  const noop = () => {}
  const base = {
    used: [
      { plugin: 'dsh-database', label: '数据库', calls: 2 },
      { plugin: 'auto:other', label: 'other', calls: 1 },
    ],
    hasPlan: true,
    notice: null,
    busy: null,
    canSaveTemplate: true,
    onSaveTemplate: noop,
  }
  const html = render(h(CoverageBar, base))
  assert.match(html, /本轮用到：数据库 2 次、other 1 次/)
  assert.equal(html.includes('导出'), false)
  assert.equal(html.includes('未调用'), false)
  assert.equal(html.includes('方案外'), false)
  assert.match(html, /存为模板/)

  const noPlan = render(h(CoverageBar, { ...base, hasPlan: false, canSaveTemplate: false }))
  assert.match(noPlan, /未确认方案/)
  assert.equal(noPlan.includes('存为模板'), false)

  const noCalls = render(h(CoverageBar, { ...base, used: [] }))
  assert.match(noCalls, /本轮尚未调用工具/)

  const notice = render(h(CoverageBar, { ...base, notice: { text: '存为模板失败：名字重复', role: 'alert' } }))
  assert.match(notice, /role="alert"/)
  assert.match(notice, /存为模板失败：名字重复/)
  assert.equal(notice.includes('本轮用到'), false)
  assert.equal(/color:var\(--ws-state-error\)/.test(notice), false)

  const busy = render(h(CoverageBar, { ...base, busy: 'template' }))
  assert.match(busy, /disabled=""/)
  assert.match(busy, /保存中…/)
})
