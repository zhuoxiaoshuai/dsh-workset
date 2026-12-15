/**
 * 目录栏 v3 视觉稿渲染（真实组件 + 真实宿主 CSS）。
 * node --experimental-strip-types render-v3.mjs <view> <mode>
 *   view: single | states | auto | mobile | hover
 *   mode: light | dark
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CatalogPanel } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/catalog-panel.ts'
import { groupCatalogByCategory, toCatalogEntry } from 'file:///G:/ai/DSH/dsh-workset/src/client/catalog.ts'
import { themeCss, themeVars } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts'

const view = process.argv[2] ?? 'states'
const mode = process.argv[3] === 'dark' ? 'dark' : 'light'

const PLUGINS = [
  {
    plugin: 'dsh-tool-search', group: '工具', label: '工具检索', category: '工具', order: 10,
    tools: ['tool_search', 'tool_help']
  },
  {
    plugin: 'dsh-code-search', group: '代码与执行', label: '代码检索', category: '代码检索', order: 20,
    tools: ['code_search', 'code_grep', 'code_index']
  },
  {
    plugin: 'dsh-api-workbench', group: '接口', label: '接口调试', category: '接口调试', order: 30,
    tools: Array.from({ length: 12 }, (_, i) => `api_tool_${i}`),
    instances: [{ id: 'api-1', label: '接口' }]
  },
  {
    plugin: 'dsh-remote-exec', group: '代码与执行', label: '远程执行', category: '远程执行', order: 40,
    tools: ['exec_remote', 'exec_run', 'exec_upload', 'exec_log']
  },
  {
    plugin: 'dsh-database', group: '数据', label: '数据库', category: '数据', order: 50,
    tools: Array.from({ length: 15 }, (_, i) => `database_tool_${i}`),
    instances: Array.from({ length: 4 }, (_, i) => ({ id: `db-${i}`, label: `库 ${i}` }))
  },
  {
    plugin: 'dsh-visualization', group: '工具', label: '可视化', category: '可视化', order: 60,
    tools: ['chart_render', 'chart_export', 'chart_theme']
  }
]

// states / mobile 视图：代码检索与远程执行同属「代码与执行」→ 分类签出现；
// 另造一个不可用插件与一个敏感参数插件，覆盖例外态。
const withStates = view === 'states' || view === 'mobile' || view === 'hover'

const entries = (withStates ? PLUGINS : PLUGINS).map(item => ({
  ...toCatalogEntry({ ...item, instances: item.instances ?? [], auto: false, category: view === 'single' ? item.category : item.category }),
  ...(withStates && item.plugin === 'dsh-visualization' ? { available: false } : {}),
  ...(withStates && item.plugin === 'dsh-remote-exec' ? { hasSensitiveParam: true } : {})
}))

if (withStates) {
  // 让「代码与执行」两个插件归到同一分类，分类签才有信息量
  for (const entry of entries) {
    if (entry.plugin === 'dsh-code-search' || entry.plugin === 'dsh-remote-exec') entry.category = '代码与执行'
  }
}

const joinedIds = withStates
  ? ['dsh-database', 'dsh-api-workbench']
  : ['dsh-database']
const previewId = view === 'states' || view === 'mobile' ? 'dsh-code-search' : null

const autoNames = [
  ['load', 1], ['tool', 5], ['catalog', 2], ['history', 3], ['docker', 4],
  ['env', 2], ['file', 3], ['git', 2], ['http', 1], ['image', 2],
  ['mcp', 3], ['memory', 1], ['notebook', 2], ['pdf', 1], ['plan', 2],
  ['python', 3], ['search', 2], ['shell', 4], ['skill', 2], ['sql', 2],
  ['video', 1], ['web', 3], ['slide', 1]
]
const autoEntries = autoNames.map(([ns, n], i) => toCatalogEntry({
  plugin: `auto:${ns}`, group: '自动发现', label: ns, category: '自动发现', order: 1000 + i,
  tools: Array.from({ length: n }, (_, k) => `${ns}_tool_${k}`), auto: true
}))

const mobile = view === 'mobile'
const width = mobile ? 390 : 215

const panel = h(CatalogPanel, {
  query: view === 'auto' ? 'tool' : '',
  onQuery: () => {},
  registered: view === 'auto' ? [] : groupCatalogByCategory(entries),
  auto: autoEntries,
  joined: new Set(joinedIds),
  preview: previewId,
  mobile,
  onRow: () => {}
})

const stage = h('div', {
  style: {
    display: mobile ? 'block' : 'flex',
    gap: 20,
    padding: mobile ? 0 : 16,
    background: 'var(--ws-surface-page)',
    minHeight: '100vh',
    boxSizing: 'border-box',
    alignItems: 'flex-start'
  }
},
  h('div', { style: { width, flex: 'none', display: 'grid', height: mobile ? 'auto' : 700 } }, panel),
  mobile
    ? null
    : h('div', {
        style: {
          flex: 1,
          height: 700,
          borderRadius: 'var(--ws-radius-md)',
          border: '0.5px solid var(--ws-border)',
          background: 'var(--ws-surface-page)'
        }
      })
)

const rendered = renderToStaticMarkup(h('div', { className: 'ws-root', style: themeVars(mode === 'dark') }, stage))

// hover 视图：截图无法悬停，给第 3 行打个 data-hover，用同等视觉的静态规则代替 :hover。
const HOVER_RULES =
  '<style>.ws-cat-row[data-hover="true"]{background:var(--ws-rail-hover)}' +
  '.ws-cat-row[data-hover="true"] .ws-cat-grip{opacity:1}' +
  '.ws-cat-row[data-hover="true"] .ws-cat-badge{box-shadow:0 0 0 1.5px var(--ws-rail-hover)}</style>'
const markup = view === 'hover'
  ? rendered.replace('class="ws-cat-row"', 'class="ws-cat-row" data-hover="true"')
  : rendered

const { writeFileSync, readFileSync } = await import('node:fs')
const hostBase = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-base.css', 'utf8')
const hostPlatform = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-design-platform.css', 'utf8')
const hostFocus = readFileSync('G:/ai/DSH/dsh-workset/design-verify/host-focus.css', 'utf8')

// 快速对比底盘方案：PLATE=white（白底片 + 0.5px 描边）/ ring（hover 时补描边）
const PLATE = process.env.PLATE ?? ''
const SEARCH = process.env.SEARCH ?? ''
const plateCss = PLATE === 'white'
  ? '<style>.ws-cat-row > span:first-of-type{background:var(--ws-surface-page)!important;box-shadow:inset 0 0 0 0.5px var(--ws-border)}</style>'
  : PLATE === 'ring'
    ? '<style>.ws-cat-row:hover > span:first-of-type{box-shadow:inset 0 0 0 0.5px var(--ws-border-strong)}</style>'
    : ''
const searchCss = SEARCH === 'white'
  ? '<style>.ws-cat-search{background:var(--ws-surface-page)!important;border-color:var(--ws-border)!important}</style>'
  : ''

const html = `<!doctype html><html style="color-scheme:${mode}"><head><meta charset="utf-8">
<style>${hostBase}</style>
<style>${hostPlatform}</style>
<style>${hostFocus}</style>
<style>body{margin:0;font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}</style>
<style>${themeCss}</style>
${view === 'hover' ? HOVER_RULES : ''}
${plateCss}
${searchCss}
</head><body${mode === 'dark' ? ' data-ds-dark-theme' : ''}>${markup}</body></html>`

const out = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/v3-${view}-${mode}.html`
writeFileSync(out, html, 'utf8')
console.log(out)