/**
 * 截图校验：解码 PNG，输出尺寸、平均亮度、唯一色数、亮/暗像素占比。
 * 目的：客观确认「非空白」且「深色轮确实是深色」（上一轮踩过深色读到浅色值的坑）。
 * 纯 Node，无依赖（zlib 内置）。
 */
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

function decodePng(buf) {
  let p = 8
  let width = 0, height = 0, bitDepth = 0, colorType = 0
  const idat = []
  while (p < buf.length) {
    const len = buf.readUInt32BE(p)
    const type = buf.toString('ascii', p + 4, p + 8)
    const data = buf.subarray(p + 8, p + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4)
      bitDepth = data[8]; colorType = data[9]
    } else if (type === 'IDAT') { idat.push(data) }
    else if (type === 'IEND') break
    p += 12 + len
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 4
  const bpp = channels * (bitDepth / 8)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const out = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0
      const b = y > 0 ? out[dst - stride + x] : 0
      const c = (x >= bpp && y > 0) ? out[dst - stride + x - bpp] : 0
      let v = raw[src + x]
      switch (filter) {
        case 1: v += a; break
        case 2: v += b; break
        case 3: v += (a + b) >> 1; break
        case 4: {
          const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
          v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c)
          break
        }
      }
      out[dst + x] = v & 255
    }
  }
  return { width, height, channels, data: out, stride }
}

const FILES = [
  ['preset-desktop-light.png', 'light', 1280, 900],
  ['preset-desktop-dark.png', 'dark', 1280, 900],
  ['preset-mobile-light.png', 'light', 390, 844],
  ['preset-mobile-dark.png', 'dark', 390, 844],
  ['record-flow-desktop-light.png', 'light', 1280, 900],
  ['record-flow-desktop-dark.png', 'dark', 1280, 900],
  ['record-timeline-desktop-light.png', 'light', 1280, 900],
  ['record-timeline-desktop-dark.png', 'dark', 1280, 900],
  ['record-mobile-light.png', 'light', 390, 844],
  ['record-mobile-dark.png', 'dark', 390, 844],
  ['states-matrix-light.png', 'light', 1280, 2749],
  ['states-matrix-dark.png', 'dark', 1280, 2749]
]

const dir = 'G:/ai/DSH/dsh-workset/design-verify/design/'
let bad = 0
console.log('文件'.padEnd(36) + '尺寸'.padEnd(12) + '平均亮度'.padStart(9) + '唯一色'.padStart(8) + '暗像素%'.padStart(9) + '  判定')
console.log('-'.repeat(96))

for (const [f, theme, ew, eh] of FILES) {
  const { width, height, channels, data, stride } = decodePng(readFileSync(dir + f))
  let sum = 0, n = 0, dark = 0
  const colors = new Set()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = y * stride + x * channels
      const r = data[o], g = data[o + 1], b = data[o + 2]
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      sum += lum; n++
      if (lum < 60) dark++
      colors.add((r << 16) | (g << 8) | b)
    }
  }
  const avg = sum / n
  const darkPct = (dark / n) * 100
  const problems = []
  if (width !== ew || height !== eh) problems.push(`尺寸应为 ${ew}x${eh}`)
  if (colors.size < 8) problems.push('近乎单色（疑似空白）')
  // 主题判定：浅色轮应以亮像素为主，深色轮应以暗像素为主
  if (theme === 'light' && avg < 100) problems.push('浅色轮平均亮度过低（疑似渲染成深色）')
  if (theme === 'dark' && avg > 110) problems.push('深色轮平均亮度过高（疑似读到浅色 token）')
  const verdict = problems.length ? '✗ ' + problems.join('；') : '✓ 通过'
  if (problems.length) bad++
  console.log(
    f.padEnd(36) + `${width}x${height}`.padEnd(12) +
    avg.toFixed(1).padStart(9) + String(colors.size).padStart(8) +
    darkPct.toFixed(1).padStart(9) + '  ' + verdict
  )
}
console.log('-'.repeat(96))
console.log(bad === 0 ? '全部 12 张校验通过' : `有 ${bad} 张存在问题`)
process.exit(bad === 0 ? 0 : 1)
