const fs = require('fs')
const h = fs.readFileSync('sdump.html', 'utf8')
const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(h)
let t = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const j = /RESULT_JSON_START([\s\S]*?)RESULT_JSON_END/.exec(t)
const r = JSON.parse(j[1])
fs.writeFileSync('search.json', JSON.stringify(r, null, 2))
if (r.error) { console.log('ERROR', r.error); process.exit(0) }
for (const th of ['light', 'dark']) {
  console.log('\n===== ' + th.toUpperCase() + ' =====')
  console.log('tokens: ' + JSON.stringify(r[th].tokens))
  console.log('Phase2 4 色判定:')
  for (const k in r[th].phase2) {
    const v = r[th].phase2[k]
    console.log('  ' + k.padEnd(6) + v.hex + ' minC=' + String(v.minContrast).padEnd(6) + '(' + v.minContrastOn + ') minHostDE=' + String(v.minHostDE).padEnd(7) + '(' + v.minHostKey + ') minPeerDE=' + String(v.minPeerDE).padEnd(7) + '(' + v.minPeerKey + ') ' + (v.pass ? 'PASS' : '*** FAIL ***'))
    console.log('        hostDE: ' + JSON.stringify(v.hostDE))
    console.log('        peerDE: ' + JSON.stringify(v.peerDE))
  }
  console.log('api 替代搜索: count=' + r[th].searchApi.count)
  r[th].searchApi.top.slice(0, 10).forEach(c => console.log('   ' + c.hex + ' h=' + c.h + ' s=' + c.s + ' l=' + c.l + ' minC=' + c.minC + ' minHost=' + c.minH + '(' + c.minHk + ') minPeer=' + c.minP + '(' + c.minPk + ')'))
}
