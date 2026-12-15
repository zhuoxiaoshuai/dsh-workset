import { createElement as h, useId, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { ellipsisStyle, monoFont, sansFont, srOnlyStyle, tabularStyle, transitionStyle } from './primitives.ts'
import { HINT_LIMIT, METRICS } from './metrics.ts'
import { groupColor, token } from './theme.ts'
import { EmptyState, ReadOnlySwitch, Text } from './controls.ts'
import { GROUP_LABEL, type CatalogEntry } from './plan-canvas.ts'
import { FieldControls } from './field-controls.ts'
import { HelpTipButton, HelpTipNote } from './help-tip.ts'
import { HostRequestError, postJson } from '../host.ts'
import type { WorksetFieldDeclaration, WorksetFieldGroup, WorksetFieldOption, WorksetFieldValue } from '../../workset/entries.ts'
import { indexFieldOptions, isDynamicField, isSelectableNode, staticFieldOptions } from '../../workset/entries.ts'

/**
 * 检查器：固定分段（声明摘要 / 业务参数 / 执行记录 / 决策提示）。
 *
 * 条目级「权限 / 只读」段已删除：它只把 readOnly 写进记录与提示段，
 * guard 的两层核对（环境 / 未声明）从不读它；写操作限制归插件与审批策略。
 *
 * 版式（0.1.72 改版）：
 *   - 三级层级：面板标题 14/500 → 段标题 12/500 secondary → 字段标签 12/500 primary。
 *     段标题降为「小标题」，字段才是内容，视线先落在控件上。
 *   - 段与段之间不再画全宽横线：靠 18px 间距 + 段标题分节；只有面板头留一条 0.5px。
 *   - 可操作块才给卡片：树、设置行、提示框都是 L0 面 + 0.5px 描边 + 8px 圆角；
 *     说明文字落在控件下方，不插在标题与控件之间。
 *   - 面板头常驻（select 收起时仍能看到在配哪个插件），右侧带分组色点与名称。
 */

const HEADER_HEIGHT = 52

const shellStyle: CSSProperties = { display: 'flex', flexDirection: 'column', minHeight: 0, paddingBottom: 20 }

function headerStyle(sticky: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: HEADER_HEIGHT,
    flex: 'none',
    boxSizing: 'border-box',
    padding: '0 16px',
    background: token.surfacePanel,
    borderBottom: `${METRICS.stroke}px solid ${token.borderSubtle}`,
    ...(sticky ? { position: 'sticky' as const, top: 0, zIndex: 3 } : null)
  }
}

const headingStyle: CSSProperties = {
  margin: 0,
  fontSize: 14,
  fontWeight: METRICS.weightMedium,
  lineHeight: '20px',
  color: token.textPrimary,
  flex: 'none'
}

const identityStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginLeft: 'auto',
  minWidth: 0,
  maxWidth: 188
}

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
  padding: '18px 16px 0'
}

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minWidth: 0,
  minHeight: 20
}

const sectionTitleStyle: CSSProperties = {
  margin: 0,
  flex: 'none',
  fontSize: 12,
  fontWeight: METRICS.weightMedium,
  lineHeight: '18px',
  color: token.textSecondary
}

/** 面板级轻动作：12px 文字，主色；悬停底由 `.ws-quiet` 给。 */
const quietActionStyle: CSSProperties = { height: 20, flex: 'none' }

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  border: `${METRICS.stroke}px solid ${token.borderSubtle}`,
  borderRadius: 'var(--ws-radius-md)',
  background: token.surfacePage
}

export interface InspectorProps {
  entry: CatalogEntry | null
  hint: string
  /** 插件注册的业务字段；空数组不渲染该段。 */
  fields?: readonly WorksetFieldDeclaration[]
  /** 字段分组卡片（只影响排版）。 */
  groups?: readonly WorksetFieldGroup[]
  fieldValues?: Readonly<Record<string, WorksetFieldValue>>
  /** 是否在执行记录里显示本插件；默认 true。 */
  recordVisible?: boolean
  /** 方案已确认后的只读态 */
  frozen: boolean
  /** 目录只读预览：未加入注入集，控件恒禁用，顶部展示声明摘要 */
  preview?: boolean
  /** 移动端：检查器贴在页尾，面板头不吸顶（否则会顶到宿主页头）。 */
  stickyHeader?: boolean
  onHintChange: (next: string) => void
  onFieldChange?: (key: string, value: WorksetFieldValue | undefined) => void
  onRecordVisibleChange?: (next: boolean) => void
}

/** 段标题行：小标题 + 可选的「?」+ 右对齐的轻摘要与动作。 */
function SectionHeader(props: {
  readonly id?: string
  readonly title: string
  readonly meta?: string
  readonly tip?: string
  readonly actions?: ReactElement
}): ReactElement {
  const tipId = useId()
  const [tipOpen, setTipOpen] = useState(false)
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
    h(
      'div',
      { style: sectionHeaderStyle },
      h('h3', { ...(props.id === undefined ? {} : { id: props.id }), style: sectionTitleStyle }, props.title),
      props.tip === undefined
        ? null
        : h(HelpTipButton, {
            id: tipId,
            label: props.title,
            open: tipOpen,
            onToggle: () => setTipOpen(value => !value)
          }),
      h('span', { style: { flex: 1 } }),
      props.meta === undefined
        ? null
        : h('span', { style: { ...ellipsisStyle, flex: 'none', maxWidth: 168 } },
            h(Text, { size: 12, tone: 'secondary' }, props.meta)),
      props.actions === undefined ? null : props.actions
    ),
    props.tip === undefined
      ? null
      : h(HelpTipNote, { id: tipId, text: props.tip, open: tipOpen })
  )
}

/**
 * 失效判定：值已经不在当前选项里（树按节点存在 + 可选叶子；扁平选项按值集合）。
 * 选项缺失（从未拉到）按未知处理，不判失效；返回失效字段 key 列表。
 */
export function staleFieldKeys(
  fields: readonly WorksetFieldDeclaration[],
  values: Readonly<Record<string, WorksetFieldValue>>,
  options: Readonly<Record<string, readonly WorksetFieldOption[]>>
): readonly string[] {
  const stale: string[] = []
  for (const field of fields) {
    const raw = values[field.key]
    const source = options[field.key] ?? staticFieldOptions(field)
    if (source === undefined) continue
    const index = indexFieldOptions(source)

    if (field.type === 'tree-multi-select') {
      const list = Array.isArray(raw) ? raw : []
      if (list.some(value => !index.byId.has(value))) stale.push(field.key)
      continue
    }
    if (field.type === 'tree-select') {
      const value = typeof raw === 'string' ? raw : ''
      if (value !== '' && !isSelectableNode(index, value)) stale.push(field.key)
      continue
    }
    if (field.type === 'select' || field.type === 'radio') {
      const value = typeof raw === 'string' ? raw : ''
      if (value !== '' && !index.byId.has(value)) stale.push(field.key)
      continue
    }
    if (field.type === 'multi-select' || field.type === 'checkbox') {
      const list = Array.isArray(raw) ? raw : []
      if (list.some(value => !index.byId.has(value))) stale.push(field.key)
    }
  }
  return stale
}

export function Inspector(props: InspectorProps): ReactElement {
  const titleId = useId()
  const instTitleId = useId()
  const fieldsTitleId = useId()
  const recordTitleId = useId()
  const recordLabelId = useId()
  const recordDescId = useId()
  const hintTitleId = useId()
  const hintDescId = useId()
  const hintCountId = useId()
  // 刷新相关的 hook 必须放在「没选中插件就早退」之前：早退分支少跑四个 hook 会触
  // React #310（Rendered more hooks than during the previous render），拖插件进来就白屏。
  const [optionsOverride, setOptionsOverride] = useState<Record<string, readonly WorksetFieldOption[]> | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const sticky = props.stickyHeader !== false
  const e = props.entry

  if (!e) {
    return h(
      'aside',
      { 'aria-labelledby': titleId, style: shellStyle },
      h('div', { style: headerStyle(sticky) }, h('h2', { id: titleId, style: headingStyle }, '检查器')),
      h('div', { style: { padding: 20 } },
        h(EmptyState, { icon: 'search', text: '选中一个插件方块以配置业务参数与决策提示' }))
    )
  }

  const fields = props.fields ?? []
  const fieldValues = props.fieldValues ?? {}
  const recordVisible = props.recordVisible !== false

  const dynamicFields = fields.filter(isDynamicField)
  const staleKeys = staleFieldKeys(fields, fieldValues, optionsOverride ?? {})

  const refreshOptions = async (): Promise<void> => {
    if (refreshing || dynamicFields.length === 0) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setRefreshing(true)
    setRefreshError(null)
    try {
      const payload = await postJson<{
        options?: Record<string, readonly WorksetFieldOption[]>
        errors?: Record<string, string>
      }>('/plugins/workset/field-options/batch', { plugin: e.plugin, fields: dynamicFields.map(field => field.key) }, controller.signal)
      if (controller.signal.aborted) return
      const incoming = payload.options ?? {}
      setOptionsOverride(prev => {
        const next = { ...(prev ?? {}) }
        for (const [key, opts] of Object.entries(incoming)) next[key] = opts
        // errors 命中的字段保留上次选项：不覆盖、不弹全局错误。
        return next
      })
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof DOMException && error.name === 'AbortError') return
      setRefreshError(error instanceof HostRequestError ? error.message : '刷新失败')
    } finally {
      if (!controller.signal.aborted) setRefreshing(false)
    }
  }

  const clearStale = (): void => {
    for (const key of staleKeys) props.onFieldChange?.(key, undefined)
  }

  const count = [...props.hint].length
  const overLimit = count > HINT_LIMIT.max
  const nearLimit = count >= HINT_LIMIT.warnAt && !overLimit

  const preview = props.preview === true

  const metaActions: ReactElement[] = []
  if (staleKeys.length > 0) {
    metaActions.push(
      h('span', { key: 'stale', style: { flex: 'none', fontSize: 12, lineHeight: '18px', color: token.stateError } },
        `${staleKeys.length} 项已失效`)
    )
    metaActions.push(
      h('button', {
        key: 'clear',
        type: 'button',
        'aria-label': '清理失效值',
        className: 'ws-quiet',
        disabled: props.frozen,
        onClick: clearStale,
        style: quietActionStyle
      }, '清理')
    )
  }
  if (dynamicFields.length > 0) {
    metaActions.push(
      h('button', {
        key: 'refresh',
        type: 'button',
        'aria-label': '刷新全部动态选项',
        className: 'ws-quiet',
        disabled: props.frozen || refreshing,
        onClick: () => { void refreshOptions() },
        style: quietActionStyle
      }, refreshing ? '刷新中…' : '刷新选项')
    )
  }

  const summaryRow = (label: string, value: string): ReactElement =>
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 } },
      h('span', { style: { width: 56, flex: 'none' } }, h(Text, { size: 12, tone: 'secondary' }, label)),
      h('span', { style: { ...ellipsisStyle, minWidth: 0 } }, h(Text, { size: 12, mono: true }, value)))

  const previewSummary = preview
    ? h(
        'section',
        { 'aria-label': '插件声明预览', style: sectionStyle },
        h('div', { style: sectionHeaderStyle },
          h('h3', { style: sectionTitleStyle }, '声明摘要'),
          h('span', { style: { flex: 1 } }),
          h(Text, { size: 12, tone: 'secondary' }, '预览 · 只读')),
        h('div', { style: { ...cardStyle, padding: '10px 12px', gap: 6 } },
          summaryRow('分组', GROUP_LABEL[e.group]),
          summaryRow('插件', e.plugin),
          summaryRow('显示名', e.displayName),
          summaryRow('登记工具', `${e.tools.length} 个：${e.tools.join('、')}`),
          ...(e.availableTools === undefined
            ? []
            : [summaryRow('当前目录', e.availableTools === null
              ? '宿主未提供可核实的工具目录'
              : `${e.availableTools.length} 个可用，${e.tools.length - e.availableTools.length} 个不可用`)]),
          ...(fields.length === 0 ? [] : [summaryRow('业务字段', `${fields.length} 个：${fields.map(field => field.label).join('、')}`)])
        )
      )
    : null

  return h(
    'aside',
    { 'aria-labelledby': titleId, style: shellStyle },
    h(
      'div',
      { style: headerStyle(sticky) },
      h('h2', { id: titleId, style: headingStyle }, '检查器'),
      h(
        'span',
        { style: identityStyle, title: e.plugin },
        h('span', {
          'aria-hidden': 'true',
          style: { width: 6, height: 6, flex: 'none', borderRadius: 3, background: groupColor[e.group] }
        }),
        h('span', { style: { ...ellipsisStyle, minWidth: 0 } },
          h(Text, { size: 12, tone: 'secondary' }, e.displayName))
      )
    ),
    previewSummary,

    /* ---- 第 1 段：业务参数 ---- */
    fields.length === 0
      ? null
      : h(
          'section',
          { 'aria-labelledby': fieldsTitleId, style: sectionStyle },
          h(SectionHeader, {
            id: fieldsTitleId,
            title: '业务参数',
            meta: `由插件声明 · ${fields.length} 项`,
            tip: '这些字段由插件声明；「刷新选项」按插件当前配置重新读取一次下拉与树的数据。',
            actions: metaActions.length === 0
              ? undefined
              : h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, flex: 'none' } }, ...metaActions)
          }),
          refreshError !== null
            ? h('div', { role: 'alert', style: { fontSize: 12, lineHeight: '18px', color: token.stateError } }, `刷新失败：${refreshError}`)
            : null,
          h(FieldControls, {
            fields,
            values: fieldValues,
            disabled: props.frozen,
            plugin: e.plugin,
            groups: props.groups,
            ...(optionsOverride === null ? {} : { optionsOverride }),
            staleKeys,
            onClearStale: clearStale,
            onChange: props.onFieldChange ?? (() => {})
          })
        ),

    /* ---- 第 3 段：执行记录 ---- */
    h(
      'section',
      { 'aria-labelledby': recordTitleId, style: sectionStyle },
      h(SectionHeader, {
        id: recordTitleId,
        title: '执行记录',
        tip: '关闭只影响记录页显示，不改变执行与日志。'
      }),
      h(
        'div',
        {
          className: 'ws-set-row',
          'data-disabled': props.frozen ? 'true' : 'false',
          onClick: () => {
            if (props.frozen) return
            props.onRecordVisibleChange?.(!recordVisible)
          },
          style: {
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            minHeight: 44,
            padding: '0 12px',
            boxSizing: 'border-box',
            border: `${METRICS.stroke}px solid ${token.borderSubtle}`,
            borderRadius: 'var(--ws-radius-md)',
            cursor: props.frozen ? 'default' : 'pointer',
            ...transitionStyle
          }
        },
        h('span', { id: recordLabelId, style: { flex: 1, minWidth: 0 } },
          h(Text, { size: 12, weight: 500 }, '在记录页显示')),
        // 行本身可点：开关只负责键盘与显式操作，点击冒泡到行会重复触发，这里截断。
        h('span', { onClick: (event: { stopPropagation: () => void }) => event.stopPropagation(), style: { display: 'inline-flex', flex: 'none' } },
          h(ReadOnlySwitch, {
            checked: recordVisible,
            onChange: props.onRecordVisibleChange ?? (() => {}),
            disabled: props.frozen,
            labelId: recordLabelId,
            descId: recordDescId
          }))
      ),
      // 说明收在「?」里；这行只留给读屏，不占版面
      h('span', { id: recordDescId, style: srOnlyStyle }, '关闭只影响记录页显示，不改变执行与日志。')
    ),

    /* ---- 第 4 段：决策提示 ---- */
    h(
      'section',
      { 'aria-labelledby': hintTitleId, style: sectionStyle },
      h(SectionHeader, {
        id: hintTitleId,
        title: '决策提示'
      }),
      h(
        'div',
        {
          className: 'ws-hint-box',
          // 超限描边走 CSS（`:invalid` 由 data-invalid 给），不在组件里写状态色内联样式
          ...(overLimit ? { 'data-invalid': 'true' } : {}),
          style: {
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 'var(--ws-radius-md)',
            overflow: 'hidden',
            ...(props.frozen ? { background: token.surfaceInset, borderColor: 'transparent' } : null)
          }
        },
        h('textarea', {
          value: props.hint,
          // 超限：阻止继续输入（不是仅提示）——越界会改变请求前缀并使 prompt 缓存失效
          maxLength: HINT_LIMIT.max,
          readOnly: props.frozen,
          placeholder: '例如：只在订单库查询，不要连生产库',
          'aria-labelledby': hintTitleId,
          'aria-describedby': `${hintDescId} ${hintCountId}`,
          'aria-invalid': overLimit ? 'true' : undefined,
          onInput: (ev: Event) => props.onHintChange((ev.currentTarget as HTMLTextAreaElement).value),
          style: {
            display: 'block',
            width: '100%',
            minHeight: 88,
            maxHeight: 192,
            boxSizing: 'border-box',
            padding: '10px 12px 6px',
            border: 'none',
            outline: 'none',
            background: 'transparent',
            fontFamily: sansFont,
            fontSize: 13,
            lineHeight: 1.6,
            // 冻结态文字保持 label-primary（只读但可复制，见视觉规范 §5.6）
            color: token.textPrimary,
            resize: 'none'
          }
        }),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px 8px', minHeight: 20 } },
          h('span', { id: hintDescId, style: { flex: 1, minWidth: 0, ...ellipsisStyle } },
            h(Text, { size: 12, tone: 'secondary' }, '模型可见 · 写入会话日志')),
          h('span', {
            id: hintCountId,
            // 只在跨过 180 / 200 阈值时播报，不逐字播报
            'aria-live': 'polite',
            style: { fontFamily: monoFont, fontSize: 12, flex: 'none', ...tabularStyle }
          },
            h(Text, {
              size: 12,
              mono: true,
              tabular: true,
              style: nearLimit ? { color: token.stateWarnLabel } : undefined
            }, overLimit ? `超出 ${count - HINT_LIMIT.max} 字，无法确认` : nearLimit ? `还剩 ${HINT_LIMIT.max - count} 字` : `${count}/${HINT_LIMIT.max}`))
        )
      )
    )
  )
}