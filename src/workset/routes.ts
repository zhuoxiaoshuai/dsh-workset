/**
 * 页面读写的唯一入口：写操作走 JSON 路由（resource 只接受 GET/HEAD）。
 *
 * 路由：
 * - GET  /plugins/workset/catalog  已登记的选项提供方
 * - POST /plugins/workset/field-options  现查一个动态字段的选项树
 * - POST /plugins/workset/field-options/batch  批量现查多个动态字段的选项树；逐字段隔离失败，单字段错误写进 errors，不影响其它字段
 * - GET  /plugins/workset/state    某会话当前的方案（从日志重建）
 * - GET  /plugins/workset/rounds   轮次索引（记录页下拉）
 * - GET  /plugins/workset/round    某会话某一轮的步骤与调用（轻摘要）；带 since 只回传变化的步骤
 * - GET  /plugins/workset/call     一次调用的详情（按 seq 懒加载）
 * - GET  /plugins/workset/step     一个步骤的详情（按 turn + step 懒加载）
 * - GET  /plugins/workset/header   请求头摘要（只有字段名与字节数）
 * - GET  /plugins/workset/report   执行报告（单轮 Markdown + JSON，用户主动下载）
 * - POST /plugins/workset/confirm  确认方案：写一条 plugin 记录，修订号 +1
 * - POST /plugins/workset/retire   归档当前生效方案：写一条 retire 记录，提示词段与核对随即停用
 */
import type { Session, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import { registerAuthorizedJsonRoute, RouteError } from 'dsh-plugin-kit/host'
import { buildCallDetail, type PresentationDefinition, type WorksetCallDetail } from './call-detail.ts'
import { defaultsOf, LOCAL_ENV, type EnvOfferService, type EnvPolicyStore } from './env-offer.ts'
import { buildStepDetail, type WorksetStepDetail } from './step-detail.ts'
import { buildWorksetReport, type WorksetReport } from './report.ts'
import { byScope, discoverGroups, mergeCatalog, type DeclaredCatalog } from './discover.ts'
import type { WorksetEntries, WorksetEntryDeclaration } from './entries.ts'
import { resolveFieldOptions, validateFieldValues, type WorksetFieldDeclaration, type WorksetFieldOption } from './entries.ts'
import { summarizeHeader, type HeaderSummary } from './header.ts'
import type { PlanStore, RetireResult } from './plan-store.ts'
import type { TemplateList, TemplateStore } from './template-store.ts'
import { attachDeclarations, deriveRound, latestTurn, listRounds, sliceRound, type RoundIndexEntry, type RoundView, type ToolDeclaration } from './round.ts'
import { isSamePlan, normalizeHint, parseConfirmInput, parseEnvironment, type WorksetConfirmInput, type WorksetEnvironment, type WorksetPlanData, type WorksetPlanFieldValue } from './types.ts'

interface RouteDeps {
  readonly store: PlanStore
  readonly entries: WorksetEntries
  readonly sessions: SessionStore
  readonly templates: TemplateStore
  /** 工具声明查找：找不到就空态，不阻断派生。 */
  readonly declarationOf: (toolName: string) => ToolDeclaration | undefined
  /** 附件图片的宿主可读路径；宿主没有 attachment 服务时保持缺省，不伪造缩略图。 */
  readonly imagePathOf?: (ref: unknown) => string | undefined
  /** 当前注册表的呈现规则；只作建议，不作为历史证据。 */
  readonly toolOf: (toolName: string) => PresentationDefinition | undefined
  /** 已注册的工具名，用于目录自动发现。 */
  readonly toolNames: () => readonly string[]
  readonly scopedToolNames?: (id: SessionId) => ReadonlySet<string> | undefined
  /** 环境按需确认：pre-execute 挂起 gate 与 watcher 表；缺省时相关路由降级为空。 */
  readonly envOffer?: EnvOfferService
  /** 环境确认频控记录（跳过/已提示）；手工输入/确认动作会写入会话日志。 */
  readonly envPolicy?: EnvPolicyStore
}

interface Confirmed {
  readonly sessionId: string
  readonly session: Session
  readonly input: WorksetConfirmInput
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 确认时按当前注册 schema 校验业务参数；未知键丢弃，校验失败整单不落。 */
function validatePlanFields(entries: WorksetEntries, input: WorksetConfirmInput): WorksetConfirmInput {
  const normalized = input.entries.map(entry => {
    const { values, issues } = validateFieldValues(
      entries.fieldsOf(entry.plugin),
      entry.fields,
      field => entries.optionsSnapshot(entry.plugin, field.key),
    )
    if (issues.length > 0) {
      throw new RouteError(400, issues[0]!.code, issues.map(issue => issue.message).join('；'))
    }
    const hasValues = Object.keys(values).length > 0
    if (!hasValues) {
      const rest = { ...entry }
      delete rest.fields
      return rest
    }
    return { ...entry, fields: values }
  })
  return { ...input, entries: normalized }
}

/** 确认动作本身：修订号来自日志，工具集合缺省时从已登记入口派生；同方案短路，不重复落记录。 */
export function confirmPlan(
  deps: { readonly store: Pick<PlanStore, 'nextRevision' | 'write' | 'read'>; readonly entries: WorksetEntries },
  session: Session,
  input: WorksetConfirmInput,
): WorksetPlanData {
  const checked = validatePlanFields(deps.entries, input)
  const derivedTools = deps.entries.toolsFor(checked.entries.map(entry => entry.plugin))
  const injectedTools = checked.injectedTools.length > 0 ? checked.injectedTools : derivedTools
  const existing = deps.store.read(String(session.id))
  if (existing !== undefined && isSamePlan(existing, {
    environment: checked.environment,
    entries: checked.entries,
    injectedTools,
    ...(checked.scope === undefined ? {} : { scope: checked.scope }),
  })) {
    return existing
  }
  const plan: WorksetPlanData = {
    revision: deps.store.nextRevision(String(session.id)),
    environment: checked.environment,
    injectedTools,
    entries: checked.entries,
    ...(checked.scope === undefined ? {} : { scope: checked.scope }),
  }
  deps.store.write(session, plan)
  return plan
}

function sessionById(sessions: SessionStore, sessionId: unknown): Session {
  if (typeof sessionId !== 'string' || !sessionId.trim()) throw new RouteError(400, 'session-id-required', '缺少 sessionId。')
  const session = sessions.get(sessionId.trim() as SessionId)
  if (session === undefined) throw new RouteError(404, 'session-not-found', '该会话不在本进程中，无法读写工作集方案。')
  return session
}

/** 手工输入只接受 JSON 标量/字符串数组，避免把嵌套对象写进方案记录。 */
function manualFieldsOf(value: unknown): Record<string, WorksetPlanFieldValue> | undefined {
  if (!isObject(value)) return undefined
  const fields: Record<string, WorksetPlanFieldValue> = {}
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'string' || typeof raw === 'boolean' || (typeof raw === 'number' && Number.isFinite(raw))) {
      fields[key] = raw
    } else if (Array.isArray(raw) && raw.every(item => typeof item === 'string')) {
      fields[key] = [...raw]
    }
  }
  return Object.keys(fields).length > 0 ? fields : undefined
}

const ENV_OFFER_ACTIONS = new Set(['continue', 'skip', 'jump', 'manual'])

export function registerWorksetRoutes(ctx: unknown, deps: RouteDeps): void {
  registerAuthorizedJsonRoute<Record<string, unknown>, { entries: readonly DeclaredCatalog[] }>(ctx, {
    path: '/plugins/workset/catalog',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: () => ({
      entries: mergeCatalog(deps.entries.list(), discoverGroups(deps.toolNames()))
    }),
    handle: ({ authorized }) => ({ entries: authorized.entries }),
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, {
    plugin: string
    field: WorksetFieldDeclaration
    context: { plugin: string; field: string }
  }>(ctx, {
    path: '/plugins/workset/field-options',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => {
      const plugin = typeof body.plugin === 'string' ? body.plugin.trim() : ''
      const key = typeof body.field === 'string' ? body.field.trim() : ''
      if (plugin.length === 0 || key.length === 0) throw new RouteError(400, 'invalid-input', '缺少 plugin 或 field。')
      const declaration = deps.entries.declarationOf(plugin)
      if (declaration === undefined) throw new RouteError(404, 'PLUGIN_UNKNOWN', '该插件没有注册工作集声明。')
      const field = declaration.fields?.find(item => item.key === key)
      if (field === undefined) throw new RouteError(404, 'FIELD_UNKNOWN', '该插件没有这个字段。')
      if (typeof field.options !== 'function') throw new RouteError(400, 'FIELD_STATIC', '该字段的选项是静态声明的。')
      return { plugin, field, context: { plugin, field: key } }
    },
    handle: async ({ authorized }) => {
      try {
        const options = await resolveFieldOptions(authorized.field, { context: authorized.context })
        deps.entries.rememberOptions(authorized.plugin, authorized.field.key, options)
        return { options }
      } catch (error) {
        throw new RouteError(502, 'OPTIONS_UNAVAILABLE', error instanceof Error ? error.message : '读取选项失败。')
      }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, {
    plugin: string
    declaration: WorksetEntryDeclaration
    fields: readonly string[]
  }>(ctx, {
    path: '/plugins/workset/field-options/batch',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => {
      const plugin = typeof body.plugin === 'string' ? body.plugin.trim() : ''
      const rawFields = body.fields
      if (plugin.length === 0 || !Array.isArray(rawFields) || rawFields.length === 0
        || rawFields.some(item => typeof item !== 'string' || !item.trim())) {
        throw new RouteError(400, 'invalid-input', '缺少 plugin 或 fields。')
      }
      const fields = [...new Set(rawFields.map(item => (item as string).trim()))]
      if (fields.length > 20) throw new RouteError(400, 'invalid-input', '缺少 plugin 或 fields。')
      const declaration = deps.entries.declarationOf(plugin)
      if (declaration === undefined) throw new RouteError(404, 'PLUGIN_UNKNOWN', '该插件没有注册工作集声明。')
      return { plugin, declaration, fields }
    },
    handle: async ({ authorized }) => {
      type BatchFieldOutcome =
        | { key: string; options: WorksetFieldOption[] }
        | { key: string; error: string }
      const results = await Promise.all(authorized.fields.map(async (key): Promise<BatchFieldOutcome> => {
        const field = authorized.declaration.fields?.find(item => item.key === key)
        if (field === undefined) return { key, error: '该插件没有这个字段。' }
        if (typeof field.options !== 'function') return { key, error: '该字段的选项是静态声明的。' }
        const context = { plugin: authorized.plugin, field: key }
        try {
          const options = await resolveFieldOptions(field, { context })
          deps.entries.rememberOptions(authorized.plugin, key, options)
          return { key, options: [...options] }
        } catch (error) {
          return { key, error: error instanceof Error ? error.message : '读取选项失败。' }
        }
      }))
      const options: Record<string, WorksetFieldOption[]> = {}
      const errors: Record<string, string> = {}
      for (const result of results) {
        if ('options' in result) options[result.key] = result.options
        else errors[result.key] = result.error
      }
      return { options, errors }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session }>(ctx, {
    path: '/plugins/workset/state',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => ({ session: sessionById(deps.sessions, url.searchParams.get('sessionId')) }),
    handle: ({ authorized }) => ({
      plan: deps.store.read(String(authorized.session.id)) ?? null,
      entries: byScope(
        mergeCatalog(deps.entries.list(), discoverGroups(deps.toolNames())),
        deps.scopedToolNames?.(authorized.session.id),
      ),
    }),
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session }>(ctx, {
    path: '/plugins/workset/environments',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => ({ session: sessionById(deps.sessions, url.searchParams.get('sessionId')) }),
    handle: ({ authorized }) => deps.envOffer?.environments(String(authorized.session.id)) ?? {
      current: LOCAL_ENV,
      options: [LOCAL_ENV],
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; wait: number }>(ctx, {
    path: '/plugins/workset/env-offer',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => {
      const session = sessionById(deps.sessions, url.searchParams.get('sessionId'))
      const rawWait = url.searchParams.get('wait')
      const wait = rawWait === null || rawWait.trim() === '' ? 0 : Number(rawWait)
      if (!Number.isFinite(wait) || wait < 0) throw new RouteError(400, 'invalid-wait', 'wait 必须是非负毫秒数。')
      return { session, wait }
    },
    handle: async ({ authorized }) => ({
      offer: deps.envOffer === undefined
        ? null
        : await deps.envOffer.watch(String(authorized.session.id), authorized.wait),
    }),
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, {
    session: Session
    offerId: string
    action: 'continue' | 'skip' | 'jump' | 'manual'
    environment?: WorksetEnvironment
    fields?: Record<string, WorksetPlanFieldValue>
    hint?: string
  }>(ctx, {
    path: '/plugins/workset/env-offer/decision',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => {
      if (deps.envOffer === undefined) throw new RouteError(503, 'offer-unavailable', '环境确认服务不可用。')
      const session = sessionById(deps.sessions, typeof body.sessionId === 'string' ? body.sessionId : undefined)
      const offerId = typeof body.offerId === 'string' ? body.offerId.trim() : ''
      const action = typeof body.action === 'string' ? body.action : ''
      if (offerId === '' || !ENV_OFFER_ACTIONS.has(action)) {
        throw new RouteError(400, 'invalid-input', '缺少 offerId 或 action。')
      }
      const current = deps.envOffer.snapshot(String(session.id))
      if (current === undefined || current.id !== offerId) {
        throw new RouteError(409, 'OFFER_STALE', '该环境确认已处理或已超时。')
      }
      let environment: WorksetEnvironment | undefined
      if (body.environment !== undefined) {
        const parsed = parseEnvironment(body.environment)
        if (parsed === undefined) throw new RouteError(400, 'invalid-environment', '环境格式无效。')
        if (!current.hosts.some(host => host.id === parsed.id)) {
          throw new RouteError(400, 'invalid-environment', '所选环境不在本会话可用环境中。')
        }
        environment = parsed
      }
      return {
        session,
        offerId,
        action: action as 'continue' | 'skip' | 'jump' | 'manual',
        ...(environment === undefined ? {} : { environment }),
        ...(body.fields === undefined ? {} : { fields: manualFieldsOf(body.fields) }),
        ...(typeof body.hint === 'string' ? { hint: body.hint } : {}),
      }
    },
    handle: ({ authorized }): { status: string; plan?: WorksetPlanData } => {
      const sessionId = String(authorized.session.id)
      const service = deps.envOffer!
      if (authorized.action === 'jump') {
        service.engage(sessionId)
        return { status: 'pending' }
      }
      if (authorized.action === 'skip') {
        if (deps.envPolicy === undefined) throw new RouteError(503, 'policy-unavailable', '工作集环境记录不可用。')
        deps.envPolicy.markSkipped(authorized.session)
        service.settle(sessionId, authorized.offerId)
        return { status: 'skipped' }
      }
      const view = service.snapshot(sessionId)
      if (view === undefined || view.id !== authorized.offerId) {
        throw new RouteError(409, 'OFFER_STALE', '该环境确认已处理或已超时。')
      }
      const environment = authorized.environment ?? view.environment
      if (authorized.action === 'continue') {
        const defaults = defaultsOf(view.fields)
        const entries = view.plugin === null
          ? []
          : [{ plugin: view.plugin, ...(defaults === undefined ? {} : { fields: defaults }) }]
        const plan = confirmPlan(deps, authorized.session, { environment, entries, injectedTools: [] })
        service.settle(sessionId, authorized.offerId)
        return { status: 'confirmed', plan }
      }
      if (view.plugin === null) throw new RouteError(400, 'PLUGIN_UNKNOWN', '这次调用没有可归属的插件，请点「去设置」。')
      const hint = normalizeHint(authorized.hint)
      const entry = {
        plugin: view.plugin,
        ...(hint === undefined ? {} : { hint }),
        ...(authorized.fields === undefined ? {} : { fields: authorized.fields }),
      }
      const plan = confirmPlan(deps, authorized.session, { environment, entries: [entry], injectedTools: [] })
      service.settle(sessionId, authorized.offerId)
      return { status: 'confirmed', plan }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; turn: number | null; since: number | null }>(ctx, {
    path: '/plugins/workset/round',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => {
      const session = sessionById(deps.sessions, url.searchParams.get('sessionId'))
      const raw = url.searchParams.get('turn')
      const turn = raw === null || raw.trim() === '' ? null : Number(raw)
      if (turn !== null && !Number.isInteger(turn)) throw new RouteError(400, 'invalid-turn', 'turn 必须是整数轮次号。')
      const rawSince = url.searchParams.get('since')
      const since = rawSince === null || rawSince.trim() === '' ? null : Number(rawSince)
      if (since !== null && (!Number.isInteger(since) || since < 0)) {
        throw new RouteError(400, 'invalid-since', 'since 必须是非负整数事件序号。')
      }
      return { session, turn, since }
    },
    handle: ({ authorized }): {
      round: RoundView
      latestTurn: number | null
      plan: WorksetPlanData | null
      delta?: { readonly since: number; readonly replaced: readonly number[] }
    } => {
      const events = authorized.session.snapshotEvents()
      const derived = deriveRound(events, authorized.turn)
      const round = attachDeclarations(derived, deps.declarationOf, events)
      const plan = deps.store.read(String(authorized.session.id)) ?? null
      const latest = latestTurn(events)
      if (authorized.since === null) return { round, latestTurn: latest, plan }
      // 增量：只回传 since 之后有变化的步骤；页面按 replaced 原地替换，其余步骤保持不动。
      const sliced = sliceRound(round, authorized.since)
      return { round: sliced.round, latestTurn: latest, plan, delta: { since: authorized.since, replaced: sliced.replaced } }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; seq: number }>(ctx, {
    path: '/plugins/workset/call',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => {
      const session = sessionById(deps.sessions, url.searchParams.get('sessionId'))
      const raw = url.searchParams.get('seq')
      const seq = raw === null || raw.trim() === '' ? Number.NaN : Number(raw)
      if (!Number.isInteger(seq) || seq < 0) throw new RouteError(400, 'invalid-seq', 'seq 必须是非负整数事件序号。')
      return { session, seq }
    },
    handle: ({ authorized }): { detail: WorksetCallDetail } => {
      const detail = buildCallDetail(authorized.session, authorized.seq, deps.entries, deps.toolOf, undefined, deps.imagePathOf)
      if (detail === undefined) throw new RouteError(404, 'call-not-found', '该 seq 不是一次工具调用。')
      return { detail }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; turn: number; step: number }>(ctx, {
    path: '/plugins/workset/step',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => {
      const session = sessionById(deps.sessions, url.searchParams.get('sessionId'))
      const turn = Number(url.searchParams.get('turn'))
      const step = Number(url.searchParams.get('step'))
      if (!Number.isInteger(turn) || turn < 0) throw new RouteError(400, 'invalid-turn', 'turn 必须是非负整数。')
      if (!Number.isInteger(step) || step < 0) throw new RouteError(400, 'invalid-step', 'step 必须是非负整数。')
      return { session, turn, step }
    },
    handle: ({ authorized }): { detail: WorksetStepDetail } => {
      const detail = buildStepDetail(authorized.session, authorized.turn, authorized.step, deps.entries, deps.toolOf)
      if (detail === undefined) throw new RouteError(404, 'step-not-found', '该轮次没有这个步骤。')
      return { detail }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session }>(ctx, {
    path: '/plugins/workset/rounds',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => ({ session: sessionById(deps.sessions, url.searchParams.get('sessionId')) }),
    handle: ({ authorized }): { turns: readonly RoundIndexEntry[] } => ({
      turns: listRounds(authorized.session.snapshotEvents())
    }),
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session }>(ctx, {
    path: '/plugins/workset/templates',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => ({ session: sessionById(deps.sessions, url.searchParams.get('sessionId')) }),
    handle: ({ authorized }): TemplateList => deps.templates.list(authorized.session),
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; body: Record<string, unknown> }>(ctx, {
    path: '/plugins/workset/templates/create',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => ({
      session: sessionById(deps.sessions, typeof body.sessionId === 'string' ? body.sessionId : undefined),
      body,
    }),
    handle: ({ authorized }): TemplateList => {
      try {
        return deps.templates.save(authorized.session, {
          name: authorized.body.name,
          note: authorized.body.note,
          snapshot: authorized.body.snapshot,
        })
      } catch (error) {
        throw new RouteError(400, 'template-invalid', error instanceof Error ? error.message : '模板格式无效。')
      }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; body: Record<string, unknown> }>(ctx, {
    path: '/plugins/workset/templates/update',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => ({
      session: sessionById(deps.sessions, typeof body.sessionId === 'string' ? body.sessionId : undefined),
      body,
    }),
    handle: ({ authorized }): TemplateList => {
      try {
        return deps.templates.update(authorized.session, {
          id: authorized.body.id,
          name: authorized.body.name,
          note: authorized.body.note,
          snapshot: authorized.body.snapshot,
        })
      } catch (error) {
        throw new RouteError(400, 'template-invalid', error instanceof Error ? error.message : '模板格式无效。')
      }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; body: Record<string, unknown> }>(ctx, {
    path: '/plugins/workset/templates/import',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => ({
      session: sessionById(deps.sessions, typeof body.sessionId === 'string' ? body.sessionId : undefined),
      body,
    }),
    handle: ({ authorized }) => {
      try {
        return deps.templates.importTemplates(authorized.session, { templates: authorized.body.templates })
      } catch (error) {
        throw new RouteError(400, 'template-invalid', error instanceof Error ? error.message : '模板格式无效。')
      }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; body: Record<string, unknown> }>(ctx, {
    path: '/plugins/workset/templates/delete',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => ({
      session: sessionById(deps.sessions, typeof body.sessionId === 'string' ? body.sessionId : undefined),
      body,
    }),
    handle: ({ authorized }): TemplateList => {
      try {
        return deps.templates.remove(authorized.session, authorized.body.id)
      } catch (error) {
        throw new RouteError(400, 'template-invalid', error instanceof Error ? error.message : '模板格式无效。')
      }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; seq: number | null }>(ctx, {
    path: '/plugins/workset/header',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => {
      const session = sessionById(deps.sessions, url.searchParams.get('sessionId'))
      const raw = url.searchParams.get('seq')
      const seq = raw === null || raw.trim() === '' ? null : Number(raw)
      if (seq !== null && !Number.isInteger(seq)) throw new RouteError(400, 'invalid-seq', 'seq 必须是整数事件序号。')
      return { session, seq }
    },
    handle: ({ authorized }): { header: HeaderSummary } => ({
      header: summarizeHeader(authorized.session.snapshotEvents(), authorized.seq)
    }),
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, Confirmed>(ctx, {
    path: '/plugins/workset/confirm',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => {
      const input = parseConfirmInput(body)
      if (input === undefined) throw new RouteError(400, 'invalid-plan', '方案结构无效：需要 environment、entries，可选 injectedTools。')
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      return { sessionId, session: sessionById(deps.sessions, sessionId), input }
    },
    handle: ({ authorized }): { plan: WorksetPlanData } => {
      const plan = confirmPlan(deps, authorized.session, authorized.input)
      // 用户在预设页保存方案时，若这次保存是在回应挂起的环境确认，立刻放行该调用。
      deps.envOffer?.settle(authorized.sessionId)
      return { plan }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; turn: number | null }>(ctx, {
    path: '/plugins/workset/report',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => {
      const session = sessionById(deps.sessions, url.searchParams.get('sessionId'))
      const raw = url.searchParams.get('turn')
      const turn = raw === null || raw.trim() === '' ? null : Number(raw)
      if (turn !== null && (!Number.isInteger(turn) || turn < 0)) {
        throw new RouteError(400, 'invalid-turn', 'turn 必须是非负整数轮次号。')
      }
      return { session, turn }
    },
    handle: ({ authorized }): { report: WorksetReport } => {
      const report = buildWorksetReport(
        authorized.session,
        deps.entries,
        authorized.turn === null ? {} : { turn: authorized.turn },
      )
      if (report === undefined) throw new RouteError(404, 'round-not-found', '还没有可导出的执行记录。')
      return { report }
    },
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session }>(ctx, {
    path: '/plugins/workset/retire',
    methods: ['POST'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ body }) => ({
      session: sessionById(deps.sessions, typeof body.sessionId === 'string' ? body.sessionId : undefined),
    }),
    handle: ({ authorized }): RetireResult => deps.store.retire(authorized.session),
  })
}
