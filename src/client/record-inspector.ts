/**
 * 检查器四标签：概览 / 参数（步骤为「输入」）/ 结果 / 上下文。
 *
 * 调用详情与步骤详情都走懒加载；列表层字段只做兜底，不让详情失败把面板变空白。
 * 详情里的声明是“调用时点声明”，不再把当前注册表冒充历史事实。
 */
import { createElement as h, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { RoundCallView as HostCall, RoundStepView, ToolDeclaration } from '../workset/round.ts'
import type { HeaderSummary } from '../workset/header.ts'
import type { WorksetApprovalView, WorksetCallDetail, WorksetPtcChildView } from '../workset/call-detail.ts'
import type { WorksetStepDetail } from '../workset/step-detail.ts'
import { APPROVAL_OUTCOME_LABELS, BLOCK_KIND_LABELS, CALL_STATUS_LABELS, DECLARATION_SOURCE_LABELS, STEP_STATUS_LABELS } from '../workset/labels.ts'
import type { PluginRef } from './catalog.ts'
import { CAP_PLUGIN_CALLS, type PluginDetailView, type PluginCallView } from './plugin-detail.ts'
import { postNoContent } from './host.ts'
import { Button, Skeleton, Text } from './ui/controls.ts'
import { METRICS } from './ui/metrics.ts'
import { CopyableRow, DeclarationBlock, ParamBlock, type ParamEntry } from './ui/param-block.ts'
import { ellipsisStyle, formatBytes, formatDuration, monoFont } from './ui/primitives.ts'
import { token } from './ui/theme.ts'
import { Badge, ByteLine, DetailRows, DetailSection, Inset, Notice, cardStyle, detailBodyStyle, hairline } from './ui/detail-section.ts'
import { ResultBlockList, redactText, resultCopyText } from './ui/result-block.ts'
import { ResultOverlay } from './ui/result-overlay.ts'
import { ResultView } from './ui/result-view.ts'

export type InspectorTab = 'overview' | 'args' | 'input' | 'result' | 'context' | 'calls' | 'plan'

const TAB_LABEL_CALL: Record<InspectorTab, string> = {
  overview: '概览', args: '参数', input: '参数', result: '结果', context: '上下文', calls: '调用', plan: '方案'
}
const TAB_LABEL_STEP: Record<InspectorTab, string> = {
  overview: '概览', args: '输入', input: '输入', result: '结果', context: '上下文', calls: '调用', plan: '方案'
}
const TAB_LABEL_PLUGIN: Record<InspectorTab, string> = {
  overview: '概览', args: '参数', input: '输入', result: '结果', context: '上下文', calls: '调用', plan: '方案'
}

const CALL_TABS: readonly InspectorTab[] = ['overview', 'args', 'result', 'context']
const STEP_TABS: readonly InspectorTab[] = ['overview', 'input', 'result', 'context']
const PLUGIN_TABS: readonly InspectorTab[] = ['overview', 'calls', 'plan']

export type InspectorDetail =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly call?: WorksetCallDetail; readonly step?: WorksetStepDetail }
  | { readonly kind: 'error'; readonly message: string; readonly ref?: string }

function parseArgs(raw: string | undefined): { parsed: unknown | null; failed: boolean } {
  if (raw === undefined || raw === '') return { parsed: null, failed: false }
  try { return { parsed: JSON.parse(raw) as unknown, failed: false } } catch { return { parsed: null, failed: true } }
}

function declarationParams(declaration: ToolDeclaration): ParamEntry[] {
  return declaration.params.map(param => ({
    key: param.name,
    value: [
      param.type,
      param.required ? '必填' : '可选',
      param.description,
      param.default === undefined ? undefined : `默认 ${JSON.stringify(param.default)}`,
      param.enum === undefined ? undefined : `可选 ${param.enum.map(item => JSON.stringify(item)).join(' / ')}`,
    ].filter(Boolean).join(' · '),
    sensitive: false
  }))
}

/** 方向键 / Home / End 在标签序列里移动焦点；不触发激活。 */
export function navigateTab(
  tabs: readonly InspectorTab[],
  active: InspectorTab,
  key: string
): InspectorTab {
  if (tabs.length === 0) return active
  const index = Math.max(0, tabs.indexOf(active))
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return tabs[(index + 1) % tabs.length]!
    case 'ArrowLeft':
    case 'ArrowUp':
      return tabs[(index - 1 + tabs.length) % tabs.length]!
    case 'Home':
      return tabs[0]!
    case 'End':
      return tabs[tabs.length - 1]!
    default:
      return active
  }
}

function TabBar(props: {
  readonly tabs: readonly { id: InspectorTab; label: string }[]
  readonly value: InspectorTab
  readonly onChange: (next: InspectorTab) => void
  readonly mobile: boolean
  readonly loadingContext: boolean
  readonly panelId: string
  readonly tabIdOf: (id: InspectorTab) => string
}): ReturnType<typeof h> {
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>())
  const onListKeyDown = (ev: KeyboardEvent): void => {
    const next = navigateTab(props.tabs.map(tab => tab.id), props.value, ev.key)
    if (next === props.value) return
    ev.preventDefault()
    buttonRefs.current.get(props.tabIdOf(next))?.focus()
  }
  return h(
    'div',
    {
      role: 'tablist',
      'aria-label': '检查器',
      onKeyDown: onListKeyDown,
      style: {
        display: 'flex',
        alignItems: 'stretch',
        height: props.mobile ? 40 : 36,
        flex: 'none',
        borderBottom: hairline
      }
    },
    props.tabs.map(tab =>
      h(
        'button',
        {
          key: tab.id,
          ref: (el: HTMLButtonElement | null) => {
            if (el === null) buttonRefs.current.delete(props.tabIdOf(tab.id))
            else buttonRefs.current.set(props.tabIdOf(tab.id), el)
          },
          type: 'button',
          role: 'tab',
          id: props.tabIdOf(tab.id),
          'aria-controls': props.panelId,
          'aria-selected': props.value === tab.id ? 'true' : 'false',
          tabIndex: props.value === tab.id ? 0 : -1,
          onClick: () => props.onChange(tab.id),
          onKeyDown: (ev: KeyboardEvent) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault()
              props.onChange(tab.id)
            }
          },
          style: {
            position: 'relative',
            boxSizing: 'border-box',
            minWidth: 72,
            padding: '0 6px',
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: 13,
            fontWeight: props.value === tab.id ? METRICS.weightMedium : METRICS.weightRegular,
            color: props.value === tab.id ? token.textPrimary : token.textSecondary
          }
        },
        tab.label,
        tab.id === 'context' && props.loadingContext
          ? h('span', { style: { marginLeft: 4, fontSize: 11, color: token.textSecondary } }, '…')
          : null,
        props.value === tab.id
          ? h('span', {
              'aria-hidden': 'true',
              style: {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: -1,
                height: 2,
                background: token.textPrimary
              }
            })
          : null
      )
    )
  )
}

function statusLabel(kind: string, status: string): string {
  return (kind === 'call' ? CALL_STATUS_LABELS : STEP_STATUS_LABELS)[status] ?? status
}

function statusTone(kind: string, status: string): 'neutral' | 'error' | 'success' {
  if (status === 'success' || status === 'done') return 'success'
  if (status === 'failed' || status === 'has-failed' || status === 'blocked' || status === 'has-blocked') return 'error'
  return 'neutral'
}

function StatusPill(props: { readonly kind: 'call' | 'step'; readonly status: string; readonly blockKind?: string }): ReturnType<typeof h> {
  const tone = statusTone(props.kind, props.status)
  const color = tone === 'error' ? token.stateError : tone === 'success' ? token.stateSuccess : token.textSecondary
  const label = props.status === 'blocked' && props.blockKind !== undefined
    ? BLOCK_KIND_LABELS[props.blockKind] ?? statusLabel(props.kind, props.status)
    : statusLabel(props.kind, props.status)
  return h(
    'span',
    {
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        height: 22,
        padding: '0 7px',
        border: `${METRICS.stroke}px solid ${color}`,
        borderRadius: 11,
        fontFamily: 'inherit',
        fontSize: 12,
        color,
        whiteSpace: 'nowrap'
      }
    },
    h('span', { 'aria-hidden': 'true', style: { width: 5, height: 5, borderRadius: 3, background: color } }),
    label
  )
}

function HeaderRow(props: {
  readonly name: string
  readonly bytes: number
  readonly tone: 'primary' | 'secondary'
}): ReturnType<typeof h> {
  return h(
    'div',
    { style: { display: 'flex', gap: 8, alignItems: 'baseline', minWidth: 0 } },
    h('span', {
      style: {
        fontFamily: monoFont,
        fontSize: 12,
        color: props.tone === 'primary' ? token.textPrimary : token.textSecondary,
        overflowWrap: 'anywhere'
      }
    }, props.name),
    h('span', { style: { flex: 1 } }),
    h(Text, { size: 11, mono: true, tabular: true, tone: 'secondary' }, formatBytes(props.bytes))
  )
}

export function HeaderPanel(props: {
  readonly header: HeaderSummary | null
  readonly tools?: readonly string[]
  readonly toolScope?: 'plugin' | 'step'
}): ReturnType<typeof h> {
  const header = props.header
  if (header === null || header.at === null) {
    return h(Text, { size: 13, tone: 'secondary' }, '这一轮还没有请求头快照。')
  }
  const tools = props.tools
  const scoped = tools === undefined
    ? header.tools
    : header.tools.filter(tool => tools.includes(tool.name))
  const label = tools === undefined
    ? `工具声明 ${header.toolCount} 项`
    : props.toolScope === 'step'
      ? `本步工具声明 ${scoped.length} 项`
      : `本插件工具声明 ${scoped.length} 项`
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 } },
      header.fields.map(field =>
        h(HeaderRow, { key: field.path, name: field.path, bytes: field.bytes, tone: 'primary' })
      )
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0, paddingTop: 8, borderTop: hairline } },
      h(Text, { size: 12, tone: 'secondary' }, label),
      scoped.length === 0
        ? h(Text, { size: 13, tone: 'secondary' }, '请求头里没有对应的工具声明。')
        : scoped.map(tool =>
            h(HeaderRow, { key: tool.name, name: tool.name, bytes: tool.bytes, tone: 'secondary' })
          )
    )
  )
}

function ConfigView(props: { readonly config: WorksetCallDetail['context']['config'] }): ReturnType<typeof h> {
  if (props.config === undefined) {
    return h(Text, { size: 13, tone: 'secondary' }, '这一轮没有记录模型路由配置。')
  }
  return h(DetailRows, {
    rows: [
      { label: 'provider', value: props.config.provider, mono: true },
      { label: 'model', value: props.config.model, mono: true },
      { label: 'reasoning', value: props.config.reasoningEffort, mono: true },
      { label: 'temperature', value: props.config.temperature === undefined ? undefined : String(props.config.temperature), mono: true },
      { label: 'maxTokens', value: props.config.maxTokens === undefined ? undefined : String(props.config.maxTokens), mono: true },
    ]
  })
}

interface MetricItem {
  readonly label: string
  readonly value: string
  readonly mono?: boolean
  readonly tabular?: boolean
  readonly weight?: 400 | 500
  readonly wrap?: boolean
}

/** 卡内事实条：标签在上、值在下，格间用 0.5px 竖线分开。 */
function MetricGrid(props: { readonly items: readonly MetricItem[] }): ReturnType<typeof h> {
  return h(
    'div',
    { style: { display: 'grid', gridTemplateColumns: `repeat(${props.items.length}, minmax(0, 1fr))`, minWidth: 0 } },
    props.items.map((item, index) =>
      h(
        'div',
        {
          key: item.label,
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            minWidth: 0,
            paddingLeft: index === 0 ? 0 : 10,
            ...(index === 0 ? null : { borderLeft: hairline })
          }
        },
        h(Text, { size: 12, tone: 'secondary' }, item.label),
        h('div', {
          style: {
            minWidth: 0,
            ...(item.wrap === true ? { overflowWrap: 'anywhere' } : ellipsisStyle)
          }
        },
        h(Text, {
          size: 13,
          weight: item.weight ?? 400,
          lineHeight: 19,
          ...(item.mono === true ? { mono: true } : null),
          ...(item.tabular === true ? { tabular: true } : null)
        }, item.value))
      )
    )
  )
}

function UsageView(props: { readonly usage: WorksetCallDetail['context']['usage'] | WorksetStepDetail['usage'] }): ReturnType<typeof h> {
  if (props.usage === undefined) {
    return h(Text, { size: 13, tone: 'secondary' }, '未上报；不显示 0。')
  }
  const cells = [
    props.usage.inputTokens === undefined ? undefined : { label: '输入', value: props.usage.inputTokens },
    props.usage.outputTokens === undefined ? undefined : { label: '输出', value: props.usage.outputTokens },
    props.usage.totalTokens === undefined ? undefined : { label: '合计', value: props.usage.totalTokens },
  ].filter((cell): cell is { label: string; value: number } => cell !== undefined)
  if (cells.length === 0) {
    return h(Text, { size: 13, tone: 'secondary' }, '已上报，但没有 token 字段。')
  }
  return h(MetricGrid, {
    items: cells.map(cell => ({
      label: cell.label,
      value: cell.value.toLocaleString('en-US'),
      mono: true,
      tabular: true
    }))
  })
}

interface SummaryStat {
  readonly label: string
  readonly value: string
}

/** 摘要卡的三格事实条：数值比用量更醒目，允许窄宽度下换行。 */
function SummaryStats(props: { readonly items: readonly SummaryStat[] }): ReturnType<typeof h> {
  return h(MetricGrid, {
    items: props.items.map(item => ({ ...item, weight: 500 as const, wrap: true }))
  })
}

/** 概览顶部摘要卡：状态 + 主标题 + 耗时；副标题（调用身份）与三格事实条分行。 */
function SummaryCard(props: {
  readonly kind: 'call' | 'step'
  readonly status: string
  readonly blockKind?: string
  readonly title: string
  readonly subtitle?: string
  readonly side?: ReactNode
  readonly stats: readonly SummaryStat[]
}): ReturnType<typeof h> {
  return h(
    'section',
    { style: cardStyle },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
      h(StatusPill, {
        kind: props.kind,
        status: props.status,
        ...(props.blockKind === undefined ? {} : { blockKind: props.blockKind })
      }),
      h('span', { style: { flex: 1, minWidth: 0, ...ellipsisStyle } },
        h(Text, { size: 15, weight: 500 }, props.title)),
      props.side ?? null
    ),
    props.subtitle === undefined
      ? null
      : h('div', { style: { minWidth: 0, ...ellipsisStyle } },
          h(Text, { size: 12, tone: 'secondary' }, props.subtitle)),
    h(
      'div',
      { style: { paddingTop: 10, borderTop: hairline } },
      h(SummaryStats, { items: props.stats })
    )
  )
}

/** 概览右上角的主数值：带「耗时」标签，避免只看到一个裸时长。 */
function HeroDuration(props: { readonly durationMs: number | null }): ReturnType<typeof h> | null {
  if (props.durationMs === null) return null
  return h(
    'span',
    { style: { display: 'flex', alignItems: 'baseline', gap: 4, flex: 'none' } },
    h(Text, { size: 12, tone: 'secondary' }, '耗时'),
    h(Text, { size: 13, weight: 500, mono: true, tabular: true, tone: 'secondary' }, formatDuration(props.durationMs))
  )
}

/** 轮次收口：概览页只留一行脚注，不占一个同权重分区。 */
function TurnEndNote(props: { readonly turnEnd?: { readonly reason: string; readonly label: string } }): ReturnType<typeof h> {
  return h(
    'div',
    {
      style: {
        display: 'flex',
        alignItems: 'baseline',
        gap: 6,
        minWidth: 0,
        paddingTop: 10,
        borderTop: hairline
      }
    },
    h(Text, { size: 12, tone: 'secondary' }, '轮次收口'),
    props.turnEnd === undefined
      ? h(Text, { size: 12, tone: 'secondary' }, '尚未收口')
      : h(Text, { size: 12 }, props.turnEnd.label),
    props.turnEnd === undefined
      ? null
      : h(Text, { size: 11, mono: true, tone: 'secondary' }, props.turnEnd.reason)
  )
}

function PlanView(props: { readonly plan: WorksetCallDetail['plan'] }): ReturnType<typeof h> {
  if (props.plan === null) {
    return h(Text, { size: 13, tone: 'secondary' }, '这次调用发生时还没有已生效的方案记录。')
  }
  const fields = props.plan.entry?.fields
  const targets = props.plan.entry?.instances
    ?? (props.plan.entry?.instance === undefined ? [] : [props.plan.entry.instance])
  const targetsText = targets.length === 0
    ? undefined
    : targets.map(target => target.children === undefined || target.children.length === 0
      ? target.id
      : `${target.id}（${target.children.join('、')}）`).join('；')
  const fieldsText = fields === undefined || Object.keys(fields).length === 0
    ? undefined
    : Object.entries(fields).map(([key, value]) => `${key} ${JSON.stringify(value)}`).join(' · ')
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
    h(DetailRows, {
      rows: [
        { label: '修订', value: `r${props.plan.revision} · seq ${props.plan.seq}`, mono: true },
        { label: '环境', value: props.plan.environment.displayName ?? props.plan.environment.id, mono: true },
        { label: '注入', value: props.plan.injected ? '是' : '否' },
        ...(targetsText === undefined ? [] : [{ label: '目标', value: targetsText, mono: true }]),
        ...(props.plan.entry?.recordVisible === undefined
          ? []
          : [{ label: '记录', value: props.plan.entry.recordVisible ? '显示' : '隐藏' }]),
        ...(fieldsText === undefined ? [] : [{ label: '字段', value: fieldsText, mono: true }]),
      ]
    }),
    props.plan.entry?.hint === undefined
      ? null
      : h('div', {
          style: {
            padding: '2px 0 2px 8px',
            borderLeft: `2px solid ${token.borderStrong}`,
            fontSize: 13,
            lineHeight: 1.6,
            color: token.textSecondary,
            overflowWrap: 'anywhere'
          }
        }, `提示：${props.plan.entry.hint}`)
  )
}

function ApprovalsView(props: { readonly approvals: readonly WorksetApprovalView[] }): ReturnType<typeof h> {
  if (props.approvals.length === 0) {
    return h(Text, { size: 13, tone: 'secondary' }, '这次调用没有审批记录。')
  }
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
    props.approvals.map(item =>
      h(Inset, { key: item.id },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
          h(Text, { size: 13, weight: 500 }, APPROVAL_OUTCOME_LABELS[item.outcome] ?? item.outcome),
          h('span', { style: { flex: 1 } }),
          h(Text, { size: 11, mono: true, tone: 'secondary' }, item.id)
        ),
        h('div', { style: { marginTop: 4 } },
          h(Text, { size: 12, tone: 'secondary' }, `等待 ${item.waitMs === null ? '—' : formatDuration(item.waitMs)}${item.reason === undefined ? '' : ` · ${item.reason}`}`))
      )
    )
  )
}

function PtcView(props: { readonly children: readonly WorksetPtcChildView[]; readonly parentCallId?: string }): ReturnType<typeof h> {
  if (props.children.length === 0) {
    return h(Text, { size: 13, tone: 'secondary' }, '这次调用没有 PTC 子调用记录。')
  }
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
    props.parentCallId === undefined
      ? null
      : h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 4, minWidth: 0 } },
          h(Text, { size: 12, tone: 'secondary' }, '父调用'),
          h(Text, { size: 11, mono: true, tone: 'secondary' }, props.parentCallId)),
    props.children.map(child =>
      h(Inset, { key: child.subCallId, style: { display: 'flex', flexDirection: 'column', gap: 5 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
          h('span', { style: { minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: monoFont, fontSize: 12, color: token.textPrimary } }, child.name),
          h(Badge, { text: statusLabel('call', child.status), tone: child.status === 'failed' ? 'error' : child.status === 'success' ? 'success' : 'neutral' }),
          h(Text, { size: 11, mono: true, tone: 'secondary' }, child.subCallId)
        ),
        h('div', { style: { fontFamily: monoFont, fontSize: 11, lineHeight: 1.5, color: token.textSecondary, overflowWrap: 'anywhere' } }, child.argsPreview),
        child.resultPreview === undefined
          ? null
          : h(Text, { size: 13, tone: 'secondary' }, `结果：${child.resultPreview}`)
      )
    )
  )
}

function DeliverablesView(props: {
  readonly items: WorksetCallDetail['context']['deliverables']
  readonly sessionId?: string
}): ReturnType<typeof h> {
  const [error, setError] = useState<string | undefined>()
  if (props.items.length === 0) {
    return h(Text, { size: 13, tone: 'secondary' }, '这次调用没有已交付产物。')
  }
  const open = (item: WorksetCallDetail['context']['deliverables'][number], action: 'open' | 'reveal' = 'open'): void => {
    if (props.sessionId === undefined) return
    const query = new URLSearchParams({
      sessionId: props.sessionId,
      seq: String(item.seq),
      index: String(item.index),
    })
    if (action === 'reveal') query.set('action', 'reveal')
    postNoContent(`/api/present.open?${query.toString()}`)
      .then(() => setError(undefined))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : '打开失败'))
  }
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
    props.items.map((item, index) =>
      h('div', {
        key: `${item.seq}-${item.index}`,
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          gap: 8,
          minWidth: 0,
          padding: '6px 0',
          ...(index === 0 ? null : { borderTop: hairline })
        }
      },
        h('span', { style: { fontSize: 13, lineHeight: 1.5, color: token.textPrimary, overflowWrap: 'anywhere' } }, item.name),
        item.description === undefined ? null : h(Text, { size: 13, tone: 'secondary' }, item.description),
        h('span', { style: { flex: 1 } }),
        props.sessionId === undefined ? null : h(Button, {
          variant: 'text',
          onClick: () => open(item),
          children: '打开'
        }),
        props.sessionId === undefined ? null : h(Button, {
          variant: 'text',
          onClick: () => open(item, 'reveal'),
          children: '定位'
        })
      )
    ),
    error === undefined ? null : h(Notice, { text: error, tone: 'error' })
  )
}

function TurnEndView(props: { readonly turnEnd: WorksetCallDetail['context']['turnEnd'] }): ReturnType<typeof h> {
  if (props.turnEnd === undefined) {
    return h(Text, { size: 13, tone: 'secondary' }, '轮次尚未收口。')
  }
  return h(DetailRows, {
    rows: [
      { label: '收口', value: props.turnEnd.label, mono: false },
      { label: '原因码', value: props.turnEnd.reason, mono: true },
    ]
  })
}

function DeclarationView(props: { readonly declaration: WorksetCallDetail['declaration'] }): ReturnType<typeof h> {
  if (props.declaration === null) {
    return h(Text, { size: 13, tone: 'secondary' }, '这次调用发生时没有可用的工具声明。')
  }
  const source = DECLARATION_SOURCE_LABELS[props.declaration.source] ?? props.declaration.source
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
      h(Text, { size: 12, tone: 'secondary' }, '来源'),
      h(Badge, { text: source }),
      props.declaration.headerSeq === undefined
        ? null
        : h('span', { style: { display: 'inline-flex', alignItems: 'baseline', gap: 4 } },
            h(Text, { size: 12, tone: 'secondary' }, '请求头'),
            h(Text, { size: 11, mono: true, tone: 'secondary' }, `#${props.declaration.headerSeq}`))
    ),
    h(DeclarationBlock, {
      description: props.declaration.declaration.description,
      params: declarationParams(props.declaration.declaration),
      label: '调用时点声明 · 只读'
    })
  )
}

function CallFallback(props: { readonly call: HostCall; readonly pluginRef: PluginRef; readonly error: string }): ReturnType<typeof h> {
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h(Notice, { text: `详情暂不可用：${props.error}`, tone: 'warning' }),
    h(Text, { size: 12, tone: 'secondary' }, `${props.pluginRef.displayName} · ${props.call.tool}`),
    h(DetailRows, {
      rows: [
        { label: '状态', value: statusLabel('call', props.call.status) },
        { label: '事件', value: `seq ${props.call.seq} · ${props.call.callId}`, mono: true },
        { label: '耗时', value: props.call.durationMs === null ? undefined : formatDuration(props.call.durationMs) },
        { label: '结果', value: props.call.resultBytes === undefined ? undefined : formatBytes(props.call.resultBytes), mono: true },
      ]
    })
  )
}

function CallOverview(props: {
  readonly detail: WorksetCallDetail
  readonly pluginRef: PluginRef
}): ReturnType<typeof h> {
  const detail = props.detail
  const firstText = detail.result?.blocks.find(block => block.type === 'text')?.text
  const firstTextSafe = firstText === undefined ? undefined : redactText(firstText)
  const title = detail.result?.title ?? detail.call.callTitle ?? detail.call.tool
  return h(
    'div',
    { style: detailBodyStyle },
    h(SummaryCard, {
      kind: 'call',
      status: detail.call.status,
      ...(detail.call.block === undefined ? {} : { blockKind: detail.call.block.kind }),
      title,
      subtitle: `${props.pluginRef.displayName} · ${detail.call.tool}`,
      side: h(HeroDuration, { durationMs: detail.call.durationMs }),
      stats: [
        { label: '轮次', value: `第 ${detail.identity.turn} 轮` },
        { label: '步骤', value: `第 ${detail.identity.step} 步` },
        { label: '序号', value: `#${detail.call.seq}` }
      ]
    }),
    detail.call.block === undefined
      ? null
      : h(Notice, {
          text: `${BLOCK_KIND_LABELS[detail.call.block.kind] ?? detail.call.block.kind}：${detail.call.block.code}`,
          tone: 'error'
        }),
    detail.call.failure?.reason === undefined
      ? null
      : h(Notice, { text: detail.call.failure.reason, tone: detail.call.status === 'failed' ? 'error' : 'warning' }),
    h(DetailSection, {
      title: '调用',
      children: h(DetailRows, {
        rows: [
          { label: 'callId', value: detail.call.callId, mono: true },
          ...(detail.result === null
            ? []
            : [{ label: '结果', value: `${detail.result.blocks.length} 块 · ${formatBytes(detail.result.bytes)}` }]),
          ...(detail.call.failure === undefined
            ? []
            : [{
                label: '失败',
                value: `${detail.call.failure.name}${detail.call.failure.code === undefined ? '' : ` · ${detail.call.failure.code}`}`,
                mono: true
              }]),
        ]
      })
    }),
    h(DetailSection, { title: '方案', children: h(PlanView, { plan: detail.plan }) }),
    firstTextSafe === undefined
      ? null
      : h(DetailSection, {
          title: '结果摘要',
          children: h(Inset, {
            style: {
              fontSize: 13,
              lineHeight: 1.6,
              color: token.textSecondary,
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere'
            }
          }, firstTextSafe.length > 120 ? `${firstTextSafe.slice(0, 119)}…` : firstTextSafe)
        }),
    h(DetailSection, {
      title: '用量',
      description: '整步模型调用用量，不能归因到单次工具。',
      children: h(UsageView, { usage: detail.context.usage })
    }),
    h(TurnEndNote, { turnEnd: detail.context.turnEnd })
  )
}

function CallArgs(props: { readonly detail: WorksetCallDetail }): ReturnType<typeof h> {
  const detail = props.detail
  const args = parseArgs(detail.call.argsText)
  const copy = (text: string): void => { void navigator.clipboard?.writeText(text) }
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, {
      title: '参数原文',
      description: detail.call.argsTruncated
        ? `参数超过 24KB，只显示前段；完整长度 ${formatBytes(detail.call.argsBytes)}。`
        : '工具调用收到的原始参数；JSON 解析失败时保留原文。',
      meta: h(ByteLine, { bytes: detail.call.argsBytes, truncated: detail.call.argsTruncated }),
      children: args.parsed === null && !args.failed
        ? h(Text, { size: 13, tone: 'secondary' }, '无参数')
        : h(ParamBlock, { parsed: args.parsed, raw: detail.call.argsText, parseFailed: args.failed })
    }),
    h(DetailSection, {
      title: '标识',
      children: h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
        h(CopyableRow, { label: 'callId', value: detail.call.callId, onCopy: copy }),
        h(CopyableRow, { label: 'seq', value: String(detail.call.seq), onCopy: copy })
      )
    })
  )
}

export function CallResult(props: { readonly detail: WorksetCallDetail }): ReturnType<typeof h> {
  const detail = props.detail
  const result = detail.result
  const [showRaw, setShowRaw] = useState(false)
  const [full, setFull] = useState(false)
  const [copyNote, setCopyNote] = useState<string | undefined>()
  if (result === null) {
    return h('div', { style: detailBodyStyle },
      h(DetailSection, {
        title: '结果',
        children: h(Text, { size: 13, tone: 'secondary' }, detail.call.status === 'running' ? '等待结果…' : '这次调用没有结果事件。')
      })
    )
  }
  const typed = result.view !== undefined && result.view.card !== 'generic'
  const copyText = resultCopyText(result.blocks)
  const copy = (): void => {
    if (copyText === undefined) return
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      setCopyNote('当前环境不支持剪贴板。')
      return
    }
    void navigator.clipboard.writeText(copyText)
      .then(() => setCopyNote(result.truncated ? '已复制截断后的内容。' : '已复制结果原文。'))
      .catch(() => setCopyNote('复制失败，请手动选择文本。'))
  }
  const body = typed && !showRaw
    ? h(ResultView, { view: result.view! })
    : h(ResultBlockList, { blocks: result.blocks })
  const canFull = result.blocks.length > 0 || typed
  const hasActions = copyText !== undefined || typed || canFull
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, {
      title: result.title ?? '结果',
      meta: h(ByteLine, { bytes: result.bytes, truncated: result.truncated }),
      children: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
        hasActions
          ? h('div', {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
                paddingBottom: 8,
                borderBottom: hairline
              }
            },
              copyText === undefined ? null : h(Button, { variant: 'text', onClick: copy, children: '复制原文' }),
              typed ? h(Button, { variant: 'text', onClick: () => setShowRaw(value => !value), children: showRaw ? '类型卡' : '原始结果' }) : null,
              canFull ? h(Button, { variant: 'text', onClick: () => setFull(true), children: '全屏' }) : null
            )
          : null,
        copyNote === undefined ? null : h(Notice, { text: copyNote, tone: 'neutral' }),
        result.isError
          ? h(Notice, {
              text: result.error === undefined
                ? '结果标记为错误。'
                : `${result.error.name}${result.error.code === undefined ? '' : ` · ${result.error.code}`}${result.error.reason === undefined ? '' : `：${result.error.reason}`}`,
              tone: 'error'
            })
          : null,
        body
      )
    }),
    result.meta === undefined
      ? (result.metaTruncated
          ? h(Notice, { text: `结果投影 meta 原始 ${formatBytes(result.metaBytes)}，超过 8KB 未返回。`, tone: 'warning' })
          : null)
      : h(DetailSection, {
          title: '结果投影 meta',
          description: result.metaTruncated ? `原始 ${formatBytes(result.metaBytes)}，超过 8KB 只显示前段。` : undefined,
          children: h(ParamBlock, {
            parsed: result.meta,
            raw: JSON.stringify(result.meta, null, 2) ?? '',
            parseFailed: false
          })
        }),
    full
      ? h(ResultOverlay, {
          title: result.title ?? '结果全文',
          onClose: () => setFull(false),
          copyText,
          copyTruncated: result.truncated,
          children: h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
            typed ? h(ResultView, { view: result.view! }) : null,
            h(DetailSection, { title: '原始结果', children: h(ResultBlockList, { blocks: result.blocks }) })
          )
        })
      : null
  )
}

function CallContext(props: {
  readonly detail: WorksetCallDetail
  readonly pluginRef?: PluginRef
  readonly sessionId?: string
}): ReturnType<typeof h> {
  const detail = props.detail
  const context = detail.context
  const pluginTools = props.pluginRef?.plugin === 'other' ? [] : props.pluginRef?.tools ?? []
  const headerTools = [...new Set([detail.identity.tool, ...pluginTools])]
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, {
      title: '请求头',
      description: context.headerSeq === undefined ? '调用时点之前没有请求头快照。' : `取 seq ${context.headerSeq} 的请求头摘要；不显示字段值。`,
      meta: context.header === null || context.header.at === null
        ? undefined
        : h(Text, { size: 12, tone: 'secondary' }, `共 ${formatBytes(context.header.totalBytes)}`),
      children: h(HeaderPanel, { header: context.header, tools: headerTools, toolScope: 'plugin' })
    }),
    h(DetailSection, {
      title: '模型路由',
      description: '只显示 5 个标量；不返回 system prompt、工具 schema 或消息正文。',
      children: h(ConfigView, { config: context.config })
    }),
    h(DetailSection, {
      title: '上下文窗口',
      children: context.contextWindow === undefined
        ? h(Text, { size: 13, tone: 'secondary' }, '未记录上下文窗口。')
        : h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6 } },
            h(Text, { size: 13, mono: true, tabular: true }, context.contextWindow.toLocaleString('en-US')),
            h(Text, { size: 12, tone: 'secondary' }, 'tokens')
          )
    }),
    h(DetailSection, {
      title: '调用时点声明',
      description: '调用发生时的工具声明快照；与当前方案不一定相同。',
      children: h(DeclarationView, { declaration: detail.declaration })
    }),
    h(DetailSection, {
      title: '审批',
      meta: h(Text, { size: 12, tone: 'secondary' }, `${context.approvals.length} 条`),
      children: h(ApprovalsView, { approvals: context.approvals })
    }),
    h(DetailSection, {
      title: 'PTC 子调用',
      description: '只展开一层；内层工具不落盘时不伪造子调用。',
      meta: h(Text, { size: 12, tone: 'secondary' }, `${context.ptc.children.length} 个`),
      children: h(PtcView, { children: context.ptc.children, parentCallId: context.ptc.parentCallId })
    }),
    h(DetailSection, {
      title: '交付产物',
      meta: h(Text, { size: 12, tone: 'secondary' }, `${context.deliverables.length} 个`),
      children: h(DeliverablesView, { items: context.deliverables, ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }) })
    }),
    h(DetailSection, { title: '轮次收口', children: h(TurnEndView, { turnEnd: context.turnEnd }) })
  )
}

function StepOverview(props: {
  readonly detail: WorksetStepDetail
  readonly onSelectCall?: (seq: number) => void
}): ReturnType<typeof h> {
  const detail = props.detail
  const knownBytes = detail.calls.length > 1 && detail.calls.every(call => call.resultBytes !== undefined)
    ? detail.calls.reduce((sum, call) => sum + (call.resultBytes ?? 0), 0)
    : undefined
  const callsMeta = `${detail.calls.length} 次${knownBytes === undefined ? '' : ` · ${formatBytes(knownBytes)}`}`
  return h(
    'div',
    { style: detailBodyStyle },
    h(SummaryCard, {
      kind: 'step',
      status: detail.identity.status,
      title: `第 ${detail.identity.step} 步`,
      side: h(HeroDuration, { durationMs: detail.identity.durationMs }),
      stats: [
        { label: '轮次', value: `第 ${detail.identity.turn} 轮` },
        { label: '调用', value: `${detail.calls.length} 次` },
        { label: '上一步', value: detail.previous === null ? '—' : `第 ${detail.previous.step} 步 · ${detail.previous.calls} 次` }
      ]
    }),
    h(DetailSection, {
      title: '用量',
      description: '整步模型调用用量，不能归因到单次工具。',
      children: h(UsageView, { usage: detail.usage })
    }),
    h(DetailSection, {
      title: '本步调用',
      meta: h(Text, { size: 12, tone: 'secondary' }, callsMeta),
      children: detail.calls.length === 0
        ? h(Text, { size: 13, tone: 'secondary' }, '这一步没有调用。')
        : h(StepCallList, { calls: detail.calls, onSelectCall: props.onSelectCall })
    }),
    h(TurnEndNote, { turnEnd: detail.turnEnd })
  )
}

function StepCallList(props: {
  readonly calls: WorksetStepDetail['calls']
  readonly onSelectCall?: (seq: number) => void
  readonly showPreview?: boolean
}): ReturnType<typeof h> {
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
    props.calls.map((call, index) =>
      h(
        'div',
        {
          key: call.seq,
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            minWidth: 0,
            padding: '8px 0',
            ...(index === 0 ? { paddingTop: 0 } : { borderTop: hairline })
          }
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
          h(Badge, { text: statusLabel('call', call.status), tone: statusTone('call', call.status) }),
          h('span', { style: { minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13, lineHeight: 1.5, color: token.textPrimary } },
            call.callTitle ?? `${call.pluginLabel ?? call.plugin} · ${call.tool}`),
          call.resultBytes === undefined ? null : h(Text, { size: 11, mono: true, tone: 'secondary' }, formatBytes(call.resultBytes)),
          props.onSelectCall === undefined
            ? null
            : h(Button, { variant: 'text', onClick: () => props.onSelectCall?.(call.seq), children: '详情' })
        ),
        props.showPreview === true && call.resultPreview !== undefined
          ? h(Inset, {
              style: { fontSize: 13, lineHeight: 1.6, color: token.textSecondary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }
            }, call.resultPreview)
          : null
      )
    )
  )
}

export function StepInput(props: { readonly detail: WorksetStepDetail }): ReturnType<typeof h> {
  const detail = props.detail
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, {
      title: '用户消息',
      description: '最多显示 3 条，每条 2KB；这是本步开始前最近的输入。',
      meta: h(Text, { size: 12, tone: 'secondary' }, `${detail.userMessages.length} 条`),
      children: detail.userMessages.length === 0
        ? h(Text, { size: 13, tone: 'secondary' }, '本步没有用户消息。')
        : h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
            detail.userMessages.map(message =>
              h(Inset, { key: message.seq },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                  h(Text, { size: 11, mono: true, tone: 'secondary' }, `#${message.seq}${message.source === undefined ? '' : ` · ${message.source}`}`),
                  h('span', { style: { flex: 1 } }),
                  message.truncated ? h(Badge, { text: '已截断' }) : null
                ),
                h('div', { style: { marginTop: 5, fontSize: 13, lineHeight: 1.6, color: token.textPrimary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, message.text)
              )
            )
          )
    }),
    h(DetailSection, {
      title: '前一步结果',
      children: detail.previous === null
        ? h(Text, { size: 13, tone: 'secondary' }, '这是第一步。')
        : h(SummaryStats, {
            items: [
              { label: '步骤', value: `第 ${detail.previous.step} 步` },
              { label: '调用', value: `${detail.previous.calls} 次` },
              { label: '失败', value: String(detail.previous.failed) },
              { label: '拦截', value: String(detail.previous.blocked) }
            ]
          })
    }),
    h(DetailSection, {
      title: '本步声明增删',
      meta: h(Text, { size: 12, tone: 'secondary' }, `${detail.injected.length} 项`),
      children: detail.injected.length === 0
        ? h(Text, { size: 13, tone: 'secondary' }, '本步没有工具增删。')
        : h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
            detail.injected.map((item, index) =>
              h('div', {
                key: `${item.seq}-${item.kind}-${item.tool}`,
                style: {
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  minWidth: 0,
                  padding: '6px 0',
                  ...(index === 0 ? null : { borderTop: hairline })
                }
              },
                h(Badge, { text: item.kind === 'addition' ? '增补' : '移除' }),
                h('span', { style: { minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: monoFont, fontSize: 12, color: token.textPrimary } }, item.tool),
                h(Text, { size: 11, mono: true, tone: 'secondary' }, `#${item.seq}`)
              )
            )
          )
    })
  )
}

export function StepResult(props: {
  readonly detail: WorksetStepDetail
  readonly onSelectCall?: (seq: number) => void
}): ReturnType<typeof h> {
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, {
      title: '本步结果',
      description: '结果正文按调用懒加载；这里只给每条调用的结果摘要。',
      meta: h(Text, { size: 12, tone: 'secondary' }, `${props.detail.calls.length} 次`),
      children: props.detail.calls.length === 0
        ? h(Text, { size: 13, tone: 'secondary' }, '这一步没有调用。')
        : h(StepCallList, { calls: props.detail.calls, onSelectCall: props.onSelectCall, showPreview: true })
    })
  )
}

export function StepContext(props: { readonly detail: WorksetStepDetail }): ReturnType<typeof h> {
  const tools = [...new Set(props.detail.calls.map(call => call.tool))]
  const header = props.detail.header
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, {
      title: '请求头',
      description: '字段名与体积，不显示字段值；工具声明按本步调用收窄。',
      meta: header === null || header.at === null
        ? undefined
        : h(Text, { size: 12, tone: 'secondary' }, `共 ${formatBytes(header.totalBytes)}`),
      children: h(HeaderPanel, { header, tools, toolScope: 'step' })
    }),
    h(DetailSection, {
      title: '上下文窗口',
      children: props.detail.contextWindow === undefined
        ? h(Text, { size: 13, tone: 'secondary' }, '未记录上下文窗口。')
        : h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6 } },
            h(Text, { size: 13, mono: true, tabular: true }, props.detail.contextWindow.toLocaleString('en-US')),
            h(Text, { size: 12, tone: 'secondary' }, 'tokens')
          )
    }),
    h(DetailSection, {
      title: '用量',
      description: '整步模型调用用量，不能归因到单次工具。',
      children: h(UsageView, { usage: props.detail.usage })
    }),
    h(DetailSection, { title: '轮次收口', children: h(StepTurnEnd, { turnEnd: props.detail.turnEnd }) })
  )
}

function StepTurnEnd(props: { readonly turnEnd: WorksetStepDetail['turnEnd'] }): ReturnType<typeof h> {
  if (props.turnEnd === undefined) {
    return h(Text, { size: 13, tone: 'secondary' }, '轮次尚未收口。')
  }
  return h(DetailRows, {
    rows: [
      { label: '收口', value: props.turnEnd.label },
      { label: '原因码', value: props.turnEnd.reason, mono: true },
    ]
  })
}

function statusBadge(status: PluginCallView['status']): ReturnType<typeof h> {
  return h(Badge, { text: CALL_STATUS_LABELS[status] ?? status, tone: status === 'failed' || status === 'blocked' ? 'error' : status === 'success' ? 'success' : 'neutral' })
}

function PluginOverview(props: { readonly detail: PluginDetailView }): ReturnType<typeof h> {
  const detail = props.detail
  const entry = detail.entry
  const planEntry = detail.planEntry
  const plannedTargets = planEntry?.instances ?? (planEntry?.instance === undefined ? [] : [planEntry.instance])
  const plannedTargetsText = plannedTargets.length === 0
    ? '未指定'
    : plannedTargets.map(target => target.children === undefined || target.children.length === 0
      ? target.id
      : `${target.id}（${target.children.join('、')}）`).join('；')
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, { title: '插件身份' },
      h(DetailRows, { rows: [
        { label: '插件', value: detail.ref.plugin, mono: true },
        { label: '显示名', value: detail.ref.displayName },
        { label: '分组', value: detail.ref.group },
        { label: '注册来源', value: entry === undefined ? '目录缺失' : entry.registered ? '正式注册' : '自动发现' },
        { label: '可用性', value: entry === undefined ? '未知' : entry.available ? '可用' : '已卸载' },
        { label: '本轮', value: detail.turn === null ? '—' : `第 ${detail.turn} 轮` }
      ] })
    ),
    h(DetailSection, {
      title: '注册声明',
      badge: h(Badge, { text: entry === undefined ? '目录缺失' : `${entry.tools.length} 个工具` })
    },
      entry === undefined
        ? h(Notice, { text: '目录里找不到这个插件；只展示调用记录。', tone: 'warning' })
        : h(DetailRows, { rows: [
            { label: '工具', value: entry.tools.join('、'), mono: true },
            { label: '实例参数', value: entry.instanceArg === undefined ? '未声明' : entry.instanceArg, mono: true },
            { label: '实例', value: entry.instances.length === 0 ? '未声明' : entry.instances.map(item => `${item.label}${item.environment === undefined ? '' : ` · ${item.environment}`}`).join('；') },
            { label: '业务字段', value: entry.fields === undefined || entry.fields.length === 0 ? '无' : entry.fields.map(field => field.label).join('、') }
          ] })
    ),
    h(DetailSection, {
      title: '方案绑定',
      badge: h(Badge, { text: detail.planRevision === null ? '无方案' : `修订 ${detail.planRevision}` })
    },
      planEntry === undefined
        ? h(Notice, { text: '当前方案没有这个插件的条目；本轮可能沿用更早的确认。', tone: 'neutral' })
        : h(DetailRows, { rows: [
            { label: '环境', value: detail.planEnvironment ?? '—' },
            { label: '目标', value: plannedTargetsText, mono: true },
            { label: '记录显示', value: planEntry.recordVisible === false ? '隐藏' : '显示' },
            { label: '提示语', value: planEntry.hint === undefined ? '—' : planEntry.hint }
          ] })
    ),
    h(DetailSection, {
      title: '实际触达实例',
      badge: h(Badge, { text: detail.instanceArg === undefined ? '未声明参数' : detail.instances.length === 0 ? '未读取' : `${detail.instances.length} 个` })
    },
      detail.instanceArg === undefined
        ? h(Notice, { text: '插件没有声明 instanceArg，不能从参数反推实例。', tone: 'neutral' })
        : detail.instances.length === 0
          ? h(Notice, { text: '本次调用参数里没有读到实例值；不猜。', tone: 'warning' })
          : h(DetailRows, { rows: detail.instances.map((instance, index) => ({
              label: `实例 ${index + 1}`,
              value: `${instance.value} ${instance.inPlan ? '· 方案内' : '· 方案外'}`,
              mono: true
            })) })
    ),
    h(DetailSection, { title: '调用统计' },
      h(DetailRows, { rows: [
        { label: '总调用', value: String(detail.totals.calls) },
        { label: '成功', value: String(detail.totals.calls - detail.totals.failed - detail.totals.blocked - detail.totals.interrupted - detail.totals.running) },
        { label: '失败', value: String(detail.totals.failed) },
        { label: '被拦下', value: String(detail.totals.blocked) },
        { label: '中断', value: String(detail.totals.interrupted) },
        { label: '进行中', value: String(detail.totals.running) },
        { label: '累计耗时', value: formatDuration(detail.totals.durationMs) },
        { label: '最长调用', value: detail.longest === null ? '—' : `#${detail.longest.seq} · ${formatDuration(detail.longest.durationMs ?? 0)}` }
      ] })
    )
  )
}

function PluginCalls(props: { readonly detail: PluginDetailView; readonly onSelectCall?: (seq: number) => void }): ReturnType<typeof h> {
  if (props.detail.calls.length === 0) {
    return h('div', { style: detailBodyStyle },
      h(DetailSection, { title: '调用', children: h(Text, { size: 13, tone: 'secondary' }, '本轮没有这个插件的调用。') })
    )
  }
  const visible = props.detail.calls.slice(0, CAP_PLUGIN_CALLS)
  const hidden = props.detail.calls.length - visible.length
  return h(
    'div',
    { style: detailBodyStyle },
    ...visible.map(call => h(DetailSection, {
      key: call.seq,
      title: `#${call.seq} · ${call.tool}`,
      badge: statusBadge(call.status),
      children: h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        props.onSelectCall === undefined
          ? null
          : h(Button, { variant: 'text', onClick: () => props.onSelectCall?.(call.seq), children: '打开调用详情' }),
        h(DetailRows, { rows: [
          { label: '步骤', value: `第 ${call.step} 步` },
          { label: '耗时', value: formatDuration(call.durationMs ?? 0), mono: true },
          { label: '结果', value: call.resultBytes === undefined ? '无结果' : formatBytes(call.resultBytes), mono: true },
          ...(call.blockCode === undefined ? [] : [{ label: '拦截代码', value: call.blockCode, mono: true }]),
          ...(call.failure === undefined ? [] : [{ label: '失败', value: call.failure.reason ?? call.failure.name }]),
        ] })
      )
    })),
    hidden > 0 ? h(Text, { size: 12, tone: 'secondary' }, `另有 ${hidden} 条调用未展开`) : null
  )
}

function PluginPlan(props: { readonly detail: PluginDetailView }): ReturnType<typeof h> {
  const entry = props.detail.planEntry
  const fields = props.detail.entry?.fields ?? []
  return h(
    'div',
    { style: detailBodyStyle },
    h(DetailSection, {
      title: '方案条目',
      badge: h(Badge, { text: props.detail.planRevision === null ? '无方案' : `修订 ${props.detail.planRevision}` })
    },
      entry === undefined
        ? h(Notice, { text: '当前方案没有这个插件的条目。', tone: 'neutral' })
        : h(DetailRows, { rows: [
            { label: '环境', value: props.detail.planEnvironment ?? '—' },
            { label: '实例', value: entry.instance?.id ?? '未指定', mono: true },
            { label: '记录显示', value: entry.recordVisible === false ? '隐藏' : '显示' },
            { label: '提示语', value: entry.hint ?? '—' }
          ] })
    ),
    h(DetailSection, {
      title: '业务字段期望',
      description: '只展示方案期望；单次参数里的实际值请打开调用详情查看。',
      children: fields.length === 0
        ? h(Text, { size: 13, tone: 'secondary' }, '插件没有声明业务字段。')
        : h(DetailRows, { rows: fields.map(field => {
            const value = entry?.fields?.[field.key]
            return {
              label: field.label,
              value: value === undefined
                ? '方案未设置'
                : `${JSON.stringify(value)}（${field.type}${field.required === true ? ' · 必填' : ''}）`,
              mono: true
            }
          }) })
    })
  )
}

export interface RecordInspectorProps {
  readonly level: 'call' | 'step' | 'plugin'
  readonly call: { readonly call: HostCall; readonly pluginRef: PluginRef } | null
  readonly step: RoundStepView | null
  readonly plugin: PluginDetailView | null
  readonly mobile: boolean
  readonly resolve: (tool: string) => PluginRef
  readonly sessionId?: string
  readonly detail?: InspectorDetail
  readonly onRetry: () => void
  readonly onSelectCall?: (seq: number) => void
}

export function RecordInspector(props: RecordInspectorProps): ReturnType<typeof h> {
  const tabs = props.level === 'call' ? CALL_TABS : props.level === 'step' ? STEP_TABS : PLUGIN_TABS
  const [tab, setTab] = useState<InspectorTab>('overview')
  const baseId = useId()
  const panelId = `${baseId}-panel`
  const tabIdOf = (id: InspectorTab): string => `${baseId}-tab-${id}`
  const key = props.level === 'call'
    ? `call-${props.call?.call.seq ?? 'none'}`
    : props.level === 'step'
      ? `step-${props.step?.index ?? 'none'}`
      : `plugin-${props.plugin?.ref.plugin ?? 'none'}`
  const activeTab: InspectorTab = tabs.includes(tab) ? tab : 'overview'

  useEffect(() => { setTab('overview') }, [key])

  const detail = (() => {
    const raw = props.detail ?? { kind: 'loading' as const }
    if (raw.kind !== 'error' || raw.ref === undefined) return raw
    const currentRef = props.level === 'call'
      ? `call:${props.call?.call.seq ?? 'none'}`
      : props.level === 'step'
        ? `step:${props.step?.index ?? 'none'}`
        : `plugin:${props.plugin?.ref.plugin ?? 'none'}`
    return raw.ref === currentRef ? raw : { kind: 'loading' as const }
  })()
  // 选中项切换的瞬间，旧详情不能顶替新调用；宁可让概览闪一下加载态。
  const ready = detail.kind === 'ready'
    ? (props.level === 'call'
        ? (props.call !== null && detail.call?.call.seq === props.call.call.seq ? detail.call : undefined)
        : props.level === 'step'
          ? (props.step !== null && detail.step?.identity.step === props.step.index ? detail.step : undefined)
          : undefined)
    : undefined

  const panel = ((): ReactNode => {
    if (props.level === 'plugin') {
      const plugin = props.plugin
      if (plugin === null) return h(Text, { size: 13, tone: 'secondary' }, '未选中插件')
      if (activeTab === 'calls') return h(PluginCalls, { detail: plugin, onSelectCall: props.onSelectCall })
      if (activeTab === 'plan') return h(PluginPlan, { detail: plugin })
      return h(PluginOverview, { detail: plugin })
    }
    if (props.level === 'call' && props.call === null) return h(Text, { size: 13, tone: 'secondary' }, '未选中调用')
    if (props.level === 'step' && props.step === null) return h(Text, { size: 13, tone: 'secondary' }, '未选中步骤')
    if (detail.kind === 'error') {
      return props.level === 'call' && props.call !== null
        ? h('div', { style: detailBodyStyle },
            h(CallFallback, { call: props.call.call, pluginRef: props.call.pluginRef, error: detail.message }),
            h(Button, { variant: 'secondary', onClick: props.onRetry, children: '重试' }))
        : h('div', { style: detailBodyStyle },
            h(Notice, { text: `详情暂不可用：${detail.message}`, tone: 'warning' }),
            h(Button, { variant: 'secondary', onClick: props.onRetry, children: '重试' }))
    }
    if (ready === undefined) {
      return h('div', { style: detailBodyStyle },
        h(Skeleton, { rows: 4, height: 16 }),
        h(Text, { size: 13, tone: 'secondary' }, '正在取详情…'))
    }
    if (props.level === 'call') {
      const call = ready as WorksetCallDetail
      if (activeTab === 'overview') return h(CallOverview, { detail: call, pluginRef: props.call!.pluginRef })
      if (activeTab === 'args' || activeTab === 'input') return h(CallArgs, { detail: call })
      if (activeTab === 'result') return h(CallResult, { detail: call })
      return h(CallContext, { detail: call, pluginRef: props.call!.pluginRef, ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }) })
    }
    const step = ready as WorksetStepDetail
    if (activeTab === 'overview') return h(StepOverview, { detail: step, onSelectCall: props.onSelectCall })
    if (activeTab === 'input') return h(StepInput, { detail: step })
    if (activeTab === 'result') return h(StepResult, { detail: step, onSelectCall: props.onSelectCall })
    return h(StepContext, { detail: step })
  })()

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } },
    h(TabBar, {
      tabs: tabs.map(id => ({
        id,
        label: (props.level === 'call' ? TAB_LABEL_CALL : props.level === 'step' ? TAB_LABEL_STEP : TAB_LABEL_PLUGIN)[id]
      })),
      value: activeTab,
      onChange: setTab,
      mobile: props.mobile,
      loadingContext: props.level !== 'plugin' && detail.kind === 'loading',
      panelId,
      tabIdOf
    }),
    h(
      'div',
      {
        id: panelId,
        role: 'tabpanel',
        'aria-labelledby': tabIdOf(activeTab),
        style: { overflow: 'auto', minHeight: 0, flex: 1 }
      },
      panel
    )
  )
}
