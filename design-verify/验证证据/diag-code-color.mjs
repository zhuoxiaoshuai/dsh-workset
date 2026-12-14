/**
 * 诊断脚本（只读分析，不修改 assert-contrast.mjs 的任何阈值）。
 * 目的：#e56c84 在 dark/ghostHover 上对比度 1.88 < 3，给出可选解法的量化依据。
 */

const SURFACES = {
  light: { bgBase: '#ffffff', cardFill: '#fafafa', ghostActive: '#ebeef2', layer3: '#ffffff', ghostHover: '#e9ecf2' },
  dark: { bgBase: '#151517', cardFill: '#212123', ghostActive: '#43454a', layer3: '#353638', ghostHover: '#61666b' }
}
const HOST_STATE = {
  light: { error: '#ec1313', warn: '#f59e0b', success: '#22c55e', business: '#4176e6', done: '#7c3aed' },
  dark: { error: '#f25a5a', warn: '#f59e0b', success: '#22c55e', business: '#7aaaff', done: '#a78bfa' }
}
const GROUP_HEX = {
  light: { data: '#1d3409', api: '#a11795', code: '#aa1852', tool: '#209780' },
  dark: { data: '#daf471', api: '#f5b8e6', code: '#e56c84', tool: '#d2f9ec' }
}

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 } }
function relLum(c) { const ch = v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }; return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b) }
function contrast(a, b) { const la = relLum(a), lb = relLum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05) }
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
function dE76(p, q) { const a = toLab(p), b = toLab(q); return Math.sqrt((a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2) }
const CVD = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]
}
function simulate(c, kind) {
  const M = CVD[kind]; const r = lin(c.r), g = lin(c.g), b = lin(c.b)
  const l = [M[0][0] * r + M[0][1] * g + M[0][2] * b, M[1][0] * r + M[1][1] * g + M[1][2] * b, M[2][0] * r + M[2][1] * g + M[2][2] * b]
  const e = v => { const cl = Math.max(0, Math.min(1, v)); const s = cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055; return Math.round(s * 255) }
  return { r: e(l[0]), g: e(l[1]), b: e(l[2]) }
}
function worstDE(a, b) { return Math.min(dE76(a, b), dE76(simulate(a, 'protan'), simulate(b, 'protan')), dE76(simulate(a, 'deutan'), simulate(b, 'deutan')), dE76(simulate(a, 'tritan'), simulate(b, 'tritan'))) }
const r2 = n => Math.round(n * 100) / 100

console.log('=== A. 现状：dark/code #e56c84 在 5 个表面上的对比度 ===')
for (const [sk, sh] of Object.entries(SURFACES.dark)) {
  console.log(`  ${sk.padEnd(12)} ${sh}  ${r2(contrast(hexToRgb('#e56c84'), hexToRgb(sh)))}:1`)
}

console.log('\n=== B. 旧值 #fda5b7 对比（回归基线） ===')
for (const [sk, sh] of Object.entries(SURFACES.dark)) {
  console.log(`  ${sk.padEnd(12)} ${sh}  ${r2(contrast(hexToRgb('#fda5b7'), hexToRgb(sh)))}:1`)
}

console.log('\n=== C. #e56c84 与宿主状态色 ΔE（dark） ===')
let minHost = 999, minHostName = ''
for (const [hk, hh] of Object.entries(HOST_STATE.dark)) {
  const v = worstDE(hexToRgb('#e56c84'), hexToRgb(hh))
  if (v < minHost) { minHost = v; minHostName = hk }
  console.log(`  vs ${hk.padEnd(9)} ${hh}  ${r2(v)}`)
}
console.log(`  → minHostHard = ${r2(minHost)} (${minHostName})`)

console.log('\n=== D. #e56c84 与其他三个分组色 ΔE（dark） ===')
for (const [gk, gh] of Object.entries(GROUP_HEX.dark)) {
  if (gk === 'code') continue
  console.log(`  vs ${gk.padEnd(6)} ${gh}  ${r2(worstDE(hexToRgb('#e56c84'), hexToRgb(gh)))}`)
}

console.log('\n=== E. #e56c84 vs 宿主 chart-system #adb2b8（CVD 最差） ===')
console.log(`  ${r2(worstDE(hexToRgb('#e56c84'), hexToRgb('#adb2b8')))}  （旧值 #fda5b7 = ${r2(worstDE(hexToRgb('#fda5b7'), hexToRgb('#adb2b8')))}）`)

console.log('\n=== F. 候选解：在 dark/ghostHover #61666b 上达到 ≥3:1 的「代码与执行」色 ===')
// 沿 #e56c84 的色相提亮，扫描
function hsl(h, s, l) {
  s /= 100; l /= 100
  const k = n => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return { r: Math.round(255 * f(0)), g: Math.round(255 * f(8)), b: Math.round(255 * f(4)) }
}
const toHex = c => '#' + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('')
const base = hexToRgb('#e56c84')
const rows = []
for (let l = 55; l <= 92; l += 1) {
  for (const s of [70, 78, 86, 94, 100]) {
    const c = hsl(351, s, l)
    const hex = toHex(c)
    const minS = Math.min(...Object.values(SURFACES.dark).map(sh => contrast(c, hexToRgb(sh))))
    const minH = Math.min(...Object.values(HOST_STATE.dark).map(hh => worstDE(c, hexToRgb(hh))))
    const minP = Math.min(...Object.entries(GROUP_HEX.dark).filter(([k]) => k !== 'code').map(([, gh]) => worstDE(c, hexToRgb(gh))))
    const chart = worstDE(c, hexToRgb('#adb2b8'))
    if (minS >= 3 && minH >= 15 && minP >= 15) rows.push({ hex, s, l, minS, minH, minP, chart })
  }
}
rows.sort((a, b) => a.l - b.l)
console.log('  hex       S   L   minSurface  minHostΔE  minPeerΔE  chartΔE')
for (const r of rows.slice(0, 18)) {
  console.log(`  ${r.hex}  ${String(r.s).padStart(3)}  ${String(r.l).padStart(2)}   ${r2(r.minS).padStart(6)}:1    ${r2(r.minH).padStart(6)}    ${r2(r.minP).padStart(6)}    ${r2(r.chart).padStart(6)}`)
}
console.log(`  候选数 = ${rows.length}`)

console.log('\n=== G. 方案对比：不在 ghostHover 上落分组色（改为 label-primary） ===')
console.log('  深色 label-primary 在 ghostHover #61666b 上 =', r2(contrast(hexToRgb('#f9fafb'), hexToRgb('#61666b'))) + ':1')
console.log('  深色 label-primary 在 ghostActive #43454a 上 =', r2(contrast(hexToRgb('#f9fafb'), hexToRgb('#43454a'))) + ':1')
console.log('  深色 label-secondary 在 ghostHover #61666b 上 =', r2(contrast(hexToRgb('#b4b9c0'), hexToRgb('#61666b'))) + ':1')
console.log('  （规范已要求 hover 态文字升到 label-primary，故 hover 面上分组色本身不是必需通道）')
