/**
 * 空白新会话的「工作集」入口（`conversation.hero.options`）。
 *
 * 宿主的会话页签行只在非空会话显示（`hideChrome: blank`），空白新会话的
 * `conversation.view` 也不挂载，顶部没有「工作集」页签可点。这里在新会话
 * 工作区/预设控件右侧放一个轻量入口，点开后就地浮层设置预设；保存成功或
 * 「返回对话」关闭后回到空白对话，不再在输入框里常驻芯片。
 */
import { createElement as h, useEffect, useRef, useState, type ReactElement, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import { WORKSET_TAB } from '../../action-card.ts'
import { WorksetTheme } from '../host.ts'
import { Page as PlanPage } from '../plan-page.ts'
import { token } from './theme.ts'

export const BLANK_ENTRY_CLASS = 'ws-hero-entry'

function PlanIcon(): ReactElement {
  return h(
    'svg',
    {
      width: 14,
      height: 14,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true'
    },
    h('rect', { x: 2.5, y: 2.5, width: 11, height: 11, rx: 2 }),
    h('path', { d: 'M5.5 6.5h5M5.5 9.5h3' })
  )
}

function BlankOverlay(props: {
  readonly sessionId: string
  readonly onClose: () => void
  readonly dialogRef: RefObject<HTMLDivElement>
}): ReactElement | null {
  const [signal] = useState<AbortSignal>(() => new AbortController().signal)
  if (typeof document === 'undefined') return null
  const pageProps: PluginPageContext & { readonly onClose: () => void } = {
    conversationId: props.sessionId,
    tabId: WORKSET_TAB,
    signal,
    visible: true,
    navigation: undefined,
    sidebar: undefined,
    actions: undefined,
    onClose: props.onClose
  }
  return createPortal(
    h(
      'div',
      {
        ref: props.dialogRef,
        tabIndex: -1,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': '工作集预设',
        style: {
          position: 'fixed',
          inset: 0,
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
          background: 'rgba(0, 0, 0, 0.28)',
          boxSizing: 'border-box',
          outline: 'none'
        }
      },
      h(
        WorksetTheme,
        {
          style: {
            width: 'min(1280px, calc(100vw - 32px))',
            height: 'min(920px, calc(100vh - 32px))',
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            borderRadius: 'var(--ws-radius-lg)',
            border: `1px solid ${token.border}`,
            background: token.surfacePage
          }
        },
        h(PlanPage, pageProps)
      )
    ),
    document.body
  )
}

export function WorksetBlankEntry(props: { readonly sessionId?: string }): ReactElement | null {
  const sessionId = props.sessionId ?? ''
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setOpen(false)
  }, [sessionId])

  useEffect(() => {
    if (!open) return
    dialogRef.current?.focus()
    return () => { triggerRef.current?.focus() }
  }, [open])

  if (sessionId === '') return null

  return h(
    WorksetTheme,
    null,
    h(
      'button',
      {
        ref: triggerRef,
        type: 'button',
        className: BLANK_ENTRY_CLASS,
        title: '设置工作集预设',
        'aria-label': '打开工作集预设',
        onClick: () => { setOpen(true) }
      },
      h(PlanIcon, null),
      h('span', null, '工作集')
    ),
    open
      ? h(BlankOverlay, { sessionId, dialogRef, onClose: () => { setOpen(false) } })
      : null
  )
}