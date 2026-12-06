/**
 * 页面读写的唯一入口：写操作走 JSON 路由（resource 只接受 GET/HEAD）。
 *
 * 三个路由：
 * - GET  /plugins/workset/catalog  已登记的选项提供方
 * - GET  /plugins/workset/state    某会话当前的方案（从日志重建）
 * - GET  /plugins/workset/rounds   轮次索引（记录页下拉）
 * - GET  /plugins/workset/round    某会话某一轮的步骤与调用（记录页数据源）
 * - GET  /plugins/workset/header   请求头摘要（只有字段名与字节数）
 * - POST /plugins/workset/confirm  确认方案：写一条 plugin 记录，修订号 +1
 */
import type { Session, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import { registerAuthorizedJsonRoute, RouteError } from 'dsh-plugin-kit/host'
import { discoverGroups, mergeCatalog, type DeclaredCatalog } from './discover.ts'
import type { WorksetEntries, WorksetEntryDeclaration } from './entries.ts'
import { summarizeHeader, type HeaderSummary } from './header.ts'
import type { PlanStore } from './plan-store.ts'
import { attachDeclarations, deriveRound, latestTurn, listRounds, type RoundIndexEntry, type RoundView, type ToolDeclaration } from './round.ts'
import { isSamePlan, parseConfirmInput, type WorksetConfirmInput, type WorksetPlanData } from './types.ts'

interface RouteDeps {
  readonly store: PlanStore
  readonly entries: WorksetEntries
  readonly sessions: SessionStore
  /** 工具声明查找：找不到就空态，不阻断派生。 */
  readonly declarationOf: (toolName: string) => ToolDeclaration | undefined
  /** 已注册的工具名，用于目录自动发现。 */
  readonly toolNames: () => readonly string[]
}

interface Confirmed {
  readonly sessionId: string
  readonly session: Session
  readonly input: WorksetConfirmInput
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 确认动作本身：修订号来自日志，工具集合缺省时从已登记入口派生；同方案短路，不重复落记录。 */
export function confirmPlan(
  deps: { readonly store: Pick<PlanStore, 'nextRevision' | 'write' | 'read'>; readonly entries: WorksetEntries },
  session: Session,
  input: WorksetConfirmInput,
): WorksetPlanData {
  const derivedTools = deps.entries.toolsFor(input.entries.map(entry => entry.plugin))
  const injectedTools = input.injectedTools.length > 0 ? input.injectedTools : derivedTools
  const existing = deps.store.read(String(session.id))
  if (existing !== undefined && isSamePlan(existing, {
    environment: input.environment,
    entries: input.entries,
    injectedTools
  })) {
    return existing
  }
  const plan: WorksetPlanData = {
    revision: deps.store.nextRevision(String(session.id)),
    environment: input.environment,
    injectedTools,
    entries: input.entries,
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
    handle: ({ authorized }): { round: RoundView; latestTurn: number | null } => {
      const events = authorized.session.snapshotEvents()
      const derived = deriveRound(events, authorized.turn)
      return {
        round: attachDeclarations(derived, deps.declarationOf),
        latestTurn: latestTurn(events)
      }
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
