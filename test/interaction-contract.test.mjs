/**
 * P8 / B3 交互契约：hover / active / disabled 三档、焦点环归属、四态容器、
 * 页签语义、窄宽量容器、减少动效与强制色。全部是源码级与 SSR 级断言（无浏览器）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { themeCss } from '../src/client/ui/theme.ts'
import { transitionStyle, transitionTextStyle, transitionSurfaceStyle } from '../src/client/ui/primitives.ts'
import { Button, EmptyState, Segmented, Select } from '../src/client/ui/controls.ts'
import { WorksetTabs, panelElementId, tabElementId, viewPanelProps } from '../src/client/view-tabs.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CLIENT_DIR = join(ROOT, 'src/client')

function clientFiles(dir = CLIENT_DIR) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return clientFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : []
  })
}

function sources() {
  return clientFiles().map(file => ({ file: relative(ROOT, file), text: readFileSync(file, 'utf8') }))
}

const render = node => renderToStaticMarkup(node)

/* ---------- 1. 交互态三档 ---------- */

test('themeCss 有 .ws-btn / .ws-seg / .ws-input 三组具名规则', () => {
  for (const selector of ['.ws-btn', '.ws-seg', '.ws-input']) {
    assert.ok(themeCss.includes(selector), `themeCss 缺 ${selector} 规则`)
  }
})

test('hover 用 surfaceHover、active 用 surfaceInset，两条不共用一个底', () => {
  const rules = themeCss.match(/\.[^{}]+:hover[^{}]*\{[^}]*\}/g) ?? []
  assert.ok(rules.length > 0, '必须存在 hover 规则')
  assert.equal(
    rules.filter(rule => rule.includes('--ws-surface-inset')).length,
    0,
    `hover 规则里出现了 active 的 surfaceInset：${rules.find(r => r.includes('--ws-surface-inset'))}`
  )
  const btnHover = themeCss.match(/\.ws-btn[^{}]*:hover[^{}]*\{[^}]*\}/g) ?? []
  assert.ok(btnHover.some(rule => rule.includes('--ws-surface-hover')), '按钮 hover 必须取 --ws-surface-hover')
  const btnActive = themeCss.match(/\.ws-btn[^{}]*:active[^{}]*\{[^}]*\}/g) ?? []
  assert.ok(btnActive.some(rule => rule.includes('--ws-surface-inset')), '按钮按下必须取 --ws-surface-inset')
})

test('disabled 只用 token，不用 opacity', () => {
  const disabledRules = themeCss.match(/\.[^{}]+:disabled[^{}]*\{[^}]*\}/g) ?? []
  assert.ok(disabledRules.length > 0, '必须存在 :disabled 规则')
  for (const rule of disabledRules) {
    assert.equal(rule.includes('opacity'), false, `disabled 规则不得用 opacity：${rule}`)
  }
})

test('transition 属性与真实变化属性对齐，不留空转', () => {
  // `transitionStyle` 是渲染期求值的函数（reduce 判定在内部），断言取非 reduce 的那一支
  const general = transitionStyle().transition
  assert.ok(general.includes('background-color'), '通用过渡要含底（hover / 选中会换底）')
  assert.ok(general.includes('border-color'), '通用过渡要含描边')
  assert.ok(general.includes('color'), '通用过渡要含文字色')
  assert.equal(general.includes('opacity'), false, '禁用不用透明度，过渡不许挂 opacity')
  assert.equal(transitionTextStyle().transition.includes(','), false, '只变文字色的载体只许挂 color')
  assert.ok(transitionTextStyle().transition.includes('color'))
  assert.equal(transitionSurfaceStyle().transition.includes(','), false, '只变底色的载体只许挂 background-color')
  assert.ok(transitionSurfaceStyle().transition.includes('background-color'))
  // 常驻条换的是 background，页签换的是 color：两处不许再用通用三属性过渡
  const client = sources()
  const liveBar = client.find(item => item.file.endsWith('ui/live-bar.ts'))
  assert.ok(liveBar.text.includes('transitionSurfaceStyle'), '常驻条只挂 background-color 过渡')
  const tabs = client.find(item => item.file.endsWith('view-tabs.ts'))
  assert.ok(tabs.text.includes('transitionTextStyle'), '文字页签只挂 color 过渡')
})

/* ---------- 2. 焦点环归属 ---------- */

test('不自建焦点环：全仓没有 outline:none，也没有自写 :focus-visible 环', () => {
  // 允许既有的 skip-link「抬出隐藏定位」规则，但任何 :focus-visible 规则都不许声明 outline
  for (const rule of themeCss.match(/[^{}]*:focus-visible[^{}]*\{[^}]*\}/g) ?? []) {
    assert.equal(/outline\s*:/.test(rule), false, `themeCss 自建焦点环：${rule}`)
  }
  for (const { file, text } of sources()) {
    assert.equal(/outline\s*:\s*'none'|outline\s*:\s*"none"/.test(text), false, `${file} 仍有 outline:none`)
  }
})

test('不可见焦点不吞环：虚拟列表容器不再抹 outline', () => {
  const list = sources().find(item => item.file.endsWith('ui/virtual-list.ts'))
  assert.equal(/outline/.test(list.text), false, '虚拟列表容器不得再写 outline 属性')
  assert.ok(list.text.includes('tabIndex: -1'), '容器仍可被程序聚焦')
})

/* ---------- 3. 四态容器 ---------- */

test('Button / 分段控件 / 输入控件带得上交互态类名', () => {
  const secondary = render(h(Button, { variant: 'secondary', children: '重试' }))
  assert.ok(secondary.includes('class="ws-btn ws-btn-secondary"'), `Button 缺 className：${secondary}`)
  const primary = render(h(Button, { variant: 'primary', children: '确认' }))
  assert.ok(primary.includes('ws-btn-primary'), '主按钮要带 ws-btn-primary（hover 不换底）')
  const seg = render(h(Segmented, {
    label: '视图',
    value: 'flow',
    onChange: () => {},
    options: [{ value: 'flow', label: '流程' }, { value: 'timeline', label: '时序' }]
  }))
  assert.ok(seg.includes('class="ws-seg"'), '分段控件容器缺 ws-seg')
  assert.ok(seg.includes('ws-seg-item'), '分段控件选项缺 ws-seg-item')
  assert.ok(seg.includes('aria-selected="true"'), '选中段要有 aria-selected 通道')
  const select = render(h(Select, {
    label: '轮次',
    placeholder: '最新一轮',
    value: null,
    options: [{ value: '1', label: '第 1 轮' }],
    onChange: () => {}
  }))
  assert.ok(select.includes('ws-input'), '输入控件缺 ws-input')
  assert.ok(select.includes('data-open="false"'), '输入控件要报开合态给样式表')
})

test('空 / 加载 / 错误 / 无权限四态各自的 role 与文案前缀分开', () => {
  const action = h(Button, { variant: 'secondary', children: '下一步' })
  const empty = render(h(EmptyState, { icon: 'search', text: '这一轮没有调用', action }))
  assert.ok(empty.includes('role="status"'), '空态 role=status')
  assert.ok(empty.includes('这一轮没有调用'), '空态不额外加前缀')
  assert.ok(empty.includes('下一步'), '空态必须给下一步动作')

  const loading = render(h(EmptyState, { tone: 'loading', icon: 'search', text: '正在读取' }))
  assert.ok(loading.includes('role="status"'), '加载态 role=status')
  assert.ok(loading.includes('aria-busy="true"'), '加载态必须 aria-busy')
  assert.ok(loading.includes('加载中：正在读取'), '加载态有独立文案前缀')

  const error = render(h(EmptyState, { tone: 'error', icon: 'warning', text: '取不到这一轮', action }))
  assert.ok(error.includes('role="alert"'), '错误态 role=alert')
  assert.ok(error.includes('失败：取不到这一轮'), '错误态固定「失败：」结论前缀')
  assert.ok(error.includes('下一步'), '错误态必须留出口')

  const denied = render(h(EmptyState, { tone: 'denied', icon: 'blocked', text: '没有选中会话', action }))
  assert.ok(denied.includes('role="note"'), '无权限 role=note')
  assert.ok(denied.includes('无权限：没有选中会话'), '无权限有独立文案前缀')
  assert.equal(denied.includes('下一步'), false, '无权限不渲染被禁动作')
})

test('无选中会话时 AI 写入口置灰', () => {
  const plan = readFileSync(join(ROOT, 'src/client/plan-page.ts'), 'utf8')
  assert.ok(plan.includes("sessionId.trim() === ''"), 'plan-page 必须识别无选中会话')
  assert.ok(plan.includes('blocked: noSession'), '提交带要把无会话状态传给 AI 入口')
  assert.ok(plan.includes('tone: \'denied\''), '预设页要有无权限容器')
  const bar = plan.slice(plan.indexOf('export function PlanCommitBar'), plan.indexOf('export function PlanCommitBar') + 4000)
  assert.ok(bar.includes('props.blocked'), '主按钮要按 blocked 置灰')
})

/* ---------- 4. 页签语义与形态 ---------- */

test('页签补 id / aria-controls，roving tabindex 与方向键都在', () => {
  const html = render(h(WorksetTabs, { value: 'record', onChange: () => {} }))
  assert.ok(html.includes('role="tablist"'), '容器 role=tablist')
  assert.ok(html.includes(`id="${tabElementId('record')}"`), '页签要有 id')
  assert.ok(html.includes(`aria-controls="${panelElementId('record')}"`), '页签要指到对端面板')
  assert.ok(html.includes('role="tab"'), '页签 role=tab')
  assert.ok(html.includes('tabindex="0"') && html.includes('tabindex="-1"'), 'roving tabindex：只有一个可 Tab')
  assert.ok(html.includes('class="ws-tab-underline"'), '选中态下划线要能被强制色规则命中')
  assert.equal(html.includes('aria-current'), false, '页签只用 aria-selected 一条 aria 通道')

  const tabs = readFileSync(join(ROOT, 'src/client/view-tabs.ts'), 'utf8')
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.ok(tabs.includes(key), `页签缺 ${key} 键处理`)
  }
})

test('对端面板属性：role=tabpanel + aria-labelledby 指回页签', () => {
  for (const view of ['record', 'plan']) {
    const props = viewPanelProps(view)
    assert.equal(props.id, panelElementId(view))
    assert.equal(props.role, 'tabpanel')
    assert.equal(props['aria-labelledby'], tabElementId(view))
  }
})

/* ---------- 5. 窄宽量容器 ---------- */

test('窄宽断点量容器不量窗口', () => {
  for (const { file, text } of sources()) {
    assert.equal(text.includes('window.innerWidth'), false, `${file} 还在读 window.innerWidth`)
    assert.equal(/addEventListener\(\s*'resize'/.test(text), false, `${file} 还在监听 window resize`)
  }
  const hook = sources().find(item => item.file.endsWith('ui/container-width.ts'))
  assert.ok(hook.text.includes('ResizeObserver'), '容器宽必须靠 ResizeObserver')
  for (const page of ['record-page.ts', 'plan-page.ts']) {
    const source = sources().find(item => item.file.endsWith(page))
    assert.ok(source.text.includes('useContainerWidth'), `${page} 未复用同一个容器宽`)
  }
})

/* ---------- 6. 减少动效与强制色 ---------- */

test('themeCss 有 prefers-reduced-motion 归零段', () => {
  assert.ok(themeCss.includes('@media (prefers-reduced-motion: reduce)'), '缺减少动效段')
  assert.ok(/transition-duration:0s!important/.test(themeCss), '减少动效下过渡时长必须归 0')
})

test('themeCss 有 forced-colors 兜底：状态点 / 选中标记 / 错误块', () => {
  assert.ok(themeCss.includes('@media (forced-colors: active)'), '缺强制色段')
  assert.ok(/\.ws-dot\{[^}]*outline/.test(themeCss), '状态点要有系统色 outline')
  assert.ok(/\.ws-tab-underline\{[^}]*Highlight/.test(themeCss), '选中标记要有 Highlight 通道')
  assert.ok(/\.ws-fail,\.ws-state-error\{[^}]*Mark/.test(themeCss), '错误块要有 Mark 通道')
})

test('状态点与错误块在组件侧挂了可命中的类名', () => {
  const client = sources()
  assert.ok(client.find(item => item.file.endsWith('ui/live-bar.ts')).text.includes("className: 'ws-dot'"), '常驻条状态点缺 ws-dot')
  assert.ok(client.find(item => item.file.endsWith('ui/record-flow.ts')).text.includes("'ws-fail'"), '流程失败块缺 ws-fail')
  assert.ok(client.find(item => item.file.endsWith('ui/record-timeline.ts')).text.includes("'ws-fail'"), '泳道失败块缺 ws-fail')
})

/* ---------- 7. 时序横向滚动与整行命中区（P8 / B3 第三步） ---------- */

test('时序横向滚动由页面持有：不再有字面 scrollLeft: 0，也没有空回调', () => {
  const client = sources()
  const page = client.find(item => item.file.endsWith('record-page.ts')).text
  const timeline = client.find(item => item.file.endsWith('ui/record-timeline.ts')).text
  assert.equal(/scrollLeft:\s*0\b/.test(page), false, 'record-page 又把 scrollLeft 写死成 0')
  assert.equal(/onScrollLeftChange:\s*\(\)\s*=>\s*\{\s*\}/.test(page), false, 'onScrollLeftChange 不能是空函数')
  assert.ok(page.includes('laneAnchorMs'), '缩放恢复要按时间位置（anchorMs）记，不按像素')
  assert.ok(/onScrollLeftChange: next => \{/.test(page), '滚动回调要把 scrollLeft 写回 state')
  assert.ok(timeline.includes('data-lane-scroller'), '泳道滚动容器要有可寻址标记')
})

test('整行可选中只加 onClick：不加 tabIndex、不加 onKeyDown', () => {
  const timeline = sources().find(item => item.file.endsWith('ui/record-timeline.ts')).text
  assert.equal(/tabIndex/.test(timeline), false, '泳道不得给行加 tabIndex')
  assert.equal(/onKeyDown/.test(timeline), false, '泳道不得加新快捷键')
  const rowBlocks = timeline.split("role: 'row',").slice(1)
  assert.ok(rowBlocks.some(block => block.slice(0, 700).includes('onClick')), '数据行缺整行 onClick')
})
