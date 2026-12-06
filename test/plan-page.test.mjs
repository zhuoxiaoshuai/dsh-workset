/**
 * 预设页与目录自动发现的断言。
 *
 * 目录现在依赖 `ctx.tools.definitions()` 的前缀归组；正式注册出现后自动发现要让位。
 * 页面本身只做冒烟：能出三栏骨架、底栏说明书写对，不依赖活宿主。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { discoverGroups, mergeCatalog } from '../src/workset/discover.ts'
import { Page as PlanPage, planGridStyle, placeholderPosition, PLAN_CANVAS_ID, PLAN_INSPECTOR_ID } from '../src/client/plan-page.ts'
import { CanvasNote, PlaceholderBlock } from '../src/client/ui/plan-canvas.ts'
import { skipLinks } from '../src/client/ui/primitives.ts'

test('目录自动发现按命名空间归组，未知一律收进「其他工具」', () => {
  const groups = discoverGroups([
    'database_query', 'database_tables', 'remote_exec', 'workset_status',
    'api.status', 'request.get', 'env.list', 'team.spawn', 'page.claim'
  ])
  const byPlugin = new Map(groups.map(group => [group.plugin, group]))
  assert.deepEqual(byPlugin.get('dsh-database')?.tools, ['database_query', 'database_tables'])
  assert.equal(byPlugin.get('dsh-database')?.group, '数据')
  assert.equal(byPlugin.get('dsh-remote-exec')?.group, '代码与执行')
  assert.deepEqual(byPlugin.get('dsh-api-workbench')?.tools, ['api.status', 'request.get'])
  assert.deepEqual(byPlugin.get('dsh-remote-exec')?.tools, ['remote_exec', 'env.list'])
  assert.deepEqual(byPlugin.get('other')?.tools, ['team.spawn', 'page.claim'])
  assert.equal(byPlugin.has('workset'), false)
  assert.equal(groups.length, 4)
})

test('正式注册的插件压过自动发现', () => {
  const merged = mergeCatalog(
    [{ plugin: 'dsh-database', group: '数据', tools: ['database_query'] }],
    discoverGroups(['database_query', 'remote_exec'])
  )
  assert.deepEqual(merged.map(item => item.plugin), ['dsh-database', 'dsh-remote-exec'])
  assert.equal(merged[0]?.auto, undefined)
  assert.equal(merged[1]?.auto, true)
})

test('预设页出三栏骨架与底栏口径', () => {
  const markup = renderToStaticMarkup(h(PlanPage, {
    conversationId: 'session-1',
    tabId: 'plan',
    visible: true,
    signal: new AbortController().signal
  }))
  assert.match(markup, /工作集 · 预设/)
  assert.match(markup, /目标环境/)
  assert.match(markup, /本机/)
  assert.match(markup, /确认并开始/)
  assert.equal(renderToStaticMarkup(h(CanvasNote, {})).includes('位置不参与执行'), true)
})

test('plan page grid declares 20px column gap and 24px body padding', () => {
  const threeCol = renderToStaticMarkup(h('div', { style: planGridStyle(false, true) }))
  assert.match(threeCol, /gap:20px/)
  assert.match(threeCol, /grid-template-columns:215px minmax\(0, 1fr\) 357px/)
  assert.match(threeCol, /padding:0 24px 24px/)

  const tablet = renderToStaticMarkup(h('div', { style: planGridStyle(false, false) }))
  assert.match(tablet, /gap:20px/)
  assert.match(tablet, /grid-template-columns:215px minmax\(0, 1fr\)/)

  const mobile = renderToStaticMarkup(h('div', { style: planGridStyle(true, false) }))
  assert.equal(mobile.includes('gap:'), false)
})

test('plan page exposes skip links to canvas and inspector', () => {
  const defs = [
    { href: `#${PLAN_CANVAS_ID}`, label: '跳到画布' },
    { href: `#${PLAN_INSPECTOR_ID}`, label: '跳到检查器' }
  ]
  assert.equal(skipLinks(false, defs).length, 0)
  const links = skipLinks(true, defs)
  assert.equal(links.length, 2)
  assert.equal(links[0].href.slice(1), PLAN_CANVAS_ID)
  assert.equal(links[1].href.slice(1), PLAN_INSPECTOR_ID)
  assert.equal(links[0].label, '跳到画布')
  assert.equal(links[1].label, '跳到检查器')

  const skeleton = renderToStaticMarkup(h(PlanPage, {
    conversationId: 'session-1',
    tabId: 'plan',
    visible: true,
    signal: new AbortController().signal
  }))
  assert.equal(skeleton.includes('ws-skip-link'), false)
  assert.equal(skeleton.includes('跳到画布'), false)
  assert.equal(skeleton.includes('跳到检查器'), false)
})

test('placeholder block renders even when draft is non-empty', () => {
  const pos = placeholderPosition(1, [{ x: 24, y: 24 }])
  const markup = renderToStaticMarkup(h(PlaceholderBlock, { x: pos.x, y: pos.y, dragOver: false }))
  assert.match(markup, /拖入插件/)
  assert.equal((markup.match(/拖入插件/g) ?? []).length, 1)
  assert.equal(pos.x, 24)
  assert.equal(pos.y, 136)
  assert.deepEqual(placeholderPosition(0, []), { x: 24, y: 24 })
})
