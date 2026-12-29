// A280: the Reconcile button has a time limit (120 s since A280; this test keeps the 30 s of before). The Claude Code pane runs the ps1 twin on Windows; the terminal
// board runs the sh twin when Git Bash started it. Both must end inside the limit on a board of the reported size.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TICKETS = 1300, RUNS = 69, LIMIT = 30_000;
const script = (ext) => fileURLToPath(new URL(`../scripts/ticket-meta.${ext}`, import.meta.url));
const TWINS = [['sh', 'sh', [script('sh')]]];
if (process.platform === 'win32') {
  TWINS.push(['ps1', join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script('ps1')]]);
}

let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'a280-'));
  mkdirSync(join(dir, '.skillator'));
  // every run names its own ticket as landed, and F1 as failed; only the last run lands F1
  const log = 'The stage log says what was done, one long line at a time.\n'.repeat(1400);
  for (let r = 1; r <= RUNS; r++) {
    writeFileSync(join(dir, '.skillator', `run-${String(r).padStart(4, '0')}-x.md`),
      `# RUN ${r}\n\n| # | stage | state | owner | heartbeat | landed |\n|---|---|---|---|---|---|\n`
      + `| 01 | F1 thing | ${r === RUNS ? 'x' : '!'} | b | - | sha${r} |\n| 2 | F${r + 1} thing | x | b | - | own${r} |\n${log}`);
  }
  const text = 'A long row, as real boards have them. '.repeat(61);
  writeFileSync(join(dir, 'TICKETS.md'), '# TICKETS\n\n' + Array.from({ length: TICKETS }, (_, i) => `- [~] F${i + 1} \u2014 ${text}\n`).join(''));
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' });
  git('init', '-q'); git('config', 'core.autocrlf', 'false'); git('add', '-A'); git('commit', '-q', '-m', 'init');
});
after(() => { if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

for (const [name, bin, args] of TWINS) {
  test(`A280: ${name} reconciles 3 MB, ${TICKETS} tickets and ${RUNS} run files inside the button's limit`, (t) => {
    const board = join(dir, 'TICKETS.md');
    assert.ok(statSync(board).size > 3_000_000, `the board has ${statSync(board).size} bytes`);
    const was = readFileSync(board, 'utf8'), start = Date.now();
    const r = spawnSync(bin, [...args, 'reconcile'], { cwd: dir, encoding: 'utf8', timeout: LIMIT, windowsHide: true });
    t.diagnostic(`${name}: ${Date.now() - start} ms`);
    assert.equal(r.error, undefined);
    assert.equal(r.status, 0, r.stderr);
    const run = (n) => `RUN-${String(n).padStart(4, '0')}`;
    const want = [`F1 [~] -> [c]  ${run(RUNS)} stage 1 landed sha${RUNS} - verify-shifu next`,
      ...Array.from({ length: RUNS }, (_, i) => `F${i + 2} [~] -> [c]  ${run(i + 1)} stage 2 landed own${i + 1} - verify-shifu next`)];
    assert.deepEqual(r.stdout.replace(/\r/g, '').trimEnd().split('\n'), want);
    assert.equal(readFileSync(board, 'utf8'), was, 'reconcile only proposes');
  });
}
