/**
 * 定向求解：把 6 面全部提到 ≥4:1 的**最小改动**方案。
 *
 * 现状（现行值在 6 个允许落面上的最坏对比度）：
 *   浅色：data 11.66 / api 5.87 / code 6.09 / **tool 3.11**  ← 只有 tool 不达 4:1
 *   深色：data 7.84 / api 5.89 / **code 3.11** / tool 8.45   ← 只有 code 不达 4:1
 *
 * 所以只需各换一个色。目标：改动最小（与现值 ΔE 最小），且满足全部硬约束：
 *   - 6 个允许落面 ≥ 4:1
 *   - vs 宿主 5 个 state-* ΔE ≥ 15（normal/prot/deut/trit 最坏）
 *   - vs chart-system #adb2b8 ΔE ≥ 15
 *   - vs 另 3 个分组色 ΔE ≥ 15
 *   - vs label-primary / label-secondary ΔE ≥ 15（标记不得读成文字）
 *
 * 只报告，**不修改任何现行色值**。
 */
const SURF = {
  light: ['#ffffff', '#fafafa', '#f5f5f5', '#ebeef2', '#f1f3f5', '#edeeef'],
  dark: ['#151517', '#212123', '#292929', '#43454a', '#353638', '#333335']
}
const HOST = {
  light: { error: '#ec1313', warn: '#f59e0b', success: '#22c55e', business: '#4176e6', done: '#7c3aed' },
  dark: { error: '#f25a5a', warn: '#f59e0b', success: '#22c55e', business: '#7aaaff', done: '#a78bfa' }
}
const TEXT = {
  light: { primary: '#0f1115', secondary: '#61666b' },
  dark: { primary: '#f9fafb', secondary: '#cfd3d6' }
}
const CURRENT = {
  light: { data: '#1d3409', api: '#a11795', code: '#aa1852', tool: '#209780' },
  dark: { data: '#daf471', api: '#f5b8e6', code: '#e56c84', tool: '#d2f9ec' }
}
const CHART = '#adb2b8'
const MIN_C = 4.0, MIN_DE = 15

const h2r = h => { const n = parseInt(h.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 } }
const lum = c => { const f = v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
const ct = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const lin = v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
function lab(c) {
  const r = lin(c.r), g = lin(c.g), b = lin(c.b)
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
  const Y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / 1.0
  const Z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(X), fy = f(Y), fz = f(Z)
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}
const dE = (p, q) => { const a = lab(p), b = lab(q); return Math.sqrt((a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2) }
const CVD = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]
}
function sim(c, k) {
  const M = CVD[k], r = lin(c.r), g = lin(c.g), b = lin(c.b)
  const l = [M[0][0] * r + M[0][1] * g + M[0][2] * b, M[1][0] * r + M[1][1] * g + M[1][2] * b, M[2][0] * r + M[2][1] * g + M[2][2] * b]
  const e = v => { const cl = Math.max(0, Math.min(1, v)); const s = cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055; return Math.round(s * 255) }
  return { r: e(l[0]), g: e(l[1]), b: e(l[2]) }
}
const wd = (a, b) => Math.min(dE(a, b), dE(sim(a, 'protan'), sim(b, 'protan')), dE(sim(a, 'deutan'), sim(b, 'deutan')), dE(sim(a, 'tritan'), sim(b, 'tritan')))
const hx = c => '#' + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('')
const r2 = n => Math.round(n * 100) / 100

// 现状最坏对比度
console.log('=== 现行值在 6 个允许落面上的最坏对比度 ===')
for (const theme of ['light', 'dark']) {
  const s = SURF[theme].map(h2r)
  for (const [gk, gh] of Object.entries(CURRENT[theme])) {
    const v = Math.min(...s.map(sf => ct(h2r(gh), sf)))
    console.log(`  ${theme}/${gk.padEnd(5)} ${gh}  最坏 ${r2(v)}:1  ${v >= MIN_C ? '✓ 达 4:1' : '✗ 不达 4:1'}`)
  }
}

// 需要替换的位：浅 tool、深 code
const TARGET = { light: 'tool', dark: 'code' }

for (const theme of ['light', 'dark']) {
  const gk = TARGET[theme]
  const cur = h2r(CURRENT[theme][gk])
  const others = Object.entries(CURRENT[theme]).filter(([k]) => k !== gk).map(([, v]) => h2r(v))
  const surfs = SURF[theme].map(h2r)
  const hosts = Object.values(HOST[theme]).map(h2r)
  const texts = Object.values(TEXT[theme]).map(h2r)
  const chart = h2r(CHART)

  const found = []
  // 在现值邻域内密集扫描 RGB 立方体
  for (let dr = -60; dr <= 60; dr++) {
    for (let dg = -60; dg <= 60; dg++) {
      for (let db = -60; db <= 60; db++) {
        const c = { r: cur.r + dr, g: cur.g + dg, b: cur.b + db }
        if (c.r < 0 || c.r > 255 || c.g < 0 || c.g > 255 || c.b < 0 || c.b > 255) continue
        const minC = Math.min(...surfs.map(sf => ct(c, sf)))
        if (minC < MIN_C) continue
        if (Math.min(...hosts.map(ho => wd(c, ho))) < MIN_DE) continue
        if (Math.min(...texts.map(tx => wd(c, tx))) < MIN_DE) continue
        if (wd(c, chart) < MIN_DE) continue
        if (Math.min(...others.map(o => wd(c, o))) < MIN_DE) continue
        found.push({ hex: hx(c), c, minC, change: dE(c, cur) })
      }
    }
  }
  found.sort((a, b) => a.change - b.change)
  console.log(`\n=== ${theme} / ${gk} 最小改动替换（现值 ${CURRENT[theme][gk]}） ===`)
  console.log(`  邻域内满足全部硬约束的候选：${found.length} 个`)
  if (found.length) {
    console.log('  改动最小的 8 个：')
    for (const x of found.slice(0, 8)) {
      console.log(`    ${x.hex}  与现值 ΔE=${r2(x.change)}  6 面最坏 ${r2(x.minC)}:1`)
    }
  } else {
    console.log('  邻域 ±60 内无解 —— 需要更大改动')
  }
}

console.log('\n=== 结论 ===')
console.log('  仅报告，不修改现行色值。是否采纳由主理人二次决策。')
