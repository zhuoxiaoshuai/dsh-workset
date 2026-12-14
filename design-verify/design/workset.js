/* 插件工作集 · 设计稿辅助脚本
   1. 图标：内联 SVG + currentColor，六个插件六个不同形状
   2. 主题：?theme=dark 强制深色；不缓存任何 token 值（全部走 CSS var） */
(function () {
  'use strict'

  var S = 'stroke="currentColor" stroke-width="1.25" fill="none" stroke-linecap="round" stroke-linejoin="round"'
  var ICONS = {
    /* --- 六个插件，六个不同形状 --- */
    /* 1 数据库：圆柱 */
    database: '<ellipse cx="8" cy="3.6" rx="5" ry="2"/><path d="M3 3.6v8.8c0 1.1 2.24 2 5 2s5-.9 5-2V3.6"/><path d="M3 8c0 1.1 2.24 2 5 2s5-.9 5-2"/>',
    /* 2 接口：插头 */
    api: '<path d="M6 1.5v3M10 1.5v3"/><path d="M3.5 4.5h9v3a4.5 4.5 0 0 1-9 0z"/><path d="M8 12v2.5"/>',
    /* 3 远程执行：终端 */
    terminal: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M4.2 6l2.3 2-2.3 2"/><path d="M8.4 10.2h3.4"/>',
    /* 4 代码搜索：尖括号 + 放大镜 */
    codesearch: '<path d="M5.6 4.2L2.4 7.4l3.2 3.2"/><path d="M10.4 4.2l3.2 3.2-3.2 3.2"/><circle cx="8" cy="11.6" r="2.1"/><path d="M9.5 13.1l1.6 1.6"/>',
    /* 5 工具搜索：扳手 */
    toolsearch: '<path d="M13.6 3.4a3.2 3.2 0 0 1-4.3 3.9L4 12.6a1.4 1.4 0 0 1-2-2l5.3-5.3a3.2 3.2 0 0 1 3.9-4.3L9.4 2.8l.5 2.2 2.2.5z"/>',
    /* 6 画图：柱状图 */
    draw: '<path d="M2 13.5h12"/><rect x="3" y="8" width="2.4" height="5.5"/><rect x="6.8" y="4.5" width="2.4" height="9"/><rect x="10.6" y="6.5" width="2.4" height="7"/>',

    /* --- 状态与通用图标 --- */
    check: '<path d="M3 8.4l3.2 3.2L13 4.8"/>',
    cross: '<path d="M4 4l8 8M12 4l-8 8"/>',
    blocked: '<circle cx="8" cy="8" r="5.5"/><path d="M4.1 11.9l7.8-7.8"/>',
    interrupted: '<path d="M4 3.5h8M4 8h6M4 12.5h8"/><path d="M12 6.5v3" stroke-dasharray="1.2 1.4"/>',
    pause: '<rect x="4.5" y="3.5" width="2.4" height="9" rx="0.6"/><rect x="9.1" y="3.5" width="2.4" height="9" rx="0.6"/>',
    lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
    eye: '<path d="M1.5 8S3.9 3.8 8 3.8 14.5 8 14.5 8 12.1 12.2 8 12.2 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
    plus: '<path d="M8 3.5v9M3.5 8h9"/>',
    grip: '<circle cx="6" cy="4" r="0.9" fill="currentColor" stroke="none"/><circle cx="10" cy="4" r="0.9" fill="currentColor" stroke="none"/><circle cx="6" cy="8" r="0.9" fill="currentColor" stroke="none"/><circle cx="10" cy="8" r="0.9" fill="currentColor" stroke="none"/><circle cx="6" cy="12" r="0.9" fill="currentColor" stroke="none"/><circle cx="10" cy="12" r="0.9" fill="currentColor" stroke="none"/>',
    chevdown: '<path d="M4 6l4 4 4-4"/>',
    chevright: '<path d="M6 4l4 4-4 4"/>',
    search: '<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2l3.3 3.3"/>',
    copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5V3.7a1.2 1.2 0 0 0-1.2-1.2H3.7a1.2 1.2 0 0 0-1.2 1.2v5.6a1.2 1.2 0 0 0 1.2 1.2h1.8"/>',
    warn: '<path d="M8 2.2l6.2 10.6H1.8z"/><path d="M8 6.4v3.2M8 11.3v.1"/>',
    question: '<circle cx="8" cy="8" r="5.5"/><path d="M6.4 6.3a1.7 1.7 0 1 1 2.5 1.5c-.6.4-.9.8-.9 1.5M8 11.4v.1"/>',
    zoomout: '<circle cx="7" cy="7" r="4.2"/><path d="M5.2 7h3.6M10.2 10.2l3.3 3.3"/>',
    zoomin: '<circle cx="7" cy="7" r="4.2"/><path d="M5.2 7h3.6M7 5.2v3.6M10.2 10.2l3.3 3.3"/>',
    fit: '<path d="M2.5 6V3.5a1 1 0 0 1 1-1H6M10 2.5h2.5a1 1 0 0 1 1 1V6M13.5 10v2.5a1 1 0 0 1-1 1H10M6 13.5H3.5a1 1 0 0 1-1-1V10"/>',
    x: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
    arrowdown: '<path d="M8 2.5v10M4 9l4 4 4-4"/>'
  }

  function svg(name, size) {
    var body = ICONS[name]
    if (!body) { return '' }
    var s = size || 16
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 16 16" ' + S +
      ' aria-hidden="true" focusable="false" style="flex:0 0 ' + s + 'px">' + body + '</svg>'
  }

  /* 等宽标识符中间省略：保留首 8 + 末 6 字符，上限 20 字符（Phase 1 §3.4）。
     工具名前缀是插件名、后缀是动作，两头都有信息，尾部省略会把动作丢掉。 */
  var MID_HEAD = 8, MID_TAIL = 6, MID_MAX = 20
  function midEllipsis(s) {
    if (!s || s.length <= MID_MAX) return s
    return s.slice(0, MID_HEAD) + '\u2026' + s.slice(s.length - MID_TAIL)
  }

  function applyMidEllipsis() {
    /* 胶囊工具名与泳道块内工具名用中间省略；甘特行首 56px 太窄，保留尾部省略。
       两级：① 超 20 字符先按「首 8 + 末 6」截断；② 再拆 head/tail 两段交给 CSS 做宽度级中间省略。 */
    var nodes = document.querySelectorAll('[data-mid], .ws-pname, .ws-lt')
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i]
      if (el.getAttribute('data-mid-done')) continue
      var full = el.getAttribute('data-full') || el.textContent.trim()
      el.setAttribute('data-full', full)
      el.setAttribute('title', full)          /* 凡省略必带 tooltip 全文 */
      var s = full.length > MID_MAX
        ? full.slice(0, MID_HEAD) + '\u2026' + full.slice(full.length - MID_TAIL)
        : full
      var cut = s.length > MID_HEAD ? MID_HEAD : Math.ceil(s.length / 2)
      var h = document.createElement('span'); h.className = 'ws-mid-h'; h.textContent = s.slice(0, cut)
      var t = document.createElement('span'); t.className = 'ws-mid-t'; t.textContent = s.slice(cut)
      while (el.firstChild) el.removeChild(el.firstChild)
      el.appendChild(h); el.appendChild(t)
      el.setAttribute('data-mid-done', '1')
    }
  }

  function hydrate() {
    var nodes = document.querySelectorAll('[data-ic]')
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i]
      var size = parseInt(el.getAttribute('data-ic-size') || '16', 10)
      el.innerHTML = svg(el.getAttribute('data-ic'), size)
      el.style.display = 'inline-flex'
      el.style.flex = '0 0 ' + size + 'px'
    }
    applyMidEllipsis()
  }

  /* 主题：?theme=dark 强制深色。不读取也不缓存任何 token 值。 */
  function applyTheme() {
    var m = /[?&]theme=(dark|light)/.exec(window.location.search)
    var want = m ? m[1] : null
    if (want === 'dark') { document.body.setAttribute('data-ds-dark-theme', '') }
    else if (want === 'light') { document.body.removeAttribute('data-ds-dark-theme') }
    var lbl = document.getElementById('ws-theme-label')
    if (lbl) {
      lbl.textContent = document.body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
    }
  }

  function toggleTheme() {
    if (document.body.hasAttribute('data-ds-dark-theme')) {
      document.body.removeAttribute('data-ds-dark-theme')
    } else {
      document.body.setAttribute('data-ds-dark-theme', '')
    }
    applyTheme()
  }

  function boot() {
    hydrate()
    applyTheme()
    var btn = document.getElementById('ws-theme-toggle')
    if (btn) { btn.addEventListener('click', toggleTheme) }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }

  window.wsIcon = svg
  window.wsMidEllipsis = midEllipsis
})()
