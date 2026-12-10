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
import { TemplateStore } from './workset/template-store.ts'

export const name = PLUGIN_ID
// cordis 4.2：访问嵌套服务属性也要求显式 inject（缺了就 throw "cannot get property ... without inject"）。
// `connection.authentication` 不在宿主侧提供（0.2.2-rc.5 全部内置包里都搜不到这个服务名），
// 写进 inject 会让插件永远停在 pending，apply 不执行、路由一条都不注册，页面就只剩 404。
export const inject = ['connection', 'webServer', 'sessions', 'tools', 'systemPrompt']

/**
 * 可见工具名。工具注册表的读法在两个版本间改过名：宿主 0.2.2-rc.5 是
 * `tools.definitions()`，主仓当前分支已改成 `tools.getAll()`。按能力探测而不是按
 * 版本号猜，两个宿主都能跑；两边都没有时退化为空列表（目录只显示已登记入口）。
 */
function visibleToolNames(ctx: Context): readonly string[] {
  const tools = ctx.tools as unknown as {
    definitions?: () => readonly { readonly name: string }[]
    getAll?: () => readonly { readonly name: string }[]
  }
  const list = tools.definitions?.() ?? tools.getAll?.() ?? []
  return list.map(definition => definition.name)
}

/**
 * 工作集的宿主侧：方案记录（事实来源）、系统提示词段、一致性 guard、页面读写路由，
 * 外加一条给选项提供方用的登记接缝。页面侧只读这些接口，不改工具定义。
 */
export function apply(ctx: Context): void {
  const entries = new WorksetEntries()
  const store = new PlanStore(id => ctx.sessions.get(id))
  const templates = new TemplateStore()

  ctx.provide('worksetEntries', entries)

  ctx.effect(() => ctx.tools.guard(createWorksetGuard({
    planOf: sessionId => store.read(sessionId),
    entries,
  })), PLUGIN_ID + ': guard')

  ctx.effect(() => ctx.systemPrompt.section(createPromptSection(
    sessionId => store.read(sessionId),
    plugin => entries.instanceArgOf(plugin),
    plugin => entries.fieldsOf(plugin),
    plugin => entries.childArgOf(plugin),
  )), PLUGIN_ID + ': prompt')

  const attachments = (ctx as unknown as { get?: (name: string) => unknown }).get?.('attachments') as
    { imageHostPath?: (ref: unknown) => string } | undefined
  registerWorksetRoutes(ctx, {
    store,
    entries,
    sessions: ctx.sessions,
    templates,
    declarationOf: toolName => {
      const definition = ctx.tools.get(toolName) as { description?: unknown; parameters?: unknown } | undefined
      return declarationFrom(definition)
    },
    toolOf: toolName => ctx.tools.get(toolName) as unknown as import('./workset/call-detail.ts').PresentationDefinition | undefined,
    toolNames: () => visibleToolNames(ctx),
    ...(attachments?.imageHostPath === undefined
      ? {}
      : { imagePathOf: (ref: unknown) => attachments.imageHostPath!(ref) })
  })

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'workset_status', description: 'Read-only plugin status and version.', parameters: {},
    output: { schema: { type: 'string' }, render: (_args: unknown, value: string) => [{ type: 'text', text: value }] },
    async execute() { return JSON.stringify({ status: 'ready', pluginVersion: pluginVersion() }) },
  })), PLUGIN_ID + ': tools')
}
