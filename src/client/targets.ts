/**
 * 检查器「目标」多选的纯函数：把插件声明的实例收敛成可渲染选项。
 *
 * 规则：
 *   - 不按页面环境过滤。宿主当前版本没有执行期环境字段，页面环境只是标签；
 *     过滤会把数据库的 SIT/UAT/PVT 目标全部藏掉。
 *   - 目标的环境用 `sub` 显示为等宽小字，保留 provider 给的顺序。
 *   - `children` 是二级选项（例如连接下的数据库）；没有就不渲染第二级。
 *   - 单目标自动选中；多目标默认不选，避免默认替用户做决定。
 */
import type { SelectOption } from './ui/controls.ts'
import type { CatalogEntry } from './ui/plan-canvas.ts'
import type { WorksetPlanInstance } from '../workset/types.ts'

export interface TargetOption extends SelectOption {
  /** 二级选项：数据库 / schema / 命名空间；空数组或缺省表示没有。 */
  children?: readonly SelectOption[]
}

export function targetOptions(entry: CatalogEntry | null): readonly TargetOption[] {
  if (entry === null) return []
  return entry.instances.map(instance => ({
    value: instance.id,
    label: instance.label,
    ...(typeof instance.environment === 'string' && instance.environment !== ''
      ? { sub: instance.environment.toUpperCase() }
      : {}),
    ...(instance.children === undefined || instance.children.length === 0
      ? {}
      : {
          children: instance.children.map(child => ({
            value: child.id,
            label: child.label,
            ...(child.kind === undefined ? {} : { sub: child.kind }),
          })),
        }),
  }))
}

/** 单目标自动选中；多目标留空，避免默认替用户做决定。 */
export function defaultTargets(options: readonly TargetOption[]): readonly WorksetPlanInstance[] {
  if (options.length !== 1) return []
  return [{ id: options[0]!.value, children: [] }]
}

/** 兼容旧页面的单值默认；新代码用 `defaultTargets`。 */
export function defaultTargetId(options: readonly SelectOption[]): string | null {
  return options.length === 1 ? options[0]!.value : null
}

/** 画布方块上的一行目标摘要；没有目标返回 null。 */
export function targetSummary(targets: readonly WorksetPlanInstance[], options: readonly TargetOption[]): string | null {
  if (targets.length === 0) return null
  // 方块上这行带「目标」标签：多选说「已选 N 个」，避免读成「目标 2 个目标」
  if (targets.length > 1) return `已选 ${targets.length} 个`
  const target = targets[0]!
  const label = options.find(option => option.value === target.id)?.label ?? target.id
  const children = target.children ?? []
  return children.length === 0 ? label : `${label} · ${children.length} 库`
}
