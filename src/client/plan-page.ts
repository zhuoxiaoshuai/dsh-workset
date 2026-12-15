/**
 * 预设页：把目录里的插件拖成一张画布，配实例/只读/决策提示，确认成方案。
 *
 * 数据：目录来自 `GET /plugins/workset/catalog`（正式注册优先，其次自动发现）；
 * 已确认部分来自 `GET /plugins/workset/state`；写入只走 `POST /plugins/workset/confirm`。
 * 方案状态（draft / confirmed / revising）由 dirty 推导，不由用户切换。
 */
import { createElement as h, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import type { WorksetView } from './view-tabs.ts'
import { viewPanelProps } from './view-tabs.ts'
import { getJson, HostRequestError, WorksetRoot } from './host.ts'
import { groupCatalogByCategory, toCatalogEntry, type HostEntry } from './catalog.ts'
import { Button, EmptyState, Select, Skeleton, Text } from './ui/controls.ts'
import { METRICS } from './ui/metrics.ts'
import { HINT_LIMIT, type WorksetPlanFieldValue, type WorksetPlanInstance } from '../workset/types.ts'
import { validateFieldValues } from '../workset/entries.ts'
import {
  CanvasBlock,
  CanvasDots,
  CanvasNote,
  CanvasViewport,
  PlaceholderBlock,
  ZoomControls,
  type CatalogEntry
} from './ui/plan-canvas.ts'
import { CatalogPanel } from './ui/catalog-panel.ts'
import { Inspector } from './ui/plan-inspector.ts'
import { WorksetTopbar } from './ui/workset-header.ts'
import { useContainerWidth } from './ui/container-width.ts'
import { readViewMemory, rememberActiveSession, writeViewMemory } from './ui/view-memory.ts'
import { TemplateDialog, type TemplatePanelMode } from './ui/template-dialog.ts'
import {
  buildTemplateDraft,
  deleteTemplate,
  loadTemplates,
  saveTemplate,
  templateSummary,
  type TemplateIssue,
  type TemplateList,
  type TemplateSnapshot,
  type WorksetTemplate
} from './templates.ts'
import { defaultTargets, targetOptions, targetSummary } from './targets.ts'
import { skipLinkProps, skipLinks, Icon } from './ui/primitives.ts'
import {
  canUndo,
  clickBackground,
  clickCatalogRow,
  confirmOutcome,
  derivePlanState,
  footerStats,
  inspectorFrozen,
  nextHistoryOnCommit,
  nextHistoryOnUndo,
  type PlanState
} from './plan-selection.ts'
import { token } from './ui/theme.ts'

interface PlanPayload {
  readonly plan: {
    readonly revision: number
    readonly environment: { id: string; displayName?: string }
    readonly injectedTools: readonly string[]
    readonly entries: readonly {
      plugin: string
      instance?: { id: string; children?: readonly string[] }
      instances?: readonly { id: string; children?: readonly string[] }[]
      hint?: string
      fields?: Readonly<Record<string, WorksetPlanFieldValue>>
      recordVisible?: boolean
    }[]
  } | null
  readonly entries: readonly (HostEntry & { auto?: boolean })[]
}

interface DraftEntry {
  readonly plugin: string
  readonly targets: readonly WorksetPlanInstance[]
  readonly hint: string
  readonly fields: Readonly<Record<string, WorksetPlanFieldValue>>
  readonly recordVisible: boolean
}

const ENV = { id: 'local', displayName: '本机' }

/** 跳过链接锚点：画布 / 检查器容器 id。 */
export const PLAN_CANVAS_ID = 'ws-plan-canvas'
export const PLAN_INSPECTOR_ID = 'ws-plan-inspector'
const BLOCK_GAP_X = 24
const BLOCK_GAP_Y = 16
const CANVAS_PAD = 24

/** 画布网格列数：按可见宽度算，宽度未测到时按 800 兜底（与 SSR 首帧一致）。 */
function blocksPerRow(canvasWidth: number): number {
  const width = canvasWidth > 0 ? canvasWidth : 800
  const usable = Math.max(METRICS.blockWidth, width - CANVAS_PAD * 2)
  return Math.max(1, Math.floor((usable + BLOCK_GAP_X) / (METRICS.blockWidth + BLOCK_GAP_X)))
}

/**
 * 按画布可见宽度自动换行：列数随宽度变，坐标只在本地算、不落盘。
 * 从左上角 24,24 起排，不再按「最大列宽」居中——同一草稿在任何窗口宽度下都从同一处开始，
 * 占位块也才能稳稳接在网格的下一格。
 */
export function layoutBlocks(count: number, canvasWidth: number): { x: number; y: number }[] {
  const perRow = blocksPerRow(canvasWidth)
  return Array.from({ length: count }, (_, index) => ({
    x: CANVAS_PAD + (index % perRow) * (METRICS.blockWidth + BLOCK_GAP_X),
    y: CANVAS_PAD + Math.floor(index / perRow) * (METRICS.blockHeight + BLOCK_GAP_Y)
  }))
}

/** 占位块 = 网格里的下一格（阅读顺序）：能接在末块右侧就接右侧，满行后换到下一行行首。 */
export function nextSlot(count: number, canvasWidth: number): { x: number; y: number } {
  const perRow = blocksPerRow(canvasWidth)
  return {
    x: CANVAS_PAD + (count % perRow) * (METRICS.blockWidth + BLOCK_GAP_X),
    y: CANVAS_PAD + Math.floor(count / perRow) * (METRICS.blockHeight + BLOCK_GAP_Y)
  }
}

/**
 * 预设页栅格：≥1200 三栏固定像素，720–1199 两栏；栏间距 20px。
 * 主体上边距 16px（给两行页头留一口气），左右下沿用 24px 基线。
 * <720 单列，卡片贴边。
 */
export function planGridStyle(mobile: boolean, threeCol: boolean): CSSProperties {  if (mobile) {
    return {
      display: 'grid',
      gridTemplateColumns: '1fr',
      gridTemplateRows: 'auto auto auto',
      flex: 1,
      minHeight: 0
    }
  }
  return {
    display: 'grid',
    gridTemplateColumns: threeCol
      ? `${METRICS.catalogWidth}px minmax(0, 1fr) ${METRICS.inspectorWidth}px`
      : `${METRICS.catalogWidth}px minmax(0, 1fr)`,
    gap: METRICS.colGap,
    padding: `16px ${METRICS.gutter}px ${METRICS.gutter}px`,
    flex: 1,
    minHeight: 0
  }
}

/** 占位块恒留一个：跟随网格的下一格；空草稿落在 24,24。坐标不落盘。 */
export function placeholderPosition(count: number, canvasWidth: number): { x: number; y: number } {
  return nextSlot(count, canvasWidth)
}

/* ---------- 页头第二行：状态 + 提交动作 ---------- */

export interface PlanCommitBarProps {
  readonly mobile: boolean
  readonly state: PlanState
  readonly notice: string | null
  readonly noticeRole: 'status' | 'alert'
  /** 当前草稿的插件与工具统计，如「3 个插件 · 12 个工具」。 */
  readonly stats: string
  /** 草稿为空：主按钮禁用，状态行给入口提示。 */
  readonly empty: boolean
  /** 无选中会话（workset 的无权限态）：AI 写入口置灰并说明原因。 */
  readonly blocked: boolean
  readonly undoable: boolean
  readonly saving: boolean
  readonly onUndo: () => void
  readonly onReset: () => void
  readonly onConfirm: () => void
}

const STATE_CHIP = {
  draft: { label: '未确认', dot: 'hollow' as const },
  confirmed: { label: '已确认', dot: 'filled' as const },
  revising: { label: '修订未保存', dot: 'business' as const }
}

function stateDotStyle(kind: 'hollow' | 'filled' | 'business'): CSSProperties {
  const base: CSSProperties = { width: 6, height: 6, borderRadius: '50%', flex: 'none', boxSizing: 'border-box' }
  if (kind === 'hollow') return { ...base, border: `1px solid ${token.textSecondary}` }
  // 成功的绿色在浅色 L2 底上只有 1.94:1（图形需 3:1），已确认改用中性反色实心点：
  // 状态由文案 + 圆点形状承载，颜色只在达标的修订态用。
  return { ...base, background: kind === 'business' ? token.stateBusiness : token.textPrimary }
}

/** 状态芯片：图形通道（圆点）表状态，文字恒 label-primary；不靠状态色写字。 */
function StateChip(props: { state: PlanState }): ReturnType<typeof h> {
  const meta = STATE_CHIP[props.state]
  return h(
    'span',
    {
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 24,
        padding: '0 8px',
        boxSizing: 'border-box',
        borderRadius: 'var(--ws-radius-sm)',
        background: token.surfaceInset,
        flex: 'none'
      }
    },
    h('span', { className: 'ws-dot', 'aria-hidden': 'true', style: stateDotStyle(meta.dot) }),
    h(Text, { size: 12, weight: 500, lineHeight: 16 }, meta.label)
  )
}

/**
 * 预设页的提交带：状态在左、动作在右，与第一行导航共用页头。
 * 这条带替代了原来压在页尾的底栏——确认动作和它描述的对象（画布）在同一屏顶部。
 */
export function PlanCommitBar(props: PlanCommitBarProps): ReturnType<typeof h> {
  // 无选中会话优先于其余说明：入口为什么不能点，必须写在同一条状态行里
  const detail = props.blocked
    ? '未选中会话：确认工作集是 AI 写入口，已置灰'
    : props.notice
      ?? (props.empty
        ? '从左侧目录加入插件，或在画布上拖入'
        : props.state === 'confirmed' ? `工具描述与提示已生效 · ${props.stats}` : props.stats)
  const alerting = props.noticeRole === 'alert' && props.notice !== null
  const confirmLabel = props.state === 'confirmed' ? '已确认' : props.state === 'revising' ? '保存修订' : '确认并开始'

  const actions = h(
    'div',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        flex: props.mobile ? '1 1 100%' : 'none',
        justifyContent: props.mobile ? 'space-between' : 'flex-end',
        marginLeft: 'auto'
      }
    },
    h(Button, {
      variant: 'text',
      onClick: props.onUndo,
      disabled: !props.undoable,
      style: { height: 28, padding: '0 8px' },
      children: '撤销'
    }),
    props.state === 'revising'
      ? h(Button, {
          variant: 'text',
          onClick: props.onReset,
          style: { height: 28, padding: '0 8px' },
          children: '放弃修订'
        })
      : null,
    h('span', { style: { width: 8, flex: 'none' } }),
    h(Button, {
      variant: 'primary',
      loading: props.saving,
      disabled: props.blocked || props.empty || props.state === 'confirmed',
      // 已确认时主按钮退成「状态」：勾 + 已确认，禁用但不消失，位置不跳
      icon: props.state === 'confirmed' ? 'check' : undefined,
      onClick: props.onConfirm,
      style: { minWidth: 104 },
      children: confirmLabel
    })
  )

  return h(
    'div',
    {
      style: {
        display: 'flex',
        flexWrap: props.mobile ? 'wrap' : 'nowrap',
        alignItems: 'center',
        gap: 8,
        width: '100%',
        minWidth: 0
      }
    },
    h(
      'div',
      {
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          minWidth: 0,
          flex: props.mobile ? '1 1 100%' : '1 1 auto'
        }
      },
      h(StateChip, { state: props.state }),
      h(
        'span',
        {
          role: props.noticeRole,
          'aria-live': props.noticeRole === 'alert' ? 'assertive' : 'polite',
          title: detail,
          style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }
        },
        alerting ? h(Icon, { name: 'warning', size: 12, style: { color: token.stateError, flex: 'none' } }) : null,
        h(Text, {
          size: 13,
          tone: props.notice === null ? 'secondary' : 'primary',
          style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }
        }, detail)
      )
    ),
    actions
  )
}

function draftFromPlan(plan: PlanPayload['plan']): DraftEntry[] {
  if (plan === null) return []
  return plan.entries.map(entry => ({
    plugin: entry.plugin,
    targets: (entry.instances ?? (entry.instance === undefined ? [] : [entry.instance])).map(target => ({
      id: target.id,
      children: [...(target.children ?? [])],
    })),
    hint: entry.hint ?? '',
    fields: entry.fields ?? {},
    recordVisible: entry.recordVisible !== false,
  }))
}

function defaultFields(fields: CatalogEntry['fields']): Record<string, WorksetPlanFieldValue> {
  const values: Record<string, WorksetPlanFieldValue> = {}
  for (const field of fields ?? []) if (field.default !== undefined) values[field.key] = field.default
  return values
}

export type WorksetPlanPageProps = PluginPageContext & {
  readonly worksetView?: WorksetView
  readonly onViewChange?: (next: WorksetView) => void
}

export function Page(props: WorksetPlanPageProps): ReturnType<typeof h> {
  const sessionId = props.conversationId
  // 无选中会话 = workset 的「无权限」：AI 写入口（确认工作集）置灰，且不发取数请求
  const noSession = sessionId.trim() === ''
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [entries, setEntries] = useState<readonly CatalogEntry[]>([])
  const [record, setRecord] = useState<PlanPayload['plan']>(null)
  const [draft, setDraft] = useState<DraftEntry[]>([])
  // 画布选中（可编辑）与目录预览（只读）是两条独立状态，互不复用语义
  // 视图保活（W-04）：选中与缩放从内存记忆里取初值，切走再切回不至于跳回空白画布
  const [selected, setSelected] = useState<string | null>(() => readViewMemory(sessionId, 'plan')?.selectedPlugin ?? null)
  const [preview, setPreview] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [zoom, setZoom] = useState(() => readViewMemory(sessionId, 'plan')?.zoom ?? 1)
  const [dragOver, setDragOver] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [noticeRole, setNoticeRole] = useState<'status' | 'alert'>('status')
  // 窄宽档量的是视图根容器（W-05），与记录页共用同一个 hook，不各自量一份
  const rootRef = useRef<HTMLDivElement | null>(null)
  const width = useContainerWidth(rootRef)
  const [history, setHistory] = useState<DraftEntry[][]>([])
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const [canvasWidth, setCanvasWidth] = useState(0)
  // 点阵铺满可见画布：高度不再只跟内容走，否则下方会露出一块没有点阵的空白
  const [canvasHeight, setCanvasHeight] = useState(0)
  const [templateMode, setTemplateMode] = useState<TemplatePanelMode | 'closed'>('closed')
  const [templateList, setTemplateList] = useState<TemplateList | null>(null)
  const [templateLoading, setTemplateLoading] = useState(false)
  const [templateError, setTemplateError] = useState<string | null>(null)
  const [templateName, setTemplateName] = useState('')
  const [templateNote, setTemplateNote] = useState('')
  const [templateApplying, setTemplateApplying] = useState<{ readonly template: WorksetTemplate; readonly issues: readonly TemplateIssue[] } | null>(null)

  useEffect(() => {
    const element = canvasRef.current
    if (element === null) return
    setCanvasWidth(element.clientWidth)
    setCanvasHeight(element.clientHeight)
    const observer = new ResizeObserver(records => {
      const box = records[0]
      if (box !== undefined) {
        setCanvasWidth(box.contentRect.width)
        setCanvasHeight(box.contentRect.height)
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [loading])

  useEffect(() => {
    if (noSession) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    let alive = true
    void (async () => {
      try {
        const payload = await getJson<PlanPayload>(`/plugins/workset/state?sessionId=${encodeURIComponent(sessionId)}`, controller.signal)
        if (!alive) return
        setEntries(payload.entries.map(toCatalogEntry))
        setRecord(payload.plan)
        const known = new Set(payload.entries.map(entry => entry.plugin))
        const restored = draftFromPlan(payload.plan)
        const kept = restored.filter(entry => known.has(entry.plugin))
        setDraft(kept)
        if (kept.length < restored.length) {
          setNotice(`有 ${restored.length - kept.length} 个插件已不在目录，已从草稿移除`)
        }
        setLoading(false)
      } catch (err) {
        if (!alive) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setError(err instanceof HostRequestError ? err.message : err instanceof Error ? err.message : '取数失败')
        setLoading(false)
      }
    })()
    return () => { alive = false; controller.abort() }
  }, [sessionId, noSession])

  // 视图保活（W-04）：切会话时清掉上一个会话的记忆，并换成本会话的选中与缩放；
  // 之后每次改动回写。只存视图态，草稿与撤销栈仍归组件（N4，不进本轮）。
  useEffect(() => {
    rememberActiveSession(sessionId)
    const memory = readViewMemory(sessionId, 'plan')
    setSelected(memory?.selectedPlugin ?? null)
    setZoom(memory?.zoom ?? 1)
  }, [sessionId])

  useEffect(() => {
    writeViewMemory(sessionId, 'plan', { selectedPlugin: selected, zoom })
  }, [sessionId, selected, zoom])

  const committed = useMemo(() => draftFromPlan(record), [record])
  const planState: PlanState = derivePlanState(record, draft, committed)
  const mobile = width < 720
  const threeCol = width >= 1200

  const byPlugin = useMemo(() => new Map(entries.map(entry => [entry.plugin, entry])), [entries])
  const joined = useMemo(() => new Set(draft.map(item => item.plugin)), [draft])
  const selectedEntry = selected === null ? null : (byPlugin.get(selected) ?? null)
  const selectedDraft = selected === null ? null : (draft.find(item => item.plugin === selected) ?? null)
  const previewEntry = preview === null ? null : (byPlugin.get(preview) ?? null)

  const positions = useMemo(() => layoutBlocks(draft.length, canvasWidth), [draft.length, canvasWidth])
  const slot = nextSlot(draft.length, canvasWidth)
  // 点阵至少铺满可见画布；内容超出时再跟着内容长
  const dotsHeight = Math.max(
    400,
    canvasHeight,
    (positions[positions.length - 1]?.y ?? 0) + METRICS.blockHeight,
    slot.y + METRICS.blockHeight
  ) + 48

  const needle = query.trim().toLowerCase()
  const filtered = needle === ''
    ? entries
    : entries.filter(entry =>
        entry.displayName.toLowerCase().includes(needle)
        || entry.plugin.toLowerCase().includes(needle)
        || entry.tools.some(tool => tool.toLowerCase().includes(needle))
      )

  const commit = (next: DraftEntry[]): void => {
    setHistory(current => nextHistoryOnCommit(current, draft))
    setDraft(next)
  }

  const add = (plugin: string): void => {
    if (joined.has(plugin)) return
    const catalog = entries.find(entry => entry.plugin === plugin) ?? null
    const targets = defaultTargets(targetOptions(catalog))
    commit([...draft, {
      plugin,
      targets,
      hint: '',
      fields: defaultFields(catalog?.fields),
      recordVisible: true,
    }])
    setSelected(plugin)
    setPreview(null)
  }

  const remove = (plugin: string): void => {
    commit(draft.filter(item => item.plugin !== plugin))
    if (selected === plugin) setSelected(null)
    if (preview === plugin) setPreview(null)
  }

  /** 目录行点击：未加入 → 只读预览；已加入 → 选中画布方块。不加入、不移除。 */
  const clickRow = (plugin: string): void => {
    const next = clickCatalogRow({ selected, preview }, plugin, joined.has(plugin))
    setSelected(next.selected)
    setPreview(next.preview)
  }

  /** 点画布空白：选中与预览同时清空，检查器回空态。 */
  const clearSelection = (): void => {
    const next = clickBackground()
    setSelected(next.selected)
    setPreview(next.preview)
  }

  const update = (plugin: string, patch: Partial<Pick<DraftEntry, 'targets' | 'hint' | 'fields' | 'recordVisible'>>): void => {
    setDraft(current => current.map(item => item.plugin === plugin ? { ...item, ...patch } : item))
  }

  const undo = (): void => {
    if (history.length === 0) return
    const previous = history[history.length - 1]
    setHistory(current => nextHistoryOnUndo(current))
    setDraft(previous)
  }

  const reset = (): void => {
    setHistory(current => nextHistoryOnCommit(current, draft))
    setDraft(committed)
    setSelected(null)
    setPreview(null)
  }

  const submit = async (): Promise<void> => {
    if (draft.length === 0 || saving) return
    for (const item of draft) {
      const catalog = byPlugin.get(item.plugin)
      const { issues } = validateFieldValues(catalog?.fields ?? [], item.fields)
      const issue = issues[0]
      if (issue !== undefined) {
        setSelected(item.plugin)
        setPreview(null)
        setNotice(issue.message)
        setNoticeRole('alert')
        return
      }
    }
    setSaving(true)
    setNotice(null)
    let confirmed = false
    try {
      const response = await fetch('/plugins/workset/confirm', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sessionId,
          environment: ENV,
          entries: draft.map(item => ({
            plugin: item.plugin,
            ...(item.targets.length === 0 ? {} : {
              instances: item.targets.map(target => ({
                id: target.id,
                ...(target.children === undefined || target.children.length === 0 ? {} : { children: target.children }),
              })),
            }),
            ...(item.hint.trim() === '' ? {} : { hint: item.hint }),
            ...(Object.keys(item.fields).length === 0 ? {} : { fields: item.fields }),
            ...(item.recordVisible ? {} : { recordVisible: false }),
          })),
          injectedTools: []
        })
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null
        throw new HostRequestError(body?.error?.code ?? `http-${response.status}`, body?.error?.message ?? '保存失败')
      }
      const body = await response.json() as { plan: PlanPayload['plan'] }
      const outcome = confirmOutcome(
        { draft, committed, history },
        { kind: 'success', plan: { revision: body.plan?.revision ?? record?.revision ?? 0 } }
      )
      setRecord(body.plan)
      setDraft(draftFromPlan(body.plan))
      setHistory(outcome.history)
      setNotice(outcome.notice)
      setNoticeRole(outcome.noticeRole)
      confirmed = true
    } catch (err) {
      const message = err instanceof HostRequestError ? err.message : err instanceof Error ? err.message : '保存失败'
      const outcome = confirmOutcome({ draft, committed, history }, { kind: 'error', message })
      setDraft(outcome.draft)
      setHistory(outcome.history)
      setNotice(outcome.notice)
      setNoticeRole(outcome.noticeRole)
    } finally {
      setSaving(false)
      if (confirmed) props.onViewChange?.('record')
    }
  }

  const currentSnapshot = (): TemplateSnapshot => ({
    version: 1,
    environment: ENV,
    entries: draft.map(item => ({
      plugin: item.plugin,
      instances: item.targets,
      ...(item.hint.trim() === '' ? {} : { hint: item.hint }),
      recordVisible: item.recordVisible,
      fields: item.fields,
    })),
  })

  const openTemplates = async (): Promise<void> => {
    setTemplateMode('pick')
    setTemplateError(null)
    setTemplateLoading(true)
    try {
      setTemplateList(await loadTemplates(sessionId))
    } catch (err) {
      setTemplateError(err instanceof HostRequestError ? err.message : err instanceof Error ? err.message : '读取模板失败')
    } finally {
      setTemplateLoading(false)
    }
  }

  const openSaveTemplate = (): void => {
    if (draft.length === 0) {
      setNotice('先在画布加入插件，再保存为模板')
      setNoticeRole('alert')
      return
    }
    setTemplateName('')
    setTemplateNote('')
    setTemplateError(null)
    setTemplateMode('save')
  }

  const saveCurrentTemplate = async (): Promise<void> => {
    if (templateName.trim() === '' || templateLoading) return
    setTemplateLoading(true)
    setTemplateError(null)
    try {
      const next = await saveTemplate(sessionId, {
        name: templateName.trim(),
        ...(templateNote.trim() === '' ? {} : { note: templateNote.trim() }),
        snapshot: currentSnapshot(),
      })
      setTemplateList(next)
      setTemplateMode('pick')
      setNotice(`已保存模板「${templateName.trim()}」`)
      setNoticeRole('status')
    } catch (err) {
      setTemplateError(err instanceof HostRequestError ? err.message : err instanceof Error ? err.message : '保存模板失败')
    } finally {
      setTemplateLoading(false)
    }
  }

  const applyTemplate = (template: WorksetTemplate): void => {
    const result = buildTemplateDraft(template, entries, ENV)
    setTemplateApplying({ template, issues: result.issues })
    setTemplateMode('apply')
    setTemplateError(null)
  }

  const confirmApplyTemplate = (): void => {
    const applying = templateApplying
    if (applying === null) return
    const result = buildTemplateDraft(applying.template, entries, ENV)
    commit([...result.entries])
    setSelected(null)
    setPreview(null)
    setTemplateMode('closed')
    setTemplateApplying(null)
    const count = result.entries.length
    setNotice(result.issues.length === 0
      ? `已应用模板「${applying.template.name}」· ${count} 个插件`
      : `已应用模板「${applying.template.name}」· ${count} 个插件；${templateSummary(result.issues)}`)
    setNoticeRole(result.issues.length === 0 ? 'status' : 'alert')
  }

  const removeTemplate = async (template: WorksetTemplate): Promise<void> => {
    if (!window.confirm(`删除模板「${template.name}」？项目内其他会话也将看不到它。`)) return
    setTemplateLoading(true)
    setTemplateError(null)
    try {
      setTemplateList(await deleteTemplate(sessionId, template.id))
      setNotice(`已删除模板「${template.name}」`)
      setNoticeRole('status')
    } catch (err) {
      setTemplateError(err instanceof HostRequestError ? err.message : err instanceof Error ? err.message : '删除模板失败')
    } finally {
      setTemplateLoading(false)
    }
  }

  // 第一行右侧：方案级操作（模板）→ 分隔 → 目标环境。环境只有一个且不可改，压成 160 宽。
  const headerActions = h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 4, flex: 'none' } },
    h(Button, {
      variant: 'text',
      onClick: () => { void openTemplates() },
      style: { height: 28, padding: '0 8px' },
      children: '模板'
    }),
    h(Button, {
      variant: 'text',
      onClick: openSaveTemplate,
      style: { height: 28, padding: '0 8px' },
      children: '保存模板'
    }),
    h('span', {
      'aria-hidden': 'true',
      style: { width: METRICS.stroke, height: 20, background: token.border, margin: '0 8px', flex: 'none' }
    }),
    mobile
      ? null
      : h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, flex: 'none' } },
          h(Text, { size: 12, tone: 'secondary' }, '环境'),
          h('span', { style: { width: 160 }, title: '宿主只提供本机环境' },
            h(Select, {
              label: '目标环境',
              placeholder: '选择环境',
              value: ENV.id,
              width: '100%',
              disabled: true,
              options: [{ value: ENV.id, label: ENV.displayName }],
              onChange: () => {}
            })
          )
        )
  )

  const topbar = h(WorksetTopbar, {
    view: 'plan',
    onViewChange: next => props.onViewChange?.(next),
    mobile,
    revision: record?.revision ?? null,
    right: headerActions,
    bar: h(PlanCommitBar, {
      mobile,
      state: planState,
      notice,
      noticeRole,
      stats: footerStats(draft, byPlugin),
      empty: draft.length === 0,
      blocked: noSession,
      undoable: canUndo(history),
      saving,
      onUndo: undo,
      onReset: reset,
      onConfirm: () => { void submit() }
    })
  })

  const registeredEntries = filtered.filter(entry => entry.source === 'registered')
  const autoEntries = filtered.filter(entry => entry.source === 'auto')
  const categoryGroups = groupCatalogByCategory(registeredEntries)

  const catalog = h(CatalogPanel, {
    query,
    onQuery: setQuery,
    registered: categoryGroups,
    auto: autoEntries,
    joined,
    preview,
    mobile,
    onRow: clickRow
  })

  const canvas = h(
    'div',
    {
      id: PLAN_CANVAS_ID,
      // 画布就是第三张卡片：不再套 16px 内缩，三栏顶边 / 底边落在同一条线上。
      style: { display: 'flex', minWidth: 0, minHeight: mobile ? 360 : 0, flex: 1 }
    },
    h(
      'div',
      {
        ref: canvasRef,
        style: { position: 'relative', display: 'flex', flex: 1 }
      },
      h(CanvasViewport, {
        blocks: draft.map((item, index) => ({ plugin: item.plugin, ...positions[index] })),
        selectedPlugin: selected,
        zoom,
        panX: 0,
        panY: 0,
        dragOver,
        onZoom: (next: number) => setZoom(next),
        onPan: () => {},
        onDrop: (plugin: string) => {
          if (!joined.has(plugin)) add(plugin)
        },
        onDragOverChange: (over: boolean) => setDragOver(over),
        onBackgroundClick: clearSelection
      },
      h(CanvasDots, { width: Math.max(canvasWidth, 800), height: dotsHeight, zoom }),
      ...draft.map((item, index) => {
        const entry = byPlugin.get(item.plugin)
        const pos = positions[index]
        if (entry === undefined || pos === undefined) return null
        return h(CanvasBlock, {
          key: item.plugin,
          entry,
          x: pos.x,
          y: pos.y,
          selected: selected === item.plugin,
          state: 'normal',
          instanceId: targetSummary(item.targets, targetOptions(entry)),
          // 「提示未生效」写后读回未接入（D-HINT-ECHO），不传 hintIneffective：恒不显示标记
          onSelect: (plugin: string) => { setSelected(plugin); setPreview(null) },
          onRemove: (plugin: string) => remove(plugin)
        })
      }),
      h(PlaceholderBlock, { ...slot, dragOver })
      ),
      h(CanvasNote, {}),
      mobile ? null : h(ZoomControls, {
        zoom,
        onZoom: (next: number) => setZoom(next),
        onFit: () => setZoom(1)
      })
    )
  )

  const inspectorEntry = selectedEntry ?? previewEntry
  const inspectorTargetOptions = targetOptions(inspectorEntry)
  const inspectorTargetInvalid = selectedDraft?.targets.some(target => !inspectorTargetOptions.some(option => option.value === target.id)) ?? false

  const inspector = h(
    'div',
    {
      id: PLAN_INSPECTOR_ID,
      style: {
        width: mobile ? undefined : METRICS.inspectorWidth,
        boxSizing: 'border-box',
        minHeight: 0,
        overflow: 'auto',
        // 桌面三栏都是卡片：目录栏与检查器都有完整 0.5px 描边 + 12px 圆角；
        // 移动端检查器贴在页尾，由外层容器的 borderTop 承担分隔，避免出现两条线。
        border: mobile ? 'none' : `${METRICS.stroke}px solid ${token.border}`,
        borderRadius: mobile ? 0 : 'var(--ws-radius-md)',
        background: token.surfacePanel
      }
    },
    h(Inspector, {
      entry: inspectorEntry,
      instanceOptions: inspectorTargetOptions,
      instanceId: selectedDraft?.targets[0]?.id ?? null,
      targets: selectedDraft?.targets,
      instanceInvalid: inspectorTargetInvalid,
      environmentUnreachable: false,
      hint: selectedDraft?.hint ?? '',
      fields: (selectedEntry ?? previewEntry)?.fields ?? [],
      fieldValues: selectedDraft?.fields ?? defaultFields((selectedEntry ?? previewEntry)?.fields),
      recordVisible: selectedDraft?.recordVisible ?? true,
      frozen: inspectorFrozen({ selected, preview }, saving),
      preview: preview !== null && selected === null,
      onInstanceChange: (id: string) => { if (selected !== null) update(selected, { targets: [{ id, children: [] }] }) },
      onTargetsChange: (next) => { if (selected !== null) update(selected, { targets: next }) },
      onHintChange: (next: string) => { if (selected !== null) update(selected, { hint: next.slice(0, HINT_LIMIT) }) },
      onFieldChange: (key: string, value: WorksetPlanFieldValue | undefined) => {
        if (selected === null) return
        const current = selectedDraft?.fields ?? {}
        const next = { ...current }
        if (value === undefined) delete next[key]
        else next[key] = value
        update(selected, { fields: next })
      },
      onRecordVisibleChange: (next: boolean) => { if (selected !== null) update(selected, { recordVisible: next }) }
    })
  )

  const body = noSession
    ? h('div', { style: { padding: 24, flex: 1 } },
        h(EmptyState, {
          tone: 'denied',
          icon: 'blocked',
          text: '没有选中会话',
          sub: '工作集按会话记录方案。先在左侧选择一个 DSH 对话，再配置并确认工作集。'
        }))
    : loading
      ? h('div', { style: { padding: 24, flex: 1 } }, h(Skeleton, { rows: 4, height: 44 }))
      : error !== null
        ? h('div', { style: { padding: 24, flex: 1 } },
            h(EmptyState, { tone: 'error', icon: 'warning', text: '取不到方案', sub: error }))
        : entries.length === 0
          ? h('div', { style: { padding: 24, flex: 1, display: 'flex', flexDirection: 'column', gap: 12 } },
              h(EmptyState, {
                icon: 'plugin-tool-search',
                text: '目录里还没有插件',
                sub: '宿主没有可用的工具，或者工具名不在已知前缀里。',
                action: h(Button, { variant: 'secondary', onClick: () => props.onViewChange?.('record'), children: '先看执行记录' })
              }))
          : h(
              'div',
              { style: planGridStyle(mobile, threeCol) },
              catalog,
              canvas,
              mobile ? null : inspector
            )

  const planReady = !loading && error === null && entries.length > 0
  const planSkipLinks = skipLinks(planReady, [
    { href: `#${PLAN_CANVAS_ID}`, label: '跳到画布' },
    { href: `#${PLAN_INSPECTOR_ID}`, label: '跳到检查器' }
  ])

  return h(WorksetRoot, { rootRef, panel: viewPanelProps(props.worksetView ?? 'plan') },
    ...planSkipLinks.map(link => h('a', skipLinkProps(link.href, link.label))),
    topbar,
    body,
    mobile
      ? h('div', { style: { padding: 16, borderTop: `${METRICS.stroke}px solid ${token.border}` } }, inspector)
      : null,
    templateMode !== 'closed'
      ? h(TemplateDialog, {
          mode: templateMode,
          list: templateList,
          loading: templateLoading,
          error: templateError,
          name: templateName,
          note: templateNote,
          draftCount: draft.length,
          applying: templateApplying,
          onClose: () => {
            setTemplateMode('closed')
            setTemplateApplying(null)
            setTemplateError(null)
          },
          onName: setTemplateName,
          onNote: setTemplateNote,
          onSave: () => { void saveCurrentTemplate() },
          onApply: applyTemplate,
          onDelete: template => { void removeTemplate(template) },
          onConfirmApply: confirmApplyTemplate,
        })
      : null
  )
}
