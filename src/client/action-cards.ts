import { createElement as h, useState, type ReactNode } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { WORKSET_ACTION, WORKSET_TAB, worksetDestination, worksetDestinations, type WorksetDestination } from '../action-card.ts'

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
    const sidebar = scope.get('sidebarRight', false) as {
      openTabIn(sessionId: string, tab: string, options: { params: { destination: WorksetDestination } }): void
    } | undefined
    if (typeof cards?.register !== 'function' || typeof sidebar?.openTabIn !== 'function') return

    function Body(props: CardProps): ReactNode {
      const [pending, setPending] = useState(false)
      const [failed, setFailed] = useState(false)
      const destination = worksetDestination(props.proposal.details)
      if (destination === undefined || props.decision?.phase === 'dismissed') return props.fallback
      async function choose(verb: 'open' | 'dismiss'): Promise<void> {
        setPending(true)
        setFailed(false)
        try {
          const receipt = await props.act(verb)
          if (receipt?.status !== 'settled') setFailed(true)
          else if (verb === 'open' && receipt.decision?.phase === 'opened' && destination !== undefined) {
            sidebar?.openTabIn(props.sessionId, WORKSET_TAB, { params: { destination } })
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
        failed ? h('div', { role: 'alert' }, '卡片暂不可用，可从工作集页签继续。') : null)
    }

    scope.effect(() => cards.register({ action: WORKSET_ACTION, locale: 'actionCards', Body }), 'workset: card body')
  })
}
