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
import { Page as PlanPage, planGridStyle, layoutBlocks, nextSlot, placeholderPosition, PLAN_CANVAS_ID, PLAN_INSPECTOR_ID, PlanCommitBar } from '../src/client/plan-page.ts'
import { toCatalogEntry, groupCatalogByCategory, catalogCategory } from '../src/client/catalog.ts'
import { CanvasNote, CatalogRow, PlaceholderBlock } from '../src/client/ui/plan-canvas.ts'
import { CatalogPanel } from '../src/client/ui/catalog-panel.ts'
import { skipLinks } from '../src/client/ui/primitives.ts'

test('目录自动发现按命名空间归组，不再硬编码插件映射', () => {
  const groups = discoverGroups([
    'database_query', 'database_tables', 'remote_exec', 'workset_status',
    'api.status', 'request.get', 'env.list', 'catalog_search', 'history_list',
    'docker_list_containers', 'team.spawn'
  ])
  const byPlugin = new Map(groups.map(group => [group.plugin, group]))
  assert.deepEqual(byPlugin.get('auto:database')?.tools, ['database_query', 'database_tables'])
  assert.equal(byPlugin.get('auto:database')?.group, '自动发现')
  // 命名空间标签不带「工具」后缀：行内已经有「N 个工具」，拼接会读成「load 工具 1 个工具」
  assert.equal(byPlugin.get('auto:database')?.label, 'database')
  assert.deepEqual(byPlugin.get('auto:remote')?.tools, ['remote_exec'])
  assert.deepEqual(byPlugin.get('auto:api')?.tools, ['api.status'])
  assert.deepEqual(byPlugin.get('auto:request')?.tools, ['request.get'])
  assert.deepEqual(byPlugin.get('auto:env')?.tools, ['env.list'])
  assert.deepEqual(byPlugin.get('auto:catalog')?.tools, ['catalog_search'])
  assert.deepEqual(byPlugin.get('auto:docker')?.tools, ['docker_list_containers'])
  assert.deepEqual(byPlugin.get('auto:team')?.tools, ['team.spawn'])
  assert.equal(byPlugin.has('workset'), false)
  assert.equal(groups.length, 9)
})

test('正式注册的插件压过自动发现', () => {
  const merged = mergeCatalog(
    [{ plugin: 'dsh-database', group: '数据', tools: ['database_query'] }],
    discoverGroups(['database_query', 'remote_exec'])
  )
  assert.deepEqual(merged.map(item => item.plugin), ['dsh-database', 'auto:remote'])
  assert.equal(merged[0]?.auto, undefined)
  assert.equal(merged[1]?.auto, true)
  assert.equal(merged[0]?.source, 'registered')
  assert.equal(merged[1]?.source, 'auto')
  assert.equal(merged[1]?.category, '自动发现')
  assert.equal(merged[1]?.order, 1000)
})

test('注册分类进入目录并按 category/order 归组', () => {  const entries = [
    toCatalogEntry({
      plugin: 'dsh-database', group: '数据', label: '数据库', category: '数据', order: 10,
      tools: ['database_query'], instances: [], auto: false
    }),
    toCatalogEntry({
      plugin: 'dsh-api-workbench', group: '接口', label: '接口调试', category: '接口', order: 20,
      tools: ['request_get'], instances: [], auto: false
    }),
    toCatalogEntry({
      plugin: 'auto:catalog', group: '接口', label: 'catalog 工具', category: '自动发现', order: 1000,
      tools: ['catalog_search'], instances: [], auto: true
    })
  ]
  assert.equal(entries[0]?.source, 'registered')
  assert.equal(entries[1]?.category, '接口')
  assert.equal(entries[2]?.source, 'auto')
  const groups = groupCatalogByCategory(entries.filter(entry => entry.source === 'registered'))
  assert.deepEqual(groups.map(group => group.category), ['数据', '接口'])
  assert.deepEqual(groups.map(group => group.entries.map(entry => entry.plugin)), [
    ['dsh-database'],
    ['dsh-api-workbench']
  ])
})

test('开发键名分类显示为分组中文名，中文分类原样保留', () => {
  assert.equal(catalogCategory('database', 'data'), '数据')
  assert.equal(catalogCategory(undefined, 'api'), '接口')
  assert.equal(catalogCategory('', 'code'), '代码与执行')
  assert.equal(catalogCategory('接口调试', 'api'), '接口调试')
})

const panelEntry = (over = {}) => toCatalogEntry({
  plugin: 'dsh-database', group: '数据', label: '数据库', category: 'database', order: 10,
  tools: ['database_query', 'database_tables'], instances: [{ id: 'db-1', label: '库 1' }], auto: false,
  ...over
})

test('自动发现默认折叠；搜索或没有已接入插件时展开', () => {
  const auto = [panelEntry({
    plugin: 'auto:load', group: '自动发现', label: 'load', category: '自动发现', order: 1000,
    tools: ['load_skill'], instances: [], auto: true
  })]
  const base = { joined: new Set(), preview: null, mobile: false, onRow: () => {}, onQuery: () => {} }
  const markup = over => renderToStaticMarkup(h(CatalogPanel, {
    ...base, query: '', registered: groupCatalogByCategory([panelEntry()]), auto, ...over
  }))

  const folded = markup({})
  assert.match(folded, /aria-expanded="false"/)
  assert.equal((folded.match(/display:none/g) ?? []).length, 1)
  // 命名空间直接作行标题，不再拼「工具」
  assert.equal(folded.includes('load 工具'), false)

  const searched = markup({ query: 'load' })
  assert.match(searched, /aria-expanded="true"/)

  const onlyAuto = markup({ registered: [] })
  assert.match(onlyAuto, /aria-expanded="true"/)
})

test('自动发现项不伪装成已注册：未接入行保留焦点和 aria-disabled', () => {
  const auto = panelEntry({
    plugin: 'auto:load', group: '自动发现', label: 'load', category: '自动发现',
    tools: ['load_skill'], instances: [], auto: true
  })
  assert.equal(auto.registered, false)
  const markup = renderToStaticMarkup(h(CatalogRow, {
    entry: auto, joined: false, previewing: false, mobile: false, onToggle: () => {}
  }))
  assert.match(markup, /aria-disabled="true"/)
  assert.match(markup, /tabindex="0"/)
  assert.equal(markup.includes('tabindex="-1"'), false)
  assert.match(markup, /未接入/)
})

test('目录只有面板一道描边；分类签只在分类内有两个以上插件时出现', () => {
  const render = registered => renderToStaticMarkup(h(CatalogPanel, {
    query: '', onQuery: () => {}, auto: [], joined: new Set(), preview: null, mobile: false, onRow: () => {},
    registered: groupCatalogByCategory(registered)
  }))

  const one = render([panelEntry()])
  assert.match(one, /插件目录/)
  // 面板 0.5px 描边是全栏唯一一道：目录行不再各自套盒子
  assert.equal((one.match(/border:0\.5px solid/g) ?? []).length, 1)
  // 单插件分类的标题会和插件名重复，因此不画分类签
  assert.equal(one.includes('aria-level="3"'), false)
  assert.match(one, /已接入插件/)

  const many = render([
    panelEntry(),
    panelEntry({ plugin: 'dsh-visualization', group: '数据', label: '可视化', category: '数据', order: 60, tools: ['chart_render'] })
  ])
  assert.match(many, /aria-level="3"/)
  assert.match(many, /数据/)
})

test('搜索无结果时给空状态，不渲染空的分组标题', () => {
  const markup = renderToStaticMarkup(h(CatalogPanel, {
    query: 'zzz', onQuery: () => {}, registered: [], auto: [],
    joined: new Set(), preview: null, mobile: false, onRow: () => {}
  }))
  assert.match(markup, /没有匹配的插件/)
  assert.equal(markup.includes('已接入插件'), false)
  assert.equal(markup.includes('自动发现工具'), false)
})

test('预设页出三栏骨架与页头口径', () => {
  const markup = renderToStaticMarkup(h(PlanPage, {
    conversationId: 'session-1',
    tabId: 'plan',
    visible: true,
    signal: new AbortController().signal
  }))
  assert.match(markup, /工作集/)
  assert.match(markup, /执行记录/)
  assert.match(markup, /预设/)
  assert.match(markup, /执行环境/)
  assert.match(markup, /本机/)
  assert.match(markup, /确认并开始/)
})

test('预设页浮层形态：带返回对话、不带页签切换、不给宿主页签全高约定', () => {
  const markup = renderToStaticMarkup(h(PlanPage, {
    conversationId: 'session-1',
    tabId: 'plan',
    visible: true,
    signal: new AbortController().signal,
    onClose: () => {},
  }))
  assert.match(markup, /返回对话/)
  assert.equal(markup.includes('role="tablist"'), false)
  assert.equal(markup.includes('data-conversation-composer-overlay'), false)
  // 只有一个环境时给只读胶囊，不再渲染禁用下拉
  assert.match(markup, /本机（默认）/)
  assert.match(markup, /执行环境/)
  assert.equal(markup.includes('<select'), false)
})

test('预设页状态与提交动作合并进同一个页头，页面上不再有底栏', () => {
  const markup = renderToStaticMarkup(h(PlanPage, {
    conversationId: 'session-1',
    tabId: 'plan',
    visible: true,
    signal: new AbortController().signal
  }))
  assert.equal(markup.includes('<footer'), false)
  const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'))
  // 状态、撤销、主按钮都在 header 内，且 header 只有一处
  assert.equal((markup.match(/<header/g) ?? []).length, 1)
  assert.match(header, /未确认/)
  assert.match(header, /撤销/)
  assert.match(header, /确认并开始/)
  // 第一行的视图切换仍可被识别为页签组
  assert.match(header, /role="tablist"/)
  assert.match(header, /aria-selected="true"/)
})

test('提交带按方案状态切换芯片与主按钮，已确认时主按钮退成状态', () => {
  const base = {
    mobile: false,
    notice: null,
    noticeRole: 'status',
    stats: '3 个插件 · 12 个工具',
    empty: false,
    undoable: false,
    saving: false,
    onUndo: () => {},
    onReset: () => {},
    onConfirm: () => {}
  }
  const draft = renderToStaticMarkup(h(PlanCommitBar, { ...base, state: 'draft' }))
  assert.match(draft, /未确认/)
  assert.match(draft, /3 个插件 · 12 个工具/)
  assert.match(draft, /确认并开始/)
  assert.doesNotMatch(draft, /放弃修订/)

  const revising = renderToStaticMarkup(h(PlanCommitBar, { ...base, state: 'revising', undoable: true }))
  assert.match(revising, /修订未保存/)
  assert.match(revising, /保存修订/)
  assert.match(revising, /放弃修订/)

  const confirmed = renderToStaticMarkup(h(PlanCommitBar, { ...base, state: 'confirmed' }))
  assert.match(confirmed, /已确认/)
  assert.match(confirmed, /工具描述与提示已生效/)
  assert.doesNotMatch(confirmed, /归档方案/)
  // 已确认态的主按钮是状态位：带勾图标、禁用
  const primary = confirmed.slice(confirmed.lastIndexOf('<button'))
  assert.match(primary, /disabled=""/)
  assert.match(primary, /<svg/)

  // 归档入口只在已确认且可归档时出现；草稿/修订中不渲染
  const archivable = renderToStaticMarkup(h(PlanCommitBar, { ...base, state: 'confirmed', canRetire: true, onRetire: () => {} }))
  assert.match(archivable, /归档方案/)
  assert.doesNotMatch(draft, /归档方案/)
  assert.doesNotMatch(revising, /归档方案/)
})

test('canvas note collapses to a focusable ? and keeps the hint as its accessible name', () => {
  const markup = renderToStaticMarkup(h(CanvasNote, {}))
  assert.match(markup, /aria-label="位置不参与执行"/)
  assert.match(markup, /role="note"/)
  assert.doesNotMatch(markup, />位置不参与执行</)
})

test('plan page grid declares 20px column gap and body padding', () => {
  const threeCol = renderToStaticMarkup(h('div', { style: planGridStyle(false, true) }))
  assert.match(threeCol, /gap:20px/)
  assert.match(threeCol, /grid-template-columns:215px minmax\(0, 1fr\) 357px/)
  assert.match(threeCol, /padding:16px 24px 24px/)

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
  const pos = placeholderPosition(1, 349)
  const markup = renderToStaticMarkup(h(PlaceholderBlock, { x: pos.x, y: pos.y, dragOver: false }))
  assert.match(markup, /拖入插件/)
  assert.equal((markup.match(/拖入插件/g) ?? []).length, 1)
  // 349 宽只有一列：第二格落到下一行行首
  assert.equal(pos.x, 24)
  assert.equal(pos.y, 136)
  assert.deepEqual(placeholderPosition(0, 620), { x: 24, y: 24 })
})

test('canvas grid starts at the top-left and the placeholder takes the next cell', () => {
  // 620 宽可放 3 列：方块不再按行居中，占位块接在末块右侧
  assert.deepEqual(layoutBlocks(2, 620), [{ x: 24, y: 24 }, { x: 208, y: 24 }])
  assert.deepEqual(nextSlot(1, 620), { x: 208, y: 24 })
  assert.deepEqual(nextSlot(2, 620), { x: 392, y: 24 })
  // 满行后换到下一行行首
  assert.deepEqual(nextSlot(3, 620), { x: 24, y: 136 })
  // 窄画布单列：始终在行首，往下排
  assert.deepEqual(layoutBlocks(2, 349), [{ x: 24, y: 24 }, { x: 24, y: 136 }])
  assert.deepEqual(nextSlot(1, 349), { x: 24, y: 136 })
})
