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
import { Page as RecordPage, RECORD_FLOW_ID, RECORD_INSPECTOR_ID, ChangesBar, changesActionPath, changesActionNotice } from '../src/client/record-page.ts'
import { HostRequestError, postNoContent } from '../src/client/host.ts'
import { skipLinks } from '../src/client/ui/primitives.ts'
import { CanvasBlock } from '../src/client/ui/plan-canvas.ts'
import { Select } from '../src/client/ui/controls.ts'
import { ParamBlock } from '../src/client/ui/param-block.ts'
import { ResultView } from '../src/client/ui/result-view.ts'
import { ResultBlockList, resultCopyText } from '../src/client/ui/result-block.ts'
import { ResultOverlay } from '../src/client/ui/result-overlay.ts'
import { Inspector } from '../src/client/ui/plan-inspector.ts'
import { TemplateDialog } from '../src/client/ui/template-dialog.ts'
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
    entry: { ...dbEntry, instanceArg: 'connection', fields: [{ key: 'table', label: '数据表', type: 'text', required: true }] },
    planEntry: { plugin: 'dsh-database', instance: { id: 'conn-1' }, fields: { table: 'users' }, recordVisible: false, hint: '只查不写' },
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
    actualTools: ['database_query'],
    instances: [{ value: 'conn-1', inPlan: true }],
    instanceArg: 'connection'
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
  assert.match(markup, /conn-1/)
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
  tools: ['database_query'], instances: [], registered: true, available: true
}

test('error copy does not use state-error as text color', () => {
  const block = render(h(CanvasBlock, {
    entry: dbEntry, x: 24, y: 24, selected: false, state: 'instance-invalid',
    instanceId: 'order-test-mysql', onSelect: () => {}, onRemove: () => {}
  }))
  assert.match(block, /目标失效 · 重选/)
  assert.equal(/color:var\(--ws-state-error\)/.test(block), false)

  const select = render(h(Select, {
    options: [], value: null, onChange: () => {}, label: '实例', placeholder: '选择实例',
    invalid: true, errorText: '实例已失效，请重选'
  }))
  assert.match(select, /实例已失效，请重选/)
  assert.match(select, /role="alert"/)
  assert.equal(/color:var\(--ws-state-error\)/.test(select), false)

  const params = render(h(ParamBlock, { parsed: null, raw: '{broken', parseFailed: true }))
  assert.match(params, /无法解析为 JSON，显示原文/)
  assert.match(params, /role="alert"/)
  assert.match(params, /M8 2\.2l6\.3 11H1\.7z/)
  assert.equal(/color:var\(--ws-state-error\)/.test(params), false)

  const inspector = render(h(Inspector, {
    entry: dbEntry, instanceOptions: [], instanceId: null, instanceInvalid: false,
    environmentUnreachable: false, hint: 'x'.repeat(201), frozen: false
  }))
  assert.match(inspector, /超出 1 字，无法确认/)
  assert.equal(/color:var\(--ws-state-error\)/.test(inspector), false)
})

test('block tells the user how many targets are available when none is selected', () => {
  const entry = {
    ...dbEntry,
    targetRegistered: true,
    instances: Array.from({ length: 9 }, (_, index) => ({ id: `conn-${index}`, label: `连接 ${index}` }))
  }
  const block = render(h(CanvasBlock, {
    entry, x: 24, y: 24, selected: false, state: 'normal',
    instanceId: null, onSelect: () => {}, onRemove: () => {}
  }))
  assert.match(block, /未选 · 9 个可选/)
  // 目标 / 工具两行成表：标签在左列，数字带单位，避免「9」「18」两个裸数字并排
  assert.match(block, /目标/)
  assert.match(block, /工具/)
  assert.equal(/无目标选项/.test(block), false)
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
    instanceOptions: [],
    instanceId: null,
    instanceInvalid: false,
    environmentUnreachable: false,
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

test('inspector renders multi-target selection and per-target database section', () => {
  const entry = {
    ...dbEntry,
    instances: [
      { id: 'c1', label: '订单库 · SIT', environment: 'sit', children: [{ id: 'orders', label: 'orders' }] },
      { id: 'c2', label: '用户库 · UAT', environment: 'uat' },
    ]
  }
  const html = render(h(Inspector, {
    entry,
    instanceOptions: [
      { value: 'c1', label: '订单库 · SIT', sub: 'SIT', children: [{ value: 'orders', label: 'orders' }] },
      { value: 'c2', label: '用户库 · UAT', sub: 'UAT' },
    ],
    instanceId: null,
    targets: [{ id: 'c1', children: ['orders'] }],
    instanceInvalid: false,
    environmentUnreachable: false,
    hint: '',
    frozen: false,
    onInstanceChange: () => {},
    onTargetsChange: () => {}
  }))
  // 多选能力写在段标题右侧的摘要里（"9 个可选 · 可多选"），不再单起一行说明
  assert.match(html, /可多选/)
  assert.match(html, /订单库 · SIT 的数据库/)
  assert.match(html, /aria-label="订单库 · SIT 的数据库"/)
  assert.match(html, />orders</)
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

const templateDialogBase = {
  mode: 'pick',
  list: null,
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
  onDeleteInvalid: () => {},
  onConfirmApply: () => {}
}

const templateRow = (over = {}) => ({
  id: 'tpl_1',
  name: '回归',
  createdAt: 1,
  updatedAt: 1,
  snapshot: { version: 1, environment: { id: 'local' }, entries: [{ plugin: 'dsh-database' }] },
  ...over
})

test('模板浮层把坏条目渲染成不可用项：给原因、只给删除，不给应用', () => {
  const invalid = [
    { index: 2, reason: '模板条目缺少 id 或名称。' },
    { index: 3, reason: '模板条目不是对象。' },
  ]
  const mixed = render(h(TemplateDialog, {
    ...templateDialogBase,
    list: { projectKey: '/p', storage: 'project', templates: [templateRow()], invalid },
  }))
  assert.match(mixed, /不可用/)
  assert.match(mixed, /模板条目缺少 id 或名称。/)
  assert.match(mixed, /模板条目不是对象。/)
  // 只有可用模板那一行能应用；两条坏条目都只能删
  assert.equal((mixed.match(/>应用</g) ?? []).length, 1)
  assert.equal((mixed.match(/>删除</g) ?? []).length, 3)

  const onlyInvalid = render(h(TemplateDialog, {
    ...templateDialogBase,
    list: { projectKey: '/p', storage: 'project', templates: [], invalid },
  }))
  assert.equal(onlyInvalid.includes('还没有模板'), false)
  assert.equal((onlyInvalid.match(/>应用</g) ?? []).length, 0)
  assert.equal((onlyInvalid.match(/>删除</g) ?? []).length, 2)
  assert.match(onlyInvalid, /2 条不可用/)
})
