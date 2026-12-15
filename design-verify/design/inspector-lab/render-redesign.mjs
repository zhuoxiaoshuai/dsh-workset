/**
 * 检查器改版预览（0.1.72）：用真实组件 SSR 出静态 HTML，再由 Chrome 截图。
 *
 * 用法：node --experimental-strip-types render-redesign.mjs [light|dark]
 * 产物：<mode>-panel-*.html（同目录），PNG 由外部 Chrome 生成。
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const require = createRequire('G:/ai/DSH/dsh-workset/package.json')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const h = React.createElement
const mode = process.argv[2] === 'dark' ? 'dark' : 'light'

const { Inspector } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-inspector.ts')
const { themeCss, themeVars } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts')

/* ---------------- 与截图同构的数据：一个「连接与库」树字段 ---------------- */

const connections = [
  { value: 'aaa', label: 'aaa · 空' },
  {
    value: 'other',
    label: '其它 · 3 个连接',
    children: [
      { value: 'report', label: '报表库 · mysql' },
      { value: 'archive', label: '归档库 · mysql' },
      { value: 'sandbox', label: '沙箱库 · pg' }
    ]
  },
  {
    value: 'sql',
    label: 'sql · 9 个连接',
    children: [
      { value: 'order', label: 'order · mysql' },
      { value: 'user', label: 'user · mysql' },
      { value: 'pay', label: 'pay · mysql' },
      { value: 'risk', label: 'risk · mysql' },
      { value: 'stock', label: 'stock · mysql' },
      { value: 'log', label: 'log · mysql' },
      { value: 'billing', label: 'billing · mysql' },
      { value: 'legacy', label: 'legacy · mysql' },
      { value: 'temp', label: 'temp · mysql' }
    ]
  },
  {
    value: 'mid',
    label: '中间件 · 4 个连接',
    children: [
      { value: 'redis-1', label: 'redis-1' },
      { value: 'redis-2', label: 'redis-2' },
      { value: 'kafka', label: 'kafka' },
      { value: 'es', label: 'elasticsearch' }
    ]
  }
]

const treeField = {
  key: 'connections',
  label: '连接与库',
  type: 'tree-multi-select',
  description: '可勾选到库；勾父项等于勾上它下面全部可选连接。',
  options: connections
}

const mixedFields = [
  { key: 'schema', label: '默认 Schema', type: 'text', placeholder: 'public', description: 'MySQL 默认当前库；Oracle 默认登录用户。' },
  { key: 'limit', label: '结果行数上限', type: 'number', min: 1, max: 10000, description: '查询结果最多返回的行数。' },
  {
    key: 'publish',
    label: '结果发布',
    type: 'select',
    options: [{ value: 'workbench', label: '工作台' }, { value: 'model', label: '仅模型' }],
    description: '结果只回模型，或同时发布到工作台。'
  },
  { key: 'brief', label: '表结构摘要', type: 'switch', description: '关闭时返回完整结构（精度、排序规则、DDL）。' },
  treeField
]

const entry = {
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  category: '数据',
  order: 10,
  source: 'registered',
  tools: ['database_query', 'database_tables', 'database_describe', 'database_profile'],
  fields: mixedFields,
  registered: true,
  targetRegistered: true,
  available: true
}

const base = {
  entry,
  hint: '',
  fields: mixedFields,
  fieldValues: { schema: 'public', limit: 200, publish: 'workbench', brief: true, connections: [] },
  recordVisible: true,
  frozen: false,
  onHintChange: () => {},
  onFieldChange: () => {},
  onRecordVisibleChange: () => {}
}

const allTypesFields = [
  { key: 'schema', label: '默认 Schema', type: 'text', placeholder: 'public', maxLength: 40, description: 'MySQL 默认当前库；Oracle 默认登录用户。' },
  { key: 'sql', label: '初始化语句', type: 'textarea', maxLength: 200, placeholder: 'set names utf8mb4', description: '建连后先执行的会话级语句。' },
  { key: 'limit', label: '结果行数上限', type: 'number', min: 1, max: 10000, description: '查询结果最多返回的行数。' },
  {
    key: 'publish',
    label: '结果发布',
    type: 'select',
    options: [{ value: 'workbench', label: '工作台' }, { value: 'model', label: '仅模型' }],
    description: '结果只回模型，或同时发布到工作台。'
  },
  { key: 'brief', label: '表结构摘要', type: 'switch', description: '关闭时返回完整结构（精度、排序规则、DDL）。' },
  {
    key: 'channels',
    label: '通知渠道',
    type: 'multi-select',
    options: [{ value: 'im', label: '飞书消息' }, { value: 'mail', label: '邮件' }],
    description: '执行失败时按这里通知。'
  },
  {
    key: 'mode',
    label: '执行模式',
    type: 'radio',
    options: [{ value: 'read', label: '只读' }, { value: 'write', label: '可写' }],
    description: '可写模式会放行 DDL。'
  },
  treeField
]

const panes = {
  'panel-default': h(Inspector, base),
  'panel-controls': h(Inspector, {
    ...base,
    fields: allTypesFields,
    fieldValues: {
      schema: 'public',
      sql: 'set names utf8mb4',
      limit: 200,
      publish: 'workbench',
      brief: true,
      channels: ['im'],
      mode: 'read',
      connections: ['order', 'redis-1']
    }
  }),
  'panel-active': h(Inspector, {
    ...base,
    hint: '只在订单库查询，不要连生产库',
    fieldValues: { ...base.fieldValues, connections: ['order', 'redis-1'] }
  }),
  'panel-tree-only': h(Inspector, {
    ...base,
    fields: [treeField],
    fieldValues: { connections: [] }
  }),
  'panel-frozen': h(Inspector, { ...base, frozen: true }),
  'panel-preview': h(Inspector, { ...base, preview: true, frozen: true }),
  'panel-empty': h(Inspector, { ...base, entry: null })
}

/* ---------------- 装配 ---------------- */

const baseDir = 'G:/ai/DSH/dsh-workset/design-verify'
const hostBase = readFileSync(`${baseDir}/host-base.css`, 'utf8')
const hostPlatform = readFileSync(`${baseDir}/host-design-platform.css`, 'utf8')
const hostFocus = readFileSync(`${baseDir}/host-focus.css`, 'utf8')

function page(body, width, height) {
  const stage = h('div', {
    className: 'ws-root',
    style: {
      ...themeVars(mode === 'dark'),
      width,
      minHeight: height,
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column'
    }
  }, body)
  const markup = renderToStaticMarkup(stage)
  return `<!doctype html><html style="color-scheme:${mode}"><head><meta charset="utf-8">
<style>${hostBase}</style><style>${hostPlatform}</style><style>${hostFocus}</style>
<style>html,body{margin:0;background:var(--dsw-alias-bg-base)}</style>
<style>${themeCss}</style>
</head><body${mode === 'dark' ? ' data-ds-dark-theme' : ''}>${markup}</body></html>`
}

const dir = dirname(fileURLToPath(import.meta.url))
mkdirSync(dir, { recursive: true })
for (const [name, node] of Object.entries(panes)) {
  const height = name === 'panel-empty' ? 320
    : name === 'panel-tree-only' ? 470
      : name === 'panel-controls' ? 1240
        : name === 'panel-preview' ? 1080
          : 960
  const card = h('div', {
    style: {
      width: 357,
      display: 'flex',
      flexDirection: 'column',
      minHeight: height,
      background: 'var(--ws-surface-panel)',
      border: '0.5px solid var(--ws-border)',
      borderRadius: 'var(--ws-radius-lg, 16px)',
      overflow: 'hidden'
    }
  }, node)
  writeFileSync(`${dir}/${mode}-${name}.html`, page(card, 357, height), 'utf8')
  // 灰底画布：拿掉卡内圆角外的那圈页面底色，视觉上等同于三栏中的检查器列
}
console.log(`wrote ${dir}/${mode}-panel-*.html`)