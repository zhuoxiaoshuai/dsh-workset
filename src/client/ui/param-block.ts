import { createElement as h, useMemo, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, formatBytes, monoFont, transitionStyle } from './primitives.ts'
import { PARAM_FOLD, SENSITIVE_KEYS } from './metrics.ts'
import { token } from './theme.ts'
import { Skeleton, Text } from './controls.ts'

/**
 * 参数代码块：脱敏 + 折叠。
 *
 * 脱敏是展示层策略，不是存储策略：`tool/call` 记录的是模型原始 arguments 明文，
 * 页面必须自己脱敏。字段名规则 + 插件自报 sensitive。
 * 不提供「显示明文」开关。
 */

/** 判断键名是否敏感。`sensitive` 由插件自报，优先。 */
export function isSensitiveKey(key: string, pluginReported?: boolean): boolean {
  if (pluginReported === true) return true
  const k = key.toLowerCase()
  return SENSITIVE_KEYS.some(s => k === s || k.endsWith(s) || k.includes(s))
}

export interface ParamEntry {
  key: string
  /** 已脱敏的值（敏感字段为 null） */
  value: string | null
  /** 敏感字段的字节数 */
  bytes?: number
  sensitive: boolean
}

/** 把已解析的 JSON 摊平成键值行，脱敏在展示层完成。 */
export function flattenParams(
  value: unknown,
  path: string,
  out: ParamEntry[],
  pluginSensitive: readonly string[] = []
): void {
  if (value === null || typeof value !== 'object') {
    out.push({
      key: path,
      value: typeof value === 'string' ? value : JSON.stringify(value),
      sensitive: false
    })
    return
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => flattenParams(v, `${path}[${i}]`, out, pluginSensitive))
    return
  }
  Object.keys(value as Record<string, unknown>).forEach(k => {
    const v = (value as Record<string, unknown>)[k]
    const p = path ? `${path}.${k}` : k
    if (v !== null && typeof v === 'object') {
      flattenParams(v, p, out, pluginSensitive)
      return
    }
    const sensitive = isSensitiveKey(k, pluginSensitive.indexOf(k) >= 0)
    if (sensitive) {
      const raw = typeof v === 'string' ? v : JSON.stringify(v)
      out.push({ key: p, value: null, bytes: new TextEncoder().encode(raw).length, sensitive: true })
    } else {
      out.push({ key: p, value: typeof v === 'string' ? v : JSON.stringify(v), sensitive: false })
    }
  })
}

export interface ParamBlockProps {
  /** 已解析的参数对象；解析失败时传 null 并给 raw */
  parsed: unknown | null
  raw: string
  parseFailed: boolean
  pluginSensitive?: readonly string[]
  loading?: boolean
  empty?: boolean
}

function redactRaw(text: string): string {
  return text
    .replace(/(authorization|cookie|password|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1: ••••')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ••••')
    .replace(/([?&](?:access_token|token|secret|password|key)=)[^&\s]+/gi, '$1••••')
}

export function ParamBlock(props: ParamBlockProps): ReactElement {
  const [expanded, setExpanded] = useState(false)

  const entries = useMemo(() => {
    if (props.parsed === null || props.parsed === undefined) return []
    const out: ParamEntry[] = []
    flattenParams(props.parsed, '', out, props.pluginSensitive ?? [])
    return out
  }, [props.parsed, props.pluginSensitive])

  const totalBytes = useMemo(() => new TextEncoder().encode(props.raw).length, [props.raw])

  if (props.loading === true) return h(Skeleton, { rows: 3, height: 16 })

  if (props.empty === true || (props.parsed !== null && entries.length === 0)) {
    return h(
      'div',
      { style: blockStyle },
      h(Text, { size: 12, tone: 'secondary' }, '无参数')
    )
  }

  if (props.parseFailed) {
    return h(
      'div',
      { role: 'alert', style: blockStyle },
      h('pre', { style: preStyle }, redactRaw(props.raw)),
      h('div', { style: { marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 } },
        h(Icon, { name: 'warning', size: 12, style: { color: token.textSecondary } }),
        h(Text, { size: 12 }, '无法解析为 JSON，显示原文'))
    )
  }

  const needsFold = entries.length > PARAM_FOLD.maxLines || totalBytes > PARAM_FOLD.maxBytes
  const shown = needsFold && !expanded ? entries.slice(0, PARAM_FOLD.previewLines) : entries
  const restLines = entries.length - shown.length

  return h(
    'div',
    { style: blockStyle },
    h(
      'pre',
      { style: preStyle },
      shown.map((e, i) =>
        h(
          'div',
          { key: i, style: { display: 'flex', gap: 8, whiteSpace: 'pre' } },
          // 键名 500 字重
          h('span', { style: { fontWeight: 500, color: token.textPrimary } }, e.key),
          h('span', { style: { color: token.textSecondary } }, ':'),
          e.sensitive
            ? h(
                'span',
                // •••• 对读屏无意义，必须有 aria-label
                { 'aria-label': `已脱敏，${e.bytes ?? 0} 字节`, style: { color: token.textSecondary } },
                '•••• ',
                h('span', { style: { fontSize: 11 } }, `(${e.bytes ?? 0} 字节)`)
              )
            : h('span', { style: { color: token.textPrimary } }, e.value ?? '')
        )
      )
    ),
    needsFold
      ? h(
          'button',
          {
            type: 'button',
            'aria-expanded': expanded ? 'true' : 'false',
            onClick: () => setExpanded(v => !v),
            style: {
              marginTop: 8,
              height: 24,
              padding: '0 6px',
              border: 'none',
              borderRadius: 'var(--dsw-radius-md, 8px)',
              background: 'transparent',
              color: token.textPrimary,
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer'
            }
          },
          expanded ? '收起' : `… 其余 ${restLines} 行 · ${formatBytes(totalBytes)}`
        )
      : null
  )
}

const blockStyle: CSSProperties = {
  padding: 12,
  borderRadius: 'var(--dsw-radius-md, 8px)',
  background: token.surfaceInset,
  border: `${0.5}px solid ${token.border}`
}

/** 横向滚动，不换行、不省略：截断会造成误判。 */
const preStyle: CSSProperties = {
  margin: 0,
  fontFamily: monoFont,
  fontSize: 12,
  lineHeight: 1.6,
  color: token.textPrimary,
  overflowX: 'auto',
  whiteSpace: 'pre'
}

/* ---------- 事件编号行（可复制的只有 callId / seq / 错误码） ---------- */

export function CopyableRow(props: {
  label: string
  value: string
  onCopy: (text: string) => void
}): ReactElement {
  const [copied, setCopied] = useState(false)
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 8, height: 24 } },
    h(Text, { size: 12, tone: 'secondary' }, props.label),
    h('span', { style: { fontFamily: monoFont, fontSize: 12, color: token.textPrimary } }, props.value),
    h(
      'button',
      {
        type: 'button',
        'aria-label': `复制 ${props.label} ${props.value}`,
        onClick: () => {
          props.onCopy(props.value)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1200)
        },
        style: {
          width: 20,
          height: 20,
          padding: 0,
          border: 'none',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'transparent',
          color: copied ? token.textPrimary : token.textSecondary,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          ...transitionStyle
        }
      },
      h(Icon, { name: copied ? 'check' : 'copy', size: 12 })
    ),
    copied
      ? h('span', { role: 'status', 'aria-live': 'polite' }, h(Text, { size: 12, tone: 'secondary' }, '已复制'))
      : null
  )
}

/* ---------- 声明（只读） ---------- */

export function DeclarationBlock(props: { description: string; params: readonly ParamEntry[]; label?: string }): ReactElement {
  const [open, setOpen] = useState(false)
  return h(
    'div',
    { style: blockStyle },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 4, marginBottom: 8 } },
      h(Icon, { name: 'lock', size: 12, style: { color: token.textSecondary } }),
      h(Text, { size: 12, tone: 'secondary' }, props.label ?? '工具注册时的声明 · 只读')
    ),
    h('p', { style: { margin: '0 0 8px', fontSize: 13, lineHeight: 1.6, color: token.textPrimary } }, props.description),
    // 二级折叠：默认只展开 description，参数表折叠（Phase 2 未决项 H）
    h(
      'button',
      {
        type: 'button',
        'aria-expanded': open ? 'true' : 'false',
        onClick: () => setOpen(v => !v),
        style: {
          height: 24,
          padding: '0 6px',
          border: 'none',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'transparent',
          color: token.textPrimary,
          fontSize: 13,
          fontWeight: 500,
          cursor: 'pointer'
        }
      },
      open ? '收起参数表' : `展开参数表（${props.params.length} 项）`
    ),
    open
      ? h(
          'pre',
          { style: { ...preStyle, marginTop: 8 } },
          props.params.map((e, i) =>
            h('div', { key: i, style: { display: 'flex', gap: 8, whiteSpace: 'pre' } },
              h('span', { style: { fontWeight: 500 } }, e.key),
              h('span', { style: { color: token.textSecondary } }, ':'),
              h('span', null, e.value ?? ''))
          )
        )
      : null
  )
}
