/**
 * 六插件 typed card 验收：把真实回执投影成调用详情，再渲成结果区标记。
 *
 * 断言固定三件事：插件归属、presentResult 的 title/card、结果区是否真的
 * 把标题和正文/终端输出渲染出来。只断言「有内容」会漏掉投影退化。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildCallDetail } from '../src/workset/call-detail.ts'
import { WorksetEntries } from '../src/workset/entries.ts'
import { CallResult } from '../src/client/record-inspector.ts'
import { TYPED_CARD_SAMPLES } from './fixtures/typed-card-samples.mjs'

const SESSION = 'session-typed-cards'
const ev = (type, data, seq) => ({ type, seq, time: 1000 + seq, data })

function detailOf(sample) {
  const events = [
    ev('turn/start', { turn: 1 }, 1),
    ev('step/start', { turn: 1, step: 1 }, 2),
    ev('tool/call', {
      turn: 1, step: 1, callId: 'call-1', name: sample.tool,
      arguments: JSON.stringify(sample.args)
    }, 3),
    ev('tool/result', {
      turn: 1, step: 1,
      message: {
        role: 'tool', toolCallId: 'call-1', isError: false,
        content: [{ type: 'text', text: sample.content }]
      },
      meta: sample.meta
    }, 4),
    ev('step/end', { turn: 1, step: 1 }, 5),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 6)
  ]
  const entries = new WorksetEntries()
  entries.register({
    plugin: sample.plugin, group: sample.group, label: sample.label, tools: [sample.tool]
  })
  return buildCallDetail(
    { id: SESSION, snapshotEvents: () => events },
    3,
    entries,
    () => ({
      ...(sample.callView === undefined ? {} : { presentCall: () => sample.callView }),
      presentResult: () => sample.view
    }),
    1500
  )
}

for (const sample of TYPED_CARD_SAMPLES) {
  test(`typed card sample: ${sample.plugin} / ${sample.tool}`, () => {
    const detail = detailOf(sample)
    assert.equal(detail.identity.plugin, sample.plugin)
    assert.equal(detail.identity.tool, sample.tool)
    assert.equal(detail.result.view.card, sample.view.card)
    if (sample.view.title !== undefined) assert.equal(detail.result.title, sample.view.title)
    if (sample.callView?.title !== undefined) assert.equal(detail.call.callTitle, sample.callView.title)
    assert.deepEqual(detail.result.meta, sample.meta)

    const markup = renderToStaticMarkup(h(CallResult, { detail }))
    if (sample.view.title !== undefined) {
      assert.ok(markup.includes(sample.view.title), '结果区必须显示 presentResult 标题')
    }
    assert.ok(markup.includes(sample.uiText), '结果区必须保留真实正文/输出')
    assert.ok(markup.includes('复制原文'), '结果区必须提供显式复制入口')
    if (sample.view.card === 'terminal') {
      assert.ok(markup.includes('原始结果'), '终端卡必须保留原始结果切换')
    }
  })
}
