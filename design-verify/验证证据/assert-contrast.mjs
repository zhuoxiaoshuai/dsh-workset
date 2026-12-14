/**
 * 构建期对比度断言。
 *
 * 分组色对比度      4 色 × 2 主题 × 6 个允许落面 = 48 条   阈值 ≥ 3.0:1
 * 分组色 vs 宿主状态色 ΔE  4 × 2 × 5 = 40 条              阈值 ≥ 15（含 prot/deut/trit）
 * 分组色两两 ΔE     6 对 × 2 主题 = 12 条                 阈值 ≥ 15
 * 失败底色 + label-primary  2 条                          阈值 ≥ 4.5:1
 * 表面层级 L2 vs L1 4 条                                  阈值 ≥ 1.1:1
 *
 * 任何一条不达标就让构建失败 —— 分组色是插件自建色，没有宿主 CI 替我们兜底。
 *
 * 用法：`node assert-contrast.mjs`（纯 Node，无依赖）。
 *
 * 数值来源：`design-verify/probe-tokens.html` 实机测量
 * （Chrome headless + getComputedStyle；带 alpha 的值按 fg*a + bg*(1-a) 合成到目标表面）。
 * **本文件里的每个表面色值都是 probe 实测值，不是声称值。**
 */

const GROUP_HEX = {
  light: { data: '#1d3409', api: '#a11795', code: '#aa1852', tool: '#209780' },
  dark: { data: '#daf471', api: '#f5b8e6', code: '#e56c84', tool: '#d2f9ec' }
}

/**
 * 允许分组色标记落色的表面（6 个）。
 *
 * 判定依据：4 个分组色 × 2 主题在这 6 个面上**全部** ≥ 3:1（最坏值 3.11，见 L2）。
 * 槽位名与宿主 token 名严格一致，不允许「声称 A 实际是 B」。
 *
 * | 槽位             | 宿主 token                                          | 浅       | 深       |
 * |------------------|-----------------------------------------------------|----------|----------|
 * | bgBase           | --dsw-alias-bg-base                                 | #ffffff  | #151517  |
 * | cardFill         | --dsw-alias-card-fill                               | #fafafa  | #212123  |
 * | cardFillHover    | --dsw-alias-card-fill-hover                          | #f5f5f5  | #292929  |
 * | ghostActiveFill  | --dsw-alias-button-ghost-active-fill（L2）           | #ebeef2  | #43454a  |
 * | hoverSolid       | --dsw-alias-interactive-bg-hover-solid               | #f1f3f5  | #353638  |
 * | iHoverOverCard   | --dsw-alias-interactive-bg-hover 合成到 card-fill     | #edeeef  | #333335  |
 *
 * ⚠️ L2（ghostActiveFill）上的余量只有 0.11：深 code #e56c84 = 3.11、浅 tool #209780 = 3.11。
 * 若将来宿主调 `--dsw-alias-button-ghost-active-fill`，这两个色会第一时间破线 —— 断言会红。
 */
const SURFACES = {
  light: {
    bgBase: '#ffffff',
    cardFill: '#fafafa',
    cardFillHover: '#f5f5f5',
    ghostActiveFill: '#ebeef2',
    hoverSolid: '#f1f3f5',
    iHoverOverCard: '#edeeef'
  },
  dark: {
    bgBase: '#151517',
    cardFill: '#212123',
    cardFillHover: '#292929',
    ghostActiveFill: '#43454a',
    hoverSolid: '#353638',
    iHoverOverCard: '#333335'
  }
}

/**
 * 禁止分组色标记落色的表面（4 个）。
 *
 * **这里刻意不做对比度断言。** 原因：设计规则本身就禁止分组色标记落在这些面上，
 * 所以「不达标」是规则的结果而不是缺陷 —— 设断言只会产生 6 条噪声红。
 *
 * 真正的作用是给代码评审一份对照清单：任何人把分组色标记（2px 竖条 / 16px 图标 /
 * 6–8px 圆点）放到下列面上，都应被评审拦下。
 *
 * | 禁止面                      | 宿主 token                              | 浅       | 深       | 最坏实测                |
 * |-----------------------------|-----------------------------------------|----------|----------|-------------------------|
 * | ghostActiveHover            | --dsw-alias-button-ghost-active-hover   | #e9ecf2  | #61666b  | 深 code 1.88            |
 * | iHoverOverGhostActiveFill   | interactive-bg-hover 合成到 L2           | #dfe3e8  | #525458  | 浅 tool 2.81 / 深 code 2.46 |
 * | iActiveOverGhostActiveFill  | interactive-bg-active 合成到 L2          | #d7dbe1  | #5d5f63  | 浅 tool 2.61 / 深 code 2.07 |
 * | iActiveOverCardFill         | interactive-bg-active 合成到 card-fill   | #e5e6e8  | #404042  | 浅 tool 2.90            |
 *
 * 规律：**只要底色从 L2 再往上叠一层，code(深) 与 tool(浅) 就同时破 3:1。**
 *
 * 落面规则（与设计稿说明 §3.1 一致）：
 *   1. 允许落面：分组色标记只落在上面 SURFACES 的 6 个面上。
 *   2. 禁止落面：任何 hover 叠在 L2 上、任何 selected / active 态 —— 这些状态下
 *      分组色标记**切换为 `label-primary`**，与该状态本来就要用的 1px `label-primary` 描边同色。
 *   3. 身份兜底：分组身份由图标形状 + 插件名文字承载（视觉规范 §7.3 本就强制第二通道），不依赖色。
 */
const FORBIDDEN_SURFACES = [
  {
    slot: 'ghostActiveHover',
    token: '--dsw-alias-button-ghost-active-hover',
    light: '#e9ecf2',
    dark: '#61666b',
    worst: '深 code #e56c84 = 1.88',
    rule: '只用于不带分组色标记的 ghost 按钮'
  },
  {
    slot: 'iHoverOverGhostActiveFill',
    token: '--dsw-alias-interactive-bg-hover 合成到 button-ghost-active-fill',
    light: '#dfe3e8',
    dark: '#525458',
    worst: '浅 tool #209780 = 2.81 / 深 code #e56c84 = 2.46',
    rule: 'hover 叠在 L2 上 → 标记改 label-primary'
  },
  {
    slot: 'iActiveOverGhostActiveFill',
    token: '--dsw-alias-interactive-bg-active 合成到 button-ghost-active-fill',
    light: '#d7dbe1',
    dark: '#5d5f63',
    worst: '浅 tool #209780 = 2.61 / 深 code #e56c84 = 2.07',
    rule: 'selected/active 叠在 L2 上 → 标记改 label-primary'
  },
  {
    slot: 'iActiveOverCardFill',
    token: '--dsw-alias-interactive-bg-active 合成到 card-fill',
    light: '#e5e6e8',
    dark: '#404042',
    worst: '浅 tool #209780 = 2.90',
    rule: 'selected/active 叠在 L1 上 → 标记改 label-primary'
  }
]

/** 宿主 5 个 state-* 色（硬约束）。 */
const HOST_STATE = {
  light: { error: '#ec1313', warn: '#f59e0b', success: '#22c55e', business: '#4176e6', done: '#7c3aed' },
  dark: { error: '#f25a5a', warn: '#f59e0b', success: '#22c55e', business: '#7aaaff', done: '#a78bfa' }
}

const MIN_CONTRAST = 3.0
const MIN_DELTA_E = 15

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
function relLum(c) {
  const ch = v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b)
}
function contrast(a, b) {
  const la = relLum(a), lb = relLum(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
function lin(v) { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
function toLab(c) {
  const r = lin(c.r), g = lin(c.g), b = lin(c.b)
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
  const Y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / 1.0
  const Z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(X), fy = f(Y), fz = f(Z)
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}
function dE76(p, q) {
  const a = toLab(p), b = toLab(q)
  return Math.sqrt((a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2)
}
const CVD = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]
}
function simulate(c, kind) {
  const M = CVD[kind]
  const r = lin(c.r), g = lin(c.g), b = lin(c.b)
  const l = [
    M[0][0] * r + M[0][1] * g + M[0][2] * b,
    M[1][0] * r + M[1][1] * g + M[1][2] * b,
    M[2][0] * r + M[2][1] * g + M[2][2] * b
  ]
  const e = v => { const cl = Math.max(0, Math.min(1, v)); const s = cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055; return Math.round(s * 255) }
  return { r: e(l[0]), g: e(l[1]), b: e(l[2]) }
}
function worstDE(a, b) {
  return Math.min(
    dE76(a, b),
    dE76(simulate(a, 'protan'), simulate(b, 'protan')),
    dE76(simulate(a, 'deutan'), simulate(b, 'deutan')),
    dE76(simulate(a, 'tritan'), simulate(b, 'tritan'))
  )
}

const failures = []
const r2 = n => Math.round(n * 100) / 100

let nContrast = 0, nHostDE = 0, nPeerDE = 0
let worstContrast = { v: Infinity }
let worstHostDE = { v: Infinity }
let worstPeerDE = { v: Infinity }

for (const theme of ['light', 'dark']) {
  const groups = GROUP_HEX[theme]
  const surfaces = SURFACES[theme]
  const host = HOST_STATE[theme]

  // 1. 对比度：4 色 × 6 个允许落面
  for (const [gk, ghex] of Object.entries(groups)) {
    const c = hexToRgb(ghex)
    for (const [sk, shex] of Object.entries(surfaces)) {
      nContrast++
      const v = contrast(c, hexToRgb(shex))
      if (v < worstContrast.v) worstContrast = { v, theme, gk, ghex, sk, shex }
      if (v < MIN_CONTRAST) {
        failures.push(`[contrast] ${theme}/${gk} ${ghex} on ${sk} ${shex} = ${r2(v)} < ${MIN_CONTRAST}`)
      }
    }
  }

  // 2. 与宿主状态色 ΔE：4 色 × 5 宿主色
  for (const [gk, ghex] of Object.entries(groups)) {
    const c = hexToRgb(ghex)
    for (const [hk, hhex] of Object.entries(host)) {
      nHostDE++
      const v = worstDE(c, hexToRgb(hhex))
      if (v < worstHostDE.v) worstHostDE = { v, theme, gk, ghex, hk, hhex }
      if (v < MIN_DELTA_E) {
        failures.push(`[deltaE-host] ${theme}/${gk} ${ghex} vs ${hk} ${hhex} = ${r2(v)} < ${MIN_DELTA_E}`)
      }
    }
  }

  // 3. 分组色两两 ΔE
  const keys = Object.keys(groups)
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      nPeerDE++
      const v = worstDE(hexToRgb(groups[keys[i]]), hexToRgb(groups[keys[j]]))
      if (v < worstPeerDE.v) worstPeerDE = { v, theme, a: keys[i], b: keys[j] }
      if (v < MIN_DELTA_E) {
        failures.push(`[deltaE-peer] ${theme}/${keys[i]} vs ${keys[j]} = ${r2(v)} < ${MIN_DELTA_E}`)
      }
    }
  }
}

// 4. 失败底色：color-mix(state-error-primary 16%, card-fill) + label-primary 必须 ≥ 4.5
const FAIL_FILL = {
  light: { bg: '#f8d5d5', fg: '#0f1115' },
  dark: { bg: '#422a2c', fg: '#f9fafb' }
}
let nFailFill = 0
for (const [theme, v] of Object.entries(FAIL_FILL)) {
  nFailFill++
  const c = contrast(hexToRgb(v.bg), hexToRgb(v.fg))
  if (c < 4.5) failures.push(`[fail-fill] ${theme} ${v.bg} + ${v.fg} = ${r2(c)} < 4.5`)
}

// 5. 表面层级：L2 inset 对 L1 panel 必须 ≥ 1.1（浅色下 bg-base vs card-fill 只有 1.04，不作层级通道）
const SURFACE_PAIRS = [
  ['light', 'cardFill', '#fafafa', 'ghostActiveFill', '#ebeef2', 1.1],
  ['light', 'cardFill', '#fafafa', 'ghostActiveHover', '#e9ecf2', 1.1],
  ['dark', 'cardFill', '#212123', 'ghostActiveFill', '#43454a', 1.1],
  ['dark', 'cardFill', '#212123', 'hoverSolid', '#353638', 1.1]
]
let nSurfacePair = 0
for (const [theme, an, ah, bn, bh, min] of SURFACE_PAIRS) {
  nSurfacePair++
  const c = contrast(hexToRgb(ah), hexToRgb(bh))
  if (c < min) failures.push(`[surface] ${theme} ${an} ${ah} vs ${bn} ${bh} = ${r2(c)} < ${min}`)
}

const total = nContrast + nHostDE + nPeerDE + nFailFill + nSurfacePair

if (failures.length > 0) {
  console.error(`\n对比度断言失败（${failures.length} 条）：\n`)
  failures.forEach(f => console.error('  ' + f))
  console.error('')
  process.exit(1)
}

console.log('对比度断言全部通过：')
console.log(`  分组色对比度  4 色 × 2 主题 × 6 允许落面 = ${nContrast} 条，阈值 ≥ ${MIN_CONTRAST}:1`)
console.log(`    最坏值 ${r2(worstContrast.v)}:1  ← ${worstContrast.theme}/${worstContrast.gk} ${worstContrast.ghex} on ${worstContrast.sk} ${worstContrast.shex}`)
console.log(`  分组色 vs 宿主状态色 ΔE  4 × 2 × 5 = ${nHostDE} 条，阈值 ≥ ${MIN_DELTA_E}（含 prot/deut/trit）`)
console.log(`    最坏值 ${r2(worstHostDE.v)}  ← ${worstHostDE.theme}/${worstHostDE.gk} ${worstHostDE.ghex} vs ${worstHostDE.hk} ${worstHostDE.hhex}`)
console.log(`  分组色两两 ΔE  6 对 × 2 主题 = ${nPeerDE} 条，阈值 ≥ ${MIN_DELTA_E}`)
console.log(`    最坏值 ${r2(worstPeerDE.v)}  ← ${worstPeerDE.theme}/${worstPeerDE.a} vs ${worstPeerDE.b}`)
console.log(`  失败底色 + label-primary  ${nFailFill} 条，阈值 ≥ 4.5:1`)
console.log(`  表面层级 L2 vs L1  ${nSurfacePair} 条，阈值 ≥ 1.1:1`)
console.log(`  ── 合计 ${total} 条断言，全部通过`)
console.log('')
console.log(`禁止落面清单（${FORBIDDEN_SURFACES.length} 个，规格约束，不设对比度断言）：`)
for (const f of FORBIDDEN_SURFACES) {
  console.log(`  ${f.slot.padEnd(26)} 浅 ${f.light} / 深 ${f.dark}  最坏 ${f.worst}`)
  console.log(`  ${''.padEnd(26)} 规则：${f.rule}`)
}
console.log('')
console.log('  说明：这些面按设计规则本就不允许分组色标记落下，「不达标」是规则结果而非缺陷，')
console.log('        故不设断言以免产生噪声红。清单供代码评审核对。')

export { SURFACES, FORBIDDEN_SURFACES, GROUP_HEX }
