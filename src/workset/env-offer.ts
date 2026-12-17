/**
 * 环境确认（env-offer）：工作集第一次遇到真正要用外部环境的工具调用时，
 * 在 `tools/pre-execute` 里把这次调用挂起，等用户在浏览器端的内联确认条里
 * 选「确认并继续 / 去设置 / 手动输入 / 跳过」，再交还宿主继续评审与执行。
 *
 * 约束：
 * - 只在会话可见（客户端 watcher 在线）时挂起；没有观看者直接放行，避免卡死。
 * - 每个会话最多自动提示一次：触发即写 `plugin:workset/env-policy` 的 `offeredAt`，
 *   跳过再写 `skipped`；读取走 plugin record，天然跨重启。
 * - 用户在「去设置 / 手动输入」上主动操作后切长超时，避免编辑到一半被自动放行。
 * - 业务字段只在已登记插件上声明；未登记插件按工具命名空间归到 `auto:<ns>`。
 */
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store'
import type { PreToolDecision, ToolExecution } from '@deepseek-ai/dsh-tools'
import type { WorksetEntries, WorksetFieldDeclaration, WorksetFieldValue } from './entries.ts'
import { readPluginRecord } from './plugin-record.ts'
import {
  HINT_LIMIT,
  LOCAL_ENVIRONMENT_ID,
  type WorksetEnvironment,
  type WorksetPlanData,
} from './types.ts'

export const ENV_POLICY_RECORD_TYPE = 'plugin:workset/env-policy'
export const ENV_OFFER_SHORT_TIMEOUT_MS = 60_000
export const ENV_OFFER_LONG_TIMEOUT_MS = 5 * 60_000
/** watcher 过期后的宽限：客户端轮询间隙或刚切走页签时不至于立刻失去可见性。 */
export const ENV_WATCH_GRACE_MS = 2_000
export const ENV_WATCH_MAX_WAIT_MS = 20_000

export const LOCAL_ENV: WorksetEnvironment = { id: LOCAL_ENVIRONMENT_ID, displayName: '本机' }

export interface WorksetEnvPolicy {
  readonly offeredAt?: number
  readonly skipped?: boolean
}

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:workset/env-policy': WorksetEnvPolicy
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseEnvPolicy(value: unknown): WorksetEnvPolicy | undefined {
  if (!isRecord(value)) return undefined
  const offeredAt = typeof value.offeredAt === 'number' && Number.isFinite(value.offeredAt) && value.offeredAt >= 0
    ? value.offeredAt
    : undefined
  const skipped = value.skipped === true
  if (offeredAt === undefined && !skipped) return undefined
  return {
    ...(offeredAt === undefined ? {} : { offeredAt }),
    ...(skipped ? { skipped: true } : {}),
  }
}

/** 读会话日志中最后一条有效的 env-policy 记录。 */
export function readEnvPolicy(events: readonly SessionEvent[]): WorksetEnvPolicy | undefined {
  let latest: WorksetEnvPolicy | undefined
  for (const event of events) {
    const record = readPluginRecord(event)
    if (record === undefined || record.type !== ENV_POLICY_RECORD_TYPE) continue
    const parsed = parseEnvPolicy(record.data)
    if (parsed !== undefined) latest = parsed
  }
  return latest
}

export interface EnvPolicyFace {
  read(sessionId: string): WorksetEnvPolicy | undefined
  markOffered(session: Session, now?: number): WorksetEnvPolicy
  markSkipped(session: Session, now?: number): WorksetEnvPolicy
}

/** 环境确认频控记录：`plugin:workset/env-policy`，与方案记录一样走 session-store 的 ignorable 信封。 */
export class EnvPolicyStore implements EnvPolicyFace {
  readonly #lookup: (id: SessionId) => Session | undefined

  constructor(lookup: (id: SessionId) => Session | undefined) {
    this.#lookup = lookup
  }

  read(sessionId: string): WorksetEnvPolicy | undefined {
    const session = this.#lookup(sessionId as SessionId)
    return session === undefined ? undefined : readEnvPolicy(session.snapshotEvents())
  }

  markOffered(session: Session, now: number = Date.now()): WorksetEnvPolicy {
    const current = this.read(String(session.id))
    const next: WorksetEnvPolicy = {
      ...current,
      offeredAt: current?.offeredAt ?? now,
    }
    appendPluginRecord(session, ENV_POLICY_RECORD_TYPE, next)
    return next
  }

  markSkipped(session: Session, now: number = Date.now()): WorksetEnvPolicy {
    const current = this.read(String(session.id))
    const next: WorksetEnvPolicy = {
      ...current,
      offeredAt: current?.offeredAt ?? now,
      skipped: true,
    }
    appendPluginRecord(session, ENV_POLICY_RECORD_TYPE, next)
    return next
  }
}

interface EnvCarrier {
  readonly host?: { readonly id?: unknown; readonly displayName?: unknown } | null
  readonly environment?: { readonly id?: unknown; readonly displayName?: unknown } | null
}

/** 执行宿主给出的非本机环境；本机/缺省返回 undefined（与 guard 的取法一致）。 */
export function environmentOf(execution: Readonly<ToolExecution>): WorksetEnvironment | undefined {
  const carrier = execution as Readonly<ToolExecution> & EnvCarrier
  const target = carrier.host ?? carrier.environment
  if (target === undefined || target === null) return undefined
  const rawId = target.id
  const id = typeof rawId === 'string' ? rawId.trim() : rawId === undefined || rawId === null ? '' : String(rawId)
  if (id === '' || id === LOCAL_ENVIRONMENT_ID) return undefined
  const rawName = target.displayName
  const displayName = typeof rawName === 'string' && rawName.trim() !== '' ? rawName.trim() : id
  return { id, displayName }
}

/** 与 discover.ts 相同的命名空间规则：未登记插件按 `auto:<ns>` 建档。 */
export function autoPluginOf(toolName: string): string | undefined {
  const cut = toolName.search(/[._]/)
  const namespace = (cut > 0 ? toolName.slice(0, cut) : toolName).toLowerCase()
  if (namespace === '' || namespace === 'workset') return undefined
  return `auto:${namespace}`
}

export interface EnvOfferView {
  readonly id: string
  readonly sessionId: string
  readonly tool: string
  /** 触发插件 id；`auto:<ns>` 表示未登记，只有提示词可写。 */
  readonly plugin: string | null
  readonly pluginLabel: string | null
  readonly environment: WorksetEnvironment
  /** 本会话见过的可用环境：本机 + 最近执行宿主携带的环境。 */
  readonly hosts: readonly WorksetEnvironment[]
  /** 已登记插件的业务字段声明（未登记为空数组）。 */
  readonly fields: readonly WorksetFieldDeclaration[]
  readonly hintLimit: number
  readonly createdAt: number
  readonly engaged: boolean
}

export interface EnvOfferEnvironments {
  readonly current: WorksetEnvironment
  readonly options: readonly WorksetEnvironment[]
}

export interface EnvOfferDeps {
  planOf(sessionId: string): WorksetPlanData | undefined
  entries: WorksetEntries
  sessionOf(sessionId: string): Session | undefined
  policy: EnvPolicyFace
  now?(): number
  shortTimeoutMs?: number
  longTimeoutMs?: number
  onError?(error: unknown): void
}

interface Waiter {
  finish(): void
}

interface OfferState {
  readonly id: string
  readonly sessionId: string
  readonly tool: string
  readonly plugin: string | null
  readonly pluginLabel: string | null
  environment: WorksetEnvironment
  readonly createdAt: number
  engaged: boolean
  readonly waiters: Set<Waiter>
  timer: ReturnType<typeof setTimeout> | undefined
}

interface PendingGetter {
  readonly resolve: (view: EnvOfferView | null) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export class EnvOfferService {
  readonly #deps: EnvOfferDeps
  readonly #now: () => number
  readonly #shortTimeout: number
  readonly #longTimeout: number
  readonly #offers = new Map<string, OfferState>()
  /** sessionId → watcher 过期时间戳；客户端长轮询每次续期。 */
  readonly #watchers = new Map<string, number>()
  /** 正在等 offer 出现的 GET 长轮询。 */
  readonly #getters = new Map<string, Set<PendingGetter>>()
  /** 本会话最近观察到的执行环境（用于下拉选项与当前环境）。 */
  readonly #observed = new Map<string, Map<string, WorksetEnvironment>>()
  readonly #lastHost = new Map<string, string>()
  #sequence = 0

  constructor(deps: EnvOfferDeps) {
    this.#deps = deps
    this.#now = deps.now ?? (() => Date.now())
    this.#shortTimeout = deps.shortTimeoutMs ?? ENV_OFFER_SHORT_TIMEOUT_MS
    this.#longTimeout = deps.longTimeoutMs ?? ENV_OFFER_LONG_TIMEOUT_MS
  }

  /** 记录会话的执行环境；即使不触发 offer 也要记，供环境列表使用。 */
  recordHost(sessionId: string, environment: WorksetEnvironment): void {
    let map = this.#observed.get(sessionId)
    if (map === undefined) {
      map = new Map()
      this.#observed.set(sessionId, map)
    }
    map.set(environment.id, environment)
    this.#lastHost.set(sessionId, environment.id)
  }

  environments(sessionId: string): EnvOfferEnvironments {
    const map = this.#observed.get(sessionId)
    const options: WorksetEnvironment[] = [LOCAL_ENV]
    if (map !== undefined) {
      for (const env of map.values()) {
        if (env.id !== LOCAL_ENV.id) options.push(env)
      }
    }
    const lastId = this.#lastHost.get(sessionId)
    const current = lastId === undefined ? undefined : map?.get(lastId)
    return { current: current ?? LOCAL_ENV, options }
  }

  #hasWatcher(sessionId: string): boolean {
    const until = this.#watchers.get(sessionId)
    if (until === undefined) return false
    if (until <= this.#now()) {
      this.#watchers.delete(sessionId)
      return false
    }
    return true
  }

  snapshot(sessionId: string): EnvOfferView | undefined {
    const offer = this.#offers.get(sessionId)
    return offer === undefined ? undefined : this.viewOf(offer)
  }

  /** 注册/续期 watcher 并等待 pending offer；超时返回 null。 */
  async watch(sessionId: string, waitMs: number): Promise<EnvOfferView | null> {
    const bounded = Math.max(0, Math.min(ENV_WATCH_MAX_WAIT_MS, Number.isFinite(waitMs) ? Math.floor(waitMs) : 0))
    this.#watchers.set(sessionId, this.#now() + bounded + ENV_WATCH_GRACE_MS)
    const current = this.#offers.get(sessionId)
    if (current !== undefined) return this.viewOf(current)
    if (bounded === 0) return null
    return await new Promise<EnvOfferView | null>(resolve => {
      let set = this.#getters.get(sessionId)
      if (set === undefined) {
        set = new Set()
        this.#getters.set(sessionId, set)
      }
      const pending: PendingGetter = {
        resolve,
        timer: setTimeout(() => {
          this.#removeGetter(sessionId, pending)
          resolve(null)
        }, bounded),
      }
      ;(pending.timer as unknown as { unref?: () => void }).unref?.()
      set.add(pending)
    })
  }

  #removeGetter(sessionId: string, pending: PendingGetter): void {
    const set = this.#getters.get(sessionId)
    if (set === undefined) return
    set.delete(pending)
    if (set.size === 0) this.#getters.delete(sessionId)
  }

  #notifyGetters(sessionId: string, view: EnvOfferView): void {
    const set = this.#getters.get(sessionId)
    if (set === undefined) return
    this.#getters.delete(sessionId)
    for (const pending of set) {
      clearTimeout(pending.timer)
      pending.resolve(view)
    }
  }

  viewOf(offer: OfferState): EnvOfferView {
    const declaration = offer.plugin === null ? undefined : this.#deps.entries.declarationOf(offer.plugin)
    const fields = offer.plugin === null ? [] : this.#deps.entries.fieldsOf(offer.plugin)
    return {
      id: offer.id,
      sessionId: offer.sessionId,
      tool: offer.tool,
      plugin: offer.plugin,
      pluginLabel: offer.pluginLabel,
      environment: offer.environment,
      hosts: this.environments(offer.sessionId).options,
      fields,
      hintLimit: HINT_LIMIT,
      createdAt: offer.createdAt,
      engaged: offer.engaged,
    }
  }

  /**
   * `tools/pre-execute` 钩子：需要时等待用户选择，再原样 `next()` 交还其余策略与审批，
   * 不绕过宿主审批也不影响 guard 的后续核对。任何自身异常都降级为放行。
   */
  async handlePreExecute(
    execution: Readonly<ToolExecution>,
    next: () => Promise<PreToolDecision>,
  ): Promise<PreToolDecision> {
    try {
      await this.maybeHold(execution)
    } catch (error) {
      this.#deps.onError?.(error)
    }
    return next()
  }

  async maybeHold(execution: Readonly<ToolExecution>): Promise<void> {
    const rawSessionId = execution.agent?.session.id
    if (rawSessionId === undefined) return
    const sessionId = String(rawSessionId)
    const env = environmentOf(execution)
    if (env !== undefined) this.recordHost(sessionId, env)

    const declaration = this.#deps.entries.entryForTool(execution.name)
    const plugin = declaration?.plugin ?? autoPluginOf(execution.name) ?? null
    if (plugin === null) return
    const needsEnvironment = declaration?.needsEnvironment === true
    if (env === undefined && !needsEnvironment) return
    // 同一轮并行发出的多个环境调用共用同一个会话 gate；后来的调用不能绕过用户选择。
    const existing = this.#offers.get(sessionId)
    if (existing !== undefined) {
      await this.#wait(existing, execution.signal)
      return
    }
    const existingPlan = this.#deps.planOf(sessionId)
    // 只有真实配了插件的预设才算「已设」；存量 entries=[] 的空方案不吞掉自动确认条。
    if (existingPlan !== undefined && existingPlan.entries.length > 0) return
    const policy = this.#deps.policy.read(sessionId)
    if (policy?.skipped === true || policy?.offeredAt !== undefined) return

    const offer = this.#openOffer(sessionId, execution.name, plugin, declaration?.label ?? (plugin.startsWith('auto:') ? plugin.slice(5) : plugin), env)
    if (offer === undefined) return
    await this.#wait(offer, execution.signal)
  }

  #openOffer(
    sessionId: string,
    tool: string,
    plugin: string,
    pluginLabel: string,
    env: WorksetEnvironment | undefined,
  ): OfferState | undefined {
    if (!this.#hasWatcher(sessionId)) return undefined
    const session = this.#deps.sessionOf(sessionId)
    if (session === undefined) return undefined
    const policy = this.#deps.policy.read(sessionId)
    if (policy?.skipped === true || policy?.offeredAt !== undefined) return undefined
    try {
      this.#deps.policy.markOffered(session, this.#now())
    } catch (error) {
      this.#deps.onError?.(error)
    }
    const offer: OfferState = {
      id: `env-offer-${++this.#sequence}`,
      sessionId,
      tool,
      plugin,
      pluginLabel,
      environment: env ?? LOCAL_ENV,
      createdAt: this.#now(),
      engaged: false,
      waiters: new Set(),
      timer: undefined,
    }
    this.#offers.set(sessionId, offer)
    this.#armTimer(offer, this.#shortTimeout)
    this.#notifyGetters(sessionId, this.viewOf(offer))
    return offer
  }

  #armTimer(offer: OfferState, ms: number): void {
    if (offer.timer !== undefined) clearTimeout(offer.timer)
    const timer = setTimeout(() => {
      if (this.#offers.get(offer.sessionId) === offer) this.#settleOffer(offer)
    }, ms)
    ;(timer as unknown as { unref?: () => void }).unref?.()
    offer.timer = timer
  }

  #wait(offer: OfferState, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.resolve()
    return new Promise<void>(resolve => {
      let settled = false
      const waiter = {} as Waiter
      const finish = (): void => {
        if (settled) return
        settled = true
        offer.waiters.delete(waiter)
        signal.removeEventListener('abort', onAbort)
        resolve()
      }
      waiter.finish = finish
      const onAbort = (): void => {
        if (this.#offers.get(offer.sessionId) === offer) {
          offer.waiters.delete(waiter)
          if (offer.waiters.size === 0) this.#dropOffer(offer)
        }
        finish()
      }
      offer.waiters.add(waiter)
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }

  #dropOffer(offer: OfferState): void {
    if (offer.timer !== undefined) clearTimeout(offer.timer)
    offer.timer = undefined
    if (this.#offers.get(offer.sessionId) === offer) this.#offers.delete(offer.sessionId)
  }

  #settleOffer(offer: OfferState): void {
    this.#dropOffer(offer)
    for (const waiter of [...offer.waiters]) waiter.finish()
  }

  /** 用户点了「去设置 / 手动输入」：切长超时，避免编辑期间被自动放行。 */
  engage(sessionId: string): boolean {
    const offer = this.#offers.get(sessionId)
    if (offer === undefined) return false
    if (!offer.engaged) {
      offer.engaged = true
      this.#armTimer(offer, this.#longTimeout)
    }
    return true
  }

  /** 用户做出决定（或方案在预设页保存）后放行挂起的调用；返回是否命中当前 offer。 */
  settle(sessionId: string, offerId?: string): boolean {
    const offer = this.#offers.get(sessionId)
    if (offer === undefined) return false
    if (offerId !== undefined && offer.id !== offerId) return false
    this.#settleOffer(offer)
    return true
  }

  /** 仅用于测试/诊断：当前挂起调用数。 */
  pendingWaiters(sessionId: string): number {
    return this.#offers.get(sessionId)?.waiters.size ?? 0
  }
}

/** 从字段声明里取默认值，作为「确认并继续」的最小方案字段。 */
export function defaultsOf(fields: readonly WorksetFieldDeclaration[]): Record<string, WorksetFieldValue> | undefined {
  const values: Record<string, WorksetFieldValue> = {}
  for (const field of fields) {
    if (field.default !== undefined) values[field.key] = field.default
  }
  return Object.keys(values).length > 0 ? values : undefined
}