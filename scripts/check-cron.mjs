// Comprueba la resolución ESM nativa sin la interoperabilidad de Vite.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
const dir = mkdtempSync('./.cron-check-')
try {
  execFileSync('node_modules/.bin/tsc', [
    '--module', 'NodeNext', '--target', 'es2022', '--strict',
    '--skipLibCheck', '--outDir', dir, 'api/cron/[task].ts',
  ], { stdio: 'inherit' })
  const { default: handler, TASKS } = await import(new URL('../' + dir + '/cron/[task].js', import.meta.url))
  for (const task of Object.keys(TASKS)) {
    let code
    await handler({ headers: {}, query: { task } }, {
      setHeader() {}, status(n) { code = n; return this }, json() {},
    })
    assert.equal(code, 401, task)
  }
  console.log('OK: Node ESM, ' + Object.keys(TASKS).length + ' tareas protegidas')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
