import { createElement as h, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Text } from './controls.ts'
import { token } from './theme.ts'

/**
 * 结果全文浮层：900px 只读对话框，Esc 关闭；复制必须是用户显式动作。
 * 外部点击也关闭；点击面板内部不冒泡关闭。
 */
export function ResultOverlay(props: {
  readonly title: string
  readonly children: ReactNode
  readonly onClose: () => void
  readonly copyText?: string
  readonly copyTruncated?: boolean
}): ReturnType<typeof h> {
  const [copyNote, setCopyNote] = useState<string | undefined>()
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        props.onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props.onClose])
  const copy = (): void => {
    if (props.copyText === undefined) return
    if (typeof navigator === 'undefined' || navigator.clipboard === undefined) {
      setCopyNote('当前环境不支持剪贴板。')
      return
    }
    void navigator.clipboard.writeText(props.copyText)
      .then(() => setCopyNote(props.copyTruncated === true ? '已复制截断后的内容。' : '已复制结果原文。'))
      .catch(() => setCopyNote('复制失败，请手动选择文本。'))
  }

  return h(
    'div',
    {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': props.title,
      onClick: (event: MouseEvent) => {
        if (event.target === event.currentTarget) props.onClose()
      },
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 20,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(0, 0, 0, 0.28)',
        boxSizing: 'border-box'
      }
    },
    h(
      'div',
      {
        onClick: (event: MouseEvent) => event.stopPropagation(),
        style: {
          width: 'min(900px, calc(100vw - 32px))',
          maxHeight: 'calc(100vh - 32px)',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          borderRadius: 'var(--ws-radius-lg)',
          border: '1px solid ' + token.border,
          background: token.surfacePanel,
          overflow: 'hidden'
        }
      },
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            borderBottom: '1px solid ' + token.border,
            flex: 'none'
          }
        },
        h(Text, { size: 13, weight: 500 }, props.title),
        copyNote === undefined ? null : h(Text, { size: 12, tone: 'secondary' }, copyNote),
        h('span', { style: { flex: 1 } }),
        props.copyText === undefined ? null : h(Button, { variant: 'text', onClick: copy, children: '复制原文' }),
        h(Button, { variant: 'text', onClick: props.onClose, children: '关闭（Esc）' })
      ),
      h('div', { style: { overflow: 'auto', minHeight: 0, padding: 12 } }, props.children)
    )
  )
}
