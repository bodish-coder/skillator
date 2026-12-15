// F284: relay-morpheus publish — auto-commit & push of TICKETS.md + run files
// (.md + .workflow.js), union merge for disjoint runs/tickets, colliding RUN-NNNN
// renumbering with (was RUN-<old>), and graceful offline/no-remote behavior.
// Tested across both relay-morpheus.sh and relay-morpheus.ps1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RELAY_PS1 = join(HERE, '..', 'hooks', 'relay-morpheus.ps1');
const RELAY_SH = join(HERE, '..', 'hooks', 'relay-morpheus.sh').replace(/\\/g, '/');

function findSh() {
  for (const c of ['C:\\Program Files\\Git\\bin\\sh.exe', 'C:\\Program Files\\Git\\usr\\bin\\sh.exe', 'sh']) {
    if (c !== 'sh' && !existsSync(c)) continue;
    const r = spawnSync(c, ['-c', 'echo ok'], { encoding: 'utf8' });
    if (r.status === 0 && (r.stdout || '').trim() === 'ok') return c;
  }
  return null;
}

const SH = findSh();
const KINDS = process.env.F284_KINDS
  ? process.env.F284_KINDS.split(',')
  : [...(SH ? ['sh'] : []), ...(process.platform === 'win32' ? ['ps1'] : [])];

const TEST_TMP = mkdtempSync(join(tmpdir(), 'f284-cfg-'));
const TEST_GITCONFIG = join(TEST_TMP, 'gitconfig').replace(/\\/g, '/');
writeFileSync(TEST_GITCONFIG, '[safe]\n\tdirectory = *\n', 'utf8');
process.on('exit', () => { try { rmSync(TEST_TMP, { recursive: true, force: true }); } catch {} });

function git(cwd, args, { allowFail = false } = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: TEST_GITCONFIG },
  });
  if (!allowFail) {
    assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  }
  return { status: r.status, out: (r.stdout || '').replace(/\r\n/g, '\n').trim(), err: (r.stderr || '').replace(/\r\n/g, '\n').trim() };
}

function runRelay(kind, cwd, args, extraEnv = {}) {
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: TEST_GITCONFIG,
    RELAY_WORKTREE: 'off',
    RELAY_TICKET_META: join(cwd, kind === 'sh' ? 'nope.sh' : 'nope.ps1').replace(/\\/g, '/'),
    ...extraEnv,
  };
  const r = kind === 'sh'
    ? spawnSync(SH, [RELAY_SH, ...args], { cwd, env, encoding: 'utf8' })
    : spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RELAY_PS1, ...args], { cwd, env, encoding: 'utf8' });
  return {
    status: r.status,
    out: (r.stdout || '').replace(/\r\n/g, '\n').trim(),
    err: (r.stderr || '').replace(/\r\n/g, '\n').trim(),
  };
}

function initGitUser(dir) {
  git(dir, ['config', 'user.name', 'tester']);
  git(dir, ['config', 'user.email', 'tester@example.invalid']);
  git(dir, ['config', 'core.autocrlf', 'false']);
}

function writePlanFiles(repoDir, idPad, slug, title, ticketId) {
  const skillDir = join(repoDir, '.skillator');
  mkdirSync(skillDir, { recursive: true });
  const runTag = `RUN-${idPad}`;
  const mdPath = join(skillDir, `run-${idPad}-${slug}.md`);
  const wfPath = join(skillDir, `run-${idPad}-${slug}.workflow.js`);
  const md = [
    `# ${runTag} - ${title}`,
    'plan: TICKETS.md',
    'started: 2026-12-15T09:00Z   updated: 2026-12-15T09:00Z',
    `branch: run/${runTag}-${slug}`,
    '',
    '## Stages',
    '| # | stage | state | owner | heartbeat | landed |',
    '|---|-------|-------|-------|-----------|--------|',
    `| 1 | ${ticketId}: ${title} |   | - | - | - |`,
    '',
  ].join('\n');
  const wf = [
    'export const meta = {',
    `  name: 'marathon-${runTag}',`,
    `  description: '${runTag} ${title} (sequential)',`,
    '  phases: [{ title: "Phase 1", detail: "' + ticketId + '" }],',
    '}',
    'const PLAN = {',
    `  run: '${runTag}',`,
    `  runWorktree: '.skillator/worktrees/${runTag}-${slug}',`,
    "  mode: 'sequential',",
    '  owners: [],',
    `  phases: [[{ stage: 1, code: 'AAAA', ticket: '${ticketId}', files: ['src/${slug}.js'], done: 'done', prompt: 'work on ${ticketId}' }]],`,
    '}',
    '',
  ].join('\n');
  writeFileSync(mdPath, md, 'utf8');
  writeFileSync(wfPath, wf, 'utf8');
  return { mdPath, wfPath, runTag };
}

function setupBareAndClones(prefix, cloneNames = ['alice', 'bob']) {
  const root = mkdtempSync(join(tmpdir(), `f284-${prefix}-`));
  const bare = join(root, 'origin.git');
  mkdirSync(bare, { recursive: true });
  git(bare, ['init', '-q', '--bare', '--initial-branch=main']);

  const seed = join(root, 'seed');
  mkdirSync(seed, { recursive: true });
  git(seed, ['init', '-q', '-b', 'main']);
  initGitUser(seed);
  writeFileSync(join(seed, 'TICKETS.md'), '# TICKETS\n\n## Features\n\n- [ ] F1 - base ticket\n', 'utf8');
  git(seed, ['add', 'TICKETS.md']);
  git(seed, ['commit', '-q', '-m', 'base']);
  const bareUrl = bare.replace(/\\/g, '/');
  git(seed, ['remote', 'add', 'origin', bareUrl]);
  git(seed, ['push', '-q', 'origin', 'main']);

  const clones = {};
  for (const name of cloneNames) {
    const dir = join(root, name);
    git(root, ['clone', '-q', bareUrl, dir]);
    initGitUser(dir);
    clones[name] = dir;
  }
  return { root, bare, clones, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function publishArgs(kind, id) {
  return kind === 'sh' ? ['publish', id] : ['-Mode', 'publish', '-Id', id];
}

for (const kind of KINDS) {
  test(`[${kind}] single clone with remote: publish commits and pushes TICKETS.md, run md, and workflow.js`, () => {
    const env = setupBareAndClones(`single-${kind}`, ['alice', 'bob']);
    try {
      const alice = env.clones.alice;
      const bob = env.clones.bob;
      writeFileSync(
        join(alice, 'TICKETS.md'),
        '# TICKETS\n\n## Features\n\n- [ ] F1 - base ticket\n- [ ] F2 - alice feature\n',
        'utf8'
      );
      writePlanFiles(alice, '0001', 'alice-plan', 'Alice plan', 'F2');

      const res = runRelay(kind, alice, publishArgs(kind, 'RUN-0001'));
      assert.equal(res.status, 0, `stderr=${res.err} stdout=${res.out}`);
      assert.match(res.out, /published: RUN-0001 \(\.skillator\/run-0001-alice-plan\.md\) -> origin\/main/);

      // Teammate pulls and immediately sees TICKETS.md + run md + workflow.js.
      git(bob, ['pull', '-q', 'origin', 'main']);
      assert.equal(existsSync(join(bob, '.skillator', 'run-0001-alice-plan.md')), true);
      assert.equal(existsSync(join(bob, '.skillator', 'run-0001-alice-plan.workflow.js')), true);
      assert.match(readFileSync(join(bob, 'TICKETS.md'), 'utf8'), /F2 - alice feature/);
    } finally {
      env.cleanup();
    }
  });

  test(`[${kind}] two clones, non-colliding runs (RUN-0001 & RUN-0002): union preserved on both clones`, () => {
    const env = setupBareAndClones(`union-${kind}`, ['alice', 'bob']);
    try {
      const { alice, bob } = env.clones;
      writeFileSync(
        join(alice, 'TICKETS.md'),
        '# TICKETS\n\n## Features\n\n- [ ] F1 - base ticket\n- [ ] F2 - alice feat\n',
        'utf8'
      );
      writePlanFiles(alice, '0001', 'alpha', 'Alpha run', 'F2');
      assert.equal(runRelay(kind, alice, publishArgs(kind, 'RUN-0001')).status, 0);

      writeFileSync(
        join(bob, 'TICKETS.md'),
        '# TICKETS\n\n## Features\n\n- [ ] F1 - base ticket\n- [ ] F3 - bob feat\n',
        'utf8'
      );
      writePlanFiles(bob, '0002', 'beta', 'Beta run', 'F3');
      const rBob = runRelay(kind, bob, publishArgs(kind, 'RUN-0002'));
      assert.equal(rBob.status, 0, `stderr=${rBob.err} stdout=${rBob.out}`);
      assert.match(rBob.out, /published: RUN-0002 \(\.skillator\/run-0002-beta\.md\) -> origin\/main/);

      git(alice, ['pull', '-q', 'origin', 'main']);
      for (const dir of [alice, bob]) {
        assert.equal(existsSync(join(dir, '.skillator', 'run-0001-alpha.md')), true);
        assert.equal(existsSync(join(dir, '.skillator', 'run-0001-alpha.workflow.js')), true);
        assert.equal(existsSync(join(dir, '.skillator', 'run-0002-beta.md')), true);
        assert.equal(existsSync(join(dir, '.skillator', 'run-0002-beta.workflow.js')), true);
        const board = readFileSync(join(dir, 'TICKETS.md'), 'utf8');
        assert.match(board, /F2 - alice feat/);
        assert.match(board, /F3 - bob feat/);
      }
    } finally {
      env.cleanup();
    }
  });

  test(`[${kind}] two clones, colliding RUN-0001 offline: keeps remote RUN-0001, renumbers local to RUN-0002 (was RUN-0001)`, () => {
    const env = setupBareAndClones(`collide-${kind}`, ['alice', 'bob']);
    try {
      const { alice, bob } = env.clones;

      // Alice plans RUN-0001 and publishes first.
      writeFileSync(
        join(alice, 'TICKETS.md'),
        '# TICKETS\n\n## Features\n\n- [ ] F1 - base ticket\n- [ ] F2 - alice feat\n',
        'utf8'
      );
      writePlanFiles(alice, '0001', 'alpha', 'Alpha run', 'F2');
      const rAlice = runRelay(kind, alice, publishArgs(kind, 'RUN-0001'));
      assert.equal(rAlice.status, 0, `stderr=${rAlice.err}`);

      // Bob offline also creates RUN-0001 (and colliding F2!).
      writeFileSync(
        join(bob, 'TICKETS.md'),
        '# TICKETS\n\n## Features\n\n- [ ] F1 - base ticket\n- [ ] F2 - bob feat\n',
        'utf8'
      );
      writePlanFiles(bob, '0001', 'beta', 'Beta run', 'F2');

      const rBob = runRelay(kind, bob, publishArgs(kind, 'RUN-0001'));
      assert.equal(rBob.status, 0, `stderr=${rBob.err} stdout=${rBob.out}`);
      assert.match(rBob.out, /map: RUN-0001 -> RUN-0002/);
      assert.match(rBob.out, /published: RUN-0002 \(\.skillator\/run-0002-beta\.md\) -> origin\/main/);

      // Remote's RUN-0001 is kept untouched; Bob's local run is now RUN-0002 with (was RUN-0001).
      assert.equal(existsSync(join(bob, '.skillator', 'run-0001-alpha.md')), true);
      assert.equal(existsSync(join(bob, '.skillator', 'run-0001-beta.md')), false);
      assert.equal(existsSync(join(bob, '.skillator', 'run-0002-beta.md')), true);
      assert.equal(existsSync(join(bob, '.skillator', 'run-0002-beta.workflow.js')), true);

      const alphaMd = readFileSync(join(bob, '.skillator', 'run-0001-alpha.md'), 'utf8');
      assert.match(alphaMd, /^# RUN-0001 - Alpha run/m);

      const betaMd = readFileSync(join(bob, '.skillator', 'run-0002-beta.md'), 'utf8');
      assert.match(betaMd, /^# RUN-0002 \(was RUN-0001\) - Beta run/m);
      assert.match(betaMd, /^branch: run\/RUN-0002-beta/m);

      const betaWf = readFileSync(join(bob, '.skillator', 'run-0002-beta.workflow.js'), 'utf8');
      assert.match(betaWf, /name: 'marathon-RUN-0002'/);
      assert.match(betaWf, /run: 'RUN-0002'/);

      // TICKETS.md kept remote F2 and renumbered Bob's F2 -> F3 (was F2).
      const board = readFileSync(join(bob, 'TICKETS.md'), 'utf8');
      assert.match(board, /- \[ \] F2 - alice feat/);
      assert.match(board, /- \[ \] F3 \(was F2\) - bob feat/);

      // Alice pulls and sees both runs cleanly.
      git(alice, ['pull', '-q', 'origin', 'main']);
      assert.equal(existsSync(join(alice, '.skillator', 'run-0001-alpha.md')), true);
      assert.equal(existsSync(join(alice, '.skillator', 'run-0002-beta.md')), true);
      assert.equal(existsSync(join(alice, '.skillator', 'run-0002-beta.workflow.js')), true);
    } finally {
      env.cleanup();
    }
  });

  test(`[${kind}] offline / no-remote repo: commits locally and exits 0 with clear note`, () => {
    const dir = mkdtempSync(join(tmpdir(), `f284-offline-${kind}-`));
    try {
      git(dir, ['init', '-q', '-b', 'main']);
      initGitUser(dir);
      writeFileSync(join(dir, 'TICKETS.md'), '# TICKETS\n\n- [ ] F1 - offline feat\n', 'utf8');
      git(dir, ['add', 'TICKETS.md']);
      git(dir, ['commit', '-q', '-m', 'base']);

      writePlanFiles(dir, '0001', 'local-only', 'Local run', 'F1');
      const res = runRelay(kind, dir, publishArgs(kind, 'RUN-0001'));
      assert.equal(res.status, 0, `stderr=${res.err} stdout=${res.out}`);
      assert.match(res.out, /note: run committed locally; push skipped \(no remote 'origin'\)/);

      // Verify the run files were committed locally.
      const st = git(dir, ['status', '--porcelain']).out;
      assert.equal(st, '');
      const log = git(dir, ['log', '-1', '--format=%s']).out;
      assert.match(log, /plan: RUN-0001/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
