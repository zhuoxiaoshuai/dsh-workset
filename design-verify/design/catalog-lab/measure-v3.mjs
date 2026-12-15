/**
 * 目录栏 v3 几何实测：把关键节点的 getBoundingClientRect 写进 <pre>，
 * 用 chrome --headless --dump-dom 取回来，核对 8px 光学网格是否对齐。
 * node --experimental-strip-types measure-v3.mjs <view> <mode>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const view = process.argv[2] ?? 'single'
const mode = process.argv[3] ?? 'light'
const src = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/v3-${view}-${mode}.html`

const probe = `
<script>
setTimeout(() => {
  const out = [];
  const r = (label, el) => {
    if (!el) { out.push(label + ': null'); return; }
    const b = el.getBoundingClientRect();
    out.push(label + ': x=' + b.x.toFixed(1) + ' y=' + b.y.toFixed(1) +
      ' w=' + b.width.toFixed(1) + ' h=' + b.height.toFixed(1) +
      ' right=' + b.right.toFixed(1));
  };
  const q = s => document.querySelector(s);
  const qa = s => Array.from(document.querySelectorAll(s));
  r('panel', q('[aria-label="插件目录"]'));
  r('title', q('[aria-label="插件目录"] span'));
  r('search', q('.ws-cat-search'));
  r('searchIcon', q('.ws-cat-search svg'));
  r('searchInput', q('.ws-cat-search input'));
  const heads = qa('[role="heading"]');
  heads.forEach((el, i) => r('heading' + i + '[' + (el.textContent || '').trim().slice(0, 8) + ']', el));
  qa('.ws-cat-row').forEach((el, i) => {
    const spans = el.children;
    r('row' + i, el);
    r('  plate' + i, spans[0]);
    r('  text' + i, spans[1]);
    r('  tail' + i, spans[2]);
  });
  const pill = q('[role="heading"] span:last-child');
  r('pill0', pill);
  const autoHead = q('.ws-cat-auto-head');
  r('autoHead', autoHead);
  const pre = document.createElement('pre');
  pre.id = 'measure';
  pre.textContent = out.join('\\n');
  document.body.appendChild(pre);
}, 200);
</script>`

const html = readFileSync(src, 'utf8').replace('</body>', probe + '</body>')
const out = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/measure-v3-${view}-${mode}.html`
writeFileSync(out, html, 'utf8')
console.log(out)