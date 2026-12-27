import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('a powershell.exe in the caller\'s folder does not run', { skip: process.platform !== 'win32' }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'browser-bench-memory-'))
  try {
    // This one knows no PowerShell option, so no sample can come from it.
    copyFileSync(join(process.env.SystemRoot, 'System32', 'hostname.exe'), join(folder, 'powershell.exe'))
    // With this variable, which some shells set, Windows does not look in the folder.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^NoDefaultCurrentDirectoryInExePath$/iu.test(key)))
    const script = `
      const { sampleMemory } = await import(${JSON.stringify(new URL('memory.mjs', import.meta.url).href)})
      let result
      // One query can pass its time limit on a busy computer.
      for (let i = 0; i < 20 && !result?.samples; i++) {
        const memory = sampleMemory(process.pid)
        await memory.capture()
        result = await memory.stop()
      }
      console.log(JSON.stringify(result))`
    const result = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: folder, env, encoding: 'utf8' }))
    assert.ok(result.samples > 0, result.sampleError)
    assert.ok(result.peakMiB > 0)
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
