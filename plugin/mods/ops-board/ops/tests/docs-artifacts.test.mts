import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { argvFor } from '../../hooks/lib/calls.ts'
import { documentationArtifacts, documentationText } from '../../hooks/lib/documents.ts'
import { canCompleteDocumentation } from '../../hooks/lib/board.ts'
import type { Ticket } from '../../types'

test('Docs offers completion only when its findings are linked', () => {
  const ticket = (line: string) => ({ id: 'D1', box: ' ', line } as Ticket)
  assert.equal(canCompleteDocumentation(ticket('D1 — Research pending')), false)
  assert.equal(canCompleteDocumentation(ticket('D1 — Findings [Report](docs/report.md)')), true)
})

test('Docs pulls repository documents from a ticket row and ignores duplicate and unsafe targets', () => {
  const row = 'D1 — Import design. [Plan](docs/import.md) [Review](<docs/import review.html>) ' +
    '[Evidence](docs/screen%20capture.png#example) [Repeat](./docs/import.md) ![Inline](docs/inline.png) ' +
    '[Parent](%2e%2e/out.md) [Windows](C:/work/a.md) [Remote](https://example.com/a.md) [Other](build.js)'
  assert.deepEqual(documentationArtifacts(row), [
    { label: 'Plan', path: 'docs/import.md' },
    { label: 'Review', path: 'docs/import review.html' },
    { label: 'Evidence', path: 'docs/screen capture.png' },
  ])
  assert.equal(documentationText('Import design. [Plan](docs/import.md) See [source](https://example.com/).'),
    'Import design. See [source](https://example.com/).')
  assert.deepEqual(argvFor('documentation-open', false, '/skillator/skills', ['docs/import review.html'], '/usr/bin/node'), [
    '/usr/bin/node', '/skillator/skills/tickets-zordon/scripts/open-document.mjs', 'docs/import review.html',
  ])
})

test('opening documentation rejects outside paths and unavailable or unsupported files', () => {
  const cli = fileURLToPath(new URL('../../../../skills/tickets-zordon/scripts/open-document.mjs', import.meta.url))
  for (const path of ['../outside.html', 'https://example.com/a.md', 'script.exe']) {
    const result = spawnSync(process.execPath, [cli, path], { encoding: 'utf8' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /inside this workspace/)
  }
  const missing = spawnSync(process.execPath, [cli, 'docs/missing-document-fixture.md'], { encoding: 'utf8' })
  assert.equal(missing.status, 1, missing.stderr)
  assert.match(missing.stderr, /could not be found/)
})

test('checking a linked document does not open it and refuses a symlink outside the workspace', t => {
  const root = mkdtempSync(join(tmpdir(), 'skillator-doc-check-'))
  const outside = mkdtempSync(join(tmpdir(), 'skillator-doc-outside-'))
  t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }) })
  mkdirSync(join(root, 'docs'))
  writeFileSync(join(root, 'docs', 'inside.md'), '# Findings\n')
  writeFileSync(join(outside, 'outside.md'), '# Not in workspace\n')
  const cli = fileURLToPath(new URL('../../../../skills/tickets-zordon/scripts/open-document.mjs', import.meta.url))
  const check = (path: string) => spawnSync(process.execPath, [cli, '--check', path], { cwd: root, encoding: 'utf8' })
  assert.equal(check('docs/inside.md').status, 0)
  try { symlinkSync(join(outside, 'outside.md'), join(root, 'docs', 'linked.md')) }
  catch (error) {
    if (['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) { t.diagnostic('file symlinks unavailable on this host'); return }
    throw error
  }
  assert.equal(check('docs/linked.md').status, 1)
})
