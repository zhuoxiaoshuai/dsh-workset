/**
 * 模板浮层：选模板、存模板、应用前确认差异。
 *
 * 不引入新的页面层级：复用结果浮层，Esc/点遮罩关闭。
 */
import { createElement as h } from 'react'
import type { ReactElement } from 'react'
import { Button, EmptyState, Text } from './controls.ts'
import { ResultOverlay } from './result-overlay.ts'
import { token } from './theme.ts'
import type { TemplateInvalidEntry, TemplateIssue, TemplateList, WorksetTemplate } from '../templates.ts'
import { templateSummary } from '../templates.ts'

export type TemplatePanelMode = 'pick' | 'save' | 'apply'

export function TemplateDialog(props: {
  readonly mode: TemplatePanelMode
  readonly list: TemplateList | null
  readonly loading: boolean
  readonly error: string | null
  readonly name: string
  readonly note: string
  readonly draftCount: number
  readonly applying: { readonly template: WorksetTemplate; readonly issues: readonly TemplateIssue[] } | null
  readonly onClose: () => void
  readonly onName: (value: string) => void
  readonly onNote: (value: string) => void
  readonly onSave: () => void
  readonly onApply: (template: WorksetTemplate) => void
  readonly onDelete: (template: WorksetTemplate) => void
  /** 删除坏条目：按它在 `list.invalid` 里的位置寻址（坏条目没有 id）。 */
  readonly onDeleteInvalid: (position: number) => void
  readonly onConfirmApply: () => void
}): ReactElement {
  const title = props.mode === 'save' ? '保存为模板' : props.mode === 'apply' ? '应用模板' : '从模板开始'
  return ResultOverlay({ title, onClose: props.onClose, children: body(props) })
}

function body(props: Parameters<typeof TemplateDialog>[0]): ReactElement {
  if (props.error !== null) {
    return h('div', {
      role: 'alert',
      style: {
        padding: '8px 10px',
        marginBottom: 10,
        borderRadius: 'var(--ws-radius-sm)',
        border: '1px solid ' + token.stateError,
        background: token.surfaceWarn,
        color: token.stateError,
        fontSize: 12,
      },
    }, props.error)
  }
  if (props.mode === 'save') return saveBody(props)
  if (props.mode === 'apply') return applyBody(props)
  return pickBody(props)
}

function pickBody(props: Parameters<typeof TemplateDialog>[0]): ReactElement {
  if (props.loading) {
    return h('div', { style: rowStyle, children: h(Text, { size: 12, tone: 'secondary' }, '正在读取模板…') })
  }
  const list = props.list
  const invalid = list?.invalid ?? []
  if (list === null || (list.templates.length === 0 && invalid.length === 0)) {
    return h(EmptyState, {
      icon: 'plugin-tool-search',
      text: '还没有模板',
      sub: '先在画布配好插件，再点「保存为模板」；模板按项目目录共享。',
    })
  }
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    h(Text, { size: 11, tone: 'secondary' }, `项目共享 · ${list.storage === 'project' ? '项目目录' : '用户目录（项目不可写）'} · ${list.templates.length} 个模板${invalid.length === 0 ? '' : ` · ${invalid.length} 条不可用`}`),
    ...list.templates.map(template => h(TemplateRow, {
      template,
      onApply: props.onApply,
      onDelete: props.onDelete,
      disabled: props.loading,
    })),
    // 坏条目照样列出来：不展示就只剩「文件里有、界面上没有」，连删都删不掉。
    ...invalid.map((entry, position) => h(InvalidTemplateRow, {
      entry,
      position,
      onDelete: props.onDeleteInvalid,
      disabled: props.loading,
    })))
}

function InvalidTemplateRow(props: {
  readonly entry: TemplateInvalidEntry
  readonly position: number
  readonly onDelete: (position: number) => void
  readonly disabled: boolean
}): ReactElement {
  return h('div', {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      padding: '9px 10px',
      border: '1px dashed ' + token.border,
      borderRadius: 'var(--ws-radius-sm)',
      background: token.surfaceInset,
    },
  },
  h('div', { style: { minWidth: 0, flex: 1 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
      h(Text, { size: 12, weight: 500, tone: 'secondary' }, `第 ${props.position + 1} 条模板不可用`),
      h(Text, { size: 11, tone: 'secondary' }, '不可应用')),
    h(Text, { size: 11, tone: 'secondary', style: { color: token.stateWarn } }, props.entry.reason)),
  h(Button, {
    variant: 'text',
    onClick: () => props.onDelete(props.position),
    disabled: props.disabled,
    children: '删除',
  }))
}

function TemplateRow(props: {
  readonly template: WorksetTemplate
  readonly onApply: (template: WorksetTemplate) => void
  readonly onDelete: (template: WorksetTemplate) => void
  readonly disabled: boolean
}): ReactElement {
  const count = props.template.snapshot.entries.length
  return h('div', {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      padding: '9px 10px',
      border: '1px solid ' + token.border,
      borderRadius: 'var(--ws-radius-sm)',
      background: token.surfacePanel,
    },
  },
  h('div', { style: { minWidth: 0, flex: 1 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
      h(Text, { size: 12, weight: 500 }, props.template.name),
      h(Text, { size: 11, tone: 'secondary' }, `${count} 个插件`)),
    props.template.note === undefined ? null
      : h(Text, { size: 11, tone: 'secondary' }, props.template.note)),
  h(Button, { variant: 'text', onClick: () => props.onDelete(props.template), disabled: props.disabled, children: '删除' }),
  h(Button, { variant: 'secondary', onClick: () => props.onApply(props.template), disabled: props.disabled, children: '应用' }))
}

function saveBody(props: Parameters<typeof TemplateDialog>[0]): ReactElement {
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h(Text, { size: 11, tone: 'secondary' }, `保存当前草稿（${props.draftCount} 个插件）。模板按当前会话的项目目录共享，下个会话可直接选。`),
    h('label', { style: labelStyle },
      h(Text, { size: 11, weight: 500 }, '模板名称'),
      h('input', {
        value: props.name,
        maxLength: 60,
        placeholder: '例如：发布前回归',
        onInput: (event: Event) => props.onName((event.target as HTMLInputElement).value),
        style: inputStyle,
      })),
    h('label', { style: labelStyle },
      h(Text, { size: 11, weight: 500 }, '备注（可选）'),
      h('input', {
        value: props.note,
        maxLength: 200,
        placeholder: '说明这个模板适合什么场景',
        onInput: (event: Event) => props.onNote((event.target as HTMLInputElement).value),
        style: inputStyle,
      })),
    h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 2 } },
      h(Button, { variant: 'secondary', onClick: props.onClose, children: '取消' }),
      h(Button, {
        variant: 'primary',
        onClick: props.onSave,
        disabled: props.loading || props.name.trim() === '' || props.draftCount === 0,
        children: props.loading ? '保存中…' : '保存',
      })))
}

function applyBody(props: Parameters<typeof TemplateDialog>[0]): ReactElement {
  const applying = props.applying
  if (applying === null) return h('div', null)
  const issues = applying.issues
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h(Text, { size: 11, tone: 'secondary' }, `将用模板「${applying.template.name}」替换当前草稿。${templateSummary(issues)}`),
    issues.length === 0 ? null
      : h('div', {
          style: {
            maxHeight: 220,
            overflow: 'auto',
            padding: '8px 10px',
            borderRadius: 'var(--ws-radius-sm)',
            border: '1px solid ' + token.border,
            background: token.surfaceInset,
          },
        },
        ...issues.map((issue, index) => h('div', {
          key: String(index),
          style: { fontSize: 11, lineHeight: '18px', color: issue.kind === 'environment-invalid' ? token.textSecondary : token.stateWarn },
        }, `· ${issue.message}`))),
    h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8 } },
      h(Button, { variant: 'secondary', onClick: props.onClose, children: '取消' }),
      h(Button, { variant: 'primary', onClick: props.onConfirmApply, children: issues.length === 0 ? '应用' : '仍然应用' })))
}

const rowStyle = { padding: '10px 12px' }

const labelStyle = { display: 'flex', flexDirection: 'column' as const, gap: 5 }

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box' as const,
  height: 30,
  padding: '0 8px',
  borderRadius: 'var(--ws-radius-sm)',
  border: '1px solid ' + token.border,
  background: token.surfacePanel,
  color: token.textPrimary,
  fontSize: 12,
  outline: 'none',
}
