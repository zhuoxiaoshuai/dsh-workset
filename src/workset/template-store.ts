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
import type { WorksetFieldValue } from './entries.ts'

export interface WorksetTemplateEntry {
  readonly plugin: string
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
}

export interface TemplateImportResult extends TemplateList {
  readonly imported: number
}

interface TemplateBook {
  readonly version: 1
  readonly projectKey: string
  readonly templates: readonly WorksetTemplate[]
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
  return { version: 1, projectKey, templates: [] }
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
    const fields = isObject(item.fields)
      ? Object.fromEntries(Object.entries(item.fields).map(([key, value]) => {
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [key, value]
          if (Array.isArray(value) && value.every(entry => typeof entry === 'string')) return [key, value]
          throw new TypeError(`模板条目 ${plugin} 的字段 ${key} 不是合法值。`)
        }))
      : undefined
    entries.push({
      plugin,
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

function normalizeTemplate(raw: unknown): WorksetTemplate | undefined {
  if (!isObject(raw)) return undefined
  const id = text(raw.id)
  const name = optionalText(raw.name, NAME_LIMIT)
  if (id === '' || name === undefined) return undefined
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt
  try {
    return {
      id,
      name,
      ...(optionalText(raw.note, NOTE_LIMIT) === undefined ? {} : { note: optionalText(raw.note, NOTE_LIMIT) }),
      createdAt,
      updatedAt,
      snapshot: normalizeSnapshot(raw.snapshot),
    }
  } catch {
    return undefined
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
  return {
    version: 1,
    projectKey: text(parsed.projectKey) || projectKey,
    templates: parsed.templates
      .map(normalizeTemplate)
      .filter((item): item is WorksetTemplate => item !== undefined)
      .slice(0, MAX_TEMPLATES),
  }
}

function writeAtomic(path: string, book: TemplateBook): void {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`
  writeFileSync(temp, `${JSON.stringify(book, null, 2)}\n`, 'utf8')
  renameSync(temp, path)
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
    return { projectKey, storage, templates: book.templates }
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
      templates: [template, ...book.templates].slice(0, MAX_TEMPLATES),
    }))
  }

  update(session: Session, input: { readonly id: unknown; readonly name?: unknown; readonly note?: unknown; readonly snapshot?: unknown }): TemplateList {
    const projectKey = this.projectKey(session)
    const id = text(input.id)
    if (id === '') throw new TypeError('模板 id 不能为空。')
    const name = input.name === undefined ? undefined : optionalText(input.name, NAME_LIMIT)
    const note = input.note === undefined ? undefined : optionalText(input.note, NOTE_LIMIT)
    const snapshot = input.snapshot === undefined ? undefined : normalizeSnapshot(input.snapshot)
    return this.#mutate(session, projectKey, book => ({
      ...book,
      templates: book.templates.map(template => template.id === id
        ? {
            ...template,
            ...(name === undefined ? {} : { name }),
            ...(note === undefined ? {} : { note }),
            ...(snapshot === undefined ? {} : { snapshot }),
            updatedAt: Date.now(),
          }
        : template),
    }))
  }

  remove(session: Session, id: unknown): TemplateList {
    const projectKey = this.projectKey(session)
    const templateId = text(id)
    if (templateId === '') throw new TypeError('模板 id 不能为空。')
    return this.#mutate(session, projectKey, book => ({
      ...book,
      templates: book.templates.filter(template => template.id !== templateId),
    }))
  }

  importTemplates(session: Session, input: { readonly templates: unknown }): TemplateImportResult {
    const projectKey = this.projectKey(session)
    if (!Array.isArray(input.templates) || input.templates.length === 0) {
      throw new TypeError('导入内容没有模板。')
    }
    if (input.templates.length > MAX_TEMPLATES) {
      throw new TypeError(`一次最多导入 ${MAX_TEMPLATES} 个模板。`)
    }
    const now = Date.now()
    const imported: WorksetTemplate[] = input.templates.map((raw, index) => {
      if (!isObject(raw)) throw new TypeError(`第 ${index + 1} 个模板格式不正确。`)
      const name = optionalText(raw.name, NAME_LIMIT)
      if (name === undefined) throw new TypeError(`第 ${index + 1} 个模板缺少名称。`)
      const note = optionalText(raw.note, NOTE_LIMIT)
      const snapshot = normalizeSnapshot(raw.snapshot)
      return {
        id: `tpl_${randomUUID()}`,
        name,
        ...(note === undefined ? {} : { note }),
        createdAt: now,
        updatedAt: now,
        snapshot,
      }
    })
    const existing = this.list(session).templates.length
    if (existing + imported.length > MAX_TEMPLATES) {
      throw new TypeError(`模板数量最多 ${MAX_TEMPLATES} 个，当前已有 ${existing} 个，无法再导入 ${imported.length} 个。`)
    }
    const result = this.#mutate(session, projectKey, book => ({
      ...book,
      templates: [...imported, ...book.templates],
    }))
    return { ...result, imported: imported.length }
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
    if (paths.project !== null && canWriteProject(paths.project)) {
      try {
        const book = change(this.#read(paths.project, projectKey))
        writeAtomic(paths.project, book)
        return { projectKey, storage: 'project', templates: book.templates }
      } catch {
        // 项目根写入失败（只读盘、权限变化）时落到用户目录。
      }
    }
    const userPath = paths.user
    const book = change(this.#read(userPath, projectKey))
    writeAtomic(userPath, book)
    return { projectKey, storage: 'user', templates: book.templates }
  }
}
