const r = require('./results.json')
const pad = (s, n) => String(s).padEnd(n)

for (const th of ['light', 'dark']) {
  const d = r[th]
  console.log('\n' + '='.repeat(78))
  console.log('THEME: ' + th.toUpperCase())
  console.log('='.repeat(78))

  console.log('\n--- [B] 失败底色 + label-primary 文字 ---')
  Object.keys(d.failFill).forEach(k => {
    const v = d.failFill[k]
    const flag = v.ratio >= 4.5 ? 'PASS' : (v.ratio >= 3 ? 'fail(3:1 only)' : 'FAIL')
    console.log(`  ${pad(k, 42)} bg=${pad(v.bg, 9)} fg=${pad(v.fg, 9)} ${pad(v.ratio, 7)} ${flag}`)
  })

  console.log('\n--- [B] 失败描边/图标 errPrimary 可见性 ---')
  Object.keys(d.failStroke).forEach(k => {
    const v = d.failStroke[k]
    const flag = v.ratio >= 3 ? 'PASS(3:1)' : 'FAIL'
    console.log(`  ${pad(k, 34)} bg=${pad(v.bg, 9)} stroke=${pad(v.stroke, 9)} ${pad(v.ratio, 7)} ${flag}`)
  })

  console.log('\n--- 块底 --ws-block-fill 候选 ---')
  Object.keys(d.blockFill).forEach(k => {
    const v = d.blockFill[k]
    console.log(`  ${pad(k, 32)} bg=${pad(v.bg, 9)} text=${pad(v.textRatio, 6)} sec=${pad(v.secondaryRatio, 6)} vsCard=${pad(v.vsCard, 6)} vsBase=${v.vsBase}`)
  })

  console.log('\n--- 审批竖带 ---')
  console.log('  ' + JSON.stringify(d.approvalBand))
  console.log('--- 中断开口段底 ---')
  console.log('  ' + JSON.stringify(d.norecordFill))

  console.log('\n--- [C] 表面实际色值 ---')
  Object.keys(d.surfaces).forEach(k => console.log(`  ${pad(k, 42)} ${d.surfaces[k]}`))

  console.log('\n--- [C] 表面两两对比度 ---')
  Object.keys(d.surfacePairs).forEach(k => {
    const v = d.surfacePairs[k]
    const flag = v >= 1.1 ? 'visible(>=1.1)' : 'NOT VISIBLE (<1.1)'
    console.log(`  ${pad(k, 56)} ${pad(v, 7)} ${flag}`)
  })

  console.log('\n--- 描边对比度（合成后） ---')
  Object.keys(d.borders).forEach(k => {
    const v = d.borders[k]
    console.log(`  ${pad(k, 18)} onCard=${pad(v.onCard, 6)} onBase=${pad(v.onBase, 6)} onGhostActive=${v.onGhostActive}`)
  })

  console.log('\n--- 文字对比度 ---')
  Object.keys(d.text).forEach(tk => {
    const row = d.text[tk]
    const parts = Object.keys(row).map(bk => `${bk}=${row[bk]}`).join('  ')
    console.log(`  ${pad(tk, 18)} ${parts}`)
  })

  console.log('\n--- 状态色（图标/描边用） ---')
  Object.keys(d.stateColors).forEach(k => {
    const v = d.stateColors[k]
    console.log(`  ${pad(k, 26)} ${pad(v.hex, 9)} hue=${pad(v.hue, 4)} onBase=${pad(v.onBase, 6)} onCard=${pad(v.onCard, 6)} onGhost=${v.onGhostActive}`)
  })

  console.log('\n--- 状态浅底 + 文字 ---')
  Object.keys(d.stateSurfaces).forEach(k => {
    const v = d.stateSurfaces[k]
    console.log(`  ${pad(k, 26)} ${pad(v.hex, 9)} labelPrimary=${pad(v.labelPrimary, 6)} labelSecondary=${pad(v.labelSecondary, 6)} vsCard=${v.vsCard}`)
  })

  console.log('\n--- 分组色（自建，走真实 CSS 变量级联） ---')
  Object.keys(d.groups).forEach(k => {
    const v = d.groups[k]
    console.log(`  ${pad(k, 6)} ${pad(v.hex, 9)} hue=${pad(v.hue, 4)} onBase=${pad(v.onBase, 6)} onCard=${pad(v.onCard, 6)} onGhost=${pad(v.onGhostActive, 6)} onLayer3=${v.onLayer3}`)
    Object.keys(v.minDeltaE).forEach(hk => {
      const e = v.minDeltaE[hk]
      console.log(`      vs ${pad(hk, 11)} normal=${pad(e.normal, 6)} prot=${pad(e.prot, 6)} deut=${pad(e.deut, 6)} trit=${pad(e.trit, 6)} worst=${e.worst}`)
    })
  })

  console.log('\n--- 分组色两两 ΔE ---')
  Object.keys(d.groupPairs).forEach(k => {
    const v = d.groupPairs[k]
    console.log(`  ${pad(k, 18)} normal=${pad(v.normal, 6)} prot=${pad(v.prot, 6)} deut=${pad(v.deut, 6)} trit=${pad(v.trit, 6)} worst=${v.worst}`)
  })
}

console.log('\n' + '='.repeat(78))
console.log('宿主覆盖机制验证（宿主在 body 上声明 --dsw-workset-group-data: rgb(1,2,3)）')
console.log('  light: ' + JSON.stringify(r.hostOverride.light))
console.log('  dark : ' + JSON.stringify(r.hostOverride.dark))
console.log('  期望 data 位被覆盖为 #010203，其余保持自建值')
