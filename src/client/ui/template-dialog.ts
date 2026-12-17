/**
 * 模板浮层：选模板、存模板、应用前确认差异。
 *
 * 不引入新的页面层级：复用结果浮层，Esc/点遮罩关闭。
 */
import { createElement as h, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Button, EmptyState, Text } from './controls.ts'
import { ResultOverlay } from './result-overlay.ts'
import { token } from './theme.ts'
import type { TemplateIssue, TemplateList, WorksetTemplate } from '../templates.ts'
import { templateSummary } from '../templates.ts'

export type TemplatePanelMode = 'pick' | 'save' | 'apply'

interface PickSelection {
  readonly selectedIds: readonly string[]
  readonly onToggle: (id: string) => void
  readonly onToggleAll: (ids: readonly string[]) => void
  readonly onClear: () => void
  readonly fileRef: { readonly current: HTMLInputElement | null }
}

export function TemplateDialog(props: {
  readonly mode: TemplatePanelMode
  readonly list: TemplateList | null
  readonly builtins?: readonly WorksetTemplate[]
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
  readonly onExport: (templates: readonly WorksetTemplate[]) => void
  readonly onImportFiles: (files: readonly File[]) => void
  readonly onConfirmApply: () => void
}): ReactElement {
  const title = props.mode === 'save' ? '保存为模板' : props.mode === 'apply' ? '应用模板' : '从模板开始'
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([])
  const fileRef = useRef<HTMLInputElement | null>(null)
  const selection: PickSelection = {
    selectedIds,
    onToggle: id => setSelectedIds(previous => previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id]),
    onToggleAll: ids => setSelectedIds(previous => {
      const selected = new Set(previous)
      const allSelected = ids.length > 0 && ids.every(id => selected.has(id))
      return allSelected ? previous.filter(id => !ids.includes(id)) : [...new Set([...previous, ...ids])]
    }),
    onClear: () => setSelectedIds([]),
    fileRef,
  }
  return ResultOverlay({ title, onClose: props.onClose, children: body(props, selection) })
}

function errorBanner(message: string): ReactElement {
  return h('div', {
    role: 'alert',
    style: {
      padding: '8px 10px',
      borderRadius: 'var(--ws-radius-sm)',
      border: '1px solid ' + token.stateError,
      background: token.surfaceWarn,
      color: token.stateError,
      fontSize: 12,
    },
  }, message)
}

function body(props: Parameters<typeof TemplateDialog>[0], selection: PickSelection): ReactElement {
  const banner = props.error === null ? null : errorBanner(props.error)
  if (props.mode === 'save') return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } }, banner, saveBody(props))
  if (props.mode === 'apply') return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } }, banner, applyBody(props))
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } }, banner, pickBody(props, selection))
}

function pickBody(props: Parameters<typeof TemplateDialog>[0], selection: PickSelection): ReactElement {
  if (props.loading && props.list === null) {
    return h('div', { style: rowStyle, children: h(Text, { size: 12, tone: 'secondary' }, '正在读取模板…') })
  }
  const list = props.list
  const saved = list?.templates ?? []
  const templates = [...(props.builtins ?? []), ...saved]
  const selectedSet = new Set(selection.selectedIds)
  const selected = templates.filter(template => selectedSet.has(template.id))
  const allSelected = templates.length > 0 && selected.length === templates.length
  const closeLabel = selected.length > 0 ? ` · 已选 ${selected.length} 个` : ''
  const toolbar = list === null
    ? null
    : h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
        h(Text, { size: 11, tone: 'secondary' },
          `${list.storage === 'project' ? '项目目录' : '用户目录'} · ${saved.length} 个已保存模板${closeLabel}`),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          h(Button, {
            variant: 'text',
            onClick: () => selection.onToggleAll(templates.map(template => template.id)),
            disabled: props.loading || templates.length === 0,
            style: { height: 28, padding: '0 8px' },
            children: allSelected ? '取消全选' : '全选',
          }),
          h(Button, {
            variant: 'secondary',
            onClick: () => props.onExport(selected),
            disabled: props.loading || selected.length === 0,
            style: compactButtonStyle,
            children: selected.length === 0 ? '导出所选' : `导出所选（${selected.length}）`,
          }),
          h(Button, {
            variant: 'secondary',
            onClick: () => selection.fileRef.current?.click(),
            disabled: props.loading,
            style: compactButtonStyle,
            children: props.loading ? '处理中…' : '导入模板',
          }),
          h('input', {
            ref: selection.fileRef,
            type: 'file',
            accept: '.json,application/json',
            multiple: true,
            style: { display: 'none' },
            onChange: (event: Event) => {
              const input = event.target as HTMLInputElement
              const files = input.files === null ? [] : Array.from(input.files)
              input.value = ''
              if (files.length === 0) return
              selection.onClear()
              props.onImportFiles(files)
            },
          })))
  if (templates.length === 0) {
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      toolbar,
      h(EmptyState, {
        icon: 'plugin-tool-search',
        text: '还没有模板',
        sub: '先在画布配好插件，再点「保存为模板」；也可以点「导入模板」选择导出的 JSON 文件，支持一次选多个。',
      }))
  }
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    toolbar,
    ...templates.map(template => h(TemplateRow, {
      key: template.id,
      template,
      selected: selectedSet.has(template.id),
      onToggle: () => selection.onToggle(template.id),
      onApply: props.onApply,
      onDelete: props.onDelete,
      disabled: props.loading,
    })))
}

function TemplateRow(props: {
  readonly template: WorksetTemplate
  readonly selected: boolean
  readonly onToggle: () => void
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
  h('input', {
    type: 'checkbox',
    checked: props.selected,
    disabled: props.disabled,
    'aria-label': `选择模板「${props.template.name}」`,
    onChange: props.onToggle,
    style: { margin: 0, flex: 'none', cursor: props.disabled ? 'not-allowed' : 'pointer' },
  }),
  h('div', { style: { minWidth: 0, flex: 1 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
      h(Text, { size: 12, weight: 500 }, props.template.name),
      h(Text, { size: 11, tone: 'secondary' }, props.template.builtin ? `内置 · ${count} 个插件` : `${count} 个插件`)),
    props.template.note === undefined ? null
      : h(Text, { size: 11, tone: 'secondary' }, props.template.note)),
  props.template.builtin ? null
    : h(Button, { variant: 'text', onClick: () => props.onDelete(props.template), disabled: props.disabled, children: '删除' }),
  h(Button, { variant: 'secondary', onClick: () => props.onApply(props.template), disabled: props.disabled, style: compactButtonStyle, children: '应用' }))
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

const compactButtonStyle = { height: 28, minWidth: 0, padding: '0 10px', fontSize: 12 }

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
