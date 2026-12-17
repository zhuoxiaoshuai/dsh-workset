import { createElement as h } from 'react'
import { sansFont, transitionStyle } from './ui/primitives.ts'
import { token } from './ui/theme.ts'

/** 工作集内部的两个主视图：执行记录是默认页，预设是低频配置页。 */
export type WorksetView = 'record' | 'plan'

/**
 * 工作集视图切换：文字页签 + 2px 下划线指示。
 *
 * 不用填充式分段控件：宿主顶部已经有「对话 / 工作集 / 轨迹」页签行，再来一排填充胶囊
 * 会被读成同一组两级页签（截图实测）。文字页签只靠字重与下划线承载选中态，和宿主的
 * 顶部页签拉开层级。指示条压在第一行底缘，与页头 0.5px 分隔线同一条线，不再多画一条。
 */
export function WorksetTabs(props: {
  readonly value: WorksetView
  readonly onChange: (next: WorksetView) => void
}): ReturnType<typeof h> {
  const tabs: readonly { value: WorksetView; label: string }[] = [
    { value: 'record', label: '执行记录' },
    { value: 'plan', label: '预设' }
  ]
  return h(
    'div',
    {
      role: 'tablist',
      'aria-label': '工作集视图',
      style: {
        display: 'inline-flex',
        alignItems: 'stretch',
        alignSelf: 'stretch',
        gap: 20,
        flex: 'none',
        minWidth: 0
      }
    },
    tabs.map(tab => {
      const active = props.value === tab.value
      return h(
        'button',
        {
          key: tab.value,
          type: 'button',
          className: 'ws-tab',
          role: 'tab',
          'aria-selected': active ? 'true' : 'false',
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
            ...transitionStyle
          }
        },
        tab.label,
        active
          ? h('span', {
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
