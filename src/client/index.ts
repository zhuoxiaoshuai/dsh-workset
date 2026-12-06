import { createElement as h } from 'react'
import { registerSidebarPage } from 'dsh-plugin-kit/client'
import { PLUGIN_ID } from '../identity.ts'
import { Page as page0 } from './pages/plan.ts'
import { Page as page1 } from './pages/record.ts'
export const name = PLUGIN_ID
export const inject = ['slots', 'sessions', 'uiSession', 'sidebarRightTabs', 'sidebarRight']
const icon = ({ size = 16 }: { size?: number }) => h('svg', { width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true }, h('rect', { x: 2, y: 2, width: 12, height: 12, rx: 2, fill: 'none', stroke: 'currentColor' }))
export function apply(ctx: unknown): void {
  registerSidebarPage(ctx, { pluginId: PLUGIN_ID, tabId: "plan", label: "工作集", description: "工作集", icon, page: page0 })
  registerSidebarPage(ctx, { pluginId: PLUGIN_ID, tabId: "record", label: "工作集 · record", description: "工作集 · record", icon, page: page1, entry: false })
}
