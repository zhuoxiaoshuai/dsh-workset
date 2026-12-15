import { createElement as h, useId, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { CatalogCategoryGroup } from '../catalog.ts'
import { CatalogRow, type CatalogEntry } from './plan-canvas.ts'
import { Icon, ellipsisStyle, sansFont } from './primitives.ts'
import { Text } from './controls.ts'
import { groupColor, token } from './theme.ts'
import { METRICS, ROW_HEIGHT } from './metrics.ts'

/**
 * 目录栏：搜索 + 已接入插件 + 自动发现工具（按命名空间，可折叠）。
 *
 * 这一版的分层只靠三样东西：字号字重、8px 光学网格、hover 底。
 *   - 面板是唯一带描边的卡片，行不再各自描边（原来 6 个插件 = 6 个盒子套在盒子里）；
 *   - 分区标题降为 12/500 secondary（原来 14/500 比插件名还重，层级是反的），
 *     计数改成右端 11/400 小胶囊，和行尾对齐成一列；
 *   - 分类签从「L2 底 + 2px 竖条」的标签块改成「4px 分组色圆点 + 12/400 secondary」，
 *     且只在分类里真有两个以上插件时才出现——分类名和插件名重复时（工具 / 工具检索）
 *     那一行标题只是在重复内容；
 *   - 所有行、折叠头、分区标题共用 8px 内缩，文字左沿落在同一条 20px 线上，
 *     计数与状态右沿落在同一条 194 线上。
 */

export interface CatalogPanelProps {
  readonly query: string
  readonly onQuery: (next: string) => void
  readonly registered: readonly CatalogCategoryGroup[]
  readonly auto: readonly CatalogEntry[]
  readonly joined: ReadonlySet<string>
  readonly preview: string | null
  readonly mobile: boolean
  readonly onRow: (plugin: string) => void
}

/** 8px 光学网格：行、折叠头、分区标题的内缩；文字左沿因此都在同一条线上。 */
const INSET = 8

const scrollStyle: CSSProperties = {
  overflow: 'auto',
  minHeight: 0,
  flex: 1,
  padding: '0 12px 12px'
}

const listStyle: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0
}

/** 分区标题右侧的计数胶囊：只有数字，11/400 mono 数字对齐，不参与正文层级。 */
function CountPill(props: { count: number }): ReactElement {
  return h(
    'span',
    {
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: 16,
        minWidth: 16,
        padding: '0 5px',
        boxSizing: 'border-box',
        borderRadius: 4,
        background: token.surfaceInset,
        color: token.textSecondary,
        fontSize: METRICS.fontMin,
        lineHeight: '16px',
        fontVariantNumeric: 'tabular-nums'
      }
    },
    String(props.count)
  )
}

function PanelHead(): ReactElement {
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', padding: '14px 12px 0', flex: 'none' } },
    h(Text, { size: 13, weight: 500, lineHeight: 18 }, '插件目录')
  )
}

function SearchBox(props: { query: string; onQuery: (next: string) => void }): ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const empty = props.query === ''
  const clear = (): void => {
    props.onQuery('')
    // 清空按钮会随查询变为空而卸载；把焦点交回输入框，键盘用户不会掉到 body。
    inputRef.current?.focus()
  }
  return h(
    'div',
    { style: { padding: '10px 12px 0', flex: 'none' } },
    h(
      'div',
      {
        className: 'ws-cat-search',
        style: {
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          height: 32,
          boxSizing: 'border-box',
          borderRadius: 'var(--ws-radius-sm)'
        }
      },
      h(Icon, {
        name: 'search',
        size: 14,
        style: { position: 'absolute', left: 9, color: token.textSecondary, pointerEvents: 'none' }
      }),
      h('input', {
        ref: inputRef,
        value: props.query,
        onChange: (event: { target: { value: string } }) => props.onQuery(event.target.value),
        placeholder: '搜索插件或工具',
        'aria-label': '搜索插件或工具',
        style: {
          flex: 1,
          minWidth: 0,
          height: '100%',
          boxSizing: 'border-box',
          // 左侧给图标留位，右侧给清空按钮留位；无清空时右侧仍留 8px 视觉平衡
          padding: empty ? '0 8px 0 28px' : '0 26px 0 28px',
          border: 'none',
          background: 'transparent',
          color: token.textPrimary,
          fontFamily: sansFont,
          fontSize: 13
        }
      }),
      empty
        ? null
        : h(
            'button',
            {
              type: 'button',
              'aria-label': '清空搜索',
              className: 'ws-cat-clear',
              onClick: clear,
              style: {
                position: 'absolute',
                right: 3,
                width: 24,
                height: 24,
                padding: 0,
                border: 'none',
                borderRadius: 6,
                background: 'transparent',
                color: token.textSecondary,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }
            },
            h(Icon, { name: 'cross', size: 12 })
          )
    )
  )
}

/** 分区标题：12/500 secondary + 右端计数。原来 14/500 比插件名重，层级是反的。 */
function SectionHead(props: { label: string; count: number; first?: boolean }): ReactElement {
  return h(
    'div',
    {
      role: 'heading',
      'aria-level': 2,
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: 24,
        padding: `0 ${INSET}px`,
        marginTop: props.first === true ? 8 : 16,
        marginBottom: 2
      }
    },
    h(Text, { size: 12, weight: 500, lineHeight: 16, tone: 'secondary' }, props.label),
    h('span', { style: { flex: 1 } }),
    h(CountPill, { count: props.count })
  )
}

/** 分类签：4px 分组色圆点 + 12/400 secondary。只在分类里有 ≥2 个插件时出现。 */
function CategoryHead(props: { label: string; accent: string }): ReactElement {
  return h(
    'div',
    {
      role: 'heading',
      'aria-level': 3,
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        height: 22,
        padding: `0 ${INSET}px`,
        marginTop: 6
      }
    },
    h('span', {
      'aria-hidden': 'true',
      style: { flex: 'none', width: 4, height: 4, borderRadius: 2, background: props.accent }
    }),
    h(Text, { size: 12, tone: 'secondary', lineHeight: 16, style: { ...ellipsisStyle } }, props.label)
  )
}

function RowList(props: {
  entries: readonly CatalogEntry[]
  joined: ReadonlySet<string>
  preview: string | null
  mobile: boolean
  rowHeight: number
  onRow: (plugin: string) => void
  id?: string
  style?: CSSProperties
}): ReactElement {
  return h(
    'ul',
    {
      role: 'list',
      ...(props.id === undefined ? {} : { id: props.id }),
      style: { ...listStyle, ...props.style }
    },
    props.entries.map(entry => h(CatalogRow, {
      key: entry.plugin,
      entry,
      joined: props.joined.has(entry.plugin),
      previewing: props.preview === entry.plugin,
      mobile: props.mobile,
      rowHeight: props.rowHeight,
      onToggle: props.onRow
    }))
  )
}

function CatalogEmpty(props: { searching: boolean }): ReactElement {
  return h(
    'div',
    {
      style: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        padding: '32px 12px'
      }
    },
    h(Icon, { name: 'search', size: 16, style: { color: token.textSecondary, marginBottom: 4 } }),
    h(Text, { size: 12, lineHeight: 18, tone: 'secondary' },
      props.searching ? '没有匹配的插件' : '还没有可用的插件'),
    h(Text, { size: 12, lineHeight: 18, tone: 'secondary' },
      props.searching ? '换个关键词试试' : '接入插件后会出现在目录里')
  )
}

function RegisteredSection(props: {
  groups: readonly CatalogCategoryGroup[]
  count: number
  joined: ReadonlySet<string>
  preview: string | null
  mobile: boolean
  rowHeight: number
  onRow: (plugin: string) => void
}): ReactElement {
  // 分类名常常就是插件名（数据 / 数据库、可视化 / 可视化）；只给一个插件挂分类签等于重复内容。
  // 因此分类签只在分类里真有 ≥2 个插件时出现，其余行直接顺着往下排。
  return h(
    'section',
    { 'aria-label': '已接入插件' },
    h(SectionHead, { label: '已接入插件', count: props.count, first: true }),
    props.groups.map((group, index) => {
      const labelled = group.entries.length > 1
      return h(
        'div',
        { key: group.category, style: index === 0 || !labelled ? undefined : { marginTop: 2 } },
        labelled
          ? h(CategoryHead, {
              label: group.category,
              accent: groupColor[group.entries[0]?.group ?? 'tool']
            })
          : null,
        h(RowList, {
          entries: group.entries,
          joined: props.joined,
          preview: props.preview,
          mobile: props.mobile,
          rowHeight: props.rowHeight,
          onRow: props.onRow
        })
      )
    })
  )
}

function AutoSection(props: {
  entries: readonly CatalogEntry[]
  open: boolean
  onToggle: () => void
  first: boolean
  joined: ReadonlySet<string>
  preview: string | null
  mobile: boolean
  rowHeight: number
  onRow: (plugin: string) => void
}): ReactElement {
  const listId = useId()
  return h(
    'section',
    { 'aria-label': '自动发现工具', style: { marginTop: props.first ? 4 : 0 } },
    h(
      'button',
      {
        type: 'button',
        className: 'ws-cat-auto-head',
        'aria-expanded': props.open,
        'aria-controls': listId,
        onClick: props.onToggle,
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          width: '100%',
          height: 30,
          padding: `0 ${INSET}px`,
          boxSizing: 'border-box',
          border: 'none',
          borderRadius: 'var(--ws-radius-sm)',
          cursor: 'pointer',
          textAlign: 'left',
          outlineOffset: -2
        }
      },
      h(Text, { size: 12, weight: 500, lineHeight: 16, tone: 'secondary' }, '自动发现工具'),
      h('span', { style: { flex: 1 } }),
      h(CountPill, { count: props.entries.length }),
      h(Icon, {
        name: 'chevron',
        size: 12,
        style: {
          color: token.textSecondary,
          // 旋转是状态指示，瞬时完成，不做 transition（避免缩放/位移动画）
          transform: props.open ? 'rotate(90deg)' : 'rotate(0deg)',
          transition: 'none'
        }
      })
    ),
    // 列表常驻 DOM：aria-controls 指向的节点必须存在；折叠时 display:none 同时移出 Tab 序
    h(RowList, {
      id: listId,
      entries: props.entries,
      joined: props.joined,
      preview: props.preview,
      mobile: props.mobile,
      rowHeight: props.rowHeight,
      onRow: props.onRow,
      style: { display: props.open ? 'block' : 'none' }
    })
  )
}

export function CatalogPanel(props: CatalogPanelProps): ReactElement {
  const [autoOpen, setAutoOpen] = useState<boolean | null>(null)
  const searching = props.query.trim() !== ''
  const registeredCount = props.registered.reduce((sum, group) => sum + group.entries.length, 0)
  // 默认：没有已接入插件时展开（否则目录是空的）；搜索时展开让结果可见
  const defaultAutoOpen = registeredCount === 0 || searching
  const open = autoOpen ?? defaultAutoOpen
  const toggleAuto = (): void => setAutoOpen(current => !(current ?? defaultAutoOpen))
  const rowHeight = props.mobile ? ROW_HEIGHT.catalog.mobile : ROW_HEIGHT.catalog.desktop
  const nothing = registeredCount === 0 && props.auto.length === 0

  return h(
    'section',
    {
      'aria-label': '插件目录',
      style: {
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        minWidth: 0,
        background: token.surfacePanel,
        border: props.mobile ? 'none' : `${METRICS.stroke}px solid ${token.border}`,
        borderRadius: props.mobile ? 0 : 'var(--ws-radius-md)'
      }
    },
    h(PanelHead, {}),
    h(SearchBox, { query: props.query, onQuery: props.onQuery }),
    h(
      'div',
      { className: 'ws-cat-scroll', style: scrollStyle },
      nothing
        ? h(CatalogEmpty, { searching })
        : h(
            'div',
            {},
            registeredCount === 0
              ? null
              : h(RegisteredSection, {
                  groups: props.registered,
                  count: registeredCount,
                  joined: props.joined,
                  preview: props.preview,
                  mobile: props.mobile,
                  rowHeight,
                  onRow: props.onRow
                }),
            props.auto.length === 0
              ? null
              : h('div', {
                  'aria-hidden': 'true',
                  style: {
                    height: METRICS.stroke,
                    margin: registeredCount === 0 ? '0' : '12px 8px 0',
                    background: token.border
                  }
                }),
            props.auto.length === 0
              ? null
              : h(AutoSection, {
                  entries: props.auto,
                  open,
                  onToggle: toggleAuto,
                  first: registeredCount === 0,
                  joined: props.joined,
                  preview: props.preview,
                  mobile: props.mobile,
                  rowHeight,
                  onRow: props.onRow
                })
          )
    )
  )
}