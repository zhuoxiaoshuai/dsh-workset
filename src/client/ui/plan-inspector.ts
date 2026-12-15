import { createElement as h, useId, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { ellipsisStyle, monoFont, srOnlyStyle, tabularStyle, transitionStyle } from './primitives.ts'
import { HINT_LIMIT, METRICS } from './metrics.ts'
import { token } from './theme.ts'
import { EmptyState, MultiSelect, ReadOnlySwitch, Select, Text } from './controls.ts'
import { GROUP_LABEL, type CatalogEntry } from './plan-canvas.ts'
import { FieldControls } from './field-controls.ts'
import { HelpTipButton, HelpTipNote } from './help-tip.ts'
import type { TargetOption } from '../targets.ts'
import type { WorksetFieldDeclaration, WorksetFieldValue } from '../../workset/entries.ts'
import type { WorksetPlanInstance } from '../../workset/types.ts'

/**
 * 检查器：固定分段（声明摘要 / 目标 / 业务参数 / 执行记录 / 决策提示）。
 *
 * 条目级「权限 / 只读」段已删除：它只把 readOnly 写进记录与提示段，
 * guard 的四层核对（环境 / 实例 / 未声明 / 参数）从不读它；写操作限制归插件与审批策略。
 *
 * 版式（改版目标：一列四五个同权重标题 + 每条说明都顶在控件上方 = 像文档，不像面板）：
 *   - 卡片底与描边归宿主容器；本组件只画一条头部下缘和段间 0.5px，避免双层描边。
 *   - 层级只有三级：面板标题 14 / 分段标题 13 / 字段标签与正文 12。
 *   - 说明文字一律落在控件下方（12px·secondary），不再插在标题与控件之间。
 *   - 数量、口径、来源放段标题右侧，不另起一行说明。
 *   - 控件宽度：文本/下拉 100%；数字 120；开关随行。可编辑控件底一律 L0；L2 只用于冻结态。
 */

const shellStyle: CSSProperties = { display: 'flex', flexDirection: 'column', minHeight: 0 }

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '14px 16px 12px',
  borderBottom: `${METRICS.stroke}px solid ${token.border}`
}

const headingStyle: CSSProperties = {
  margin: 0,
  fontSize: 14,
  fontWeight: METRICS.weightMedium,
  lineHeight: '20px',
  color: token.textPrimary
}

const firstSectionStyle: CSSProperties = { padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 }
const sectionStyle: CSSProperties = {
  padding: '16px',
  borderTop: `${METRICS.stroke}px solid ${token.border}`,
  display: 'flex',
  flexDirection: 'column',
  gap: 10
}

const sectionHeaderStyle: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }

const sectionTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 13,
  fontWeight: METRICS.weightMedium,
  lineHeight: '20px',
  color: token.textPrimary
}

export interface InspectorProps {
  entry: CatalogEntry | null
  /** 当前页面环境下的目标选项（暂不按环境过滤，环境只作标签） */
  instanceOptions: readonly TargetOption[]
  instanceId: string | null
  instanceInvalid: boolean
  environmentUnreachable: boolean
  hint: string
  /** 多选目标（新页面传；旧页面不传时走单值 Select）。 */
  targets?: readonly WorksetPlanInstance[]
  /** 插件注册的业务字段；空数组不渲染该段。 */
  fields?: readonly WorksetFieldDeclaration[]
  fieldValues?: Readonly<Record<string, WorksetFieldValue>>
  /** 是否在执行记录里显示本插件；默认 true。 */
  recordVisible?: boolean
  /** 方案已确认后的只读态 */
  frozen: boolean
  /** 目录只读预览：未加入注入集，三段控件恒禁用，顶部展示声明摘要 */
  preview?: boolean
  onInstanceChange: (id: string) => void
  onTargetsChange?: (next: readonly WorksetPlanInstance[]) => void
  onHintChange: (next: string) => void
  onFieldChange?: (key: string, value: WorksetFieldValue | undefined) => void
  onRecordVisibleChange?: (next: boolean) => void
}

/** 段标题行：标题 + 右对齐的轻摘要；需要解释时，标题旁收一个「?」。 */
function SectionHeader(props: {
  readonly id?: string
  readonly title: string
  readonly meta?: string
  readonly tip?: string
}): ReactElement {
  const tipId = useId()
  const [tipOpen, setTipOpen] = useState(false)
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 } },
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
      props.meta === undefined ? null : h(Text, { size: 12, tone: 'secondary' }, props.meta)
    ),
    props.tip === undefined
      ? null
      : h(HelpTipNote, { id: tipId, text: props.tip, open: tipOpen })
  )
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

  const e = props.entry
  if (!e) {
    return h(
      'aside',
      { 'aria-labelledby': titleId, style: shellStyle },
      h('div', { style: headerStyle }, h('h2', { id: titleId, style: headingStyle }, '检查器')),
      h('div', { style: { padding: 16 } },
        h(EmptyState, { icon: 'search', text: '选中一个插件方块以配置目标、业务参数与决策提示' }))
    )
  }

  const fields = props.fields ?? []
  const fieldValues = props.fieldValues ?? {}
  const recordVisible = props.recordVisible !== false

  const noInstances = props.instanceOptions.length === 0
  const multiTargets = props.targets !== undefined && props.onTargetsChange !== undefined
  const selectedTargets = props.targets ?? []
  const targetMeta = noInstances
    ? undefined
    : `${props.instanceOptions.length} 个可选${multiTargets ? ' · 可多选' : ''}`
  const selectedTargetIds = selectedTargets.map(target => target.id)
  const childSections = selectedTargets.flatMap(target => {
    const option = props.instanceOptions.find(item => item.value === target.id)
    if (option?.children === undefined || option.children.length === 0) return []
    return [h(
      'div',
      { key: target.id, style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 } },
      h(Text, { size: 12, tone: 'secondary' }, `${option.label} 的数据库`),
      h(MultiSelect, {
        options: option.children,
        value: target.children ?? [],
        onChange: (next: readonly string[]) => {
          props.onTargetsChange?.(selectedTargets.map(item => item.id === target.id ? { ...item, children: next } : item))
        },
        label: `${option.label} 的数据库`,
        placeholder: '选择数据库',
        emptyText: '没有可选的数据库',
        disabled: props.frozen,
      }),
      h(Text, { size: 12, tone: 'secondary' }, '不选则用连接默认库')
    )]
  })
  const count = [...props.hint].length
  const overLimit = count > HINT_LIMIT.max
  const nearLimit = count >= HINT_LIMIT.warnAt && !overLimit

  const preview = props.preview === true
  const instanceSectionStyle = preview ? sectionStyle : firstSectionStyle

  const summaryRow = (label: string, value: string): ReactElement =>
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 6 } },
      h('span', { style: { width: 56, flex: 'none' } }, h(Text, { size: 12, tone: 'secondary' }, label)),
      h('span', { style: { ...ellipsisStyle, minWidth: 0 } }, h(Text, { size: 12, mono: true }, value)))

  const previewSummary = preview
    ? h(
        'section',
        { 'aria-label': '插件声明预览', style: firstSectionStyle },
        h('div', { style: sectionHeaderStyle },
          h(Text, { size: 13, weight: 500 }, '声明摘要'),
          h('span', { style: { flex: 1 } }),
          h(Text, { size: 12, tone: 'secondary' }, '预览 · 只读')),
        summaryRow('分组', GROUP_LABEL[e.group]),
        summaryRow('插件', e.plugin),
        summaryRow('显示名', e.displayName),
        summaryRow('工具', `${e.tools.length} 个：${e.tools.join('、')}`),
        ...(fields.length === 0 ? [] : [summaryRow('业务字段', `${fields.length} 个：${fields.map(field => field.label).join('、')}`)]),
      )
    : null

  return h(
    'aside',
    { 'aria-labelledby': titleId, style: shellStyle },
    h('div', { style: headerStyle }, h('h2', { id: titleId, style: headingStyle }, '检查器')),
    previewSummary,

    /* ---- 第 1 段：目标 ---- */
    h(
      'section',
      { 'aria-labelledby': instTitleId, style: instanceSectionStyle },
      h(SectionHeader, { id: instTitleId, title: '目标', ...(targetMeta === undefined ? {} : { meta: targetMeta }) }),
      multiTargets
        ? h('div', {},
            h(MultiSelect, {
              options: props.instanceOptions,
              value: selectedTargetIds,
              onChange: (next: readonly string[]) => {
                props.onTargetsChange?.(next.map(id => selectedTargets.find(target => target.id === id) ?? { id, children: [] }))
              },
              label: '目标',
              placeholder: '选择目标',
              emptyText: noInstances
                ? (props.environmentUnreachable
                  ? '当前环境下没有可用目标'
                  : e.targetRegistered === false ? (e.plugin === 'other' ? '未归类工具没有目标清单' : '插件未接入目标清单') : '本插件无目标')
                : undefined,
              invalid: props.instanceInvalid,
              errorText: props.instanceInvalid ? '目标已失效，请重选' : undefined,
              disabled: props.frozen || noInstances
            }),
            childSections
          )
        : h(Select, {
            options: props.instanceOptions,
            value: props.instanceId,
            onChange: props.onInstanceChange,
            label: '目标',
            placeholder: '选择目标',
            emptyText: noInstances
              ? (props.environmentUnreachable
                ? '当前环境下没有可用目标'
                : e.targetRegistered === false ? (e.plugin === 'other' ? '未归类工具没有目标清单' : '插件未接入目标清单') : '本插件无目标')
              : undefined,
            invalid: props.instanceInvalid,
            errorText: props.instanceInvalid ? '目标已失效，请重选' : undefined,
            disabled: props.frozen || noInstances
          })
    ),

    /* ---- 第 2 段：业务参数 ---- */
    fields.length === 0
      ? null
      : h(
          'section',
          { 'aria-labelledby': fieldsTitleId, style: sectionStyle },
          h(SectionHeader, { id: fieldsTitleId, title: '业务参数', meta: `插件声明 · ${fields.length} 项` }),
          h(FieldControls, {
            fields,
            values: fieldValues,
            disabled: props.frozen,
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
        { style: { display: 'flex', alignItems: 'center', minHeight: METRICS.controlHeight } },
        h('span', { id: recordLabelId, style: { flex: 1 } }, h(Text, { size: 12 }, '在记录页显示')),
        h(ReadOnlySwitch, {
          checked: recordVisible,
          onChange: props.onRecordVisibleChange ?? (() => {}),
          disabled: props.frozen,
          labelId: recordLabelId,
          descId: recordDescId
        })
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
        title: '决策提示',
        tip: '模型可见，内容会写入会话日志。'
      }),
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
          width: '100%',
          minHeight: 96,
          maxHeight: 192,
          boxSizing: 'border-box',
          padding: '8px 10px',
          borderRadius: 'var(--ws-radius-md, 8px)',
          // 可编辑控件底用 L0：L2 只留给冻结/禁用态，否则整页会被读成只读
          background: props.frozen ? token.surfaceInset : token.surfacePage,
          border: props.frozen
            ? 'none'
            : `${overLimit ? METRICS.strokeStrong : METRICS.stroke}px solid ${overLimit ? token.stateError : token.border}`,
          fontFamily: 'var(--dsw-font-sans, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif)',
          fontSize: 13,
          lineHeight: 1.6,
          // 冻结态文字保持 label-primary（只读但可复制，见视觉规范 §5.6）
          color: token.textPrimary,
          resize: 'none',
          ...transitionStyle
        }
      }),
      // 可见提示收进标题的「?」；这里只留计数
      h('span', { id: hintDescId, style: srOnlyStyle }, '模型可见，内容会写入会话日志。'),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginTop: 2, minHeight: 20 } },
        h('span', {
          id: hintCountId,
          // 只在跨过 180 / 200 阈值时播报，不逐字播报
          'aria-live': 'polite',
          style: { fontFamily: monoFont, fontSize: 12, ...tabularStyle }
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
}
