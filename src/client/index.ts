import type { Context } from '@deepseek-ai/cordis'
import type { ReactElement } from 'react'
import { WORKSET_TAB } from '../action-card.ts'
import { registerWorksetCardBody } from './action-cards.ts'
import { PLUGIN_ID } from '../identity.ts'
import { EnvOfferBar } from './ui/env-offer-bar.ts'
import { WorksetBlankEntry } from './ui/workset-blank-entry.ts'
import { WORKSET_LABEL, WorksetView } from './workset-view.ts'

export const name = PLUGIN_ID
export const inject = ['slots', 'sessions', 'uiSession']

interface SlotsFace {
  inject(name: string, effect: () => (() => void) | void): () => void
  register(
    options: Record<string, unknown>,
    component: (props: { sessionId?: string }) => ReactElement | null,
  ): () => void
}

/**
 * 入口：把工作集挂成对话主区页签，再注册输入区入口与动作卡片 body。
 * 页签排在 order 5（对话固定第一，轨迹是 order 10）：宿主页签条按
 * `max(1, floor((行宽 - 48) / 120))` 折叠可见页签，右侧栏打开时行宽约 400px
 * 只能直接显示 2 个，排在第二位才能保证「工作集」不被折进「…」菜单。
 * 先注册页签、其余入口逐个 try/catch：辅助入口出问题不能拖累页签注册。
 */
export function apply(ctx: Context): void {
  const slots = (ctx as unknown as { slots?: SlotsFace }).slots
  if (slots !== undefined) {
    ctx.effect(() => slots.inject('conversation.view', () => slots.register({
      name: 'conversation.view',
      id: WORKSET_TAB,
      order: 5,
      label: WORKSET_LABEL
    }, WorksetView)), 'workset: conversation view')

    const registerAux = (slot: string, id: string, order: number, component: (props: { sessionId?: string }) => ReactElement | null): void => {
      try {
        ctx.effect(() => slots.inject(slot, () => slots.register({
          name: slot,
          id,
          order
        }, component)), `workset: ${id}`)
      } catch {
        // 辅助入口（新会话入口 / 环境确认条）异常不影响主区页签与其它入口。
      }
    }

    // 空白新会话没有顶部页签：在新会话选项行给一个入口，点开就地设置预设。
    registerAux('conversation.hero.options', 'workset-blank-entry', 40, WorksetBlankEntry)
    // AI 首次真正使用外部环境时，在输入框上方挂内联确认条（非模态）。
    registerAux('conversation.input.dock', 'workset-env-offer', 40, EnvOfferBar)
  }
  try {
    registerWorksetCardBody(ctx)
  } catch {
    // 动作卡片只是输入框入口；宿主 actionCards 异常时不影响主区页签。
  }
}