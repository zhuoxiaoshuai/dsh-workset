import { createElement as h, useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { Icon, ellipsisStyle, monoFont, sansFont, tabularStyle, transitionStyle, type IconName } from './primitives.ts'
import { METRICS } from './metrics.ts'
import { token } from './theme.ts'

/**
 * 基础控件。
 *
 * 三条硬规则贯穿全部控件：
 *   1. 禁用态不用 opacity（深色下会跌破 4.5:1）—— 一律 muted 底 + secondary 文字。
 *   2. 「选中」必须三通道同时：1px 中性描边 + 底色变化 + aria-current。
 *      宿主 border token 实测 1.09–1.92:1，描边不能作唯一信息通道。
 *   3. 焦点环不自建：宿主 `focus.css` 已全局声明 `:focus-visible` 的 outline，
 *      且已在 `html[data-input-modality='pointer']` 下隐藏。插件只声明 outline-offset。
 */

/* ---------- 文字 ---------- */

/**
 * 字阶（表 A / W-19）：13 是正文，12 是元信息下限，16 只给页标题与对话框标题。
 * 11 只给等宽读数（拉丁数字与标识符），中文一律不上 11。
 */
export function Text(props: {
  children?: ReactNode
  size?: 11 | 12 | 13 | 14 | 15 | 16
  weight?: 400 | 500
  tone?: 'primary' | 'secondary' | 'onColor'
  mono?: boolean
  tabular?: boolean
  lineHeight?: number
  style?: CSSProperties
}): ReactElement {
  const tone = props.tone ?? 'primary'
  const color =
    tone === 'primary' ? token.textPrimary : tone === 'secondary' ? token.textSecondary : token.textOnColor
  return h(
    'span',
    {
      style: {
        fontSize: props.size ?? 13,
        fontWeight: props.weight ?? METRICS.weightRegular,
        lineHeight: props.lineHeight ? `${props.lineHeight}px` : undefined,
        color,
        fontFamily: props.mono ? monoFont : sansFont,
        ...(props.tabular ? tabularStyle : null),
        ...props.style
      }
    },
    props.children
  )
}

/* ---------- 按钮 ---------- */

type ButtonVariant = 'primary' | 'secondary' | 'text' | 'icon'

interface ButtonProps {
  variant: ButtonVariant
  children?: ReactNode
  label?: string
  icon?: IconName
  onClick?: () => void
  disabled?: boolean
  /** 文字按钮的强调色（仅「回到当前」用 business 色）。 */
  accent?: boolean
  /** 加载态：禁用 + 透明度过渡，无位移。 */
  loading?: boolean
  /** 命中区外扩（移动端 ≥44×44），不改视觉尺寸。 */
  hitArea?: number
  ariaCurrent?: boolean
  ariaExpanded?: boolean
  ariaDescribedBy?: string
  style?: CSSProperties
}

export function Button(props: ButtonProps): ReactElement {
  const base: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    border: 'none',
    borderRadius: 'var(--ws-radius-sm)',
    fontFamily: sansFont,
    fontSize: 13,
    fontWeight: METRICS.weightMedium,
    cursor: props.disabled === true ? 'not-allowed' : 'pointer',
    // 非主按钮的底经 `.ws-btn` 的变量给（hover / active 两档），inline 只留兜底值：
    // inline 直写 transparent 会盖掉 :hover，而 `<style>` 缺失时兜底值仍然生效。
    background: props.variant === 'primary' ? token.textPrimary : 'var(--ws-btn-bg, transparent)',
    ...transitionStyle()
  }

  let variant: CSSProperties
  if (props.variant === 'primary') {
    variant = {
      height: METRICS.controlHeight,
      minWidth: 112,
      padding: '0 16px',
      color: token.textOnColor
    }
  } else if (props.variant === 'secondary') {
    variant = {
      height: METRICS.controlHeight,
      minWidth: 64,
      padding: '0 16px',
      border: `${METRICS.stroke}px solid ${token.border}`,
      color: token.textPrimary
    }
  } else if (props.variant === 'text') {
    variant = {
      height: 24,
      padding: '0 6px',
      color: props.accent === true ? token.stateBusiness : token.textPrimary
    }
  } else {
    variant = {
      width: METRICS.iconButton,
      height: METRICS.iconButton,
      padding: 0,
      color: token.textSecondary
    }
  }

  // 禁用态：不用 opacity
  const disabledStyle: CSSProperties =
    props.disabled === true || props.loading === true
      ? props.variant === 'primary'
        ? { background: token.surfaceInset, color: token.textSecondary, border: 'none' }
        : props.variant === 'icon'
          ? { color: token.textSecondary }
          : { color: token.textSecondary, borderColor: token.border, background: 'transparent' }
      : {}

  // 加载态：仅透明度过渡，无位移
  const loadingStyle: CSSProperties = props.loading === true ? { opacity: 0.6 } : {}

  const aria: Record<string, unknown> = {}
  if (props.ariaCurrent === true) aria['aria-current'] = 'true'
  if (props.ariaExpanded !== undefined) aria['aria-expanded'] = props.ariaExpanded
  if (props.ariaDescribedBy) aria['aria-describedby'] = props.ariaDescribedBy

  const content: ReactNode[] = []
  if (props.icon) content.push(h(Icon, { key: 'i', name: props.icon, size: 16 }))
  if (props.children !== undefined && props.children !== null) content.push(props.children)

  return h(
    'button',
    {
      type: 'button',
      className: `ws-btn ws-btn-${props.variant}`,
      disabled: props.disabled === true || props.loading === true,
      'aria-busy': props.loading === true ? 'true' : undefined,
      'aria-label': props.label,
      ...aria,
      style: { ...base, ...variant, ...disabledStyle, ...loadingStyle, ...props.style },
      onClick: props.onClick
    },
    ...content
  )
}

/* ---------- 分段控件 ---------- */

export interface SegmentOption<T extends string> {
  value: T
  label: string
}

export function Segmented<T extends string>(props: {
  options: readonly SegmentOption<T>[]
  value: T
  onChange: (next: T) => void
  label: string
  width?: number
}): ReactElement {
  return h(
    'div',
    {
      role: 'tablist',
      'aria-label': props.label,
      className: 'ws-seg',
      style: {
        display: 'inline-flex',
        padding: 2,
        height: METRICS.controlHeight,
        boxSizing: 'border-box',
        borderRadius: 'var(--ws-radius-sm)',
        background: token.surfaceInset,
        ...(props.width ? { width: props.width } : null)
      }
    },
    props.options.map(opt =>
      h(
        'button',
        {
          key: opt.value,
          type: 'button',
          role: 'tab',
          className: 'ws-seg-item',
          'aria-selected': props.value === opt.value ? 'true' : 'false',
          tabIndex: props.value === opt.value ? 0 : -1,
          style: {
            height: METRICS.controlHeight - 4,
            padding: '0 12px',
            border: 'none',
            borderRadius: 6,
            fontFamily: sansFont,
            fontSize: 13,
            fontWeight: props.value === opt.value ? METRICS.weightMedium : METRICS.weightRegular,
            color: props.value === opt.value ? token.textPrimary : token.textSecondary,
            // 选中 / hover / 按下三档的底由 `.ws-seg-item` 的 `--ws-seg-bg` 给
            background: 'var(--ws-seg-bg, transparent)',
            // 选中段靠「底色 + 字重 + 0.5px 描边」三通道，不靠描边单独承载
            boxShadow: props.value === opt.value ? `inset 0 0 0 ${METRICS.stroke}px ${token.border}` : 'none',
            cursor: 'pointer',
            ...transitionStyle()
          },
          onClick: () => props.onChange(opt.value)
        },
        opt.label
      )
    )
  )
}

/* ---------- 只读开关 ---------- */

export function ReadOnlySwitch(props: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  labelId: string
  descId: string
}): ReactElement {
  const on = props.checked
  const disabled = props.disabled === true
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 8, height: METRICS.controlHeight } },
    h(
      'button',
      {
        type: 'button',
        role: 'switch',
        'aria-checked': on ? 'true' : 'false',
        'aria-labelledby': props.labelId,
        'aria-describedby': props.descId,
        disabled,
        style: {
          position: 'relative',
          width: 32,
          height: 18,
          padding: 0,
          borderRadius: 9,
          // 开：最大对比中性反色；关：inset 底 + 0.5px 描边。不用状态色（只读是策略不是好坏）
          // 冻结/禁用：统一退回 L2 底 + 描边，滑块转 secondary，不靠 opacity 变淡
          background: disabled ? token.surfaceInset : on ? token.textPrimary : token.surfaceInset,
          border: disabled || !on ? `${METRICS.stroke}px solid ${token.border}` : 'none',
          cursor: disabled ? 'not-allowed' : 'pointer',
          ...transitionStyle()
        },
        onClick: () => { if (!disabled) props.onChange(!on) }
      },
      h('span', {
        'aria-hidden': 'true',
        style: {
          position: 'absolute',
          top: 1,
          left: on ? 16 : 1,
          width: 14,
          height: 14,
          borderRadius: 7,
          background: disabled ? token.textSecondary : token.surfacePage,
          // 滑块位移是状态指示不是动画：不做 transition，避免「禁止位移」被违反
          transition: 'none'
        }
      })
    ),
    // 冗余文案：不靠滑块位置单独表达
    h(Text, { size: 12, tone: 'secondary' }, on ? '开' : '关')
  )
}

/* ---------- 下拉（combobox 模式） ---------- */

export interface SelectOption {
  value: string
  label: string
  /** 第二段：实例 id / 环境 id，用 mono 显示 */
  sub?: string
  disabled?: boolean
  disabledReason?: string
}

export function Select(props: {
  options: readonly SelectOption[]
  value: string | null
  onChange: (next: string) => void
  label: string
  placeholder: string
  emptyText?: string
  invalid?: boolean
  errorText?: string
  disabled?: boolean
  width?: number | string
}): ReactElement {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listId = useId()
  const errId = useId()
  const current = props.options.find(o => o.value === props.value) ?? null

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const disabled = props.disabled === true || props.options.length === 0
  const empty = props.options.length === 0

  return h(
    'div',
    { ref: wrapRef, style: { position: 'relative', width: props.width ?? '100%' } },
    h(
      'button',
      {
        ref: triggerRef,
        type: 'button',
        role: 'combobox',
        className: 'ws-input',
        'data-open': open ? 'true' : 'false',
        'aria-expanded': open ? 'true' : 'false',
        'aria-controls': listId,
        'aria-label': props.label,
        'aria-invalid': props.invalid === true ? 'true' : undefined,
        'aria-describedby': props.invalid === true ? errId : undefined,
        disabled,
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          width: '100%',
          height: METRICS.controlHeight,
          padding: '0 8px 0 10px',
          boxSizing: 'border-box',
          borderRadius: 'var(--ws-radius-sm)',
          // 默认底 L0：L2 只用于禁用/冻结，可编辑控件用 L2 会被读成只读。
          // hover / 按下 / 禁用三档由 `.ws-input` 的变量给，inline 只留兜底值。
          background: `var(--ws-input-bg, ${disabled ? token.surfaceInset : token.surfacePage})`,
          border: `${props.invalid === true || open ? METRICS.strokeStrong : METRICS.stroke}px solid var(--ws-input-line, ${
            props.invalid === true ? token.stateError : open ? token.textPrimary : token.border
          })`,
          cursor: disabled ? 'not-allowed' : 'pointer',
          textAlign: 'left',
          ...transitionStyle()
        },
        onClick: () => { if (!disabled) setOpen(v => !v) }
      },
      h(
        'span',
        { style: { ...ellipsisStyle, flex: 1, display: 'flex', alignItems: 'baseline', gap: 8 } },
        empty
          ? h(Text, { size: 13, tone: 'secondary' }, props.emptyText ?? '本插件无目标')
          : current
            ? h(Text, { size: 13, tone: disabled ? 'secondary' : 'primary' }, current.label)
            : h(Text, { size: 13, tone: 'secondary' }, props.placeholder),
        current?.sub ? h(Text, { size: 12, mono: true, tone: 'secondary' }, current.sub) : null
      ),
      h(Icon, {
        name: 'chevron',
        size: 16,
        style: {
          color: token.textSecondary,
          transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
          // 旋转是状态指示，瞬时完成，不做 transition（避免缩放/位移动画）
          transition: 'none'
        }
      })
    ),
    props.invalid === true && props.errorText
      ? h('div', { id: errId, role: 'alert', style: { marginTop: 4 } },
          h(Text, { size: 13 }, props.errorText))
      : null,
    open
      ? h(
          'ul',
          {
            id: listId,
            role: 'listbox',
            'aria-label': props.label,
            style: {
              position: 'absolute',
              top: '100%',
              left: 0,
              right: 0,
              marginTop: 4,
              maxHeight: 240,
              overflowY: 'auto',
              padding: 6,
              margin: 0,
              listStyle: 'none',
              zIndex: 20,
              borderRadius: 'var(--ws-radius-lg)',
              background: token.surfacePanel,
              border: `${METRICS.stroke}px solid ${token.border}`
            }
          },
          props.options.map(opt =>
            h(
              'li',
              { key: opt.value, role: 'presentation' },
              h(
                'button',
                {
                  type: 'button',
                  role: 'option',
                  'aria-selected': opt.value === props.value ? 'true' : 'false',
                  'aria-disabled': opt.disabled === true ? 'true' : undefined,
                  title: opt.disabled === true ? opt.disabledReason : undefined,
                  disabled: opt.disabled === true,
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    width: '100%',
                    height: METRICS.controlHeight,
                    padding: '0 8px',
                    border: 'none',
                    borderRadius: 'var(--ws-radius-sm)',
                    background: 'transparent',
                    textAlign: 'left',
                    cursor: opt.disabled === true ? 'not-allowed' : 'pointer'
                  },
                  onClick: () => {
                    if (opt.disabled === true) return
                    props.onChange(opt.value)
                    setOpen(false)
                    triggerRef.current?.focus()
                  }
                },
                // 选中项：字重 500 + check 图标（不靠色相）
                opt.value === props.value
                  ? h(Icon, { name: 'check', size: 12, style: { color: token.textPrimary } })
                  : h('span', { style: { width: 12, flex: 'none' } }),
                h(Text, { size: 13, weight: opt.value === props.value ? 500 : 400 }, opt.label),
                opt.sub ? h(Text, { size: 12, mono: true, tone: 'secondary' }, opt.sub) : null,
                opt.disabled === true ? h(Text, { size: 12, tone: 'secondary' }, '不可达') : null
              )
            )
          )
        )
      : null
  )
}

/* ---------- 空态 / 骨架 ---------- */

export function MultiSelect(props: {
  options: readonly SelectOption[]
  value: readonly string[]
  onChange: (next: readonly string[]) => void
  label: string
  placeholder: string
  emptyText?: string
  invalid?: boolean
  errorText?: string
  disabled?: boolean
  width?: number | string
}): ReactElement {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listId = useId()
  const errId = useId()
  const selected = props.options.filter(option => props.value.includes(option.value))
  const disabled = props.disabled === true || props.options.length === 0
  const empty = props.options.length === 0
  const summary = selected.length === 0
    ? props.placeholder
    : selected.length <= 2
      ? selected.map(option => option.label).join('、')
      : `已选 ${selected.length} 个`

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = (value: string): void => {
    props.onChange(props.value.includes(value)
      ? props.value.filter(item => item !== value)
      : [...props.value, value])
  }

  return h(
    'div',
    { ref: wrapRef, style: { position: 'relative', width: props.width ?? '100%' } },
    h(
      'button',
      {
        ref: triggerRef,
        type: 'button',
        role: 'combobox',
        className: 'ws-input',
        'data-open': open ? 'true' : 'false',
        'aria-expanded': open ? 'true' : 'false',
        'aria-controls': listId,
        'aria-label': props.label,
        'aria-invalid': props.invalid === true ? 'true' : undefined,
        'aria-describedby': props.invalid === true ? errId : undefined,
        disabled,
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          width: '100%',
          minHeight: METRICS.controlHeight,
          padding: '5px 8px 5px 10px',
          boxSizing: 'border-box',
          borderRadius: 'var(--ws-radius-sm)',
          // 同上：可编辑用 L0，L2 只留给禁用；hover / 按下 / 禁用经 `.ws-input` 的变量
          background: `var(--ws-input-bg, ${disabled ? token.surfaceInset : token.surfacePage})`,
          border: `${props.invalid === true || open ? METRICS.strokeStrong : METRICS.stroke}px solid var(--ws-input-line, ${
            props.invalid === true ? token.stateError : open ? token.textPrimary : token.border
          })`,
          cursor: disabled ? 'not-allowed' : 'pointer',
          textAlign: 'left',
          ...transitionStyle()
        },
        onClick: () => { if (!disabled) setOpen(value => !value) }
      },
      h('span', { style: { ...ellipsisStyle, flex: 1 } },
        h(Text, { size: 13, tone: empty || selected.length === 0 ? 'secondary' : 'primary' },
          empty ? (props.emptyText ?? '没有可选目标') : summary)),
      h(Icon, {
        name: 'chevron',
        size: 16,
        style: {
          color: token.textSecondary,
          transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
          transition: 'none'
        }
      })
    ),
    props.invalid === true && props.errorText
      ? h('div', { id: errId, role: 'alert', style: { marginTop: 4 } },
          h(Text, { size: 13 }, props.errorText))
      : null,
    open
      ? h(
          'div',
          {
            style: {
              position: 'absolute',
              top: '100%',
              left: 0,
              right: 0,
              marginTop: 4,
              zIndex: 20,
              borderRadius: 'var(--ws-radius-lg)',
              background: token.surfacePanel,
              border: `${METRICS.stroke}px solid ${token.border}`,
              overflow: 'hidden'
            }
          },
          h(
            'ul',
            {
              id: listId,
              role: 'listbox',
              'aria-label': props.label,
              'aria-multiselectable': 'true',
              style: { maxHeight: 220, overflowY: 'auto', padding: 6, margin: 0, listStyle: 'none' }
            },
            props.options.map(option =>
              h(
                'li',
                { key: option.value, role: 'presentation' },
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'option',
                    'aria-selected': props.value.includes(option.value) ? 'true' : 'false',
                    'aria-disabled': option.disabled === true ? 'true' : undefined,
                    title: option.disabled === true ? option.disabledReason : undefined,
                    disabled: option.disabled === true,
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      width: '100%',
                      minHeight: METRICS.controlHeight,
                      padding: '4px 8px',
                      border: 'none',
                      borderRadius: 'var(--ws-radius-sm)',
                      background: 'transparent',
                      textAlign: 'left',
                      cursor: option.disabled === true ? 'not-allowed' : 'pointer'
                    },
                    onClick: () => { if (option.disabled !== true) toggle(option.value) }
                  },
                  props.value.includes(option.value)
                    ? h(Icon, { name: 'check', size: 12, style: { color: token.textPrimary } })
                    : h('span', { style: { width: 12, flex: 'none' } }),
                  h(Text, { size: 13, weight: props.value.includes(option.value) ? 500 : 400 }, option.label),
                  option.sub ? h(Text, { size: 12, mono: true, tone: 'secondary' }, option.sub) : null,
                  option.disabled === true ? h(Text, { size: 12, tone: 'secondary' }, '不可达') : null
                )
              )
            )
          ),
          h('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 10px',
              borderTop: `${METRICS.stroke}px solid ${token.border}`
            }
          },
          h('span', { style: { flex: 1 } }, h(Text, { size: 12, tone: 'secondary' }, `已选 ${selected.length} 个`)),
          h(Button, {
            variant: 'text',
            onClick: () => props.onChange([]),
            disabled: props.value.length === 0,
            children: '清空'
          }),
          h(Button, { variant: 'text', onClick: () => setOpen(false), children: '完成' })
          )
        )
      : null
  )
}

/* ---------- 状态容器：空 / 加载 / 错误 / 无权限 ---------- */

/**
 * 四态各用独立容器语义（W-09）：role 与文案前缀分开，不共用一条灰色提示。
 *   空态 `role=status` + 下一步动作；加载态 `role=status` + `aria-busy`；
 *   错误态 `role=alert` +「失败：」结论前缀（状态色不作文字色，深色下不达标）；
 *   无权限 `role=note` +「无权限：」原因前缀，且不渲染任何被禁动作。
 */
export type EmptyTone = 'empty' | 'loading' | 'error' | 'denied'

const EMPTY_TONE = {
  empty: { role: 'status', busy: false, prefix: '' },
  loading: { role: 'status', busy: true, prefix: '加载中' },
  error: { role: 'alert', busy: false, prefix: '失败' },
  denied: { role: 'note', busy: false, prefix: '无权限' }
} as const

export function EmptyState(props: {
  icon: IconName
  text: string
  sub?: string
  action?: ReactNode
  tone?: EmptyTone
}): ReactElement {
  const tone = props.tone ?? 'empty'
  const meta = EMPTY_TONE[tone]
  const head = meta.prefix === '' ? props.text : `${meta.prefix}：${props.text}`
  return h(
    'div',
    {
      role: meta.role,
      'aria-busy': meta.busy ? 'true' : undefined,
      'data-tone': tone,
      className: `ws-state ws-state-${tone}`,
      style: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        padding: 24,
        color: token.textSecondary
      }
    },
    h(Icon, { name: props.icon, size: 16 }),
    // 错误 / 无权限的结论用 primary 文字：状态色当文字色在深色下只有 2.92:1
    h(Text, { size: 13, tone: tone === 'error' || tone === 'denied' ? 'primary' : 'secondary' }, head),
    props.sub ? h(Text, { size: 12, tone: 'secondary' }, props.sub) : null,
    // 无权限不渲染被禁动作
    tone === 'denied' ? null : props.action ?? null
  )
}

/** 骨架：静态，无闪烁动画（Phase 1 §5.16）。 */
export function Skeleton(props: { rows?: number; height?: number }): ReactElement {
  const rows = props.rows ?? 3
  const hgt = props.height ?? 16
  return h(
    'div',
    { role: 'status', 'aria-label': '加载中', 'aria-busy': 'true', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    Array.from({ length: rows }, (_, i) =>
      h('div', {
        key: i,
        'aria-hidden': 'true',
        style: { height: hgt, borderRadius: 4, background: token.surfaceSkeleton, width: i === rows - 1 ? '60%' : '100%' }
      })
    )
  )
}

/* ---------- 统计文本 ---------- */

/** 「3 步 · 22 次调用 · 2 失败」：数字 tabular-nums，中文 sans，分隔符 ` · `。 */
export function StatLine(props: {
  items: readonly { label: string; value: number | string; strong?: boolean; icon?: IconName; tone?: 'error' }[]
}): ReactElement {
  const nodes: ReactNode[] = []
  props.items.forEach((it, i) => {
    if (i > 0) nodes.push(h(Text, { key: `sep${i}`, size: 13, tone: 'secondary' }, ' · '))
    if (it.icon) {
      nodes.push(h(Icon, {
        key: `ic${i}`,
        name: it.icon,
        size: 12,
        style: { color: it.tone === 'error' ? token.stateError : token.textPrimary, display: 'inline-block', marginRight: 4, verticalAlign: '-1px' }
      }))
    }
    nodes.push(h(Text, { key: `v${i}`, size: 13, weight: it.strong === true ? 500 : 400, tabular: true }, String(it.value)))
    nodes.push(h(Text, { key: `l${i}`, size: 13, weight: it.strong === true ? 500 : 400 }, ` ${it.label}`))
  })
  return h('span', { style: { display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap' } }, ...nodes)
}

/* ---------- Tooltip（宿主组件的降级：仅悬停/聚焦时显示） ---------- */

export function Tooltip(props: { text: string; children?: ReactNode; style?: CSSProperties; align?: 'center' | 'right' }): ReactElement {
  const [show, setShow] = useState(false)
  const id = useId()
  const alignRight = props.align === 'right'
  return h(
    'span',
    {
      style: { position: 'relative', display: 'inline-flex', ...props.style },
      'aria-describedby': show ? id : undefined,
      onPointerEnter: () => setShow(true),
      onPointerLeave: () => setShow(false),
      onFocus: () => setShow(true),
      onBlur: () => setShow(false)
    },
    props.children,
    show
      ? h(
          'span',
          {
            id,
            role: 'tooltip',
            style: {
              position: 'absolute',
              bottom: '100%',
              left: alignRight ? 'auto' : '50%',
              right: alignRight ? 0 : 'auto',
              transform: alignRight ? 'none' : 'translateX(-50%)',
              marginBottom: 4,
              maxWidth: 320,
              padding: '4px 8px',
              borderRadius: 'var(--ws-radius-sm)',
              background: token.textPrimary,
              color: token.textOnColor,
              fontSize: 12,
              lineHeight: '18px',
              whiteSpace: 'nowrap',
              zIndex: 30,
              pointerEvents: 'none'
            }
          },
          props.text
        )
      : null
  )
}
