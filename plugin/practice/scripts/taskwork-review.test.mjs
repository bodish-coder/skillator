import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const ps1 = resolve(here, 'taskwork.ps1');
const shScript = resolve(here, 'taskwork.sh');

const gitExe = 'git';

function setupRepo() {
  const root = mkdtempSync(join(tmpdir(), 'taskwork-review-test-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const env = {
    ...process.env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: '*',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
  const git = (args, options = {}) => {
    const res = spawnSync(gitExe, args, { cwd: repo, env, encoding: 'utf8', ...options });
    if (res.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
    }
    return res.stdout.trim();
  };

  git(['init', '-q']);
  git(['config', 'user.email', 'test@test.local']);
  git(['config', 'user.name', 'Tester']);
  git(['config', 'commit.gpgsign', 'false']);

  writeFileSync(join(repo, 'file.txt'), 'first line\n');
  git(['add', '-A']);
  git(['commit', '-qm', 'first commit']);
  const baseSha = git(['rev-parse', 'HEAD']);
  const baseShort = git(['rev-parse', '--short', 'HEAD']);

  writeFileSync(join(repo, 'file.txt'), 'first line\nsecond line\n');
  git(['add', '-A']);
  writeFileSync(
    join(repo, 'commit-msg.txt'),
    'second commit\n\nThis body line must appear in the review packet.\nIt is not part of --oneline output.\n',
  );
  git(['commit', '-F', 'commit-msg.txt']);
  const headSha = git(['rev-parse', 'HEAD']);
  const headShort = git(['rev-parse', '--short', 'HEAD']);

  const blobSha = git(['rev-parse', 'HEAD:file.txt']);
  const treeSha = git(['rev-parse', 'HEAD^{tree}']);

  const designFile = join(repo, 'design.md');
  writeFileSync(designFile, 'GOAL: verify review command\n');

  const taskworkDir = join(repo, '.taskwork');

  return { root, repo, env, baseSha, baseShort, headSha, headShort, blobSha, treeSha, designFile, taskworkDir };
}

function runPs1(ctx, args, extraEnv = {}) {
  const env = { ...ctx.env, ...extraEnv };
  return spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, ...args], {
    cwd: ctx.repo,
    env,
    encoding: 'utf8',
  });
}

function runSh(ctx, args, extraEnv = {}) {
  const env = { ...ctx.env, ...extraEnv };
  return spawnSync('sh', [shScript, ...args], {
    cwd: ctx.repo,
    env,
    encoding: 'utf8',
  });
}

function listReviewFiles(taskworkDir) {
  if (!existsSync(taskworkDir)) return [];
  return readdirSync(taskworkDir).filter(name => name.startsWith('review-') && name.endsWith('.md'));
}

// F291 plan-path marker may remain after a failed review; it is not a review packet.
function listUnexpectedTaskworkFiles(taskworkDir) {
  if (!existsSync(taskworkDir)) return [];
  return readdirSync(taskworkDir).filter(
    name => name !== 'plan-path' && !name.endsWith('.tmp') && !name.includes('.tmp.'),
  );
}

test('valid refs produce complete evidence atomically (PowerShell)', () => {
  const ctx = setupRepo();
  const res = runPs1(ctx, ['review', ctx.designFile, ctx.baseSha, ctx.headSha]);
  assert.equal(res.status, 0, `Failed with stderr: ${res.stderr}`);

  const packetPath = res.stdout.trim();
  assert.ok(existsSync(packetPath), `Packet file does not exist: ${packetPath}`);
  assert.equal(packetPath, join(ctx.taskworkDir, `review-${ctx.baseShort}-${ctx.headShort}.md`));

  const buf = readFileSync(packetPath);
  // Assert no UTF-8 BOM
  assert.ok(buf[0] !== 0xef || buf[1] !== 0xbb || buf[2] !== 0xbf, 'Must not emit UTF-8 BOM');

  const content = buf.toString('utf8');
  assert.ok(!content.includes('\r\n'), 'Must use LF line endings, not CRLF');
  assert.ok(content.endsWith('\n'), 'Must have trailing newline');

  assert.ok(content.includes('# Review package\n'));
  assert.ok(content.includes(`Base: ${ctx.baseSha}\n`));
  assert.ok(content.includes(`Head: ${ctx.headSha}\n`));
  assert.ok(content.includes('## Commits\n```\n'));
  assert.ok(content.includes('second commit\n'));
  assert.ok(
    content.includes('This body line must appear in the review packet.'),
    'review must use git log --format=medium (full message), not --oneline',
  );
  assert.ok(content.includes('## Stat\n```\n'));
  assert.ok(content.includes('file.txt'));
  assert.ok(content.includes('## Diff\n```diff\n'));
  assert.ok(content.includes('+second line\n'));
});

test('bad refs return nonzero and leave no review packet (PowerShell)', () => {
  const ctx = setupRepo();
  const res = runPs1(ctx, ['review', ctx.designFile, 'nosuchbase', ctx.headSha]);
  assert.notEqual(res.status, 0, 'Must exit nonzero for invalid base ref');
  assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'No review packet should remain');

  const res2 = runPs1(ctx, ['review', ctx.designFile, ctx.baseSha, 'nosuchhead']);
  assert.notEqual(res2.status, 0, 'Must exit nonzero for invalid head ref');
  assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'No review packet should remain');
});

test('noncommit blob ref returns nonzero and leaves no review packet (PowerShell)', () => {
  const ctx = setupRepo();
  const res = runPs1(ctx, ['review', ctx.designFile, ctx.baseSha, ctx.blobSha]);
  assert.notEqual(res.status, 0, 'Must exit nonzero for blob ref');
  assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'No review packet should remain');
});

test('noncommit tree ref returns nonzero and leaves no review packet (PowerShell)', () => {
  const ctx = setupRepo();
  const res = runPs1(ctx, ['review', ctx.designFile, ctx.treeSha, ctx.headSha]);
  assert.notEqual(res.status, 0, 'Must exit nonzero for tree ref');
  assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'No review packet should remain');
});

test('injected git log failure returns nonzero, leaves no review packet, cleans stale output (PowerShell)', () => {
  const ctx = setupRepo();
  const targetPacket = join(ctx.taskworkDir, `review-${ctx.baseShort}-${ctx.headShort}.md`);
  mkdirSync(ctx.taskworkDir, { recursive: true });
  writeFileSync(targetPacket, 'stale content that must be purged on error\n');

  // Create injected git wrapper in temp dir
  const injectDir = mkdtempSync(join(tmpdir(), 'inject-git-log-'));
  const gitPs1 = join(injectDir, 'git.ps1');
  writeFileSync(
    gitPs1,
    `param([Parameter(ValueFromRemainingArguments)]$args)\r\n` +
      `if ($args.Count -gt 0 -and $args[0] -eq 'log') {\r\n` +
      `  [Console]::Error.WriteLine('injected git log failure')\r\n` +
      `  exit 128\r\n` +
      `}\r\n` +
      `& 'C:\\Program Files\\Git\\cmd\\git.exe' @args\r\n` +
      `exit $LASTEXITCODE\r\n`
  );

  const res = runPs1(ctx, ['review', ctx.designFile, ctx.baseSha, ctx.headSha], {
    PATH: `${injectDir};${process.env.PATH}`,
  });
  assert.notEqual(res.status, 0, `Must exit nonzero when git log fails. Stderr: ${res.stderr}`);
  assert.ok(!existsSync(targetPacket), `Stale or partial packet must be removed on error. Stderr: ${res.stderr}`);
  assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'No review packet should remain');
});

test('injected git diff failure returns nonzero, leaves no review packet, cleans stale output (PowerShell)', () => {
  const ctx = setupRepo();
  const targetPacket = join(ctx.taskworkDir, `review-${ctx.baseShort}-${ctx.headShort}.md`);
  mkdirSync(ctx.taskworkDir, { recursive: true });
  writeFileSync(targetPacket, 'stale content that must be purged on error\n');

  const injectDir = mkdtempSync(join(tmpdir(), 'inject-git-diff-'));
  const gitPs1 = join(injectDir, 'git.ps1');
  writeFileSync(
    gitPs1,
    `param([Parameter(ValueFromRemainingArguments)]$args)\r\n` +
      `if ($args.Count -gt 0 -and $args[0] -eq 'diff') {\r\n` +
      `  [Console]::Error.WriteLine('injected git diff failure')\r\n` +
      `  exit 128\r\n` +
      `}\r\n` +
      `& 'C:\\Program Files\\Git\\cmd\\git.exe' @args\r\n` +
      `exit $LASTEXITCODE\r\n`
  );

  const res = runPs1(ctx, ['review', ctx.designFile, ctx.baseSha, ctx.headSha], {
    PATH: `${injectDir};${process.env.PATH}`,
  });
  assert.notEqual(res.status, 0, `Must exit nonzero when git diff fails. Stderr: ${res.stderr}`);
  assert.ok(!existsSync(targetPacket), `Stale or partial packet must be removed on error. Stderr: ${res.stderr}`);
  assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'No review packet should remain');
});

test('valid refs agree across shell and PowerShell when sh is available', (t) => {
  const ctx = setupRepo();
  const probe = spawnSync('sh', ['-c', 'exit 0'], { encoding: 'utf8' });
  if (probe.status !== 0) {
    t.skip('sh is not available on this platform/environment');
    return;
  }

  const resPs = runPs1(ctx, ['review', ctx.designFile, ctx.baseSha, ctx.headSha]);
  assert.equal(resPs.status, 0, `PS failed: ${resPs.stderr}`);
  const psPacket = resPs.stdout.trim();

  // Create clean design file in another dir so sh creates its own packet
  const shDir = join(ctx.root, 'sh-copy');
  mkdirSync(shDir);
  const shDesign = join(shDir, 'design.md');
  writeFileSync(shDesign, 'GOAL: verify review command\n');

  const resSh = runSh(ctx, ['review', shDesign, ctx.baseSha, ctx.headSha]);
  assert.equal(resSh.status, 0, `Sh failed: ${resSh.stderr}`);
  // Git sh on Windows prints an MSYS path (/tmp/...); node needs the native one
  const shPacket = process.platform === 'win32'
    ? spawnSync('cygpath', ['-w', resSh.stdout.trim()], { encoding: 'utf8' }).stdout.trim()
    : resSh.stdout.trim();

  const psBytes = readFileSync(psPacket);
  const shBytes = readFileSync(shPacket);
  assert.ok(psBytes.equals(shBytes), 'PowerShell review packet must agree byte-for-byte with shell packet');
});

// A193: the shell port fails the same inputs the PowerShell port does - bad,
// blob and tree refs and injected git log/diff failures exit nonzero and leave
// no review packet (a stale one is removed), so the two ports agree.
function shAvailable() {
  return spawnSync('sh', ['-c', 'exit 0'], { encoding: 'utf8' }).status === 0;
}

// A `git` earlier on PATH that fails one subcommand and runs the real git otherwise.
function injectGitSh(ctx, sub) {
  const realGit = spawnSync('sh', ['-c', 'command -v git'], { cwd: ctx.repo, env: ctx.env, encoding: 'utf8' }).stdout.trim();
  const dir = mkdtempSync(join(tmpdir(), `inject-sh-git-${sub}-`));
  writeFileSync(join(dir, 'git'),
    `#!/bin/sh\nif [ "$1" = "${sub}" ]; then echo "injected git ${sub} failure" >&2; exit 128; fi\nexec "${realGit}" "$@"\n`);
  chmodSync(join(dir, 'git'), 0o755);
  return { PATH: `${dir}${delimiter}${process.env.PATH}` };
}

for (const [name, refs] of [
  ['bad base', ctx => ['nosuchbase', ctx.headSha]],
  ['bad head', ctx => [ctx.baseSha, 'nosuchhead']],
  ['blob head', ctx => [ctx.baseSha, ctx.blobSha]],
  ['HEAD~1 and blob', ctx => ['HEAD~1', ctx.blobSha]],
  ['tree base', ctx => [ctx.treeSha, ctx.headSha]],
]) {
  test(`A193: ${name} - both ports exit nonzero and write no review packet`, (t) => {
    if (!shAvailable()) { t.skip('sh is not available'); return; }
    const ctx = setupRepo();
    const sh = runSh(ctx, ['review', ctx.designFile, ...refs(ctx)]);
    assert.notEqual(sh.status, 0, `sh must exit nonzero: ${sh.stdout}`);
    assert.match(sh.stderr, /bad ref/);
    assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'sh: no review packet');
    const ps = runPs1(ctx, ['review', ctx.designFile, ...refs(ctx)]);
    assert.notEqual(ps.status, 0, 'ps1 must exit nonzero');
    assert.deepEqual(listReviewFiles(ctx.taskworkDir), [], 'ps1: no review packet');
  });
}

for (const sub of ['log', 'diff']) {
  test(`A193: injected git ${sub} failure - sh exits nonzero, removes the stale packet, leaves no temp`, (t) => {
    if (!shAvailable()) { t.skip('sh is not available'); return; }
    const ctx = setupRepo();
    const target = join(ctx.taskworkDir, `review-${ctx.baseShort}-${ctx.headShort}.md`);
    mkdirSync(ctx.taskworkDir, { recursive: true });
    writeFileSync(target, 'stale content that must be purged on error\n');
    const res = runSh(ctx, ['review', ctx.designFile, ctx.baseSha, ctx.headSha], injectGitSh(ctx, sub));
    assert.notEqual(res.status, 0, `sh must exit nonzero when git ${sub} fails: ${res.stderr}`);
    assert.match(res.stderr, new RegExp(`git ${sub}`));
    assert.ok(!existsSync(target), 'stale packet removed');
    assert.deepEqual(listUnexpectedTaskworkFiles(ctx.taskworkDir), [], 'no packet and no temp file left');
  });
}
