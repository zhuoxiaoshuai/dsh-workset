/**
 * 页面外壳：注入主题变量一次、挂 `ws-root` 根，并给页面一个同源 JSON 取数口。
 *
 * 主题：`themeCss` 的 `<style>` 只插一次；inline 变量兜底始终写，
 * 值来自同一份声明，重复写不会与宿主 `<style>` 冲突（都是 `--ws-*`）。
 */
import { createElement as h, useEffect, useState } from 'react'
import type { CSSProperties, ReactElement, ReactNode, Ref } from 'react'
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

export function WorksetRoot(props: { readonly children?: ReactNode; readonly overlay?: boolean }): ReactElement {
  const [dark, setDark] = useState<boolean>(() => isHostDark())
  useEffect(() => {
    ensureThemeStyle()
    return subscribeHostTheme(() => { setDark(isHostDark()) })
  }, [])
  const overlay = props.overlay === true
  return h(
    'div',
    {
      className: WS_ROOT_CLASS,
      // 宿主页签面板默认让内容把整页撑高、由宿主滚动，顶栏/统计会一起滚走。
      // 声明全高视图（与宿主「轨迹」页同一约定）后，宿主把内容区锁成视口高度、
      // 输入框改为悬浮在底部；底部按宿主发布的输入框高度留空，页面内部自己滚。
      // 浮层形态（空白新会话的「工作集设置」）不在宿主滚动容器里，不吃这条约定。
      ...(overlay ? {} : { 'data-conversation-composer-overlay': '' }),
      style: {
        ...themeVars(dark),
        height: '100%',
        width: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
        paddingBottom: overlay ? 0 : 'var(--dsh-composer-height, 0px)',
        background: 'var(--ws-surface-page)',
        color: 'var(--ws-text-primary)'
      }
    },
    props.children
  )
}

/**
 * 只提供 `--ws-*` 主题变量与样式表，不强制铺满页面：
 * 用于挂在宿主对话区里的内联卡片（空白新会话入口的环境芯片弹层），可随宿主深浅色切换。
 */
export function WorksetTheme(props: { readonly children?: ReactNode; readonly style?: CSSProperties; readonly rootRef?: Ref<HTMLDivElement> }): ReactElement {
  const [dark, setDark] = useState<boolean>(() => isHostDark())
  useEffect(() => {
    ensureThemeStyle()
    return subscribeHostTheme(() => { setDark(isHostDark()) })
  }, [])
  return h(
    'div',
    {
      className: WS_ROOT_CLASS,
      ref: props.rootRef,
      style: { ...themeVars(dark), ...props.style }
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
