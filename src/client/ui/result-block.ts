import { createElement as h } from 'react'
import type { CSSProperties } from 'react'
import type { WorksetResultBlockView } from '../../workset/call-detail.ts'
import { Text } from './controls.ts'
import { METRICS } from './metrics.ts'
import { formatBytes, monoFont } from './primitives.ts'
import { Badge } from './detail-section.ts'
import { token } from './theme.ts'

const SENSITIVE = ['password', 'token', 'secret', 'authorization', 'apikey', 'api_key', 'cookie', 'credential', 'private_key']

function redactJson(value: unknown, depth = 0): unknown {
  if (depth > 5) return '…'
  if (typeof value === 'string') return redactText(value)
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.slice(0, 50).map(item => redactJson(item, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const lower = key.toLowerCase()
    out[key] = SENSITIVE.some(item => lower === item || lower.endsWith(item) || lower.includes(item))
      ? '••••'
      : redactJson(child, depth + 1)
  }
  return out
}

export function redactText(text: string): string {
  return text
    .replace(/(authorization|cookie|password|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1: ••••')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ••••')
    .replace(/([?&](?:access_token|token|secret|password|key)=)[^&\s]+/gi, '$1••••')
}

function displayText(block: WorksetResultBlockView): string | undefined {
  if (block.text === undefined) return undefined
  if (block.format !== 'json') return redactText(block.text)
  try {
    return JSON.stringify(redactJson(JSON.parse(block.text) as unknown), null, 2)
  } catch {
    return redactText(block.text)
  }
}

/** 结果块：只渲染证据，不从插件私有 JSON 里猜语义。 */
export function ResultBlock(props: { readonly block: WorksetResultBlockView }): ReturnType<typeof h> {
  const block = props.block
  if (block.type === 'text') {
    const text = displayText(block)
    return h(
      'div',
      { style: blockStyle },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 } },
        h(Text, { size: 11, mono: true, tone: 'secondary' }, block.format === 'json' ? 'JSON' : '文本'),
        h('span', { style: { flex: 1 } }),
        h(ByteLine, { bytes: block.bytes, truncated: block.truncated })
      ),
      text === undefined
        ? null
        : h('pre', { style: preStyle }, text),
      block.truncated === true
        ? h('div', { style: { marginTop: 6 } }, h(Text, { size: 11, tone: 'secondary' }, '后续内容已截断；详情接口上限 32KB。'))
        : null
    )
  }
  if (block.type === 'image') {
    return h(
      'div',
      { style: blockStyle },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('span', { style: { fontSize: 12, color: token.textPrimary } }, '图片'),
        h('span', { style: { flex: 1 } }),
        h(ByteLine, { bytes: block.bytes })
      ),
      block.url === undefined
        ? h(Text, { size: 11, tone: 'secondary' }, '宿主未提供可读路径，只显示附件元信息。')
        : h(
            'a',
            {
              href: block.url,
              target: '_blank',
              rel: 'noreferrer',
              title: '打开原图',
              style: { display: 'block', margin: '8px 0 6px', lineHeight: 0 }
            },
            h('img', {
              src: block.url,
              alt: block.name ?? '结果图片',
              loading: 'lazy',
              decoding: 'async',
              style: {
                display: 'block',
                maxWidth: '100%',
                maxHeight: 320,
                objectFit: 'contain',
                borderRadius: 'var(--dsw-radius-sm, 6px)',
                border: `${METRICS.stroke}px solid ${token.border}`,
                background: token.surfacePanel
              }
            })
          ),
      h(Text, { size: 12, tone: 'secondary' }, [
        block.name ?? '未命名图片',
        block.width !== undefined && block.height !== undefined ? `${block.width}×${block.height}` : undefined,
        block.mediaType,
      ].filter(Boolean).join(' · ')),
      block.ref === undefined ? null : h('div', { style: { marginTop: 4, fontFamily: monoFont, fontSize: 11, color: token.textSecondary } }, `附件 ${block.ref}`)
    )
  }
  if (block.type === 'file') {
    return h(
      'div',
      { style: blockStyle },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('span', { style: { fontSize: 12, color: token.textPrimary } }, '文件'),
        h('span', { style: { flex: 1 } }),
        h(ByteLine, { bytes: block.bytes })
      ),
      h(Text, { size: 12, tone: 'secondary' }, [block.name ?? '未命名文件', block.mediaType].filter(Boolean).join(' · ')),
      block.ref === undefined ? null : h('div', { style: { marginTop: 4, fontFamily: monoFont, fontSize: 11, color: token.textSecondary } }, `附件 ${block.ref}`)
    )
  }
  return h(
    'div',
    { style: blockStyle },
    h(Text, { size: 12, tone: 'secondary' }, block.text ?? '未知结果块'),
    h(ByteLine, { bytes: block.bytes })
  )
}

export function ResultBlockList(props: { readonly blocks: readonly WorksetResultBlockView[] }): ReturnType<typeof h> {
  if (props.blocks.length === 0) {
    return h(Text, { size: 12, tone: 'secondary' }, '结果没有可展示的块。')
  }
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    props.blocks.map((block, index) => h(ResultBlock, { key: index, block }))
  )
}

/** 用户显式复制时只拼可见文本块，并沿用展示层的脱敏规则。 */
export function resultCopyText(blocks: readonly WorksetResultBlockView[]): string | undefined {
  const parts = blocks
    .filter(block => block.type === 'text')
    .map(displayText)
    .filter((text): text is string => text !== undefined && text.length > 0)
  return parts.length === 0 ? undefined : parts.join('\n\n')
}

const blockStyle: CSSProperties = {
  padding: 10,
  borderRadius: 'var(--dsw-radius-md, 8px)',
  background: token.surfaceInset,
  border: `${METRICS.stroke}px solid ${token.border}`,
}

const preStyle: CSSProperties = {
  margin: 0,
  maxHeight: 360,
  overflow: 'auto',
  fontFamily: monoFont,
  fontSize: 12,
  lineHeight: 1.6,
  color: token.textPrimary,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
}

function ByteLine(props: { readonly bytes: number; readonly truncated?: boolean }): ReturnType<typeof h> {
  return h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
    h(Text, { size: 11, mono: true, tabular: true, tone: 'secondary' }, formatBytes(props.bytes)),
    props.truncated === true ? h(Badge, { text: '已截断' }) : null
  )
}
