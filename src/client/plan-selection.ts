/**
 * 预设页「选中 / 预览」交互的纯函数。
 *
 * 画布选中（selected，可编辑）与目录预览（preview，只读）是两条独立状态：
 *   - 点目录未加入行：只进入只读预览，不写 draft、不动画布、不改 revision；
 *   - 点目录已加入行：选中并聚焦画布对应方块，不把它移除；
 *   - 点画布空白：选中与预览同时清空，检查器回空态。
 *
 * 页面测试是 renderToStaticMarkup 静态渲染、没有 jsdom，交互决策先收口到这里，
 * 再由 plan-page.ts 把结果接到 useState；这样纯函数可以被单测直接覆盖。
 */
import type { CatalogEntry } from './ui/plan-canvas.ts'

export interface Selection {
  /** 画布上已选中的方块（可编辑实例 / 权限 / 决策提示） */
  readonly selected: string | null
  /** 目录上正在只读预览的插件（未加入注入集） */
  readonly preview: string | null
}

export const emptySelection: Selection = { selected: null, preview: null }

/**
 * 目录行点击。
 *
 * @param state  当前选中 / 预览状态
 * @param plugin 被点的插件注册名
 * @param joined 是否已在注入集（draft）里
 */
export function clickCatalogRow(state: Selection, plugin: string, joined: boolean): Selection {
  return joined
    ? { selected: plugin, preview: null }
    : { selected: null, preview: plugin }
}

/** 点画布空白：选中与预览同时清空。 */
export function clickBackground(): Selection {
  return emptySelection
}

/**
 * 检查器只读态：预览恒只读；提交中另由调用方传 saving 作为冻结位。
 * 预览路径绝不触碰 draft / record / history，因此这里也不产生任何修订。
 */
export function inspectorFrozen(selection: Selection, planFrozen: boolean): boolean {
  return selection.preview !== null || planFrozen
}

/** 草稿条目口径（与 plan-page 的 DraftEntry 四字段一致）。 */
export interface DraftLike {
  readonly plugin: string
  readonly instanceId: string | null
  readonly readOnly: boolean
  readonly hint: string
}

export type PlanState = 'draft' | 'confirmed' | 'revising'

function sameDraftEntries(a: readonly DraftLike[], b: readonly DraftLike[]): boolean {
  if (a.length !== b.length) return false
  return a.every((entry, index) => {
    const other = b[index]
    return other !== undefined
      && entry.plugin === other.plugin
      && entry.instanceId === other.instanceId
      && entry.readOnly === other.readOnly
      && entry.hint.trim() === other.hint.trim()
  })
}

/** 草稿与已提交方案是否有差异：按 plugin / instanceId / readOnly / hint 四字段比对。 */
export function isDirty(draft: readonly DraftLike[], committed: readonly DraftLike[]): boolean {
  return !sameDraftEntries(draft, committed)
}

/** 方案状态：无记录为 draft；有记录且未改动为 confirmed；有改动为 revising。 */
export function derivePlanState(
  record: { readonly revision: number } | null,
  draft: readonly DraftLike[],
  committed: readonly DraftLike[]
): PlanState {
  if (record === null) return 'draft'
  return isDirty(draft, committed) ? 'revising' : 'confirmed'
}

/** 撤销按钮是否禁用：历史栈为空即禁用。 */
export function canUndo(history: readonly unknown[]): boolean {
  return history.length === 0
}

/** 一次提交（加入 / 移除 / 改提示前）把当前草稿压入历史栈。 */
export function nextHistoryOnCommit<T>(current: readonly T[], draft: T): T[] {
  return [...current, draft]
}

/** 撤销：弹出栈顶，返回剩余栈。 */
export function nextHistoryOnUndo<T>(current: readonly T[]): T[] {
  return current.slice(0, -1)
}

/** 确认动作的两种结果：成功带回方案修订号，失败带回可读错误信息。 */
export type ConfirmResult =
  | { readonly kind: 'success'; readonly plan: { readonly revision: number } }
  | { readonly kind: 'error'; readonly message: string }

export interface ConfirmOutcome {
  readonly draft: DraftLike[]
  readonly history: DraftLike[][]
  readonly notice: string
  readonly noticeRole: 'status' | 'alert'
}

/**
 * 确认结果收口：成功保持草稿、清空历史、以 status 播报修订号；
 * 失败回滚到已提交草稿、清空历史、以 alert 播报错误，不产生半成品修订。
 */
export function confirmOutcome(
  state: { readonly draft: readonly DraftLike[]; readonly committed: readonly DraftLike[]; readonly history: readonly DraftLike[][] },
  result: ConfirmResult
): ConfirmOutcome {
  if (result.kind === 'success') {
    return {
      draft: [...state.draft],
      history: [],
      notice: `已确认，修订号 ${result.plan.revision}`,
      noticeRole: 'status'
    }
  }
  return {
    draft: [...state.committed],
    history: [],
    notice: result.message,
    noticeRole: 'alert'
  }
}

/**
 * 底栏统计文案：只由 draft 与目录工具数推导，预览插件不参与计数。
 * 抽成纯函数是为了锁死「预览前后统计字符串不变」这条约束。
 */
export function footerStats(
  draft: readonly { readonly plugin: string }[],
  byPlugin: ReadonlyMap<string, CatalogEntry>
): string {
  const tools = draft.reduce((sum, item) => sum + (byPlugin.get(item.plugin)?.tools.length ?? 0), 0)
  return `${draft.length} 个插件 · ${tools} 个工具`
}
