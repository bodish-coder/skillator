import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { headlineOf, planTitles, proposeTitle } from './backfill-titles.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, 'backfill-titles.mjs');

const SAMPLE = [
  '# TICKETS',
  '',
  '## Features',
  '- [ ] F1 — Short title. Full details here [app: ops-board] [owner: @sher]',
  '- [ ] F2 — Workflows tab: run dot color by lifecycle state (with screenshot of runs list) — yellow when planned, blue when complete [app: ops-board] [owner: @sher] (@ag-1234:sher:direct)',
  '- [~] F3 — A very long unstructured description without any period or delimiter that keeps going well past sixty characters in total [app: skillator] [priority: P2]',
  '- [x] F4 — Closed ticket with a very long title that exceeds sixty characters should never be touched by backfill-titles [app: ops-board]',
  '',
].join('\n');

test('F282: proposeTitle keeps <=60 headlines null and cuts balanced boundaries', () => {
  assert.equal(proposeTitle('Short title. Details here'), null);
  const p = proposeTitle('opencode as a host (owner request 2026-10-23, details) — full spec here');
  assert.ok(p);
  assert.ok(p.title.length <= 60);
  assert.ok(!p.title.includes('(') || p.title.includes(')'), `unbalanced parens in "${p.title}"`);
  assert.equal(headlineOf(p.nextDesc), p.title);
});

test('F282: dry-run reports long open titles and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'f282-titles-'));
  try {
    writeFileSync(join(dir, 'TICKETS.md'), SAMPLE, 'utf8');
    const out = execFileSync(process.execPath, [SCRIPT, '--root', dir], { encoding: 'utf8' });
    assert.match(out, /F2\s+/);
    assert.match(out, /F3\s+/);
    assert.doesNotMatch(out, /^F1\s/m);
    assert.doesNotMatch(out, /^F4\s/m);
    assert.match(out, /summary: 2 to update, 1 already <=60/);
    assert.equal(readFileSync(join(dir, 'TICKETS.md'), 'utf8'), SAMPLE);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F282: --apply updates long open tickets losslessly and is idempotent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'f282-apply-'));
  try {
    writeFileSync(join(dir, 'TICKETS.md'), SAMPLE, 'utf8');
    const out = execFileSync(process.execPath, [SCRIPT, '--root', dir, '--apply', '--allow-dirty'], { encoding: 'utf8' });
    assert.match(out, /applied: 2 ticket titles updated/);
    const updated = readFileSync(join(dir, 'TICKETS.md'), 'utf8');
    // Tags, IDs, statuses, closed tickets, and original description words are all preserved.
    assert.ok(updated.includes('[app: ops-board] [owner: @sher] (@ag-1234:sher:direct)'));
    assert.ok(updated.includes('[app: skillator] [priority: P2]'));
    assert.ok(updated.includes('yellow when planned, blue when complete'));
    assert.ok(updated.includes('well past sixty characters in total'));
    assert.ok(updated.includes('- [x] F4 — Closed ticket with a very long title'));
    // Second pass finds 0 to update.
    const { rows } = planTitles(updated.split('\n'), 60);
    assert.equal(rows.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
