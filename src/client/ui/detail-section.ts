import { createElement as h, useId, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Text } from './controls.ts'
import { HelpTipButton, HelpTipNote } from './help-tip.ts'
import { METRICS } from './metrics.ts'
import { formatBytes, monoFont } from './primitives.ts'
import { token } from './theme.ts'

/** 0.5px 分隔线：外卡用 strong，卡内用常规。集中一处，避免各调用点漂移。 */
export const hairline = `${METRICS.stroke}px solid ${token.border}`
export const hairlineStrong = `${METRICS.stroke}px solid ${token.borderStrong}`

/**
 * 详情页的通用分区卡：标题 + 可选徽标 + 右对齐摘要 + 一条 0.5px 分割线 + 子内容。
 * 每一段事实都收在一张卡里，避免标题、值、操作在同一列里平铺。
 * `description` 是可选的说明，收在标题旁的「?」里，不再常驻占行。
 */
export const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
  padding: 12,
  border: hairlineStrong,
  borderRadius: 'var(--ws-radius-md, 8px)',
  background: token.surfacePage
}

export function DetailSection(props: {
  readonly title: string
  readonly badge?: ReactNode
  readonly description?: string
  /** 右对齐的轻摘要（条数、口径）；不承载新事实。 */
  readonly meta?: ReactNode
  readonly children?: ReactNode
}): ReturnType<typeof h> {
  const tipId = useId()
  const [tipOpen, setTipOpen] = useState(false)
  const hasBody = props.children !== undefined
  return h(
    'section',
    { style: cardStyle },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
      h(Text, { size: 13, weight: 500 }, props.title),
      props.description === undefined
        ? null
        : h(HelpTipButton, {
            id: tipId,
            label: props.title,
            open: tipOpen,
            onToggle: () => setTipOpen(value => !value)
          }),
      props.badge ?? null,
      h('span', { style: { flex: 1 } }),
      props.meta ?? null
    ),
    hasBody
      ? h(
          'div',
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              minWidth: 0,
              paddingTop: 10,
              borderTop: hairline
            }
          },
          props.description === undefined
            ? null
            : h(HelpTipNote, { id: tipId, text: props.description, open: tipOpen }),
          props.children
        )
      : null
  )
}

/** 卡内的次级块：消息、结果摘要、审批条目等，只用浅底，不再套第二层边框。 */
export function Inset(props: { readonly children?: ReactNode; readonly style?: CSSProperties }): ReturnType<typeof h> {
  return h(
    'div',
    {
      style: {
        minWidth: 0,
        padding: '8px 10px',
        borderRadius: 6,
        background: token.surfaceInset,
        ...props.style
      }
    },
    props.children
  )
}

export function Badge(props: { readonly text: string; readonly tone?: 'neutral' | 'error' | 'success' }): ReturnType<typeof h> {
  const color = props.tone === 'error'
    ? token.stateError
    : props.tone === 'success'
      ? token.stateSuccess
      : token.textSecondary
  return h(
    'span',
    {
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        height: 18,
        padding: '0 5px',
        border: hairline,
        borderRadius: 4,
        fontFamily: monoFont,
        /* G7：胶囊内会放中文（「已截断」等），中文取 12，11 只留给纯拉丁与数字 */
        fontSize: 12,
        lineHeight: 1,
        color,
        whiteSpace: 'nowrap'
      }
    },
    props.text
  )
}

export function Notice(props: {
  readonly text: string
  readonly tone?: 'neutral' | 'warning' | 'error'
  readonly action?: ReactNode
}): ReturnType<typeof h> {
  const color = props.tone === 'error'
    ? token.stateError
    : props.tone === 'warning'
      ? token.textPrimary
      : token.textSecondary
  return h(
    'div',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 8px',
        border: hairline,
        borderRadius: 'var(--ws-radius-sm)',
        background: token.surfaceInset
      }
    },
    h('span', { style: { flex: 1, fontSize: 13, lineHeight: 1.5, color } }, props.text),
    props.action ?? null
  )
}

export interface DetailRow {
  readonly label: string
  readonly value?: ReactNode
  readonly mono?: boolean
  readonly copy?: string
}

/** 2 列键值行；值缺省时显示 `—`，不把空值当事实。行间用 0.5px 分割线立起定义表。 */
export function DetailRows(props: { readonly rows: readonly DetailRow[] }): ReturnType<typeof h> {
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
    props.rows.map((row, index) =>
      h(
        'div',
        {
          key: index,
          style: {
            display: 'flex',
            gap: 8,
            alignItems: 'baseline',
            minWidth: 0,
            padding: '6px 0',
            ...(index === 0
              ? null
              : { borderTop: hairline })
          }
        },
        h('span', { style: { width: 84, flex: 'none', fontSize: 12, lineHeight: 1.5, color: token.textSecondary } }, row.label),
        row.value === undefined
          ? h(Text, { size: 13, tone: 'secondary' }, '—')
          : h(
              'span',
              {
                style: {
                  minWidth: 0,
                  flex: 1,
                  overflowWrap: 'anywhere',
                  fontFamily: row.mono === true ? monoFont : 'inherit',
                  fontSize: 13,
                  lineHeight: 1.5,
                  color: token.textPrimary
                }
              },
              row.value
            )
      )
    )
  )
}

export function ByteLine(props: { readonly bytes: number; readonly truncated?: boolean }): ReturnType<typeof h> {
  return h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
    h(Text, { size: 11, mono: true, tabular: true, tone: 'secondary' }, formatBytes(props.bytes)),
    props.truncated === true ? h(Badge, { text: '已截断' }) : null
  )
}

export const detailBodyStyle: CSSProperties = {
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 12
}
