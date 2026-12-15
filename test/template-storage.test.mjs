import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TemplateStore, templatePathFor } from '../src/workset/template-store.ts'

const SNAPSHOT = { version: 1, environment: { id: 'local' }, entries: [{ plugin: 'database' }] }

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'workset-template-storage-'))
  return { root, session: { header: { cwd: root } }, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

test('a failing project write fails the save instead of silently drifting to the user directory', () => {
  const { root, session, cleanup } = fixture()
  try {
    const store = new TemplateStore(root)
    store.save(session, { name: '模板一', snapshot: SNAPSHOT })
    const paths = templatePathFor(store.projectKey(session), root)
    // 目录占位：`canWriteProject` 仍为真（父目录可写），`writeAtomic` 的 rename 必然失败。
    unlinkSync(paths.project)
    mkdirSync(paths.project)

    assert.throws(() => store.save(session, { name: '模板二', snapshot: SNAPSHOT }))
    // 不能再出现「写进用户目录、列表读项目目录」的分叉。
    assert.equal(existsSync(paths.user), false)
    assert.deepEqual(store.list(session).storage, 'project')
  } finally { cleanup() }
})

test('an unwritable project root keeps reads and writes on the same user file', () => {
  const { root, session, cleanup } = fixture()
  try {
    // 项目根的 `.dsh` 位置被一个普通文件占住，项目目录不可创建；用户目录在 fixture 自己的 home 下。
    writeFileSync(join(root, '.dsh'), 'not a directory')
    const store = new TemplateStore(join(root, 'home'))
    assert.equal(store.list(session).storage, 'user')

    const saved = store.save(session, { name: '模板三', snapshot: SNAPSHOT })
    assert.equal(saved.storage, 'user')

    const listed = store.list(session)
    assert.equal(listed.storage, 'user')
    assert.deepEqual(listed.templates.map(template => template.name), ['模板三'])
  } finally { cleanup() }
})
