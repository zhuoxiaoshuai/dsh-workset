import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { pluginVersion } from 'dsh-plugin-kit/host'
import { PLUGIN_ID } from './identity.ts'
import { WorksetEntries } from './workset/entries.ts'
import { createWorksetGuard } from './workset/guard.ts'
import { PlanStore } from './workset/plan-store.ts'
import { createPromptSection } from './workset/prompt.ts'
import { declarationFrom } from './workset/round.ts'
import { registerWorksetRoutes } from './workset/routes.ts'

export const name = PLUGIN_ID
// cordis 4.2：访问嵌套服务属性也要求显式 inject（缺了就 throw "cannot get property ... without inject"）。
export const inject = ['connection', 'connection.authentication', 'webServer', 'sessions', 'tools', 'systemPrompt']

/**
 * 工作集的宿主侧：方案记录（事实来源）、系统提示词段、一致性 guard、页面读写路由，
 * 外加一条给选项提供方用的登记接缝。页面侧只读这些接口，不改工具定义。
 */
export function apply(ctx: Context): void {
  const entries = new WorksetEntries()
  const store = new PlanStore(id => ctx.sessions.get(id))

  ctx.provide('worksetEntries', entries)

  ctx.effect(() => ctx.tools.guard(createWorksetGuard({
    planOf: sessionId => store.read(sessionId),
    entries,
  })), PLUGIN_ID + ': guard')

  ctx.effect(() => ctx.systemPrompt.section(createPromptSection(sessionId => store.read(sessionId))), PLUGIN_ID + ': prompt')

  registerWorksetRoutes(ctx, {
    store,
    entries,
    sessions: ctx.sessions,
    declarationOf: toolName => {
      const definition = ctx.tools.get(toolName) as { description?: string; parameters?: unknown } | undefined
      return declarationFrom(definition)
    },
    toolNames: () => ctx.tools.definitions().map(definition => definition.name)
  })

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'workset_status', description: 'Read-only plugin status and version.', parameters: {},
    output: { schema: { type: 'string' }, render: (_args: unknown, value: string) => [{ type: 'text', text: value }] },
    async execute() { return JSON.stringify({ status: 'ready', pluginVersion: pluginVersion() }) },
  })), PLUGIN_ID + ': tools')
}
