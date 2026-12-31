// A307: the tools that write TICKETS.md beside ticket-meta hold its lock and never write over another
// program's change: archive-tickets.sh, renumber-tickets.sh, backfill-titles.mjs, publish-plan.mjs.
// The other program is a stub on PATH (sh) or a preload (node) that writes at the worst moment.
// Every case starts many programs. Two lanes, each with its own log and exit code, take half the time:
//   node --test --test-name-pattern "^renumber" <this file>    and    node --test --test-skip-pattern "^renumber" <this file>
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withLock } from '../../skills/queue-jarvis/scripts/board-lock.mjs';

const plugin = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
const posix = p => p.replaceAll('\\', '/');
const script = name => posix(join(plugin, 'practice', 'scripts', name));
const OTHER = '- [ ] B77 - written by another session\n';
const HOLDER = '4242 ps1\n';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'a307-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  writeFileSync(join(dir, 'gitconfig'), '[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'), HOME: dir, TICKET_META_LOCK_WAIT: '1' };
  delete env.BOARD_LOCK_ME;
  const cwd = join(dir, 'r');
  mkdirSync(cwd);
  const run = (cmd, args, extra = {}, at = cwd) => spawnSync(cmd, args, { cwd: at, env: { ...env, ...extra }, encoding: 'utf8' });
  const git = (...args) => { const r = run('git', args); assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
  const file = name => join(cwd, name);
  const read = name => existsSync(file(name)) ? readFileSync(file(name), 'utf8') : null;
  // sh <args> with <cmd> stubbed: the real command, then <after>, once, when its arguments match <when>
  const stubbed = (cmds, when, after, ...args) => {
    const bin = mkdtempSync(join(dir, 'bin-'));
    for (const cmd of cmds) writeFileSync(join(bin, cmd), `#!/bin/sh
PATH=$A307_PATH; export PATH
${cmd} "$@"; rc=$?
case "$*" in ${when}) [ -e "\${0%/*}/done" ] || { : > "\${0%/*}/done"; ${after}; } ;; esac
exit $rc
`, { mode: 0o755 });
    return run('sh', ['-c', 'A307_PATH=$PATH; export A307_PATH; PATH="$(cd "$1" && pwd):$PATH"; shift; exec sh "$@"', 'sh', posix(bin), ...args]);
  };
  return { dir, cwd, run, git, file, read, stubbed };
}
const append = `printf '${OTHER.trim().replace('- ', '%s ')}\\n' - >> TICKETS.md`;
const steal = `printf '4242 ps1\\n' > TICKETS.md.lock`;
const clean = f => assert.deepEqual(readdirSync(f.cwd).filter(n => /\.tmp|\.lock$/.test(n)), [], 'a temp file or our lock is left');

test('board-lock.sh is ticket-meta.sh\'s lock, line for line', () => {
  const lock = readFileSync(script('board-lock.sh'), 'utf8');
  const code = lock.slice(lock.indexOf('board_lock() {'));
  assert.ok(readFileSync(join(plugin, 'skills/tickets-zordon/scripts/ticket-meta.sh'), 'utf8').includes(code), 'the two copies differ - change both');
});

test('board-lock.mjs: an empty BOARD_LOCK_ME never matches a lock file without a name', t => {
  const f = fixture(t), was = process.env.BOARD_LOCK_ME;
  writeFileSync(f.file('TICKETS.md.lock'), '\n');
  process.env.BOARD_LOCK_ME = '';
  try { assert.throws(() => withLock(f.file('TICKETS.md'), 'busy', () => {}), /busy/); }
  finally { if (was === undefined) delete process.env.BOARD_LOCK_ME; else process.env.BOARD_LOCK_ME = was; }
});

// ---- archive-tickets.sh
const BOARD = '# TICKETS\n\n## Bugs\n\n- [x] B1 - old done\n- [ ] B2 - open\n';
const ARCHIVE = '# Archive\n\n## Bugs\n\n- [x] B9 - older\n';
function archiveFixture(t, hasArchive, board = BOARD) {
  const f = fixture(t);
  f.git('init', '-q', '-b', 'main');
  writeFileSync(f.file('TICKETS.md'), board);
  if (hasArchive) writeFileSync(f.file('TICKETS-archive.md'), ARCHIVE);
  const old = `@${Math.floor(Date.now() / 1000) - 40 * 86400} +0000`;
  f.git('add', '-A');
  assert.equal(f.run('git', ['commit', '-qm', 'old'], { GIT_AUTHOR_DATE: old, GIT_COMMITTER_DATE: old }).status, 0);
  return f;
}
for (const hasArchive of [false, true]) {
  const was = hasArchive ? ARCHIVE : null, name = hasArchive ? 'with an archive' : 'first archive';
  test(`archive-tickets: a change between its two writes is kept and the archive goes back (${name})`, t => {
    const f = archiveFixture(t, hasArchive);
    const r = f.stubbed(['cp', 'mv'], '*TICKETS-archive.md', append, script('archive-tickets.sh'));
    assert.equal(f.read('TICKETS.md'), BOARD + OTHER);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /nothing was written, run it again/);
    assert.equal(f.read('TICKETS-archive.md'), was);
    clean(f);
  });
}
test('archive-tickets: a lock lost between its two writes takes the archive back', t => {
  const f = archiveFixture(t, true);
  const r = f.stubbed(['cp', 'mv'], '*TICKETS-archive.md', steal, script('archive-tickets.sh'));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual([f.read('TICKETS.md'), f.read('TICKETS-archive.md'), f.read('TICKETS.md.lock')], [BOARD, ARCHIVE, HOLDER]);
});
test('archive-tickets: a change while the texts are made writes neither file', t => {
  const f = archiveFixture(t, true);
  const r = f.stubbed(['awk'], '*movef=*', append, script('archive-tickets.sh'));
  assert.equal(f.read('TICKETS.md'), BOARD + OTHER);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(f.read('TICKETS-archive.md'), ARCHIVE);
  clean(f);
});
test('archive-tickets: a line added to the archive while the texts are made is kept, and neither file is written', t => {
  const f = archiveFixture(t, true), line = '- [x] B88 - archived by another session';
  const r = f.stubbed(['awk'], '*movef=*', `echo '${line}' >> TICKETS-archive.md`, script('archive-tickets.sh'));
  assert.equal(f.read('TICKETS-archive.md'), `${ARCHIVE}${line}\n`);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /TICKETS-archive\.md meanwhile; nothing was written, run it again/);
  assert.equal(f.read('TICKETS.md'), BOARD);
  clean(f);
});
test('archive-tickets: a board without a final newline is archived too', t => {
  const f = archiveFixture(t, false, BOARD.trimEnd());
  const r = f.run('sh', [script('archive-tickets.sh')]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.read('TICKETS.md'), BOARD.replace('- [x] B1 - old done\n', ''));
  assert.match(f.read('TICKETS-archive.md'), /\] B1 - old done/);
  assert.match(r.stdout, /board   6 -> 5 lines \(6 = 5 kept \+ 1 moved \+ 0 blank/);
});
test('archive-tickets: a change during the walk through git is archived around, not lost; a held lock is refused', t => {
  const f = archiveFixture(t, false);
  writeFileSync(f.file('TICKETS.md.lock'), HOLDER);
  const held = f.run('sh', [script('archive-tickets.sh')]);
  assert.equal(held.status, 1, held.stdout + held.stderr);
  assert.match(held.stderr, /is locked by '4242 ps1'/);
  assert.deepEqual([f.read('TICKETS.md'), f.read('TICKETS-archive.md'), f.read('TICKETS.md.lock')], [BOARD, null, HOLDER]);
  rmSync(f.file('TICKETS.md.lock'));
  const r = f.stubbed(['git'], '*" log "*', append, script('archive-tickets.sh'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.read('TICKETS.md'), BOARD.replace('- [x] B1 - old done\n', '') + OTHER);
  assert.match(f.read('TICKETS-archive.md'), /\] B1 - old done/);
  clean(f);
});

// ---- renumber-tickets.sh
const BASE = '# TICKETS\n\n## Bugs\n\n- [ ] B1 - one\n\n## Features\n\n- [ ] F1 - one\n';
// main and feat both took F2, on lines git merges by itself
function mergeFixture(t) {
  const f = fixture(t);
  f.git('init', '-q', '-b', 'main');
  writeFileSync(f.file('TICKETS.md'), BASE);
  // git's order is by byte: 0-notes.md is before TICKETS.md, a-notes.md after it
  for (const n of ['0-notes.md', 'a-notes.md']) writeFileSync(f.file(n), 'notes\n');
  f.git('add', '-A'); f.git('commit', '-qm', 'base');
  f.git('switch', '-qc', 'feat');
  writeFileSync(f.file('TICKETS.md'), BASE.replace('- [ ] B1 - one\n', '- [ ] B1 - one\n- [ ] F2 - theirs\n'));
  for (const n of ['0-notes.md', 'a-notes.md']) writeFileSync(f.file(n), 'notes\nF2 is theirs\n');
  f.git('commit', '-qam', 'feat F2');
  f.git('switch', '-q', 'main');
  appendFileSync(f.file('TICKETS.md'), '- [ ] F2 - ours\n');
  f.git('commit', '-qam', 'main F2');
  return f;
}
// a refused run keeps the numbers that it took, so the next one can be higher
const moved = f => {
  const id = /(F[3-5]) \(was F2\) - theirs/.exec(f.read('TICKETS.md'))?.[1];
  assert.ok(id, f.read('TICKETS.md'));
  for (const n of ['0-notes.md', 'a-notes.md']) assert.match(f.read(n), new RegExp(`^${id} is theirs$`, 'm'), n);
};
const notMoved = f => { for (const [n, re] of [['TICKETS.md', /F2 - theirs/], ['0-notes.md', /F2 is theirs/], ['a-notes.md', /F2 is theirs/]]) assert.match(f.read(n), re); };

test('renumber-tickets: a change made meanwhile is kept, no file is written; the next run works in the open merge', t => {
  const f = mergeFixture(t);
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  for (const [does, lock] of [[append, null], [steal, HOLDER]]) {
    const before = f.read('TICKETS.md');
    const r = f.stubbed(['awk'], '*board=1*', does, script('renumber-tickets.sh'));
    assert.equal(f.read('TICKETS.md'), before + (does === append ? OTHER : ''));
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /nothing was written, run it again/);
    notMoved(f);
    assert.equal(f.read('TICKETS.md.lock'), lock);
    rmSync(f.file('TICKETS.md.lock'), { force: true });
  }
  const r = f.run('sh', [script('renumber-tickets.sh')]);
  assert.equal(r.status, 0, r.stderr);
  moved(f);
  clean(f);
});

test('renumber-tickets: a line added to another file after its text was made is kept, and its references move', t => {
  const f = mergeFixture(t);
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  const r = f.stubbed(['awk'], '*board=1*', "echo 'a line of another session' >> 0-notes.md", script('renumber-tickets.sh'));
  assert.match(f.read('0-notes.md'), /a line of another session/);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  moved(f);
  clean(f);
});

test('renumber-tickets: a file that never stops changing is left alone and named', t => {
  const f = mergeFixture(t);
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  const r = f.stubbed(['awk'], '*rowsf=*', `echo more >> 0-notes.md; rm -f "\${0%/*}/done"`, script('renumber-tickets.sh'));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /unresolved: 0-notes\.md:2: F2 is theirs/);
  assert.match(r.stderr, /0-notes\.md changes all the time; it was not written/);
  assert.match(f.read('0-notes.md'), /^notes\nF2 is theirs\n(more\n)+$/);
  assert.match(f.read('TICKETS.md'), /F3 \(was F2\) - theirs/);
  assert.match(f.read('a-notes.md'), /F3 is theirs/);
});

test('renumber-tickets: a signal after the board is written waits for the other files', t => {
  const f = mergeFixture(t);
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  f.stubbed(['git'], '"add -- TICKETS.md"', 'kill -TERM $PPID', script('renumber-tickets.sh'));
  moved(f);
  clean(f);
});

test('renumber-tickets: a file name is data, not a sed program', t => {
  const f = mergeFixture(t), name = '#;w ran;#.md';
  f.git('switch', '-q', 'feat');
  writeFileSync(f.file(name), 'F2 is theirs\n');
  f.git('add', '-A'); f.git('commit', '-qm', 'a name from a branch');
  f.git('switch', '-q', 'main');
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  const r = f.run('sh', [script('renumber-tickets.sh')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes(`renumbered: ${name}:1`), r.stdout);
  assert.deepEqual(readdirSync(f.cwd).filter(n => n.startsWith('ran')), []);
  moved(f);
});

test('renumber-tickets: a held lock stops a colliding merge commit and nothing else; a caller that holds it is no deadlock', t => {
  const f = mergeFixture(t), lock = f.file('TICKETS.md.lock');
  assert.equal(f.run('sh', [script('renumber-tickets.sh'), '--install']).status, 0);
  writeFileSync(lock, HOLDER);
  // ticket-meta commits its board edit while it holds the lock: the hook has no merge and takes no lock
  appendFileSync(f.file('TICKETS.md'), '- [ ] F1a - part\n');
  f.git('commit', '-qm', 'board: x', '--', 'TICKETS.md');
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  // ... and in an open merge git refuses that commit before any hook
  assert.match(f.run('git', ['commit', '-qm', 'board: y', '--', 'TICKETS.md']).stderr, /partial commit during a merge/);
  const no = f.run('git', ['commit', '-q', '--no-edit']);
  assert.notEqual(no.status, 0);
  assert.match(no.stderr, /is locked by '4242 ps1'/);
  notMoved(f);
  const yes = f.run('git', ['commit', '-q', '--no-edit'], { BOARD_LOCK_ME: HOLDER.trim() });
  assert.equal(yes.status, 0, yes.stderr);
  assert.equal(f.read('TICKETS.md.lock'), HOLDER);
  moved(f);
  assert.match(f.git('show', 'HEAD:TICKETS.md'), /F[3-5] \(was F2\)/);
});

test('renumber-tickets: post-merge refused by a held lock says how to run it again, and that run folds the merge', t => {
  const f = mergeFixture(t), lock = f.file('TICKETS.md.lock');
  assert.equal(f.run('sh', [script('renumber-tickets.sh'), '--install']).status, 0);
  writeFileSync(lock, HOLDER);
  const r = f.run('git', ['merge', '-q', '--no-edit', 'feat']);
  assert.match(r.stderr, /is locked by '4242 ps1'/);
  const again = /run: sh '([^']+)' --hook post-merge/.exec(r.stderr);
  assert.ok(again, r.stderr);
  notMoved(f);
  rmSync(lock);
  assert.equal(f.run('sh', [again[1], '--hook', 'post-merge']).status, 0);
  moved(f);
  assert.match(f.git('show', 'HEAD:TICKETS.md'), /F[3-5] \(was F2\)/);
  assert.match(f.git('log', '-1', '--format=%B'), /^map: F2 -> F[3-5]$/m);
  assert.equal(f.git('rev-parse', 'HEAD^2'), f.git('rev-parse', 'feat'));
  assert.equal(f.git('status', '--porcelain'), '');
});

test('renumber-tickets: a fast-forward onto a merge under a held lock (board-fresh) waits for nothing, names the duplicate, and its command repairs it', t => {
  const f = mergeFixture(t);
  f.git('switch', '-qc', 'theirs');
  f.git('merge', '-q', '--no-edit', 'feat');         // a clone that was never armed: F2 twice
  f.git('switch', '-q', 'main');
  assert.equal(f.run('sh', [script('renumber-tickets.sh'), '--install']).status, 0);
  writeFileSync(f.file('TICKETS.md.lock'), HOLDER);
  const r = f.run('git', ['merge', '-q', '--ff-only', 'theirs']);
  assert.equal(f.git('rev-parse', 'HEAD'), f.git('rev-parse', 'theirs'));
  assert.doesNotMatch(r.stderr, /is locked/);
  assert.match(r.stderr, /WARNING.*F2/);
  const fix = /run: sh '([^']+)' --merged (\w+)/.exec(r.stderr);
  assert.ok(fix, r.stderr);
  rmSync(f.file('TICKETS.md.lock'));
  const done = f.run('sh', [fix[1], '--merged', fix[2]]);
  assert.equal(done.status, 0, done.stdout + done.stderr);
  moved(f);
  f.git('commit', '-qm', 'renumber');
  assert.equal(f.git('rev-parse', 'HEAD^'), f.git('rev-parse', 'theirs'));   // the published merge stays
});

// A313: a row edited after the published merge
for (const [who, edit] of [['ours', [['[ ] F2 - ours', '[x] F2 - ours']]], ['theirs', [['[ ] F2 - theirs', '[~] F2 - theirs']]], ['both', [['[ ] F2 - ours', '[x] F2 - ours'], ['[ ] F2 - theirs', '[~] F2 - theirs']]]]) {
  test(`renumber-tickets: --merged after a later edit of ${who === 'both' ? 'both rows says so and writes nothing' : `the row of ${who}`}`, t => {
    const f = mergeFixture(t);
    f.git('merge', '-q', '--no-edit', 'feat');
    const merge = f.git('rev-parse', 'HEAD');
    const board = edit.reduce((text, [a, b]) => text.replace(a, b), f.read('TICKETS.md'));
    writeFileSync(f.file('TICKETS.md'), board);
    f.git('commit', '-qam', 'later');
    const r = f.run('sh', [script('renumber-tickets.sh'), '--merged', merge]);
    if (who === 'both') {
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /both rows of F2 were edited after the merge; nothing was written/);
      assert.equal(f.git('status', '--porcelain'), '');
      return;
    }
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(f.read('TICKETS.md'), board.replace('F2 - theirs', 'F3 (was F2) - theirs'));
    for (const n of ['0-notes.md', 'a-notes.md']) assert.match(f.read(n), /^F3 is theirs$/m);
  });
}

const CHECK = ' (check: it can be the ID of either side)';
// A314: a row archived after the published merge; an archived row is closed first, so it is edited too
for (const [who, id, closed] of [['theirs', 'F3 (was F2)', true], ['theirs', 'F3 (was F2)', false], ['ours', 'F2', true]]) {
  test(`renumber-tickets: --merged with the row of ${who} in the archive${closed ? ', closed first' : ''} leaves no double ID and no wrong reference`, t => {
    const f = mergeFixture(t), row = `- [ ] F2 - ${who}\n`, archived = closed ? row.replace('[ ]', '[x]') : row;
    f.git('merge', '-q', '--no-edit', 'feat');
    const merge = f.git('rev-parse', 'HEAD');
    const board = f.read('TICKETS.md').replace(row, '');
    writeFileSync(f.file('TICKETS.md'), board);
    writeFileSync(f.file('TICKETS-archive.md'), `# Archive\n\n${archived}- [x] B9 - see F2\n`);
    f.git('add', '-A'); f.git('commit', '-qm', 'archived');
    const r = f.run('sh', [script('renumber-tickets.sh'), '--merged', merge]);
    if (who === 'theirs') {
      // "B9 - see F2" is of neither side: named for a person, and all else is done
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.deepEqual(r.stdout.split('\n').filter(l => /^unresolved/.test(l)), [`unresolved: TICKETS-archive.md:4: - [x] B9 - see F2${CHECK}`]);
      assert.equal(f.read('TICKETS.md'), board);
      assert.equal(f.read('TICKETS-archive.md'), `# Archive\n\n${archived.replace('F2', id)}- [x] B9 - see F2\n`);
    } else {
      assert.equal(f.read('TICKETS.md'), board.replace('F2 - theirs', 'F3 (was F2) - theirs'));
      assert.match(f.read('TICKETS-archive.md'), /^- \[x\] F2 - ours$/m);
    }
    for (const n of ['0-notes.md', 'a-notes.md']) assert.match(f.read(n), /^F3 is theirs$/m);
  });
}

// A315: what stays behind after a merge that is published already
const mergedFixture = (t, before = () => {}) => {
  const f = mergeFixture(t);
  before(f);
  f.git('merge', '-q', '--no-edit', 'feat');
  const merge = f.git('rev-parse', 'HEAD');
  return { f, again: () => f.run('sh', [script('renumber-tickets.sh'), '--merged', merge]) };
};
const unresolved = r => r.stdout.split('\n').filter(l => /^unresolved/.test(l)).sort();
test('renumber-tickets: --merged names each later line with an old ID, does not write it, and says so again; lines that are ours are not named', t => {
  const { f, again } = mergedFixture(t, f => {
    appendFileSync(f.file('TICKETS.md'), '- [ ] B8 - ours, needs F2\n');
    writeFileSync(f.file('ours.md'), 'F2 is ours\n');
    f.git('add', '-A'); f.git('commit', '-qm', 'ours');
  });
  const later = { 'later.md': 'F2 later\nnot F20, not AF2\n', 'ours.md': 'F2 is ours\nmore\n', 'l\u00e4ter.md': 'F2 also\n' };
  for (const [n, text] of Object.entries(later)) writeFileSync(f.file(n), text);
  appendFileSync(f.file('0-notes.md'), 'F2 stage two\n');
  // both rows of ours are closed later: they are still ours
  writeFileSync(f.file('TICKETS.md'), f.read('TICKETS.md').replace('[ ] B8', '[x] B8').replace('[ ] F2 - ours', '[x] F2 - ours'));
  f.git('add', '-A'); f.git('commit', '-qm', 'later');
  const want = [`0-notes.md:3: F2 stage two`, 'later.md:1: F2 later', 'l\u00e4ter.md:1: F2 also'].map(l => `unresolved: ${l}${CHECK}`).sort();
  const first = again();
  assert.deepEqual(unresolved(first), want, first.stdout + first.stderr);
  assert.equal(first.status, 1);
  assert.match(f.read('TICKETS.md'), /F3 \(was F2\) - theirs/);
  for (const [n, text] of Object.entries(later)) assert.equal(f.read(n), text);
  f.git('commit', '-qam', 'renumber');
  const second = again();
  assert.deepEqual(unresolved(second), want, second.stdout + second.stderr);
  assert.equal(second.status, 1);
  assert.doesNotMatch(second.stdout, /no colliding|map:/);
  assert.equal(f.git('status', '--porcelain'), '');
  // repaired: the next run is content
  for (const n of ['later.md', 'l\u00e4ter.md', '0-notes.md']) writeFileSync(f.file(n), f.read(n).replaceAll('F2', 'F3'));
  const third = again();
  assert.deepEqual([third.status, third.stdout], [0, 'no colliding ticket IDs\n'], third.stderr);
});
test('renumber-tickets: --merged names a line that both sides added, and a closed row of theirs that names the old ID without "check"', t => {
  const { f, again } = mergedFixture(t, f => {
    writeFileSync(f.file('same.md'), 'see F2\n'); f.git('add', '-A'); f.git('commit', '-qm', 'same');
    f.git('switch', '-q', 'feat');
    writeFileSync(f.file('same.md'), 'see F2\n');
    writeFileSync(f.file('TICKETS.md'), f.read('TICKETS.md').replace('- [ ] F2 - theirs\n', '- [ ] F2 - theirs\n- [ ] F7 - theirs, needs F2\n'));
    f.git('add', '-A'); f.git('commit', '-qm', 'same'); f.git('switch', '-q', 'main');
  });
  writeFileSync(f.file('TICKETS.md'), f.read('TICKETS.md').replace('[ ] F7', '[x] F7'));
  f.git('commit', '-qam', 'close F7');
  const r = again();
  assert.deepEqual(unresolved(r).map(l => l.replace(/:\d+:/, ':')), ['unresolved: TICKETS.md: - [x] F7 - theirs, needs F2', `unresolved: same.md: see F2${CHECK}`], r.stdout + r.stderr);
  assert.equal(r.status, 1);
  assert.equal(f.read('same.md'), 'see F2\n');
});
test('renumber-tickets: the hooks do not stop for a local change that names an old ID', t => {
  const f = mergeFixture(t);
  writeFileSync(f.file('mine.md'), 'mine\n'); f.git('add', '-A'); f.git('commit', '-qm', 'mine');
  assert.equal(f.run('sh', [script('renumber-tickets.sh'), '--install']).status, 0);
  writeFileSync(f.file('mine.md'), 'F2 is ours\n');
  const r = f.run('git', ['merge', '-q', '--no-edit', 'feat']);
  assert.match(r.stderr, /folded into merge commit/);
  assert.doesNotMatch(r.stderr, /unresolved/);
  assert.equal(f.git('status', '--porcelain'), 'M mine.md');   // git() trims
});
for (const autocrlf of ['false', 'true']) test(`renumber-tickets: line ends stay as they are, with core.autocrlf ${autocrlf}`, t => {
  const f = mergeFixture(t), crlf = s => s.replaceAll('\n', '\r\n');
  f.git('switch', '-q', 'feat');
  writeFileSync(f.file('mixed.md'), 'one\nF2 lf\n');
  f.git('add', '-A'); f.git('commit', '-qm', 'mixed'); f.git('switch', '-q', 'main');
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  f.git('config', 'core.autocrlf', autocrlf);
  const text = { 'TICKETS.md': crlf(f.read('TICKETS.md')), '0-notes.md': crlf(f.read('0-notes.md')).trimEnd(), 'a-notes.md': f.read('a-notes.md'), 'mixed.md': 'one\r\nF2 lf\nlast\r\n' };
  for (const [n, s] of Object.entries(text)) writeFileSync(f.file(n), s);
  f.git('add', '-A');
  const r = f.run('sh', [script('renumber-tickets.sh')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(f.read('TICKETS.md'), text['TICKETS.md'].replace('F2 - theirs', 'F3 (was F2) - theirs'));
  for (const n of ['0-notes.md', 'a-notes.md', 'mixed.md']) assert.equal(f.read(n), text[n].replace('F2', 'F3'), n);
});
for (const [what, copy, edit] of [['as it is', '- [ ] F2 - theirs\n', s => s], ['closed', '- [x] F2 - theirs\n', s => s], ['closed, with our row edited', '- [x] F2 - theirs\n', s => s.replace('[ ] F2 - ours', '[~] F2 - ours')]]) {
  test(`renumber-tickets: --merged with the row of theirs on the board and in the archive (${what}) is refused, and both are named`, t => {
    const { f, again } = mergedFixture(t);
    writeFileSync(f.file('TICKETS.md'), edit(f.read('TICKETS.md')));
    writeFileSync(f.file('TICKETS-archive.md'), `# Archive\n\n${copy}`);
    f.git('add', '-A'); f.git('commit', '-qm', 'twice');
    const r = again();
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(r.stderr.includes('TICKETS.md:6: - [ ] F2 - theirs') && r.stderr.includes(`TICKETS-archive.md:3: ${copy.trim()}`), r.stderr);
    assert.match(r.stderr, /nothing was written/);
    assert.equal(r.stdout, '');
    assert.equal(f.git('status', '--porcelain'), '');
  });
}
test('renumber-tickets: in an open merge too, an incoming row that is there twice is refused', t => {
  const f = mergeFixture(t);
  f.git('switch', '-q', 'feat');
  writeFileSync(f.file('TICKETS-archive.md'), '# Archive\n\n- [ ] F2 - theirs\n');
  f.git('add', '-A'); f.git('commit', '-qm', 'twice'); f.git('switch', '-q', 'main');
  f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
  const r = f.run('sh', [script('renumber-tickets.sh')]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /TICKETS\.md:6: .*TICKETS-archive\.md:3: .*nothing was written/);
  notMoved(f);
});
for (const hook of ['pre-commit', 'post-merge']) test(`renumber-tickets: ${hook} keeps a staged TICKETS.md.lock out of the merge commit`, t => {
  const f = mergeFixture(t);
  if (hook === 'pre-commit') {
    assert.equal(f.run('sh', [script('renumber-tickets.sh'), '--install']).status, 0);
    f.git('merge', '-q', '--no-ff', '--no-commit', 'feat');
    writeFileSync(f.file('TICKETS.md.lock'), HOLDER); f.git('add', '-A'); rmSync(f.file('TICKETS.md.lock'));
    f.git('commit', '-q', '--no-edit');
  } else {
    f.git('merge', '-q', '--no-edit', 'feat');
    // git add -A of another program, while our run holds the lock
    const r = f.stubbed(['awk'], '*rowsf=*', 'git add TICKETS.md.lock', script('renumber-tickets.sh'), '--hook', 'post-merge');
    assert.match(r.stderr, /folded into merge commit/, r.stdout + r.stderr);
  }
  assert.equal(f.git('rev-parse', 'HEAD^2'), f.git('rev-parse', 'feat'));
  assert.doesNotMatch(f.git('ls-tree', '--name-only', 'HEAD'), /\.lock/);
  assert.match(f.git('show', 'HEAD:TICKETS.md'), /\(was F2\) - theirs/);
  assert.equal(f.git('status', '--porcelain'), '');
});

// ---- board-fresh, the two twins
for (const twin of ['sh', ...(process.platform === 'win32' ? ['ps1'] : [])]) test(`board-fresh.${twin}: shows the warning for a duplicate ID after its fast-forward`, t => {
  const f = mergeFixture(t);
  f.git('switch', '-qc', 'theirs');
  f.git('merge', '-q', '--no-edit', 'feat');
  f.git('switch', '-q', 'main');
  f.git('branch', '-q', '-u', 'theirs');
  assert.equal(f.run('sh', [script('renumber-tickets.sh'), '--install']).status, 0);
  const r = twin === 'sh' ? f.run('sh', [script('board-fresh.sh')])
    : f.run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script('board-fresh.ps1')]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^board-fresh: fast-forwarded main to theirs \(was 2 behind\)\r?\nrenumber-tickets\.sh: WARNING.*F2.*\r?\nrenumber-tickets\.sh: run: sh '.+' --merged \w+ && git commit/);
});

// ---- the node tools
const preload = (f, body) => {
  const path = join(f.dir, 'other.mjs');
  writeFileSync(path, `import fs from 'node:fs'; import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module';
let done = false; const write = () => { if (!done) { done = true; fs.appendFileSync('TICKETS.md', ${JSON.stringify(OTHER)}); } };
${body}; syncBuiltinESMExports();`);
  return ['--import', pathToFileURL(path).href];
};

test('backfill-titles --apply: a change made meanwhile is kept; a held lock is refused', t => {
  const f = fixture(t), tool = join(plugin, 'skills/tickets-zordon/scripts/backfill-titles.mjs');
  const board = '# TICKETS\n\n- [ ] F2 — A very long description without a delimiter that goes on well past sixty characters in total\n';
  writeFileSync(f.file('TICKETS.md'), board);
  const other = preload(f, `const read = fs.readFileSync; fs.readFileSync = (p, ...a) => { const r = read(p, ...a); if (String(p).endsWith('TICKETS.md')) write(); return r; }`);
  const lost = f.run(process.execPath, [...other, tool, '--root', '.', '--apply', '--allow-dirty']);
  assert.equal(f.read('TICKETS.md'), board + OTHER);
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(lost.stderr, /Nothing was written; run it again/);
  assert.doesNotMatch(lost.stdout, /applied/);
  clean(f);
  writeFileSync(f.file('TICKETS.md.lock'), HOLDER);
  const held = f.run(process.execPath, [tool, '--root', '.', '--apply', '--allow-dirty']);
  assert.equal(held.status, 1, held.stdout);
  assert.match(held.stderr, /locked by another board edit; nothing was written/);
  assert.deepEqual([f.read('TICKETS.md'), f.read('TICKETS.md.lock')], [board + OTHER, HOLDER]);
  rmSync(f.file('TICKETS.md.lock'));
  assert.equal(f.run(process.execPath, [tool, '--root', '.', '--apply', '--allow-dirty']).status, 0);
  clean(f);
});

// <both>: both sides edit B1 too, which no union can settle
function publishFixture(t, both = false) {
  const f = mergeFixture(t), tool = join(plugin, 'skills/relay-morpheus/hooks/publish-plan.mjs');
  const edit = who => both && writeFileSync(f.file('TICKETS.md'), f.read('TICKETS.md').replace('B1 - one', `B1 - one, ${who}`));
  // the remote's main appends where ours does, so publish-plan writes the union itself
  f.git('init', '-q', '--bare', '../o.git');
  f.git('switch', '-qc', 'remote', 'main~1');
  appendFileSync(f.file('TICKETS.md'), '- [ ] F5 - remote five\n');
  edit('theirs');
  f.git('commit', '-qam', 'remote F5');
  f.git('remote', 'add', 'origin', posix(join(f.dir, 'o.git')));
  f.git('push', '-q', 'origin', 'remote:main');
  f.git('switch', '-q', 'main');
  edit('ours');
  mkdirSync(f.file('.skillator'));
  writeFileSync(f.file('.skillator/run-0001-x.md'), '# RUN-0001 - x\n');
  const args = [tool, '--run', '.skillator/run-0001-x.md'];
  // the other program writes when git has done the command with <flag>
  const during = (flag, does = 'write()') => f.run(process.execPath, [...preload(f, `const run = cp.spawnSync; cp.spawnSync = (c, a, o) => { const r = run(c, a, o); if (a.includes('${flag}')) ${does}; return r; }`), ...args]);
  const merging = () => existsSync(f.file('.git/MERGE_HEAD'));
  return { f, args, during, merging };
}
function remoteCommit(f, name, text) {
  f.git('switch', '-q', 'remote');
  writeFileSync(f.file(name), text);
  f.git('add', name); f.git('commit', '-qm', `remote ${name}`); f.git('push', '-q', 'origin', 'remote:main');
  f.git('switch', '-q', 'main');
}
const pushed = f => f.run('git', ['show', 'main:TICKETS.md'], {}, join(f.dir, 'o.git')).stdout;
test('publish-plan: a held lock stops it before the merge', t => {
  const { f, args } = publishFixture(t), board = f.read('TICKETS.md');
  writeFileSync(f.file('TICKETS.md.lock'), HOLDER);
  const held = f.run(process.execPath, args);
  assert.equal(held.status, 1, held.stdout + held.stderr);
  assert.match(held.stderr, /TICKETS\.md is locked by another board edit; nothing was merged/);
  assert.deepEqual([f.read('TICKETS.md'), f.read('TICKETS.md.lock')], [board, HOLDER]);
});
for (const [when, flag, both] of [['right after git merge', '--no-commit', false], ['while the union is made', '--union', false], ['before the merge is undone', '--diff3', true]]) {
  test(`publish-plan: a change made ${when} is saved to a file, the merge is undone, and it can run again`, t => {
    const { f, args, during, merging } = publishFixture(t, both), board = f.read('TICKETS.md');
    const lost = during(flag);
    assert.equal(lost.status, 1, lost.stdout + lost.stderr);
    assert.doesNotMatch(pushed(f), /B77|run-0001/);
    const saved = /saved in (\S+)/.exec(lost.stderr)?.[1];
    assert.ok(saved, lost.stderr);
    assert.match(f.read(saved), /B77 - written by another session/);
    assert.equal(f.read('TICKETS.md'), board);
    assert.equal(merging(), false);
    clean(f);
    if (flag !== '--union') return;
    // the steps of the message: the change back, then the same command
    assert.match(lost.stderr, /--run \.skillator\/run-0001-x\.md/);
    appendFileSync(f.file('TICKETS.md'), OTHER);
    const again = f.run(process.execPath, args);
    assert.equal(again.status, 0, again.stderr);
    for (const row of [/B77/, /F2 - ours/, /F5 - remote five/]) assert.match(pushed(f), row);
  });
}
test('publish-plan: a lock lost in its merge writes nothing, and its message gives the way back', t => {
  const { f, during, merging } = publishFixture(t);
  const lost = during('--union', `(write(), fs.writeFileSync('TICKETS.md.lock', '${HOLDER.trim()}\\n'))`);
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(f.read('TICKETS.md'), /B77/);
  assert.equal(f.read('TICKETS.md.lock'), HOLDER);
  assert.equal(merging(), true);
  const steps = /then run: (cp .+? && git merge --abort)/.exec(lost.stderr)?.[1];
  assert.ok(steps, lost.stderr);
  const back = f.run('sh', ['-c', steps]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(merging(), false);
  assert.ok(readdirSync(f.cwd).some(n => n !== 'TICKETS.md' && /^TICKETS\.md\./.test(n) && /B77/.test(f.read(n))));
});
test('publish-plan: a change made while it renumbers a run leaves nothing half done, so the same command runs again', t => {
  const { f, args } = publishFixture(t), mine = '- [ ] B1 - one, planned in RUN-0001\n';
  remoteCommit(f, '.skillator/run-0001-y.md', '# RUN-0001 - y\n');
  writeFileSync(f.file('TICKETS.md'), f.read('TICKETS.md').replace('- [ ] B1 - one\n', mine));
  const other = preload(f, `const read = fs.readFileSync; fs.readFileSync = (p, ...a) => { const r = read(p, ...a); if (String(p).endsWith('TICKETS.md')) write(); return r; }`);
  const lost = f.run(process.execPath, [...other, ...args]);
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(lost.stderr, /nothing was merged or pushed, run it again/);
  assert.match(f.read('TICKETS.md'), /B77/);
  const again = f.run(process.execPath, args);
  assert.equal(again.status, 0, again.stderr);
  for (const row of [/B77/, /planned in RUN-0002/, /F5 - remote five/]) assert.match(pushed(f), row);
});
for (const collides of [true, false]) test(`publish-plan: a file that somebody else staged is never committed or pushed (${collides ? 'a run is renumbered' : 'merge only'})`, t => {
  const { f, args, merging } = publishFixture(t);
  if (collides) remoteCommit(f, '.skillator/run-0001-y.md', '# RUN-0001 - y\n');
  writeFileSync(f.file('private.txt'), 'private\n');
  f.git('add', 'private.txt');
  const r = f.run(process.execPath, args);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /private\.txt/);
  assert.equal(f.git('log', '--all', '--format=%h', '--', 'private.txt'), '');
  assert.deepEqual([f.git('diff', '--cached', '--name-only'), merging()], ['private.txt', false]);
  f.git('restore', '--staged', 'private.txt');
  const again = f.run(process.execPath, args);
  assert.equal(again.status, 0, again.stderr);
  assert.match(pushed(f), /F5 - remote five/);
});
test('publish-plan: a board with CRLF from autocrlf is no change of another program', t => {
  const { f, args } = publishFixture(t);
  f.git('config', 'core.autocrlf', 'true');
  rmSync(f.file('TICKETS.md')); f.git('checkout', '--', 'TICKETS.md');
  assert.match(f.read('TICKETS.md'), /\r\n/);
  const r = f.run(process.execPath, args);
  assert.equal(r.status, 0, r.stderr);
  assert.match(pushed(f), /F5 - remote five/);
  assert.match(pushed(f), /F2 - ours/);
});

// ---- A313: each refusal names its true cause and the present name of the run
test('publish-plan: an edit in another merged file is named, no markers are staged, and the steps work', t => {
  const { f, args, during, merging } = publishFixture(t), mine = 'notes\nmine\n';
  remoteCommit(f, '0-notes.md', 'notes\ntheirs\n');
  const lost = during('--union', "(write(), fs.writeFileSync('0-notes.md', 'notes\\nmine\\n'))");
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(lost.stderr, /because of a change in 0-notes\.md: error: Entry '0-notes\.md' not uptodate/);
  assert.doesNotMatch(lost.stderr, /TICKETS\.md\.lock/);
  assert.equal(f.git('ls-files', '-u', '--', 'TICKETS.md').split('\n').length, 3);   // unmerged, as git left it
  const steps = /then run: (cp .+? && git merge --abort)/.exec(lost.stderr)?.[1];
  assert.ok(steps, lost.stderr);
  const back = f.run('sh', ['-c', steps]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(merging(), false);
  const copy = readdirSync(f.cwd).find(n => /^0-notes\.md\./.test(n));
  assert.equal(f.read(copy), mine);
  writeFileSync(f.file('0-notes.md'), mine); f.git('commit', '-qam', 'mine');
  assert.match(lost.stderr, /commit 0-notes\.md, and run again with --run \.skillator\/run-0001-x\.md/);
  f.git('merge', '-q', '-X', 'ours', '--no-edit', 'origin/main'); // the two notes conflict: the person's part
  assert.equal(f.run(process.execPath, args).status, 0);
});
test("publish-plan: git's own reason for a refused undo is given, not a lock of the board", t => {
  const { f, during, merging } = publishFixture(t, true);
  const lost = during('--diff3', "fs.writeFileSync('.git/index.lock', '')");
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(lost.stderr, /Git did not undo it: .*index\.lock/);
  assert.doesNotMatch(lost.stderr, /TICKETS\.md\.lock/);
  assert.deepEqual(readdirSync(f.cwd).filter(n => /\.other-/.test(n)), []);
  rmSync(f.file('.git/index.lock'));
  assert.equal(f.run('sh', ['-c', /then run: (cp .+? && git merge --abort)/.exec(lost.stderr)[1]]).status, 0);
  assert.equal(merging(), false);
});
test('publish-plan: a saved copy of an older run with the same process ID is not overwritten', t => {
  const { f, during } = publishFixture(t);
  writeFileSync(f.file('TICKETS.md.other-7'), 'old copy\n');
  const lost = during('--union', "(write(), Object.defineProperty(process, 'pid', { value: 7 }))");
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.equal(f.read('TICKETS.md.other-7'), 'old copy\n');
  assert.match(f.read(/saved in (\S+)/.exec(lost.stderr)[1]), /B77/);
});
test('publish-plan: a refused merge, a merge that git does not start or commit, and a refused push give the present run name and the reason', t => {
  const { f, args } = publishFixture(t, true), now = /--run \.skillator\/run-0002-x\.md/, board = f.read('TICKETS.md');
  f.git('commit', '-qam', 'ours');
  const go = name => f.run(process.execPath, [args[0], '--run', `.skillator/${name}`]);
  remoteCommit(f, '.skillator/run-0001-y.md', '# RUN-0001 - y\n');
  remoteCommit(f, '0-notes.md', 'notes\ntheirs\n');
  // the board conflict; the run is renumbered before it
  writeFileSync(f.file('.skillator/run-0001-x.md'), '# RUN-0001 - x\n');
  const conflict = go('run-0001-x.md');
  assert.equal(conflict.status, 1, conflict.stdout);
  assert.match(conflict.stderr, /merge conflict with origin\/main in: TICKETS\.md/);
  assert.match(conflict.stderr, now);
  // git does not start it
  writeFileSync(f.file('0-notes.md'), 'notes\nmine\n');
  const dirty = go('run-0002-x.md');
  assert.equal(dirty.status, 1, dirty.stdout);
  assert.match(dirty.stderr, /git did not start the merge with origin\/main: error: Your local changes .*0-notes\.md/);
  assert.match(dirty.stderr, now);
  f.git('checkout', '--', '0-notes.md');
  // a hook refuses its commit
  writeFileSync(f.file('TICKETS.md'), board.replace('B1 - one, ours', 'B1 - one'));
  f.git('commit', '-qam', 'no conflict now');
  writeFileSync(f.file('.git/hooks/pre-commit'), '#!/bin/sh\n[ ! -e .git/MERGE_HEAD ] || { echo "policy says no" >&2; exit 1; }\n', { mode: 0o755 });
  const hook = go('run-0002-x.md');
  assert.equal(hook.status, 1, hook.stdout);
  assert.match(hook.stderr, /git did not commit the merge: policy says no/);
  assert.match(hook.stderr, now);
  assert.equal(existsSync(f.file('.git/MERGE_HEAD')), false);
  rmSync(f.file('.git/hooks/pre-commit'));
  // the remote refuses the push
  writeFileSync(join(f.dir, 'o.git/hooks/pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const push = go('run-0002-x.md');
  assert.equal(push.status, 0, push.stderr);
  assert.match(push.stdout, /push skipped \(! \[remote rejected\] main -> main \(pre-receive hook declined\)\); the run is \.skillator\/run-0002-x\.md/);
});
test('publish-plan: killed after the git mv of a run, each name of the run gives the steps, and they work', t => {
  const { f, args, during } = publishFixture(t);
  writeFileSync(f.file('.skillator/run-0001-x.workflow.js'), "// RUN-0001\n");
  remoteCommit(f, '.skillator/run-0001-y.md', '# RUN-0001 - y\n');
  during('mv', "process.kill(process.pid, 'SIGKILL')");
  assert.ok(existsSync(f.file('.skillator/run-0002-x.md')));
  let steps;
  for (const name of ['run-0001-x.md', 'run-0002-x.md']) {
    const r = f.run(process.execPath, [args[0], '--run', `.skillator/${name}`]);
    assert.equal(r.status, 1, r.stdout);
    steps = /a renumber stopped half way, or the file was renamed by hand\. .*the last commit of the run: (cp .+?) ; your text .* then run again with --run \.skillator\/run-0001-x\.md/.exec(r.stderr)?.[1];
    assert.ok(steps, r.stderr);
  }
  rmSync(f.file('TICKETS.md.lock'));
  assert.equal(f.run('sh', ['-c', steps]).status, 0);
  const again = f.run(process.execPath, args);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /published: RUN-0002/);
  assert.match(pushed(f), /F5 - remote five/);
});
for (const staged of [true, false]) test(`publish-plan: a run file renamed by hand with ${staged ? 'a staged' : 'an unstaged'} edit: the steps keep the edit in a copy`, t => {
  const { f, args } = publishFixture(t), old = '.skillator/run-0001-x.md', now = '.skillator/run-0009-x.md';
  f.git('add', old); f.git('commit', '-qm', 'run');
  f.git('mv', old, now);
  appendFileSync(f.file(now), 'my line\n');
  if (staged) f.git('add', now);
  const r = f.run(process.execPath, [args[0], '--run', now]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /or the file was renamed by hand/);
  const steps = /the last commit of the run: (.+?) ; /.exec(r.stderr)?.[1];
  assert.ok(steps, r.stderr);
  const back = f.run('sh', ['-c', steps]);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(f.read(old), '# RUN-0001 - x\n');
  assert.equal(f.read(/your text is then in (\S+?):/.exec(r.stderr)[1]), '# RUN-0001 - x\nmy line\n');
});
for (const slug of ['-x', '']) test(`publish-plan: two renamed runs ${slug ? 'of one slug' : 'without a slug'} get no steps, and the reason`, t => {
  const { f, args } = publishFixture(t), run = n => `.skillator/run-000${n}${slug}.md`;
  for (const n of [1, 2]) writeFileSync(f.file(run(n)), `# RUN-000${n} - x\n`);
  f.git('add', '.skillator'); f.git('commit', '-qm', 'runs');
  f.git('mv', run(1), run(8)); f.git('mv', run(2), run(9));
  const before = f.git('status', '--porcelain');
  const r = f.run(process.execPath, [args[0], '--run', run(8)]);
  assert.equal(r.status, 1, r.stdout);
  assert.doesNotMatch(r.stderr, /git mv|git checkout/);
  assert.match(r.stderr, /There are no steps for this, because more than one file has the same name after its number/);
  assert.equal(f.git('status', '--porcelain'), before);
});
const refuseCommit = f => writeFileSync(f.file('.git/hooks/pre-commit'), '#!/bin/sh\n[ ! -e .git/MERGE_HEAD ] || { echo "policy says no" >&2; exit 1; }\n', { mode: 0o755 });
for (const refused of ['a hook refuses the merge commit', 'the board write is refused']) test(`publish-plan: ${refused}, and files that another program staged or changed meanwhile stay, named`, t => {
  const { f, during, merging } = publishFixture(t);
  remoteCommit(f, '0-notes.md', 'notes\ntheirs\n');
  if (/hook/.test(refused)) refuseCommit(f);
  // a new file, a file that the merge does not touch, and a file that the merge changed too
  const lost = during('--union', `(${/hook/.test(refused) ? '' : 'write(), '}fs.writeFileSync('z.txt', 'z\\n'), fs.writeFileSync('a-notes.md', 'mine\\n'), fs.writeFileSync('0-notes.md', 'notes\\ntheirs\\nmine\\n'), run('git', ['add', 'z.txt', 'a-notes.md', '0-notes.md']))`);
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.deepEqual([f.read('z.txt'), f.read('a-notes.md'), f.read('0-notes.md'), merging()], ['z\n', 'mine\n', 'notes\ntheirs\nmine\n', true]);
  assert.match(lost.stderr, /not from the merge: 0-notes\.md, a-notes\.md, z\.txt\. .*run again with --run \.skillator\/run-0001-x\.md/);
});
test('publish-plan: an edit in another file with a conflict is not overwritten by the undo', t => {
  const { f, during, merging } = publishFixture(t);
  remoteCommit(f, '0-notes.md', 'notes\ntheirs\n');
  writeFileSync(f.file('0-notes.md'), 'notes\nours\n'); f.git('commit', '-qm', 'ours', '--', '0-notes.md');
  const lost = during('--union', "fs.appendFileSync('0-notes.md', 'mine\\n')");
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(f.read('0-notes.md'), /mine/);
  assert.equal(merging(), true);
  assert.match(lost.stderr, /not from the merge: 0-notes\.md\./);
});
test('publish-plan: the renumbering of this tool itself does not stop the undo of a refused merge commit', t => {
  const { f, args, merging } = publishFixture(t);
  writeFileSync(f.file('.skillator/run-0001-x.md'), '# RUN-0001 - x\nF2 first\n');
  f.git('switch', '-q', 'remote');
  const theirs = f.read('TICKETS.md') + '- [ ] F2 - remote two\n';
  f.git('switch', '-q', 'main');
  remoteCommit(f, 'TICKETS.md', theirs);
  refuseCommit(f);
  const r = f.run(process.execPath, args);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /map: F2 -> F6/);
  assert.match(r.stderr, /git did not commit the merge: policy says no\. The merge was undone/);
  assert.equal(merging(), false);
  assert.match(f.read('.skillator/run-0001-x.md'), /^F2 first$/m);
});
// each step of the message as it is written: copy the files, run the command, put them back, commit, run again
function followOpen(f, args, message) {
  const [, copies, command] = /Copy (.+?) to another folder.*?, then run: (.+?) ; then put the changes back/.exec(message) ?? assert.fail(message);
  const kept = copies.split(', ').map(name => [name, readFileSync(f.file(name))]);
  const undone = f.run('sh', ['-c', command]);
  assert.equal(undone.status, 0, `${command}\n${undone.stderr}`);
  assert.equal(existsSync(f.file('.git/MERGE_HEAD')), false);
  for (const [name, text] of kept) if (name !== 'TICKETS.md') writeFileSync(f.file(name), text);
  return { command, kept: Object.fromEntries(kept) };
}
test('publish-plan: the steps for an open merge work when a listed file was staged and then edited again, or only edited', t => {
  const { f, args, during } = publishFixture(t);
  writeFileSync(f.file('own.md'), 'own\n'); writeFileSync(f.file('b\u00e4 r.md'), 'b\n'); writeFileSync(f.file('del.md'), 'd\n');
  f.git('add', '-A'); f.git('commit', '-qm', 'more');
  remoteCommit(f, '0-notes.md', 'notes\ntheirs\n');
  refuseCommit(f);
  const lost = during('--union', `(fs.writeFileSync('z.txt', 'z\\n'), fs.writeFileSync('own.md', 'own\\nS\\n'), fs.writeFileSync('b\u00e4 r.md', 'b\\nS\\n'),
    run('git', ['add', '-A']), run('git', ['rm', '-q', 'del.md']), fs.appendFileSync('z.txt', 'W\\n'), fs.appendFileSync('own.md', 'W\\n'), fs.appendFileSync('0-notes.md', 'W\\n'))`);
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(lost.stderr, /not from the merge: b\u00e4 r\.md, own\.md, z\.txt, 0-notes\.md; staged as deleted: del\.md\. /);
  assert.doesNotMatch(lost.stderr, /TICKETS\.md\.lock/);
  const { command, kept } = followOpen(f, args, lost.stderr);
  assert.equal(command, 'git --literal-pathspecs add own.md z.txt 0-notes.md && git merge --abort');
  assert.deepEqual([String(kept['own.md']), String(kept['z.txt'])], ['own\nS\nW\n', 'z\nW\n']);
  rmSync(f.file('.git/hooks/pre-commit'));
  f.git('checkout', '--', '0-notes.md');   // its text was the merge's own plus W
  f.git('add', 'own.md', 'z.txt', 'b\u00e4 r.md'); f.git('commit', '-qm', 'mine');
  const again = f.run(process.execPath, args);
  assert.equal(again.status, 0, again.stderr);
});
test('publish-plan: the steps for a renamed run say that a different staged text is not kept', t => {
  const { f, args } = publishFixture(t), old = '.skillator/run-0001-x.md', now = '.skillator/run-0009-x.md';
  f.git('add', old); f.git('commit', '-qm', 'run'); f.git('mv', old, now);
  assert.match(f.run(process.execPath, [args[0], '--run', now]).stderr, /The copy holds the text on the disk; a different staged text is not kept\./);
});
for (const where of ['the checkout', 'a linked worktree']) test(`publish-plan: an open merge in ${where} is named at the start, with the two ways out`, t => {
  const { f, args } = publishFixture(t);
  let at = f.cwd;
  if (where !== 'the checkout') {
    at = join(f.dir, 'wt');
    f.git('worktree', 'add', '-q', '-b', 'wt', '../wt', 'main');
    mkdirSync(join(at, '.skillator')); writeFileSync(join(at, '.skillator/run-0001-x.md'), '# RUN-0001 - x\n');
  }
  f.run('git', ['merge', '-q', '--no-ff', '--no-commit', 'feat'], {}, at);
  const head = f.git('rev-parse', 'main');
  const r = f.run(process.execPath, args, {}, at);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /a merge is open in \S+; nothing was committed or pushed\. Finish it there \(.*git commit\), or .*\(git merge --abort\)\. Then run again with --run/);
  assert.equal(f.git('rev-parse', 'main'), head);
});
test('publish-plan: a board that another program staged with its conflict markers is not committed or pushed', t => {
  const { f, args, during } = publishFixture(t), head = f.git('rev-parse', 'origin/main');
  const lost = during('--no-commit', "(write(), run('git', ['add', 'TICKETS.md']))");
  assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  assert.match(lost.stderr, /TICKETS\.md line \d+ has a conflict marker\. The merge is still open/);
  assert.equal(f.git('ls-remote', 'origin', 'main').split('\t')[0], head);
  assert.match(String(followOpen(f, args, lost.stderr).kept['TICKETS.md']), /B77/);
  assert.equal(f.run(process.execPath, args).status, 0);
});
test('publish-plan: a commit with conflict markers in the board, the archive or the run is not pushed; a text that only mentions them is', t => {
  const { f, args } = publishFixture(t), run = '.skillator/run-0001-x.md';
  writeFileSync(f.file('TICKETS-archive.md'), '# Archive\n');
  f.git('add', '-A'); f.git('commit', '-qm', 'all'); f.git('push', '-qf', 'origin', 'main');
  const head = f.git('rev-parse', 'main');
  for (const [name, marker] of [['TICKETS.md', '<<<<<<< HEAD'], ['TICKETS-archive.md', '======='], [run, '>>>>>>> origin/main']]) {
    appendFileSync(f.file(name), `${marker}\n`); f.git('commit', '-qam', 'markers');
    const r = f.run(process.execPath, args);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok(r.stderr.includes(`${name} line `) && /has a conflict marker in the last commit; nothing was pushed/.test(r.stderr), r.stderr);
    f.git('reset', '-q', '--hard', head);
  }
  appendFileSync(f.file('TICKETS.md'), '- [ ] B9 - a board with <<<<<<< HEAD, ======= and >>>>>>> in it\n');
  appendFileSync(f.file(run), '\nHeading\n=======\n');
  const r = f.run(process.execPath, args);
  assert.equal(r.status, 0, r.stderr);
  assert.match(pushed(f), /B9 - a board with <<<<<<< HEAD/);
});
// A315
for (const ignored of [false, true]) test(`publish-plan: git add -A of another program never puts TICKETS.md.lock into a commit (${ignored ? 'also ignored, added with -f' : 'not ignored'})`, t => {
  const { f, args, during } = publishFixture(t);
  remoteCommit(f, '.skillator/run-0001-y.md', '# RUN-0001 - y\n');   // a run is renumbered too: two commits under the lock
  if (ignored) { writeFileSync(f.file('.gitignore'), '*.lock\n'); f.git('add', '.gitignore'); f.git('commit', '-qm', 'ignore'); }
  const add = `run('git', ['add', '-f', 'TICKETS.md.lock'])`;
  const r = during('mv', add);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(f.git('log', '--all', '--format=%h', '-m', '--', 'TICKETS.md.lock'), '');
  // again for a merge without a run that moves, staged while git merges
  args[2] = '.skillator/run-0002-x.md';
  laterCommit(f, 'z.md');
  f.git('commit', '-q', '--allow-empty', '-m', 'mine');
  const m = during('--no-commit', add);
  assert.equal(m.status, 0, m.stdout + m.stderr);
  assert.match(m.stdout, /^published/m);
  assert.equal(f.git('log', '--all', '--format=%h', '-m', '--', 'TICKETS.md.lock'), '');
  // left in the index by another program before we start
  laterCommit(f, 'y.md');
  f.git('commit', '-q', '--allow-empty', '-m', 'mine too');
  writeFileSync(f.file('TICKETS.md.lock'), HOLDER); f.git('add', '-f', 'TICKETS.md.lock'); rmSync(f.file('TICKETS.md.lock'));
  const s = f.run(process.execPath, args);
  assert.equal(s.status, 0, s.stdout + s.stderr);
  assert.match(s.stdout, /^published/m);
  assert.equal(f.git('log', '--all', '--format=%h', '-m', '--', 'TICKETS.md.lock'), '');
  clean(f);
});
// the remote moves on after a publish; the index of the checkout is not touched
function laterCommit(f, name) {
  const wt = join(f.dir, 'rw'), at = (...args) => { const r = f.run('git', args, {}, wt); assert.equal(r.status, 0, r.stderr); };
  if (!existsSync(wt)) f.git('worktree', 'add', '-q', wt, 'remote');
  at('pull', '-q', '--ff-only', 'origin', 'main');
  writeFileSync(join(wt, name), `${name}\n`);
  at('add', name); at('commit', '-qm', name); at('push', '-q', 'origin', 'remote:main');
}
