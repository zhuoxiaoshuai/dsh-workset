const fs = require('fs')
const html = fs.readFileSync('dump.html', 'utf8')
const pre = /<pre id="out">([\s\S]*?)<\/pre>/.exec(html)
if (!pre) { console.log('NO PRE'); process.exit(1) }
let t = pre[1]
t = t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const j = /RESULT_JSON_START([\s\S]*?)RESULT_JSON_END/.exec(t)
if (!j) { console.log('NO JSON MARKER. pre head:', t.slice(0, 300)); process.exit(1) }
const r = JSON.parse(j[1])
fs.writeFileSync('results.json', JSON.stringify(r, null, 2))
console.log('WROTE results.json')
console.log('light theme:', JSON.stringify(r.light.theme))
console.log('dark  theme:', JSON.stringify(r.dark.theme))
