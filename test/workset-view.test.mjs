import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { requestWorksetOpen, returnToConversation, worksetNavigationFor, WORKSET_LABEL, WorksetView } from '../src/client/workset-view.ts'
import { WorksetBlankEntry } from '../src/client/ui/workset-blank-entry.ts'

test('requestWorksetOpen records destination and clicks the workset tab', () => {
  const clicked = []
  const buttons = [
    { textContent: '对话', click() { clicked.push('对话') } },
    { textContent: WORKSET_LABEL, click() { clicked.push(WORKSET_LABEL) } },
  ]
  const previous = globalThis.document
  globalThis.document = {
    querySelector(selector) {
      return selector === '[data-conversation-tabs]' ? { querySelectorAll: () => buttons } : null
    }
  }
  try {
    assert.equal(worksetNavigationFor('sess-view-1'), undefined)
    assert.equal(requestWorksetOpen('sess-view-1', 'confirm'), true)
    assert.deepEqual(clicked, [WORKSET_LABEL])
    assert.deepEqual(worksetNavigationFor('sess-view-1'), { params: { destination: 'confirm' }, revision: 1 })
    // 只读：再读一次仍在（StrictMode 会重复调用初始化器）
    assert.deepEqual(worksetNavigationFor('sess-view-1'), { params: { destination: 'confirm' }, revision: 1 })
    assert.equal(worksetNavigationFor('sess-view-other'), undefined)
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})

test('requestWorksetOpen keeps the destination when the tab strip is unavailable', () => {
  const previous = globalThis.document
  delete globalThis.document
  try {
    assert.equal(requestWorksetOpen('sess-view-2', 'results'), false)
    assert.deepEqual(worksetNavigationFor('sess-view-2'), { params: { destination: 'results' }, revision: 1 })
  } finally {
    if (previous !== undefined) globalThis.document = previous
  }
})

test('requestWorksetOpen opens the more-views menu when the tab is folded into it', () => {
  const clicked = []
  let menuItems = []
  const more = {
    click() {
      clicked.push('more')
      menuItems = [{ textContent: WORKSET_LABEL, click() { clicked.push(WORKSET_LABEL) } }]
    }
  }
  const strip = {
    querySelectorAll: () => [
      { textContent: '对话', click() { clicked.push('对话') } },
      { textContent: '轨迹', click() { clicked.push('轨迹') } },
    ],
    parentElement: { querySelector: (selector) => (selector === 'button[aria-haspopup="menu"]' ? more : null) },
  }
  const previous = globalThis.document
  globalThis.document = {
    querySelector(selector) {
      return selector === '[data-conversation-tabs]' ? strip : null
    },
    querySelectorAll(selector) {
      return selector === '[role="menu"] [role="menuitem"]' ? menuItems : []
    }
  }
  try {
    assert.equal(requestWorksetOpen('sess-view-fold', 'records'), true)
    assert.deepEqual(clicked, ['more', WORKSET_LABEL])
    assert.deepEqual(worksetNavigationFor('sess-view-fold'), { params: { destination: 'records' }, revision: 1 })
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})

test('WorksetView mounts the workbench page shell from the slot sessionId', () => {
  const html = renderToStaticMarkup(h(WorksetView, { sessionId: 'sess-view-3' }))
  assert.match(html, /class="ws-root"/)
})

test('WorksetBlankEntry renders a compact hero entry only with a session', () => {
  const html = renderToStaticMarkup(h(WorksetBlankEntry, { sessionId: 'sess-blank-1' }))
  assert.match(html, /class="ws-hero-entry"/)
  assert.match(html, /工作集/)
  assert.match(html, /aria-label="打开工作集预设"/)
  assert.equal(html.includes('role="dialog"'), false)
  assert.equal(renderToStaticMarkup(h(WorksetBlankEntry, {})), '')
})

test('requestWorksetOpen carries focusPlugin and fromOffer, and returnToConversation clicks the 对话 tab', () => {
  const clicked = []
  const buttons = [
    { textContent: '对话', click() { clicked.push('对话') } },
    { textContent: WORKSET_LABEL, click() { clicked.push(WORKSET_LABEL) } },
  ]
  const previous = globalThis.document
  globalThis.document = {
    querySelector(selector) {
      return selector === '[data-conversation-tabs]' ? { querySelectorAll: () => buttons } : null
    }
  }
  try {
    assert.equal(requestWorksetOpen('sess-view-4', 'confirm', { focusPlugin: 'dsh-db', fromOffer: true }), true)
    assert.deepEqual(worksetNavigationFor('sess-view-4'), {
      params: { destination: 'confirm', focusPlugin: 'dsh-db', fromOffer: true },
      revision: 1,
    })
    assert.equal(returnToConversation(), true)
    assert.deepEqual(clicked, [WORKSET_LABEL, '对话'])
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})