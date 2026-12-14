/**
 * 画布重设计实验台：真实宿主 CSS + 真实 token，现状与候选变体并排。
 * node --experimental-strip-types render-canvas-lab.mjs before|variants light|dark
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  CanvasBlock, CanvasDots, CanvasNote, CanvasViewport, PlaceholderBlock, ZoomControls
} from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-canvas.ts'
import { Text, Tooltip } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/controls.ts'
import { Icon, ellipsisStyle, transitionStyle } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/primitives.ts'
import { METRICS } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/metrics.ts'
import { groupColor, token, themeCss, themeVars } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts'

const kind = process.argv[2] ?? 'before'
const theme = process.argv[3] === 'dark' ? 'dark' : 'light'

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

/* ---------- 现状布局（与 plan-page.ts 同式） ---------- */
const BLOCK_GAP_X = 24
const BLOCK_GAP_Y = 16
const CANVAS_PAD = 24

function layoutCurrent(count, canvasWidth) {
  const usable = Math.max(METRICS.blockWidth, canvasWidth - CANVAS_PAD * 2)
  const perRow = Math.max(1, Math.floor((usable + BLOCK_GAP_X) / (METRICS.blockWidth + BLOCK_GAP_X)))
  const width = perRow * METRICS.blockWidth + (perRow - 1) * BLOCK_GAP_X
  const startX = CANVAS_PAD + Math.max(0, (usable - width) / 2)
  return Array.from({ length: count }, (_, index) => ({
    x: Math.round(startX + (index % perRow) * (METRICS.blockWidth + BLOCK_GAP_X)),
    y: CANVAS_PAD + Math.floor(index / perRow) * (METRICS.blockHeight + BLOCK_GAP_Y)
  }))
}

function placeholderCurrent(count, positions) {
  if (count === 0) return { x: 24, y: 24 }
  const last = positions[positions.length - 1]
  if (last === undefined) return { x: 24, y: 24 }
  return { x: 24, y: last.y + METRICS.blockHeight + BLOCK_GAP_Y }
}

/* ---------- 候选 V2：标签 + 值 ---------- */
function Row(props) {
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0, height: 16 } },
    h('span', { style: { width: 24, flex: 'none', fontSize: 12, lineHeight: '16px', color: token.textSecondary } }, props.label),
    h('span', { style: { ...ellipsisStyle, flex: 1, fontSize: 12, lineHeight: '16px', color: props.tone === 'secondary' ? token.textSecondary : token.textPrimary, fontWeight: props.weight ?? 400 } }, props.value)
  )
}

function rowsOf(e, state, instanceId) {
  const invalid = state === 'instance-invalid'
  const unavailable = state === 'plugin-unavailable'
  const hasList = e.targetRegistered !== false && e.instances.length > 0
  const missing = e.targetRegistered === false && e.plugin !== 'other'
  if (unavailable) {
    return [{ label: '状态', value: '插件不可用', weight: 500 }, { label: '工具', value: '—', tone: 'secondary' }]
  }
  const target = invalid
    ? { label: '状态', value: '目标失效 · 重选', weight: 500 }
    : instanceId !== null
      ? { label: '目标', value: instanceId }
      : missing
        ? { label: '目标', value: e.plugin === 'other' ? '未归类' : '未接入清单', tone: 'secondary' }
        : hasList
          ? { label: '目标', value: `未选 · ${e.instances.length} 个可选`, weight: 500 }
          : { label: '目标', value: '无需目标', tone: 'secondary' }
  return [target, { label: '工具', value: `${e.tools.length} 个`, tone: 'secondary' }]
}

function v2Card(p) {
  const e = p.entry
  const invalid = p.state === 'instance-invalid'
  const unavailable = p.state === 'plugin-unavailable'
  const color = unavailable ? token.textSecondary : groupColor[e.group]
  const borderColor = invalid ? token.stateError : p.selected ? token.textPrimary : token.border
  const borderWidth = invalid || p.selected ? METRICS.strokeStrong : METRICS.stroke
  return h('li', { style: { position: 'absolute', left: p.x, top: p.y, width: METRICS.blockWidth, height: METRICS.blockHeight, listStyle: 'none' } },
    h('div', {
      style: {
        position: 'relative', width: '100%', height: '100%', padding: 12, boxSizing: 'border-box',
        borderRadius: 'var(--dsw-radius-lg, 12px)', background: token.surfacePanel,
        border: `${borderWidth}px ${unavailable ? 'dashed' : 'solid'} ${borderColor}`,
        display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
      }
    },
      h('span', { style: { position: 'absolute', left: 0, top: 12, width: 2, height: 72, background: color } }),
      invalid
        ? h('span', { style: { position: 'absolute', left: 10, top: 10, width: 6, height: 6, borderRadius: 3, background: token.stateError } })
        : null,
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, height: 20 } },
        h(Icon, { name: e.icon, size: 16, style: { color } }),
        h('span', { style: { ...ellipsisStyle, maxWidth: 96 } },
          h(Text, { size: 13, weight: 500, lineHeight: 20, tone: unavailable ? 'secondary' : 'primary' }, e.displayName))
      ),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        ...rowsOf(e, p.state, p.instanceId).map(row => h(Row, { key: row.label, ...row }))
      )
    ),
    h('button', {
      type: 'button', 'aria-label': `移除 ${e.displayName}`,
      style: {
        position: 'absolute', right: 6, top: 10, width: 20, height: 20, padding: 0, border: 'none',
        borderRadius: 'var(--dsw-radius-md, 8px)', background: 'transparent', color: token.textSecondary,
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
      }
    }, h(Icon, { name: 'cross', size: 12 }))
  )
}

/* ---------- 候选 V3：状态 + 事实 ---------- */
function v3Card(p) {
  const e = p.entry
  const invalid = p.state === 'instance-invalid'
  const unavailable = p.state === 'plugin-unavailable'
  const color = unavailable ? token.textSecondary : groupColor[e.group]
  const hasList = e.targetRegistered !== false && e.instances.length > 0
  const missing = e.targetRegistered === false && e.plugin !== 'other'
  const stateLine = invalid
    ? '目标失效 · 重选'
    : unavailable
      ? '插件不可用'
      : p.instanceId !== null
        ? p.instanceId
        : missing
          ? (e.plugin === 'other' ? '未归类工具' : '未接入目标清单')
          : hasList
            ? '未选目标'
            : '本插件无目标'
  const facts = unavailable
    ? '—'
    : p.instanceId === null && hasList
      ? `${e.instances.length} 个可选 · ${e.tools.length} 个工具`
      : `${e.tools.length} 个工具`
  const borderColor = invalid ? token.stateError : p.selected ? token.textPrimary : token.border
  const borderWidth = invalid || p.selected ? METRICS.strokeStrong : METRICS.stroke
  return h('li', { style: { position: 'absolute', left: p.x, top: p.y, width: METRICS.blockWidth, height: METRICS.blockHeight, listStyle: 'none' } },
    h('div', {
      style: {
        position: 'relative', width: '100%', height: '100%', padding: 12, boxSizing: 'border-box',
        borderRadius: 'var(--dsw-radius-lg, 12px)', background: token.surfacePanel,
        border: `${borderWidth}px ${unavailable ? 'dashed' : 'solid'} ${borderColor}`,
        display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
      }
    },
      h('span', { style: { position: 'absolute', left: 0, top: 12, width: 2, height: 72, background: color } }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, height: 20 } },
        h(Icon, { name: e.icon, size: 16, style: { color } }),
        h('span', { style: { ...ellipsisStyle, maxWidth: 96 } },
          h(Text, { size: 13, weight: 500, lineHeight: 20, tone: unavailable ? 'secondary' : 'primary' }, e.displayName))
      ),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        h('span', { style: { ...ellipsisStyle, fontSize: 12, lineHeight: '16px', color: token.textPrimary, fontWeight: invalid || p.instanceId === null && hasList ? 500 : 400 } }, stateLine),
        h(Text, { size: 12, tone: 'secondary', lineHeight: 16 }, facts)
      )
    ),
    h('button', {
      type: 'button', 'aria-label': `移除 ${e.displayName}`,
      style: {
        position: 'absolute', right: 6, top: 10, width: 20, height: 20, padding: 0, border: 'none',
        borderRadius: 'var(--dsw-radius-md, 8px)', background: 'transparent', color: token.textSecondary,
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
      }
    }, h(Icon, { name: 'cross', size: 12 }))
  )
}

/* ---------- 占位块候选 ---------- */
function placeholderV2(p) {
  return h('div', {
    style: {
      position: 'absolute', left: p.x, top: p.y, width: METRICS.blockWidth, height: METRICS.blockHeight,
      boxSizing: 'border-box', borderRadius: 'var(--dsw-radius-lg, 12px)', background: 'transparent',
      border: `0.5px dashed ${p.dragOver ? token.textPrimary : token.border}`,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
      color: token.textSecondary
    }
  },
    h(Icon, { name: 'plus', size: 14 }),
    h(Text, { size: 12, tone: 'secondary' }, '拖入插件')
  )
}

/* ---------- 画布壳 ---------- */
function canvasPanel(width, height, blocks, placeholder) {
  return h('div', { style: { width, height, position: 'relative', display: 'flex' } },
    h(CanvasViewport, {
      blocks: [], selectedPlugin: null, zoom: 1, panX: 0, panY: 0, dragOver: false,
      onZoom: () => {}, onPan: () => {}, onDrop: () => {}, onDragOverChange: () => {}
    },
      h(CanvasDots, { width, height: height - 2, zoom: 1 }),
      ...blocks,
      placeholder
    ),
    h(CanvasNote, {}),
    h(ZoomControls, { zoom: 1, onZoom: () => {}, onFit: () => {} })
  )
}

const currentBlocks = (width, entries, opts = []) => {
  const positions = layoutCurrent(entries.length, width)
  const ph = placeholderCurrent(entries.length, positions)
  return {
    blocks: entries.map((e, i) => h(CanvasBlock, {
      key: e.plugin, entry: e, x: positions[i].x, y: positions[i].y, selected: opts[i]?.selected ?? false,
      state: opts[i]?.state ?? 'normal', instanceId: opts[i]?.instanceId ?? null,
      onSelect: () => {}, onRemove: () => {}
    })),
    placeholder: h(PlaceholderBlock, { x: ph.x, y: ph.y, dragOver: false })
  }
}

const variantBlocks = (card, width, entries, opts = []) => {
  const positions = layoutCurrent(entries.length, width)
  const ph = placeholderCurrent(entries.length, positions)
  return {
    blocks: entries.map((e, i) => card({
      key: e.plugin, entry: e, x: positions[i].x, y: positions[i].y, selected: opts[i]?.selected ?? false,
      state: opts[i]?.state ?? 'normal', instanceId: opts[i]?.instanceId ?? null
    })),
    placeholder: placeholderV2({ ...ph, dragOver: false })
  }
}

const heading = (label, note) => h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 } },
  h(Text, { size: 12, weight: 500 }, label),
  h(Text, { size: 12, tone: 'secondary' }, note))

const section = (label, note, content) => h('section', { style: { marginBottom: 28 } }, heading(label, note), content)

const states = [
  { selected: true, instanceId: null },
  { selected: true, instanceId: '订单库 · SIT' },
  { state: 'instance-invalid' },
  { state: 'plugin-unavailable' },
  {},
  {}
]

let body
if (kind === 'before') {
  const one = currentBlocks(620, [db])
  const two = currentBlocks(620, [db, api], [{}, { selected: true, instanceId: '订单库 · SIT' }])
  const narrow = currentBlocks(349, [db], [{ selected: true }])
  body = h('div', {},
    section('现状 · 620 宽 · 1 个方块', '方块居中、占位块停左边', canvasPanel(620, 300, one.blocks, one.placeholder)),
    section('现状 · 620 宽 · 2 个方块', '占位块固定 x=24，和方块网格不同列', canvasPanel(620, 300, two.blocks, two.placeholder)),
    section('现状 · 349 宽 · 1 个方块（截图条件）', '方块居中 50px，占位块贴在左边', canvasPanel(349, 300, narrow.blocks, narrow.placeholder))
  )
} else {
  const v2one = variantBlocks(v2Card, 620, [db])
  const v3one = variantBlocks(v3Card, 620, [db])
  const v2states = variantBlocks(v2Card, 620, [db, api, code, off, tool, db], states)
  const v3states = variantBlocks(v3Card, 620, [db, api, code, off, tool, db], states)
  body = h('div', {},
    section('V2 标签 + 值 · 620 宽 · 1 个方块', '目标 / 工具两行成表', canvasPanel(620, 300, v2one.blocks, v2one.placeholder)),
    section('V2 全部状态', '未选 / 已选 / 失效 / 不可用 / 无目标 / 未归类', canvasPanel(620, 300, v2states.blocks, v2states.placeholder)),
    section('V3 状态 + 事实 · 620 宽 · 1 个方块', '一行讲状态，一行讲数量', canvasPanel(620, 300, v3one.blocks, v3one.placeholder)),
    section('V3 全部状态', '同上', canvasPanel(620, 300, v3states.blocks, v3states.placeholder))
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

const out = `G:/ai/DSH/dsh-workset/design-verify/design/canvas-lab/${kind}-${theme}.html`
writeFileSync(out, html, 'utf8')
console.log(out)
