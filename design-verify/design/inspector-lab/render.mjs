/**
 * 检查器实机渲染：用真实组件输出静态 HTML，供 Chrome 截图比对。
 *
 * 用法：node --experimental-strip-types render.mjs <light|dark> <prefix>
 * 产物：<prefix>-record.html / <prefix>-plan.html + 同名 png 由外部 Chrome 生成。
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
const prefix = process.argv[3] ?? mode

const { RecordInspector, StepInput, StepResult, StepContext, CallResult } = await import('file:///G:/ai/DSH/dsh-workset/src/client/record-inspector.ts')
const { Inspector } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/plan-inspector.ts')
const { targetOptions } = await import('file:///G:/ai/DSH/dsh-workset/src/client/targets.ts')
const { themeCss, themeVars } = await import('file:///G:/ai/DSH/dsh-workset/src/client/ui/theme.ts')

/* ---------------- 记录页 · 步骤概览 ---------------- */

const ref = { plugin: 'unknown', displayName: '未归类', group: 'tool', tools: ['catalog_search'], pluginLabel: '未归类' }

const stepCall = {
  seq: 812,
  callId: 'call_01',
  tool: 'catalog_search',
  status: 'success',
  startedAt: 0,
  durationMs: 980,
  resultBytes: 482
}

const stepView = {
  index: 1,
  status: 'done',
  startedAt: 0,
  durationMs: 30600,
  calls: [stepCall]
}

const stepDetail = {
  identity: { turn: 1, step: 1, status: 'done', startedAt: 0, durationMs: 30600 },
  usage: { scope: 'step', inputTokens: 22408, outputTokens: 87, totalTokens: 22495 },
  userMessages: [{ seq: 3, source: 'user', text: '帮我找一下最近用过的工具', truncated: false }],
  previous: null,
  injected: [],
  calls: [
    {
      seq: 812,
      callId: 'call_01',
      plugin: 'unknown',
      pluginLabel: '未归类',
      tool: 'catalog_search',
      status: 'success',
      resultBytes: 482,
      resultPreview: 'id, status, amount\n1, paid, 199.00'
    }
  ],
  header: null,
  contextWindow: 128000,
  turnEnd: { reason: 'completed', label: '完成' }
}

const inputDetail = {
  ...stepDetail,
  userMessages: [
    { seq: 3, source: 'user', text: '帮我找一下最近用过的工具', truncated: false },
    { seq: 5, source: 'user', text: '只看数据库相关的，表格就行。', truncated: false }
  ],
  previous: { step: 1, calls: 2, failed: 0, blocked: 0 },
  injected: [
    { seq: 4, kind: 'addition', tool: 'db_query' },
    { seq: 6, kind: 'removal', tool: 'browser_open' }
  ]
}

const resultDetail = {
  ...stepDetail,
  calls: [
    ...stepDetail.calls,
    {
      seq: 813, callId: 'call_02', plugin: 'dsh-database', pluginLabel: '数据库', tool: 'db_query',
      status: 'failed', resultBytes: 512, resultPreview: '连接超时：connection refused'
    }
  ]
}

const contextDetail = {
  ...stepDetail,
  calls: [{ ...stepDetail.calls[0], resultPreview: undefined }],
  header: {
    at: { seq: 800, time: 1000 },
    fields: [
      { path: 'system', bytes: 20480 },
      { path: 'tools', bytes: 92160 },
      { path: 'messages', bytes: 15360 }
    ],
    toolCount: 9,
    tools: [
      { name: 'catalog_search', bytes: 120 },
      { name: 'db_query', bytes: 880 }
    ],
    totalBytes: 129280
  }
}

const record = h(RecordInspector, {
  level: 'step',
  call: null,
  step: stepView,
  plugin: null,
  mobile: false,
  resolve: () => ref,
  detail: { kind: 'ready', step: stepDetail },
  onRetry: () => {},
  onSelectCall: () => {}
})

const dbRef = {
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  tools: ['db_query', 'db_list_tables'],
  pluginLabel: '数据库'
}

const dbCall = { ...stepCall, tool: 'db_query', durationMs: 1400, resultBytes: 1536, callTitle: '12 行 · 320ms' }

const dbCallDetail = {
  identity: { plugin: 'dsh-database', pluginLabel: '数据库', tool: 'db_query', turn: 1, step: 1, callId: 'call_01', seq: 812 },
  call: {
    seq: 812, callId: 'call_01', tool: 'db_query', status: 'success', startedAt: 0, durationMs: 1400,
    argsText: '{"connection":"conn-0","sql":"select * from orders limit 10"}', argsBytes: 58, argsTruncated: false,
    callTitle: '12 行 · 320ms'
  },
  plan: {
    revision: 3, seq: 700, injected: true,
    environment: { id: 'sit', displayName: 'SIT' },
    entry: {
      instance: { id: 'conn-0', children: ['orders'] },
      recordVisible: true,
      fields: { limit: 200 },
      hint: '只在订单库查询，不要连生产库'
    }
  },
  declaration: null,
  result: {
    seq: 813, isError: false, title: '12 行 · 320ms · 已截断', bytes: 1536, truncated: true,
    blocks: [{ type: 'text', bytes: 900, text: 'id, status, amount\n1, paid, 199.00', format: 'text' }],
    metaBytes: 0, metaTruncated: false
  },
  context: {
    header: { at: { seq: 800, time: 1000 }, fields: [], totalBytes: 0, toolCount: 0, tools: [] },
    config: { provider: 'deepseek', model: 'deepseek-v4', reasoningEffort: 'high' },
    contextWindow: 128000,
    usage: { scope: 'step', inputTokens: 22408, outputTokens: 87, totalTokens: 22495 },
    approvals: [], ptc: { children: [] }, deliverables: [],
    turnEnd: { reason: 'completed', label: '完成' }
  },
  related: { approvalSeqs: [], ptcSeqs: [] }
}

const callView = h(RecordInspector, {
  level: 'call',
  call: { call: dbCall, pluginRef: dbRef },
  step: null,
  plugin: null,
  mobile: false,
  resolve: () => dbRef,
  detail: { kind: 'ready', call: dbCallDetail },
  onRetry: () => {}
})

const callCard = h('div', {
  style: { width: 360, display: 'flex', flexDirection: 'column', minHeight: 700, background: 'var(--ws-surface-panel)' }
}, callView)

const recordCard = h('div', {
  style: {
    width: 360,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 560,
    background: 'var(--ws-surface-panel)'
  }
}, record)

/* ---------------- 内容极值：多调用 / 未收口 / 无用量 ---------------- */

const longStepDetail = {
  identity: { turn: 3, step: 4, status: 'has-failed', startedAt: 0, durationMs: 128000 },
  usage: { scope: 'step', inputTokens: 1234567, outputTokens: 98765, totalTokens: 1333332 },
  userMessages: [],
  previous: { step: 3, calls: 4, failed: 1, blocked: 0 },
  injected: [],
  calls: [
    { seq: 901, callId: 'call_a', plugin: 'dsh-remote-exec', pluginLabel: '远程执行', tool: 'remote_exec_terminal_command', status: 'success', resultBytes: 20480 },
    { seq: 902, callId: 'call_b', plugin: 'dsh-api-workbench', pluginLabel: '接口', tool: 'api_workbench_http_request', status: 'failed', resultBytes: 512 },
    { seq: 903, callId: 'call_c', plugin: 'dsh-database', pluginLabel: '数据库', tool: 'database_query', status: 'blocked' }
  ],
  header: { at: null, fields: [], toolCount: 0, tools: [], totalBytes: 0 }
}

const longStepView = { index: 4, status: 'has-failed', startedAt: 0, durationMs: 128000, calls: longStepDetail.calls }

const longRecord = h(RecordInspector, {
  level: 'step', call: null, step: longStepView, plugin: null, mobile: false,
  resolve: () => ref, detail: { kind: 'ready', step: longStepDetail }, onRetry: () => {}, onSelectCall: () => {}
})

const longCard = h('div', {
  style: { width: 360, display: 'flex', flexDirection: 'column', minHeight: 560, background: 'var(--ws-surface-panel)' }
}, longRecord)

const mobileRecord = h(RecordInspector, {
  level: 'step', call: null, step: stepView, plugin: null, mobile: true,
  resolve: () => ref, detail: { kind: 'ready', step: stepDetail }, onRetry: () => {}, onSelectCall: () => {}
})

const mobileCard = h('div', {
  style: { width: 390, display: 'flex', flexDirection: 'column', minHeight: 420, background: 'var(--ws-surface-panel)' }
}, mobileRecord)

const narrowRecord = h('div', {
  style: { width: 300, display: 'flex', flexDirection: 'column', minHeight: 520, background: 'var(--ws-surface-panel)' }
}, record)

/* ---------------- 记录页 · 输入 / 结果 / 上下文 ---------------- */

const tabCard = (node, height) => h('div', {
  style: { width: 360, display: 'flex', flexDirection: 'column', minHeight: height, background: 'var(--ws-surface-panel)' }
}, node)

const inputCard = tabCard(h(StepInput, { detail: inputDetail }), 700)
const resultCard = tabCard(h(StepResult, { detail: resultDetail, onSelectCall: () => {} }), 700)
const contextCard = tabCard(h(StepContext, { detail: contextDetail }), 900)
const callResultCard = tabCard(h(CallResult, { detail: dbCallDetail }), 700)

/* ---------------- 预设页 · 检查器 ---------------- */

const fields = [
  {
    key: 'schema',
    label: '默认 Schema',
    type: 'text',
    description: 'MySQL 默认当前库；Oracle 默认登录用户。',
    placeholder: 'public'
  },
  {
    key: 'limit',
    label: '结果行数上限',
    type: 'number',
    description: '查询结果最多返回的行数。',
    min: 1,
    max: 10000
  },
  {
    key: 'publish',
    label: '结果发布',
    type: 'select',
    description: '结果只回模型，或同时发布到工作台。',
    options: [
      { value: 'workbench', label: '工作台' },
      { value: 'model', label: '仅模型' }
    ]
  },
  {
    key: 'brief',
    label: '表结构摘要',
    type: 'switch',
    description: '关闭时返回完整结构（精度、排序规则、DDL）。'
  }
]

const envs = ['SIT', 'UAT', 'PVT', 'PROD', 'SIT', 'UAT', 'PVT', 'PROD', 'SIT']
const dbEntry = {
  plugin: 'dsh-database',
  displayName: '数据库',
  group: 'data',
  icon: 'plugin-database',
  category: '数据',
  order: 10,
  source: 'registered',
  tools: Array.from({ length: 9 }, (_, index) => `database_tool_${index}`),
  instances: envs.map((env, index) => ({
    id: `conn-${index}`,
    label: `订单库 ${index + 1} · ${env}`,
    environment: env.toLowerCase(),
    kind: 'mysql'
  })),
  instanceArg: 'connection',
  fields,
  registered: true,
  targetRegistered: true,
  available: true
}

const options = targetOptions(dbEntry)

const plan = h(Inspector, {
  entry: dbEntry,
  instanceOptions: options,
  instanceId: null,
  instanceInvalid: false,
  environmentUnreachable: false,
  hint: '',
  targets: [],
  fields,
  fieldValues: { schema: 'public', limit: 200, publish: 'workbench', brief: true },
  recordVisible: true,
  frozen: false,
  onInstanceChange: () => {},
  onTargetsChange: () => {},
  onHintChange: () => {},
  onFieldChange: () => {},
  onRecordVisibleChange: () => {}
})

const planCard = h('div', {
  style: {
    width: 357,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 700,
    background: 'var(--ws-surface-panel)',
    border: '0.5px solid var(--ws-border)',
    borderTop: 'none',
    borderRadius: 'var(--ws-radius-lg, 16px)',
    overflow: 'hidden'
  }
}, plan)

const planBase = {
  entry: dbEntry,
  instanceOptions: options,
  instanceId: null,
  instanceInvalid: false,
  environmentUnreachable: false,
  hint: '',
  targets: [],
  fields,
  fieldValues: { schema: 'public', limit: 200, publish: 'workbench', brief: true },
  recordVisible: true,
  onInstanceChange: () => {},
  onTargetsChange: () => {},
  onHintChange: () => {},
  onFieldChange: () => {},
  onRecordVisibleChange: () => {}
}

const frozenPlan = h(Inspector, { ...planBase, frozen: true })
const previewPlan = h(Inspector, { ...planBase, preview: true, frozen: true })
const emptyPlan = h(Inspector, { ...planBase, entry: null })

const cardOf = (node, height, width = 357) => h('div', {
  style: {
    width, display: 'flex', flexDirection: 'column', minHeight: height,
    background: 'var(--ws-surface-panel)', border: '0.5px solid var(--ws-border)', borderTop: 'none',
    borderRadius: 'var(--ws-radius-lg, 16px)', overflow: 'hidden'
  }
}, node)

/* ---------------- 装配 ---------------- */

const base = 'G:/ai/DSH/dsh-workset/design-verify'
const hostBase = readFileSync(`${base}/host-base.css`, 'utf8')
const hostPlatform = readFileSync(`${base}/host-design-platform.css`, 'utf8')
const hostFocus = readFileSync(`${base}/host-focus.css`, 'utf8')

function page(body, width, height) {
  const stage = h('div', {
    className: 'ws-root',
    style: {
      ...themeVars(mode === 'dark'),
      width,
      minHeight: height,
      boxSizing: 'border-box',
      padding: 0,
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
writeFileSync(`${dir}/${prefix}-record.html`, page(recordCard, 360, 560), 'utf8')
writeFileSync(`${dir}/${prefix}-record-input.html`, page(inputCard, 360, 700), 'utf8')
writeFileSync(`${dir}/${prefix}-record-result.html`, page(resultCard, 360, 700), 'utf8')
writeFileSync(`${dir}/${prefix}-record-context.html`, page(contextCard, 360, 900), 'utf8')
writeFileSync(`${dir}/${prefix}-call-result.html`, page(callResultCard, 360, 700), 'utf8')
writeFileSync(`${dir}/${prefix}-record-long.html`, page(longCard, 360, 640), 'utf8')
writeFileSync(`${dir}/${prefix}-record-mobile.html`, page(mobileCard, 390, 460), 'utf8')
writeFileSync(`${dir}/${prefix}-record-300.html`, page(narrowRecord, 300, 520), 'utf8')
writeFileSync(`${dir}/${prefix}-call.html`, page(callCard, 360, 760), 'utf8')
writeFileSync(`${dir}/${prefix}-plan.html`, page(planCard, 357, 700), 'utf8')
writeFileSync(`${dir}/${prefix}-plan-frozen.html`, page(cardOf(frozenPlan, 700), 357, 700), 'utf8')
writeFileSync(`${dir}/${prefix}-plan-preview.html`, page(cardOf(previewPlan, 700), 357, 700), 'utf8')
writeFileSync(`${dir}/${prefix}-plan-empty.html`, page(cardOf(emptyPlan, 400), 357, 400), 'utf8')
writeFileSync(`${dir}/${prefix}-plan-300.html`, page(cardOf(plan, 700, 300), 300, 700), 'utf8')
console.log(`wrote ${dir}/${prefix}-{record,plan}.html`)
