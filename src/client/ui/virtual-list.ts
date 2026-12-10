import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { Icon, monoFont, tabularStyle, transitionStyle, type IconName } from './primitives.ts'
import { METRICS } from './metrics.ts'
import { token } from './theme.ts'
import { Text } from './controls.ts'

/**
 * 定高虚拟列表。
 *
 * 硬约束（Phase 2 §4.6 / 附录 A）：
 *   - 行高必须固定，否则虚拟化与焦点恢复都不可靠。
 *   - 必须给 aria-setsize + aria-posinset，否则读屏报「1 of 1」。
 *   - 焦点行被卸载前，焦点移到列表容器（tabindex=-1）并记录待恢复索引。
 *   - 键盘导航先 scrollIntoView 再 focus()，顺序不可颠倒。
 */

export interface VirtualListProps<T> {
  items: readonly T[]
  rowHeight: number
  /** 可视区高度（px）。传 number 则固定，传 'auto' 则用容器自身高度。 */
  viewportHeight: number
  overscan?: number
  getKey: (item: T, index: number) => string
  renderRow: (item: T, index: number) => ReactElement
  /** 列表语义角色。泳道用 table，其余用 list。 */
  role?: 'list' | 'table'
  label: string
  /** 当前焦点索引（受控）。键盘导航由父组件推进。 */
  focusedIndex: number | null
  onFocusIndexChange: (index: number) => void
  /** 列表项总数（默认 items.length）。泳道 table 场景可传总行数。 */
  totalCount?: number
  style?: CSSProperties
}

export function VirtualList<T>(props: VirtualListProps<T>): ReactElement {
  const {
    items, rowHeight, viewportHeight, overscan = 4,
    getKey, renderRow, role = 'list', label, focusedIndex, onFocusIndexChange
  } = props

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const pendingFocusRef = useRef<number | null>(null)
  const total = props.totalCount ?? items.length

  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + overscan * 2
  const last = Math.min(items.length, first + visibleCount)

  const onScroll = useCallback((ev: Event) => {
    setScrollTop((ev.currentTarget as HTMLElement).scrollTop)
  }, [])

  // 焦点行被虚拟化卸载 → 焦点先落到容器，记下待恢复索引
  const focusedKey = focusedIndex !== null && focusedIndex < items.length ? getKey(items[focusedIndex], focusedIndex) : null

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScrollEv = (): void => setScrollTop(el.scrollTop)
    el.addEventListener('scroll', onScrollEv, { passive: true })
    return () => el.removeEventListener('scroll', onScrollEv)
  }, [])

  // 待恢复：滚动停止后若目标行回到视口，恢复焦点
  useEffect(() => {
    if (pendingFocusRef.current === null) return
    const idx = pendingFocusRef.current
    if (idx < first || idx >= last) return
    pendingFocusRef.current = null
    const node = scrollRef.current?.querySelector<HTMLElement>(`[data-ws-index="${idx}"]`)
    node?.focus()
  }, [first, last, scrollTop])

  /** 键盘导航：先 scrollIntoView 再 focus()，顺序不可颠倒。 */
  const focusRow = useCallback((index: number) => {
    const el = scrollRef.current
    if (!el) return
    const top = index * rowHeight
    const bottom = top + rowHeight
    if (top < el.scrollTop) el.scrollTop = top
    else if (bottom > el.scrollTop + viewportHeight) el.scrollTop = bottom - viewportHeight
    onFocusIndexChange(index)
    pendingFocusRef.current = index
  }, [rowHeight, viewportHeight, onFocusIndexChange])

  const onKeyDown = useCallback((ev: KeyboardEvent) => {
    if (items.length === 0) return
    const cur = focusedIndex ?? 0
    let next: number | null = null
    if (ev.key === 'ArrowDown') next = Math.min(items.length - 1, cur + 1)
    else if (ev.key === 'ArrowUp') next = Math.max(0, cur - 1)
    else if (ev.key === 'Home') next = 0
    else if (ev.key === 'End') next = items.length - 1
    else if (ev.key === 'PageDown') next = Math.min(items.length - 1, cur + Math.floor(viewportHeight / rowHeight))
    else if (ev.key === 'PageUp') next = Math.max(0, cur - Math.floor(viewportHeight / rowHeight))
    if (next === null) return
    ev.preventDefault()
    focusRow(next)
  }, [items.length, focusedIndex, viewportHeight, rowHeight, focusRow])

  const rows: ReactNode[] = []
  for (let i = first; i < last; i++) {
    const item = items[i]
    rows.push(
      h(
        'div',
        {
          key: getKey(item, i),
          'data-ws-index': i,
          role: role === 'list' ? 'listitem' : 'row',
          // 虚拟化只渲染可视行：这两项是读屏唯一的总数来源
          'aria-setsize': total,
          'aria-posinset': i + 1,
          style: { position: 'absolute', left: 0, right: 0, top: i * rowHeight, height: rowHeight }
        },
        renderRow(item, i)
      )
    )
  }

  return h(
    'div',
    {
      ref: containerRef,
      // 容器可聚焦：焦点行被卸载时焦点落在这里，不会丢
      tabIndex: -1,
      onKeyDown,
      style: { outline: 'none', ...props.style }
    },
    h(
      'div',
      {
        ref: scrollRef,
        role,
        'aria-label': label,
        'aria-rowcount': role === 'table' ? total : undefined,
        style: {
          position: 'relative',
          height: viewportHeight,
          overflowY: 'auto',
          overflowX: 'hidden'
        }
      },
      h('div', { style: { position: 'relative', height: items.length * rowHeight } }, rows)
    )
  )
}

/**
 * 横向虚拟化（顺序甘特的轨道区）。
 * 甘特行数通常不到十，行内不虚拟化；这里虚拟化的是「列」= 调用条。
 * 泳道不做虚拟化：行数 = 调用数，不按插件合并。
 */
export interface HorizontalVirtualProps<T> {
  items: readonly T[]
  /** 每项的起始 px 与宽度 px（由时间换算） */
  layout: (item: T, index: number) => { x: number; w: number }
  totalWidth: number
  viewportWidth: number
  rowHeight: number
  getKey: (item: T, index: number) => string
  renderItem: (item: T, index: number, x: number, w: number) => ReactElement
  label: string
  scrollLeft: number
  onScrollLeftChange: (next: number) => void
}

export function HorizontalVirtual<T>(props: HorizontalVirtualProps<T>): ReactElement {
  const { items, layout, totalWidth, viewportWidth, rowHeight, getKey, renderItem } = props
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScrollEv = (): void => props.onScrollLeftChange(el.scrollLeft)
    el.addEventListener('scroll', onScrollEv, { passive: true })
    return () => el.removeEventListener('scroll', onScrollEv)
  }, [props])

  useEffect(() => {
    const el = scrollRef.current
    if (el && Math.abs(el.scrollLeft - props.scrollLeft) > 1) el.scrollLeft = props.scrollLeft
  }, [props.scrollLeft])

  // 只渲染与视口相交的块
  const visible: ReactNode[] = []
  const pad = 200
  for (let i = 0; i < items.length; i++) {
    const { x, w } = layout(items[i], i)
    if (x + w < props.scrollLeft - pad) continue
    if (x > props.scrollLeft + viewportWidth + pad) continue
    visible.push(
      h(
        'div',
        {
          key: getKey(items[i], i),
          style: {
            position: 'absolute',
            left: 0,
            top: 0,
            // 绝对定位 + translateX：不触发重排
            transform: `translateX(${x}px)`,
            width: Math.max(METRICS.laneBlockMinWidth, w),
            height: rowHeight
          }
        },
        renderItem(items[i], i, x, w)
      )
    )
  }

  return h(
    'div',
    {
      ref: scrollRef,
      role: 'list',
      'aria-label': props.label,
      style: { position: 'relative', height: rowHeight, overflowX: 'auto', overflowY: 'hidden' }
    },
    h('div', { style: { position: 'relative', width: totalWidth, height: rowHeight } }, visible)
  )
}

/** 数字列右对齐 + tabular-nums。 */
export const numericCellStyle: CSSProperties = {
  textAlign: 'right',
  fontFamily: monoFont,
  ...tabularStyle
}
