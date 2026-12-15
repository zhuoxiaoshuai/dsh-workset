import { createElement as h, useEffect, useRef } from 'react'
import { sansFont, transitionTextStyle } from './ui/primitives.ts'
import { token } from './ui/theme.ts'

/** 工作集内部的两个主视图：执行记录是默认页，预设是低频配置页。 */
export type WorksetView = 'record' | 'plan'

const TABS: readonly { value: WorksetView; label: string }[] = [
  { value: 'record', label: '执行记录' },
  { value: 'plan', label: '预设' }
]

/** 页签按钮 id（`aria-controls` 的对端由页面根挂 `role=tabpanel`）。 */
export function tabElementId(view: WorksetView): string {
  return `ws-view-tab-${view}`
}

/** 视图面板 id（页面根上的 `id`）。 */
export function panelElementId(view: WorksetView): string {
  return `ws-view-panel-${view}`
}

/** 页面根要挂的面板属性：`role=tabpanel` + `aria-labelledby` 指回页签。 */
export function viewPanelProps(view: WorksetView): {
  readonly id: string
  readonly role: 'tabpanel'
  readonly 'aria-labelledby': string
} {
  return { id: panelElementId(view), role: 'tabpanel', 'aria-labelledby': tabElementId(view) }
}

/**
 * 工作集视图切换：文字页签 + 2px 下划线指示。
 *
 * 不用填充式分段控件：宿主侧栏已经有「工作集」页签胶囊，两排填充胶囊并排会被读成同一组
 * 三级页签（截图实测）。文字页签只靠字重与下划线承载选中态，和宿主的胶囊拉开层级。
 * 指示条压在第一行底缘，与页头 0.5px 分隔线同一条线，不再多画一条。
 *
 * 语义（W-01 / W-11）：`role=tablist` + `role=tab` + `aria-selected` 一条通道，
 * 补 `id` / `aria-controls`，roving tabindex（只有选中页签可 Tab 到），
 * ArrowLeft / ArrowRight 循环、Home / End 到两端；切换后焦点跟到新页签。
 */
export function WorksetTabs(props: {
  readonly value: WorksetView
  readonly onChange: (next: WorksetView) => void
}): ReturnType<typeof h> {
  const buttons = useRef(new Map<WorksetView, HTMLButtonElement | null>())
  const focusAfterRender = useRef<WorksetView | null>(null)

  // 切视图会换掉整棵页面（页签节点重建），所以焦点要等新页签挂上再落
  useEffect(() => {
    const pending = focusAfterRender.current
    if (pending === null) return
    focusAfterRender.current = null
    buttons.current.get(pending)?.focus()
  })

  const onKeyDown = (event: KeyboardEvent): void => {
    const order = TABS.map(tab => tab.value)
    const index = order.indexOf(props.value)
    let next: WorksetView | null = null
    if (event.key === 'ArrowRight') next = order[(index + 1) % order.length] ?? null
    else if (event.key === 'ArrowLeft') next = order[(index - 1 + order.length) % order.length] ?? null
    else if (event.key === 'Home') next = order[0] ?? null
    else if (event.key === 'End') next = order[order.length - 1] ?? null
    if (next === null) return
    event.preventDefault()
    if (next === props.value) return
    focusAfterRender.current = next
    props.onChange(next)
  }

  return h(
    'div',
    {
      role: 'tablist',
      'aria-label': '工作集视图',
      onKeyDown,
      style: {
        display: 'inline-flex',
        alignItems: 'stretch',
        alignSelf: 'stretch',
        gap: 20,
        flex: 'none',
        minWidth: 0
      }
    },
    TABS.map(tab => {
      const active = props.value === tab.value
      return h(
        'button',
        {
          key: tab.value,
          ref: (node: HTMLButtonElement | null): void => {
            buttons.current.set(tab.value, node)
          },
          id: tabElementId(tab.value),
          type: 'button',
          className: 'ws-tab',
          role: 'tab',
          'aria-selected': active ? 'true' : 'false',
          'aria-controls': panelElementId(tab.value),
          tabIndex: active ? 0 : -1,
          onClick: () => props.onChange(tab.value),
          style: {
            position: 'relative',
            height: '100%',
            padding: 0,
            border: 'none',
            background: 'transparent',
            // 颜色与字重交给样式表（.ws-tab）：inline 会盖掉 :hover 与选中态
            fontFamily: sansFont,
            fontSize: 13,
            lineHeight: '20px',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            // 页签占满整行高；焦点环内缩，避免越出行底线压到分隔线
            outlineOffset: -2,
            // 这里只变文字色，过渡属性也只写 color
            ...transitionTextStyle()
          }
        },
        tab.label,
        active
          ? h('span', {
              key: 'underline',
              className: 'ws-tab-underline',
              'aria-hidden': 'true',
              style: {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 2,
                background: token.textPrimary,
                borderRadius: 1
              }
            })
          : null
      )
    })
  )
}
