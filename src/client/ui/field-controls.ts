/**
 * 通用业务字段控件。
 *
 * 工作集不认识任何具体插件的业务语义，只按 `fields` 声明渲染控件。
 * 新增控件类型时只改这里；插件无需和工作集一起发版。
 *
 * 版式：标签紧贴控件（6px），说明落在控件下方（4px）并挂到 `aria-describedby`。
 * 说明不再插在标签与控件之间——那会把一组「标签 + 输入」拆成两段，一列字段读起来像文档。
 */
import { createElement as h, useId, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import type { WorksetFieldDeclaration, WorksetFieldValue } from '../../workset/entries.ts'
import { METRICS } from './metrics.ts'
import { Text } from './controls.ts'
import { HelpTipButton, HelpTipNote } from './help-tip.ts'
import { token } from './theme.ts'

export interface FieldControlsProps {
  readonly fields: readonly WorksetFieldDeclaration[]
  readonly values: Readonly<Record<string, WorksetFieldValue>>
  readonly disabled: boolean
  onChange(key: string, value: WorksetFieldValue | undefined): void
}

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  minHeight: METRICS.controlHeight,
  padding: '5px 10px',
  border: `${METRICS.stroke}px solid ${token.border}`,
  borderRadius: token.radiusSm,
  background: token.surfacePage,
  color: token.textPrimary,
  fontFamily: 'inherit',
  fontSize: 13,
  lineHeight: 1.5
} as const

/** 冻结/禁用：L2 底 + secondary 文字 + 去描边（不用 opacity，深色下会跌破对比度）。 */
function boxStyle(disabled: boolean) {
  return disabled
    ? { ...inputStyle, background: token.surfaceInset, color: token.textSecondary, border: 'none', cursor: 'not-allowed' }
    : inputStyle
}

/** 数字输入不铺满整行：一个 4 位上限占 300px 会把整列读成空表格。 */
function numberStyle(disabled: boolean) {
  return { ...boxStyle(disabled), width: 120 }
}

function labelText(field: WorksetFieldDeclaration): string {
  return field.required === true ? `${field.label} *` : field.label
}

function textValue(value: WorksetFieldValue | undefined): string {
  return typeof value === 'string' ? value : ''
}

function numberValue(value: WorksetFieldValue | undefined): string {
  return typeof value === 'number' ? String(value) : ''
}

function multiValue(value: WorksetFieldValue | undefined): readonly string[] {
  return Array.isArray(value) ? value : []
}

function FieldLabel(props: { field: WorksetFieldDeclaration; htmlFor?: string }): ReactElement {
  return h('label', {
    ...(props.htmlFor === undefined ? {} : { htmlFor: props.htmlFor }),
    style: { fontSize: 12, fontWeight: 500, lineHeight: '18px', color: token.textPrimary }
  }, labelText(props.field))
}

/** 开关：开=中性反色，关=L2 底 + 描边；禁用不用 opacity。 */
function Switch(props: {
  id: string
  checked: boolean
  disabled: boolean
  describedBy?: string
  onChange: (next: boolean) => void
}): ReactElement {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minHeight: METRICS.controlHeight } },
    h('button', {
      id: props.id,
      type: 'button',
      role: 'switch',
      'aria-checked': props.checked ? 'true' : 'false',
      'aria-describedby': props.describedBy,
      disabled: props.disabled,
      style: {
        position: 'relative',
        width: 32,
        height: 18,
        padding: 0,
        borderRadius: 9,
        background: props.disabled ? token.surfaceInset : props.checked ? token.textPrimary : token.surfaceInset,
        border: props.disabled || !props.checked ? `${METRICS.stroke}px solid ${token.border}` : 'none',
        cursor: props.disabled ? 'not-allowed' : 'pointer',
      },
      onClick: () => { if (!props.disabled) props.onChange(!props.checked) }
    },
    h('span', {
      'aria-hidden': 'true',
      style: {
        position: 'absolute',
        top: 1,
        left: props.checked ? 16 : 1,
        width: 14,
        height: 14,
        borderRadius: 7,
        background: props.disabled ? token.textSecondary : token.surfacePage,
        transition: 'none',
      }
    })
    ),
    h(Text, { size: 12, tone: 'secondary' }, props.checked ? '开' : '关')
  )
}

function SingleSelect(props: {
  id: string
  field: WorksetFieldDeclaration
  value: string
  disabled: boolean
  describedBy?: string
  onChange: (next: string | undefined) => void
}): ReactElement {
  return h('select', {
    id: props.id,
    value: props.value,
    disabled: props.disabled,
    'aria-describedby': props.describedBy,
    style: boxStyle(props.disabled),
    onChange: (event: ChangeEvent<HTMLSelectElement>) => props.onChange(event.target.value === '' ? undefined : event.target.value)
  },
  h('option', { value: '' }, props.field.placeholder ?? '请选择'),
  ...(props.field.options ?? []).map(option => h('option', { key: option.value, value: option.value }, option.label))
  )
}

function MultiSelect(props: { id: string; field: WorksetFieldDeclaration; value: readonly string[]; disabled: boolean; describedBy?: string; onChange: (next: readonly string[]) => void }): ReactElement {
  return h('div', {
    id: props.id,
    role: 'group',
    'aria-label': props.field.label,
    'aria-describedby': props.describedBy,
    style: { display: 'flex', flexDirection: 'column', gap: 6 }
  },
    ...(props.field.options ?? []).map(option => h('label', {
      key: option.value,
      style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: token.textPrimary }
    },
    h('input', {
      type: 'checkbox',
      checked: props.value.includes(option.value),
      disabled: props.disabled,
      onChange: event => {
        const next = event.target.checked
          ? [...props.value, option.value]
          : props.value.filter(item => item !== option.value)
        props.onChange(next)
      }
    }),
    option.label
    ))
  )
}

function RadioGroup(props: { id: string; field: WorksetFieldDeclaration; value: string; disabled: boolean; describedBy?: string; onChange: (next: string | undefined) => void }): ReactElement {
  return h('div', { role: 'radiogroup', id: props.id, 'aria-label': props.field.label, 'aria-describedby': props.describedBy, style: { display: 'flex', flexDirection: 'column', gap: 6 } },
    ...(props.field.options ?? []).map(option => h('label', {
      key: option.value,
      style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: token.textPrimary }
    },
    h('input', {
      type: 'radio',
      name: props.id,
      value: option.value,
      checked: props.value === option.value,
      disabled: props.disabled,
      onChange: () => props.onChange(option.value)
    }),
    option.label
    ))
  )
}

export function FieldControls(props: FieldControlsProps): ReactElement | null {
  const baseId = useId()
  const [openTip, setOpenTip] = useState<string | null>(null)
  if (props.fields.length === 0) return null
  const ordered = props.fields
    .map((field, index) => ({ field, index }))
    .sort((a, b) => (a.field.order ?? 0) - (b.field.order ?? 0) || a.index - b.index)
  const groups = new Map<string, WorksetFieldDeclaration[]>()
  for (const { field } of ordered) {
    const section = field.section ?? ''
    const list = groups.get(section) ?? []
    list.push(field)
    groups.set(section, list)
  }
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 20 } },
    ...[...groups.entries()].map(([section, fields]) => h('div', {
      key: section || '_default',
      style: { display: 'flex', flexDirection: 'column', gap: 18 }
    },
    section === '' ? null : h('div', { style: { marginBottom: -2 } },
      h(Text, { size: 12, weight: 500, tone: 'secondary' }, section)),
    ...fields.map(field => {
      const id = `${baseId}-${field.key}`
      const value = props.values[field.key]
      const disabled = props.disabled
      const descId = field.description === undefined ? undefined : `${id}-desc`
      const describedBy = descId === undefined ? {} : { describedBy: descId }
      const tipOpen = openTip === field.key
      const tip = field.description === undefined
        ? null
        : h(HelpTipButton, {
            id: `${id}-desc`,
            label: field.label,
            open: tipOpen,
            onToggle: () => setOpenTip(current => current === field.key ? null : field.key)
          })
      const note = field.description === undefined
        ? null
        : h(HelpTipNote, { id: `${id}-desc`, text: field.description, open: tipOpen })
      const label = h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0 } },
        h(FieldLabel, {
          field,
          // 多选/复选/单选是组合，标签不指到容器：组合自带 aria-label
          ...(field.type === 'multi-select' || field.type === 'checkbox' || field.type === 'radio' ? {} : { htmlFor: id })
        }),
        tip
      )
      if (field.type === 'switch') {
        return h('div', { key: field.key, style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { flex: 1, minWidth: 0 } }, label),
            h(Switch, {
              id,
              checked: value === true,
              disabled,
              ...(descId === undefined ? {} : { describedBy: descId }),
              onChange: next => props.onChange(field.key, next)
            })
          ),
          note
        )
      }
      return h('div', { key: field.key, style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        label,
        field.type === 'text'
          ? h('input', {
              id,
              type: 'text',
              value: textValue(value),
              placeholder: field.placeholder ?? '',
              maxLength: field.maxLength,
              disabled,
              'aria-describedby': descId,
              style: boxStyle(disabled),
              onChange: (event: ChangeEvent<HTMLInputElement>) => props.onChange(field.key, event.target.value)
            })
          : field.type === 'textarea' || field.type === 'json'
            ? h('textarea', {
                id,
                value: textValue(value),
                placeholder: field.placeholder ?? (field.type === 'json' ? '{ }' : ''),
                maxLength: field.maxLength,
                disabled,
                rows: 3,
                'aria-describedby': descId,
                style: { ...boxStyle(disabled), resize: 'vertical' },
                onChange: (event: ChangeEvent<HTMLTextAreaElement>) => props.onChange(field.key, event.target.value)
              })
            : field.type === 'number'
              ? h('input', {
                  id,
                  type: 'number',
                  value: numberValue(value),
                  min: field.min,
                  max: field.max,
                  disabled,
                  'aria-describedby': descId,
                  style: numberStyle(disabled),
                  onChange: (event: ChangeEvent<HTMLInputElement>) => props.onChange(field.key, event.target.value.trim() === '' ? undefined : Number(event.target.value))
                })
              : field.type === 'select'
                ? h(SingleSelect, {
                    id,
                    field,
                    value: textValue(value),
                    disabled,
                    ...describedBy,
                    onChange: next => props.onChange(field.key, next)
                  })
                : field.type === 'multi-select' || field.type === 'checkbox'
                  ? h(MultiSelect, {
                      id,
                      field,
                      value: multiValue(value),
                      disabled,
                      ...describedBy,
                      onChange: next => props.onChange(field.key, next)
                    })
                  : h(RadioGroup, {
                      id,
                      field,
                      value: textValue(value),
                      disabled,
                      ...describedBy,
                      onChange: next => props.onChange(field.key, next)
                    }),
        note
      )
    })
    ))
  )
}
