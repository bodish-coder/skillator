import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const script = fileURLToPath(new URL('./queue.mjs', import.meta.url));
const boardText = '\uFEFF# TICKETS\r\n\r\n- [ ] B1 — Installer crash [app: desktop, installer] [src: tester] [owner: @sher] [severity: high] [release: R2] [depends-on: B7, F2]\r\n- [%] B2 — Startup flicker [priority: P5] [app: installer] [src: tester]\n- [x] B3 — Closed bug [app: installer]\r\n  - [ ] F7a — Child [owner: @other] (testing: fixture)\r\n- [~] F8 (was F4) — Previous release [priority: P1] [release: R1]';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'queue-jarvis-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  assert.equal(spawnSync('git', ['init', '-q'], { cwd }).status, 0);
  const board = join(cwd, 'TICKETS.md');
  writeFileSync(board, boardText);
  return { cwd, board };
}

test('F309: fill gaps by field, keep hand assignments and skip closed rows', t => {
  const { cwd, board } = fixture(t);
  const dir = join(cwd, '.skillator');
  mkdirSync(dir);
  writeFileSync(join(dir, 'team.md'), 'lead: @lead\n- @lead: l@example.org\n- @dev: d@example.org\n');
  const before = '- [ ] B1 - Bug [app: ui]\r\n- [%] F2 - Check [owner: @lead] [priority: P4]\r\n- [x] B3 - Closed\r\n- [>] B4 - Deferred';
  writeFileSync(board, before);
  const gap = run(cwd, 'assign');
  assert.match(gap.stdout, /@lead, please set owner rules/);
  assert.match(gap.stdout, /please set priority rules/);
  assert.match(gap.stdout, /please set tester rules/);
  assert.equal(readFileSync(board, 'utf8'), before);
  writeFileSync(join(dir, 'assignment-rules.md'), '- owner @dev: app=ui\n- owner @lead: *\n- tester @lead: owner=@dev\n- tester @dev: *');
  writeFileSync(join(dir, 'priority-rules.md'), '- P3: type=bug\n- P2: owner=@dev\n- P1: type=feature');
  assert.match(run(cwd, 'assign', '--preview').stdout, /Preview: 2/);
  assert.equal(readFileSync(board, 'utf8'), before);
  const apply = run(cwd, 'assign');
  assert.equal(apply.status, 0, apply.stderr);
  const after = before.replace('[app: ui]', '[app: ui] [priority: P2] [priority-rule: 2] [owner: @dev] [tester: @lead]')
    .replace('Check ', 'Check [tester: @dev] ');
  assert.equal(readFileSync(board, 'utf8'), after);
  assert.match(run(cwd, 'assign').stdout, /Updated: 0/);
  assert.equal(readFileSync(board, 'utf8'), after);
});

test('F309: reject unknown people, bad flags and locked boards without a partial write', t => {
  const { cwd, board } = fixture(t);
  mkdirSync(join(cwd, '.skillator'));
  writeFileSync(join(cwd, '.skillator', 'assignment-rules.md'), '- owner @ghost: *');
  assert.match(run(cwd, 'assign').stderr, /team handle/);
  assert.notEqual(run(cwd, 'assign', '--force').status, 0);
  writeFileSync(board + '.lock', 'busy');
  assert.match(run(cwd, 'assign').stderr, /busy/);
  assert.equal(readFileSync(board, 'utf8'), boardText);
});

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

function preview(cwd, ...args) {
  const result = run(cwd, 'preview', ...args);
  assert.equal(result.status, 0, result.stderr);
  const token = result.stdout.match(/^Preview token: ([a-f0-9]{64})$/m)?.[1];
  assert.ok(token, result.stdout);
  return { token, stdout: result.stdout };
}

test('Queue Jarvis orders open work by priority and filters ticket metadata', t => {
  const { cwd } = fixture(t);
  const all = run(cwd, 'list');
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /F8[\s\S]+B2[\s\S]+B1[\s\S]+F7a/);
  assert.doesNotMatch(all.stdout, /B3|\[app:|\[priority:/);
  const filtered = run(cwd, 'list', 'app=INSTALLER', 'src=Tester', 'owner=@SHER', 'type=bug',
    'severity=high', 'release=r2', 'depends-on=f2');
  assert.equal(filtered.status, 0, filtered.stderr);
  assert.match(filtered.stdout, /B1.*Installer crash/);
  assert.doesNotMatch(filtered.stdout, /B2|B3|F7a|F8/);
  const closed = run(cwd, 'list', 'status=done');
  assert.equal(closed.status, 0, closed.stderr);
  assert.match(closed.stdout, /B3.*Closed bug/);
});

test('documentation is searchable and stays out of automatic implementation picks', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, `${boardText}\r\n## Documentation\r\n\r\n- [ ] D1 — Record the import design\r\n`);

  const listed = run(cwd, 'list', 'type=documentation');
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /D1.*Record the import design/);

  const pick = run(cwd, 'auto', 'pick');
  assert.equal(pick.status, 0, pick.stderr);
  assert.doesNotMatch(pick.stdout, /\bD1\b/);
  assert.match(pick.stdout, /\bF8\b/);
  assert.doesNotMatch(run(cwd, 'auto', 'pick', 'D1').stdout, /\bD1\b/);
  assert.match(readFileSync(board, 'utf8'), /D1 — Record the import design\r\n$/);
});

test('preview is read-only and approved bulk apply edits just priority tags', t => {
  const { cwd, board } = fixture(t);
  const first = preview(cwd, 'P1', 'app=installer', 'src=tester');
  assert.match(first.stdout, /B1.*Unranked.*P1/i);
  assert.match(first.stdout, /B2.*P5.*P1/);
  assert.equal(readFileSync(board, 'utf8'), boardText);
  assert.equal(preview(cwd, 'P1', 'SRC=TESTER', 'app=installer').token, first.token);
  const applied = run(cwd, 'apply', first.token, 'P1', 'app=installer', 'src=tester');
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readFileSync(board, 'utf8'), boardText.replace('[src: tester] [owner:', '[src: tester] [priority: P1] [owner:').replace('[priority: P5]', '[priority: P1]'));
  assert.equal(existsSync(`${board}.lock`), false);
  assert.notEqual(run(cwd, 'apply', first.token, 'P1', 'app=installer', 'src=tester').status, 0);
  assert.doesNotMatch(run(cwd, 'preview', 'P1', 'app=installer', 'src=tester').stdout, /Preview token:/);
});

test('A305: a run that lost its lock before the write writes nothing and says so', t => {
  const { cwd, board } = fixture(t), lock = board + '.lock';
  // another program breaks the lock while the new board text is written; A290: it is done already, or it wrote with no lock
  for (const [does, left, text] of [
    [`fs.writeFileSync(${JSON.stringify(lock)}, '4242 ps1\\n')`, '4242 ps1\n', boardText],
    [`fs.unlinkSync(${JSON.stringify(lock)})`, null, boardText],
    [`fs.appendFileSync(${JSON.stringify(board)}, 'by hand\\n')`, null, boardText + 'by hand\n'],
  ]) {
  const breaker = join(cwd, 'breaker.mjs');
  writeFileSync(breaker, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
const open = fs.openSync; fs.openSync = (p, ...a) => { if (String(p).endsWith('.tmp')) ${does}; return open(p, ...a); }; syncBuiltinESMExports();`);
  const lost = spawnSync(process.execPath, ['--import', pathToFileURL(breaker).href, script, 'auto', 'start', 'B1'], { cwd, encoding: 'utf8' });
  assert.notEqual(lost.status, 0);
  assert.match(lost.stderr, /Nothing was written; run it again/);
  assert.equal(readFileSync(board, 'utf8'), text, does);
  assert.equal(existsSync(lock) ? readFileSync(lock, 'utf8') : null, left);
  rmSync(lock, { force: true });
  }
});

test('A307: under the lock of its caller (BOARD_LOCK_ME) a run writes and leaves the lock; any other name is refused', t => {
  const { cwd, board } = fixture(t), lock = board + '.lock';
  const auto = me => spawnSync(process.execPath, [script, 'auto', 'start', 'B1'], { cwd, encoding: 'utf8', env: { ...process.env, BOARD_LOCK_ME: me } });
  writeFileSync(lock, '4242 caller\n');
  assert.match(auto('4243 caller').stderr, /locked by another board edit/);
  assert.equal(readFileSync(board, 'utf8'), boardText);
  assert.equal(auto('4242 caller').status, 0);
  assert.notEqual(readFileSync(board, 'utf8'), boardText);
  assert.equal(readFileSync(lock, 'utf8'), '4242 caller\n');
});

test('apply refuses changed rule, stale board and the existing shared lock', t => {
  const { cwd, board } = fixture(t);
  const { token } = preview(cwd, 'P2', 'app=installer');
  assert.notEqual(run(cwd, 'apply', token, 'P3', 'app=installer').status, 0);
  assert.notEqual(run(cwd, 'apply', token, 'P2', 'app=desktop').status, 0);
  writeFileSync(`${board}.lock`, '321 ps1\n');
  const locked = run(cwd, 'apply', token, 'P2', 'app=installer');
  assert.notEqual(locked.status, 0);
  assert.match(locked.stderr, /locked/i);
  assert.equal(readFileSync(`${board}.lock`, 'utf8'), '321 ps1\n');
  rmSync(`${board}.lock`);
  writeFileSync(board, `${boardText}\n# Other change\n`);
  assert.match(run(cwd, 'apply', token, 'P2', 'app=installer').stderr, /preview/i);
  assert.equal(readFileSync(board, 'utf8'), `${boardText}\n# Other change\n`);
  assert.notEqual(run(cwd, 'preview', 'P1').status, 0);
  assert.notEqual(run(cwd, 'preview', 'P1', 'app=').status, 0);
  assert.notEqual(run(cwd, 'preview', 'P1', 'unknown=installer').status, 0);
});

test('automatic priorities preview matching unranked open tickets and save the same plan', t => {
  const { cwd, board } = fixture(t);
  const rows = [
    '- [ ] F1 — Critical feature [app: installer] [src: tester] [owner: @sher] [severity: critical]',
    '- [ ] B2 — Untriaged bug [app: installer] [src: tester] [owner: @sher]',
    '- [~] F3 — Active feature [app: installer] [src: tester] [owner: @sher]',
    '- [ ] A4 — Follow-up [app: installer] [src: tester] [owner: @sher]',
    '- [%] B5 — Verified [app: installer] [src: tester] [owner: @sher] [verified: PASS 2026-01-01]',
    '- [ ] B6 — Already ranked [app: installer] [src: tester] [owner: @sher] [priority: P4]',
    '- [x] B7 — Closed [app: installer] [src: tester] [owner: @sher]',
    '- [>] B8 — Deferred [app: installer] [src: tester] [owner: @sher]',
    '- [ ] B9 — Other owner [app: installer] [src: tester] [owner: @other]',
    '- [ ] B10 — Other app [app: ops board] [src: tester] [owner: @sher]',
  ];
  const original = rows.join('\r\n') + '\r\n';
  writeFileSync(board, original);
  const selectors = ['app=installer', 'src=tester', 'owner=@sher'];
  const preview = run(cwd, 'auto-preview', ...selectors);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /5 ticket\(s\) would change/);
  assert.match(preview.stdout, /P1: 1 · P2: 1 · P3: 1 · P4: 1 · P5: 1/);
  for (const [index, id] of ['F1', 'B2', 'F3', 'A4', 'B5'].entries()) {
    assert.match(preview.stdout, new RegExp(`^${id} +Unranked -> P${index + 1} `, 'm'));
  }
  assert.doesNotMatch(preview.stdout, /^(B6|B7|B8|B9|B10) /m);
  assert.equal(readFileSync(board, 'utf8'), original);
  const token = preview.stdout.match(/^Preview token: ([a-f0-9]{64})$/m)?.[1];
  assert.ok(token);
  assert.match(run(cwd, 'auto-apply', token, 'app=installer', 'owner=@sher').stderr, /new preview/i);
  assert.match(run(cwd, 'auto-preview', 'app=ops board').stdout, /^B10 +Unranked -> P2 /m);
  const applied = run(cwd, 'auto-apply', token, ...selectors.toReversed());
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /5 ticket\(s\) assigned a priority/);
  const expected = rows.map((row, i) => i < 5 ? row.replace('[src: tester]', `[src: tester] [priority: P${i + 1}]`) : row);
  assert.equal(readFileSync(board, 'utf8'), expected.join('\r\n') + '\r\n');
  assert.doesNotMatch(run(cwd, 'auto-preview', ...selectors).stdout, /Preview token:/);
  assert.match(run(cwd, 'auto-apply', token, ...selectors).stderr, /new preview/i);
});

test('a selector applies to more than ten tickets from a linked checkout', t => {
  const { cwd, board } = fixture(t);
  const tickets = Array.from({ length: 12 }, (_, index) => `- [ ] F${index + 40} — Item ${index + 1} [app: docs]`).join('\n');
  writeFileSync(board, `${tickets}\n`);
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('add', 'TICKETS.md');
  git('-c', 'user.name=Queue Jarvis Test', '-c', 'user.email=fixture@example.invalid',
    '-c', 'core.hooksPath=.git/queue-jarvis-test-hooks', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Fixture');
  const head = git('rev-parse', 'HEAD');
  const linked = join(cwd, 'linked checkout');
  git('worktree', 'add', '-q', '--detach', linked);
  const linkedBoard = join(linked, 'TICKETS.md');
  const originalLinked = readFileSync(linkedBoard, 'utf8');
  const { token, stdout } = preview(linked, 'P2', 'app=docs');
  assert.match(stdout, /12 ticket\(s\) would change/);
  const applied = run(linked, 'apply', token, 'P2', 'app=docs');
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readFileSync(board, 'utf8').match(/\[priority: P2\]/g)?.length, 12);
  assert.equal(readFileSync(linkedBoard, 'utf8'), originalLinked);
  writeFileSync(linkedBoard, originalLinked.replace('- [ ] F40', '- [x] F40'));
  const before = readFileSync(board, 'utf8');
  const single = run(linked, '--current-worktree', 'preview', 'P5', 'id=F40');
  assert.equal(single.status, 0, single.stderr);
  assert.match(single.stdout, /1 ticket\(s\) would change/);
  const localToken = /Preview token: ([a-f0-9]{64})/.exec(single.stdout)?.[1];
  assert.ok(localToken);
  const local = run(linked, '--current-worktree', 'apply', localToken, 'P5', 'id=F40');
  assert.equal(local.status, 0, local.stderr);
  assert.equal(readFileSync(linkedBoard, 'utf8'), originalLinked.replace('- [ ] F40 — Item 1 [app: docs]', '- [x] F40 — Item 1 [app: docs] [priority: P5]'));
  assert.equal(readFileSync(board, 'utf8'), before);
  assert.equal(git('rev-parse', 'HEAD'), head);
});

const rulesBoard = [
  '- [ ] B1 — Crash in a [app: a] [severity: low]',
  '- [ ] B2 — Crash in d [app: d]',
  '- [ ] F3 — Feature in c [app: c, a] [priority: P3]',
  '- [ ] F4 — Feature in a [app: a] [severity: critical] [priority: P1]',
  '- [~] A5 — Follow-up [app: b] [priority: P4]',
  '- [x] B6 — Closed bug [app: a]',
  '- [ ] B7 — Bug in b [app: b] [priority: P2]',
].join('\n') + '\n';
const rulesFile = cwd => join(cwd, '.skillator', 'priority-rules.md');
const revisionOf = stdout => stdout.match(/^Rules revision: ([a-f0-9]{64})$/m)?.[1];
function ruled(t) {
  const { cwd, board } = fixture(t);
  writeFileSync(board, rulesBoard);
  for (const rule of [['P1', 'type=bug', 'app=a,b,c'], ['P1', 'type=feature', 'app=c'], ['P1', 'severity=critical'], ['P2', 'app=b']]) {
    const added = run(cwd, 'rules', 'add', ...rule);
    assert.equal(added.status, 0, added.stderr);
  }
  return { cwd, board };
}

test('rules file: grammar, comments, spaces in values and invalid lines', t => {
  const { cwd } = fixture(t);
  const empty = run(cwd, 'rules', 'list');
  assert.equal(empty.status, 0, empty.stderr);
  assert.match(empty.stdout, /^0 rule\(s\)\.$/m);
  assert.ok(revisionOf(empty.stdout));
  assert.equal(existsSync(rulesFile(cwd)), false);
  mkdirSync(join(cwd, '.skillator'));
  const text = '\uFEFF# Priority rules\r\n\r\n- p1: Type=Bug  app=A, b ,c\r\n* P2: release=Next release app=ops board,web\r\n'
    + 'P3: type=bug\r\n- P2: colour=red\r\n- P2: app=a app=b\r\n- P9: app=a\r\n- P2: status=open\r\n';
  writeFileSync(rulesFile(cwd), text);
  const listed = run(cwd, 'rules', 'list');
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /^2 rule\(s\)\.$/m);
  assert.match(listed.stdout, /^1  P1: type=bug app=a,b,c$/m);
  assert.match(listed.stdout, /^2  P2: release=next release app=ops board,web$/m);
  for (const line of [5, 6, 7, 8, 9]) assert.match(listed.stdout, new RegExp(`^Invalid line ${line}: .+`, 'm'));
  assert.match(listed.stdout, /^Invalid line 6: Unknown field colour\./m);
  assert.match(listed.stdout, /^Invalid line 7: Field app is repeated\./m);
  assert.match(listed.stdout, /^Invalid line 9: Unknown status: open/m);
  assert.match(listed.stdout.trimEnd().split('\n').at(-1), /^Rules revision: [a-f0-9]{64}$/);
  assert.notEqual(revisionOf(listed.stdout), revisionOf(empty.stdout));
  const blocked = run(cwd, 'rules', 'preview');
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /Fix line 5 of \.skillator[\\/]priority-rules\.md before applying rules/);
  assert.equal(readFileSync(rulesFile(cwd), 'utf8'), text);
});

test('rules add, edit and remove change one line and keep the rest', t => {
  const { cwd } = fixture(t);
  const added = run(cwd, 'rules', 'add', 'p1', 'TYPE=bug', 'app=A, b,c');
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /Rule added\n1  P1: type=bug app=a,b,c\nRules revision: [a-f0-9]{64}\n$/);
  const created = readFileSync(rulesFile(cwd), 'utf8');
  assert.match(created, /^# Priority rules\n# One rule per line:/);
  assert.ok(created.endsWith('- P1: type=bug app=a,b,c\n'));
  writeFileSync(rulesFile(cwd), created.replace(/\n/g, '\r\n') + '\r\n# keep me\r\nnot a rule\r\n  - P3: release=next release');
  assert.equal(run(cwd, 'rules', 'add', 'P2', 'severity=high').status, 0);
  const before = run(cwd, 'rules', 'list').stdout;
  assert.match(before, /^1  P1: type=bug app=a,b,c$/m);
  assert.match(before, /^2  P3: release=next release$/m);
  assert.match(before, /^3  P2: severity=high$/m);
  assert.match(before, /^Invalid line \d+: .*\| not a rule$/m);
  const edited = run(cwd, 'rules', 'edit', '2', 'P4', 'release=next release', 'owner=@Sher', '--rev', revisionOf(before));
  assert.equal(edited.status, 0, edited.stderr);
  assert.match(edited.stdout, /Rule updated\n2  P4: release=next release owner=@sher\n/);
  const removed = run(cwd, 'rules', 'remove', '1', '--rev', revisionOf(edited.stdout));
  assert.equal(removed.status, 0, removed.stderr);
  assert.match(removed.stdout, /Rule removed\nP1: type=bug app=a,b,c\n/);
  const after = readFileSync(rulesFile(cwd), 'utf8');
  assert.ok(after.includes('\r\n# keep me\r\nnot a rule\r\n  - P4: release=next release owner=@sher\r\n- P2: severity=high\r\n'));
  assert.doesNotMatch(after, /^- P1: type=bug/m); // the header comment also says "type=bug"
  assert.doesNotMatch(after, /[^\r]\n/);
  assert.equal(existsSync(`${rulesFile(cwd)}.lock`), false);
});

test('rules remove of an unterminated last line keeps the previous line end', t => {
  const { cwd } = fixture(t);
  assert.equal(run(cwd, 'rules', 'add', 'P1', 'type=bug').status, 0);
  writeFileSync(rulesFile(cwd), readFileSync(rulesFile(cwd), 'utf8').replace(/\n/g, '\r\n') + '- P2: severity=high');
  const removed = run(cwd, 'rules', 'remove', '2');
  assert.equal(removed.status, 0, removed.stderr);
  assert.ok(readFileSync(rulesFile(cwd), 'utf8').endsWith('\r\n- P1: type=bug\r\n'));
});

test('rules edits refuse a stale revision, a duplicate and the lock', t => {
  const { cwd } = ruled(t);
  const original = readFileSync(rulesFile(cwd), 'utf8');
  const duplicate = run(cwd, 'rules', 'add', 'P1', 'app=c,b,a', 'type=BUG');
  assert.notEqual(duplicate.status, 0);
  assert.match(duplicate.stderr, /already exists \(rule 1\)/);
  assert.match(run(cwd, 'rules', 'remove', '1', '--rev', 'a'.repeat(64)).stderr, /The rules changed\. Reload them and try again\./);
  assert.match(run(cwd, 'rules', 'remove', '9').stderr, /No rule 9\./);
  assert.notEqual(run(cwd, 'rules', 'add', 'P1').status, 0);
  assert.notEqual(run(cwd, 'rules', 'add', 'P6', 'app=a').status, 0);
  assert.notEqual(run(cwd, 'rules', 'add', 'P1', 'app=').status, 0);
  assert.notEqual(run(cwd, 'rules', 'add', 'P1', 'type=story').status, 0);
  assert.notEqual(run(cwd, 'rules', 'preview', 'app=a').status, 0);
  writeFileSync(`${rulesFile(cwd)}.lock`, '321 other\n');
  assert.match(run(cwd, 'rules', 'add', 'P5', 'app=z').stderr, /locked/i);
  assert.equal(readFileSync(`${rulesFile(cwd)}.lock`, 'utf8'), '321 other\n');
  assert.equal(readFileSync(rulesFile(cwd), 'utf8'), original);
});

test('rules preview ranks matching open tickets, highest level wins', t => {
  const { cwd, board } = ruled(t);
  const shown = run(cwd, 'rules', 'preview');
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /^4 ticket\(s\) would change\.$/m);
  assert.match(shown.stdout, /^P1: 3 · P2: 1 · P3: 0 · P4: 0 · P5: 0$/m);
  assert.match(shown.stdout, /^B1 +Unranked +-> P1 +rule 1 +Crash in a$/m);
  assert.match(shown.stdout, /^F3 +P3 +-> P1 +rule 2 +Feature in c$/m);
  assert.match(shown.stdout, /^A5 +P4 +-> P2 +rule 4 +Follow-up$/m);
  assert.match(shown.stdout, /^B7 +P2 +-> P1 +rule 1 +Bug in b$/m);
  assert.doesNotMatch(shown.stdout, /^(B2|F4|B6) /m);
  assert.match(shown.stdout, /^Preview token: [a-f0-9]{64}$/m);
  assert.equal(readFileSync(board, 'utf8'), rulesBoard);
  assert.equal(run(cwd, 'rules', 'add', 'P5', 'status=done', 'id=B6').status, 0);
  assert.match(run(cwd, 'rules', 'preview').stdout, /^B6 +Unranked +-> P5 +rule 5 +Closed bug$/m);
  const none = fixture(t);
  assert.match(run(none.cwd, 'rules', 'preview').stderr, /No priority rules yet\. Add one: rules add P1 type=bug/);
});

test('rules apply writes the previewed plan and refuses a stale token', t => {
  const { cwd, board } = ruled(t);
  const token = run(cwd, 'rules', 'preview').stdout.match(/^Preview token: ([a-f0-9]{64})$/m)?.[1];
  assert.ok(token);
  assert.equal(run(cwd, 'rules', 'add', 'P3', 'app=d').status, 0);
  assert.match(run(cwd, 'rules', 'apply', token).stderr, /The board or rule changed\. Run a new preview before applying\./);
  assert.equal(readFileSync(board, 'utf8'), rulesBoard);
  const fresh = run(cwd, 'rules', 'preview').stdout;
  assert.match(fresh, /^5 ticket\(s\) would change\.$/m);
  const next = fresh.match(/^Preview token: ([a-f0-9]{64})$/m)?.[1];
  writeFileSync(`${board}.lock`, '321 ps1\n');
  assert.match(run(cwd, 'rules', 'apply', next).stderr, /locked/i);
  rmSync(`${board}.lock`);
  const applied = run(cwd, 'rules', 'apply', next);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /^5 ticket\(s\) updated by the priority rules\.$/m);
  assert.equal(readFileSync(board, 'utf8'), rulesBoard
    .replace('[app: a] [severity: low]', '[app: a] [priority: P1] [priority-rule: 1] [severity: low]')
    .replace('B2 — Crash in d [app: d]', 'B2 — Crash in d [app: d] [priority: P3] [priority-rule: 5]')
    .replace('[app: c, a] [priority: P3]', '[app: c, a] [priority: P1] [priority-rule: 2]')
    .replace('[app: b] [priority: P2]', '[app: b] [priority: P1] [priority-rule: 1]')        // B7 first: A5 becomes P2 on the next line
    .replace('[app: b] [priority: P4]', '[app: b] [priority: P2] [priority-rule: 4]'));
  assert.equal(existsSync(`${board}.lock`), false);
  assert.doesNotMatch(run(cwd, 'rules', 'preview').stdout, /Preview token:/);
  assert.notEqual(run(cwd, 'rules', 'apply', next).status, 0);
});

test('A253: rules preview warns before a hand-set priority goes down; apply marks the rule, a manual apply clears it', t => {
  const { cwd, board } = fixture(t);
  const text = [
    '- [ ] B1 — Hand-set high [app: a] [priority: P1]',
    '- [ ] B2 — Rule-set high [app: a] [priority: P1] [priority-rule: 9] [owner: @sher]',
    '- [ ] B3 — Hand-set low [app: a] [priority: P5]',
  ].join('\n') + '\n';
  writeFileSync(board, text);
  assert.equal(run(cwd, 'rules', 'add', 'P3', 'app=a').status, 0);
  const shown = run(cwd, 'rules', 'preview');
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /^3 ticket\(s\) would change\.$/m);
  assert.match(shown.stdout, /^Warning: 1 ticket goes down from a priority set by hand: B1 P1 -> P3 \(rule 1\)\.$/m);
  assert.doesNotMatch(run(cwd, 'list').stdout, /priority-rule|\[owner/);
  const token = shown.stdout.match(/^Preview token: ([a-f0-9]{64})$/m)?.[1];
  assert.equal(run(cwd, 'rules', 'apply', token).status, 0);
  const applied = readFileSync(board, 'utf8');
  assert.equal(applied, text.replace(/\[priority: P[15]\]( \[priority-rule: 9\])?/g, '[priority: P3] [priority-rule: 1]'));
  assert.doesNotMatch(run(cwd, 'rules', 'preview').stdout, /^Warning:/m);
  const manual = preview(cwd, 'P2', 'id=B2');
  assert.equal(run(cwd, 'apply', manual.token, 'P2', 'id=B2').status, 0);
  assert.equal(readFileSync(board, 'utf8'), applied.replace('[priority: P3] [priority-rule: 1] [owner:', '[priority: P2] [owner:'));
});

test('A253: a manual apply to the level a ticket already has still strips its rule marker', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, '- [ ] B2 — Rule-set [app: a] [priority: P2] [priority-rule: 1]\n');
  const manual = preview(cwd, 'P2', 'id=B2');
  assert.match(manual.stdout, /^1 ticket\(s\) would change\.$/m);
  assert.match(manual.stdout, /^B2 +P2 +-> .*P2.* \(now hand-set\) /m);
  assert.equal(run(cwd, 'apply', manual.token, 'P2', 'id=B2').status, 0);
  assert.equal(readFileSync(board, 'utf8'), '- [ ] B2 — Rule-set [app: a] [priority: P2]\n');
  assert.equal(run(cwd, 'rules', 'add', 'P4', 'app=a').status, 0);
  assert.match(run(cwd, 'rules', 'preview').stdout, /^Warning: 1 ticket goes down from a priority set by hand: B2 P2 -> P4 \(rule 1\)\.$/m);
});

test('A253: rules remove leaves the [priority-rule: N] markers as they are; the marker still means rule-set', t => {
  const { cwd, board } = fixture(t);
  const text = '- [ ] B1 — Rule-set [app: a] [priority: P1] [priority-rule: 2]\n';
  writeFileSync(board, text);
  assert.equal(run(cwd, 'rules', 'add', 'P5', 'app=z').status, 0);
  assert.equal(run(cwd, 'rules', 'add', 'P3', 'app=a').status, 0);
  assert.equal(run(cwd, 'rules', 'remove', '1').status, 0);       // rule 2 is now rule 1; N stays 2 (SKILL.md)
  assert.equal(readFileSync(board, 'utf8'), text);
  const shown = run(cwd, 'rules', 'preview');
  assert.match(shown.stdout, /^B1 +P1 +-> P3 +rule 1 /m);
  assert.doesNotMatch(shown.stdout, /^Warning:/m);
});

test('rules add and edit refuse a value that holds whitespace then word=', t => {
  const { cwd } = ruled(t);
  const before = readFileSync(rulesFile(cwd), 'utf8');
  for (const condition of ['release=q3 scope=wide', 'release=v2 type=bug', 'app=a\tb=c']) {
    const added = run(cwd, 'rules', 'add', 'P3', condition);
    assert.equal(added.status, 1, condition);
    assert.match(added.stderr, /^Queue Jarvis: .*cannot contain whitespace followed by word=/m);
    const edited = run(cwd, 'rules', 'edit', '1', 'P3', 'app=a', condition);
    assert.equal(edited.status, 1, condition);
    assert.match(edited.stderr, /^Queue Jarvis: .*cannot contain whitespace followed by word=/m);
  }
  assert.equal(readFileSync(rulesFile(cwd), 'utf8'), before);
  assert.equal(run(cwd, 'rules', 'add', 'P3', 'release=next release').status, 0);
});

test('rules match any comma-separated part of a ticket tag value on every field', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, [
    '- [ ] F1 — Two releases [release: 1.0, 1.1]',
    '- [ ] F2 — Two owners [owner: Asha, Ben]',
    '- [ ] F3 — Other release [release: 2.0]',
  ].join('\n') + '\n');
  assert.equal(run(cwd, 'rules', 'add', 'P2', 'release=1.1').status, 0);
  assert.equal(run(cwd, 'rules', 'add', 'P3', 'owner=asha').status, 0);
  const shown = run(cwd, 'rules', 'preview');
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /^F1 +Unranked +-> P2 +rule 1 +Two releases$/m);
  assert.match(shown.stdout, /^F2 +Unranked +-> P3 +rule 2 +Two owners$/m);
  assert.doesNotMatch(shown.stdout, /^F3 /m);
  assert.equal(run(cwd, 'list', 'release=1.1').stdout.includes('F1'), false);
});

test('F262: [b] is the open status bench; [bench-tester:] is metadata, not title', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, '# TICKETS\n\n- [b] B90 — On the rig [bench-tester: @ben]\n- [%] B2 — Startup flicker\n- [x] B8 — Done\n');
  const bench = run(cwd, 'list', 'status=bench');
  assert.equal(bench.status, 0, bench.stderr);
  assert.match(bench.stdout, /B90/);
  assert.doesNotMatch(bench.stdout, /bench-tester/);
  assert.doesNotMatch(bench.stdout, /B2/);
  const dev = run(cwd, 'list', 'status=dev');
  assert.match(dev.stdout, /B2/);
  assert.doesNotMatch(dev.stdout, /B90/);
});

test('F207: [^] is the open status live; [live-tester:] is metadata, not title', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, '# TICKETS\n\n- [^] B9 — Live checked [app: installer] [live-tester: @asha]\n- [x] B8 — Done\n');
  const live = run(cwd, 'list', 'status=live');
  assert.equal(live.status, 0, live.stderr);
  assert.match(live.stdout, /B9/);
  assert.doesNotMatch(live.stdout, /live-tester/);
  const all = run(cwd, 'list');
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /B9/);
  assert.doesNotMatch(all.stdout, /B8/);
});

test('F216: [c] is the open status coded; [decide-from:] is metadata, not title', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, '# TICKETS\n\n- [c] F9 - coded thing [decide-from: ~]\n- [x] B8 — Done\n');
  const coded = run(cwd, 'list', 'status=coded');
  assert.equal(coded.status, 0, coded.stderr);
  assert.match(coded.stdout, /F9\b.*\bcoded thing$/m);
  assert.doesNotMatch(coded.stdout, /decide-from/);
  const all = run(cwd, 'list');
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /F9/);
  assert.doesNotMatch(all.stdout, /B8/);
});

// F217: automatic prioritisation - one entry point, three triggers, hand-set priorities asked
function autoFixture(t, board, rules) {
  const { cwd, board: path } = fixture(t);
  writeFileSync(path, board);
  mkdirSync(join(cwd, '.skillator'), { recursive: true });
  writeFileSync(rulesFile(cwd), rules);
  return { cwd, board: path };
}
const auto = (cwd, ...args) => {
  const result = run(cwd, 'auto', ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd().split(/\r?\n/).filter(Boolean);
};

test('F217: rules add takes a severity line; rules list shows it apart from the numbered rules', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n', '');
  assert.equal(run(cwd, 'rules', 'add', 'P1', 'type=bug').status, 0);
  const added = run(cwd, 'rules', 'add', 'severity', 'critical', 'words=data loss,crash', 'app=pay');
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /^S1  severity critical: words=data loss,crash app=pay$/m);
  assert.match(readFileSync(rulesFile(cwd), 'utf8'), /^- severity critical: words=data loss,crash app=pay$/m);
  assert.notEqual(run(cwd, 'rules', 'add', 'severity', 'urgent', 'app=x').status, 0);
  assert.notEqual(run(cwd, 'rules', 'add', 'P2', 'words=x').status, 0);
  const listed = run(cwd, 'rules', 'list');
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /^1 rule\(s\)\.$/m);
  assert.match(listed.stdout, /^1  P1: type=bug$/m);
  assert.match(listed.stdout, /^1 rule\(s\)\.\n1  P1: type=bug\n1 severity rule\(s\)\.\nS1  severity critical: words=data loss,crash app=pay$/m);
  assert.doesNotMatch(listed.stdout, /Invalid line/);
});

test('F217: auto log sets severity from rules, keeps a hand-written one, critical -> P1', t => {
  const board = '# TICKETS\n\n- [ ] B1 — Data loss on save [app: pay]\n- [ ] B2 — Crash [app: pay] [severity: low]\n- [ ] F3 — Slow page [app: web]\n';
  const { cwd, board: path } = autoFixture(t, board, '- severity critical: words=data loss,crash\n- severity medium: app=web\n');
  assert.deepEqual(auto(cwd, 'log', 'B1'), ['SEVERITY B1 critical', 'PRIORITY B1 unranked -> P1 rule critical']);
  assert.deepEqual(auto(cwd, 'log', 'B2'), ['PRIORITY B2 unranked -> P3 rule default']);
  assert.deepEqual(auto(cwd, 'log', 'F3'), ['SEVERITY F3 medium', 'PRIORITY F3 unranked -> P3 rule default']);
  assert.equal(readFileSync(path, 'utf8'), board
    .replace('[app: pay]\n', '[app: pay] [priority: P1] [priority-rule: critical] [severity: critical]\n')
    .replace('[severity: low]', '[priority: P3] [priority-rule: default] [severity: low]')
    .replace('[app: web]', '[app: web] [priority: P3] [priority-rule: default] [severity: medium]'));
  assert.equal(existsSync(`${path}.lock`), false);
});

test('F217: a hand-set priority the rules would change is asked, never written; rule-set ones are retagged', t => {
  const board = '# TICKETS\n\n- [ ] B1 — Hand [app: a] [priority: P4]\n- [ ] B2 — Ruled [app: a] [priority: P3] [priority-rule: 7]\n- [ ] B3 — Same hand [app: a] [priority: P2]\n';
  const { cwd, board: path } = autoFixture(t, board, '- P2: app=a\n');
  assert.deepEqual(auto(cwd, 'pending', 'B1', 'B2', 'B3'), ['PRIORITY B2 P3 -> P2 rule 1', 'ASK B1 P4 -> P2 rule 1']);
  assert.equal(readFileSync(path, 'utf8'), board.replace('[priority: P3] [priority-rule: 7]', '[priority: P2] [priority-rule: 1]'));
});

test('F217: auto pending ranks only the ticket given; critical keeps its P1 floor on every trigger', t => {
  const board = '# TICKETS\n\n- [ ] B1 — One [app: a] [severity: critical]\n- [ ] B2 — Two [app: a]\n';
  const { cwd } = autoFixture(t, board, '- P3: app=a\n');
  assert.deepEqual(auto(cwd, 'pending', 'B1'), ['PRIORITY B1 unranked -> P1 rule critical']);
  assert.notEqual(run(cwd, 'auto', 'pending').status, 0);
  assert.notEqual(run(cwd, 'auto', 'later', 'B1').status, 0);
  assert.notEqual(run(cwd, 'auto', 'pending', 'B9').status, 0);
});

test('F217 review: a critical ticket logged P1 stays P1 on a later pick or pending', t => {
  const board = '# TICKETS\n\n- [ ] B9 — Data loss [app: a] [severity: critical]\n';
  const { cwd, board: path } = autoFixture(t, board, '- P3: app=a\n');
  assert.deepEqual(auto(cwd, 'log', 'B9'), ['PRIORITY B9 unranked -> P1 rule critical']);
  assert.deepEqual(auto(cwd, 'pick'), ['ORDER B9 P1']);
  assert.deepEqual(auto(cwd, 'pending', 'B9'), []);
  assert.match(readFileSync(path, 'utf8'), /B9 — Data loss \[app: a\] \[priority: P1\] \[priority-rule: critical\] \[severity: critical\]/);
});

test('F217 review: a lower-case ID suffix (F12a) finds its row', t => {
  const { cwd, board: path } = autoFixture(t, '# TICKETS\n\n- [ ] F12a — Child [app: a]\n', '- P2: app=a\n');
  assert.deepEqual(auto(cwd, 'pending', 'F12a'), ['PRIORITY F12a unranked -> P2 rule 1']);
  assert.deepEqual(auto(cwd, 'pending', 'f12a'), []);
  assert.match(readFileSync(path, 'utf8'), /F12a — Child \[app: a\] \[priority: P2\] \[priority-rule: 1\]/);
});

test('review 2: rules preview keeps the critical P1 floor', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n\n- [ ] B1 — Crit [app: a] [severity: critical] [priority: P1]\n', '- P3: app=a\n');
  const preview = run(cwd, 'rules', 'preview');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /0 ticket\(s\) would change/);
});

test('review 2: an upper-case ID suffix (F12A) finds F12a', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n\n- [ ] F12a — Child [app: a]\n', '- P2: app=a\n');
  assert.deepEqual(auto(cwd, 'pending', 'F12A'), ['PRIORITY F12a unranked -> P2 rule 1']);
});

test('review 2: a hand-set critical below P1 is ASK on pending, KEPT once on pick', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n\n- [ ] B1 — Crit [app: a] [severity: critical] [priority: P3]\n', '- P3: app=a\n');
  assert.deepEqual(auto(cwd, 'pending', 'B1'), ['ASK B1 P3 -> P1 rule critical']);
  assert.deepEqual(auto(cwd, 'pick'), ['KEPT B1 P3 critical, hand-set', 'ORDER B1 P3']);
});

test('F217 review: rules edit refuses a severity level', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n', '- P1: type=bug\n');
  const edited = run(cwd, 'rules', 'edit', '1', 'severity', 'critical', 'app=a');
  assert.notEqual(edited.status, 0);
  assert.match(edited.stderr, /edit a severity rule by hand or remove and add/);
  assert.equal(readFileSync(rulesFile(cwd), 'utf8'), '- P1: type=bug\n');
});

test('F217 review: only N, critical or depends-on markers are rule-set; an empty or garbled one is hand-set', t => {
  const board = '# TICKETS\n\n- [ ] B1 — Empty [app: a] [priority: P4] [priority-rule: ]\n- [ ] B2 — Garbled [app: a] [priority: P4] [priority-rule: x7]\n- [ ] B3 — Ruled [app: a] [priority: P4] [priority-rule: critical]\n';
  const { cwd } = autoFixture(t, board, '- P5: app=a\n');
  const lowered = run(cwd, 'rules', 'preview');
  assert.equal(lowered.status, 0, lowered.stderr);
  assert.match(lowered.stdout, /Warning: 2 tickets go down from a priority set by hand: B1 P4 -> P5 \(rule 1\), B2 P4 -> P5 \(rule 1\)\./);
  writeFileSync(rulesFile(cwd), '- P2: app=a\n');
  assert.deepEqual(auto(cwd, 'pending', 'B1', 'B2', 'B3'), ['PRIORITY B3 P4 -> P2 rule 1', 'ASK B1 P4 -> P2 rule 1', 'ASK B2 P4 -> P2 rule 1']);
});

test('F217: a [depends-on:] blocker is raised to the highest priority of what it blocks', t => {
  const board = '# TICKETS\n\n- [ ] F1 — Base\n- [ ] F2 — Mid [depends-on: F1]\n- [ ] F3 — Top [priority: P1] [depends-on: F2]\n- [ ] F4 — Hand [priority: P5]\n- [ ] F5 — Needs F4 [priority: P2] [depends-on: F4]\n';
  const { cwd, board: path } = autoFixture(t, board, '');
  assert.deepEqual(auto(cwd, 'pick'), [
    'PRIORITY F1 unranked -> P1 rule depends-on', 'PRIORITY F2 unranked -> P1 rule depends-on', 'ASK F4 P5 -> P2 rule depends-on',
    'ORDER F1 P1', 'ORDER F2 P1', 'ORDER F3 P1', 'ORDER F5 P2', 'ORDER F4 P5']);
  assert.match(readFileSync(path, 'utf8'), /F1 — Base \[priority: P1\] \[priority-rule: depends-on\]/);
  assert.match(readFileSync(path, 'utf8'), /F4 — Hand \[priority: P5\]\n/);
});

test('F217: auto pick applies the rules, orders by priority then board order, unranked last and listed', t => {
  const board = '# TICKETS\n\n- [ ] F1 — Loose\n- [~] B2 — Bug [app: a]\n- [!] F3 — Waiting [priority: P2]\n- [c] F4 — Coded [app: a]\n- [ ] F5 — Also loose\n- [x] B6 — Done [app: a]\n';
  const { cwd, board: path } = autoFixture(t, board, '- P1: type=bug\n');
  assert.deepEqual(auto(cwd, 'pick'), ['PRIORITY B2 unranked -> P1 rule 1', 'ORDER B2 P1', 'ORDER F3 P2', 'ORDER F1 unranked', 'ORDER F5 unranked', 'UNRANKED F1', 'UNRANKED F5']);
  assert.equal(readFileSync(path, 'utf8'), board.replace('[app: a]\n- [!]', '[app: a] [priority: P1] [priority-rule: 1]\n- [!]'));
  assert.deepEqual(auto(cwd, 'pick', 'F5', 'F3'), ['ORDER F3 P2', 'ORDER F5 unranked', 'UNRANKED F5']);
});

test('F217: rules preview counts a critical or depends-on marker as rule-set, not hand-set', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n\n- [ ] F1 — Raised [app: a] [priority: P1] [priority-rule: depends-on]\n', '- P3: app=a\n');
  const preview = run(cwd, 'rules', 'preview');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /F1 .*P1 .*-> P3/);
  assert.doesNotMatch(preview.stdout, /Warning/);
});

test('F217: a fail move keeps its priority (ticket-meta never calls auto on a fail)', t => {
  const board = '# TICKETS\n\n- [c] B1 — Coded [app: a] [priority: P4]\n- [%] B2 — Testing [app: a] [priority: P4]\n';
  const { cwd, board: path } = autoFixture(t, board, '- P1: app=a\n');
  const meta = fileURLToPath(new URL('../../tickets-zordon/scripts/ticket-meta.sh', import.meta.url));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(cwd, '.gitconfig'), EMAIL: 'q@selftest.invalid' };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = t\n[safe]\n\tdirectory = *\n');
  for (const args of [['verify', 'B1', 'fail', 'red'], ['tested', 'B2', 'fail']]) {
    const result = spawnSync('sh', [meta, ...args], { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /PRIORITY|ASK/);
  }
  const text = readFileSync(path, 'utf8');
  assert.match(text, /- \[~\] B1 — Coded \[app: a\] \[priority: P4\]/);
  assert.match(text, /- \[~\] B2 — Testing \[app: a\] \[priority: P4\]/);
});

test('F217: aging lists open P3+ tickets older than 30 days by their row date, read-only', t => {
  const today = new Date().toISOString().slice(0, 10);
  const board = `# TICKETS\n\n- [ ] F1 — Old 2000-01-01 [priority: P3]\n- [ ] F2 — Old high 2000-01-01 [priority: P2]\n- [ ] F3 — New ${today} [priority: P5]\n- [ ] F4 — No date [priority: P4]\n- [x] F5 — Done 2000-01-01 [priority: P4]\n- [!] F6 — Old low (2000-02-01) [priority: P5]\n`;
  const { cwd, board: path } = autoFixture(t, board, '');
  const result = run(cwd, 'aging');
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trimEnd().split(/\r?\n/);
  assert.equal(lines.length, 2, result.stdout);
  assert.match(lines[0], /^AGING F1 P3 2000-01-01 \d+d$/);
  assert.match(lines[1], /^AGING F6 P5 2000-02-01 \d+d$/);
  assert.equal(readFileSync(path, 'utf8'), board);
});

test('review 3: a pick that just made a ticket critical asks, never KEPT', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n\n- [ ] B7 — Crash on save [app: a] [priority: P3]\n', '- severity critical: words=crash\n');
  const out = auto(cwd, 'pick');
  assert.ok(out.includes('ASK B7 P3 -> P1 rule critical'), out.join('\n'));
  assert.ok(!out.some(line => line.startsWith('KEPT')), out.join('\n'));
});

test('review 3: rules preview applies the critical floor with no matching rule', t => {
  const { cwd } = autoFixture(t, '# TICKETS\n\n- [ ] B2 — Crit [app: b] [severity: critical]\n', '- P2: app=a\n');
  const preview = run(cwd, 'rules', 'preview');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /B2/);
});

test('F221: auto log|pending|start gives an unranked ticket P3 default; a later rule wins; hand-set untouched; pick still UNRANKED', t => {
  const board = '# TICKETS\n\n- [ ] F1 — Loose [app: a]\n- [ ] F2 — Hand [app: a] [priority: P4]\n- [~] F3 — Started [app: a]\n- [ ] F4 — Picked [app: a]\n';
  const { cwd, board: path } = autoFixture(t, board, '');
  rmSync(rulesFile(cwd));
  assert.deepEqual(auto(cwd, 'log', 'F1'), ['PRIORITY F1 unranked -> P3 rule default']);
  assert.deepEqual(auto(cwd, 'log', 'F1'), []);
  assert.deepEqual(auto(cwd, 'pending', 'F2'), []);
  assert.deepEqual(auto(cwd, 'start', 'F3'), ['PRIORITY F3 unranked -> P3 rule default']);
  assert.deepEqual(auto(cwd, 'pick', 'F4'), ['ORDER F4 unranked', 'UNRANKED F4']);
  assert.notEqual(run(cwd, 'auto', 'start').status, 0);
  const text = readFileSync(path, 'utf8');
  assert.match(text, /F1 — Loose \[app: a\] \[priority: P3\] \[priority-rule: default\]\n/);
  assert.match(text, /F2 — Hand \[app: a\] \[priority: P4\]\n/);
  assert.match(text, /F4 — Picked \[app: a\]\n/);
  writeFileSync(rulesFile(cwd), '- P2: app=a\n');
  assert.deepEqual(auto(cwd, 'pending', 'F1'), ['PRIORITY F1 P3 -> P2 rule 1']);
});

test('F221 review: the default lands before depends-on, so an unranked blocker rises to it', t => {
  const { cwd, board: path } = autoFixture(t, '# TICKETS\n\n- [ ] F1 — Base\n- [ ] F2 — New [depends-on: F1]\n', '');
  rmSync(rulesFile(cwd));
  assert.deepEqual(auto(cwd, 'log', 'F2'), ['PRIORITY F1 unranked -> P3 rule depends-on', 'PRIORITY F2 unranked -> P3 rule default']);
  assert.match(readFileSync(path, 'utf8'), /F1 — Base \[priority: P3\] \[priority-rule: depends-on\]/);
});

test('B52: example tags in the text are not tags - backticked or bare mid-text; the write goes to the tag area', t => {
  const board = '# TICKETS\n\n- [ ] F1 — Says `[priority: P1]` and [app: a] in its words [app: b]\n';
  const { cwd, board: path } = autoFixture(t, board, '- P2: app=a\n- P4: app=b\n');
  assert.deepEqual(auto(cwd, 'log', 'F1'), ['PRIORITY F1 unranked -> P4 rule 2']);
  assert.equal(readFileSync(path, 'utf8'), board.replace('[app: b]', '[app: b] [priority: P4] [priority-rule: 2]'));
  assert.match(run(cwd, 'list').stdout, /F1 .*Says `\[priority: P1\]` and \[app: a\] in its words/);
  // review: an unclosed `[owner:` in the text does not swallow the real tag after it
  writeFileSync(path, '# TICKETS\n\n- [ ] F2 — fix the `[owner: parser [app: b]\n');
  assert.deepEqual(auto(cwd, 'log', 'F2'), ['PRIORITY F2 unranked -> P4 rule 2']);
});

test('B49: a lone CR inside a row - auto log ranks it, rules preview lists it, other rows keep their bytes', t => {
  const board = '# TICKETS\n\n- [ ] B1 — Stray\r [LANDED] [app: a]\n- [ ] B2 — Also stray\r here [app: b]\n';
  const { cwd, board: path } = autoFixture(t, board, '- P2: app=a\n- P4: app=b\n');
  assert.match(run(cwd, 'rules', 'preview').stdout, /^B1 +Unranked +-> P2 +rule 1 /m);
  assert.deepEqual(auto(cwd, 'log', 'B1'), ['PRIORITY B1 unranked -> P2 rule 1']);
  assert.equal(readFileSync(path, 'utf8'), board.replace('Stray\r [LANDED] [app: a]', 'Stray [LANDED] [app: a] [priority: P2] [priority-rule: 1]'));
});

const F200_BOARD = '# TICKETS\n\n- [ ] B1 - App row [app: web, api]\n- [ ] B2 - Source row [src: tester]\n- [ ] B3 - Owner row [owner: @asha]\n- [ ] F4 - Type row\n- [%] B5 - Status row\n- [ ] B6 - Severity row [severity: high]\n- [ ] B7 - Release row [release: R2]\n- [ ] B8 - Dependency row [depends-on: B1, B2]\n- [ ] B9 - Other row [priority: P3]\n';
for (const [selector, id] of [['app=api', 'B1'], ['src=tester', 'B2'], ['owner=@asha', 'B3'], ['type=feature', 'F4'], ['status=dev', 'B5'],
  ['severity=high', 'B6'], ['release=R2', 'B7'], ['depends-on=B2', 'B8']]) {
  test(`F200: ${selector} alone previews, applies and lists only ${id}`, t => {
    const { cwd, board } = fixture(t);
    writeFileSync(board, F200_BOARD);
    const preview = run(cwd, 'preview', 'P1', selector);
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(readFileSync(board, 'utf8'), F200_BOARD);   // a preview writes nothing
    const token = preview.stdout.match(/[a-f0-9]{64}/)?.[0];
    assert.ok(token, preview.stdout);
    // no approval token, or one that no preview gave: refused, nothing written
    for (const args of [['apply', 'P1', selector], ['apply', 'f'.repeat(64), 'P1', selector]]) {
      assert.notEqual(run(cwd, ...args).status, 0);
      assert.equal(readFileSync(board, 'utf8'), F200_BOARD);
    }
    const apply = run(cwd, 'apply', token, 'P1', selector);
    assert.equal(apply.status, 0, apply.stderr);
    const rows = readFileSync(board, 'utf8').split('\n');
    const old = F200_BOARD.split('\n');
    assert.deepEqual(rows.flatMap((row, i) => row === old[i] ? [] : [row.match(/ ([BF]\d) /)[1]]), [id]);
    assert.match(rows.find(row => row.includes(` ${id} `)), /\[priority: P1\]/);
    // the resulting queue: the new P1 first, then P3, then the unranked rows
    const listed = [...run(cwd, 'list').stdout.matchAll(/^([BF]\d) /gm)].map(m => m[1]);
    assert.deepEqual(listed.slice(0, 2), [id, 'B9']);
    assert.equal(listed.length, 9);
  });
}

test('F200: a selector that matches nothing gives no token; a wrong or empty selector is refused', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, F200_BOARD);
  assert.doesNotMatch(run(cwd, 'preview', 'P1', 'app=none').stdout, /[a-f0-9]{64}/);
  for (const args of [['preview', 'P1'], ['preview', 'P9', 'app=web'], ['preview', 'P1', 'colour=red'], ['preview', 'P1', 'app=']]) assert.notEqual(run(cwd, ...args).status, 0, args.join(' '));
  assert.equal(readFileSync(board, 'utf8'), F200_BOARD);
});
