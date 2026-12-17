import { createElement as h, useState, type ReactNode } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { WORKSET_ACTION, worksetDestination, worksetDestinations, type WorksetDestination } from '../action-card.ts'
import { requestWorksetOpen } from './workset-view.ts'

interface CardProps {
  readonly proposal: { readonly details: unknown }
  readonly sessionId: string
  readonly decision?: { readonly phase: string }
  readonly summary: ReactNode
  readonly fallback: ReactNode
  act(verb: string): Promise<{ readonly status: string; readonly decision?: { readonly phase: string } } | undefined>
}

export function registerWorksetCardBody(ctx: Context): void {
  ctx.inject?.(['actionCards'], scope => {
    const cards = scope.get('actionCards', false) as {
      register(descriptor: { action: string; locale: string; Body(props: CardProps): ReactNode }): () => void
    } | undefined
    if (typeof cards?.register !== 'function') return

    function Body(props: CardProps): ReactNode {
      const [pending, setPending] = useState(false)
      const [failed, setFailed] = useState(false)
      const [hint, setHint] = useState<string | null>(null)
      const destination = worksetDestination(props.proposal.details)
      if (destination === undefined || props.decision?.phase === 'dismissed') return props.fallback
      async function choose(verb: 'open' | 'dismiss'): Promise<void> {
        setPending(true)
        setFailed(false)
        setHint(null)
        try {
          const receipt = await props.act(verb)
          if (receipt?.status !== 'settled') setFailed(true)
          else if (verb === 'open' && receipt.decision?.phase === 'opened' && destination !== undefined) {
            // 工作集在主区页签里：先尝试切页签；切不到（窄屏折进「…」菜单）时提示用户点页签，目标仍已记下。
            if (!requestWorksetOpen(props.sessionId, destination)) setHint('已打开 · 点顶部「工作集」页签继续')
          }
        } catch {
          setFailed(true)
        } finally {
          setPending(false)
        }
      }
      return h('div', null, props.summary,
        h('div', { style: { display: 'flex', gap: 8, paddingBlock: 8 } },
          h('button', { type: 'button', disabled: pending, onClick: () => { void choose('open') } }, worksetDestinations[destination]),
          h('button', { type: 'button', disabled: pending, onClick: () => { void choose('dismiss') } }, '暂不处理')),
        hint === null ? null : h('div', { role: 'status' }, hint),
        failed ? h('div', { role: 'alert' }, '卡片暂不可用，可从工作集页签继续。') : null)
    }

    scope.effect(() => cards.register({ action: WORKSET_ACTION, locale: 'actionCards', Body }), 'workset: card body')
  })
}