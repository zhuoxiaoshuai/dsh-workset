/**
 * 检查器三标签（设计 §5.15）：参数 / 声明 / 请求头。
 *
 * 步骤级第一个标签叫「输入」，列出该步每次调用的参数；调用级叫「参数」。
 * 请求头面板按 D1 口径只渲染字段名与字节数，不渲染值。
 */
import { createElement as h, useEffect, useId, useRef, useState } from 'react'
import type { RoundCallView as HostCall, ToolDeclaration } from '../workset/round.ts'
import type { HeaderSummary } from '../workset/header.ts'
import type { PluginRef } from './catalog.ts'
import { Text } from './ui/controls.ts'
import { METRICS } from './ui/metrics.ts'
import { CopyableRow, DeclarationBlock, ParamBlock, type ParamEntry } from './ui/param-block.ts'
import { formatBytes, monoFont } from './ui/primitives.ts'
import { token } from './ui/theme.ts'

export type InspectorTab = 'input' | 'declaration' | 'header'

const TAB_LABEL_CALL: Record<InspectorTab, string> = { input: '参数', declaration: '声明', header: '请求头' }
const TAB_LABEL_STEP: Record<InspectorTab, string> = { input: '输入', declaration: '声明', header: '请求头' }

function parseArgs(raw: string | undefined): { parsed: unknown | null; failed: boolean } {
  if (raw === undefined || raw === '') return { parsed: null, failed: false }
  try { return { parsed: JSON.parse(raw) as unknown, failed: false } } catch { return { parsed: null, failed: true } }
}

function declarationParams(declaration: ToolDeclaration): ParamEntry[] {
  return declaration.params.map(param => ({
    key: param.name,
    value: `${param.type}${param.required ? ' · 必填' : ' · 可选'}${param.description === undefined ? '' : ` — ${param.description}`}`,
    sensitive: false
  }))
}

/** 标签条：36px（移动 40），选中底 2px 指示条，最小宽 72px。 */
/** 方向键 / Home / End 在标签序列里移动焦点；空序列或单标签不越界。方向键不触发激活。 */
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
  readonly loadingHeader: boolean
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
        borderBottom: `${METRICS.stroke}px solid ${token.border}`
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
            minWidth: 72,
            padding: '0 12px',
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
        tab.id === 'header' && props.loadingHeader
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

function HeaderPanel(props: {
  readonly header: HeaderSummary | null
  readonly loading: boolean
}): ReturnType<typeof h> {
  if (props.loading) {
    return h('div', { style: { padding: 16 } }, h(Text, { size: 12, tone: 'secondary' }, '正在取请求头…'))
  }
  const header = props.header
  if (header === null || header.at === null) {
    return h('div', { style: { padding: 16 } }, h(Text, { size: 12, tone: 'secondary' }, '这一轮还没有请求头快照。'))
  }
  return h(
    'div',
    { style: { padding: 16, display: 'flex', flexDirection: 'column', gap: 8 } },
    h(Text, { size: 12, tone: 'secondary' }, `字段名与体积 · 共 ${formatBytes(header.totalBytes)} · 不显示字段值`),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
      header.fields.map(field =>
        h('div', { key: field.path, style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
          h('span', { style: { fontFamily: monoFont, fontSize: 12, color: token.textPrimary } }, field.path),
          h('span', { style: { flex: 1 } }),
          h(Text, { size: 11, mono: true, tabular: true, tone: 'secondary' }, formatBytes(field.bytes))
        )
      )
    ),
    h(Text, { size: 12, tone: 'secondary' }, `工具声明 ${header.toolCount} 项`),
    header.tools.length === 0
      ? null
      : h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          header.tools.map(tool =>
            h('div', { key: tool.name, style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
              h('span', { style: { fontFamily: monoFont, fontSize: 12, color: token.textSecondary } }, tool.name),
              h('span', { style: { flex: 1 } }),
              h(Text, { size: 11, mono: true, tabular: true, tone: 'secondary' }, formatBytes(tool.bytes))
            )
          )
        )
  )
}

function CallPanel(props: { readonly call: HostCall; readonly pluginRef: PluginRef }): ReturnType<typeof h> {
  const call = props.call
  const args = parseArgs(call.argsRaw)
  const copy = (text: string): void => { void navigator.clipboard?.writeText(text) }
  return h(
    'div',
    { style: { padding: 16, display: 'flex', flexDirection: 'column', gap: 12 } },
    h(Text, { size: 12, tone: 'secondary' }, `${props.pluginRef.displayName} · ${call.status}`),
    args.parsed === null && !args.failed
      ? h(Text, { size: 12, tone: 'secondary' }, '无参数')
      : h(ParamBlock, { parsed: args.parsed, raw: call.argsRaw ?? '', parseFailed: args.failed }),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
      h(CopyableRow, { label: 'callId', value: call.callId, onCopy: copy }),
      h(CopyableRow, { label: 'seq', value: String(call.seq), onCopy: copy })
    )
  )
}

function StepPanel(props: {
  readonly step: { readonly index: number; readonly status: string; readonly calls: readonly HostCall[] }
  readonly resolve: (tool: string) => PluginRef
}): ReturnType<typeof h> {
  return h(
    'div',
    { style: { padding: 16, display: 'flex', flexDirection: 'column', gap: 12 } },
    h(Text, { size: 13, weight: 500 }, `第 ${props.step.index} 步 · ${props.step.calls.length} 次调用`),
    props.step.calls.length === 0
      ? h(Text, { size: 12, tone: 'secondary' }, '这一步没有调用。')
      : props.step.calls.map(call => {
          const args = parseArgs(call.argsRaw)
          return h(
            'div',
            { key: call.seq, style: { display: 'flex', flexDirection: 'column', gap: 6 } },
            h(Text, { size: 12, mono: true, tone: 'secondary' }, `${props.resolve(call.tool).displayName} · ${call.tool}`),
            args.parsed === null && !args.failed
              ? h(Text, { size: 12, tone: 'secondary' }, '无参数')
              : h(ParamBlock, { parsed: args.parsed, raw: call.argsRaw ?? '', parseFailed: args.failed })
          )
        })
  )
}

export interface RecordInspectorProps {
  readonly level: 'call' | 'step'
  readonly call: { readonly call: HostCall; readonly pluginRef: PluginRef } | null
  readonly step: { readonly index: number; readonly status: string; readonly calls: readonly HostCall[] } | null
  readonly mobile: boolean
  readonly resolve: (tool: string) => PluginRef
  readonly header: HeaderSummary | null
  readonly headerLoading: boolean
  readonly onRequestHeader: () => void
}

export function RecordInspector(props: RecordInspectorProps): ReturnType<typeof h> {
  const [tab, setTab] = useState<InspectorTab>('input')
  const baseId = useId()
  const panelId = `${baseId}-panel`
  const tabIdOf = (id: InspectorTab): string => `${baseId}-tab-${id}`
  const key = props.level === 'call' ? `call-${props.call?.call.seq ?? 'none'}` : `step-${props.step?.index ?? 'none'}`

  useEffect(() => { setTab('input') }, [key])

  const declarations = (props.level === 'call'
    ? (props.call?.call.declaration === undefined ? [] : [props.call.call.declaration])
    : (props.step?.calls ?? []).flatMap(call => call.declaration === undefined ? [] : [call.declaration]))

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } },
    h(TabBar, {
      tabs: (['input', 'declaration', 'header'] as const).map(id => ({
        id,
        label: (props.level === 'call' ? TAB_LABEL_CALL : TAB_LABEL_STEP)[id]
      })),
      value: tab,
      onChange: next => {
        setTab(next)
        if (next === 'header') props.onRequestHeader()
      },
      mobile: props.mobile,
      loadingHeader: props.headerLoading,
      panelId,
      tabIdOf
    }),
    h(
      'div',
      {
        id: panelId,
        role: 'tabpanel',
        'aria-labelledby': tabIdOf(tab),
        style: { overflow: 'auto', minHeight: 0, flex: 1 }
      },
      tab === 'input'
        ? (props.level === 'call'
            ? (props.call === null ? h(Text, { size: 12, tone: 'secondary' }, '未选中调用') : h(CallPanel, { call: props.call.call, pluginRef: props.call.pluginRef }))
            : (props.step === null ? h(Text, { size: 12, tone: 'secondary' }, '未选中步骤') : h(StepPanel, { step: props.step, resolve: props.resolve })))
        : tab === 'declaration'
          ? (declarations.length === 0
              ? h('div', { style: { padding: 16 } }, h(Text, { size: 12, tone: 'secondary' }, '该工具没有登记声明，或已卸载。'))
              : h('div', { style: { padding: 16, display: 'flex', flexDirection: 'column', gap: 12 } },
                  declarations.map((declaration, index) =>
                    h(DeclarationBlock, { key: index, description: declaration.description, params: declarationParams(declaration) })
                  )))
          : h(HeaderPanel, { header: props.header, loading: props.headerLoading })
    )
  )
}
