import { createElement as h } from 'react'
import { pluginVersion, type PluginPageContext } from 'dsh-plugin-kit/client'
export function Page({ conversationId }: PluginPageContext) { return h('div', { style: { height: '100%', minHeight: 0, padding: 16, boxSizing: 'border-box' } }, `空白页 ${conversationId} · ${pluginVersion()}`) }
