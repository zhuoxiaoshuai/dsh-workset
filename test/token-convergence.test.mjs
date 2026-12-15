import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOST_TOKEN } from '../src/client/ui/theme.ts'

/** P7 §2.2 定稿的 20 个 `--ws-*` 键 + B3 重新裁回的 `surfaceHover`（共 21；分组色 `--ws-group-*` 与派生色另计）。 */
const TOKEN_KEYS = [
  'border',
  'borderStrong',
  'radiusLg',
  'radiusMd',
  'radiusSm',
  'radiusXs',
  'stateBusiness',
  'stateError',
  'stateSuccess',
  'stateWarn',
  'stateWarnLabel',
  'surfaceBusiness',
  'surfaceHover',
  'surfaceInset',
  'surfacePage',
  'surfacePanel',
  'surfaceSkeleton',
  'surfaceWarn',
  'textOnColor',
  'textPrimary',
  'textSecondary'
]

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CLIENT_DIR = join(ROOT, 'src/client')

function clientFiles(dir = CLIENT_DIR) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return clientFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : []
  })
}

/** 命中情况：`[{ file, count }]`，空数组即零命中。 */
function hits(pattern) {
  return clientFiles().flatMap(file => {
    const count = (readFileSync(file, 'utf8').match(pattern) ?? []).length
    return count > 0 ? [{ file: relative(ROOT, file), count }] : []
  })
}

test('src/client 不直引 kit 的 --dpk-* 变量', () => {
  assert.deepEqual(hits(/var\(--dpk-/g), [], '--dpk-* 只声明在 kit 的 .dpk-root 作用域，页面根引用会解析为空')
})

test('分组色不再承诺宿主的 --dsw-workset-group-* 覆盖入口', () => {
  assert.deepEqual(hits(/--dsw-workset-group/g), [], '分组色应直接写本仓 hex（--ws-group-*）')
})

test('圆角只经 --ws-radius-*，宿主 --dsw-radius-* 只在 ui/theme.ts 的键表里', () => {
  assert.deepEqual(hits(/var\(--dsw-radius-/g), [], '旁路 var(--dsw-radius-*, Npx) 必须改成 var(--ws-radius-*)')
  const rawHits = hits(/--dsw-radius-/g)
  assert.deepEqual(rawHits.map(entry => entry.file), ['src/client/ui/theme.ts'], '宿主圆角名只允许出现在 theme.ts 的键表')
})

test('--ws-* 键表恰为 21 键', () => {
  const keys = Object.keys(HOST_TOKEN)
  assert.equal(keys.length, 21, `期望 21 键，实际 ${keys.length}：${keys.join(', ')}`)
  assert.deepEqual([...keys].sort(), TOKEN_KEYS, '键集合与 P7 §2.2 清单 + surfaceHover 不一致')
})

test('hover 与 active 各用各的别名，不共用一个底', () => {
  assert.equal(HOST_TOKEN.surfaceHover, '--dsw-alias-interactive-bg-hover', 'hover 必须取宿主的 interactive-bg-hover')
  assert.ok(HOST_TOKEN.surfaceHover.includes('interactive-bg-hover'), 'hover 宿主名必须含 interactive-bg-hover')
  assert.notEqual(HOST_TOKEN.surfaceHover, HOST_TOKEN.surfaceInset, 'hover 与 active（ghost-active-fill）不能同源')
})

test('--ws-* 里不再有 surfacePanelHover 这个名字', () => {
  assert.equal(Object.keys(HOST_TOKEN).includes('surfacePanelHover'), false, 'surfacePanelHover 已删除，不得回到键表')
  assert.deepEqual(hits(/--ws-surface-panel-hover/g), [], 'surfacePanelHover 的变量名不得再出现在 src/client')
})

test('行 hover 只指 surface-hover，surface-inset 留给按下/凹槽', () => {
  const theme = readFileSync(join(ROOT, 'src/client/ui/theme.ts'), 'utf8')
  const rowHover = theme.match(/\.ws-cat-row:hover\{[^}]*\}/g) ?? []
  assert.equal(rowHover.length, 1, '行 hover 规则必须恰有一条')
  assert.ok(rowHover[0].includes('--ws-surface-hover'), '行 hover 用 surfaceHover（interactive-bg-hover）')
  assert.ok(!rowHover[0].includes('--ws-surface-inset'), '行 hover 不得再用 surfaceInset（那是按下态）')
})
