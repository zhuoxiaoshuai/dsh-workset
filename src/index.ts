import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { pluginVersion } from 'dsh-plugin-kit/host'
import { PLUGIN_ID } from './identity.ts'
import { registerWorksetCards } from './workset/action-cards.ts'
import { WorksetEntries } from './workset/entries.ts'
import { EnvOfferService, EnvPolicyStore } from './workset/env-offer.ts'
import { scopedToolNames } from './workset/discover.ts'
import { createWorksetGuard } from './workset/guard.ts'
import { PlanStore } from './workset/plan-store.ts'
import { createWorksetPlansService } from './workset/plans-service.ts'
import { createGuideSection, createPromptSection } from './workset/prompt.ts'
import { declarationFrom } from './workset/round.ts'
import { registerWorksetRoutes } from './workset/routes.ts'
import { TemplateStore } from './workset/template-store.ts'

export const name = PLUGIN_ID
// Cordis 解析 connection.admit 时需要可见的认证子服务。
export const inject = ['connection', 'connection.authentication', 'webServer', 'sessions', 'tools', 'systemPrompt']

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
  const envPolicy = new EnvPolicyStore(id => ctx.sessions.get(id))
  const envOffer = new EnvOfferService({
    planOf: id => store.read(id),
    entries,
    sessionOf: id => ctx.sessions.get(id as SessionId),
    policy: envPolicy,
  })

  ctx.provide('worksetEntries', entries)
  ctx.provide('worksetPlans', createWorksetPlansService(store))
  registerWorksetCards(ctx)

  ctx.effect(() => ctx.tools.guard(createWorksetGuard({
    planOf: sessionId => store.read(sessionId),
    entries,
  })), PLUGIN_ID + ': guard')

  // 首次需要外部环境时在 pre-execute 挂起，等用户确认后再 next() 交还其余策略与审批。
  ctx.effect(() => ctx.on('tools/pre-execute', (execution, next) => envOffer.handlePreExecute(execution, next)), PLUGIN_ID + ': env-offer')

  ctx.effect(() => ctx.systemPrompt.section(createGuideSection()), PLUGIN_ID + ': guide')

  ctx.effect(() => ctx.systemPrompt.section(createPromptSection(
    sessionId => store.read(sessionId),
    plugin => entries.fieldsOf(plugin),
    (plugin, key) => entries.optionsSnapshot(plugin, key),
  )), PLUGIN_ID + ': prompt')

  const attachments = (ctx as unknown as { get?: (name: string) => unknown }).get?.('attachments') as
    { imageHostPath?: (ref: unknown) => string } | undefined
  registerWorksetRoutes(ctx, {
    store,
    entries,
    sessions: ctx.sessions,
    templates,
    envOffer,
    envPolicy,
    declarationOf: toolName => {
      const definition = ctx.tools.get(toolName) as { description?: unknown; parameters?: unknown } | undefined
      return declarationFrom(definition)
    },
    toolOf: toolName => ctx.tools.get(toolName) as unknown as import('./workset/call-detail.ts').PresentationDefinition | undefined,
    toolNames: () => visibleToolNames(ctx),
    scopedToolNames: id => {
      try {
        return scopedToolNames(ctx.tools, ctx.get('agents', false)?.get(id))
      } catch {
        return undefined
      }
    },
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
