import test from 'node:test'
import assert from 'node:assert/strict'
import { createSidebarFixture } from 'dsh-plugin-kit/testing'
import { apply } from '../src/client/index.ts'
import { PLUGIN_ID } from '../src/identity.ts'
test('client registers the workset conversation view and releases it on unload', async () => {
  const fixture = createSidebarFixture()
  await apply(fixture.context)
  assert.equal(fixture.tabs.size, 0)
  assert.equal(fixture.registrations.has('sidebar.right.pane.tab:workbench'), false)
  assert.equal(fixture.registrations.has('conversation.input.left:' + PLUGIN_ID + ':workbench:entry'), false)
  const seat = fixture.registrations.get('conversation.view:workbench')
  assert.ok(seat, 'conversation view workbench')
  assert.equal(seat.options.id, 'workbench')
  assert.equal(seat.options.order, 5)
  assert.equal(seat.options.label, '工作集')
  assert.equal(typeof seat.render, 'function')
  assert.equal(fixture.registrations.has('conversation.hero.options:workset-chip'), false)
  assert.equal(fixture.registrations.has('conversation.input.left:workset-chip'), false)
  const blankEntry = fixture.registrations.get('conversation.hero.options:workset-blank-entry')
  assert.ok(blankEntry, 'blank session workset entry')
  assert.equal(blankEntry.options.order, 40)
  assert.equal(typeof blankEntry.render, 'function')
  assert.ok(fixture.registrations.get('conversation.input.dock:workset-env-offer'), 'env offer bar')
  fixture.dispose()
  assert.equal(fixture.registrations.size, 0)
})