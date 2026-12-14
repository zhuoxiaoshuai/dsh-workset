/**
 * 预设页：把目录里的插件拖成一张画布，配实例/只读/决策提示，确认成方案。
 *
 * 数据：目录来自 `GET /plugins/workset/catalog`（正式注册优先，其次自动发现）；
 * 已确认部分来自 `GET /plugins/workset/state`；写入只走 `POST /plugins/workset/confirm`。
 * 方案状态（draft / confirmed / revising）由 dirty 推导，不由用户切换。
 */
import { createElement as h, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { PluginPageContext } from 'dsh-plugin-kit/client'
import { WorksetTabs, type WorksetView } from './view-tabs.ts'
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
import { skipLinkProps, skipLinks } from './ui/primitives.ts'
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

/** 按画布可见宽度自动换行：列数随宽度变，坐标只在本地算、不落盘。 */
function layout(count: number, canvasWidth: number): { x: number; y: number }[] {
  const usable = Math.max(METRICS.blockWidth, canvasWidth - CANVAS_PAD * 2)
  const perRow = Math.max(1, Math.floor((usable + BLOCK_GAP_X) / (METRICS.blockWidth + BLOCK_GAP_X)))
  const width = perRow * METRICS.blockWidth + (perRow - 1) * BLOCK_GAP_X
  const startX = CANVAS_PAD + Math.max(0, (usable - width) / 2)
  return Array.from({ length: count }, (_, index) => ({
    x: Math.round(startX + (index % perRow) * (METRICS.blockWidth + BLOCK_GAP_X)),
    y: CANVAS_PAD + Math.floor(index / perRow) * (METRICS.blockHeight + BLOCK_GAP_Y)
  }))
}

/** 预设页栅格：≥1200 三栏固定像素，720–1199 两栏；栏间距 20px，主体节奏 24px。<720 分支不动。 */
export function planGridStyle(mobile: boolean, threeCol: boolean): CSSProperties {
  if (mobile) {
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
    padding: `0 ${METRICS.gutter}px ${METRICS.gutter}px`,
    flex: 1,
    minHeight: 0
  }
}

/** 占位块恒留一个：空草稿在 24,24；非空时排在末块下方一格（x=24）。坐标不落盘。 */
export function placeholderPosition(count: number, positions: readonly { x: number; y: number }[]): { x: number; y: number } {
  if (count === 0) return { x: 24, y: 24 }
  const last = positions[positions.length - 1]
  if (last === undefined) return { x: 24, y: 24 }
  return { x: 24, y: last.y + METRICS.blockHeight + BLOCK_GAP_Y }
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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [entries, setEntries] = useState<readonly CatalogEntry[]>([])
  const [record, setRecord] = useState<PlanPayload['plan']>(null)
  const [draft, setDraft] = useState<DraftEntry[]>([])
  // 画布选中（可编辑）与目录预览（只读）是两条独立状态，互不复用语义
  const [selected, setSelected] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [zoom, setZoom] = useState(1)
  const [dragOver, setDragOver] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [noticeRole, setNoticeRole] = useState<'status' | 'alert'>('status')
  const [width, setWidth] = useState<number>(() => (typeof window === 'undefined' ? 1280 : window.innerWidth))
  const [history, setHistory] = useState<DraftEntry[][]>([])
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const [canvasWidth, setCanvasWidth] = useState(0)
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
    const observer = new ResizeObserver(records => {
      const box = records[0]
      if (box !== undefined) setCanvasWidth(box.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [loading])

  useEffect(() => {
    const onResize = (): void => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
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
  }, [sessionId])

  const committed = useMemo(() => draftFromPlan(record), [record])
  const planState: PlanState = derivePlanState(record, draft, committed)
  const mobile = width < 720
  const threeCol = width >= 1200

  const byPlugin = useMemo(() => new Map(entries.map(entry => [entry.plugin, entry])), [entries])
  const joined = useMemo(() => new Set(draft.map(item => item.plugin)), [draft])
  const selectedEntry = selected === null ? null : (byPlugin.get(selected) ?? null)
  const selectedDraft = selected === null ? null : (draft.find(item => item.plugin === selected) ?? null)
  const previewEntry = preview === null ? null : (byPlugin.get(preview) ?? null)

  const positions = useMemo(() => layout(draft.length, canvasWidth > 0 ? canvasWidth : 800), [draft.length, canvasWidth])
  const dotsHeight = positions.length === 0
    ? 400
    : (positions[positions.length - 1]?.y ?? 0) + METRICS.blockHeight + 48

  const filtered = entries.filter(entry => {
    if (query.trim() === '') return true
    const needle = query.trim().toLowerCase()
    return entry.displayName.toLowerCase().includes(needle)
      || entry.plugin.toLowerCase().includes(needle)
      || entry.tools.some(tool => tool.toLowerCase().includes(needle))
  })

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

  const revChip = record === null
    ? null
    : h('span', {
        style: {
          padding: '2px 8px',
          borderRadius: token.radiusSm,
          border: `${METRICS.stroke}px solid ${token.border}`,
          fontFamily: "'SFMono-Regular', ui-monospace, monospace",
          fontSize: 11,
          color: token.textSecondary
        }
      }, `rev ${record.revision}`)

  const topbar = h(
    'header',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: mobile ? METRICS.topbarHeightMobile : METRICS.topbarHeight,
        padding: mobile ? '0 16px' : '0 24px',
        flex: 'none',
        borderBottom: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    h(Text, { size: 15, weight: 500 }, '工作集'),
    h(WorksetTabs, { value: 'plan', width: mobile ? 160 : 200, onChange: next => props.onViewChange?.(next) }),
    mobile ? null : revChip,
    h('span', { style: { flex: 1 } }),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
      h(Button, { variant: 'text', onClick: () => { void openTemplates() }, children: '模板' }),
      h(Button, { variant: 'text', onClick: openSaveTemplate, children: '保存模板' })),
    h('span', { style: { width: mobile ? 140 : 240 } },
      h(Select, {
        label: '目标环境',
        placeholder: '选择环境',
        value: ENV.id,
        width: '100%',
        disabled: true,
        options: [{ value: ENV.id, label: ENV.displayName, sub: '宿主只提供本机环境' }],
        onChange: () => {}
      })
    )
  )

  const registeredEntries = filtered.filter(entry => entry.source === 'registered')
  const autoEntries = filtered.filter(entry => entry.source === 'auto')
  const categoryGroups = groupCatalogByCategory(registeredEntries)

  const catalog = h(CatalogPanel, {
    query,
    onQuery: setQuery,
    registered: categoryGroups,
    registeredCount: registeredEntries.length,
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
      style: { display: 'flex', minWidth: 0, minHeight: mobile ? 360 : 0, flex: 1, padding: mobile ? 0 : 16 }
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
      h(PlaceholderBlock, { ...placeholderPosition(draft.length, positions), dragOver })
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
        borderRadius: mobile ? 0 : 'var(--ws-radius-lg)',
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

  const footer = h(
    'footer',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: mobile ? METRICS.footerHeightMobile : METRICS.footerHeight,
        padding: '0 16px',
        flex: 'none',
        borderTop: `${METRICS.stroke}px solid ${token.border}`
      }
    },
    h('span', { role: noticeRole, 'aria-live': noticeRole === 'alert' ? 'assertive' : 'polite' },
      h(Text, { size: 12, tone: 'secondary' },
        notice ?? (planState === 'confirmed' ? '已确认 · 工具描述与提示已生效' : footerStats(draft, byPlugin)))),
    h('span', { style: { flex: 1 } }),
    h(Button, { variant: 'text', onClick: () => props.onViewChange?.('record'), children: '查看执行记录' }),
    h(Button, { variant: 'text', onClick: undo, disabled: canUndo(history), children: '撤销' }),
    planState === 'revising' ? h(Button, { variant: 'text', onClick: reset, children: '放弃修订' }) : null,
    h(Button, {
      variant: 'primary',
      loading: saving,
      disabled: draft.length === 0,
      onClick: () => { void submit() },
      children: planState === 'confirmed' ? '已确认' : planState === 'revising' ? '保存修订' : '确认并开始'
    })
  )

  const body = loading
    ? h('div', { style: { padding: 24, flex: 1 } }, h(Skeleton, { rows: 4, height: 44 }))
    : error !== null
      ? h('div', { style: { padding: 24, flex: 1 } },
          h(EmptyState, { icon: 'warning', text: '取不到方案', sub: error }))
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

  return h(WorksetRoot, {},
    ...planSkipLinks.map(link => h('a', skipLinkProps(link.href, link.label))),
    topbar,
    body,
    mobile
      ? h('div', { style: { padding: 16, borderTop: `${METRICS.stroke}px solid ${token.border}` } }, inspector)
      : null,
    footer,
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
