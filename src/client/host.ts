/**
 * 页面外壳：注入主题变量一次、挂 `ws-root` 根，并给页面一个同源 JSON 取数口。
 *
 * 主题：`themeCss` 的 `<style>` 只插一次；inline 变量兜底始终写，
 * 值来自同一份声明，重复写不会与宿主 `<style>` 冲突（都是 `--ws-*`）。
 */
import { createElement as h, useEffect, useState } from 'react'
import type { ReactElement, ReactNode, Ref } from 'react'
import { WS_ROOT_CLASS, isHostDark, subscribeHostTheme, themeCss, themeVars } from './ui/theme.ts'

const STYLE_ID = 'workset-theme'

function ensureThemeStyle(): void {
  if (typeof document === 'undefined') return
  if (document.getElementById(STYLE_ID) !== null) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = themeCss
  document.head.appendChild(style)
}

export function WorksetRoot(props: {
  readonly children?: ReactNode
  /** 视图根 ref：窄宽量容器（W-05）观察的就是它，不量 window。 */
  readonly rootRef?: Ref<HTMLDivElement>
  /** 视图的面板语义（`role=tabpanel` + `aria-labelledby`），由 `viewPanelProps` 给。 */
  readonly panel?: { readonly id: string; readonly role: 'tabpanel'; readonly 'aria-labelledby': string }
}): ReactElement {
  const [dark, setDark] = useState<boolean>(() => isHostDark())
  useEffect(() => {
    ensureThemeStyle()
    return subscribeHostTheme(() => { setDark(isHostDark()) })
  }, [])
  return h(
    'div',
    {
      ref: props.rootRef,
      ...(props.panel ?? {}),
      className: WS_ROOT_CLASS,
      style: {
        ...themeVars(dark),
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
        background: 'var(--ws-surface-page)',
        color: 'var(--ws-text-primary)'
      }
    },
    props.children
  )
}

export class HostRequestError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'HostRequestError'
    this.code = code
  }
}

/** 同源无正文写操作：带 cookie，非 2xx 抛 `HostRequestError`。 */
export async function postNoContent(path: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    signal
  })
  if (!response.ok) throw new HostRequestError(`http-${response.status}`, `操作失败（${response.status}）`)
}

/** 同源取数：带 cookie，非 2xx 抛 `HostRequestError`（code 取宿主错误体的 code）。 */
export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
    signal
  })
  return decodeJson<T>(response)
}

/** 同源 JSON 写操作：模板保存/更新/删除。 */
export async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal
  })
  return decodeJson<T>(response)
}

async function decodeJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let code = `http-${response.status}`
    let message = `请求失败（${response.status}）`
    try {
      const body = await response.json() as unknown
      if (typeof body === 'object' && body !== null) {
        const record = body as Record<string, unknown>
        const nested = typeof record.error === 'object' && record.error !== null ? record.error as Record<string, unknown> : undefined
        if (typeof record.code === 'string') code = record.code
        else if (nested !== undefined && typeof nested.code === 'string') code = nested.code
        if (typeof record.message === 'string') message = record.message
        else if (nested !== undefined && typeof nested.message === 'string') message = nested.message
      }
    } catch { /* 错误体不是 JSON 时保留状态码 */ }
    throw new HostRequestError(code, message)
  }
  return await response.json() as T
}
