import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findCodexCommand } from '../codex-command.ts'

const find = (files: string[], path: string, override?: string) => findCodexCommand({
  win: true, path, override, nodeExe: 'C:/Program Files/nodejs/node.exe',
  exists: async path => files.includes(path),
})

test('finds a native Codex on absolute PATH entries and skips repository-relative shims', async () => {
  const exe = 'C:/Program Files/Codex/codex.exe'
  assert.deepEqual(await find([exe, './codex.exe'], '.;"C:/Program Files/Codex"'), [exe])
  assert.equal(await find(['//server/share/codex.exe'], '.;//server/share'), null)
})

test('uses Node to run the official Windows npm launcher without a shell', async () => {
  const script = 'C:/Users/Example/AppData/Roaming/npm/node_modules/@openai/codex/bin/codex.js'
  assert.deepEqual(await find([script], 'C:/Users/Example/AppData/Roaming/npm'), ['C:/Program Files/nodejs/node.exe', script])
})

test('requires an absolute valid override and does not execute batch wrappers', async () => {
  assert.equal(await find(['C:/local/codex.cmd'], '', 'C:/local/codex.cmd'), null)
  assert.equal(await find(['codex.exe'], '', 'codex.exe'), null)
  assert.deepEqual(await find(['C:/local/codex.exe'], '', 'C:/local/codex.exe'), ['C:/local/codex.exe'])
})
