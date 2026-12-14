/**
 * 改版目录栏渲染（真实组件）：node --experimental-strip-types render-new.mjs light|dark|auto
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CatalogPanel } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/catalog-panel.ts'
import { groupCatalogByCategory, toCatalogEntry } from 'file:///G:/ai/DSH/dsh-workset/src/client/catalog.ts'
import { themeCss, themeVars } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts'

const mode = process.argv[2] === 'dark' ? 'dark' : 'light'
const onlyAuto = process.argv[2] === 'auto'
const states = process.argv[2] === 'states'
const mobile = process.argv[2] === 'mobile'
const width = Number(process.argv[3] ?? (mobile ? 390 : 215))

const autoNames = [
  ['load', 1], ['tool', 5], ['catalog', 2], ['history', 3], ['docker', 4],
  ['env', 2], ['file', 3], ['git', 2], ['http', 1], ['image', 2],
  ['mcp', 3], ['memory', 1], ['notebook', 2], ['pdf', 1], ['plan', 2],
  ['python', 3], ['search', 2], ['shell', 4], ['skill', 2], ['slide', 1],
  ['sql', 2], ['video', 1], ['web', 3]
]

const registered = [
  toCatalogEntry({
    plugin: 'dsh-database', group: '数据', label: '数据库', category: 'database', order: 10,
    tools: Array.from({ length: 9 }, (_, i) => `database_tool_${i}`),
    instances: Array.from({ length: 9 }, (_, i) => ({ id: `db-${i}`, label: `库 ${i}` })),
    auto: false
  }),
  toCatalogEntry({
    plugin: 'dsh-api-workbench', group: '接口', label: '接口调试', category: '接口调试', order: 20,
    tools: Array.from({ length: 12 }, (_, i) => `api_tool_${i}`),
    instances: [{ id: 'api-1', label: '接口' }], auto: false
  }),
  toCatalogEntry({
    plugin: 'dsh-code-search', group: '代码与执行', label: '代码检索', category: '代码与执行', order: 30,
    tools: ['code_search', 'code_grep', 'code_index'], instances: [], auto: false
  }),
  toCatalogEntry({
    plugin: 'dsh-remote-exec', group: '代码与执行', label: '远程执行', category: '代码与执行', order: 40,
    tools: ['exec_remote', 'exec_run', 'exec_upload', 'exec_log'], instances: [], auto: false
  }),
  toCatalogEntry({
    plugin: 'dsh-tool-search', group: '工具', label: '工具检索', category: 'tool', order: 50,
    tools: ['tool_search', 'tool_help'], instances: [], auto: false
  }),
  {
    ...toCatalogEntry({
      plugin: 'dsh-visualization', group: '工具', label: '可视化', category: 'tool', order: 60,
      tools: ['chart_render', 'chart_export'], instances: [], auto: false
    }),
    available: false
  }
]

const multiRegistered = states || mobile ? registered : registered.slice(0, 1)
const joinedIds = states || mobile
  ? ['dsh-database', 'dsh-api-workbench']
  : ['dsh-database']
const previewId = states || mobile ? 'dsh-code-search' : null

const autoEntries = autoNames.map(([ns, n], i) => toCatalogEntry({
  plugin: `auto:${ns}`, group: '自动发现', label: ns, category: '自动发现', order: 1000 + i,
  tools: Array.from({ length: n }, (_, k) => `${ns}_tool_${k}`), auto: true
}))

const panel = h(CatalogPanel, {
  query: '',
  onQuery: () => {},
  registered: onlyAuto ? [] : groupCatalogByCategory(multiRegistered),
  registeredCount: onlyAuto ? 0 : multiRegistered.length,
  auto: autoEntries,
  joined: new Set(onlyAuto ? [] : joinedIds),
  preview: onlyAuto ? null : previewId,
  mobile,
  onRow: () => {}
})

const stage = h('div', {
  style: { display: 'flex', gap: 20, padding: 24, background: 'var(--ws-surface-page)', minHeight: '100vh', boxSizing: 'border-box', alignItems: 'flex-start' }
},
  h('div', { style: { width, height: 640, display: 'flex' } }, panel),
  h('div', {
    style: { flex: 1, height: 640, borderRadius: 'var(--ws-radius-lg)', border: '0.5px solid var(--ws-border)', background: 'var(--ws-surface-page)', position: 'relative' }
  },
    h('div', { style: { position: 'absolute', left: 24, top: 24, width: 160, height: 96, borderRadius: 12, border: '0.5px solid var(--ws-border)', background: 'var(--ws-surface-panel)' } })
  )
)

const markup = renderToStaticMarkup(h('div', { className: 'ws-root', style: themeVars(mode === 'dark') }, stage))

const { writeFileSync, readFileSync } = await import('node:fs')
const hostBase = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-base.css', 'utf8')
const hostPlatform = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-design-platform.css', 'utf8')
const hostFocus = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-focus.css', 'utf8')

const html = `<!doctype html><html style="color-scheme:${mode}"><head><meta charset="utf-8">
<style>${hostBase}</style>
<style>${hostPlatform}</style>
<style>${hostFocus}</style>
<style>body{margin:0;font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}</style>
<style>${themeCss}</style>
</head><body${mode === 'dark' ? ' data-ds-dark-theme' : ''}>${markup}</body></html>`

const suffix = onlyAuto ? 'auto' : states ? 'states' : mobile ? 'mobile' : mode
const out = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/new-${suffix}.html`
writeFileSync(out, html, 'utf8')
console.log(out)


