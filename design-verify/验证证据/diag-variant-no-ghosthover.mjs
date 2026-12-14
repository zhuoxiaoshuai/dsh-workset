/**
 * 构建期对比度断言。
 *
 * 4 个分组色 × 2 主题 × 5 个落色表面 = 40 个对比度断言
 * 4 个分组色 × 2 主题 × 5 个宿主状态色 = 40 个 ΔE 断言（含 prot/deut/trit）
 * 4 个分组色两两 × 2 主题 = 12 个 ΔE 断言
 *
 * 任何一条不达标就让构建失败 —— 分组色是插件自建色，没有宿主 CI 替我们兜底。
 * 数值来源：design-verify 实机测量（Chrome headless + getComputedStyle）。
 *
 * 用法：`node assert-contrast.mjs`（纯 Node，无依赖）。
 */

const GROUP_HEX = {
  light: { data: '#1d3409', api: '#a11795', code: '#aa1852', tool: '#209780' },
  dark: { data: '#daf471', api: '#f5b8e6', code: '#e56c84', tool: '#d2f9ec' }
}

/** 落色表面：实测色值（宿主 token 解析后）。 */
const SURFACES = {
  light: {
    bgBase: '#ffffff',
    cardFill: '#fafafa',
    ghostActive: '#ebeef2',
    layer3: '#ffffff',
    ghostHover: '#fafafa'
  },
  dark: {
    bgBase: '#151517',
    cardFill: '#212123',
    ghostActive: '#43454a',
    layer3: '#353638',
    ghostHover: '#212123'
  }
}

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

for (const theme of ['light', 'dark']) {
  const groups = GROUP_HEX[theme]
  const surfaces = SURFACES[theme]
  const host = HOST_STATE[theme]

  // 1. 对比度：4 色 × 5 表面
  for (const [gk, ghex] of Object.entries(groups)) {
    const c = hexToRgb(ghex)
    for (const [sk, shex] of Object.entries(surfaces)) {
      const v = contrast(c, hexToRgb(shex))
      if (v < MIN_CONTRAST) {
        failures.push(`[contrast] ${theme}/${gk} ${ghex} on ${sk} ${shex} = ${r2(v)} < ${MIN_CONTRAST}`)
      }
    }
  }

  // 2. 与宿主状态色 ΔE：4 色 × 5 宿主色
  for (const [gk, ghex] of Object.entries(groups)) {
    const c = hexToRgb(ghex)
    for (const [hk, hhex] of Object.entries(host)) {
      const v = worstDE(c, hexToRgb(hhex))
      if (v < MIN_DELTA_E) {
        failures.push(`[deltaE-host] ${theme}/${gk} ${ghex} vs ${hk} ${hhex} = ${r2(v)} < ${MIN_DELTA_E}`)
      }
    }
  }

  // 3. 分组色两两 ΔE
  const keys = Object.keys(groups)
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const v = worstDE(hexToRgb(groups[keys[i]]), hexToRgb(groups[keys[j]]))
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
for (const [theme, v] of Object.entries(FAIL_FILL)) {
  const c = contrast(hexToRgb(v.bg), hexToRgb(v.fg))
  if (c < 4.5) failures.push(`[fail-fill] ${theme} ${v.bg} + ${v.fg} = ${r2(c)} < 4.5`)
}

// 5. 表面层级：L2 inset 对 L1 panel 必须 ≥ 1.1（浅色下 bg-base vs card-fill 只有 1.04，不作层级通道）
const SURFACE_PAIRS = [
  ['light', 'cardFill', '#fafafa', 'ghostActive', '#ebeef2', 1.1],
  ['light', 'cardFill', '#fafafa', 'ghostHover', '#e9ecf2', 1.1],
  ['dark', 'cardFill', '#212123', 'ghostActive', '#43454a', 1.1],
  ['dark', 'cardFill', '#212123', 'layer3', '#353638', 1.1]
]
for (const [theme, an, ah, bn, bh, min] of SURFACE_PAIRS) {
  const c = contrast(hexToRgb(ah), hexToRgb(bh))
  if (c < min) failures.push(`[surface] ${theme} ${an} ${ah} vs ${bn} ${bh} = ${r2(c)} < ${min}`)
}

if (failures.length > 0) {
  console.error(`\n对比度断言失败（${failures.length} 条）：\n`)
  failures.forEach(f => console.error('  ' + f))
  console.error('')
  process.exit(1)
}

console.log('对比度断言全部通过：')
console.log(`  分组色对比度  4 色 × 2 主题 × 5 表面 = 40 条，阈值 ≥ ${MIN_CONTRAST}:1`)
console.log(`  分组色 vs 宿主状态色 ΔE  4 × 2 × 5 = 40 条，阈值 ≥ ${MIN_DELTA_E}（含 prot/deut/trit）`)
console.log(`  分组色两两 ΔE  6 对 × 2 主题 = 12 条，阈值 ≥ ${MIN_DELTA_E}`)
console.log('  失败底色 + label-primary  2 条，阈值 ≥ 4.5:1')
console.log('  表面层级 L2 vs L1  4 条，阈值 ≥ 1.1:1')
