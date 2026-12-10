import test from 'node:test'
import assert from 'node:assert/strict'
import { createSidebarFixture } from 'dsh-plugin-kit/testing'
import { apply } from '../src/client/index.ts'
import { PLUGIN_ID } from '../src/identity.ts'
test('client registers a single workbench page and releases it on unload', async () => {
  const fixture = createSidebarFixture()
  await apply(fixture.context)
  assert.equal(fixture.tabs.size, 1)
  assert.ok(fixture.tabs.has('workbench'), 'tab workbench')
  assert.ok(fixture.registrations.has('sidebar.right.pane.tab:workbench'), 'seat workbench')
  assert.ok(fixture.registrations.has('conversation.input.left:' + PLUGIN_ID + ':workbench:entry'), 'entry workbench')
  fixture.dispose()
  assert.equal(fixture.tabs.size, 0)
  assert.equal(fixture.registrations.size, 0)
})
