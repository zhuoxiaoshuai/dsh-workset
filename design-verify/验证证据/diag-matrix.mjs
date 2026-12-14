/**
 * 全矩阵诊断：4 个分组色 × 2 主题 × 所有真实落色表面（含 rgba 合成面）。
 * 只读分析，不修改任何断言阈值。
 */
const GROUP = {
  light: { data: '#1d3409', api: '#a11795', code: '#aa1852', tool: '#209780' },
  dark:  { data: '#daf471', api: '#f5b8e6', code: '#e56c84', tool: '#d2f9ec' }
}
// 宿主 token 实测值（probe-tokens.html，Chrome getComputedStyle）
const T = {
  light: {
    bgBase: '#ffffff', cardFill: '#fafafa', cardFillHover: '#f5f5f5',
    ghostFill: '#ebeef2', ghostHover: '#e9ecf2', hoverSolid: '#f1f3f5',
    iHoverOverCard: '#edeeef', iHoverOverGhost: '#dfe3e8',
    iActiveOverCard: '#e5e6e8', iActiveOverGhost: '#d7dbe1'
  },
  dark: {
    bgBase: '#151517', cardFill: '#212123', cardFillHover: '#292929',
    ghostFill: '#43454a', ghostHover: '#61666b', hoverSolid: '#353638',
    iHoverOverCard: '#333335', iHoverOverGhost: '#525458',
    iActiveOverCard: '#404042', iActiveOverGhost: '#5d5f63'
  }
}
const h2r = h => { const n = parseInt(h.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 } }
const lum = c => { const f = v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
const ct = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const r2 = n => (Math.round(n * 100) / 100).toFixed(2)

const SURF_LABEL = {
  bgBase: 'L0 bg-base',
  cardFill: 'L1 card-fill',
  cardFillHover: 'L1 card-fill-hover',
  ghostFill: 'L2 ghost-active-fill',
  ghostHover: 'L2 ghost-active-hover',
  hoverSolid: 'interactive-hover-solid',
  iHoverOverCard: 'iHover over card-fill',
  iHoverOverGhost: 'iHover over L2',
  iActiveOverCard: 'L3 iActive over card-fill',
  iActiveOverGhost: 'L3 iActive over L2'
}

for (const theme of ['light', 'dark']) {
  console.log(`\n=== ${theme.toUpperCase()} — 分组色 vs 表面（阈值 3:1，标记 = ✗） ===`)
  const keys = Object.keys(T[theme])
  console.log('  ' + '表面'.padEnd(28) + Object.keys(GROUP[theme]).map(k => k.padStart(8)).join(''))
  for (const sk of keys) {
    const s = h2r(T[theme][sk])
    let row = '  ' + (SURF_LABEL[sk] + ' ' + T[theme][sk]).padEnd(28)
    for (const [gk, gh] of Object.entries(GROUP[theme])) {
      const v = ct(h2r(gh), s)
      row += ((v >= 3 ? ' ' : '✗') + r2(v)).padStart(8)
    }
    console.log(row)
  }
}

console.log('\n=== 结论：每个分组色在两套主题下「可用表面」白名单 ===')
for (const gk of ['data', 'api', 'code', 'tool']) {
  const okL = Object.keys(T.light).filter(sk => ct(h2r(GROUP.light[gk]), h2r(T.light[sk])) >= 3)
  const okD = Object.keys(T.dark).filter(sk => ct(h2r(GROUP.dark[gk]), h2r(T.dark[sk])) >= 3)
  const both = okL.filter(s => okD.includes(s))
  console.log(`  ${gk.padEnd(5)} 浅 ${GROUP.light[gk]} / 深 ${GROUP.dark[gk]}`)
  console.log(`         两套都过: ${both.join(', ') || '(无)'}`)
  const badD = Object.keys(T.dark).filter(s => !okD.includes(s))
  if (badD.length) console.log(`         深色不过: ${badD.join(', ')}`)
}
