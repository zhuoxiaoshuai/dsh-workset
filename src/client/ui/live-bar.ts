import { createElement as h, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, tabularStyle, transitionSurfaceStyle, type IconName } from './primitives.ts'
import { METRICS } from './metrics.ts'
import { token } from './theme.ts'
import { Text } from './controls.ts'

/**
 * 常驻条：sticky top=56，高 36px（移动 40px）。
 *
 * role="status" + aria-live="polite" + aria-atomic="true"。
 * 耗时数字每 100ms 刷新，tabular-nums 防抖；**不进 live region**（会淹没读屏）。
 * 播报节流：普通调用完成最多每 5 秒一次；失败/被拦下/审批/中断绕过节流立即播报。
 */

export type LiveBarMode = 'running' | 'awaiting-approval' | 'idle' | 'interrupted' | 'has-blocked'

export interface LiveBarProps {
  mode: LiveBarMode
  /** 当前进行中调用（running / awaiting-approval 时） */
  current?: { seq: number; pluginDisplayName: string; tool: string; startedAt: number } | null
  totalCalls: number
  blockedCount: number
  lastKnownSeq?: number
  /** 用户手动滚动后出现「回到当前」 */
  showBackToCurrent: boolean
  mobile: boolean
  onBackToCurrent: () => void
  onViewBlocked?: () => void
}

/** 播报节流：普通事件 5s；失败/被拦下/审批/中断为 0（立即）。 */
export function createAnnouncer(now: () => number = () => Date.now()): {
  announce: (text: string, urgent: boolean) => void
  read: () => string
} {
  let lastNormal = 0
  let text = ''
  return {
    announce(next: string, urgent: boolean): void {
      const t = now()
      if (!urgent && t - lastNormal < 5000) return
      if (!urgent) lastNormal = t
      // 内容相同读屏不重播 → 先清空再写入
      text = ''
      text = next
    },
    read: () => text
  }
}

export function LiveBar(props: LiveBarProps): ReactElement {
  const mobile = props.mobile
  const height = mobile ? METRICS.liveBarHeightMobile : METRICS.liveBarHeight

  // 耗时每 100ms 刷新；数值刷新无过渡
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const c = props.current
    if (!c || props.mode !== 'running') { setElapsed(0); return }
    const tick = (): void => setElapsed(Date.now() - c.startedAt)
    tick()
    const id = window.setInterval(tick, 100)
    return () => window.clearInterval(id)
  }, [props.current, props.mode])

  let background: string = token.surfacePanel
  let dot: ReactElement | null = null
  let content: ReactElement
  let liveText = ''

  if (props.mode === 'running' && props.current) {
    background = token.surfaceBusiness
    dot = h('span', { className: 'ws-dot', 'aria-hidden': 'true', style: { width: 8, height: 8, borderRadius: 4, background: token.stateBusiness, flex: 'none' } })
    liveText = `正在执行 #${props.current.seq} ${props.current.pluginDisplayName} ${props.current.tool}`
    content = h(
      'span',
      { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
      h(Text, { size: 13, weight: 500 }, '正在执行'),
      h(Text, { size: 12, mono: true }, `#${props.current.seq}`),
      h(Text, { size: 13 }, props.current.pluginDisplayName),
      h(Text, { size: 12, mono: true }, props.current.tool),
      h('span', { style: { ...tabularStyle, fontSize: 12, color: token.textSecondary, fontFamily: 'var(--ds-font-family-code, ui-monospace, Consolas, monospace)' } },
        `${(elapsed / 1000).toFixed(1)}s`)
    )
  } else if (props.mode === 'awaiting-approval' && props.current) {
    background = token.surfaceWarn
    dot = h(Icon, { name: 'pause', size: 12, style: { color: token.stateWarn, flex: 'none' } })
    liveText = `等待审批 #${props.current.seq} ${props.current.tool}`
    content = h(
      'span',
      { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
      h(Text, { size: 13, weight: 500 }, '等待审批'),
      h(Text, { size: 12, mono: true }, `#${props.current.seq}`),
      h(Text, { size: 12, mono: true }, props.current.tool)
    )
  } else if (props.mode === 'interrupted') {
    liveText = `记录中断，最后已知调用 #${props.lastKnownSeq ?? 0}`
    content = h(
      'span',
      { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      h(Icon, { name: 'open-end', size: 12, style: { color: token.textSecondary } }),
      h(Text, { size: 13 }, `记录中断 · 最后已知调用 #${props.lastKnownSeq ?? 0}`)
    )
  } else if (props.mode === 'has-blocked') {
    liveText = `本轮有 ${props.blockedCount} 次调用被拦下`
    content = h(
      'span',
      { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      h(Icon, { name: 'blocked', size: 12, style: { color: token.textPrimary } }),
      h(Text, { size: 13 }, `本轮有 ${props.blockedCount} 次调用被拦下`),
      h(
        'button',
        {
          type: 'button',
          onClick: props.onViewBlocked,
          style: {
            height: 24,
            padding: '0 6px',
            border: 'none',
            borderRadius: 'var(--ws-radius-sm)',
            background: 'transparent',
            color: token.textPrimary,
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer'
          }
        },
        '查看'
      )
    )
  } else {
    liveText = `本轮已结束，共 ${props.totalCalls} 次调用`
    content = h(Text, { size: 13, tone: 'secondary' }, `本轮已结束 · 共 ${props.totalCalls} 次调用`)
  }

  return h(
    'div',
    {
      role: 'status',
      'aria-live': 'polite',
      'aria-atomic': 'true',
      style: {
        position: 'sticky',
        top: mobile ? METRICS.topbarHeightMobile : METRICS.topbarHeight,
        zIndex: 4,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height,
        padding: mobile ? '0 16px' : '0 24px',
        background,
        borderBottom: `${METRICS.stroke}px solid ${token.border}`,
        // 这条只随模式换底，过渡属性也只挂 background-color
        ...transitionSurfaceStyle()
      }
    },
    // 读屏文本与可见文本分离：耗时数字不进 live region
    h('span', { style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } }, liveText),
    h('span', { 'aria-hidden': 'true', style: { display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 } }, dot, content),
    props.showBackToCurrent
      ? h(
          'button',
          {
            type: 'button',
            'aria-label': '回到当前',
            onClick: props.onBackToCurrent,
            style: {
              height: 24,
              padding: mobile ? '0 6px' : '0 6px',
              border: 'none',
              borderRadius: 'var(--ws-radius-sm)',
              background: 'transparent',
              color: token.stateBusiness,
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
              flex: 'none'
            }
          },
          mobile ? h(Icon, { name: 'arrow-down', size: 16 }) : '回到当前'
        )
      : null
  )
}

/** 「回到当前」滚动用 behavior:'auto'（瞬时）—— smooth 是位移动画，且让用户失去位置感。 */
export function scrollToCurrent(el: HTMLElement | null): void {
  el?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
}

export const liveBarIcon: Record<LiveBarMode, IconName | null> = {
  running: null,
  'awaiting-approval': 'pause',
  idle: null,
  interrupted: 'open-end',
  'has-blocked': 'blocked'
}

export const liveBarStyle: CSSProperties = {
  position: 'sticky',
  zIndex: 4
}
