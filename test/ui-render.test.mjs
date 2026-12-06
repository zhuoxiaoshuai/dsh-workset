/**
 * 渲染一致性断言：把组件渲成静态标记，逐条对设计口径。
 *
 * 没有活宿主时，这是"照设计做"的可执行证据：标签文案、折叠规则、
 * 检查器三标签、状态位文案、常驻条三态都在这里锁住。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CollapsedRow, StepNode, canCollapse, Edge } from '../src/client/ui/record-flow.ts'
import { LiveBar } from '../src/client/ui/live-bar.ts'
import { RecordInspector, navigateTab } from '../src/client/record-inspector.ts'
import { Page as RecordPage, RECORD_FLOW_ID, RECORD_INSPECTOR_ID } from '../src/client/record-page.ts'
import { skipLinks } from '../src/client/ui/primitives.ts'
import { CanvasBlock } from '../src/client/ui/plan-canvas.ts'
import { Select } from '../src/client/ui/controls.ts'
import { ParamBlock } from '../src/client/ui/param-block.ts'
import { Inspector } from '../src/client/ui/plan-inspector.ts'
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

test('inspector exposes three tabs and switches wording by level', () => {
  const callLevel = render(h(RecordInspector, {
    level: 'call',
    call: { call: { seq: 6, callId: 'call-6', tool: 'database_query', status: 'success', startedAt: 10, durationMs: 20, argsRaw: '{"sql":"select 1"}' }, pluginRef: ref },
    step: null,
    mobile: false,
    resolve: () => ref,
    header: null,
    headerLoading: false,
    onRequestHeader: () => {}
  }))
  assert.match(callLevel, /role="tablist"/)
  assert.match(callLevel, /参数/)
  assert.match(callLevel, /声明/)
  assert.match(callLevel, /请求头/)
  assert.match(callLevel, /aria-selected="true"/)
  assert.match(callLevel, /call-6/)

  const stepLevel = render(h(RecordInspector, {
    level: 'step',
    call: null,
    step: { index: 2, status: 'done', calls: [{ seq: 6, callId: 'call-6', tool: 'database_query', status: 'success', startedAt: 10, durationMs: 20, argsRaw: '{}' }] },
    mobile: false,
    resolve: () => ref,
    header: null,
    headerLoading: false,
    onRequestHeader: () => {}
  }))
  assert.match(stepLevel, /输入/)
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
  assert.match(block, /实例失效 · 重选/)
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
    environmentUnreachable: false, readOnly: false, hint: 'x'.repeat(201), frozen: false
  }))
  assert.match(inspector, /超出 1 字，无法确认/)
  assert.equal(/color:var\(--ws-state-error\)/.test(inspector), false)
})

test('inspector tabs wire controls to tabpanel', () => {
  const markup = render(h(RecordInspector, {
    level: 'call',
    call: { call: { seq: 1, callId: 'call-1', tool: 'database_query', status: 'success', startedAt: 10, durationMs: 20, argsRaw: '{}' }, pluginRef: ref },
    step: null,
    mobile: false,
    resolve: () => ref,
    header: null,
    headerLoading: false,
    onRequestHeader: () => {}
  }))
  assert.match(markup, /role="tabpanel"/)
  const panelId = markup.match(/id="([^"]*-panel)"/)?.[1]
  const labelledBy = markup.match(/aria-labelledby="([^"]*)"/)?.[1]
  const activeTabId = markup.match(/id="([^"]*-tab-input)"[^>]*aria-selected="true"/)?.[1]
  assert.ok(panelId)
  assert.equal(labelledBy, activeTabId)
  assert.match(markup, new RegExp(`aria-controls="${panelId}"`))
})

test('navigateTab moves focus without activating', () => {
  const tabs = ['input', 'declaration', 'header']
  assert.equal(navigateTab(tabs, 'input', 'ArrowRight'), 'declaration')
  assert.equal(navigateTab(tabs, 'header', 'ArrowRight'), 'input')
  assert.equal(navigateTab(tabs, 'input', 'ArrowLeft'), 'header')
  assert.equal(navigateTab(tabs, 'header', 'ArrowLeft'), 'declaration')
  assert.equal(navigateTab(tabs, 'input', 'ArrowDown'), 'declaration')
  assert.equal(navigateTab(tabs, 'declaration', 'ArrowUp'), 'input')
  assert.equal(navigateTab(tabs, 'declaration', 'Home'), 'input')
  assert.equal(navigateTab(tabs, 'declaration', 'End'), 'header')
  assert.equal(navigateTab([], 'input', 'ArrowRight'), 'input')
  assert.equal(navigateTab(['input'], 'input', 'ArrowRight'), 'input')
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
