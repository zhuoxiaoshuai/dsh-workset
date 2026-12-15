/**
 * 页面读写的唯一入口：写操作走 JSON 路由（resource 只接受 GET/HEAD）。
 *
 * 路由：
 * - GET  /plugins/workset/catalog  已登记的选项提供方
 * - GET  /plugins/workset/state    某会话当前的方案（从日志重建）
 * - GET  /plugins/workset/rounds   轮次索引（记录页下拉）
 * - GET  /plugins/workset/round    某会话某一轮的步骤与调用（轻摘要）
 * - GET  /plugins/workset/call     一次调用的详情（按 seq 懒加载）
 * - GET  /plugins/workset/step     一个步骤的详情（按 turn + step 懒加载）
 * - GET  /plugins/workset/header   请求头摘要（只有字段名与字节数）
 * - POST /plugins/workset/confirm  确认方案：写一条 plugin 记录，修订号 +1
 */
import type { Session, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import { registerAuthorizedJsonRoute, RouteError } from 'dsh-plugin-kit/host'
import { buildCallDetail, type PresentationDefinition, type WorksetCallDetail } from './call-detail.ts'
import { buildStepDetail, type WorksetStepDetail } from './step-detail.ts'
import { discoverGroups, mergeCatalog, type DeclaredCatalog } from './discover.ts'
import type { WorksetEntries, WorksetEntryDeclaration } from './entries.ts'
import { instancesOf, validateFieldValues } from './entries.ts'
import { summarizeHeader, type HeaderSummary } from './header.ts'
import type { PlanStore } from './plan-store.ts'
import { isTemplateNotFound, type TemplateList, type TemplateStore } from './template-store.ts'
import { attachDeclarations, deriveRound, latestTurn, listRounds, type RoundIndexEntry, type RoundView, type ToolDeclaration } from './round.ts'
import { isSamePlan, parseConfirmInput, type WorksetConfirmInput, type WorksetPlanData } from './types.ts'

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
}

interface Confirmed {
  readonly sessionId: string
  readonly session: Session
  readonly input: WorksetConfirmInput
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 模板写操作的回包口径：id 不存在回 404，格式/取值问题回 400。 */
function templateRouteError(error: unknown): RouteError {
  const message = error instanceof Error ? error.message : '模板格式无效。'
  return isTemplateNotFound(error) ? new RouteError(404, 'template-not-found', message) : new RouteError(400, 'template-invalid', message)
}

/** 确认时按当前注册 schema 校验业务参数；未知键丢弃，校验失败整单不落。 */
function validatePlanFields(entries: WorksetEntries, input: WorksetConfirmInput): WorksetConfirmInput {
  const normalized = input.entries.map(entry => {
    const { values, issues } = validateFieldValues(entries.fieldsOf(entry.plugin), entry.fields)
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

/**
 * 确认时按当前注册的实例清单核对目标与子库。
 * 只核对“插件确实声明了 instances”的条目；自动发现项没有目标清单，不在这里拦。
 */
function validatePlanTargets(entries: WorksetEntries, input: WorksetConfirmInput): WorksetConfirmInput {
  const normalized = input.entries.map(entry => {
    const declaration = entries.declarationOf(entry.plugin)
    if (declaration?.instances === undefined) return entry
    const targets = entry.instances ?? (entry.instance === undefined ? [] : [entry.instance])
    // 声明了目标清单的插件必须在确认时就选好目标：实例层只有“已选目标之间不许跨”，
    // 没有目标就没有任何可核对的范围，等于任意连接都能跑（WS-03）。
    const available = instancesOf(declaration)
    if (targets.length === 0) {
      throw new RouteError(400, 'target-invalid', available.length === 0
        ? `「${entry.plugin}」需要选择目标，但当前没有可用目标：请先添加目标，或从画布移除该插件后再确认。`
        : `「${entry.plugin}」需要选择目标：请回到预设页为该插件选一个目标后再确认。`)
    }
    for (const target of targets) {
      const match = available.find(item => item.id === target.id)
      if (match === undefined) {
        throw new RouteError(400, 'INSTANCE_UNKNOWN', `「${entry.plugin}」的当前目标清单里没有「${target.id}」，请回到预设页重选。`)
      }
      if (target.children === undefined || target.children.length === 0) continue
      const children = match.children ?? []
      const invalid = target.children.find(child => !children.some(item => item.id === child))
      if (invalid !== undefined) {
        throw new RouteError(400, 'PARAM_MISMATCH', `目标「${target.id}」下没有库「${invalid}」，请回到预设页重选数据库。`)
      }
    }
    return entry
  })
  return { ...input, entries: normalized }
}

/** 确认动作本身：修订号来自日志，工具集合缺省时从已登记入口派生；同方案短路，不重复落记录。 */
export function confirmPlan(
  deps: { readonly store: Pick<PlanStore, 'nextRevision' | 'write' | 'read'>; readonly entries: WorksetEntries },
  session: Session,
  input: WorksetConfirmInput,
): WorksetPlanData {
  const checked = validatePlanTargets(deps.entries, validatePlanFields(deps.entries, input))
  const derivedTools = deps.entries.toolsFor(checked.entries.map(entry => entry.plugin))
  const injectedTools = checked.injectedTools.length > 0 ? checked.injectedTools : derivedTools
  const existing = deps.store.read(String(session.id))
  if (existing !== undefined && isSamePlan(existing, {
    environment: checked.environment,
    entries: checked.entries,
    injectedTools
  })) {
    return existing
  }
  const plan: WorksetPlanData = {
    revision: deps.store.nextRevision(String(session.id)),
    environment: checked.environment,
    injectedTools,
    entries: checked.entries,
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

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session }>(ctx, {
    path: '/plugins/workset/state',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => ({ session: sessionById(deps.sessions, url.searchParams.get('sessionId')) }),
    handle: ({ authorized }) => ({
      plan: deps.store.read(String(authorized.session.id)) ?? null,
      entries: mergeCatalog(deps.entries.list(), discoverGroups(deps.toolNames())),
    }),
  })

  registerAuthorizedJsonRoute<Record<string, unknown>, { session: Session; turn: number | null }>(ctx, {
    path: '/plugins/workset/round',
    methods: ['GET'],
    auth: 'required',
    validate: (body): body is Record<string, unknown> => isObject(body),
    authorize: ({ url }) => {
      const session = sessionById(deps.sessions, url.searchParams.get('sessionId'))
      const raw = url.searchParams.get('turn')
      const turn = raw === null || raw.trim() === '' ? null : Number(raw)
      if (turn !== null && !Number.isInteger(turn)) throw new RouteError(400, 'invalid-turn', 'turn 必须是整数轮次号。')
      return { session, turn }
    },
    handle: ({ authorized }): { round: RoundView; latestTurn: number | null; plan: WorksetPlanData | null } => {
      const events = authorized.session.snapshotEvents()
      const derived = deriveRound(events, authorized.turn)
      return {
        round: attachDeclarations(derived, deps.declarationOf, events),
        latestTurn: latestTurn(events),
        plan: deps.store.read(String(authorized.session.id)) ?? null,
      }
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
        throw templateRouteError(error)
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
        throw templateRouteError(error)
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
        // 坏条目没有 id，页面按它在 `invalid[]` 里的位置删；两者互斥，同时给了 `invalidIndex` 就按位置删。
        // `invalidCount` 是 `invalidIndex` 的**伴生必填**：只有总数能区分「同一条」和「删掉一条后顶格上来的另一条」，
        // 缺了它按位置删就等于纯位置删（删错坏条目的老口子），所以一律 400 且不写盘。
        // `invalidFileIndex` / `invalidReason` 仍是可选的辅助比对，位置过期时同样回 404。
        if (authorized.body.invalidIndex === undefined) return deps.templates.remove(authorized.session, authorized.body.id)
        if (authorized.body.invalidCount === undefined) {
          throw new RouteError(400, 'template-invalid', '按位置删除不可用模板时必须同时传 invalidCount（读取到的不可用条目总数）。')
        }
        return deps.templates.removeInvalid(authorized.session, authorized.body.invalidIndex, {
          index: authorized.body.invalidFileIndex,
          reason: authorized.body.invalidReason,
          count: authorized.body.invalidCount,
        })
      } catch (error) {
        throw templateRouteError(error)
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
    handle: ({ authorized }): { plan: WorksetPlanData } => ({
      plan: confirmPlan(deps, authorized.session, authorized.input),
    }),
  })
}
