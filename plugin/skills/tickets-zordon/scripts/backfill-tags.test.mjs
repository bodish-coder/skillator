// F280: backfill-tags fills missing app / owner / tester / priority on open tickets from evidence,
// through ticket-meta and queue.mjs only; dry-run by default, one board commit on --apply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const FIX = `# TICKETS

## Features

- [ ] F1 — Tickets tab gets a notice [priority: P2] (@cc-aaaa:asha:direct)
- [~] F2 — ticket-meta.sh learns a flag (@cc-bbbb:zed:direct)
- [ ] F3 — Something vague [by: @sher]
- [ ] F4 — Dashboard tidy [app: ops-board] [owner: @asha] [tester: @asha] [priority: P1]
- [x] F5 — Done one (@cc-cccc:asha:direct)
- [-] F6 — Cancelled one
- [ ] F7 — Mentions [app:] in prose only
`;

const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
function repo(team) {
  const cwd = mkdtempSync(join(tmpdir(), 'f280-backfill-'));
  git(cwd, 'init', '-q');
  git(cwd, 'config', 'user.email', 't@t.invalid');
  git(cwd, 'config', 'user.name', 't');
  mkdirSync(join(cwd, '.skillator'));
  writeFileSync(join(cwd, '.skillator', 'team.md'), `# Team\n${team}\n- @asha: a@t.invalid\n- @sher: s@t.invalid\n`);
  writeFileSync(join(cwd, 'TICKETS.md'), FIX);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-qm', 'init');
  return cwd;
}

const T = ['--tester', 'ops-board=@sher', '--tester', 'skillator=@sher'];
const run = (cwd, args, env = {}) => spawnSync('node', [join(here, 'backfill-tags.mjs'), '--root', cwd, ...args], { cwd, encoding: 'utf8', env: { ...process.env, SKILLATOR_ME: '@asha', ...env } });
const commits = cwd => spawnSync('git', ['rev-list', '--count', 'HEAD'], { cwd, encoding: 'utf8' }).stdout.trim();

test('F280: dry-run lists every missing field with its evidence and writes nothing', () => {
  const cwd = repo(''); const before = readFileSync(join(cwd, 'TICKETS.md'), 'utf8');
  const r = run(cwd, T); assert.equal(r.status, 0, r.stderr);
  for (const re of [/^F1\s+app\s+ops-board\s+text: "Tickets tab"/m, /^F1\s+owner\s+@asha\s+stamp \(@cc-aaaa:asha:direct\)/m,
    /^F1\s+tester\s+@sher\s+app ops-board -> @sher/m, /^F2\s+app\s+skillator\s+text: /m,
    /^F2\s+owner\s+-\s+LISTED: @zed not in \.skillator\/team\.md/m, /^F2\s+priority\s+P3 \[priority-rule: default\]/m,
    /^F3\s+app\s+-\s+LISTED: no app keyword/m, /^F3\s+owner\s+@sher\s+\[by: @sher\]/m, /^F3\s+tester\s+-\s+LISTED: no tester rule/m,
    /^F7\s+app\s+-\s+LISTED/m, /^F7\s+owner\s+-\s+LISTED: no stamp or \[by:\]/m]) assert.match(r.stdout, re);
  assert.doesNotMatch(r.stdout, /^F1\s+priority|^F4\s|^F5\s|^F6\s/m);
  assert.equal(readFileSync(join(cwd, 'TICKETS.md'), 'utf8'), before); assert.equal(commits(cwd), '1');
});

test('F280: --apply writes through ticket-meta and queue, check-tickets, one board commit', () => {
  const cwd = repo(''); const r = run(cwd, [...T, '--apply']); assert.equal(r.status, 0, r.stdout + r.stderr);
  const line = id => readFileSync(join(cwd, 'TICKETS.md'), 'utf8').split('\n').find(l => l.includes(` ${id} — `));
  for (const s of ['[app: ops-board]', '[owner: @asha]', '[tester: @sher]', '[priority: P2]']) assert.ok(line('F1').includes(s), line('F1'));
  for (const s of ['[app: skillator]', '[tester: @sher]', '[priority: P3]', '[priority-rule: default]']) assert.ok(line('F2').includes(s), line('F2'));
  assert.ok(!line('F2').includes('[owner:')); assert.ok(line('F3').includes('[owner: @sher]')); assert.ok(!line('F3').includes('[app:'));
  assert.equal(line('F5'), '- [x] F5 — Done one (@cc-cccc:asha:direct)');
  assert.equal(commits(cwd), '2');
  assert.match(spawnSync('git', ['log', '-1', '--format=%s'], { cwd, encoding: 'utf8' }).stdout, /^board: backfill-tags/);
  assert.equal(spawnSync('git', ['status', '--porcelain', '-uno'], { cwd, encoding: 'utf8' }).stdout, '');
});

test('F280: a lead who is not me - NOTE in dry-run, owner rows refused on apply, the rest applied', () => {
  const cwd = repo('lead: @sher\n'); const d = run(cwd, T);
  assert.match(d.stdout, /NOTE: assign needs the lead @sher; you are @asha - 2 owner rows will be refused/);
  const r = run(cwd, [...T, '--apply']); assert.equal(r.status, 3);
  assert.match(r.stdout, /REFUSED F1 owner: /); assert.equal(commits(cwd), '2');
});

test('F280: apply refuses a dirty board; an unknown flag is usage', () => {
  const cwd = repo(''); appendFileSync(join(cwd, 'TICKETS.md'), '\n');
  assert.equal(run(cwd, [...T, '--apply']).status, 2); assert.equal(run(cwd, ['--nope']).status, 64);
});

test('F280: ticket-meta.ps1 honours SKILLATOR_BOARD_NO_COMMIT', { skip: process.platform !== 'win32' }, () => {
  const cwd = repo('');
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'ticket-meta.ps1'), 'assign-tester', 'F3', '@sher'], { cwd, encoding: 'utf8', env: { ...process.env, SKILLATOR_BOARD_NO_COMMIT: '1' } });
  assert.ok(readFileSync(join(cwd, 'TICKETS.md'), 'utf8').includes('[tester: @sher]')); assert.equal(commits(cwd), '1');
});

test('F280: --apply preserves existing session stamps and ignores non-skill dirs without SKILL.md', () => {
  const cwd = repo('');
  mkdirSync(join(cwd, 'plugin', 'skills', 'Microsoft'), { recursive: true });
  mkdirSync(join(cwd, 'plugin', 'skills', 'real-skill'), { recursive: true });
  writeFileSync(join(cwd, 'plugin', 'skills', 'real-skill', 'SKILL.md'), '# real-skill\n');
  appendFileSync(join(cwd, 'TICKETS.md'), '- [ ] F8 — Microsoft Graph sync [priority: P2] (@cu-db09:-:direct)\n- [ ] F9 — real-skill helper [priority: P2] (@cu-db09:-:direct)\n');
  git(cwd, 'add', 'TICKETS.md');
  git(cwd, 'commit', '-qm', 'add F8 F9');
  const r = run(cwd, [...T, '--apply'], { SKILLATOR_SESSION: '@cc-qapq', SKILLATOR_ME: '@asha' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = readFileSync(join(cwd, 'TICKETS.md'), 'utf8').split('\n');
  const f8 = lines.find(l => l.includes(' F8 — '));
  const f9 = lines.find(l => l.includes(' F9 — '));
  assert.ok(!f8.includes('[app: skillator]'), `non-skill dir Microsoft should not match: ${f8}`);
  assert.ok(f9.includes('[app: skillator]') && f9.includes('[tester: @sher]'), f9);
  assert.ok(f9.endsWith('(@cu-db09:-:direct)'), `original stamp must be preserved: ${f9}`);
  // Re-run dry-run: F9 must NOT falsely propose owner @asha from the runner's stamp
  const dry = run(cwd, T, { SKILLATOR_SESSION: '@cc-qapq', SKILLATOR_ME: '@asha' });
  assert.match(dry.stdout, /^F9\s+owner\s+-\s+LISTED: no stamp or \[by:\]/m);
});
