/**
 * 通用业务字段控件。
 *
 * 工作集不认识任何具体插件的业务语义，只按 `fields` 声明渲染控件。
 * 新增控件类型时只改这里；插件无需和工作集一起发版。
 *
 * 版式：标签紧贴控件（6px），说明落在控件下方（4px）并挂到 `aria-describedby`。
 * 说明不再插在标签与控件之间——那会把一组「标签 + 输入」拆成两段，一列字段读起来像文档。
 */
import { createElement as h, useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import type { WorksetFieldDeclaration, WorksetFieldGroup, WorksetFieldOption, WorksetFieldValue } from '../../workset/entries.ts'
import { staticFieldOptions } from '../../workset/entries.ts'
import { METRICS } from './metrics.ts'
import { SwitchControl, Text } from './controls.ts'
import { Icon } from './primitives.ts'
import { HelpTipButton, HelpTipNote } from './help-tip.ts'
import { token } from './theme.ts'
import { TreeSelect, TreeSingleSelect } from './tree-select.ts'

export interface FieldControlsProps {
  readonly fields: readonly WorksetFieldDeclaration[]
  readonly values: Readonly<Record<string, WorksetFieldValue>>
  readonly disabled: boolean
  /** 动态选项按插件 + 字段 key 现查。 */
  readonly plugin?: string
  /** 字段分组卡片；未传/为空时回退到按 field.section 平铺。 */
  readonly groups?: readonly WorksetFieldGroup[]
  /** 面板级批量刷新推下来的选项，按字段 key 取用，优先于 remote/static。 */
  readonly optionsOverride?: Readonly<Record<string, readonly WorksetFieldOption[]>>
  /** 选项已失效的字段 key；命中的字段上方标状态、下方出「清理」。 */
  readonly staleKeys?: readonly string[]
  readonly onClearStale?: () => void
  onChange(key: string, value: WorksetFieldValue | undefined): void
}

/**
 * 控件外观全部交给 `.ws-input` 系列（theme.ts）：描边、hover、placeholder、
 * 禁用态都在 CSS 里，组件不再写内联边框——内联会盖掉 `:hover`。
 * 这里只留布局宽度。
 */
const fillStyle = { width: '100%', boxSizing: 'border-box' } as const

/** 数字框不铺满整行：一个 4 位上限占满 300px 会把整列读成一列空框。 */
const NUMBER_WIDTH = 132

function labelText(field: WorksetFieldDeclaration): string {
  return field.required === true ? `${field.label} *` : field.label
}

/** 字段类型标记：让每一种控件在标签行上就能被认出来，不用先看形状。 */
const TYPE_LABEL: Record<string, string> = {
  text: '文本',
  textarea: '多行',
  json: 'JSON',
  number: '数字',
  select: '枚举',
  switch: '开关',
  'multi-select': '多选',
  checkbox: '多选',
  radio: '单选',
  'tree-select': '资源',
  'tree-multi-select': '资源'
}

function typeBadge(field: WorksetFieldDeclaration): ReactElement | null {
  const label = TYPE_LABEL[field.type]
  return label === undefined
    ? null
    : h('span', { className: 'ws-type', 'aria-hidden': 'true' }, label)
}

function textValue(value: WorksetFieldValue | undefined): string {
  return typeof value === 'string' ? value : ''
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

/** 开关行：标签在左、开关在右；开关本体与检查器里的只读开关同一套（SwitchControl）。 */
function SwitchField(props: {
  id: string
  checked: boolean
  disabled: boolean
  describedBy?: string
  onChange: (next: boolean) => void
}): ReactElement {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minHeight: METRICS.controlHeight } },
    h(SwitchControl, {
      id: props.id,
      checked: props.checked,
      disabled: props.disabled,
      ...(props.describedBy === undefined ? {} : { describedBy: props.describedBy }),
      onChange: props.onChange
    }),
    h(Text, { size: 12, tone: 'secondary' }, props.checked ? '开' : '关')
  )
}

/**
 * 数字：外壳一条描边 + 右端两格 −/+。
 * 原生 spinner 交给 CSS 关掉（`.ws-number`），加减按 min/max 夹紧，越界时按钮自身禁用。
 */
function NumberStepper(props: {
  id: string
  field: WorksetFieldDeclaration
  value: WorksetFieldValue | undefined
  disabled: boolean
  describedBy?: string
  onChange: (next: number | undefined) => void
}): ReactElement {
  const current = typeof props.value === 'number' ? props.value : undefined
  const floor = props.field.min
  const ceil = props.field.max
  const canDown = !props.disabled && (floor === undefined || current === undefined || current - 1 >= floor)
  const canUp = !props.disabled && (ceil === undefined || current === undefined || current + 1 <= ceil)
  /** 按住连发：400ms 后每 60ms 一步。累加值存在 ref 里，不依赖重渲染后的 props。 */
  const acc = useRef<number | null>(null)
  const timer = useRef<number | null>(null)
  const stop = (): void => {
    if (timer.current !== null) { window.clearInterval(timer.current); window.clearTimeout(timer.current); timer.current = null }
  }
  useEffect(() => stop, [])
  const stepOnce = (direction: 1 | -1): void => {
    const base = acc.current ?? current ?? floor ?? 0
    let next = base + direction
    if (floor !== undefined) next = Math.max(floor, next)
    if (ceil !== undefined) next = Math.min(ceil, next)
    acc.current = next
    props.onChange(next)
  }
  const press = (direction: 1 | -1) => (): void => {
    if (props.disabled) return
    acc.current = current ?? floor ?? 0
    stop()
    stepOnce(direction)
    timer.current = window.setTimeout(() => {
      timer.current = window.setInterval(() => stepOnce(direction), 60)
    }, 400)
  }
  return h('div', {
    className: 'ws-stepper',
    'data-disabled': props.disabled ? 'true' : 'false',
    style: { width: NUMBER_WIDTH },
    onPointerLeave: stop,
    onPointerCancel: stop
  },
  h('input', {
    id: props.id,
    className: 'ws-number',
    type: 'number',
    value: current === undefined ? '' : String(current),
    min: floor,
    max: ceil,
    disabled: props.disabled,
    'aria-describedby': props.describedBy,
    onChange: (event: ChangeEvent<HTMLInputElement>) => props.onChange(event.target.value.trim() === '' ? undefined : Number(event.target.value))
  }),
  h('div', { className: 'ws-stepper-keys' },
    h('button', {
      type: 'button',
      'aria-label': `减少${props.field.label}`,
      disabled: !canDown,
      onPointerDown: press(-1),
      onPointerUp: stop,
      onPointerLeave: stop,
      onBlur: stop
    }, h(Icon, { name: 'minus', size: 12 })),
    h('button', {
      type: 'button',
      'aria-label': `增加${props.field.label}`,
      disabled: !canUp,
      onPointerDown: press(1),
      onPointerUp: stop,
      onPointerLeave: stop,
      onBlur: stop
    }, h(Icon, { name: 'plus', size: 12 }))
  ))
}

function SingleSelect(props: {
  id: string
  field: WorksetFieldDeclaration
  value: string
  disabled: boolean
  describedBy?: string
  onChange: (next: string | undefined) => void
}): ReactElement {
  return h('div', { className: 'ws-select-wrap', style: fillStyle },
    h('select', {
      id: props.id,
      className: 'ws-input ws-select',
      value: props.value,
      disabled: props.disabled,
      'aria-describedby': props.describedBy,
      onChange: (event: ChangeEvent<HTMLSelectElement>) => props.onChange(event.target.value === '' ? undefined : event.target.value)
    },
    h('option', { value: '' }, props.field.placeholder ?? '请选择'),
    ...(staticFieldOptions(props.field) ?? []).map(option => h('option', { key: option.value, value: option.value }, option.label ?? option.value))
    ),
    h(Icon, { name: 'chevron', size: 12 })
  )
}

/** 自定义勾选块：原生 checkbox/radio 的默认字形太糙，改用 16px 方块/圆 + 图标。 */
function OptionBox(props: { checked: boolean; disabled: boolean; radio: boolean }): ReactElement {
  return h('span', {
    className: 'ws-check-box',
    'data-radio': props.radio ? 'true' : 'false',
    'aria-hidden': 'true'
  },
  props.checked && !props.radio ? h(Icon, { name: 'check', size: 11 }) : null
  )
}

function MultiSelect(props: { id: string; field: WorksetFieldDeclaration; value: readonly string[]; disabled: boolean; describedBy?: string; onChange: (next: readonly string[]) => void }): ReactElement {
  return h('div', {
    id: props.id,
    role: 'group',
    'aria-label': props.field.label,
    'aria-describedby': props.describedBy,
    style: { display: 'flex', flexDirection: 'column', gap: 8 }
  },
    ...(staticFieldOptions(props.field) ?? []).map(option => {
      const checked = props.value.includes(option.value)
      return h('label', {
        key: option.value,
        className: 'ws-option',
        'data-checked': checked ? 'true' : 'false',
        'data-disabled': props.disabled ? 'true' : 'false'
      },
      h('input', {
        type: 'checkbox',
        className: 'ws-check-input',
        checked,
        disabled: props.disabled,
        onChange: event => {
          const next = event.target.checked
            ? [...props.value, option.value]
            : props.value.filter(item => item !== option.value)
          props.onChange(next)
        }
      }),
      h(OptionBox, { checked, disabled: props.disabled, radio: false }),
      h(Text, { size: 12 }, option.label ?? option.value)
      )
    })
  )
}

/** 勾选态计算在 entries 里（`treeSelectionOf`），前后端共用同一套语义。 */

function RadioGroup(props: { id: string; field: WorksetFieldDeclaration; value: string; disabled: boolean; describedBy?: string; onChange: (next: string | undefined) => void }): ReactElement {
  return h('div', { role: 'radiogroup', id: props.id, 'aria-label': props.field.label, 'aria-describedby': props.describedBy, style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    ...(staticFieldOptions(props.field) ?? []).map(option => {
      const checked = props.value === option.value
      return h('label', {
        key: option.value,
        className: 'ws-option',
        'data-checked': checked ? 'true' : 'false',
        'data-disabled': props.disabled ? 'true' : 'false'
      },
      h('input', {
        type: 'radio',
        className: 'ws-check-input',
        name: props.id,
        value: option.value,
        checked,
        disabled: props.disabled,
        onChange: () => props.onChange(option.value)
      }),
      h(OptionBox, { checked, disabled: props.disabled, radio: true }),
      h(Text, { size: 12 }, option.label ?? option.value)
      )
    })
  )
}

interface FieldShared {
  readonly values: Readonly<Record<string, WorksetFieldValue>>
  readonly disabled: boolean
  readonly plugin?: string
  readonly optionsOverride?: Readonly<Record<string, readonly WorksetFieldOption[]>>
  readonly staleSet: ReadonlySet<string>
  readonly onClearStale?: () => void
  onChange(key: string, value: WorksetFieldValue | undefined): void
}

/** 组合控件不把 label 指到容器：组合自带 aria-label。 */
function hasContainerLabel(field: WorksetFieldDeclaration): boolean {
  return field.type === 'multi-select'
    || field.type === 'checkbox'
    || field.type === 'tree-multi-select'
    || field.type === 'tree-select'
    || field.type === 'radio'
}

function FieldCard(props: { field: WorksetFieldDeclaration; baseId: string; shared: FieldShared }): ReactElement {
  const { field, baseId, shared } = props
  const [tipOpen, setTipOpen] = useState(false)
  const id = `${baseId}-${field.key}`
  const value = shared.values[field.key]
  const disabled = shared.disabled
  const descId = field.description === undefined ? undefined : `${id}-desc`
  const describedBy = descId === undefined ? {} : { describedBy: descId }
  const stale = shared.staleSet.has(field.key)
  const optionOverride = shared.optionsOverride?.[field.key]
  const staleNote = stale
    ? h('div', { role: 'status', style: { fontSize: 12, lineHeight: '18px', color: token.stateError } }, '选项已失效')
    : null
  const clearStale = stale && shared.onClearStale !== undefined
    ? h('button', {
      type: 'button',
      onClick: shared.onClearStale,
      style: {
        alignSelf: 'flex-start',
        padding: 0,
        border: 'none',
        background: 'transparent',
        color: token.textPrimary,
        font: 'inherit',
        fontSize: 12,
        cursor: 'pointer'
      }
    }, '清理')
    : null

  const tip = field.description === undefined
    ? null
    : h(HelpTipButton, {
      id: `${id}-desc`,
      label: field.label,
      open: tipOpen,
      onToggle: () => setTipOpen(current => !current)
    })
  const labelCore = h(
    'span',
    { style: { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 } },
    h(FieldLabel, { field, ...(hasContainerLabel(field) ? {} : { htmlFor: id }) }),
    tip
  )
  const label = h(
    'span',
    { className: 'ws-field-head', style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
    labelCore,
    h('span', { style: { flex: 1, minWidth: 0 } }),
    typeBadge(field)
  )

  if (field.type === 'switch') {
    return h('div', { key: field.key, style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      staleNote,
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('span', { style: { flex: 1, minWidth: 0, display: 'inline-flex', alignItems: 'center', gap: 6 } }, labelCore),
        h(SwitchField, {
          id,
          checked: value === true,
          disabled,
          ...(descId === undefined ? {} : { describedBy: descId }),
          onChange: next => shared.onChange(field.key, next)
        })
      ),
      clearStale
    )
  }

  const textLen = textValue(value).length
  const counter = field.maxLength === undefined
    ? null
    : h('span', { className: 'ws-count', 'aria-hidden': 'true' }, `${textLen}/${field.maxLength}`)
  const wrapClass = counter === null ? 'ws-input-wrap' : 'ws-input-wrap ws-has-count'
  const areaClass = counter === null ? 'ws-input-wrap ws-input-wrap--area' : 'ws-input-wrap ws-input-wrap--area ws-has-count'
  const control = field.type === 'text'
    ? h('div', { className: wrapClass, style: fillStyle },
        h('input', {
          id,
          className: 'ws-input',
          type: 'text',
          value: textValue(value),
          placeholder: field.placeholder ?? '',
          maxLength: field.maxLength,
          disabled,
          'aria-describedby': descId,
          style: fillStyle,
          onChange: (event: ChangeEvent<HTMLInputElement>) => shared.onChange(field.key, event.target.value)
        }),
        counter
      )
    : field.type === 'textarea' || field.type === 'json'
      ? h('div', { className: areaClass, style: fillStyle },
          h('textarea', {
            id,
            className: 'ws-input ws-textarea',
            value: textValue(value),
            placeholder: field.placeholder ?? (field.type === 'json' ? '{ }' : ''),
            maxLength: field.maxLength,
            disabled,
            rows: 3,
            'aria-describedby': descId,
            style: fillStyle,
            onChange: (event: ChangeEvent<HTMLTextAreaElement>) => shared.onChange(field.key, event.target.value)
          }),
          counter
        )
      : field.type === 'number'
        ? h(NumberStepper, {
            id,
            field,
            value,
            disabled,
            ...describedBy,
            onChange: next => shared.onChange(field.key, next)
          })
        : field.type === 'select'
          ? h(SingleSelect, {
              id,
              field,
              value: textValue(value),
              disabled,
              ...describedBy,
              onChange: next => shared.onChange(field.key, next)
            })
          : field.type === 'multi-select' || field.type === 'checkbox'
            ? h(MultiSelect, {
                id,
                field,
                value: multiValue(value),
                disabled,
                ...describedBy,
                onChange: next => shared.onChange(field.key, next)
              })
            : field.type === 'tree-multi-select'
              ? h(TreeSelect, {
                  id,
                  field,
                  value: multiValue(value),
                  disabled,
                  ...(shared.plugin === undefined ? {} : { plugin: shared.plugin }),
                  ...describedBy,
                  ...(optionOverride === undefined ? {} : { optionsOverride: optionOverride }),
                  onChange: next => shared.onChange(field.key, next)
                })
              : field.type === 'tree-select'
                ? h(TreeSingleSelect, {
                    id,
                    field,
                    value: textValue(value),
                    disabled,
                    ...(shared.plugin === undefined ? {} : { plugin: shared.plugin }),
                    ...describedBy,
                    ...(optionOverride === undefined ? {} : { optionsOverride: optionOverride }),
                    onChange: next => shared.onChange(field.key, next === '' ? undefined : next)
                  })
                : h(RadioGroup, {
                    id,
                    field,
                    value: textValue(value),
                    disabled,
                    ...describedBy,
                    onChange: next => shared.onChange(field.key, next)
                  })

  const note = field.description === undefined
    ? null
    : h(HelpTipNote, { id: `${id}-desc`, text: field.description, open: tipOpen })

  // 数字补一行取值区间：约束写在控件下面，不用点开「?」才知道边界。
  const range = field.type === 'number' && (field.min !== undefined || field.max !== undefined)
    ? h('span', { className: 'ws-meta' }, `${field.min ?? '不限'} – ${field.max ?? '不限'}`)
    : null

  return h('div', { key: field.key, style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 } },
    staleNote,
    label,
    control,
    range,
    note,
    clearStale
  )
}

/** 分组卡片：标题 + 说明 + 组内网格；collapsible 时标题行可折叠，展开态记在组件内。 */
function GroupCard(props: { group: WorksetFieldGroup; fields: readonly WorksetFieldDeclaration[]; baseId: string; shared: FieldShared }): ReactElement {
  const { group, fields, baseId, shared } = props
  const [open, setOpen] = useState(true)
  const twoColumns = group.columns === 2
  const header = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
    group.label === undefined && group.description === undefined
      ? null
      : h(
        group.collapsible === true ? 'button' : 'div',
        {
          ...(group.collapsible === true ? {
            type: 'button',
            'aria-expanded': open ? 'true' : 'false',
            onClick: () => setOpen(current => !current)
          } : {}),
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            alignItems: 'flex-start',
            padding: 0,
            border: 'none',
            background: 'transparent',
            cursor: group.collapsible === true ? 'pointer' : 'default',
            textAlign: 'left'
          }
        },
        group.label === undefined
          ? null
          : h('span', { style: { fontSize: 12, fontWeight: 500, lineHeight: '18px', color: token.textPrimary } }, group.label),
        group.description === undefined
          ? null
          : h('span', { style: { fontSize: 12, lineHeight: '18px', color: token.textSecondary } }, group.description)
      )
  )

  const areaStyle = twoColumns
    ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }
    : { display: 'flex', flexDirection: 'column', gap: 12 }

  return h('section', {
    'data-ws-group': group.key,
    'aria-label': group.label ?? group.key,
    // 分组不再是卡中卡：只靠 12px 组标题 + 间距分节，避免检查器里出现三层描边。
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
      minWidth: 0
    }
  },
  header,
  open || group.collapsible !== true
    ? h('div', { style: areaStyle },
      ...fields.map(field => {
        const card = h(FieldCard, { field, baseId, shared })
        return field.span === 2 && twoColumns
          ? h('div', { key: field.key, style: { gridColumn: '1 / -1' } }, card)
          : card
      }))
    : null
  )
}

export function FieldControls(props: FieldControlsProps): ReactElement | null {
  const baseId = useId()
  if (props.fields.length === 0) return null

  const shared: FieldShared = {
    values: props.values,
    disabled: props.disabled,
    ...(props.plugin === undefined ? {} : { plugin: props.plugin }),
    ...(props.optionsOverride === undefined ? {} : { optionsOverride: props.optionsOverride }),
    staleSet: new Set(props.staleKeys ?? []),
    ...(props.onClearStale === undefined ? {} : { onClearStale: props.onClearStale }),
    onChange: props.onChange
  }

  const ordered = props.fields
    .map((field, index) => ({ field, index }))
    .sort((a, b) => (a.field.order ?? 0) - (b.field.order ?? 0) || a.index - b.index)

  const groupDefs = props.groups ?? []
  if (groupDefs.length === 0) {
    // 向后兼容：没有分组声明时按 field.section 平铺，不画卡片。
    const sections = new Map<string, WorksetFieldDeclaration[]>()
    for (const { field } of ordered) {
      const section = field.section ?? ''
      const list = sections.get(section) ?? []
      list.push(field)
      sections.set(section, list)
    }
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 18 } },
      ...[...sections.entries()].map(([section, fields]) => h('div', {
        key: section || '_default',
        style: { display: 'flex', flexDirection: 'column', gap: 14 }
      },
      section === '' ? null : h('div', { style: { marginBottom: -2 } },
        h(Text, { size: 12, weight: 500, tone: 'secondary' }, section)),
      ...fields.map(field => h(FieldCard, { field, baseId, shared }))
      ))
    )
  }

  const defOrder = new Map(groupDefs.map((group, index) => [group.key, index]))
  const validKeys = new Set(groupDefs.map(group => group.key))
  const grouped = new Map<string, WorksetFieldDeclaration[]>()
  const ungrouped: WorksetFieldDeclaration[] = []
  for (const { field } of ordered) {
    if (field.group !== undefined && validKeys.has(field.group)) {
      const list = grouped.get(field.group) ?? []
      list.push(field)
      grouped.set(field.group, list)
    } else {
      ungrouped.push(field)
    }
  }

  const cards = [...groupDefs]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (defOrder.get(a.key) ?? 0) - (defOrder.get(b.key) ?? 0))
    .map(group => h(GroupCard, {
      group,
      fields: grouped.get(group.key) ?? [],
      baseId,
      shared
    }))

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16 } },
    ...cards,
    ungrouped.length === 0
      ? null
      : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 18 } },
        ...ungrouped.map(field => h(FieldCard, { field, baseId, shared })))
  )
}
