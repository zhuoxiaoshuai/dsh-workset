/**
 * 树形选择控件：单选（tree-select）与多选（tree-multi-select）共用同一套索引、搜索、筛选、
 * 虚拟滚动、动态懒加载与刷新；差别只有值形状与勾选语义。
 *
 * 只渲染插件推过来的树：有几个节点、叫什么、能不能勾（selectable）、能不能点（disabled），
 * 全部以声明为准；工作集不补默认项、不猜分组语义（`selectable:false` 分组只作整组勾选开关，
 * 自身永不进值）。搜索/筛选/虚拟滚动是通用交互，不改数据。
 *
 * 结构：一次建前序索引（含 parentId），勾选态一次自底向上算完，可见行按展开状态裁剪，
 * 最后只把窗口内的十几行交给 React。5000～10000 节点时重活都在 useMemo 里，滚动不重算。
 *
 * 版式（0.1.72）：整棵树读作一个控件——搜索行 → 行列表 → 已选 chips → 底栏（计数 + 清空 + 筛选分段）。
 * 卡内只留两条 0.5px 分隔（列表上缘、底栏上缘），搜索框不再自带描边，避免盒中盒。
 */
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, UIEvent } from 'react'
import type { WorksetFieldDeclaration, WorksetFieldOption, OptionIndex, WorksetOptionNode } from '../../workset/entries.ts'
import { indexFieldOptions, pathOfNode, selectableRootsUnder, staticFieldOptions, treeSelectionOf } from '../../workset/entries.ts'
import { HostRequestError, postJson } from '../host.ts'
import { METRICS } from './metrics.ts'
import { Text } from './controls.ts'
import { Icon } from './primitives.ts'
import { token } from './theme.ts'

export interface TreeSelectProps {
  id: string
  field: WorksetFieldDeclaration
  value: readonly string[]
  disabled: boolean
  plugin?: string
  describedBy?: string
  optionsOverride?: readonly WorksetFieldOption[]
  onChange: (next: readonly string[]) => void
}

export interface TreeSingleSelectProps {
  id: string
  field: WorksetFieldDeclaration
  value: string
  disabled: boolean
  plugin?: string
  describedBy?: string
  optionsOverride?: readonly WorksetFieldOption[]
  onChange: (next: string) => void
}

/** 固定行高是窗口化的前提；label 一律单行省略，悬停看全。 */
const ROW_HEIGHT = 28
const VIEW_HEIGHT = 224
const OVERSCAN = 6
const INDENT = 10
/** chips 超过这个数量就折叠，点「还有 N 项」展开全部（没有硬上限）。 */
const CHIP_PREVIEW = 12

type TreeFilter = 'all' | 'selected' | 'unselected'

const EMPTY_INDEX: OptionIndex = { list: [], byId: new Map() }

const rowLabelStyle = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 12,
  lineHeight: '18px'
} as const

const footerStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  height: 36,
  padding: '0 8px 0 10px',
  boxSizing: 'border-box',
  borderTop: `${METRICS.stroke}px solid ${token.borderSubtle}`
} as const

function optionIndex(options: readonly WorksetFieldOption[] | undefined): OptionIndex {
  try {
    return indexFieldOptions(options)
  } catch {
    // 后端已经校验过；真读到脏数据也只影响这一个字段，不能把整页打挂。
    return EMPTY_INDEX
  }
}

/**
 * 勾选/取消一个节点：
 *
 * - 可选节点只改自己的成员资格，值不做任何收敛。
 *   - 自己在值里：只把自己拿掉；显式点过的子项保留（取消父项后子项还在）。
 *   - 自己被祖先隐式勾住：把那个祖先摊开成它的可选后代，再去掉自己这一支。
 *   - 没被勾：把自己加进值；已有子项不动。
 * - 分组节点（selectable:false）自身永不进值，点击等于整组开关：
 *   - 未全选/半选：把组内最靠上的可选节点全部加进值（父项覆盖整棵子树）。
 *   - 已全选：清空组内的显式值；若被可选祖先覆盖，先把祖先其它分支铺开再清空本分支。
 *
 * 结果按树的先序排列，和勾选顺序无关。
 */
export function toggleTreeValue(
  options: readonly WorksetFieldOption[] | undefined,
  value: readonly string[],
  nodeValue: string
): readonly string[] {
  const index = optionIndex(options)
  const node = index.byId.get(nodeValue)
  if (node === undefined) return value
  const next = new Set(value)
  const ordered = (): readonly string[] => index.list.filter(item => next.has(item.value)).map(item => item.value)
  const dropBranch = (root: string): void => {
    const stack = [root]
    while (stack.length > 0) {
      const current = stack.pop() as string
      next.delete(current)
      const cursor = index.byId.get(current)
      if (cursor !== undefined) stack.push(...cursor.children)
    }
  }

  if (node.selectable === false) {
    const state = treeSelectionOf(index, next)
    if (state.checked.has(nodeValue)) {
      const covers: WorksetOptionNode[] = []
      let cursor = node.parentId === null ? undefined : index.byId.get(node.parentId)
      while (cursor !== undefined) {
        if (next.has(cursor.value)) covers.push(cursor)
        cursor = cursor.parentId === null ? undefined : index.byId.get(cursor.parentId)
      }
      if (covers.length > 0) {
        const top = covers[covers.length - 1] as WorksetOptionNode
        for (const cover of covers) next.delete(cover.value)
        // 路径上的祖先不能作为值重新加回（否则又会盖住目标分支），只补入旁支的可选节点。
        const blocked = new Set<string>([nodeValue])
        let path = node.parentId === null ? undefined : index.byId.get(node.parentId)
        while (path !== undefined && path.value !== top.value) {
          blocked.add(path.value)
          path = path.parentId === null ? undefined : index.byId.get(path.parentId)
        }
        const stack = [...top.children]
        while (stack.length > 0) {
          const current = stack.pop() as string
          const child = index.byId.get(current)
          if (child === undefined || child.value === nodeValue) continue
          if (blocked.has(child.value) || child.selectable === false) {
            for (let i = child.children.length - 1; i >= 0; i -= 1) stack.push(child.children[i] as string)
            continue
          }
          next.add(child.value)
        }
      }
      dropBranch(nodeValue)
      return ordered()
    }
    for (const root of selectableRootsUnder(index, node)) next.add(root)
    return ordered()
  }

  if (next.has(nodeValue)) {
    next.delete(nodeValue)
    return ordered()
  }

  if (treeSelectionOf(index, next).checked.has(nodeValue)) {
    let cursor = node.parentId === null ? undefined : index.byId.get(node.parentId)
    let cover: WorksetOptionNode | undefined
    while (cursor !== undefined) {
      if (next.has(cursor.value)) { cover = cursor; break }
      cursor = cursor.parentId === null ? undefined : index.byId.get(cursor.parentId)
    }
    if (cover === undefined) {
      // 祖先链上没有显式项（脏数据），退化成只加自己。
      next.add(nodeValue)
      return ordered()
    }
    const stack = [...cover.children]
    while (stack.length > 0) {
      const current = stack.pop() as string
      const child = index.byId.get(current)
      if (child === undefined) continue
      if (child.selectable === true) next.add(current)
      stack.push(...child.children)
    }
    dropBranch(nodeValue)
    return ordered()
  }

  next.add(nodeValue)
  return ordered()
}

interface TreeCore {
  readonly options: readonly WorksetFieldOption[]
  readonly index: OptionIndex
  /** 底下至少有一个可选后代的 `selectable:false` 分组；这些分组可作整组勾选开关。 */
  readonly selectableGroups: ReadonlySet<string>
  /** 显式勾选（用户点过的节点）；值就是它，不做收敛。 */
  readonly checked: ReadonlySet<string>
  /** 隐式勾选：自己或祖先在值里 —— 勾选框显示用。 */
  readonly checkedDisplay: ReadonlySet<string>
  /** 自己没被勾住但子树里有显式项 —— 半选显示用。 */
  readonly partial: ReadonlySet<string>
  readonly rows: readonly WorksetOptionNode[]
  readonly filtering: boolean
  readonly keyword: string
  readonly setKeyword: (next: string) => void
  readonly filter: TreeFilter
  readonly setFilter: (next: TreeFilter) => void
  readonly expanded: ReadonlySet<string>
  readonly toggleOpen: (node: WorksetOptionNode) => void
  readonly expand: (value: string) => void
  readonly loading: boolean
  readonly loadError: string | null
  readonly remote: readonly WorksetFieldOption[] | null
  readonly load: () => void
  readonly scrollTop: number
  readonly setScrollTop: (next: number) => void
}

/**
 * 可见行：默认只有根节点，`expanded` 里手动点开的节点才放出子节点；
 * 搜索或筛选时按命中集渲染（命中项连带祖先），不改动展开状态。
 */
export function visibleRows(
  index: OptionIndex,
  expanded: ReadonlySet<string>,
  filter: TreeFilter,
  keyword: string,
  checkedDisplay: ReadonlySet<string>,
  checked: ReadonlySet<string>,
): readonly WorksetOptionNode[] {
  const search = keyword.trim().toLowerCase()
  const filtering = search.length > 0 || filter !== 'all'
  const out: WorksetOptionNode[] = []
  if (!filtering) {
    // 前序数组 + 单个深度门槛即可跳过整棵收起子树，不需要额外递归。
    let cutoff = -1
    for (const node of index.list) {
      if (cutoff >= 0 && node.depth > cutoff) continue
      cutoff = -1
      out.push(node)
      if (node.children.length === 0) continue
      if (expanded.has(node.value)) continue
      cutoff = node.depth
    }
    return out
  }
  const candidates = filter === 'selected'
    ? [...checked].filter(value => index.byId.has(value))
    : filter === 'unselected'
      ? index.list.filter(node => checkedDisplay.has(node.value) !== true).map(node => node.value)
      : index.list.map(node => node.value)
  const keep = new Set<string>()
  for (const value of candidates) {
    if (search.length > 0) {
      const path = pathOfNode(index, value).map(part => part.toLowerCase())
      if (!path.some(part => part.includes(search))) continue
    }
    keep.add(value)
  }
  // 命中项必须带上祖先路径，否则看不出它挂在哪。
  for (const value of [...keep]) {
    let cursor = index.byId.get(value)?.parentId ?? null
    while (cursor !== null) {
      if (keep.has(cursor)) break
      keep.add(cursor)
      cursor = index.byId.get(cursor)?.parentId ?? null
    }
  }
  for (const node of index.list) if (keep.has(node.value)) out.push(node)
  return out
}

/** chips 窗口：条数超过预览值就先折叠成「还有 N 项」，展开后全部列出（不做硬截断）。 */
export function chipWindow(values: readonly string[], showAll: boolean): {
  readonly shown: readonly string[]
  readonly extra: number
} {
  const overflow = values.length > CHIP_PREVIEW
  const shown = overflow && !showAll ? values.slice(0, CHIP_PREVIEW) : values
  return { shown, extra: values.length - shown.length }
}

/**
 * 勾上一个节点后要不要自动展开：只有「把它勾上」这一种情形展开它自己，
 * 方便顺手取消子项。取消勾选、点子项、收起一律不动展开状态。
 */
export function expandedAfterCheck(
  expanded: ReadonlySet<string>,
  nodeValue: string,
  valueAfter: readonly string[]
): ReadonlySet<string> {
  if (!valueAfter.includes(nodeValue) || expanded.has(nodeValue)) return expanded
  const next = new Set(expanded)
  next.add(nodeValue)
  return next
}

function useTreeCore(props: {
  field: WorksetFieldDeclaration
  dynamic: boolean
  plugin?: string
  optionsOverride?: readonly WorksetFieldOption[]
  selected: ReadonlySet<string>
}): TreeCore {
  const [remote, setRemote] = useState<readonly WorksetFieldOption[] | null>(null)
  const [loading, setLoading] = useState(props.dynamic)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [keyword, setKeyword] = useState('')
  const [filter, setFilter] = useState<TreeFilter>('all')
  const [scrollTop, setScrollTop] = useState(0)
  const abortRef = useRef<AbortController | null>(null)

  const options = props.optionsOverride ?? (props.dynamic ? (remote ?? []) : (staticFieldOptions(props.field) ?? []))

  const index = useMemo(() => optionIndex(options), [options])
  const selectableGroups = useMemo(() => {
    const out = new Set<string>()
    for (let cursor = index.list.length - 1; cursor >= 0; cursor -= 1) {
      const node = index.list[cursor] as WorksetOptionNode
      if (node.selectable !== false) continue
      if (node.children.some(child => {
        const childNode = index.byId.get(child)
        return childNode !== undefined && (childNode.selectable !== false || out.has(child))
      })) out.add(node.value)
    }
    return out
  }, [index])
  const checked = props.selected
  const { checked: checkedDisplay, partial } = useMemo(() => treeSelectionOf(index, checked), [index, checked])

  const load = (): void => {
    if (!props.dynamic) return
    const plugin = props.plugin
    if (plugin === undefined || plugin.length === 0) {
      setLoading(false)
      setLoadError('缺少插件标识，无法读取选项。')
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setLoadError(null)
    void (async () => {
      try {
        const payload = await postJson<{ options: readonly WorksetFieldOption[] }>(
          '/plugins/workset/field-options',
          { plugin, field: props.field.key },
          controller.signal
        )
        if (controller.signal.aborted) return
        if (!Array.isArray(payload.options)) throw new HostRequestError('invalid-options', '选项格式不正确。')
        setRemote(payload.options)
        setScrollTop(0)
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        setLoadError(error instanceof HostRequestError ? error.message : '读取选项失败。')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
  }

  useEffect(() => {
    if (!props.dynamic || props.optionsOverride !== undefined) return
    setRemote(null)
    setExpanded(new Set())
    setKeyword('')
    setFilter('all')
    load()
    return () => abortRef.current?.abort()
    // 字段、插件或选项来源切换时重新取数；load 每次渲染重建，闭包读到的都是当前 props。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.dynamic, props.plugin, props.field.key, props.optionsOverride])

  // 默认全收起，且收起状态与勾选无关：勾选不会自动展开任何分支，收起也不会丢值。
  const rows = useMemo(
    () => visibleRows(index, expanded, filter, keyword, checkedDisplay, checked),
    [index, expanded, keyword, filter, checkedDisplay, checked]
  )

  const filtering = keyword.trim().length > 0 || filter !== 'all'

  const toggleOpen = (node: WorksetOptionNode): void => {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(node.value)) next.delete(node.value)
      else next.add(node.value)
      return next
    })
  }

  const expand = (value: string): void => {
    setExpanded(current => {
      if (current.has(value)) return current
      const next = new Set(current)
      next.add(value)
      return next
    })
  }

  return {
    options, index, selectableGroups, checked, checkedDisplay, partial, rows, filtering,
    keyword, setKeyword, filter, setFilter, expanded, toggleOpen, expand,
    loading, loadError, remote, load, scrollTop, setScrollTop
  }
}

function ExpandButton(props: { node: WorksetOptionNode; open: boolean; onToggle: () => void }): ReactElement {
  return h('button', {
    type: 'button',
    'aria-expanded': props.open ? 'true' : 'false',
    'aria-label': `${props.node.label} ${props.open ? '收起' : '展开'}`,
    onClick: props.onToggle,
    style: {
      width: 20,
      height: 24,
      flex: 'none',
      padding: 0,
      border: 'none',
      background: 'transparent',
      cursor: 'pointer',
      display: 'grid',
      placeItems: 'center'
    }
  }, h(Icon, { name: 'chevron', size: 12, style: { color: token.textSecondary, transform: props.open ? 'rotate(90deg)' : 'none' } }))
}

/** 多选行：三态勾选框；可选节点切换自己，分组节点切换整组可选后代。 */
function MultiRow(props: {
  index: OptionIndex
  node: WorksetOptionNode
  open: boolean
  full: boolean
  partial: boolean
  locked: boolean
  toggleable: boolean
  filtering: boolean
  onToggleOpen: () => void
  onSelect: () => void
}): ReactElement {
  const { index, node } = props
  const path = pathOfNode(index, node.value)
  const kids = node.children.length > 0
  const locked = props.locked
  const disabled = locked || !props.toggleable
  const indent = node.depth * INDENT
  return h('div', {
    key: node.value,
    // 悬停看全：长 label 被省略号截掉时，这里是唯一能看全的地方。
    title: path.join(' / '),
    className: 'ws-tree-row',
    'data-locked': disabled ? 'true' : 'false',
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 2,
      height: ROW_HEIGHT,
      paddingLeft: indent,
      borderRadius: 6
    }
  },
  kids && !props.filtering
    ? h(ExpandButton, { node, open: props.open, onToggle: props.onToggleOpen })
    : h('span', { style: { width: 20, flex: 'none' } }),
  h('button', {
    type: 'button',
    role: 'checkbox',
    'aria-checked': props.full ? 'true' : props.partial ? 'mixed' : 'false',
    'aria-label': path.join(' / '),
    disabled,
    onClick: props.onSelect,
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      flex: 1,
      minWidth: 0,
      height: ROW_HEIGHT - 2,
      padding: '0 6px 0 2px',
      border: 'none',
      borderRadius: 6,
      background: 'transparent',
      textAlign: 'left',
      cursor: disabled ? 'default' : 'pointer'
    }
  },
  h('span', {
    'aria-hidden': 'true',
    style: {
      width: 14,
      height: 14,
      flex: 'none',
      display: 'grid',
      placeItems: 'center',
      boxSizing: 'border-box',
      borderRadius: 4,
      border: `${METRICS.stroke}px solid ${props.full || props.partial ? (disabled ? token.textSecondary : token.textPrimary) : token.borderStrong}`,
      background: props.full ? (disabled ? token.textSecondary : token.textPrimary) : 'transparent'
    }
  },
  props.full
    ? h(Icon, { name: 'check', size: 10, style: { color: token.surfacePage } })
    : props.partial
      ? h('span', { style: { width: 7, height: 1.5, borderRadius: 1, background: disabled ? token.textSecondary : token.textPrimary } })
      : null
  ),
  h('span', { style: { ...rowLabelStyle, color: disabled ? token.textSecondary : token.textPrimary } }, node.label)
  )
  )
}

/** 单选行：任何一层都可选（父节点既能展开也能选），再点已选中的那一行会取消选择。 */
function SingleRow(props: {
  index: OptionIndex
  node: WorksetOptionNode
  open: boolean
  checked: boolean
  locked: boolean
  filtering: boolean
  onToggleOpen: () => void
  onSelect: () => void
}): ReactElement {
  const { index, node } = props
  const path = pathOfNode(index, node.value)
  const kids = node.children.length > 0
  const locked = props.locked
  const indent = node.depth * INDENT
  const disabledOption = node.selectable === false || node.disabled

  return h('div', {
    key: node.value,
    title: path.join(' / '),
    className: 'ws-tree-row',
    'data-locked': locked || disabledOption ? 'true' : 'false',
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 2,
      height: ROW_HEIGHT,
      paddingLeft: indent,
      borderRadius: 6
    }
  },
  kids && !props.filtering
    ? h(ExpandButton, { node, open: props.open, onToggle: props.onToggleOpen })
    : h('span', { style: { width: 20, flex: 'none' } }),
  h('button', {
    type: 'button',
    role: 'radio',
    'aria-checked': props.checked ? 'true' : 'false',
    'aria-label': path.join(' / '),
    'aria-disabled': disabledOption ? 'true' : undefined,
    disabled: locked || disabledOption,
    onClick: props.onSelect,
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      flex: 1,
      minWidth: 0,
      height: ROW_HEIGHT - 2,
      padding: '0 6px 0 2px',
      border: 'none',
      borderRadius: 6,
      background: 'transparent',
      textAlign: 'left',
      cursor: locked || disabledOption ? 'default' : 'pointer'
    }
  },
  h('span', {
    'aria-hidden': 'true',
    style: {
      width: 14,
      height: 14,
      flex: 'none',
      display: 'grid',
      placeItems: 'center',
      boxSizing: 'border-box',
      borderRadius: '50%',
      border: `${METRICS.stroke}px solid ${props.checked ? (locked ? token.textSecondary : token.textPrimary) : token.borderStrong}`,
      background: props.checked ? (locked ? token.textSecondary : token.textPrimary) : 'transparent'
    }
  },
  props.checked
    ? h('span', { style: { width: 6, height: 6, borderRadius: '50%', background: token.surfacePage } })
    : null
  ),
  h('span', { style: { ...rowLabelStyle, color: locked ? token.textSecondary : token.textPrimary } }, node.label)
  )
  )
}

/**
 * 搜索行：搜索框铺满左侧，动态字段的「刷新」贴在右端。
 * 搜索框不在卡内再画一层描边（卡本身已有 0.5px），聚焦靠 `.ws-tree-search` 的内描边。
 */
function TreeSearch(props: {
  field: WorksetFieldDeclaration
  keyword: string
  setKeyword: (next: string) => void
  filter: TreeFilter
  setFilter: (next: TreeFilter) => void
  disabled: boolean
  dynamic: boolean
  loading: boolean
  onLoad: () => void
}): ReactElement {
  return h('div', {
    style: { display: 'flex', alignItems: 'center', gap: 6, padding: '8px 8px 6px' }
  },
  h('div', {
    className: 'ws-tree-search',
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      flex: 1,
      minWidth: 0,
      height: 28,
      boxSizing: 'border-box',
      padding: '0 8px',
      borderRadius: 6,
      // 冻结态搜索框退回 L2：卡已经整块变灰，白底搜索框会读成还能改
      ...(props.disabled ? { background: token.surfaceInset, boxShadow: 'none' } : null)
    }
  },
  h(Icon, { name: 'search', size: 12, style: { color: token.textSecondary } }),
  h('input', {
    type: 'search',
    value: props.keyword,
    placeholder: '搜索',
    'aria-label': `搜索「${props.field.label}」选项`,
    onChange: event => { props.setKeyword((event.target as HTMLInputElement).value); props.setFilter('all') },
    style: {
      flex: 1,
      minWidth: 0,
      height: '100%',
      padding: 0,
      border: 'none',
      outline: 'none',
      background: 'transparent',
      color: props.disabled ? token.textSecondary : token.textPrimary,
      font: 'inherit',
      fontSize: 12
    }
  })
  ),
  props.dynamic && !props.disabled
    ? h('button', {
        type: 'button',
        'aria-label': `刷新「${props.field.label}」选项`,
        className: 'ws-quiet',
        disabled: props.loading,
        onClick: props.onLoad,
        style: { flex: 'none' }
      }, props.loading ? '刷新中…' : '刷新')
    : null
  )
}

/** 底栏右侧的筛选分段：全部 / 已选 / 未选。 */
function TreeFilterBar(props: { filter: TreeFilter; setFilter: (next: TreeFilter) => void }): ReactElement {
  return h('div', {
    role: 'group',
    'aria-label': '筛选选项',
    style: { display: 'inline-flex', alignItems: 'center', gap: 2, flex: 'none' }
  },
  ...([['all', '全部'], ['selected', '已选'], ['unselected', '未选']] as const).map(([key, label]) =>
    h('button', {
      key,
      type: 'button',
      className: 'ws-seg',
      'aria-pressed': props.filter === key ? 'true' : 'false',
      onClick: () => props.setFilter(key)
    }, label))
  )
}

/** 多选 chips：全量列出，超过 CHIP_PREVIEW 先折叠成「还有 N 项」，点开看全部（没有硬上限）。 */
function MultiChips(props: {
  index: OptionIndex
  values: readonly string[]
  onRemove: (value: string) => void
}): ReactElement | null {
  const [showAll, setShowAll] = useState(false)
  const { shown, extra } = chipWindow(props.values, showAll)
  // 没有已选就不占一条空带：卡里少一行空白，行列表与底栏贴得更近。
  if (props.values.length === 0) return null
  return h('div', {
    'data-ws-chips': true,
    style: {
      display: 'flex',
      flexWrap: 'wrap',
      gap: 4,
      padding: '7px 8px',
      borderTop: `${METRICS.stroke}px solid ${token.borderSubtle}`
    }
  },
  ...shown.map(value => {
    const node = props.index.byId.get(value)
    const path = node === undefined ? [value] : pathOfNode(props.index, value)
    return h('button', {
      key: value,
      type: 'button',
      className: 'ws-chip',
      'aria-label': `移除 ${path.join(' / ')}`,
      title: path.join(' / '),
      onClick: () => props.onRemove(value)
    },
    h('span', { style: { maxWidth: 148, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
      node?.label ?? value),
    h(Icon, { name: 'cross', size: 10 })
    )
  }),
  extra > 0
    ? h('button', {
      type: 'button',
      'data-ws-chips-more': true,
      className: 'ws-quiet',
      onClick: () => setShowAll(true),
      style: { height: 22 }
    }, `还有 ${extra} 项`)
    : showAll && props.values.length > CHIP_PREVIEW
      ? h('button', {
        type: 'button',
        'data-ws-chips-more': true,
        className: 'ws-quiet',
        onClick: () => setShowAll(false),
        style: { height: 22 }
      }, '收起')
      : null
  )
}

/** 单选 chip：最多一个；点击清空。 */
function SingleChip(props: { index: OptionIndex; value: string; onRemove: () => void }): ReactElement | null {
  if (props.value === '') return null
  const node = props.index.byId.get(props.value)
  const path = node === undefined ? [props.value] : pathOfNode(props.index, props.value)
  return h('div', {
    'data-ws-chips': true,
    style: {
      display: 'flex',
      flexWrap: 'wrap',
      gap: 4,
      padding: '7px 8px',
      borderTop: `${METRICS.stroke}px solid ${token.borderSubtle}`
    }
  },
  h('button', {
    type: 'button',
    className: 'ws-chip',
    'aria-label': `移除 ${path.join(' / ')}`,
    title: path.join(' / '),
    onClick: props.onRemove
  },
  h('span', { style: { maxWidth: 208, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
    node?.label ?? props.value),
  h(Icon, { name: 'cross', size: 10 })
  )
  )
}

function treeBody(core: TreeCore): ReactElement | null {
  const note = (text: string, alert: boolean): ReactElement =>
    h('div', { style: { padding: '16px 12px' } },
      alert
        ? h('span', { role: 'alert', style: { color: token.stateError, fontSize: 12 } }, text)
        : h('span', { role: 'status' }, h(Text, { size: 12, tone: 'secondary' }, text)))
  if (core.loading && core.remote === null) {
    return note(core.loadError === null ? '正在读取选项…' : core.loadError, core.loadError !== null)
  }
  if (core.index.list.length === 0) return note('该字段没有选项', false)
  if (core.rows.length === 0) return note('没有匹配的选项', false)
  return null
}

const treeCardStyle = (disabled: boolean): { border: string; borderRadius: string; background: string; overflow: 'hidden' } => ({
  border: `${METRICS.stroke}px solid ${disabled ? 'transparent' : token.borderSubtle}`,
  borderRadius: 'var(--ws-radius-md)',
  background: disabled ? token.surfaceInset : token.surfacePage,
  overflow: 'hidden'
})

/** 列表高度贴住内容：行少时不留大片空白，超过 8 行才固定高度滚动。 */
function treeViewport(rows: number): number {
  const content = rows * ROW_HEIGHT + 8
  return Math.min(VIEW_HEIGHT, Math.max(ROW_HEIGHT + 8, content))
}

const clearButtonStyle = { height: 20, flex: 'none' } as const

export function TreeSelect(props: TreeSelectProps): ReactElement {
  const dynamic = typeof props.field.options === 'function' || props.field.dynamicOptions === true
  const selected = useMemo(() => new Set(props.value), [props.value])
  const core = useTreeCore({
    field: props.field,
    dynamic,
    ...(props.plugin === undefined ? {} : { plugin: props.plugin }),
    ...(props.optionsOverride === undefined ? {} : { optionsOverride: props.optionsOverride }),
    selected
  })

  const toggleValue = (node: WorksetOptionNode): void => {
    if (props.disabled || node.disabled) return
    const isGroup = node.selectable === false
    if (isGroup && !core.selectableGroups.has(node.value)) return
    const wasGroupFull = isGroup && core.checkedDisplay.has(node.value)
    const next = toggleTreeValue(core.options, props.value, node.value)
    props.onChange(next)
    // 唯一会自动展开的情形：刚把它（或整组）勾上，方便顺手取消子项。
    if (isGroup) {
      if (!wasGroupFull) core.expand(node.value)
    } else if (next.includes(node.value)) {
      core.expand(node.value)
    }
  }

  const missing = dynamic && core.remote !== null
    ? props.value.filter(value => !core.index.byId.has(value)).length
    : 0

  const viewport = treeViewport(core.rows.length)
  const start = Math.max(0, Math.floor(core.scrollTop / ROW_HEIGHT) - OVERSCAN)
  const end = Math.min(core.rows.length, Math.ceil((core.scrollTop + viewport) / ROW_HEIGHT) + OVERSCAN)
  const body = treeBody(core) ?? h('div', {
    role: 'group',
    'aria-label': `${props.field.label} 选项`,
    style: { position: 'relative', height: viewport, overflowY: 'auto', padding: '2px 4px 4px' },
    onScroll: (event: UIEvent<HTMLDivElement>) => core.setScrollTop(event.currentTarget.scrollTop)
  },
  h('div', { style: { height: start * ROW_HEIGHT } }),
  ...core.rows.slice(start, end).map(node => {
    const open = core.filtering || core.expanded.has(node.value)
    const full = core.checkedDisplay.has(node.value)
    const partial = !full && core.partial.has(node.value)
    const locked = props.disabled || node.disabled
    const toggleable = node.selectable !== false || core.selectableGroups.has(node.value)
    return h(MultiRow, {
      index: core.index, node, open, full, partial, locked, toggleable,
      filtering: core.filtering,
      onToggleOpen: () => core.toggleOpen(node),
      onSelect: () => toggleValue(node)
    })
  }),
  h('div', { style: { height: (core.rows.length - end) * ROW_HEIGHT } })
  )

  return h('div', {
    id: props.id,
    role: 'group',
    'aria-label': props.field.label,
    'aria-describedby': props.describedBy,
    style: treeCardStyle(props.disabled)
  },
  h(TreeSearch, {
    field: props.field,
    keyword: core.keyword,
    setKeyword: core.setKeyword,
    filter: core.filter,
    setFilter: core.setFilter,
    disabled: props.disabled,
    dynamic,
    loading: core.loading,
    onLoad: core.load
  }),
  body,
  core.loadError !== null && core.remote !== null
    ? h('div', { role: 'alert', style: { padding: '0 12px 6px' } },
      h('span', { style: { color: token.stateError, fontSize: 12 } }, `刷新失败：${core.loadError}`))
    : null,
  h(MultiChips, {
    index: core.index,
    values: props.value,
    onRemove: value => props.onChange(props.value.filter(item => item !== value))
  }),
  h('div', { style: footerStyle },
    h('span', { style: { display: 'inline-flex', alignItems: 'baseline', gap: 2, flex: 1, minWidth: 0 } },
      h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
        h(Text, { size: 12, tone: 'secondary' },
          core.filtering
            ? `${core.rows.length} / ${core.index.list.length} 项`
            : `已选 ${props.value.length} 项${missing > 0 ? `，${missing} 项不在当前选项` : ''}`)),
      h('button', {
        type: 'button',
        className: 'ws-quiet',
        disabled: props.disabled || props.value.length === 0,
        onClick: () => props.onChange([]),
        style: { ...clearButtonStyle, marginLeft: 4 }
      }, '清空')),
    h(TreeFilterBar, { filter: core.filter, setFilter: core.setFilter })
  )
  )
}

export function TreeSingleSelect(props: TreeSingleSelectProps): ReactElement {
  const dynamic = typeof props.field.options === 'function' || props.field.dynamicOptions === true
  const selected = useMemo(() => new Set(props.value === '' ? [] : [props.value]), [props.value])
  const core = useTreeCore({
    field: props.field,
    dynamic,
    ...(props.plugin === undefined ? {} : { plugin: props.plugin }),
    ...(props.optionsOverride === undefined ? {} : { optionsOverride: props.optionsOverride }),
    selected
  })

  const selectNode = (node: WorksetOptionNode): void => {
    if (props.disabled || node.disabled) return
    if (node.selectable === false) return
    // 单选：任何一层都能选；再点已选中的那一行就收回（不留「点了没反应」）。
    props.onChange(props.value === node.value ? '' : node.value)
  }

  const selectedNode = props.value === '' ? undefined : core.index.byId.get(props.value)
  const selectedPath = selectedNode === undefined ? [props.value] : pathOfNode(core.index, props.value)

  const viewport = treeViewport(core.rows.length)
  const start = Math.max(0, Math.floor(core.scrollTop / ROW_HEIGHT) - OVERSCAN)
  const end = Math.min(core.rows.length, Math.ceil((core.scrollTop + viewport) / ROW_HEIGHT) + OVERSCAN)
  const body = treeBody(core) ?? h('div', {
    role: 'group',
    'aria-label': `${props.field.label} 选项`,
    style: { position: 'relative', height: viewport, overflowY: 'auto', padding: '2px 4px 4px' },
    onScroll: (event: UIEvent<HTMLDivElement>) => core.setScrollTop(event.currentTarget.scrollTop)
  },
  h('div', { style: { height: start * ROW_HEIGHT } }),
  ...core.rows.slice(start, end).map(node => {
    const open = core.filtering || core.expanded.has(node.value)
    const locked = props.disabled || node.disabled
    return h(SingleRow, {
      index: core.index, node, open,
      checked: props.value === node.value,
      locked,
      filtering: core.filtering,
      onToggleOpen: () => core.toggleOpen(node),
      onSelect: () => selectNode(node)
    })
  }),
  h('div', { style: { height: (core.rows.length - end) * ROW_HEIGHT } })
  )

  return h('div', {
    id: props.id,
    role: 'radiogroup',
    'aria-label': props.field.label,
    'aria-describedby': props.describedBy,
    style: treeCardStyle(props.disabled)
  },
  h(TreeSearch, {
    field: props.field,
    keyword: core.keyword,
    setKeyword: core.setKeyword,
    filter: core.filter,
    setFilter: core.setFilter,
    disabled: props.disabled,
    dynamic,
    loading: core.loading,
    onLoad: core.load
  }),
  body,
  core.loadError !== null && core.remote !== null
    ? h('div', { role: 'alert', style: { padding: '0 12px 6px' } },
      h('span', { style: { color: token.stateError, fontSize: 12 } }, `刷新失败：${core.loadError}`))
    : null,
  h(SingleChip, { index: core.index, value: props.value, onRemove: () => props.onChange('') }),
  h('div', { style: footerStyle },
    h('span', { style: { display: 'inline-flex', alignItems: 'baseline', gap: 2, flex: 1, minWidth: 0 } },
      h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
        h(Text, { size: 12, tone: 'secondary' },
          core.filtering
            ? `${core.rows.length} / ${core.index.list.length} 项`
            : props.value === '' ? '未选' : `已选 ${selectedPath.join(' / ')}`)),
      h('button', {
        type: 'button',
        className: 'ws-quiet',
        disabled: props.disabled || props.value === '',
        onClick: () => props.onChange(''),
        style: { ...clearButtonStyle, marginLeft: 4 }
      }, '清空')),
    h(TreeFilterBar, { filter: core.filter, setFilter: core.setFilter })
  )
  )
}