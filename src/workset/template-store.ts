/**
 * 项目级模板存储。
 *
 * 模板不属于某个会话：以 `session.header.cwd` 作为项目 key，同一项目目录下的
 * 会话共享一份模板文件。优先落在项目根 `.dsh/workset/templates.json`；项目根
 * 不可写时退到用户目录，并在页面标明“不随项目迁移”。
 *
 * 这里不接收客户端路径，避免把任意文件读写暴露给页面。
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { Session } from '@deepseek-ai/dsh-session'
import type { WorksetPlanInstance } from './types.ts'
import type { WorksetFieldValue } from './entries.ts'

export interface WorksetTemplateEntry {
  readonly plugin: string
  readonly instances?: readonly WorksetPlanInstance[]
  readonly hint?: string
  readonly recordVisible?: boolean
  readonly fields?: Readonly<Record<string, WorksetFieldValue>>
}

export interface WorksetTemplateSnapshot {
  readonly version: 1
  readonly environment: { readonly id: string; readonly displayName?: string }
  readonly entries: readonly WorksetTemplateEntry[]
}

export interface WorksetTemplate {
  readonly id: string
  readonly name: string
  readonly note?: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly snapshot: WorksetTemplateSnapshot
}

export interface TemplateList {
  readonly projectKey: string
  readonly storage: 'project' | 'user'
  readonly templates: readonly WorksetTemplate[]
  /** 文件里认得、但结构不合法的条目：列表里标成不可用，写回时原样保留。 */
  readonly invalid: readonly TemplateInvalidEntry[]
}

export interface TemplateInvalidEntry {
  /** 该条目在文件里的原始位置，便于人工定位。 */
  readonly index: number
  /** 为什么这条模板不可用。 */
  readonly reason: string
}

type TemplateBookItem =
  | { readonly template: WorksetTemplate }
  | { readonly broken: TemplateInvalidEntry & { readonly raw: unknown } }

interface TemplateBook {
  readonly version: 1
  readonly projectKey: string
  /** 归一化后的模板与未识别的原始条目按原顺序混排；写回时逐条还原，不丢数据。 */
  readonly items: readonly TemplateBookItem[]
}

const MAX_TEMPLATES = 100
const MAX_ENTRIES = 50
const NAME_LIMIT = 60
const NOTE_LIMIT = 200

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback
}

function optionalText(value: unknown, limit: number): string | undefined {
  const result = text(value).slice(0, limit)
  return result === '' ? undefined : result
}

function canonicalProjectKey(cwd: string | undefined): string {
  if (cwd === undefined || cwd.trim() === '') return 'global'
  const normalized = resolve(cwd).replaceAll('\\', '/')
  return normalized === '' ? 'global' : normalized
}

function userHome(): string {
  return homedir()
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/** 模板存储的候选位置；测试可注入 home，不改进程环境。 */
export function templatePathFor(projectKey: string, home = userHome()): { readonly project: string | null; readonly user: string } {
  if (projectKey === 'global') {
    return { project: null, user: join(home, '.dsh', 'workset', 'templates', 'global.json') }
  }
  const root = projectKey.replaceAll('/', process.platform === 'win32' ? '\\' : '/')
  return {
    project: join(root, '.dsh', 'workset', 'templates.json'),
    user: join(home, '.dsh', 'workset', 'templates', `${sha256(projectKey)}.json`)
  }
}

function emptyBook(projectKey: string): TemplateBook {
  return { version: 1, projectKey, items: [] }
}

/** 路由层用：模板 id 不存在按 404 回，而不是 400「格式无效」。 */
export function isTemplateNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'template-not-found'
}

function normalizeSnapshot(raw: unknown): WorksetTemplateSnapshot {
  if (!isObject(raw) || raw.version !== 1 || !isObject(raw.environment)) {
    throw new TypeError('模板快照格式不正确。')
  }
  const environment = raw.environment
  const id = text(environment.id)
  if (id === '') throw new TypeError('模板快照缺少环境 id。')
  if (!Array.isArray(raw.entries)) throw new TypeError('模板快照 entries 必须是数组。')
  if (raw.entries.length > MAX_ENTRIES) throw new TypeError(`模板最多 ${MAX_ENTRIES} 个插件。`)
  const entries: WorksetTemplateEntry[] = []
  for (const item of raw.entries) {
    if (!isObject(item)) throw new TypeError('模板条目必须是对象。')
    const plugin = text(item.plugin)
    if (plugin === '') throw new TypeError('模板条目缺少 plugin。')
    const instances = Array.isArray(item.instances)
      ? item.instances.map(rawInstance => {
          if (!isObject(rawInstance)) throw new TypeError(`模板条目 ${plugin} 的目标格式不正确。`)
          const instanceId = text(rawInstance.id)
          if (instanceId === '') throw new TypeError(`模板条目 ${plugin} 的目标缺少 id。`)
          const children = Array.isArray(rawInstance.children)
            ? rawInstance.children.map(child => {
                const childId = text(child)
                if (childId === '') throw new TypeError(`模板条目 ${plugin} 的子目标格式不正确。`)
                return childId
              })
            : undefined
          return {
            id: instanceId,
            ...(children === undefined || children.length === 0 ? {} : { children })
          } satisfies WorksetPlanInstance
        })
      : undefined
    if (instances !== undefined && instances.length > 100) throw new TypeError(`模板条目 ${plugin} 目标过多。`)
    const fields = isObject(item.fields)
      ? Object.fromEntries(Object.entries(item.fields).map(([key, value]) => {
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [key, value]
          if (Array.isArray(value) && value.every(entry => typeof entry === 'string')) return [key, value]
          throw new TypeError(`模板条目 ${plugin} 的字段 ${key} 不是合法值。`)
        }))
      : undefined
    entries.push({
      plugin,
      ...(instances === undefined ? {} : { instances }),
      ...(optionalText(item.hint, 500) === undefined ? {} : { hint: optionalText(item.hint, 500) }),
      ...(typeof item.recordVisible === 'boolean' ? { recordVisible: item.recordVisible } : {}),
      ...(fields === undefined ? {} : { fields }),
    })
  }
  return {
    version: 1,
    environment: {
      id,
      ...(optionalText(environment.displayName, 80) === undefined ? {} : { displayName: optionalText(environment.displayName, 80) }),
    },
    entries,
  }
}

function normalizeTemplate(raw: unknown): { readonly template: WorksetTemplate } | { readonly reason: string } {
  if (!isObject(raw)) return { reason: '模板条目不是对象。' }
  const id = text(raw.id)
  const name = optionalText(raw.name, NAME_LIMIT)
  if (id === '' || name === undefined) return { reason: '模板条目缺少 id 或名称。' }
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt
  try {
    return {
      template: {
        id,
        name,
        ...(optionalText(raw.note, NOTE_LIMIT) === undefined ? {} : { note: optionalText(raw.note, NOTE_LIMIT) }),
        createdAt,
        updatedAt,
        snapshot: normalizeSnapshot(raw.snapshot),
      },
    }
  } catch (error) {
    return { reason: error instanceof Error ? error.message : '模板条目结构不正确。' }
  }
}

function parseBook(raw: string, projectKey: string): TemplateBook {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new SyntaxError('模板文件不是合法 JSON。')
  }
  if (!isObject(parsed) || parsed.version !== 1 || !Array.isArray(parsed.templates)) {
    throw new SyntaxError('模板文件结构不正确。')
  }
  const items: TemplateBookItem[] = []
  parsed.templates.forEach((item: unknown, index: number) => {
    const normalized = normalizeTemplate(item)
    items.push('template' in normalized
      ? normalized
      : { broken: { index, reason: normalized.reason, raw: item } })
  })
  return {
    version: 1,
    projectKey: text(parsed.projectKey) || projectKey,
    items: items.slice(0, MAX_TEMPLATES),
  }
}

function writeAtomic(path: string, book: TemplateBook): void {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`
  const body = {
    version: book.version,
    projectKey: book.projectKey,
    templates: book.items.map(item => ('template' in item ? item.template : item.broken.raw)),
  }
  writeFileSync(temp, `${JSON.stringify(body, null, 2)}\n`, 'utf8')
  renameSync(temp, path)
}

function templatesOf(book: TemplateBook): readonly WorksetTemplate[] {
  return book.items.flatMap(item => ('template' in item ? [item.template] : []))
}

function invalidOf(book: TemplateBook): readonly TemplateInvalidEntry[] {
  return book.items.flatMap(item => ('broken' in item ? [{ index: item.broken.index, reason: item.broken.reason }] : []))
}

/** 模板 id 不存在：路由层据此回 404，不再是「改成功了」。 */
function templateNotFound(id: string): TypeError {
  const error = new TypeError(`模板「${id}」不存在，可能已被删除。`)
  ;(error as TypeError & { code?: string }).code = 'template-not-found'
  return error
}

function canWriteProject(path: string): boolean {
  try {
    mkdirSync(dirname(path), { recursive: true })
    accessSync(dirname(path), constants.W_OK)
    return true
  } catch {
    return false
  }
}

export class TemplateStore {
  readonly #home: string

  constructor(home = userHome()) {
    this.#home = home
  }

  projectKey(session: Session): string {
    return canonicalProjectKey(session.header.cwd)
  }

  list(session: Session): TemplateList {
    const projectKey = this.projectKey(session)
    const paths = templatePathFor(projectKey, this.#home)
    const projectReadable = paths.project !== null && existsSync(paths.project) && canWriteProject(paths.project)
    const storage: 'project' | 'user' = projectReadable ? 'project' : (paths.project !== null && canWriteProject(paths.project) ? 'project' : 'user')
    const selected = storage === 'project' && paths.project !== null ? paths.project : paths.user
    const book = this.#read(selected, projectKey)
    return { projectKey, storage, templates: templatesOf(book), invalid: invalidOf(book) }
  }

  save(session: Session, input: { readonly name: unknown; readonly note?: unknown; readonly snapshot: unknown }): TemplateList {
    const projectKey = this.projectKey(session)
    const name = optionalText(input.name, NAME_LIMIT)
    if (name === undefined) throw new TypeError('模板名称不能为空。')
    const snapshot = normalizeSnapshot(input.snapshot)
    const now = Date.now()
    const template: WorksetTemplate = {
      id: `tpl_${randomUUID()}`,
      name,
      ...(optionalText(input.note, NOTE_LIMIT) === undefined ? {} : { note: optionalText(input.note, NOTE_LIMIT) }),
      createdAt: now,
      updatedAt: now,
      snapshot,
    }
    return this.#mutate(session, projectKey, book => ({
      ...book,
      items: [{ template }, ...book.items].slice(0, MAX_TEMPLATES),
    }))
  }

  update(session: Session, input: { readonly id: unknown; readonly name?: unknown; readonly note?: unknown; readonly snapshot?: unknown }): TemplateList {
    const projectKey = this.projectKey(session)
    const id = text(input.id)
    if (id === '') throw new TypeError('模板 id 不能为空。')
    const name = input.name === undefined ? undefined : optionalText(input.name, NAME_LIMIT)
    // 显式传了 name 却归一化成空：与 `save` 同一个口径，不能当成「不改名」静默放过。
    if (input.name !== undefined && name === undefined) throw new TypeError('模板名称不能为空。')
    const note = input.note === undefined ? undefined : optionalText(input.note, NOTE_LIMIT)
    const snapshot = input.snapshot === undefined ? undefined : normalizeSnapshot(input.snapshot)
    return this.#mutate(session, projectKey, book => {
      if (!book.items.some(item => 'template' in item && item.template.id === id)) throw templateNotFound(id)
      return {
        ...book,
        items: book.items.map((item): TemplateBookItem => {
          if (!('template' in item) || item.template.id !== id) return item
          const template = item.template
          return {
            template: {
              ...template,
              ...(name === undefined ? {} : { name }),
              ...(note === undefined ? {} : { note }),
              ...(snapshot === undefined ? {} : { snapshot }),
              updatedAt: Date.now(),
            },
          }
        }),
      }
    })
  }

  remove(session: Session, id: unknown): TemplateList {
    const projectKey = this.projectKey(session)
    const templateId = text(id)
    if (templateId === '') throw new TypeError('模板 id 不能为空。')
    return this.#mutate(session, projectKey, book => {
      if (!book.items.some(item => 'template' in item && item.template.id === templateId)) throw templateNotFound(templateId)
      return {
        ...book,
        items: book.items.filter(item => !('template' in item) || item.template.id !== templateId),
      }
    })
  }

  #read(path: string, projectKey: string): TemplateBook {
    if (!existsSync(path)) return emptyBook(projectKey)
    try {
      return parseBook(readFileSync(path, 'utf8'), projectKey)
    } catch {
      // 坏文件不阻断页面：备份后重建空文件；下一次写入会覆盖。
      try {
        copyFileSync(path, `${path}.bak`)
      } catch { /* 备份失败不改变读取结果 */ }
      return emptyBook(projectKey)
    }
  }

  #mutate(session: Session, projectKey: string, change: (book: TemplateBook) => TemplateBook): TemplateList {
    const paths = templatePathFor(projectKey, this.#home)
    // 选路只由 `canWriteProject` 决定，与 `list` 同一判据：项目目录判定可写就只写项目目录，
    // 写失败直接抛出（route 回 400），不再静默落到用户目录——否则下一次 `list` 仍读项目文件，
    // 表现为「保存成功但刷新后模板消失」。
    if (paths.project !== null && canWriteProject(paths.project)) {
      const book = change(this.#read(paths.project, projectKey))
      writeAtomic(paths.project, book)
      return { projectKey, storage: 'project', templates: templatesOf(book), invalid: invalidOf(book) }
    }
    const userPath = paths.user
    const book = change(this.#read(userPath, projectKey))
    writeAtomic(userPath, book)
    return { projectKey, storage: 'user', templates: templatesOf(book), invalid: invalidOf(book) }
  }
}
