/**
 * 记录页「导出报告」的客户端小工具：取数、拼文件名、触发浏览器下载。
 * 下载通过 Blob + `<a download>` 完成，不经过宿主额外路由；无 document 时静默跳过（SSR 测试）。
 */
import { getJson } from './host.ts'

export interface HostReport {
  readonly filenameBase: string
  readonly markdown: string
  readonly data: unknown
}

export function reportFileName(base: string, format: 'md' | 'json'): string {
  return `${base}.${format}`
}

/** 报告取数：`turn` 为 null 时由宿主取最新一轮。 */
export async function fetchReport(sessionId: string, turn: number | null, signal?: AbortSignal): Promise<HostReport> {
  const query = `sessionId=${encodeURIComponent(sessionId)}${turn === null ? '' : `&turn=${turn}`}`
  const payload = await getJson<{ report: HostReport }>(`/plugins/workset/report?${query}`, signal)
  return payload.report
}

export function downloadText(filename: string, text: string, mime: string): string {
  if (typeof document === 'undefined') return filename
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
  return filename
}