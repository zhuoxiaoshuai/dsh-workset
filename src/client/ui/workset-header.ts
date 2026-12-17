import { createElement as h, type ReactNode } from 'react'
import type { CSSProperties } from 'react'
import { WorksetTabs, type WorksetView } from '../view-tabs.ts'
import { Text } from './controls.ts'
import { srOnlyStyle } from './primitives.ts'
import { METRICS } from './metrics.ts'
import { token } from './theme.ts'

/**
 * 工作集页头：两段式。
 *
 *   第一行 = 视图切换（文字页签）+ 修订号 + 页面级操作（模板 / 环境）
 *   第二行 = 本轮方案的状态与提交动作（可选，预设页用）
 *
 * 为什么两行：原来状态与「撤销 / 确认」压在页尾，确认按钮离页面上下文最远，
 * 又和顶栏的「执行记录」页签重复一个入口。合并到页头第二行后，
 * 页面上只剩一条横向分隔（第一行下缘），主体三栏可以顶到同一条基线上。
 * 第二行用卡片底色：它是本轮方案的「操作带」，和上方的导航不是同一层。
 */
export interface WorksetTopbarProps {
  readonly view: WorksetView
  readonly onViewChange: (next: WorksetView) => void
  readonly mobile: boolean
  /** 第一行左侧：默认是「执行记录 / 预设」视图切换；浮层形态传入返回对话按钮。 */
  readonly leading?: ReactNode
  /** 已确认方案的修订号；没有落盘方案时传 null。 */
  readonly revision?: number | null
  /** 第一行右侧：页面级操作（环境 / 视图 / 轮次）。 */
  readonly right?: ReactNode
  /** 第二行：状态与提交动作。不传则页头只有一行。 */
  readonly bar?: ReactNode
}

const headerStyle: CSSProperties = {
  flex: 'none',
  display: 'flex',
  flexDirection: 'column',
  background: token.surfacePage,
  borderBottom: `${METRICS.stroke}px solid ${token.border}`
}

/** 修订号：L2 底、无描边、11 mono secondary，只读不可点。 */
export function RevisionChip(props: { readonly revision: number }): ReturnType<typeof h> {
  return h(
    'span',
    {
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        height: 20,
        padding: '0 6px',
        boxSizing: 'border-box',
        borderRadius: 'var(--ws-radius-sm)',
        background: token.surfaceInset,
        flex: 'none'
      }
    },
    h(Text, { size: 11, mono: true, tone: 'secondary', tabular: true, lineHeight: 16 }, `rev ${props.revision}`)
  )
}

export function WorksetTopbar(props: WorksetTopbarProps): ReturnType<typeof h> {
  const rowHeight = props.mobile ? METRICS.topbarHeightMobile : METRICS.topbarHeight
  const barStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    minHeight: props.mobile ? 48 : METRICS.commitBarHeight,
    padding: props.mobile ? '6px 16px' : '0 24px',
    boxSizing: 'border-box',
    background: token.surfacePage,
    borderTop: `${METRICS.stroke}px solid ${token.border}`
  }

  return h(
    'header',
    { style: headerStyle },
    // 宿主侧栏已经有「工作集」页签胶囊；页内标题不再重复显示，只留读屏标题。
    h('h1', { style: srOnlyStyle }, '工作集'),
    h(
      'div',
      {
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          height: rowHeight,
          padding: props.mobile ? '0 16px' : '0 24px',
          boxSizing: 'border-box',
          flex: 'none'
        }
      },
      props.leading ?? h(WorksetTabs, { value: props.view, onChange: props.onViewChange }),
      props.revision === undefined || props.revision === null || props.mobile
        ? null
        : h(RevisionChip, { revision: props.revision }),
      h('span', { style: { flex: 1 } }),
      props.right ?? null
    ),
    props.bar === undefined ? null : h('div', { style: barStyle }, props.bar)
  )
}
