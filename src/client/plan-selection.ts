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
import type { WorksetPlanFieldValue } from '../workset/types.ts'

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

/** 草稿条目口径（与 plan-page 的 DraftEntry 一致；instanceId 仅为旧测试/旧调用兼容）。 */
export interface DraftLike {
  readonly plugin: string
  readonly targets?: readonly { readonly id: string; readonly children?: readonly string[] }[]
  readonly instanceId?: string | null
  readonly hint: string
  readonly fields?: Readonly<Record<string, WorksetPlanFieldValue>>
  readonly recordVisible?: boolean
}

export type PlanState = 'draft' | 'confirmed' | 'revising'

function stableFields(fields: Readonly<Record<string, WorksetPlanFieldValue>> | undefined): string {
  if (fields === undefined) return ''
  return JSON.stringify(Object.keys(fields).sort().map(key => [key, fields[key]]))
}

function stableTargets(entry: DraftLike): string {
  const targets = entry.targets ?? (entry.instanceId === undefined || entry.instanceId === null ? [] : [{ id: entry.instanceId, children: [] }])
  return JSON.stringify(targets
    .map(target => [target.id, [...(target.children ?? [])].sort()])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))))
}

function sameDraftEntries(a: readonly DraftLike[], b: readonly DraftLike[]): boolean {
  if (a.length !== b.length) return false
  return a.every((entry, index) => {
    const other = b[index]
    return other !== undefined
      && entry.plugin === other.plugin
      && stableTargets(entry) === stableTargets(other)
      && entry.hint.trim() === other.hint.trim()
      && stableFields(entry.fields) === stableFields(other.fields)
      && (entry.recordVisible !== false) === (other.recordVisible !== false)
  })
}

/** 草稿与已提交方案是否有差异：按插件、实例、提示、业务参数、记录开关比对。 */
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
export interface ConfirmResult {
  readonly kind: 'success'
  readonly plan: { readonly revision: number }
}
export interface ConfirmErrorResult {
  readonly kind: 'error'
  readonly message: string
}
export type ConfirmOutcomeResult = ConfirmResult | ConfirmErrorResult

export type ConfirmOutcome<T extends DraftLike = DraftLike> = {
  readonly draft: T[]
  readonly history: T[][]
  readonly notice: string
  readonly noticeRole: 'status' | 'alert'
}

/**
 * 确认结果收口：成功保持草稿、清空历史、以 status 播报修订号；
 * 失败同样保持草稿与撤销历史，以 alert 播报错误，不产生半成品修订。
 *
 * 失败不回滚是刻意取舍：Host 的早拒（`target-invalid` / `PARAM_MISMATCH`）要求用户
 * 「回到预设页为该插件选目标」，草稿被打回已提交版本就等于把刚应用出来的内容连同
 * undo 一起扔掉，提示语描述的补救动作在原地已经做不到（WS-03 尾巴）。
 */
export function confirmOutcome<T extends DraftLike>(
  state: { readonly draft: readonly T[]; readonly committed: readonly T[]; readonly history: readonly T[][] },
  result: ConfirmResult | ConfirmErrorResult
): ConfirmOutcome<T> {
  if (result.kind === 'success') {
    return {
      draft: [...state.draft],
      history: [],
      notice: `已确认，修订号 ${result.plan.revision}`,
      noticeRole: 'status'
    }
  }
  return {
    draft: [...state.draft],
    history: [...state.history],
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
