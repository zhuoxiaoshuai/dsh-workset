import { createElement as h } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { WORKSET_TAB } from '../action-card.ts'
import { registerWorksetCardBody } from './action-cards.ts'
import { registerSidebarPage } from 'dsh-plugin-kit/client'
import { PLUGIN_ID } from '../identity.ts'
import { Page } from './workbench-page.ts'
export const name = PLUGIN_ID
export const inject = ['slots', 'sessions', 'uiSession', 'sidebarRightTabs', 'sidebarRight']
const iconProps = { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
const planIcon = ({ size = 16 }: { size?: number }) => h('svg', { ...iconProps, width: size, height: size },
  h('rect', { x: 2.5, y: 2.5, width: 11, height: 11, rx: 2 }),
  h('path', { d: 'M5.5 6.5h5M5.5 9.5h3' }))
export function apply(ctx: Context): void {
  registerWorksetCardBody(ctx)
  registerSidebarPage(ctx, { pluginId: PLUGIN_ID, tabId: WORKSET_TAB, label: "工作集", description: "执行记录与预设", icon: planIcon, page: Page, order: 0 })
}
