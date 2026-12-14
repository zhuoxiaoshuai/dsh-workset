/**
 * 预设页整页版式：真实组件 + 真实宿主 CSS 的 SSR 装配。
 *
 * 目的：验证「底栏并入顶栏」后的整页层级——页头两行、三栏同基线、卡片同圆角。
 * 用法：node --experimental-strip-types render.mjs <light|dark|mobile|draft>
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const require = createRequire('G:/ai/DSH/dsh-workset/package.json')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const h = React.createElement

const variant = process.argv[2] ?? 'light'
const dark = variant === 'dark'
const mobile = variant === 'mobile'
const draftState = variant === 'draft' || variant === 'empty'
const revising = variant === 'revising'
const emptyDraft = variant === 'empty'

const { WorksetTopbar } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/workset-header.ts')
const { PlanCommitBar, planGridStyle, layoutBlocks, nextSlot, PLAN_CANVAS_ID, PLAN_INSPECTOR_ID } = await import('file:///G:/ai/DSH/dsh-workset/src/client/plan-page.ts')
const { CatalogPanel } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/catalog-panel.ts')
const { groupCatalogByCategory, toCatalogEntry } = await import('file:///G:/ai/DSH/dsh-workset/src/client/catalog.ts')
const { CanvasViewport, CanvasDots, CanvasBlock, PlaceholderBlock, CanvasNote, ZoomControls } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-canvas.ts')
const { Inspector } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-inspector.ts')
const { targetOptions } = await import('file:///G:/ai/DSH/dsh-workset/src/client/targets.ts')
const { Button, Select, Text } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/controls.ts')
const { themeCss, themeVars } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts')
const { METRICS } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/metrics.ts')

/* ---------------- 目录数据 ---------------- */

const fields = [
  { key: 'schema', label: '默认 Schema', type: 'text', description: 'MySQL 默认当前库；Oracle 默认登录用户。', placeholder: 'public' },
  { key: 'limit', label: '结果行数上限', type: 'number', description: '查询结果最多返回的行数。', min: 1, max: 10000 },
  { key: 'publish', label: '结果发布', type: 'select', description: '结果只回模型，或同时发布到工作台。', options: [{ value: 'workbench', label: '工作台' }, { value: 'model', label: '仅模型' }] },
  { key: 'brief', label: '表结构摘要', type: 'switch', description: '关闭时返回完整结构（精度、排序规则、DDL）。' }
]

const database = toCatalogEntry({
  plugin: 'dsh-database', group: '数据', label: '数据库', category: 'database', order: 10,
  tools: Array.from({ length: 9 }, (_, i) => `database_tool_${i}`),
  instances: [1, 2, 3].map(i => ({ id: `order-${i}`, label: `订单库 ${i} · SIT`, environment: 'sit', kind: 'mysql' })),
  fields,
  auto: false
})

const api = toCatalogEntry({
  plugin: 'dsh-api-workbench', group: '接口', label: '接口调试', category: '接口调试', order: 20,
  tools: Array.from({ length: 12 }, (_, i) => `api_tool_${i}`),
  instances: [{ id: 'api-1', label: '联调环境', environment: 'sit' }],
  auto: false
})

const search = toCatalogEntry({
  plugin: 'dsh-tool-search', group: '工具', label: '工具检索', category: 'tool', order: 50,
  tools: ['tool_search', 'tool_help'], instances: [], auto: false
})

const code = toCatalogEntry({
  plugin: 'dsh-code-search', group: '代码与执行', label: '代码检索', category: '代码与执行', order: 30,
  tools: ['code_search', 'code_grep', 'code_index'], instances: [], auto: false
})

const auto = [
  ['load', 1], ['tool', 5], ['catalog', 2], ['history', 3], ['docker', 4], ['env', 2], ['file', 3], ['git', 2]
].map(([ns, n], index) => toCatalogEntry({
  plugin: `auto:${ns}`, group: '自动发现', label: ns, category: '自动发现', order: 1000 + index,
  tools: Array.from({ length: n }, (_, k) => `${ns}_tool_${k}`), instances: [], auto: true
}))

const registered = [database, api, search, code].filter(Boolean)
const joinedPlugins = emptyDraft ? [] : ['dsh-database', 'dsh-api-workbench', 'dsh-tool-search']
const joined = new Set(joinedPlugins)

/* ---------------- 页头 ---------------- */

const headerRight = mobile ? null : h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, flex: 'none' } },
  h(Button, { variant: 'text', style: { height: 28, padding: '0 8px' }, onClick: () => {} }, '模板'),
  h(Button, { variant: 'text', style: { height: 28, padding: '0 8px' }, onClick: () => {} }, '保存模板'),
  h('span', { 'aria-hidden': 'true', style: { width: METRICS.stroke, height: 20, background: 'var(--ws-border)', margin: '0 8px', flex: 'none' } }),
  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flex: 'none' } },
    h(Text, { size: 12, tone: 'secondary' }, '环境'),
    h('span', { style: { width: 160 } },
      h(Select, {
        label: '目标环境', placeholder: '选择环境', value: 'local', width: '100%', disabled: true,
        options: [{ value: 'local', label: '本机' }], onChange: () => {}
      })
    )
  )
)

const state = revising ? 'revising' : draftState ? 'draft' : 'confirmed'
const bar = h(PlanCommitBar, {
  mobile,
  state,
  notice: revising ? '已应用模板「订单查询」· 3 个插件' : null,
  noticeRole: 'status',
  stats: emptyDraft ? '0 个插件 · 0 个工具' : '3 个插件 · 24 个工具',
  empty: emptyDraft,
  undoable: revising,
  saving: false,
  onUndo: () => {},
  onReset: () => {},
  onConfirm: () => {}
})

const header = h(WorksetTopbar, {
  view: 'plan',
  onViewChange: () => {},
  mobile,
  revision: draftState ? null : 1,
  right: headerRight,
  bar
})

/* ---------------- 三栏 ---------------- */

const catalog = h(CatalogPanel, {
  query: '',
  onQuery: () => {},
  registered: groupCatalogByCategory(registered),
  auto,
  joined,
  preview: null,
  mobile,
  onRow: () => {}
})

const canvasWidth = mobile ? 358 : 620
const positions = layoutBlocks(joinedPlugins.length, canvasWidth)
const blocks = joinedPlugins.map((plugin, index) => ({ plugin, ...positions[index] }))

const canvas = h('div', { id: PLAN_CANVAS_ID, style: { display: 'flex', minWidth: 0, flex: 1 } },
  h('div', { style: { position: 'relative', display: 'flex', flex: 1 } },
    h(CanvasViewport, {
      blocks,
      selectedPlugin: emptyDraft ? null : 'dsh-database',
      zoom: 1, panX: 0, panY: 0, dragOver: false,
      onZoom: () => {}, onPan: () => {}, onDrop: () => {}, onDragOverChange: () => {}, onBackgroundClick: () => {}
    },
      h(CanvasDots, { width: canvasWidth, height: 720, zoom: 1 }),
      ...blocks.map((block, index) => {
        const entry = registered.find(item => item.plugin === block.plugin)
        return entry === undefined ? null : h(CanvasBlock, {
          key: block.plugin,
          entry,
          x: block.x,
          y: block.y,
          selected: index === 0,
          state: 'normal',
          instanceId: index === 0 ? '订单库 1 · SIT' : null,
          onSelect: () => {},
          onRemove: () => {}
        })
      }),
      h(PlaceholderBlock, { ...nextSlot(joinedPlugins.length, canvasWidth), dragOver: false })
    ),
    h(CanvasNote, {}),
    mobile ? null : h(ZoomControls, { zoom: 1, onZoom: () => {}, onFit: () => {} })
  )
)

const inspectorEntry = emptyDraft ? null : database
const options = targetOptions(inspectorEntry)
const inspector = h('div', {
  id: PLAN_INSPECTOR_ID,
  style: {
    width: mobile ? undefined : METRICS.inspectorWidth,
    boxSizing: 'border-box',
    minHeight: 0,
    overflow: 'auto',
    border: mobile ? 'none' : `${METRICS.stroke}px solid var(--ws-border)`,
    borderRadius: mobile ? 0 : 'var(--ws-radius-md)',
    background: 'var(--ws-surface-panel)'
  }
}, h(Inspector, {
  entry: inspectorEntry,
  instanceOptions: options,
  instanceId: emptyDraft ? null : 'order-1',
  targets: emptyDraft ? [] : [{ id: 'order-1', children: [] }],
  instanceInvalid: false,
  environmentUnreachable: false,
  hint: '',
  fields: emptyDraft ? [] : fields,
  fieldValues: emptyDraft ? {} : { schema: 'public', limit: 200, publish: 'workbench', brief: true },
  recordVisible: true,
  frozen: false,
  onInstanceChange: () => {},
  onTargetsChange: () => {},
  onHintChange: () => {},
  onFieldChange: () => {},
  onRecordVisibleChange: () => {}
}))

const body = h('div', { style: planGridStyle(mobile, !mobile) }, catalog, canvas, mobile ? null : inspector)

/* ---------------- 装配 ---------------- */

const width = mobile ? 390 : 1280
const height = mobile ? 844 : 900

const stage = h('div', {
  className: 'ws-root',
  style: {
    ...themeVars(dark),
    width,
    minHeight: height,
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column'
  }
}, header, body, mobile ? h('div', { style: { padding: 16, borderTop: `${METRICS.stroke}px solid var(--ws-border)` } }, inspector) : null)

const base = 'G:/ai/DSH/dsh-workset/design-verify'
const hostBase = readFileSync(`${base}/host-base.css`, 'utf8')
const hostPlatform = readFileSync(`${base}/host-design-platform.css`, 'utf8')
const hostFocus = readFileSync(`${base}/host-focus.css`, 'utf8')

const markup = renderToStaticMarkup(stage)
const html = `<!doctype html><html style="color-scheme:${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">
<style>${hostBase}</style><style>${hostPlatform}</style><style>${hostFocus}</style>
<style>html,body{margin:0;background:var(--dsw-alias-bg-base);font-family:var(--dsw-font-sans,-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif)}</style>
<style>${themeCss}</style>
</head><body${dark ? ' data-ds-dark-theme' : ''}>${markup}</body></html>`

const dir = dirname(fileURLToPath(import.meta.url))
mkdirSync(dir, { recursive: true })
const out = `${dir}/shell-${variant}.html`
writeFileSync(out, html, 'utf8')
console.log(out)
