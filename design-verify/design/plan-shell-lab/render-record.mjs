/**
 * 执行记录页页头：真实 Page 的 SSR 首帧（loading 态只验页头版式）。
 * node --experimental-strip-types render-record.mjs <light|dark|mobile>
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

const { Page: RecordPage } = await import('file:///G:/ai/DSH/dsh-workset/src/client/record-page.ts')
const { themeCss, themeVars } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts')

const page = h(RecordPage, {
  conversationId: 'session-1',
  tabId: 'workbench',
  visible: true,
  worksetView: 'record',
  onViewChange: () => {},
  signal: new AbortController().signal
})

const width = mobile ? 390 : 1280
const height = mobile ? 420 : 520

const stage = h('div', {
  className: 'ws-root',
  style: { ...themeVars(dark), width, minHeight: height, boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }
}, page)

const base = 'G:/ai/DSH/dsh-workset/design-verify'
const hostBase = readFileSync(`${base}/host-base.css`, 'utf8')
const hostPlatform = readFileSync(`${base}/host-design-platform.css`, 'utf8')
const hostFocus = readFileSync(`${base}/host-focus.css`, 'utf8')

const html = `<!doctype html><html style="color-scheme:${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">
<style>${hostBase}</style><style>${hostPlatform}</style><style>${hostFocus}</style>
<style>html,body{margin:0;background:var(--dsw-alias-bg-base);font-family:var(--dsw-font-sans,-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif)}</style>
<style>${themeCss}</style>
</head><body${dark ? ' data-ds-dark-theme' : ''}>${renderToStaticMarkup(stage)}</body></html>`

const dir = dirname(fileURLToPath(import.meta.url))
mkdirSync(dir, { recursive: true })
const out = `${dir}/record-${variant}.html`
writeFileSync(out, html, 'utf8')
console.log(out)
