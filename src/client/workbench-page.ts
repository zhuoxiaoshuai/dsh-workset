import { createElement as h, useEffect, useState } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import { Page as RecordPage } from './record-page.ts'
import { Page as PlanPage } from './plan-page.ts'
import { worksetDestination } from '../action-card.ts'
import type { WorksetView } from './view-tabs.ts'

/**
 * 工作集唯一入口：对话主区的「工作集」页签，内部用「执行记录 / 预设」切换。
 * 默认执行记录；预设确认后由 PlanPage 回调切回记录。
 */
export function Page(ctx: PluginPageContext): ReturnType<typeof h> {
  const destination = worksetDestination(ctx.navigation?.params)
  const revision = ctx.navigation?.revision
  const [view, setView] = useState<WorksetView>(() => destination === 'confirm' || destination === 'template' ? 'plan' : 'record')
  const [cardNavigation, setCardNavigation] = useState(ctx.navigation)

  const switchView = (next: WorksetView): void => {
    setCardNavigation(undefined)
    setView(next)
  }

  useEffect(() => {
    setCardNavigation(ctx.navigation)
    if (destination !== undefined) setView(destination === 'confirm' || destination === 'template' ? 'plan' : 'record')
  }, [destination, revision])

  return view === 'record'
    ? h(RecordPage, { ...ctx, navigation: cardNavigation, worksetView: view, onViewChange: switchView })
    : h(PlanPage, { ...ctx, navigation: cardNavigation, worksetView: view, onViewChange: switchView })
}
