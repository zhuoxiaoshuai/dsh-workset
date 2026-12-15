/**
 * 视图根容器宽（W-05）。
 *
 * 布局断点必须量「视图自己有多宽」，不能量 `window`：宿主侧栏可折叠、可分栏，
 * 窗口宽度不变而容器宽度变是常态，只听 window resize 会一直用过期档位。
 * 记录页与预设页共用这一份，别各写一份量宽。
 *
 * SSR 与首帧没有布局，给 `METRICS.pageBase`（1280，与原窗口宽兜底同档）；
 * 挂载后先读一次 `clientWidth`，再由 `ResizeObserver` 跟随。
 */
import { useEffect, useState } from 'react'
import type { RefObject } from 'react'
import { METRICS } from './metrics.ts'

export function useContainerWidth(rootRef: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState<number>(METRICS.pageBase)

  useEffect(() => {
    const element = rootRef.current
    if (element === null) return
    setWidth(element.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(records => {
      const box = records[0]
      if (box !== undefined) setWidth(box.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [rootRef])

  return width
}
