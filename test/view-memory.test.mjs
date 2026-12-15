/**
 * 视图级保活（W-04 / R2-D1）的约束断言。
 *
 * R2-D1 的四条约束里，三条是纯内存语义：key 含 sessionId、切会话清理、有容量上限。
 * 这里只测这三条——滚动与选中能否真的还原要真机布局，属 B 级证据，不在单测里假装。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VIEW_MEMORY_LIMIT,
  clearSessionViewMemory,
  readViewMemory,
  rememberActiveSession,
  resetViewMemory,
  viewKey,
  viewMemorySize,
  writeViewMemory
} from '../src/client/ui/view-memory.ts'

test('视图记忆 key = sessionId + view，两个视图互不覆盖', () => {
  resetViewMemory()
  writeViewMemory('s1', 'record', { selectedStep: 3, scrollTop: 240, turn: 2 })
  writeViewMemory('s1', 'plan', { selectedPlugin: 'dsh-database', zoom: 1.5 })

  assert.notEqual(viewKey('s1', 'record'), viewKey('s1', 'plan'))
  assert.equal(readViewMemory('s1', 'record')?.selectedStep, 3)
  assert.equal(readViewMemory('s1', 'record')?.scrollTop, 240)
  assert.equal(readViewMemory('s1', 'plan')?.selectedPlugin, 'dsh-database')
  assert.equal(readViewMemory('s1', 'plan')?.zoom, 1.5)
})

test('视图记忆有容量上限，超出按最早写入淘汰', () => {
  resetViewMemory()
  for (let i = 0; i < VIEW_MEMORY_LIMIT + 5; i++) {
    writeViewMemory(`s${i}`, 'record', { selectedStep: i })
  }
  assert.equal(viewMemorySize(), VIEW_MEMORY_LIMIT)
  // 最早写入的 5 个被淘汰，最后写入的还在
  assert.equal(readViewMemory('s0', 'record'), null)
  assert.equal(readViewMemory('s4', 'record'), null)
  assert.equal(readViewMemory('s5', 'record')?.selectedStep, 5)
  assert.equal(readViewMemory(`s${VIEW_MEMORY_LIMIT + 4}`, 'record')?.selectedStep, VIEW_MEMORY_LIMIT + 4)
})

test('切会话清掉上一个会话的全部条目，同一会话重复调用无副作用', () => {
  resetViewMemory()
  rememberActiveSession('s1')
  writeViewMemory('s1', 'record', { selectedStep: 1 })
  writeViewMemory('s1', 'plan', { zoom: 2 })

  rememberActiveSession('s1')
  assert.equal(viewMemorySize(), 2)

  rememberActiveSession('s2')
  assert.equal(readViewMemory('s1', 'record'), null)
  assert.equal(readViewMemory('s1', 'plan'), null)

  // 空会话（无选中会话）不参与清理，避免把别的会话一起抹掉
  writeViewMemory('s2', 'record', { selectedStep: 7 })
  rememberActiveSession('')
  assert.equal(readViewMemory('s2', 'record')?.selectedStep, 7)

  clearSessionViewMemory('s2')
  assert.equal(viewMemorySize(), 0)
})

test('写入是合并而不是整条覆盖', () => {
  resetViewMemory()
  writeViewMemory('s1', 'record', { selectedStep: 3 })
  writeViewMemory('s1', 'record', { scrollTop: 120 })
  const memory = readViewMemory('s1', 'record')
  assert.equal(memory?.selectedStep, 3)
  assert.equal(memory?.scrollTop, 120)
  // 没写过的字段保持默认值
  assert.equal(memory?.zoom, 1)
  assert.equal(memory?.turn, null)
})
