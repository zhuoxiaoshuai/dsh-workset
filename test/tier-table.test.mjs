/**
 * 档位表门禁（workset 半边）：快照一致 + 表内自洽 + 实现一致 + L3 扫描。
 *
 * 依据 `17-P7-定稿-2026-12-16.md` §4 与 `12-R2-决议台账` 的 R2-D9：
 * 跨仓不读文件，只靠 `TABLE_REVISION` 握手；本仓只校验「本地 revision == 文档记录值」、
 * 「本地快照 == 本地表」与「表值 == `ui/metrics.ts` / `ui/theme.ts` 的实现值」。
 *
 * 快照/基线要重生成时：`UPDATE_DESIGN_SNAPSHOT=1 node --experimental-strip-types --test test/tier-table.test.mjs`
 * 但只有先确认设计变更才允许重生成，否则门禁就失去意义。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  collectTierLiterals,
  compareWithBaseline,
  hasRepoFile,
  listClientSources,
  numberOf,
  readJson,
  writeJson,
} from './design/scan-utils.mjs'
import {
  FONT_SIZE_SCALE,
  GAP_SCALE,
  HEIGHT_SCALE,
  INTERACTIVE_ROLES,
  RADIUS_SCALE,
  ROLE_ORDER,
  STROKE_SCALE,
  TABLE_REVISION,
  TIER_ROWS,
  TIER_TABLE,
} from '../src/client/design/tier-table.ts'
import { LANE_MAX_ROWS, METRICS, ROW_HEIGHT } from '../src/client/ui/metrics.ts'
import { HOST_TOKEN } from '../src/client/ui/theme.ts'

const SNAPSHOT = 'test/design/tier-table.snapshot.json'
const BASELINE = 'test/design/tier-table.baseline.json'
const UPDATE = process.env.UPDATE_DESIGN_SNAPSHOT === '1'

/** 宿主圆角六档里的四档实值（`host-base.css:18-23`），用于反查 `--ws-radius-*`。 */
const HOST_RADIUS = {
  '--dsw-radius-xs': 4,
  '--dsw-radius-sm': 8,
  '--dsw-radius-md': 12,
  '--dsw-radius-lg': 16,
}

/** `implSymbol` 的根：`ui/metrics.ts` 的三个导出。 */
const SYMBOL_ROOTS = { METRICS, ROW_HEIGHT, LANE_MAX_ROWS }

/**
 * 计数类常量：`LANE_MAX_ROWS` 是「最小可见行数」而不是像素长度，
 * 只校验它存在且是正整数，不参与「值必须落在本行档位里」。
 */
const COUNT_SYMBOLS = new Set(['LANE_MAX_ROWS'])

/** 规范化 JSON：对象键按字典序，数组保序——同一个表只有一种字符串形态。 */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(item => canonical(item)).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function digest(value) {
  return createHash('sha256').update(canonical(value)).digest('hex')
}

/** 表行里所有档位数值（校验 `implSymbol` 指回的值真的是本行的档）。 */
function tierNumbers(row) {
  return [row.fontSize, row.lineHeight, row.height, row.radius, row.gap].filter(value => value !== null)
}

/** `--ws-radius-sm` → `radiusSm`（`ui/theme.ts` 的 `cssVar()` 逆变换）。 */
function tokenKeyOf(symbol) {
  return symbol
    .slice('--ws-'.length)
    .replace(/-([a-z])/g, (_, character) => character.toUpperCase())
}

/** 解析 `implSymbol`：返回 `{ value }` 或 `{ missing }`。 */
function resolveSymbol(symbol) {
  if (symbol.startsWith('--ws-')) {
    const key = tokenKeyOf(symbol)
    if (!(key in HOST_TOKEN)) return { missing: `${symbol} 不在 ui/theme.ts 的 21 键里` }
    const hostAlias = HOST_TOKEN[key]
    const px = HOST_RADIUS[hostAlias]
    if (px === undefined) return { missing: `${symbol} 指向的 ${hostAlias} 不是圆角 alias` }
    return { value: px, hostAlias }
  }
  const path = symbol.split('.')
  const root = SYMBOL_ROOTS[path[0]]
  if (root === undefined) return { missing: `${symbol} 的首段不是 METRICS / ROW_HEIGHT / LANE_MAX_ROWS` }
  let cursor = root
  for (const segment of path.slice(1)) {
    if (cursor === null || typeof cursor !== 'object' || !(segment in cursor)) {
      return { missing: `${symbol} 在 ui/metrics.ts 里不存在` }
    }
    cursor = cursor[segment]
  }
  if (typeof cursor !== 'number') return { missing: `${symbol} 不是数值常量` }
  return { value: cursor }
}

test('档位表与快照一致（revision + sha256 + roles）', () => {
  const live = { revision: TABLE_REVISION, roles: JSON.parse(JSON.stringify(TIER_TABLE)) }
  const sha256 = digest(live)
  if (UPDATE) writeJson(SNAPSHOT, { revision: live.revision, sha256, roles: live.roles })

  assert.ok(hasRepoFile(SNAPSHOT), `缺少快照 ${SNAPSHOT}：先确认设计变更再更新快照`)
  const snapshot = readJson(SNAPSHOT)
  assert.equal(
    snapshot.revision,
    TABLE_REVISION,
    `快照 revision=${snapshot.revision} 与 TABLE_REVISION=${TABLE_REVISION} 不一致：先确认设计变更再更新快照`,
  )
  assert.equal(snapshot.sha256, sha256, '档位表内容变了而快照没更新：先确认设计变更再更新快照')
  assert.deepEqual(snapshot.roles, live.roles, '档位表结构变了而快照没更新：先确认设计变更再更新快照')
})

test('档位表自洽：分组、刻度、字号白名单与交互档高度', () => {
  assert.deepEqual(Object.keys(TIER_TABLE), [...ROLE_ORDER], '分组顺序必须与 ROLE_ORDER 一致')
  for (const role of ROLE_ORDER) {
    assert.ok(TIER_TABLE[role].length > 0, `role ${role} 没有档位行`)
  }

  const tiers = TIER_ROWS.map(row => row.tier)
  assert.equal(new Set(tiers).size, tiers.length, `tier id 有重复：${tiers.join(',')}`)
  assert.equal(TIER_ROWS.length, ROLE_ORDER.reduce((sum, role) => sum + TIER_TABLE[role].length, 0))

  const interactive = new Set(INTERACTIVE_ROLES)
  for (const row of TIER_ROWS) {
    if (row.radius !== null) {
      assert.ok(RADIUS_SCALE.includes(row.radius), `${row.tier} 的圆角 ${row.radius} 不在 4/8/12/16 内`)
    }
    if (row.stroke !== null) {
      assert.ok(STROKE_SCALE.includes(row.stroke), `${row.tier} 的描边 ${row.stroke} 不在 0.5/1 内`)
    }

    // 字号：13 正文、12 元信息下限、16 只给页标题与对话框标题、11 只给等宽读数。
    if (row.fontSize === 16) {
      assert.ok(
        row.tier === 'page-title' || row.tier === 'dialog-title',
        `16px 外溢到 ${row.tier}（只许页标题与对话框标题）`,
      )
    }
    if (row.fontSize === 11) assert.equal(row.monoOnly, true, `${row.tier} 用 11 但没标 monoOnly`)
    if (row.monoOnly === true) assert.equal(row.fontSize, 11, `${row.tier} 标了 monoOnly 却不是 11px`)
    if (row.fontSize !== null && row.monoOnly !== true) {
      assert.ok(row.fontSize >= 12, `${row.tier} 的字号 ${row.fontSize} 低于元信息下限 12`)
    }

    // 交互档：控件高 ≤28、命中区 ≥24。
    if (interactive.has(row.role)) {
      assert.ok(row.height !== null, `${row.tier} 是交互档，必须给 height`)
      assert.ok(row.height <= 28, `${row.tier} 的控件高 ${row.height} 超过 28 封顶`)
      assert.ok(row.height >= 24, `${row.tier} 的命中区 ${row.height} 低于 24 下限`)
    }

    // 高于 28 的盒子必须是非交互档，且出处里写明豁免（行/结构/图元），否则就是漏了门禁。
    if (row.height !== null && row.height > 28) {
      assert.ok(!interactive.has(row.role), `${row.tier} 高 ${row.height} 却是交互档`)
      assert.ok(
        /豁免/.test(`${row.sourceDoc}${row.implNote ?? ''}`),
        `${row.tier} 高 ${row.height} 超过 28，出处必须写明〔行豁免〕/〔结构豁免〕`,
      )
    }
  }

  assert.deepEqual(FONT_SIZE_SCALE, [11, 12, 13, 14, 16], '字号刻度变了')
  assert.deepEqual(HEIGHT_SCALE, [24, 26, 27, 28, 30, 38, 40], '容器高刻度变了')
  assert.deepEqual(GAP_SCALE, [0, 2, 6, 8, 12, 16], '间距刻度变了')
})

test('implSymbol 必须指到真实常量且值等于本行档位', () => {
  for (const row of TIER_ROWS) {
    if (row.implSymbol === null) {
      assert.ok((row.implNote ?? '').length > 0, `${row.tier} 的 implSymbol 为 null 但没写 implNote`)
      continue
    }
    assert.match(
      row.implSymbol,
      /^(?:--ws-[a-z-]+|(?:METRICS|ROW_HEIGHT)(?:\.[a-zA-Z]+)+|LANE_MAX_ROWS)$/,
      `${row.tier} 的 implSymbol 形态不合法：${row.implSymbol}`,
    )

    const { value } = resolveSymbol(row.implSymbol)
    assert.equal(typeof value, 'number', `${row.tier} 的 ${row.implSymbol} 解析失败`)

    if (COUNT_SYMBOLS.has(row.implSymbol)) {
      assert.ok(Number.isInteger(value) && value > 0, `${row.implSymbol}=${value} 必须是正整数计数`)
      continue
    }
    assert.ok(
      tierNumbers(row).includes(value),
      `${row.tier} 的 ${row.implSymbol}=${value} 不在本行档位里（${tierNumbers(row).join('/')}）`,
    )
  }
})

test('L3 扫描：src/client 的几何字面量只能取档位表里的值（基线 + 只报新增）', () => {
  const files = listClientSources()
  assert.ok(files.length > 0, '扫描面为空：至少要有 ui/metrics.ts')

  const allowed = {
    fontSize: new Set(FONT_SIZE_SCALE),
    height: new Set([0, ...HEIGHT_SCALE]),
    minHeight: new Set([0, ...HEIGHT_SCALE]),
    gap: new Set(GAP_SCALE),
    padding: new Set(GAP_SCALE),
    borderRadius: new Set(RADIUS_SCALE),
  }

  const violations = [...new Set(
    collectTierLiterals(files)
      .filter(item => !allowed[item.key].has(numberOf(item.value)))
      .map(item => item.record),
  )]

  if (UPDATE) writeJson(BASELINE, { revision: TABLE_REVISION, entries: violations })
  assert.ok(hasRepoFile(BASELINE), `缺少基线 ${BASELINE}`)
  const { entries } = readJson(BASELINE)
  const { added, resolved } = compareWithBaseline(violations, entries)

  if (resolved.length > 0) {
    console.log(
      `[design] ${resolved.length} 条基线已不再违规，可从 ${BASELINE} 清理（不算失败）：\n${resolved.join('\n')}`,
    )
  }
  assert.deepEqual(
    added,
    [],
    `新增 ${added.length} 条档位表外几何字面量（先确认设计变更，再改代码或更新基线）：\n${added.join('\n')}`,
  )
})

test('扫描面排除档位表自身、vendor、node_modules 与 lib', () => {
  const files = listClientSources()
  for (const file of files) {
    assert.ok(!file.includes('/design/'), `扫描面不该包含 ${file}`)
    assert.ok(!file.includes('/vendor/'), `扫描面不该包含 ${file}`)
    assert.ok(!file.includes('/node_modules/'), `扫描面不该包含 ${file}`)
    assert.ok(!file.startsWith('lib/'), `扫描面不该包含 ${file}`)
  }
  assert.ok(files.includes('src/client/ui/metrics.ts'), '扫描面必须含 ui/metrics.ts')
  assert.ok(files.includes('src/client/ui/theme.ts'), '扫描面必须含 ui/theme.ts（定义层按行豁免）')
  assert.ok(!files.includes('src/client/design/tier-table.ts'), '档位表自身不进扫描面')
})
