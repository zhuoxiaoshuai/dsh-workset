import { createElement as h, useId, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { CatalogCategoryGroup } from '../catalog.ts'
import { CatalogRow, type CatalogEntry } from './plan-canvas.ts'
import { Icon, ellipsisStyle, sansFont } from './primitives.ts'
import { Text } from './controls.ts'
import { groupColor, token } from './theme.ts'
import { METRICS, ROW_HEIGHT } from './metrics.ts'

/**
 * 目录栏：搜索 + 已接入插件（按分类）+ 自动发现工具（按命名空间，可折叠）。
 *
 * 设计取舍：
 *   - 分组说明（「注册过目标/字段」「未注册，按命名空间归组」）不再进可见文案，
 *     它们是实现口径，不是用户要看的信息；计数留在标题右侧。
 *   - 未注册命名空间默认折叠，只在没有已接入插件或用户主动展开时显示，
 *     避免 20+ 个命名空间把目录撑成日志。
 *   - 行内两行：插件名 + 事实（工具数/目标数）；名称行右端只放状态（已加入/预览中），
 *     状态对齐成一列，扫一眼就知道哪些在方案里。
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

const countStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: METRICS.weightRegular,
  color: token.textSecondary,
  fontVariantNumeric: 'tabular-nums'
}

/**
 * 目录网格：窄栏 1 列，宽栏按最小 168 自动排 2–3 列。
 * 用 auto-fill 而不是 auto-fit：每个插件固定落在一个卡片轨道里，1 个和 3 个都是同一张卡片，
 * 单插件分类不会被拉成横条；空轨道保留，已排好的列不会因数量变化而跳动。
 */
const catalogGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))',
  gap: '4px 8px',
  listStyle: 'none',
  margin: 0,
  padding: 0
}

const sectionHeadStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '10px 8px 4px'
}

const autoSectionStyle: CSSProperties = {
  borderTop: `${METRICS.stroke}px solid ${token.border}`,
  marginTop: 8,
  paddingTop: 2
}

const scrollStyle: CSSProperties = {
  overflow: 'auto',
  minHeight: 0,
  flex: 1,
  padding: '0 8px 10px'
}

/**
 * 二级分类签：L2 底 + 2px 分组色竖条 + 12/500 primary，按内容收窄（不铺满整行）。
 * 目的是把「分区标题（14/500）→ 分类签（12/500）→ 插件行（13/500）」拉开三级；
 * 分类签是标签不是按钮，所以不加 hover、不加计数。
 */
function CategoryHeader(props: { label: string; accent: string }): ReactElement {
  return h(
    'div',
    {
      role: 'heading',
      'aria-level': 3,
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        margin: '10px 0 4px 8px',
        padding: '3px 8px',
        width: 'fit-content',
        maxWidth: '100%',
        minWidth: 0,
        background: token.surfaceInset,
        borderRadius: 'var(--ws-radius-sm)'
      }
    },
    h('span', {
      'aria-hidden': 'true',
      style: { flex: 'none', width: 2, height: 12, borderRadius: 1, background: props.accent }
    }),
    h(Text, { size: 13, weight: 500, tone: 'primary', lineHeight: 16, style: { ...ellipsisStyle } }, props.label)
  )
}

function SectionTitle(props: { label: string; count: number; level?: 2 | 3 }): ReactElement {
  const heading = props.level === undefined
    ? {}
    : { role: 'heading' as const, 'aria-level': props.level }
  return h(
    'div',
    { ...heading, style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
    h(Text, { size: 13, weight: 500, lineHeight: 18 }, props.label),
    h('span', { style: countStyle }, String(props.count))
  )
}

function PanelHead(): ReactElement {
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', padding: '12px 14px 0', flex: 'none' } },
    h(Text, { size: 14, weight: 500, lineHeight: 20 }, '插件目录')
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
    { style: { padding: '12px 12px 10px', flex: 'none' } },
    h(
      'div',
      {
        className: 'ws-cat-search',
        style: {
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          height: 34,
          boxSizing: 'border-box',
          borderRadius: 'var(--ws-radius-md)'
        }
      },
      h(Icon, {
        name: 'search',
        size: 14,
        style: { position: 'absolute', left: 10, color: token.textSecondary, pointerEvents: 'none' }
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
          // 左侧给图标留位，右侧给清空按钮留位；无清空时右侧仍留 10px 视觉平衡
          padding: empty ? '0 10px 0 30px' : '0 28px 0 30px',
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
                right: 4,
                width: 24,
                height: 24,
                padding: 0,
                border: 'none',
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

function CatalogRowList(props: {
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
      style: { ...catalogGridStyle, ...props.style }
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
    { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '28px 12px' } },
    h(Icon, { name: 'search', size: 16, style: { color: token.textSecondary } }),
    h(Text, { size: 13, tone: 'secondary' }, props.searching ? '没有匹配的插件' : '还没有可用的插件'),
    h(Text, { size: 13, tone: 'secondary' },
      props.searching ? '换个关键词试试' : '接入插件后会出现在目录里')
  )
}

function RegisteredSection(props: {
  groups: readonly CatalogCategoryGroup[]
  count: number
  searching: boolean
  joined: ReadonlySet<string>
  preview: string | null
  mobile: boolean
  rowHeight: number
  onRow: (plugin: string) => void
}): ReactElement {
  return h(
    'section',
    { 'aria-label': '已接入插件', style: { padding: '0 0 2px' } },
    h(
      'div',
      { style: sectionHeadStyle },
      h(SectionTitle, { label: '已接入插件', count: props.count, level: 2 })
    ),
    props.count === 0
      ? h(
          'div',
          { style: { padding: '2px 8px 8px' } },
          h(Text, { size: 13, tone: 'secondary' },
            props.searching ? '没有匹配的已接入插件' : '还没有插件注册')
        )
      : h(
          'div',
          {},
          props.groups.map(group =>
            h(
              'div',
              { key: group.category, style: { padding: '0 0 2px' } },
              h(CategoryHeader, {
                label: group.category,
                accent: groupColor[group.entries[0]?.group ?? 'tool']
              }),
              h(CatalogRowList, {
                entries: group.entries,
                joined: props.joined,
                preview: props.preview,
                mobile: props.mobile,
                rowHeight: props.rowHeight,
                onRow: props.onRow
              })
            )
          )
        )
  )
}

function AutoSection(props: {
  entries: readonly CatalogEntry[]
  open: boolean
  onToggle: () => void
  joined: ReadonlySet<string>
  preview: string | null
  mobile: boolean
  rowHeight: number
  onRow: (plugin: string) => void
}): ReactElement {
  const listId = useId()
  return h(
    'section',
    { 'aria-label': '自动发现工具', style: autoSectionStyle },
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
          gap: 6,
          width: '100%',
          height: 36,
          padding: '0 8px',
          border: 'none',
          borderRadius: 'var(--ws-radius-md)',
          cursor: 'pointer',
          textAlign: 'left',
          outlineOffset: -2
        }
      },
      h(SectionTitle, { label: '自动发现工具', count: props.entries.length }),
      h('span', { style: { flex: 1 } }),
      h(Icon, {
        name: 'chevron',
        size: 12,
        style: {
          color: token.textSecondary,
          transform: props.open ? 'rotate(90deg)' : 'rotate(0deg)',
          transition: 'none'
        }
      })
    ),
    // 列表常驻 DOM：aria-controls 指向的节点必须存在；折叠时 display:none 同时移出 Tab 序
    h(CatalogRowList, {
      id: listId,
      entries: props.entries,
      joined: props.joined,
      preview: props.preview,
      mobile: props.mobile,
      rowHeight: props.rowHeight,
      onRow: props.onRow,
      style: { paddingTop: 2, display: props.open ? 'grid' : 'none' }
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
            h(RegisteredSection, {
              groups: props.registered,
              count: registeredCount,
              searching,
              joined: props.joined,
              preview: props.preview,
              mobile: props.mobile,
              rowHeight,
              onRow: props.onRow
            }),
            props.auto.length === 0
              ? null
              : h(AutoSection, {
                  entries: props.auto,
                  open,
                  onToggle: toggleAuto,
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
