/**
 * 交付截图：目录栏单卡展示（不拉伸，按内容高度），1x 页面底色 + 2x 输出。
 * node --experimental-strip-types render-showcase.mjs light|dark|states|auto|mobile|wide
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CatalogPanel } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/catalog-panel.ts'
import { groupCatalogByCategory, toCatalogEntry } from 'file:///G:/ai/DSH/dsh-workset/src/client/catalog.ts'
import { themeCss, themeVars } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts'
import { readFileSync, writeFileSync } from 'node:fs'

const variant = process.argv[2] ?? 'light'
const dark = variant === 'dark'
const mobile = variant === 'mobile'
const wide = variant === 'wide'
const expanded = variant === 'auto'
const dense = mobile || wide
const width = mobile ? 390 : wide ? 560 : 215

const registered = [
  toCatalogEntry({
    plugin: 'dsh-database', group: '数据', label: '数据库', category: 'database', order: 10,
    tools: Array.from({ length: 9 }, (_, i) => `database_tool_${i}`),
    instances: Array.from({ length: 3 }, (_, i) => ({ id: `db-${i}`, label: `库 ${i}` })),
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
    plugin: 'dsh-script-run', group: '代码与执行', label: '脚本运行', category: '代码与执行', order: 45,
    tools: ['script_run', 'script_schedule', 'script_log'], instances: [], auto: false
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

const automations = [
  ['load', 1], ['tool', 5], ['catalog', 2], ['history', 3], ['docker', 4],
  ['env', 2], ['file', 3], ['git', 2], ['http', 1], ['image', 2],
  ['mcp', 3], ['memory', 1], ['notebook', 2], ['pdf', 1], ['plan', 2],
  ['python', 3], ['search', 2], ['shell', 4], ['skill', 2], ['slide', 1],
  ['sql', 2], ['video', 1], ['web', 3]
]
const auto = automations.map(([ns, n], i) => toCatalogEntry({
  plugin: `auto:${ns}`, group: '自动发现', label: ns, category: '自动发现', order: 1000 + i,
  tools: Array.from({ length: n }, (_, k) => `${ns}_tool_${k}`), instances: [], auto: true
}))

const multi = variant === 'states' || expanded || mobile || wide
const rows = multi ? registered : registered.slice(0, 1)
const joined = new Set(multi ? ['dsh-database', 'dsh-api-workbench'] : ['dsh-database'])
const preview = multi && (variant === 'states' || wide) ? 'dsh-code-search' : null
const query = expanded ? '' : ''

const panel = h('div', { style: { width } }, h(CatalogPanel, {
  query,
  onQuery: () => {},
  registered: groupCatalogByCategory(rows),
  auto,
  joined,
  preview,
  mobile: dense,
  onRow: () => {}
}))

const stage = h('div', {
  style: {
    display: 'flex',
    justifyContent: 'center',
    padding: dense ? 16 : 24,
    background: 'var(--ws-surface-page)',
    boxSizing: 'border-box',
    width: mobile ? 422 : wide ? 592 : 263
  }
}, panel)

const markup = renderToStaticMarkup(h('div', { className: 'ws-root', style: themeVars(dark) }, stage))

const hostBase = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-base.css', 'utf8')
const hostPlatform = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-design-platform.css', 'utf8')
const hostFocus = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-focus.css', 'utf8')

const html = `<!doctype html><html style="color-scheme:${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">
<style>${hostBase}</style><style>${hostPlatform}</style><style>${hostFocus}</style>
<style>body{margin:0;font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}</style>
<style>${themeCss}</style>
<style>body{height:max-content}</style>
</head><body${dark ? ' data-ds-dark-theme' : ''}>${markup}</body></html>`

const out = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/showcase-${variant}.html`
writeFileSync(out, html, 'utf8')
console.log(out)

