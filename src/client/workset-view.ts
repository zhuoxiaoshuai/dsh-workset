/**
 * 工作集在对话主区页签行（对话 / 工作集 / 轨迹）里的挂载点。
 *
 * 宿主 conversation.view 插槽把 sessionId 交给页签组件（同 `trajectory`、`stats`
 * 的挂法），这里把它适配成页面使用的 PluginPageContext。页签激活时组件才挂载、
 * 切走即卸载，因此 `visible` 恒为 true，轮询也只会在本页签显示时跑。
 *
 * 动作卡片「打开」需要切到本页签并把目标视图（确认 / 记录 / 结果 / 模板）带进来：
 * 宿主只给页签条内部提供 selectView，插件拿不到切换 API，所以这里先记下目标，
 * 再点宿主页签条里文本为「工作集」的页签（`data-conversation-tabs` 是宿主为窗口
 * 几何与浏览器测试钉住的锚点）；右侧栏打开导致对话列变窄时，宿主会把页签折进
 * 「…」（更多会话视图）菜单，这里改为展开菜单后点同名菜单项。
 */
import { createElement as h, useEffect, useState } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import { WORKSET_TAB, type WorksetDestination } from '../action-card.ts'
import { Page } from './workbench-page.ts'

/** 宿主页签条里的页签文案，也是 action-card 点击匹配的依据。 */
export const WORKSET_LABEL = '工作集'
/** 对话主区固定第一个页签的文案；从环境确认跳去预设页保存后用它切回对话。 */
export const CONVERSATION_LABEL = '对话'

export interface WorksetOpenOptions {
  /** 预设页打开后直接选中该插件（环境确认里已知触发工具归属）。 */
  readonly focusPlugin?: string
  /** 这次跳转来自环境确认条：预设页保存后切回「对话」而不是停留在记录页。 */
  readonly fromOffer?: boolean
}

interface PendingOpen extends WorksetOpenOptions {
  readonly destination: WorksetDestination
}

const pending = new Map<string, PendingOpen>()

function clickMenuItem(label: string): boolean {
  for (const item of document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')) {
    if (item.textContent?.trim() === label) {
      item.click()
      return true
    }
  }
  return false
}

function clickConversationTabByLabel(label: string): boolean {
  if (typeof document === 'undefined') return false
  const strip = document.querySelector('[data-conversation-tabs]')
  if (strip === null) return false
  for (const button of strip.querySelectorAll<HTMLButtonElement>('button[role="tab"]')) {
    if (button.textContent?.trim() === label) {
      button.click()
      return true
    }
  }
  // 窄列折叠：宿主页签行末尾的「…」按钮（aria-haspopup="menu"）展开后含被折叠的页签。
  const row = (strip as unknown as { parentElement?: { querySelector?: (selector: string) => HTMLButtonElement | null } | null }).parentElement ?? null
  const more = row?.querySelector?.('button[aria-haspopup="menu"]') ?? null
  if (more === null) return false
  more.click()
  if (clickMenuItem(label)) return true
  let tries = 0
  const retry = (): void => {
    if (clickMenuItem(label) || ++tries > 10) return
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(retry)
    else setTimeout(retry, 16)
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(retry)
  else setTimeout(retry, 16)
  return true
}

/**
 * 记下动作卡片要落到的内部视图并尝试切到「工作集」页签。
 * @returns 是否已点到宿主页签（直接页签或「…」菜单项）；false 表示用户需要自己点顶部页签（目标仍会生效）。
 */
export function requestWorksetOpen(sessionId: string, destination: WorksetDestination, options?: WorksetOpenOptions): boolean {
  const entry: PendingOpen = {
    destination,
    ...(options?.focusPlugin === undefined ? {} : { focusPlugin: options.focusPlugin }),
    ...(options?.fromOffer === true ? { fromOffer: true } : {}),
  }
  pending.set(sessionId, entry)
  return clickConversationTabByLabel(WORKSET_LABEL)
}

/** 切回「对话」页签（从环境确认跳去预设页保存成功后继续对话）。 */
export function returnToConversation(): boolean {
  return clickConversationTabByLabel(CONVERSATION_LABEL)
}

/**
 * 读取待跳转目标（只读不清除：StrictMode 会重复调用初始化器）。
 * @returns 可用作 PluginPageContext.navigation 的对象；没有待跳转目标时为 undefined。
 */
export function worksetNavigationFor(sessionId: string): PluginPageContext['navigation'] {
  const open = pending.get(sessionId)
  if (open === undefined) return undefined
  const params: Record<string, unknown> = { destination: open.destination }
  if (open.focusPlugin !== undefined) params.focusPlugin = open.focusPlugin
  if (open.fromOffer === true) params.fromOffer = true
  return { params, revision: 1 }
}

/** conversation.view 页签组件：把插槽给的 sessionId 适配成 PluginPageContext。 */
export function WorksetView(props: { readonly sessionId?: string }): ReturnType<typeof h> {
  const sessionId = props.sessionId ?? ''
  // 页面内部用自己的 AbortController 管取数；这里的 signal 只是契约占位，不随卸载 abort
  // （StrictMode 的模拟卸载会把它提前打掉，而页面也不读它）。
  const [signal] = useState<AbortSignal>(() => new AbortController().signal)
  const [navigation] = useState<PluginPageContext['navigation']>(() => worksetNavigationFor(sessionId))

  useEffect(() => {
    pending.delete(sessionId)
  }, [sessionId])

  return h(Page, {
    conversationId: sessionId,
    tabId: WORKSET_TAB,
    signal,
    visible: true,
    navigation,
    sidebar: undefined,
    actions: undefined
  })
}