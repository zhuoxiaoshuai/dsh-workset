import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { EnvOfferBar } from '../src/client/ui/env-offer-bar.ts'
import { notifyWorksetPlanChanged, subscribeWorksetPlan } from '../src/client/plan-sync.ts'

test('EnvOfferBar stays invisible until the host has a pending offer', () => {
  assert.equal(renderToStaticMarkup(h(EnvOfferBar, { sessionId: 'sess-ui-1' })), '')
  assert.equal(renderToStaticMarkup(h(EnvOfferBar, {})), '')
})

test('plan change notifications reach subscribed entries once, and unsubscribe stops them', () => {
  let calls = 0
  const off = subscribeWorksetPlan(() => { calls += 1 })
  notifyWorksetPlanChanged()
  off()
  notifyWorksetPlanChanged()
  assert.equal(calls, 1)
})