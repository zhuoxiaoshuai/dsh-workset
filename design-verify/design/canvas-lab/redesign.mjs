/**
 * 画布方块改版（V4）出图：真实组件 + 真实宿主 CSS。
 * node --experimental-strip-types redesign.mjs single|grid|states|hover light|dark
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  CanvasBlock, CanvasDots, CanvasNote, CanvasViewport, PlaceholderBlock, ZoomControls
} from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-canvas.ts'
import { layoutBlocks, nextSlot } from 'file:///G:/ai/DSH/dsh-workset/src/client/plan-page.ts'
import { token, themeCss, themeVars } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts'

const scene = process.argv[2] ?? 'single'
const theme = process.argv[3] === 'dark' ? 'dark' : 'light'

const entry = (over = {}) => ({
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  category: 'database',
  order: 10,
  source: 'registered',
  tools: Array.from({ length: 15 }, (_, i) => `database_tool_${i}`),
  registered: true,
  available: true,
  ...over
})

const db = entry()
const api = entry({
  plugin: 'dsh-api-workbench', displayName: '接口调试', group: 'api', icon: 'plugin-api',
  tools: Array.from({ length: 12 }, (_, i) => `api_tool_${i}`)
})
const code = entry({
  plugin: 'dsh-code-search', displayName: '代码检索', group: 'code', icon: 'plugin-code-search',
  tools: ['code_search', 'code_grep', 'code_index']
})
const tool = entry({
  plugin: 'dsh-tool-search', displayName: '工具检索', group: 'tool', icon: 'plugin-tool-search',
  tools: ['tool_search', 'tool_help']
})
const off = entry({
  plugin: 'dsh-visualization', displayName: '可视化', group: 'tool', icon: 'plugin-diagram',
  tools: ['chart_render', 'chart_export'], available: false
})
const exec = entry({
  plugin: 'dsh-remote-exec', displayName: '远程执行', group: 'code', icon: 'plugin-remote-exec',
  tools: Array.from({ length: 9 }, (_, i) => `exec_tool_${i}`)
})
const diag = entry({
  plugin: 'dsh-diagram', displayName: '图表生成', group: 'tool', icon: 'plugin-diagram',
  tools: ['chart_render', 'chart_export', 'chart_theme', 'chart_data', 'chart_save', 'chart_share']
})

function panel(width, height, items, slot, opts = {}) {
  return h('div', { className: opts.className, style: { width, height, position: 'relative', display: 'flex' } },
    h(CanvasViewport, {
      blocks: items.map(item => ({ plugin: item.entry.plugin, x: item.x, y: item.y })),
      selectedPlugin: null, zoom: 1, panX: 0, panY: 0, dragOver: opts.dragOver ?? false,
      onZoom: () => {}, onPan: () => {}, onDrop: () => {}, onDragOverChange: () => {}
    },
      h(CanvasDots, { width: Math.max(width, 800), height, zoom: 1 }),
      ...items.map(item => h(CanvasBlock, {
        key: item.entry.plugin,
        entry: item.entry,
        x: item.x,
        y: item.y,
        selected: item.selected === true,
        state: item.state ?? 'normal',
        hintIneffective: item.hintIneffective === true,
        onSelect: () => {},
        onRemove: () => {}
      })),
      h(PlaceholderBlock, { ...slot, dragOver: opts.dragOver ?? false })
    ),
    h(CanvasNote, {}),
    h(ZoomControls, { zoom: 1, onZoom: () => {}, onFit: () => {} })
  )
}

function sceneOf(width, height, entries, opts = [], panelOpts = {}) {
  const positions = layoutBlocks(entries.length, width)
  const items = entries.map((entry, index) => ({ entry, ...positions[index], ...opts[index] }))
  return panel(width, height, items, nextSlot(entries.length, width), panelOpts)
}

const W = scene === 'final' ? 900 : 620
const H = scene === 'final' ? 420 : 340

let body
if (scene === 'final') {
  body = sceneOf(W, H, [db, api, code, exec, tool, diag], [{ selected: true }, {}, {}, {}, {}, {}])
} else if (scene === 'grid') {
  body = sceneOf(W, H, [db, api, code, tool, off],
    [{}, { selected: true }, {}, { state: 'plugin-unavailable' }, {}])
} else if (scene === 'states') {
  body = sceneOf(W, H, [db, api, off, tool],
    [{ selected: true }, { hintIneffective: true }, { state: 'plugin-unavailable' }, {}])
} else if (scene === 'hover') {
  body = sceneOf(W, H, [db, api], [{}, {}], { className: 'lab-hover' })
} else {
  body = sceneOf(W, H, [db], [{ selected: true }])
}

const pad = scene === 'final' ? 28 : 0

const markup = renderToStaticMarkup(h('div', { className: 'ws-root', style: themeVars(theme === 'dark') },
  h('div', { style: { width: W + pad * 2, padding: pad, boxSizing: 'border-box', background: token.surfacePage } },
    h('div', { style: { width: W } }, body))))

const { writeFileSync, readFileSync } = await import('node:fs')
const hostBase = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-base.css', 'utf8')
const hostPlatform = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-design-platform.css', 'utf8')
const hostFocus = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-focus.css', 'utf8')

/* 悬停态截图上没法真的移鼠标：用同一组声明打到 .lab-hover 上，只为了出图 */
const HOVER_FORCE =
  `.lab-hover .ws-block{box-shadow:inset 0 0 0 0.5px var(--ws-border-strong)}` +
  `.lab-hover .ws-block-item .ws-block-remove{opacity:1}`

const html = `<!doctype html><html style="color-scheme:${theme}"><head><meta charset="utf-8">
<style>${hostBase}</style>
<style>${hostPlatform}</style>
<style>${hostFocus}</style>
<style>body{margin:0;font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}</style>
<style>${themeCss}</style>
<style>${HOVER_FORCE}</style>
</head><body${theme === 'dark' ? ' data-ds-dark-theme' : ''}>${markup}</body></html>`

const out = `G:/ai/DSH/dsh-workset/design-verify/design/canvas-lab/v4-${scene}-${theme}.html`
writeFileSync(out, html, 'utf8')
console.log(out)