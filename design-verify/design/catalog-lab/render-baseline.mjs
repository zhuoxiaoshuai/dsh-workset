/**
 * 目录栏现状复现：用真实组件 + 真实宿主 CSS 渲染，供改版前后对比。
 * 用法：node --experimental-strip-types render-baseline.mjs light|dark 215
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CatalogRow } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-canvas.ts'
import { Text } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/controls.ts'
import { themeCss, themeVars } from 'file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts'

const theme = process.argv[2] === 'dark' ? 'dark' : 'light'
const width = Number(process.argv[3] ?? 215)

const entry = (over = {}) => ({
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  category: 'database',
  order: 10,
  source: 'registered',
  tools: Array.from({ length: 9 }, (_, i) => `database_tool_${i}`),
  instances: Array.from({ length: 9 }, (_, i) => ({ id: `db-${i}`, label: `库 ${i}` })),
  registered: true,
  targetRegistered: true,
  available: true,
  ...over,
})

const autoNames = [
  ['load', 1], ['tool', 5], ['catalog', 2], ['history', 3], ['docker', 4],
  ['env', 2], ['file', 3], ['git', 2], ['http', 1], ['image', 2],
  ['mcp', 3], ['memory', 1], ['notebook', 2], ['pdf', 1], ['plan', 2],
  ['python', 3], ['search', 2], ['shell', 4], ['skill', 2], ['slide', 1],
  ['sql', 2], ['video', 1], ['web', 3]
]
const autos = autoNames.map(([ns, n], i) => entry({
  plugin: `auto:${ns}`,
  displayName: `${ns} 工具`,
  group: 'tool',
  icon: 'plugin-tool-search',
  category: '自动发现',
  order: 1000 + i,
  source: 'auto',
  tools: Array.from({ length: n }, (_, k) => `${ns}_tool_${k}`),
  instances: [],
  targetRegistered: false
}))

const catalogRow = e => h(CatalogRow, {
  key: e.plugin, entry: e, joined: e.plugin === 'dsh-database', previewing: false,
  mobile: false, onToggle: () => {}
})

const heading = (label, count, note) => h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6, padding: '8px 12px 4px' } },
  h(Text, { size: 12, weight: 500 }, label),
  h(Text, { size: 11, tone: 'secondary' }, `${count} 个 · ${note}`))

const catalog = h('section', {
  'aria-label': '插件目录',
  style: {
    display: 'flex', flexDirection: 'column', minHeight: 0,
    background: 'var(--ws-surface-panel)',
    borderRight: '0.5px solid var(--ws-border)',
    borderRadius: 'var(--ws-radius-lg)',
    width
  }
},
  h('div', { style: { padding: '12px 12px 8px' } },
    h('input', {
      defaultValue: '', placeholder: '搜索插件或工具', 'aria-label': '搜索插件或工具',
      style: {
        width: '100%', height: 32, boxSizing: 'border-box', padding: '0 10px',
        borderRadius: 'var(--ws-radius-md)', border: '0.5px solid var(--ws-border)',
        background: 'var(--ws-surface-inset)', color: 'var(--ws-text-primary)',
        fontFamily: 'inherit', fontSize: 13, outline: 'none'
      }
    })),
  h('div', { style: { overflow: 'auto', minHeight: 0, flex: 1, padding: '0 0 8px' } },
    h('div', {},
      heading('已接入插件', 1, '注册过目标/字段'),
      h('div', { style: { padding: '0 0 4px' } },
        h('div', { style: { padding: '0 0 2px' } },
          h('div', { style: { padding: '4px 12px 2px' } }, h(Text, { size: 11, tone: 'secondary' }, 'database')),
          h('ul', { role: 'list', style: { listStyle: 'none', margin: 0, padding: 0 } }, catalogRow(entry()))
        )),
      h('section', { 'aria-label': '自动发现工具', style: { padding: '0 0 2px' } },
        heading('自动发现工具', autos.length, '未注册，按命名空间归组'),
        h('ul', { role: 'list', style: { listStyle: 'none', margin: 0, padding: 0 } }, autos.map(catalogRow))
      )
    )
  ),
  h('div', { style: { padding: '8px 12px 12px', borderTop: '0.5px solid var(--ws-border)' } },
    h(Text, { size: 12, tone: 'secondary' }, '24 个插件 · 1 已加入'),
    h('br', {}),
    h(Text, { size: 11, tone: 'secondary' }, '已接入 1 · 自动发现 23'))
)

const stage = h('div', {
  style: { display: 'flex', gap: 20, padding: 24, background: 'var(--ws-surface-page)', minHeight: '100vh', boxSizing: 'border-box', alignItems: 'flex-start' }
},
  catalog,
  h('div', {
    style: { flex: 1, height: 640, borderRadius: 'var(--ws-radius-lg)', border: '0.5px solid var(--ws-border)', background: 'var(--ws-surface-page)', position: 'relative' }
  },
    h('div', { style: { position: 'absolute', left: 24, top: 24, width: 160, height: 96, borderRadius: 12, border: '0.5px solid var(--ws-border)', background: 'var(--ws-surface-panel)' } })
  )
)

const markup = renderToStaticMarkup(h('div', {
  className: 'ws-root',
  style: themeVars(theme === 'dark')
}, stage))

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

const out = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/baseline-${theme}-${width}.html`
writeFileSync(out, html, 'utf8')
console.log(out)


