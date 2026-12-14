/**
 * 可选求解器：是否存在「6 个允许落面全部 ≥ 4:1」的**可用**色组？
 *
 * 约束（全部保留，不放宽）：
 *   - 6 个允许落面对比度 ≥ 4:1（比现行阈值 3:1 更严）
 *   - vs 宿主 5 个 state-* 色 ΔE ≥ 15（normal/prot/deut/trit 取最坏）
 *   - vs 宿主 chart-system #adb2b8 ΔE ≥ 15
 *   - 4 个分组色两两 ΔE ≥ 15
 *
 * 额外可用性约束（否则「近黑 / 近白」会平凡满足 4:1，但无法作分组身份色）：
 *   - 饱和度 ≥ 35（有真实色度）
 *   - 亮度落在可用带内（浅色 L∈[12,45]，深色 L∈[62,92]）
 *   - vs label-primary / label-secondary ΔE ≥ 15（标记不得被读成文字）
 *
 * 只做搜索与报告，**不修改任何现行色值**。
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
const CHART = '#adb2b8'
const MIN_C = 4.0, MIN_DE = 15, MIN_S = 35
const L_BAND = { light: [12, 45], dark: [62, 92] }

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
function hsl(h, s, l) {
  s /= 100; l /= 100
  const k = n => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return { r: Math.round(255 * f(0)), g: Math.round(255 * f(8)), b: Math.round(255 * f(4)) }
}
const hx = c => '#' + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('')
const r2 = n => Math.round(n * 100) / 100

const result = {}
for (const theme of ['light', 'dark']) {
  const surfs = SURF[theme].map(h2r)
  const hosts = Object.values(HOST[theme]).map(h2r)
  const texts = Object.values(TEXT[theme]).map(h2r)
  const chart = h2r(CHART)
  const [lmin, lmax] = L_BAND[theme]
  const seen = new Set()
  const all = []
  for (let h = 0; h < 360; h += 3) {
    for (let s = MIN_S; s <= 100; s += 5) {
      for (let l = lmin; l <= lmax; l += 1) {
        const c = hsl(h, s, l)
        const hex = hx(c)
        if (seen.has(hex)) continue
        seen.add(hex)
        const minC = Math.min(...surfs.map(sf => ct(c, sf)))
        if (minC < MIN_C) continue
        const minH = Math.min(...hosts.map(ho => wd(c, ho)))
        if (minH < MIN_DE) continue
        const minT = Math.min(...texts.map(tx => wd(c, tx)))
        if (minT < MIN_DE) continue
        const ch = wd(c, chart)
        if (ch < MIN_DE) continue
        all.push({ hex, c, h, s, l, minC, minH, minT, ch })
      }
    }
  }
  // 按 15° 色相桶取每桶对比度最高者，作为联合搜索的代表元
  const byBucket = new Map()
  for (const x of all) {
    const b = Math.floor(x.h / 15) * 15
    const cur = byBucket.get(b)
    if (!cur || x.minC > cur.minC) byBucket.set(b, x)
  }
  const reps = [...byBucket.values()].sort((a, b) => a.h - b.h)
  result[theme] = { all, reps }

  console.log(`\n=== ${theme} ===`)
  console.log(`  单色可行候选（6 面 ≥4:1 + hostΔE ≥15 + chartΔE ≥15 + 文字ΔE ≥15 + S≥${MIN_S}）：${all.length} 个`)
  console.log(`  色相桶代表元（15° 桶，每桶取对比度最高）：${reps.length} 个`)
  if (reps.length) {
    console.log('  ' + reps.map(x => `${x.h}°:${x.hex}(${r2(x.minC)})`).join('  '))
  }
}

// 联合：在代表元上找两两 ΔE ≥ 15 的四元组（规模小，可穷举）
function joint(reps) {
  const n = reps.length
  const found = []
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    if (wd(reps[a].c, reps[b].c) < MIN_DE) continue
    for (let c = b + 1; c < n; c++) {
      if (wd(reps[a].c, reps[c].c) < MIN_DE || wd(reps[b].c, reps[c].c) < MIN_DE) continue
      for (let d = c + 1; d < n; d++) {
        if (wd(reps[a].c, reps[d].c) < MIN_DE || wd(reps[b].c, reps[d].c) < MIN_DE || wd(reps[c].c, reps[d].c) < MIN_DE) continue
        found.push([reps[a], reps[b], reps[c], reps[d]])
      }
    }
  }
  return found
}

console.log('\n=== 联合求解（4 色两两 ΔE ≥ 15） ===')
let ok = true
for (const theme of ['light', 'dark']) {
  const f = joint(result[theme].reps)
  console.log(`  ${theme}: ${f.length} 个可行四元组`)
  if (f.length) {
    // 取四元组内最小对比度最高者
    f.sort((p, q) => Math.min(...q.map(x => x.minC)) - Math.min(...p.map(x => x.minC)))
    const best = f[0]
    console.log(`    最优：${best.map(x => `${x.hex}(${x.h}°, minC=${r2(x.minC)}, hostΔE=${r2(x.minH)}, chartΔE=${r2(x.ch)})`).join('  ')}`)
  } else { ok = false }
}
console.log(`\n=== 结论 ===`)
console.log(`  6 面全部 ≥4:1 的**可用**色组：${ok ? '存在' : '不存在'}`)
console.log('  注：仅报告，不修改现行色值。')
