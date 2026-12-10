import { createElement as h, useState } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import { Page as RecordPage } from './record-page.ts'
import { Page as PlanPage } from './plan-page.ts'
import type { WorksetView } from './view-tabs.ts'

/**
 * 工作集唯一入口：一个侧栏页签，内部用「执行记录 / 预设」切换。
 * 默认执行记录；预设确认后由 PlanPage 回调切回记录。
 */
export function Page(ctx: PluginPageContext): ReturnType<typeof h> {
  const [view, setView] = useState<WorksetView>('record')
  return view === 'record'
    ? h(RecordPage, { ...ctx, worksetView: view, onViewChange: setView })
    : h(PlanPage, { ...ctx, worksetView: view, onViewChange: setView })
}
