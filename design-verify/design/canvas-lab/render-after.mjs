/**
 * 画布改版后渲染（真实组件）：
 * node --experimental-strip-types render-after.mjs light|dark|states|narrow
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  CanvasBlock, CanvasDots, CanvasNote, CanvasViewport, PlaceholderBlock, ZoomControls
} from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-canvas.ts'
import { layoutBlocks, nextSlot } from 'file:///G:/ai/DSH/dsh-workset/src/client/plan-page.ts'
import { token, themeCss, themeVars } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts'

const mode = process.argv[2] ?? 'light'
const theme = mode === 'dark' ? 'dark' : 'light'

const entry = (over = {}) => ({
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  category: 'database',
  order: 10,
  source: 'registered',
  tools: Array.from({ length: 18 }, (_, i) => `database_tool_${i}`),
  instances: Array.from({ length: 9 }, (_, i) => ({ id: `db-${i}`, label: `连接 ${i}` })),
  registered: true,
  targetRegistered: true,
  available: true,
  ...over
})

const db = entry()
const api = entry({
  plugin: 'dsh-api-workbench', displayName: '接口调试', group: 'api', icon: 'plugin-api',
  tools: Array.from({ length: 12 }, (_, i) => `api_tool_${i}`),
  instances: [{ id: 'c1', label: '订单库 · SIT' }, { id: 'c2', label: '用户库 · UAT' }]
})
const code = entry({
  plugin: 'dsh-code-search', displayName: '代码检索', group: 'code', icon: 'plugin-code-search',
  tools: ['code_search', 'code_grep', 'code_index'], instances: [], targetRegistered: false
})
const tool = entry({
  plugin: 'dsh-tool-search', displayName: '工具检索', group: 'tool', icon: 'plugin-tool-search',
  tools: ['tool_search', 'tool_help'], instances: []
})
const off = entry({
  plugin: 'dsh-visualization', displayName: '可视化', group: 'tool', icon: 'plugin-diagram',
  tools: ['chart_render', 'chart_export'], instances: [], available: false
})
const other = entry({
  plugin: 'other', displayName: '未归类工具', group: 'tool', icon: 'plugin-tool-search',
  tools: ['misc_a', 'misc_b'], instances: [], targetRegistered: false
})

function panel(width, height, items, slot, selected = null) {
  return h('div', { style: { width, height, position: 'relative', display: 'flex' } },
    h(CanvasViewport, {
      blocks: items.map(item => ({ plugin: item.entry.plugin, x: item.x, y: item.y })),
      selectedPlugin: selected, zoom: 1, panX: 0, panY: 0, dragOver: false,
      onZoom: () => {}, onPan: () => {}, onDrop: () => {}, onDragOverChange: () => {}
    },
      h(CanvasDots, { width: Math.max(width, 800), height: height, zoom: 1 }),
      ...items.map(item => h(CanvasBlock, {
        key: item.entry.plugin,
        entry: item.entry,
        x: item.x,
        y: item.y,
        selected: item.selected ?? false,
        state: item.state ?? 'normal',
        instanceId: item.instanceId ?? null,
        onSelect: () => {}, onRemove: () => {}
      })),
      h(PlaceholderBlock, { ...slot, dragOver: false })
    ),
    h(CanvasNote, {}),
    h(ZoomControls, { zoom: 1, onZoom: () => {}, onFit: () => {} })
  )
}

function scene(width, entries, opts = []) {
  const positions = layoutBlocks(entries.length, width)
  const items = entries.map((entry, index) => ({ entry, ...positions[index], ...opts[index] }))
  return panel(width, 380, items, nextSlot(entries.length, width))
}

// 图注只是实验台的旁白，不属于产品；出图时不画，避免把「说明」当成 UI 的一部分
const section = (_label, _note, content) => h('section', { style: { marginBottom: 24 } }, content)

let body
if (mode === 'states') {
  const entries = [db, api, code, off, tool, other]
  const opts = [
    { selected: true },
    { selected: true, instanceId: '订单库 · SIT' },
    { state: 'instance-invalid', instanceId: null },
    { state: 'plugin-unavailable' },
    {},
    {}
  ]
  const positions = layoutBlocks(entries.length, 620)
  const items = entries.map((entry, index) => ({ entry, ...positions[index], ...opts[index] }))
  body = h('div', {},
    section('画布方块 · 六种状态', '未选 / 已选 / 失效 / 不可用 / 无目标 / 未归类', panel(620, 380, items, nextSlot(entries.length, 620)))
  )
} else if (mode === 'narrow' || mode === 'narrow611' || mode === 'match') {
  const canvasWidth = mode === 'match' ? 306 : 349
  const canvasHeight = mode === 'narrow611' ? 611 : mode === 'match' ? 580 : 380
  const positions = layoutBlocks(1, canvasWidth)
  body = h('div', {},
    section(`画布 · ${canvasWidth} 宽（截图条件）`, '方块与占位块同一列，占位块落在下一行',
      panel(canvasWidth, canvasHeight, [{ entry: db, ...positions[0], selected: true }], nextSlot(1, canvasWidth)))
  )
} else {
  body = h('div', {},
    section('画布 · 620 宽 · 1 个方块', '占位块接在右邻格', scene(620, [db], [{ selected: true }])
    ),
    section('画布 · 620 宽 · 3 个方块', '满行后占位块换到下一行行首', scene(620,
      [db, api, code],
      [{}, { selected: true, instanceId: '订单库 · SIT' }, { state: 'instance-invalid' }]))
    )
}

const markup = renderToStaticMarkup(h('div', { className: 'ws-root', style: themeVars(theme === 'dark') },
  h('div', { style: { padding: 24, background: token.surfacePage, boxSizing: 'border-box', minHeight: '100vh' } }, body)))

const { writeFileSync, readFileSync } = await import('node:fs')
const hostBase = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-base.css', 'utf8')
const hostPlatform = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-design-platform.css', 'utf8')
const hostFocus = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-focus.css', 'utf8')

const html = `<!doctype html><html style="color-scheme:${theme}"><head><meta charset="utf-8">
<style>${hostBase}</style>
<style>${hostPlatform}</style>
<style>${hostFocus}</style>
<style>body{margin:0;font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}</style>
<style>${themeCss}</style>
</head><body${theme === 'dark' ? ' data-ds-dark-theme' : ''}>${markup}</body></html>`

const suffix = mode === 'states' ? 'states' : mode === 'narrow' ? 'narrow' : mode === 'narrow611' ? 'narrow611' : mode === 'match' ? 'match' : theme
const out = `G:/ai/DSH/dsh-workset/design-verify/design/canvas-lab/after-${suffix}.html`
writeFileSync(out, html, 'utf8')
console.log(out)
