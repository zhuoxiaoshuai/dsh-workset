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
 * 检查器只读态：预览恒只读；选中时沿用方案冻结态（已确认后整页只读）。
 * 预览路径绝不触碰 draft / record / history，因此这里也不产生任何修订。
 */
export function inspectorFrozen(selection: Selection, planFrozen: boolean): boolean {
  return selection.preview !== null || planFrozen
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
