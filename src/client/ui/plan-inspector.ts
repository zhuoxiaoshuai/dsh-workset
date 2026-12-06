import { createElement as h, useId } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { Icon, ellipsisStyle, monoFont, tabularStyle, transitionStyle } from './primitives.ts'
import { HINT_LIMIT, METRICS } from './metrics.ts'
import { token } from './theme.ts'
import { EmptyState, ReadOnlySwitch, Select, Text, type SelectOption } from './controls.ts'
import { GROUP_LABEL, type CatalogEntry } from './plan-canvas.ts'

/**
 * 检查器：三段固定（实例 / 权限 / 决策提示）。
 *
 * 硬规则：
 *   - 容器不塌陷：未选中时三段都显示空态占位，不隐藏。
 *   - 三段的控件宽度完全相同（均为右栏内容宽 100%）。
 *   - 三段之间 0.5px border 分隔 + 上下各 16px。
 *   - 概念解释常驻、不可关闭：目标环境 / 实例 / 决策提示共 3 条。
 */

const sectionStyle: CSSProperties = {
  padding: '16px 0',
  borderBottom: `${METRICS.stroke}px solid ${token.border}`
}

const firstSectionStyle: CSSProperties = { padding: '0 0 16px', borderBottom: `${METRICS.stroke}px solid ${token.border}` }
const lastSectionStyle: CSSProperties = { padding: '16px 0 0' }

export interface InspectorProps {
  entry: CatalogEntry | null
  /** 当前环境下的实例选项（已按环境过滤） */
  instanceOptions: readonly SelectOption[]
  instanceId: string | null
  instanceInvalid: boolean
  environmentUnreachable: boolean
  readOnly: boolean
  hint: string
  /** 方案已确认后的只读态 */
  frozen: boolean
  /** 目录只读预览：未加入注入集，三段控件恒禁用，顶部展示声明摘要 */
  preview?: boolean
  onInstanceChange: (id: string) => void
  onReadOnlyChange: (next: boolean) => void
  onHintChange: (next: string) => void
}

export function Inspector(props: InspectorProps): ReactElement {
  const titleId = useId()
  const instTitleId = useId()
  const permTitleId = useId()
  const hintTitleId = useId()
  const permLabelId = useId()
  const permDescId = useId()
  const hintDescId = useId()
  const hintCountId = useId()

  const e = props.entry
  if (!e) {
    return h(
      'aside',
      { 'aria-labelledby': titleId, style: panelStyle },
      h('h2', { id: titleId, style: headingStyle }, '检查器'),
      h(EmptyState, { icon: 'search', text: '选中一个插件方块以配置实例、权限与决策提示' })
    )
  }

  const noInstances = props.instanceOptions.length === 0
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
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 } },
          h(Text, { size: 13, weight: 500 }, '声明摘要'),
          h(Text, { size: 12, tone: 'secondary' }, '预览 · 只读')),
        summaryRow('分组', GROUP_LABEL[e.group]),
        summaryRow('插件', e.plugin),
        summaryRow('显示名', e.displayName),
        summaryRow('工具', `${e.tools.length} 个：${e.tools.join('、')}`)
      )
    : null

  return h(
    'aside',
    { 'aria-labelledby': titleId, style: panelStyle },
    h('h2', { id: titleId, style: headingStyle }, '检查器'),
    previewSummary,

    /* ---- 第 1 段：实例 ---- */
    h(
      'section',
      { 'aria-labelledby': instTitleId, style: instanceSectionStyle },
      h('h3', { id: instTitleId, style: subHeadingStyle }, '实例'),
      h('p', { style: { margin: '0 0 8px' } },
        h(Text, { size: 12, tone: 'secondary' }, '实例是「测试环境」内的具体目标：连接、集合、仓库或主机。')),
      h(Select, {
        options: props.instanceOptions,
        value: props.instanceId,
        onChange: props.onInstanceChange,
        label: '实例',
        placeholder: '选择实例',
        emptyText: noInstances ? (props.environmentUnreachable ? '当前环境下没有可用实例' : '本插件无实例选项') : undefined,
        invalid: props.instanceInvalid,
        errorText: props.instanceInvalid ? '实例已失效，请重选' : undefined,
        disabled: props.frozen || noInstances
      })
    ),

    /* ---- 第 2 段：权限 ---- */
    h(
      'section',
      { 'aria-labelledby': permTitleId, style: sectionStyle },
      h('h3', { id: permTitleId, style: subHeadingStyle }, '权限'),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center' } },
        h('span', { id: permLabelId, style: { flex: 1 } }, h(Text, { size: 13 }, '只读')),
        h(ReadOnlySwitch, {
          checked: props.readOnly,
          onChange: props.onReadOnlyChange,
          disabled: props.frozen,
          labelId: permLabelId,
          descId: permDescId
        })
      ),
      h('p', { id: permDescId, style: { margin: '4px 0 0' } },
        h(Text, { size: 12, tone: 'secondary' }, '只读项在一致性核对时按更严口径'))
    ),

    /* ---- 第 3 段：决策提示 ---- */
    h(
      'section',
      { 'aria-labelledby': hintTitleId, style: lastSectionStyle },
      h('h3', { id: hintTitleId, style: subHeadingStyle }, '决策提示'),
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
          borderRadius: 'var(--dsw-radius-md, 8px)',
          // 凹陷底：浅色下 bg-base 与 card-fill 只差 1.04:1 → 用 inset 底
          background: props.frozen ? token.surfaceInset : token.surfaceInset,
          border: `${overLimit ? METRICS.strokeStrong : METRICS.stroke}px solid ${overLimit ? token.stateError : token.border}`,
          fontFamily: 'var(--dsw-font-sans, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif)',
          fontSize: 13,
          lineHeight: 1.6,
          color: props.frozen ? token.textSecondary : token.textPrimary,
          resize: 'none',
          ...transitionStyle
        }
      }),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 4, marginTop: 8, height: 20 } },
        h(Icon, { name: 'eye', size: 12, style: { color: token.textSecondary } }),
        h('span', { id: hintDescId, style: { flex: 1 } },
          h(Text, { size: 12, tone: 'secondary' }, '模型可见 · 已写入会话日志')),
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
            style: overLimit ? { color: token.stateError } : nearLimit ? { color: token.stateWarnLabel } : undefined
          }, overLimit ? `超出 ${count - HINT_LIMIT.max} 字，无法确认` : nearLimit ? `还剩 ${HINT_LIMIT.max - count} 字` : `${count}/${HINT_LIMIT.max}`))
      )
    )
  )
}

const panelStyle: CSSProperties = {
  padding: 16,
  borderRadius: 'var(--dsw-radius-lg, 12px)',
  background: token.surfacePanel,
  border: `${METRICS.stroke}px solid ${token.border}`,
  overflowY: 'auto'
}

const headingStyle: CSSProperties = {
  margin: '0 0 12px',
  fontSize: 14,
  fontWeight: METRICS.weightMedium,
  lineHeight: '20px',
  color: token.textPrimary
}

const subHeadingStyle: CSSProperties = {
  margin: '0 0 8px',
  fontSize: 14,
  fontWeight: METRICS.weightMedium,
  lineHeight: '20px',
  color: token.textPrimary
}
