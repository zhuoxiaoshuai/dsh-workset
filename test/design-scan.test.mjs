/**
 * 静态门禁：裸 hex、第四套前缀、`--ws-*` 可追溯、`--dsw-*` 直引面。
 *
 * 1. 裸 hex：`src/client/**` 里出现 `#xxxxxx` 即违规。白名单只三类——
 *    调色板定义层（`ui/theme.ts` 的 4 个分组色与宿主映射）、内联 SVG 图标、`vendor/`；
 *    注释里的 hex 不计（先剥注释再扫）。
 * 2. `--dpk-*` 必须 0 命中（那是 kit 作用域，页面根引用会解析为空）。
 * 3. `--ws-*` 每个键必须能追到宿主 alias（`ui/theme.ts` 的 21 键）或本仓定义层
 *    （分组色 / 派生色 / 探针 / 控件间接层）。
 * 4. 直引宿主 `--dsw-*` 只允许出现在 `ui/theme.ts`（B3 已把 36 处圆角旁路清零）。
 *
 * 四条都按「基线 + 只报新增」：基线消失只提示，不算失败。
 * 重生成基线：`UPDATE_DESIGN_SNAPSHOT=1 node --experimental-strip-types --test test/design-scan.test.mjs`
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compareWithBaseline,
  hasRepoFile,
  listClientSources,
  readJson,
  readRepoFile,
  stripComments,
  writeJson,
} from './design/scan-utils.mjs'
import { TABLE_REVISION } from '../src/client/design/tier-table.ts'
import { GROUP_KEYS, HOST_TOKEN } from '../src/client/ui/theme.ts'

const BASELINE = 'test/design/scan.baseline.json'
const UPDATE = process.env.UPDATE_DESIGN_SNAPSHOT === '1'

/** 定义层：本仓唯一允许出现裸 hex 与宿主 `--dsw-*` 名字的文件。 */
const PALETTE_FILE = 'src/client/ui/theme.ts'

const HEX = /#[0-9a-fA-F]{3,8}\b/g
const DPK = /--dpk-[a-z0-9-]*/gi
const WS = /--ws-[a-z0-9-]+/g
const DSW = /--dsw-[a-z0-9-]+/g

/** `--ws-<kebab>` 变量名（`ui/theme.ts` 的 `cssVar()` 同款变换）。 */
function wsName(key) {
  return `--ws-${key.replace(/[A-Z]/g, character => `-${character.toLowerCase()}`)}`
}

/**
 * 合法的 `--ws-*` 集合，全部从定义层推：
 * ① 21 个宿主 alias 键（`HOST_TOKEN`）；
 * ② 4 个分组色（`GROUP_KEYS`）；
 * ③ `ui/theme.ts` 里剩下的字面量键（派生色 `--ws-*-fill`、探针、控件间接层）。
 */
function traceableTokens() {
  const tokens = new Set(Object.keys(HOST_TOKEN).map(wsName))
  for (const key of GROUP_KEYS) tokens.add(`--ws-group-${key}`)
  for (const match of stripComments(readRepoFile(PALETTE_FILE)).matchAll(WS)) {
    // `--ws-group-${k}` 这类动态拼接会留下悬空短横线，跳过（前半段已由 ② 展开）。
    if (match[0].endsWith('-')) continue
    tokens.add(match[0])
  }
  return tokens
}

/**
 * hex 白名单（只这三类）：
 * ① 调色板定义层——`ui/theme.ts`（4 个分组色浅深两套 + 宿主 alias 映射）；
 * ② 图标内联 SVG——同一行带 `fill` / `stroke` / `stop-color` 属性或声明；
 * ③ `vendor/`——第三方产物，不归本仓门禁管。
 */
function hexAllowed(file, lineText) {
  if (file === PALETTE_FILE) return true
  if (/(fill|stroke|stop-color)\s*[=:]/.test(lineText)) return true
  if (file.startsWith('vendor/') || file.includes('/vendor/')) return true
  return false
}

function collectBy(files, pattern, kind, allowed) {
  const records = []
  for (const file of files) {
    const lines = stripComments(readRepoFile(file)).split('\n')
    for (const [offset, line] of lines.entries()) {
      if (allowed !== undefined && allowed(file, line)) continue
      for (const match of line.matchAll(pattern)) {
        records.push(`${file}:${offset + 1}:${kind}:${match[0]}`)
      }
    }
  }
  return records
}

/** `--ws-*` 里追不到定义层的键。 */
function collectUntraceableTokens(files, tokens) {
  const records = []
  for (const file of files) {
    const lines = stripComments(readRepoFile(file)).split('\n')
    for (const [offset, line] of lines.entries()) {
      for (const match of line.matchAll(WS)) {
        if (match[0].endsWith('-')) continue
        if (tokens.has(match[0])) continue
        records.push(`${file}:${offset + 1}:ws:${match[0]}`)
      }
    }
  }
  return records
}

/** 直引宿主 `--dsw-*`：只许在定义层。 */
function collectHostAliasBypass(files) {
  return collectBy(files, DSW, 'dsw', file => file === PALETTE_FILE)
}

function ratchet(kind, current) {
  if (UPDATE) {
    const baseline = hasRepoFile(BASELINE)
      ? readJson(BASELINE)
      : { revision: TABLE_REVISION, hex: [], dpk: [], ws: [], dsw: [] }
    writeJson(BASELINE, { ...baseline, revision: TABLE_REVISION, [kind]: current })
  }
  assert.ok(hasRepoFile(BASELINE), `缺少基线 ${BASELINE}`)
  const { added, resolved } = compareWithBaseline(current, readJson(BASELINE)[kind] ?? [])
  if (resolved.length > 0) {
    console.log(`[design] ${resolved.length} 条 ${kind} 基线已清，可从 ${BASELINE} 清理（不算失败）：\n${resolved.join('\n')}`)
  }
  return added
}

test('裸 hex：只允许调色板定义层、内联 SVG 与 vendor', () => {
  const added = ratchet('hex', collectBy(listClientSources(), HEX, 'hex', hexAllowed))
  assert.deepEqual(
    added,
    [],
    `新增 ${added.length} 条裸 hex（颜色一律写宿主 alias 或 --ws-*，禁自造色值）：\n${added.join('\n')}`,
  )
})

test('第四套前缀：--dpk-* 必须 0 命中', () => {
  const added = ratchet('dpk', collectBy(listClientSources(), DPK, 'dpk'))
  assert.deepEqual(
    added,
    [],
    `--dpk-* 只声明在 kit 的 .dpk-root 作用域，本仓引用会解析为空：\n${added.join('\n')}`,
  )
})

test('--ws-* 每个键都能追到宿主 alias 或本仓定义层', () => {
  const tokens = traceableTokens()
  assert.ok(tokens.size >= 26, `可追溯键只有 ${tokens.size} 个，定义层抽取失败`)
  const added = ratchet('ws', collectUntraceableTokens(listClientSources(), tokens))
  assert.deepEqual(
    added,
    [],
    `新增 ${added.length} 条追不到定义层的 --ws-*（变量一仓只留一处定义）：\n${added.join('\n')}`,
  )
})

test('直引宿主 --dsw-* 只允许出现在 ui/theme.ts', () => {
  const added = ratchet('dsw', collectHostAliasBypass(listClientSources()))
  assert.deepEqual(
    added,
    [],
    `新增 ${added.length} 条绕过 token 层直引宿主 alias（改走 --ws-* 或 ui/theme.ts）：\n${added.join('\n')}`,
  )
})
