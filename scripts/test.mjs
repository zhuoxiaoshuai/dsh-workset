import { globSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

let files = []
try {
  files = globSync('test/*.test.mjs').sort()
} catch {
  files = []
}
if (files.length === 0) {
  console.error('dsh-workset: no test files found under test/*.test.mjs')
  process.exit(1)
}
const result = spawnSync(process.execPath, ['--experimental-strip-types', '--test', ...files], { stdio: 'inherit' })
process.exit(result.status ?? 1)