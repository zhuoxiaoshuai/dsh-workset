/**
 * 「?」说明：常驻说明文字改为按需展开。
 *
 * 设计约束：
 *   - 触发器只有 16×16，读作「可点开的说明」，不抢标题层级；
 *   - 说明块默认 `display:none` 但 id 常驻，`aria-controls` / `aria-describedby` 不会指向空节点；
 *   - 点击或键盘 Enter/Space 展开，Esc 收起；不做 hover 浮层，避免被检查器的滚动容器裁切。
 */
import { createElement as h } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { Text } from './controls.ts'
import { METRICS } from './metrics.ts'
import { sansFont, transitionStyle } from './primitives.ts'
import { token } from './theme.ts'

export function HelpTipButton(props: {
  readonly id: string
  readonly label: string
  readonly open: boolean
  readonly onToggle: () => void
}): ReactElement {
  return h(
    'button',
    {
      type: 'button',
      'aria-label': `${props.label}的说明`,
      'aria-expanded': props.open ? 'true' : 'false',
      'aria-controls': props.id,
      onClick: props.onToggle,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'Escape' && props.open) {
          event.stopPropagation()
          props.onToggle()
        }
      },
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 16,
        height: 16,
        padding: 0,
        border: `${METRICS.stroke}px solid ${props.open ? token.borderStrong : token.border}`,
        borderRadius: 8,
        background: props.open ? token.surfaceInset : 'transparent',
        color: props.open ? token.textPrimary : token.textSecondary,
        fontFamily: sansFont,
        fontSize: 12,
        fontWeight: METRICS.weightMedium,
        lineHeight: '14px',
        cursor: 'pointer',
        flex: 'none',
        ...transitionStyle()
      }
    },
    '?'
  )
}

/** 展开后的说明块；关闭时只隐藏，不卸载，保证 id 始终可被引用。 */
export function HelpTipNote(props: {
  readonly id: string
  readonly text: string
  readonly open: boolean
}): ReactElement {
  return h(
    'div',
    {
      id: props.id,
      role: 'note',
      style: {
        display: props.open ? 'block' : 'none',
        // 注释块不是输入框：去掉底色与四边框，只留左侧 2px 引线
        padding: '1px 0 1px 8px',
        borderLeft: `2px solid ${token.borderStrong}`,
        background: 'transparent'
      }
    },
    h(Text, { size: 12, tone: 'secondary', lineHeight: 19 }, props.text)
  )
}
