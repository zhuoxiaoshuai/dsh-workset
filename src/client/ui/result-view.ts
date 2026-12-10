/**
 * P2 类型化结果卡：消费宿主 `ToolResultView` 的 card/shape/kind，不按插件名分支。
 *
 * 只读展示；原始结果仍由 ResultBlockList 兜底，类型卡不复制正文。
 */
import { createElement as h } from 'react'
import type { ReactNode } from 'react'
import type { WorksetResultView } from '../../workset/call-detail.ts'
import { Text } from './controls.ts'
import { Badge } from './detail-section.ts'
import { formatBytes, monoFont } from './primitives.ts'
import { token } from './theme.ts'

const cardStyle = {
  padding: 10,
  border: '1px solid ' + token.border,
  borderRadius: 'var(--dsw-radius-md, 8px)',
  background: token.surfaceInset,
  display: 'flex',
  flexDirection: 'column' as const,
  gap: 6
}

function header(title: string, badge?: ReactNode): ReturnType<typeof h> {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
    h(Text, { size: 12, weight: 500 }, title),
    h('span', { style: { flex: 1 } }),
    badge ?? null)
}

function pre(text: string): ReturnType<typeof h> {
  return h('pre', {
    style: {
      margin: 0,
      fontFamily: monoFont,
      fontSize: 11,
      lineHeight: 1.55,
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      color: token.textPrimary
    }
  }, text)
}

function terminalView(view: Extract<WorksetResultView, { card: 'terminal' }>): ReturnType<typeof h> {
  const status = view.exitCode === undefined && view.signal === undefined
    ? undefined
    : view.exitCode === undefined ? view.signal : String(view.exitCode)
  return h('div', { style: cardStyle },
    header(view.title ?? '终端', status === undefined ? null : h(Badge, {
      text: status,
      tone: view.exitCode === undefined ? 'error' : view.exitCode === 0 ? 'success' : 'error'
    })),
    view.output === undefined ? null : pre(view.output),
    view.outputTruncated === true ? h(Text, { size: 11, tone: 'secondary' }, '输出已截断') : null
  )
}

function searchView(view: Extract<WorksetResultView, { card: 'search' }>): ReturnType<typeof h> {
  const badge = h(Badge, { text: `${view.total} 条${view.truncated ? ' · 已截断' : ''}`, tone: view.truncated ? 'error' : 'neutral' })
  if (view.shape === 'paths') {
    return h('div', { style: cardStyle },
      header(view.title ?? '搜索路径', badge),
      view.paths.length === 0
        ? h(Text, { size: 12, tone: 'secondary' }, '没有命中路径。')
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
          ...view.paths.map((path, index) => h('div', {
            key: index,
            style: { fontFamily: monoFont, fontSize: 11, color: token.textPrimary, overflowWrap: 'anywhere' }
          }, path)))
    )
  }
  return h('div', { style: cardStyle },
    header(view.title ?? '搜索命中', badge),
    view.files.length === 0
      ? h(Text, { size: 12, tone: 'secondary' }, '没有命中内容。')
      : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        ...view.files.map(file => h('div', { key: file.path, style: { display: 'flex', flexDirection: 'column', gap: 3 } },
          h(Text, { size: 11, mono: true, tone: 'secondary' }, file.path),
          ...file.matches.map(match => h('div', {
            key: `${file.path}:${match.lineNumber}`,
            style: { display: 'flex', gap: 6, fontFamily: monoFont, fontSize: 11, lineHeight: 1.5 }
          },
          h('span', { style: { width: 34, flex: 'none', color: token.textSecondary, textAlign: 'right' } }, String(match.lineNumber)),
          h('span', { style: { overflowWrap: 'anywhere', color: token.textPrimary } }, match.line))
        ))
      ))
  )
}

function readView(view: Extract<WorksetResultView, { card: 'read' }>): ReturnType<typeof h> {
  const truncated = view.lines.length < view.totalLines
  return h('div', { style: cardStyle },
    header(view.title ?? view.path, h(Badge, { text: `${view.lines.length} / ${view.totalLines} 行${truncated ? ' · 截断' : ''}`, tone: truncated ? 'error' : 'neutral' })),
    h(Text, { size: 11, mono: true, tone: 'secondary' }, `${view.path} · 从第 ${view.offset} 行${view.lang === undefined ? '' : ` · ${view.lang}`}`),
    view.lines.length === 0
      ? h(Text, { size: 12, tone: 'secondary' }, '读取窗口为空。')
      : h('div', { style: { display: 'flex', flexDirection: 'column' } },
        ...view.lines.map(line => h('div', { key: line.number, style: { display: 'flex', gap: 8, fontFamily: monoFont, fontSize: 11, lineHeight: 1.55 } },
          h('span', { style: { width: 40, flex: 'none', color: token.textSecondary, textAlign: 'right' } }, String(line.number)),
          h('span', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: token.textPrimary } }, line.text))
        ))
  )
}

function diffView(view: Extract<WorksetResultView, { card: 'diff' }>): ReturnType<typeof h> {
  return h('div', { style: cardStyle },
    header(view.title ?? '文件改动', h(Badge, { text: `${view.diffs.length} 个文件${view.truncated ? ' · 截断' : ''}`, tone: view.truncated ? 'error' : 'neutral' })),
    ...view.diffs.map(diff => h('div', { key: diff.path, style: { display: 'flex', flexDirection: 'column', gap: 4 } },
      h(Text, { size: 11, mono: true, tone: 'secondary' }, diff.path),
      diff.oldText === null
        ? h(Text, { size: 11, tone: 'secondary' }, '新文件')
        : h('details', {},
            h('summary', { style: { cursor: 'pointer', fontSize: 11, color: token.textSecondary } }, '旧文本'),
            pre(diff.oldText)),
      pre(diff.newText),
      diff.truncated === true ? h(Text, { size: 11, tone: 'secondary' }, '改动内容已截断') : null)
    )
  )
}

function webView(view: Extract<WorksetResultView, { card: 'web' }>): ReturnType<typeof h> {
  if (view.kind === 'fetch') {
    return h('div', { style: cardStyle },
      header(view.title ?? '网页抓取', h(Badge, { text: String(view.statusCode), tone: view.statusCode < 400 ? 'success' : 'error' })),
      h(Text, { size: 11, mono: true, tone: 'secondary' }, view.url),
      view.truncated ? h(Text, { size: 11, tone: 'secondary' }, '正文已截断') : null
    )
  }
  return h('div', { style: cardStyle },
    header(view.title ?? '网页搜索', h(Badge, { text: `${view.sources.length} 个来源${view.truncated ? ' · 截断' : ''}`, tone: view.truncated ? 'error' : 'neutral' })),
    view.answer === undefined ? null : pre(view.answer),
    ...view.sources.map(source => h('div', { key: source.url, style: { display: 'flex', flexDirection: 'column', gap: 2 } },
      h('a', {
        href: source.url,
        target: '_blank',
        rel: 'noreferrer',
        style: { fontSize: 12, color: token.textPrimary, overflowWrap: 'anywhere' }
      }, source.title ?? source.url),
      h(Text, { size: 11, mono: true, tone: 'secondary' }, source.url),
      source.snippet === undefined ? null : h(Text, { size: 11, tone: 'secondary' }, source.snippet))
    )
  )
}

export function ResultView(props: { readonly view: WorksetResultView }): ReturnType<typeof h> | null {
  switch (props.view.card) {
    case 'terminal':
      return terminalView(props.view)
    case 'search':
      return searchView(props.view)
    case 'read':
      return readView(props.view)
    case 'diff':
      return diffView(props.view)
    case 'web':
      return webView(props.view)
    default:
      return null
  }
}
