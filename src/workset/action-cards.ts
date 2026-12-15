import type { Context } from '@deepseek-ai/cordis'
import { WORKSET_ACTION, worksetDestination, type WorksetDestination } from '../action-card.ts'

interface Proposal {
  readonly cardId: string
  readonly details: { readonly destination: WorksetDestination }
}

interface Decision {
  readonly cardId: string
  readonly action: typeof WORKSET_ACTION
  readonly phase: 'opened'
}

const skill = {
  name: 'workset-navigation',
  description: 'Offer a Workset action card when the user wants to review and confirm a Workset plan, open its execution records or results, or save its current draft as a template.',
  provider: 'dsh-workset',
  source: 'bundled',
  invocation: { modelInvocable: true, userInvocable: false },
} as const

interface Cards {
  register(kind: {
    action: string
    details: { safeParse(input: unknown): { success: false } | { success: true; data: Proposal['details'] } }
    verbs: { open: object }
    openPhases: readonly string[]
    statusGuidance: string
    act(agent: unknown, proposal: Proposal): Promise<{ status: 'settled'; decision: Decision }>
  }): () => void
  record(agent: unknown, decision: Decision): void
  skillProvider?(candidate: typeof skill & { rank: number; locator: null }, get: () => Promise<typeof skill & { content: string }>): unknown
}

export function registerWorksetCards(ctx: Context): void {
  ctx.inject?.(['actionCards'], scope => {
    const cards = scope.get('actionCards', false) as Cards | undefined
    if (typeof cards?.register !== 'function' || typeof cards.record !== 'function') return
    scope.effect(() => cards.register({
      action: WORKSET_ACTION,
      details: {
        safeParse(input) {
          const destination = worksetDestination(input)
          return destination === undefined ? { success: false } : { success: true, data: { destination } }
        },
      },
      verbs: { open: {} },
      openPhases: ['opened'],
      statusGuidance: 'Opened means the user chose to open Workset. Plan confirmation and template saving require a separate action in Workset.',
      async act(agent, proposal) {
        const decision = { cardId: proposal.cardId, action: WORKSET_ACTION, phase: 'opened' } as const
        cards.record(agent, decision)
        return { status: 'settled', decision }
      },
    }), 'workset: action card')

    scope.inject(['skills'], skillScope => {
      const skills = skillScope.get('skills', false) as { registerProvider(provider: unknown): () => void } | undefined
      if (typeof cards.skillProvider !== 'function' || typeof skills?.registerProvider !== 'function') return
      const provider = cards.skillProvider({ ...skill, rank: 600, locator: null }, async () => ({
        ...skill,
        content: [
          'Offer this card only for the current DSH conversation. End the answer with one action-card fenced block.',
          'Use action "open_workset", a short localized title and brief, and details with only a destination.',
          'Destinations: "confirm" for review and confirmation, "records" for the execution record, "results" for result browsing, "template" for the save form.',
          'The user confirms or saves on the Workset page. Never put identifiers, arguments, credentials or template contents in the card.',
        ].join('\n'),
      }))
      skillScope.effect(() => skills.registerProvider(provider), 'workset: card skill')
    })
  })
}
