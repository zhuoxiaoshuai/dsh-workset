import test from 'node:test'
import assert from 'node:assert/strict'
import { createSidebarFixture } from 'dsh-plugin-kit/testing'
import { apply } from '../src/client/index.ts'
import { PLUGIN_ID } from '../src/identity.ts'
test('client registers 2 page(s) and releases them on unload', async () => {
  const fixture = createSidebarFixture()
  await apply(fixture.context)
  assert.equal(fixture.tabs.size, 2)
  assert.ok(fixture.tabs.has("plan"), 'tab plan')
  assert.ok(fixture.registrations.has('sidebar.right.pane.tab:plan'), 'seat plan')
  assert.ok(fixture.registrations.has('conversation.input.left:' + PLUGIN_ID + ':plan:entry'), 'entry plan')
  assert.ok(fixture.tabs.has("record"), 'tab record')
  assert.ok(fixture.registrations.has('sidebar.right.pane.tab:record'), 'seat record')
  assert.equal(fixture.registrations.has('conversation.input.left:' + PLUGIN_ID + ':record:entry'), false, 'entry record stays off')
  fixture.dispose()
  assert.equal(fixture.tabs.size, 0)
  assert.equal(fixture.registrations.size, 0)
})
