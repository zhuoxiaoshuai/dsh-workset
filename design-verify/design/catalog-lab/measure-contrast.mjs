/**
 * 对比度实测：把目录里新出现的「次要文字 / 图标」配对算成 WCAG 比值。
 * node --experimental-strip-types measure-contrast.mjs light|dark|states
 */
import { readFileSync, writeFileSync } from 'node:fs'

const variant = process.argv[2] ?? 'light'
const htmlPath = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/new-${variant}.html`

const script = `
<script>
setTimeout(() => {
  const rgb = s => {
    const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null;
    const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    const a = parts.length > 3 ? parts[3] : 1;
    return { r: parts[0], g: parts[1], b: parts[2], a };
  };
  const hex = s => {
    const m = s.match(/#([0-9a-f]{6})/i); if (!m) return null;
    const v = parseInt(m[1], 16); return { r: (v>>16)&255, g: (v>>8)&255, b: v&255, a: 1 };
  };
  const lum = c => {
    const f = v => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
    return 0.2126*f(c.r) + 0.7152*f(c.g) + 0.0722*f(c.b);
  };
  const blend = (fg, bg) => ({ r: fg.r*fg.a + bg.r*(1-fg.a), g: fg.g*fg.a + bg.g*(1-fg.a), b: fg.b*fg.a + bg.b*(1-fg.a), a: 1 });
  const ratio = (a, b) => {
    const L1 = lum(a), L2 = lum(b);
    return (Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
  };
  const cs = el => getComputedStyle(el);
  const color = el => rgb(cs(el).color);
  const bg = el => rgb(cs(el).backgroundColor);
  const effectiveBg = el => {
    let node = el;
    while (node) {
      const c = cs(node).backgroundColor;
      const p = rgb(c);
      if (p && p.a > 0) return node === el ? p : blend(p, { r:255,g:255,b:255,a:1 });
      node = node.parentElement;
    }
    return { r:255,g:255,b:255,a:1 };
  };
  const panel = document.querySelector('[aria-label="插件目录"]');
  const search = document.querySelector('.ws-cat-search');
  const input = search.querySelector('input');
  const placeholder = getComputedStyle(input, '::placeholder').color;
  const meta = document.querySelector('[id$="-desc"]');
  const cat = document.querySelector('[aria-label="已接入插件"] div div span');
  const tile = document.querySelector('.ws-cat-row > span');
  const icon = tile ? tile.querySelector('svg') : null;
  const stateText = document.querySelector('.ws-cat-row span[style*="flex:none"] span:last-child');
  const row = document.querySelector('.ws-cat-row');

  const data = {
    panelBg: cs(panel).backgroundColor,
    panelColor: cs(panel).color,
    searchBg: cs(search).backgroundColor,
    placeholder: { color: placeholder, ratioOnSearch: ratio(rgb(placeholder), bg(search)) },
    meta: { color: cs(meta).color, ratioOnPanel: ratio(color(meta), bg(panel)) },
    category: { color: cs(cat).color, ratioOnPanel: ratio(color(cat), bg(panel)) },
    tile: { bg: cs(tile).backgroundColor, icon: cs(icon).color, ratioIconOnTile: ratio(rgb(cs(icon).stroke), bg(tile)) },
    state: stateText ? { color: cs(stateText).color, ratioOnPanel: ratio(color(stateText), bg(panel)) } : null,
    rowText: { name: cs(document.querySelector('.ws-cat-row span span')).color }
  };
  document.title = JSON.stringify(data);
}, 400);
</script>`

const html = readFileSync(htmlPath, 'utf8').replace('</body>', script + '</body>')
const out = `G:/ai/DSH/dsh-workset/design-verify/design/catalog-lab/measure-${variant}.html`
writeFileSync(out, html, 'utf8')
console.log(out)
