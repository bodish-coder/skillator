import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { caseTypes, checkCatalogue, closingSetting, discover, doneWhen, inMainCheckout, matcher, naReasons, readLog, readyList, settingFile, uncovered, whyTest } from '../scripts/auto-optimus.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'auto-optimus.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'auto-optimus-'));
after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

// One git init, copied: a process for each of the many small repos is slow on Windows.
const empty = join(tmp, 'empty');
assert.equal(spawnSync('git', ['init', '-q', '--template=', empty]).status, 0);
// The same with one commit of a small product. The times are fixed, so the commit is the same in each run.
const base = { 'test/a.test.mjs': "test('adds two numbers', () => {});", 'src/a.mjs': '' };
const product = join(tmp, 'product');
cpSync(empty, product, { recursive: true });
for (const [path, text] of Object.entries(base)) { mkdirSync(dirname(join(product, path)), { recursive: true }); writeFileSync(join(product, path), text); }
const git = (cwd, ...args) => {
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=x', '-c', 'user.email=x@example.test', '-c', 'commit.gpgsign=false', '-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: '2026-12-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-01T00:00:00Z' } });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
git(product, 'add', '-A'); git(product, 'commit', '-qm', 'x');
const head0 = git(product, 'rev-parse', 'HEAD');
let count = 0;
function repo(files = {}, from = empty) {
  const root = join(tmp, `repo-${++count}`);
  cpSync(from, root, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
const cli = (cwd, ...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });

// ---- closing setting

test('only the exact setting gives auto; missing, malformed and unknown values give confirm', () => {
  const close = text => closingSetting(repo(text === undefined ? {} : { [settingFile]: text })).close;
  for (const text of ['close: auto', '# owner, 2026-12-27\n\nclose: auto\n', '\uFEFFclose: auto\r\n']) assert.equal(close(text), 'auto', JSON.stringify(text));
  for (const text of [undefined, '', '# close: auto', 'close: confirm', 'close:', 'close: Auto', 'close: yes', 'close: automatic', 'close: auto # yes',
    'close = auto', 'closed: auto', 'auto', 'close: auto\nclose: confirm', 'close: auto\nclose: auto', 'close: auto\nmode: fast', '{"close":"auto"}']) assert.equal(close(text), 'confirm', JSON.stringify(text));
  const folder = repo({ [`${settingFile}/x`]: 'close: auto' });
  assert.equal(closingSetting(folder).close, 'confirm', 'a setting that cannot be read');
});

test('setting auto or confirm writes the one line; any other word writes nothing', () => {
  const root = repo();
  const file = join(root, settingFile);
  for (const args of [['Auto'], ['yes'], [''], ['auto', 'confirm'], ['close: auto'], ['--help']]) {
    assert.equal(cli(root, 'setting', ...args).status, 2, args.join(' '));
    assert.equal(existsSync(file), false, args.join(' '));
  }
  assert.match(cli(root, 'setting').stdout, /^close: confirm \(default, no setting file\)/);
  assert.equal(existsSync(file), false, 'to look does not write');
  mkdirSync(dirname(file));
  for (const old of [undefined, 'close: auto', 'close: maybe\nclose: auto\n']) for (const word of ['auto', 'confirm', 'confirm']) {
    if (old) writeFileSync(file, old);
    const result = cli(root, 'setting', word);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`^close: ${word} `));
    assert.equal(readFileSync(file, 'utf8'), `close: ${word}\n`);
    assert.deepEqual(readdirSync(dirname(file)), ['auto-optimus.md'], 'no temporary file is left');
  }
  const folder = repo({ [`${settingFile}/x`]: 'keep' });
  assert.equal(cli(folder, 'setting', 'auto').status, 2, 'a folder in its place');
  assert.deepEqual(readdirSync(join(folder, '.skillator')), ['auto-optimus.md']);
  assert.equal(closingSetting(folder).close, 'confirm');
});

// ---- ready list

const cases = Object.fromEntries(caseTypes.map(type => [type, 'pass: "adds two numbers"']));
const source = () => "test('adds two numbers', () => {});";
// A log as the command `run` writes it.
let duration = 0;
const title = 'adds two numbers';
function tap({ passed = [title, 'b', 'c'], failed = [], cancelled = 0, skipped = 0, todo = 0, exit = failed.length || cancelled ? 1 : 0, extra = '', fault = failed.length > 0, commit = head0, program = 'test/a.test.mjs' } = {}) {
  const points = [...passed.map(name => `ok 1 - ${name}`), ...failed.map(name => `not ok 1 - ${name}`), ...Array.from({ length: cancelled }, () => 'not ok 1 - stopped'), ...Array.from({ length: skipped }, () => 'ok 1 - left out # SKIP'), ...Array.from({ length: todo }, () => 'ok 1 - left # TODO')];
  return `commit ${commit}\nprogram ${program}\n${fault ? 'fault\n' : ''}TAP version 13\n${points.map(point => `${point}\n  ---\n  type: 'test'\n  ...\n`).join('')}${extra}# tests ${points.length}\n# suites 0\n# pass ${passed.length}\n# fail ${failed.length}\n# cancelled ${cancelled}\n# skipped ${skipped}\n# todo ${todo}\n# duration_ms ${++duration}\nexit ${exit}\n`;
}
const goodLogs = { 'run.log': tap(), 'control.log': tap(), 'fault.log': tap({ passed: ['b', 'c'], failed: [title] }) };
const reader = logs => path => logs[path];
const clean = { exit: 0, pass: 3, fail: 0, skipped: 0, log: 'run.log' };
const control = { ...clean, log: 'control.log' };
const broke = { exit: 1, pass: 2, fail: 1, skipped: 0, log: 'fault.log' };
const machine = extra => ({ text: 'it adds', from: 'it adds', kind: 'machine', result: 'pass', program: 'test/a.test.mjs', command: 'node --test test/a.test.mjs',
  evidence: '3 pass', fault: 'removed the limit: -50 is no longer 0', control: 'the same copy with the limit: 3 pass', choice: 'reuse: it fits', cases, run: clean, controlRun: control, faultRun: broke, ...extra });
const person = { text: 'looks right', from: 'it adds', kind: 'person' };
const board = `- [%] F1 — it adds. Done when: it adds. [app: web]\n- [%] F2 — it adds. Done when: it adds. [app: web, api] [verified: OWNER 2026-12-01]\n- [c] F3 — Three.\n- [%] B4 — it adds. Done when: it adds. [app: api] [verified: PASS 2026-12-01]\n- [x] F5 — Five.\n`;
const programs = path => path === 'test/a.test.mjs' ? 'pass' : undefined;
const decide = (items, { setting = 'auto', id = 'F1', noLive = 'not-possible', rows = board, background, replaced, program = programs, logs = goodLogs, changed = () => '', ...other } = {}) => readyList([{ id, noLive, items, background, replaced, ...other }], rows, setting, program, source, reader(logs), changed)[0];
const promised = (promise, tags = '[app: web]') => ({ rows: `- [%] F1 — Done when: ${promise} ${tags}\n` });

test('a proved ticket follows the setting', () => {
  const auto = decide([machine()]);
  assert.deepEqual([auto.status, auto.close, auto.command], ['ready', 'auto', 'tested F1 pass --no-live not-possible']);
  for (const setting of ['confirm', undefined, 'AUTO', 'yes']) assert.equal(decide([machine()], { setting: setting ?? null }).close, 'confirm');
  assert.equal(decide([machine()], { noLive: 'system-test' }).command, 'tested F1 pass --no-live system-test');
});

test('auto never closes a ticket with a person item', () => {
  const row = decide([machine(), person]);
  assert.deepEqual([row.status, row.close, row.command], ['person', 'no', undefined]);
});

test('auto never closes a ticket with a failed item, also when the rest passed or needs a person', () => {
  for (const items of [[machine(), machine({ result: 'fail' })], [person, machine({ result: 'fail' })], [{ ...person, result: 'fail' }]]) {
    const row = decide(items);
    assert.deepEqual([row.status, row.close, row.command], ['failed', 'no', undefined]);
  }
});

test('auto never closes a ticket with missing evidence', () => {
  const broken = { 'no items': [], 'items is not a list': undefined, 'null item': [null], 'no text': [machine({ text: ' ' })], 'unknown kind': [machine({ kind: 'robot' })], 'no kind': [machine({ kind: undefined })],
    'no result': [machine({ result: undefined })], 'unknown result': [machine({ result: 'ok' })], 'program not in the catalogue': [machine({ program: 'src/a.mjs' })], 'no program': [machine({ program: undefined })],
    'no command': [machine({ command: '' })], 'no evidence': [machine({ evidence: '  ' })], 'evidence is not text': [machine({ evidence: true })], 'no proof that it can fail': [machine({ fault: undefined })], 'no control run': [machine({ control: undefined })], 'an open case without a reason': [machine({ cases: { ...cases, order: 'open: ' } })],
    'no choice': [machine({ choice: undefined })], 'choice without a reason': [machine({ choice: 'create: ' })], 'one good, one bad': [machine(), machine({ evidence: undefined })] };
  for (const type of caseTypes) for (const value of ['', 'done', 'not run', 'pass:', 'n/a: ']) broken[`case ${type} ${value}`] = [machine({ cases: { ...cases, [type]: value } })];
  broken['no normal case'] = [machine({ cases: { ...cases, normal: 'n/a: no' } })];
  for (const [name, items] of Object.entries(broken)) {
    const row = decide(items);
    assert.deepEqual([row.status, row.close, row.command], ['incomplete', 'no', undefined], name);
  }
  assert.equal(decide([machine()], { noLive: 'later' }).close, 'no', 'noLive');
});

test('a case that failed makes the ticket failed, also when the item says pass', () => {
  for (const value of ['fail: off by one', 'FAILED', ' fail']) assert.equal(decide([machine({ cases: { ...cases, boundary: value } })]).status, 'failed', value);
});

test('a case that nobody tested is told to a person, and auto does not close the ticket', () => {
  assert.ok(caseTypes.includes('order'), 'events in another order are a case of their own');
  const row = decide([machine({ cases: { ...cases, order: 'open: data after the exit' } })]);
  assert.deepEqual([row.status, row.close], ['ready', 'confirm']);
  assert.match(row.why.join(), /not tested: it adds: order, data after the exit/);
});

test('a case has a known name and one exact form, and an open case that is central needs a person', () => {
  for (const value of ['Open: two at once', 'OPEN: x', ' open: x', 'open:x', 'open - x', 'Pass: x', 'N/A: x', 'not tested', 7, null]) {
    const row = decide([machine({ cases: { ...cases, empty: value } })]);
    assert.deepEqual([row.status, row.close], ['incomplete', 'no'], String(value));
  }
  for (const value of ['pass: x', 'open: x', 'Open: two at the same time was not tested']) {
    const row = decide([machine({ cases: { ...cases, concurrent: value } })]);
    assert.deepEqual([row.status, row.close], ['incomplete', 'no'], value);
    assert.match(row.why.join(), /unknown case concurrent/);
  }
  for (const other of [{ items: [machine({ open: 'two at once' })] }, { cases: { empty: 'open: x' } }]) assert.match(decide([machine()], other).why.join(), /unknown field (?:open|cases)/);
  for (const cases2 of [{ ...cases, repeated: 'open-central: two at once' }, { ...cases, 'original-bug': 'open: the steps were not done' }]) {
    const row = decide([machine({ cases: cases2 })]);
    assert.deepEqual([row.status, row.close, row.command], ['person', 'no', undefined]);
    assert.match(row.why.join(), /it adds: (?:repeated, two at once|original-bug, the steps)/);
  }
});

test('only the numbers of three runs permit a close', () => {
  const no = extra => { const row = decide([machine(extra)]); assert.deepEqual([row.close === 'auto', row.why.length > 0], [false, true], JSON.stringify(extra)); };
  for (const name of ['run', 'controlRun']) for (const value of [undefined, null, 0, '3 pass', [0, 3, 0, 0], {}, { ...clean, exit: 1 }, { ...clean, pass: 0 }, { ...clean, fail: 1 }, { ...clean, skipped: 2 }, { ...clean, exit: '0' }, { ...clean, pass: true },
    { ...clean, pass: 1.5 }, { ...clean, pass: Infinity }, { ...clean, fail: null }, { ...clean, cancelled: 0 }, { exit: 0, pass: 3, fail: 0, log: 'run.log' }, { exit: 0, pass: 3, fail: 0, skipped: 0 }, { ...clean, log: '' }]) no({ [name]: value });
  for (const value of [undefined, 'it failed', clean, { ...broke, exit: 0 }, { exit: 1 }, { ...broke, exit: -1 }, { ...broke, fail: '1' }, { ...broke, fail: 0 }, { ...broke, pass: 0, fail: 0 }]) no({ faultRun: value });
});

test('a pass is refused when its own run is red, also when only the log says so', () => {
  const answer = (run, log) => { const row = decide([machine({ run: { ...clean, ...run } })], { logs: { ...goodLogs, 'run.log': tap(log) } }); return [row.status, row.close, row.command, /result is pass, but/.test(row.why[0])]; };
  const refused = ['incomplete', 'no', undefined, true];
  assert.deepEqual(answer({ exit: 1, pass: 65, fail: 15 }, { passed: [title], failed: ['x'] }), refused, 'the run of F174');
  for (const run of [{ exit: 1 }, { fail: 1 }, { pass: 0 }]) assert.deepEqual(answer(run, {}), refused, JSON.stringify(run));
  for (const log of [{ failed: ['x'] }, { exit: 1 }, { cancelled: 1 }, { passed: [] }]) assert.deepEqual(answer({}, log), refused, JSON.stringify(log));
});

test('an earlier red run goes to a person, and is the first thing that the person reads', () => {
  const redRun = { exit: 1, pass: 65, fail: 15, skipped: 0, log: 'red.log' };
  for (const rows of [board, board.replace('F1 — it adds', 'F1 — it adds, one part more')]) {
    const row = decide([machine({ choice: 'reuse: x', cases: { ...cases, empty: 'n/a: a reason of my own' } }), machine({ redRun })], { rows });
    assert.deepEqual([row.status, row.close], ['ready', 'confirm']);
    assert.match(row.why[0], /exit 1, 15 failed/);
  }
  assert.match(decide([machine({ redRun }), person]).why.join(), /exit 1, 15 failed/);
  for (const value of [null, 'load', {}, false]) assert.notEqual(decide([machine({ redRun: value })]).close, 'auto', String(value));
});

test('each number must agree with the log that it names, and the log must be readable', () => {
  const close = (logs, extra) => decide([machine(extra)], { logs: { ...goodLogs, ...logs } }).close;
  assert.equal(close({}), 'auto');
  assert.equal(close({ 'run.log': `\uFEFF${tap()}`.replaceAll('\n', '\r\n') }), 'auto', 'BOM and CRLF');
  const wrong = { 'one test more': { passed: [title, 'b', 'c', 'd'] }, 'one test less': { passed: [title, 'b'] }, skipped: { skipped: 1 }, cancelled: { cancelled: 1, exit: 0 }, todo: { todo: 1 }, 'exit 2': { exit: 2 } };
  for (const name of ['run.log', 'control.log']) for (const [what, log] of Object.entries(wrong)) assert.notEqual(close({ [name]: tap(log) }), 'auto', `${name} ${what}`);
  for (const [what, log] of Object.entries({ green: {}, 'two failed': { passed: ['c'], failed: [title, 'b'] }, 'exit 0': { passed: ['b', 'c'], failed: [title], exit: 0 } })) assert.notEqual(close({ 'fault.log': tap(log) }), 'auto', `fault ${what}`);
  const bad = { gone: undefined, empty: '', 'no version': tap().replace('TAP version 13\n', ''), 'a start that stopped before it': tap().replace('TAP version 13\n', 'TAP version 13\nTAP version 13\n'), 'no exit': tap().replace(/exit 0\n$/, ''), 'text after the exit': `${tap()}ok\n`, 'two runs in one file': tap() + tap(),
    'no count': tap().replace('# fail 0\n', ''), 'count two times': tap().replace('# fail 0\n', '# fail 0\n# fail 0\n'), 'a sum that is wrong': tap().replace('# tests 3', '# tests 4'), 'words': '3 pass, 0 fail\nexit 0\n', 'points that are not there': tap().replace(/^ok 1 - [bc]\n/gm, '') };
  for (const name of Object.keys(goodLogs)) for (const [what, text] of Object.entries(bad)) assert.equal(close({ [name]: text }), 'confirm', `${name}: ${what}`);
  assert.equal(close({ 'run.log': tap().replace('# pass 3', '# pass 2') }, { run: { ...clean, pass: 2 } }), 'confirm', 'a count that the points do not have');
  for (const [numbers, log] of [[{ exit: 0 }, { exit: 0 }], [{ pass: 0, fail: 0 }, { passed: [], failed: [] }]]) {
    const row = decide([machine({ faultRun: { ...broke, ...numbers } })], { logs: { ...goodLogs, 'fault.log': tap({ passed: ['b', 'c'], failed: [title], exit: 1, ...log }) } });
    assert.equal(row.close, 'confirm');
    assert.match(row.why.join(), /faultRun is not a run with a failed test/);
  }
  for (const extra of [{ controlRun: { ...control, log: 'run.log' } }, { run: control }]) assert.equal(close({}, extra), 'confirm', 'one log for two runs');
});

test('each log is of the program of the item, of the code as it is now, and of its own kind of run', () => {
  const row = (logs, extra) => decide([machine()], { logs: { ...goodLogs, ...logs }, ...extra });
  const bad = { passed: ['b', 'c'], failed: [title] };
  for (const [name, log] of [['run.log', {}], ['control.log', {}], ['fault.log', bad]]) {
    assert.match(row({ [name]: tap({ ...log, program: 'test/other.test.mjs' }) }).why.join(), /is a run of test\/other\.test\.mjs/, name);
    assert.match(row({ [name]: tap(log).replace(/^program .*\n/m, '') }).why.join(), new RegExp(`${name.replace('.', '\\.')} is a run of no known program`), name);
    for (const commit of ['', 'HEAD', 'abc', '--output=x']) assert.match(row({ [name]: tap({ ...log, commit }) }).why.join(), /names no commit/, `${name} ${commit}`);
    assert.match(row({ [name]: tap({ ...log, commit: 'a'.repeat(40) }) }, { changed: commit => commit === head0 ? '' : 'the code changed' }).why.join(), /the code changed/, name);
    assert.match(row({ [name]: tap({ ...log, fault: name !== 'fault.log' }) }).why.join(), /fault/, name);
  }
  assert.equal(readyList([{ id: 'F1', noLive: 'not-possible', items: [machine()] }], board, 'auto', programs, source, reader(goodLogs))[0].close, 'confirm', 'nobody looked at the code');
  for (const copy of [goodLogs['run.log'], goodLogs['run.log'].replaceAll('\n', '\r\n'), `${goodLogs['run.log']}\n`]) assert.match(row({ 'control.log': copy }).why.join(), /same content/);
  assert.equal(row({}).close, 'auto');
});

test('a quoted test has one result in a log, and a skipped or todo test has none', () => {
  const row = logs => decide([machine()], { logs: { ...goodLogs, ...logs } });
  for (const [name, log] of [['run.log', { passed: [title, title, 'b'] }], ['control.log', { passed: [title, title, 'b'] }], ['fault.log', { passed: [title, 'b'], failed: [title] }]]) assert.match(row({ [name]: tap(log) }).why.join(), /occurs 2 times/, name);
  const { passed, failed } = readLog(tap({ passed: ['a'], failed: ['x'], skipped: 1, todo: 1, extra: '' }).replace('ok 1 - left # TODO', 'not ok 1 - left # TODO'));
  assert.deepEqual([passed, failed], [['a'], ['x']]);
});

test('the quoted test passed in the run and the control, and the normal one failed in the fault run', () => {
  const answer = (logs, extra) => decide([machine(extra)], { logs: { ...goodLogs, ...logs } }).close;
  const other = { passed: ['b', 'c', 'adds three numbers'] };
  assert.equal(answer({ 'run.log': tap(other) }), 'confirm', 'not in the run');
  assert.equal(answer({ 'control.log': tap(other) }), 'confirm', 'not in the control');
  assert.equal(answer({ 'fault.log': tap({ passed: [title, 'c'], failed: ['b'] }) }), 'confirm', 'the fault broke another test');
  const error = `ok 1 - b\n  ---\n  error: |-\n    ok 1 - ${title}\n  ...\n`, b = "ok 1 - b\n  ---\n  type: 'test'\n  ...\n";
  for (const [what, log] of Object.entries({ comment: tap({ passed: ['b', 'c', 'd'], extra: `# ${title}\n# ok 1 - ${title}\n` }), 'error text': tap({ passed: ['b', 'c', 'd'] }).replace(b, error),
    'an empty suite': tap({ passed: ['b', 'c', 'd'], extra: `ok 1 - ${title}\n  ---\n  type: 'suite'\n  ...\n` }), 'a longer name': tap({ passed: ['b', 'c', `${title} and more`] }) })) {
    const row = decide([machine()], { logs: { ...goodLogs, 'run.log': log } });
    assert.equal(row.close, 'confirm', what);
    assert.match(row.why.join('\n'), /did not pass in run\.log/, `${what}: the log is readable`);
  }
  // a comment or an import line of the program is not a test
  const text = `import assert from 'node:assert';\n// refuses a negative price: not done yet\ntest('${title}', () => {});\n`;
  for (const name of ['refuses a negative price', 'import assert', 'negative price: not done yet']) {
    const row = readyList([{ id: 'F1', noLive: 'not-possible', items: [machine({ cases: { ...cases, normal: `pass: "${name}"` } })] }], board, 'auto', programs, () => text, reader(goodLogs), () => '')[0];
    assert.equal(row.close, 'confirm', name);
  }
  assert.equal(readyList([{ id: 'F1', noLive: 'not-possible', items: [machine()] }], board, 'auto', programs, () => "test('another test', () => {});", reader(goodLogs), () => '')[0].close, 'confirm', 'the logs of another program');
  const both = 'adds # two \\ numbers';
  const logs = { 'run.log': 'adds \\# two \\\\ numbers', 'control.log': 'adds \\# two \\\\ numbers' };
  const quoted = Object.fromEntries(caseTypes.map(type => [type, `pass: "${both}"`]));
  const row = readyList([{ id: 'F1', noLive: 'not-possible', items: [machine({ cases: quoted })] }], board, 'auto', programs, () => both, reader({ ...Object.fromEntries(Object.entries(logs).map(([path, name]) => [path, tap({ passed: [name, 'b', 'c'] })])), 'fault.log': tap({ passed: ['b', 'c'], failed: ['adds \\# two \\\\ numbers'] }) }), () => '')[0];
  assert.equal(row.close, 'auto', 'the escapes of the log');
});

test('a promise outside Done when needs an item or a person, and an item can quote it', () => {
  const rows = (text, tags = '[priority: P3]') => `- [%] F1 — ${text} Done when: it adds. ${tags}\n`;
  for (const text of ['a cart. It must refuse a negative price.', 'It adds. The refund part is still missing.', 'It adds. it adds. Part 2 waits.', 'It adds! [app: x] It must refuse a negative price.']) {
    const row = decide([machine()], { rows: rows(text) });
    assert.deepEqual([row.status, row.close], ['ready', 'confirm'], text);
  }
  const row = decide([machine()], { rows: rows('it adds. It must refuse a negative price.') });
  assert.match(row.why.join('\n'), /outside Done when[^\n]*It must refuse a negative price/);
  const second = from => machine({ text: 'second', from });
  assert.equal(decide([machine(), second('It must refuse a negative price')], { rows: rows('it adds. It must refuse a negative price.') }).close, 'auto');
  assert.equal(decide([machine(), second('refuse a negative price')], { rows: rows('it adds. It must refuse a negative price.') }).close, 'confirm', 'a piece of the sentence');
  assert.equal(decide([machine()], { rows: rows('it adds. It must refuse a negative price.'), background: ['It must refuse a negative price'] }).close, 'confirm', 'a person confirms the background');
  assert.equal(decide([machine(), { ...second('It must refuse a negative price'), result: 'fail' }], { rows: rows('it adds. It must refuse a negative price.') }).status, 'failed');
  for (const from of ['priority: P3', 'P3', '[app: x]', 'It must accept', 'it adds. Done when: it adds', 'F1']) assert.match(decide([machine(), second(from)], { rows: rows('it adds. [app: x]') }).why.join(), /not an exact quote/, from);
  for (const row of [rows('it adds. ❌'), '- [%] F1 — Done when: it adds ✗ [app: x]\n']) assert.notEqual(decide([machine()], { rows: row }).close, 'auto', row);
  assert.notEqual(decide([machine()], { rows: rows('it adds.', '[priority: P3] and it must refuse a negative price') }).close, 'auto', 'after the tags');
});

test('text cannot permit a close, and text that says something else than the numbers stops it', () => {
  const wrong = { evidence: ['not run', '0 pass, 0 fail', '6 pass, 1 fail', '6 pass, exit 1', 'exit 0, but 2 tests red', '6 pass, 2 cancelled', '3 pass, 2 skipped', '3 pass; it needs the owner'], control: ['6 pass, exit 1', 'none', 'not run'], fault: ['removed the box, stayed green', 'none', 'n/a', 'did nothing', 'not tried'] };
  for (const [name, values] of Object.entries(wrong)) for (const value of values) for (const numbers of [{}, { run: undefined, controlRun: undefined, faultRun: undefined }]) {
    assert.notEqual(decide([machine({ [name]: value, ...numbers })]).close, 'auto', `${name}: ${value}`);
  }
  for (const evidence of ['2026-12-27: 6 pass, 0 fail, 0 skipped', '12 of 12 passed', 'exit 0']) assert.equal(decide([machine({ evidence })]).close, 'auto', evidence);
});

test('a case permits a close with the name of a test that is in the program, or with a reason from the list', () => {
  const close = (type, value, more) => decide([machine({ cases: { ...cases, [type]: value } })], more).close;
  for (const value of ['pass: done', 'pass: never executed', 'pass: adds two numbers', 'pass: "adds three numbers"', 'pass: "adds"', 'pass: "        "', 'pass: ""', 'pass: "adds two numbers" but not on Windows', 'n/a: we had no time for it', 'n/a: left for later', 'n/a: nobody tested it', 'n/a: No input', 'n/a: no input here'])
    assert.equal(close('empty', value), 'confirm', value);
  for (const [type, reasons] of Object.entries(naReasons)) {
    for (const reason of reasons) assert.equal(close(type, `n/a: ${reason}`), 'auto', type);
    for (const other of caseTypes) if (type !== 'normal' && other !== type) for (const reason of naReasons[other]) if (!reasons.includes(reason)) assert.equal(close(type, `n/a: ${reason}`), 'confirm', `${type}: ${reason}`);
  }
  assert.deepEqual(Object.keys(naReasons), caseTypes);
  assert.equal(close('original-bug', 'n/a: not a bug ticket', { id: 'B4' }), 'confirm', 'a B ticket is a bug ticket');
  assert.equal(readyList([{ id: 'F1', noLive: 'not-possible', items: [machine()] }], board, 'auto', programs, undefined, reader(goodLogs), () => '')[0].close, 'confirm', 'the text of the program is not known');
});

test('a last result that is not a pass needs a person', () => {
  for (const last of ['fail', 'not run', true, 'passed']) assert.deepEqual([decide([machine()], { program: () => last }).status, decide([machine()], { program: () => last }).close], ['ready', 'confirm'], String(last));
});

test('only tags from the list may be on a row that closes by itself', () => {
  for (const tags of ['[verified: FAIL 2026-12-29]', '[verified: maybe]', '[verified: PASS]', '[verified: PASS 2026-12-29, one part left]', '[verified: PASS 2026-12-29] (testing: FAIL a.test.mjs; expected 0; actual 5)', '(testing: a.test.mjs, 3 pass)', '(verified FAIL 2026-12-01: one)', '(verified PASS 2026-12-01: one)',
    '[progress: 2 of 5 - left: login, mail]', '[progress: tests green; left commit]', '[progress: half]', '[progress: left: nothing much, only login]', '[live-tester: @c]', '[bench-tester: @c]', '[depends-on: F2]', '[decide: @sher]', '[decide-from: x]', '[new-tag: x]', '[App: web]',
    '[progress: negative price still accepted; left: nothing]', '[progress: done - left: nothing]', '[work-history: negative price still accepted]', '[working: negative price]', '[session: x]', '[src: owner wants a negative price refused]', '[src: broken]', '[app: web; still broken]', '[app: it breaks]', '[priority: P2 but broken]', '[priority: high]', '[priority-rule: negative-price-still-accepted]', '[owner: @a wants more]', '[owner: a]', '[tester: @b, who said no]', '[by: @c: no]', '(@cc-qapq:sabre:broken)', '(@cc-qapq: still broken)', '(@asha said no)',
    '(blocked: a key)', '(deferred: x)', '(no live test: planned)', '(a free note)', '@asha', '**Done 2026-12-01**']) for (const at of [`[app: web] ${tags}`, `${tags} [app: web]`]) {
    const row = decide([machine()], promised('it adds.', at));
    assert.notEqual(row.close, 'auto', at);
  }
  for (const tags of ['(blocked: a key)', '[decide: @sher]', '[live-tester: @c]']) assert.equal(decide([machine()], { rows: `- [%] F1 — One. ${tags} Done when: it adds. [app: web]\n` }).close, 'confirm', tags);
  for (const tags of ['', '[verified: PASS 2026-12-29]', '[progress: left: nothing]', '[src: owner] [priority: P2] [priority-rule: default] [owner: @a] [tester: @b] [by: @c] [session: cc-1ir0] [working: cu-pend21] [work-history: cc-o0kb, cx-next] (@cc-qapq:sabre:direct)', '[app: ops-board, teams-uhura] [src: F275] [priority-rule: owner-request] (@cu-db09:-:run)', '(@cc-qapq)']) assert.equal(decide([machine()], promised('it adds.', tags)).close, 'auto', tags);
});

test('one random change in a good ticket never gives a close, unless the new value is valid', () => {
  let seed = 316;
  const pick = list => list[(seed = (seed * 1103515245 + 12345) % 2147483648) % list.length];
  const quiet = Object.fromEntries(caseTypes.map(type => [type, naReasons[type].length ? `n/a: ${naReasons[type][0]}` : 'pass: "adds two numbers"']));
  const junk = [undefined, null, true, false, 0, 1, 2, -1, 1.5, NaN, '', ' ', '0', '3', 'pass', 'fail', 'open', 'none', 'n/a', 'yes', 'pass: ok', 'open: x', 'Open: x', 'fail: x', 'n/a: later', 'n/a: no input', 'n/a: one platform', 'pass: "adds two numbers"', 'machine', 'person', 'it adds', 'it', 'not run', [], {}, ['3 pass'], { exit: 0 }, clean, { ...clean, fail: 2 }, 'auto', 'system-test', 'not-possible', 'test/a.test.mjs', 'reuse: it fits'];
  const text = value => typeof value === 'string' && value.trim() !== '';
  const valid = {   // written from the rules, not from the program; the logs say 3 pass
    noLive: v => ['system-test', 'not-possible'].includes(v), background: v => v === undefined || (Array.isArray(v) && !v.length), replaced: v => v === undefined || (Array.isArray(v) && !v.length),
    text, command: text, evidence: v => text(v) && !['fail', 'none', 'n/a', 'not run', 'fail: x', 'n/a: later', 'n/a: no input', 'n/a: one platform', 'person'].includes(v), control: v => valid.evidence(v) || v === 'person', fault: v => valid.control(v),
    from: v => v === 'it adds', kind: v => v === 'machine', result: v => v === 'pass', program: v => v === 'test/a.test.mjs', choice: v => v === 'reuse: it fits',
    run: v => v === clean, controlRun: v => false, faultRun: v => false, log: v => false,
    exit: v => v === 0, pass: v => v === 3, fail: v => v === 0, skipped: v => v === 0,
    case: (v, type) => v === 'pass: "adds two numbers"' || (type !== 'normal' && naReasons[type].some(reason => v === `n/a: ${reason}`)), extra: v => false,
  };
  valid.text = v => text(v) && v !== 'person';
  let closed = 0;
  for (let i = 0; i < 6000; i++) {
    const item = machine({ cases: { ...quiet }, run: { ...clean }, controlRun: { ...control } }), ticket = { id: 'F1', noLive: 'not-possible', items: [item] };
    const value = pick(junk), field = pick(['noLive', 'background', 'replaced', ...Object.keys(item), 'case', 'case', 'exit', 'pass', 'fail', 'skipped', 'log', 'extra']);
    let ok;
    if (field === 'cases') { item.cases = value; ok = false; }
    else if (field === 'case') { const type = pick(caseTypes); item.cases[type] = value; ok = valid.case(value, type); }
    else if (['exit', 'pass', 'fail', 'skipped', 'log'].includes(field)) { item[pick(['run', 'controlRun'])][field] = value; ok = valid[field](value); }
    else if (field === 'extra') { pick([ticket, item, item.cases, item.run])[pick(['open', 'note', 'cancelled'])] = value; ok = false; }
    else { (['noLive', 'background', 'replaced'].includes(field) ? ticket : item)[field] = value; ok = valid[field](value); }
    const { close } = readyList([ticket], board, 'auto', programs, source, reader(goodLogs), () => '')[0];
    assert.equal(close === 'auto', ok, `${field} = ${JSON.stringify(value)}`);
    closed += ok;
  }
  assert.ok(closed > 100 && closed < 3000, `${closed} changes were valid`);
});

test('a quote is one whole part of the promise, or the ticket does not close by itself', () => {
  const quote = (promise, ...parts) => decide(parts.map(from => machine({ text: 'x', from })), promised(promise));
  for (const [promise, ...parts] of [['the total is zero', ...'thetoalisz r'.replace(' ', '')], ['the total is zero', 'the total', 'is zero'], ['the total is zero', 'the tot', 'al is zero'], ['TBD', 'TBD'], ['.', '.'],
    ['it adds, and login works', 'it adds, and login works'], ['it adds; login works', 'it adds; login works']]) assert.notEqual(quote(promise, ...parts).close, 'auto', parts.join('|'));
  for (const [promise, ...parts] of [['it adds, and login works.', 'it adds', 'login works.'], ['it adds (login works) or mail is sent', 'it adds', 'login works', 'mail is sent'], ['It adds. Login works.', 'It adds.', 'Login works.']]) assert.equal(quote(promise, ...parts).close, 'auto', parts.join('|'));
});

test('a part that a newer ticket replaced is told to a person, and is not a pass', () => {
  const rows = '- [%] F1 — Done when: it adds; the total is blue. [app: web]\n';
  const row = decide([machine()], { rows, replaced: [{ from: 'the total is blue', by: 'F232' }] });
  assert.deepEqual([row.status, row.close], ['ready', 'confirm']);
  assert.match(row.why.join(), /replaced by F232: the total is blue/);
  const seen = decide([machine({ cases: { ...cases, order: 'open: late data' } }), person], { rows, replaced: [{ from: 'the total is blue', by: 'F232' }] });
  assert.equal(seen.status, 'person');
  assert.match(seen.why.join(), /looks right.*replaced by F232.*not tested: it adds: order/, 'the person sees them too');
  for (const replaced of ['x', [null], [{ from: 'the total is blue' }], [{ from: 'the total is blue', by: 'a newer one' }], [{ from: 'the total is red', by: 'F232' }]])
    assert.equal(decide([machine()], { rows, replaced }).status, 'incomplete', JSON.stringify(replaced));
});

test('every part of Done when on the board needs an item with its exact words', () => {
  const rows = '- [%] F1 — Done when: it adds; it subtracts, and the total is blue. [app: web]\n';
  const item = from => machine({ text: from, from });
  const all = ['it adds', 'it subtracts', 'the total is blue'];
  assert.equal(doneWhen(rows), 'it adds; it subtracts, and the total is blue.');
  assert.deepEqual([decide(all.map(item), { rows }).status, decide(all.map(item), { rows }).close], ['ready', 'auto']);
  for (const left of all) {
    const row = decide(all.filter(part => part !== left).map(item), { rows });
    assert.deepEqual([row.status, row.close], ['incomplete', 'no'], left);
    assert.match(row.why.join(), new RegExp(`no item for this part of Done when: ${left.replace('the ', '')}`));
    const told = decide(all.filter(part => part !== left).map(item), { rows, background: [left] });
    assert.deepEqual([told.status, told.close], ['ready', 'confirm'], 'text that is left out needs a person');
    assert.match(told.why.join(), new RegExp(left));
  }
  for (const from of [undefined, '', 'It adds', 'it divides']) assert.match(decide([...all.map(item), machine({ from })], { rows }).why.join(), /not an exact quote/, String(from));
  assert.equal(decide(all.map(item), { rows, background: 'x' }).status, 'incomplete');
  assert.deepEqual(uncovered('a, b', ['b']), [], 'joining words do not count');
});

test('Done when ends at the tags and notes of the row, not at a bracket in its text', () => {
  const tags = ' [app: cli] [verified: PASS 2026-12-01] (a free note) (verified PASS 2026-12-01: all) (testing: node a.mjs, 3 pass) (@cc-ab12:sher:direct)';
  const promise = 'it prints [error: no file] (both ports) and exits 1 (sh and ps1)';
  for (const form of ['Done when: ', 'Done when ', 'done-when: ', 'Done = ', 'Done: ']) for (const end of [tags, '', ' (testing: node a.mjs, 3 pass) (@cc-ab12:sher:direct)', ' [app: cli]']) {
    assert.equal(doneWhen(`- [%] F1 — One. ${form}${promise}${end}`), promise, form + end);
  }
  assert.equal(doneWhen('- [%] F1 — One. Done when: the bar updates (live refresh every 5 s) [app: cli]'), 'the bar updates (live refresh every 5 s)');
  for (const none of ['- [%] F1 — Undo. The box must not look done when the total is zero [app: cli]', '- [%] F1 — The bar. It is not done when: x [app: cli]', '- [%] F1 — Set is done = true in the store [app: cli]', '- [%] F1 — One. done when pressed, it beeps [app: cli]',
    '- [%] F1 — One. **Done 2026-12-01: x** [app: cli]', '- [%] F1 — One. [app: cli] (Code Done: x)']) assert.equal(doneWhen(none), '', none);
});

test('no Done when, or a word that asks for a person, is never closed without a person', () => {
  assert.equal(doneWhen('- [%] F1 — One. Done = it adds. [app: web]'), 'it adds.');
  assert.deepEqual([decide([machine()], { rows: '- [%] F1 — One. [app: web]\n' }).status, decide([machine()], { rows: '- [%] F1 — One. [app: web]\n' }).close], ['ready', 'confirm']);
  for (const promise of ['the owner sees it', 'one live run passes', 'it looks good', 'it works on a phone']) {
    const row = decide([machine({ text: 'x', from: promise })], { rows: `- [%] F1 — One. Done when: ${promise}. [app: web]\n` });
    assert.deepEqual([row.status, row.close], ['ready', 'confirm'], promise);
  }
});

test('an earlier OWNER verdict needs a person, also with auto', () => {
  assert.deepEqual([decide([machine()], { id: 'F2' }).status, decide([machine()], { id: 'F2' }).close], ['ready', 'confirm']);
  assert.equal(decide([machine()], { id: 'B4' }).close, 'auto');
});

test('only one [%] row on the board can be ready', () => {
  for (const id of ['F3', 'F5', 'F99']) assert.equal(decide([machine()], { id }).status, 'incomplete', id);
  assert.equal(decide([machine()], { rows: board + '- [%] F1 — Again.\n' }).close, 'no');
});

test('a bad or repeated ID stops the list, so that no command can carry other text', () => {
  const list = ids => () => readyList(ids.map(id => ({ id, noLive: 'not-possible', items: [machine()] })), board, 'auto', programs);
  for (const ids of [['F1', 'F1'], ['F1; rm -rf x'], ['F1 pass'], [undefined], [7]]) assert.throws(list(ids), /ticket ID/, String(ids));
  for (const bad of [{}, [], null]) assert.throws(() => readyList(bad, board, 'auto', programs), /list of tickets/);
});

// ---- catalogue

const head = '| Program | Run | Covers | Safe | Last result | Proved |\n|---|---|---|---|---|---|\n';
const row = (program, run, rest = 'Totals | yes | pass 2026-12-27 | -') => `| ${program} | ${run} | ${rest} |\n`;
const good = row('`test/a.test.mjs`', '`node --test test/a.test.mjs`');
// The command line tests read the file list from git; here it is given, because git is slow for many small repos.
const problems = (table, files = base) => checkCatalogue(repo({ ...files, '.skillator/test-catalogue.md': table }), Object.keys(files)).problems;

test('a complete catalogue has no problems, and a missing one is a problem', () => {
  assert.deepEqual(problems(head + good), []);
  assert.deepEqual(problems(head + row('`test/a.test.mjs`', '`node --test test/a.test.mjs \\| cat`', 'a \\| b | no: slow | not run: slow | F1')), []);
  assert.match(checkCatalogue(repo(base)).problems[0], /does not exist/);
  assert.match(problems('no table').join(), /no entries/);
});

test('it finds a test file that no entry covers', () => {
  for (const [file, text] of Object.entries({ 'src/new.test.ts': '', 'tools/run.sh': 'case $1 in selftest) x ;; esac', 'pkg/test_x.py': '', 'pkg/y.py': 'import unittest', 'src/lib.rs': '#[cfg(test)]\nmod t {}',
    'lib/odd.mjs': "import { test } from 'node:test'", 'a/fixtures/in.txt': '', 'sim/simulator.py': '', '.github/workflows/ci.yml': '', 'pkg/package.json': '{"scripts":{"test":"x"}}' })) {
    assert.match(problems(head + good, { ...base, [file]: text }).join(), new RegExp(`no entry covers ${file.replace(/\./g, '\\.')}`), file);
  }
  assert.match(problems(head + good, { ...base, 'test/b.test.mjs': '' }).join(), /no entry covers test\/b\.test\.mjs/, 'the entry of a.test.mjs does not cover b.test.mjs');
});

test('it leaves out product code and documents, and an exclusion needs a reason', () => {
  for (const file of ['src/a.mjs', 'docs/tests.md', 'src/contest.mjs', 'src/latest.mjs', 'specs/x/spec.md']) assert.equal(whyTest(file, () => ''), '', file);
  const files = { ...base, 'src/check-in.mjs': '' };
  assert.deepEqual(problems(`${head}${good}\n| Not a test program | Reason |\n|---|---|\n| \`src/check-in.mjs\` | Hotel page |\n`, files), []);
  assert.match(problems(`${head}${good}\n| Not a test program | Reason |\n|---|---|\n| \`src/check-in.mjs\` |  |\n`, files).join(), /give a reason/);
});

test('a file that goes away after the file list was made does not stop the search', () => {
  assert.deepEqual(discover(repo(base), ['gone.mjs', ...Object.keys(base)]).map(row => row.path), ['test/a.test.mjs']);
});

test('it finds an entry whose file or command target is gone', () => {
  assert.match(problems(head + good + row('`test/old.test.mjs`', '`node --test test/a.test.mjs`')).join(), /test\/old\.test\.mjs is gone/);
  assert.match(problems(head + row('`test/a.test.mjs`', '`node tools/run.mjs test/a.test.mjs`')).join(), /needs tools\/run\.mjs, which is gone/);
  assert.match(problems(head + row('`test/a.test.mjs`', '`node --test "test/*.spec.mjs"`')).join(), /needs test\/\*\.spec\.mjs/);
  assert.match(problems(head + row('`test/a.test.mjs`', '`node run.mjs`')).join(), /needs run\.mjs/);
  const pkg = { ...base, 'app/package.json': '{"scripts":{"test":"x"}}' };
  const npm = command => problems(head + row('`test/a.test.mjs` `app/package.json`', `\`${command}\``), pkg);
  assert.deepEqual(npm('npm --prefix app test'), []);
  assert.deepEqual(npm('npm --prefix app run test -- --fast'), []);
  assert.match(npm('npm --prefix app run bench').join(), /npm script bench in app/);
  assert.match(npm('npm test').join(), /npm script test in \./);
  assert.match(npm('npm -w app run bench').join(), /npm script bench in app/);
  for (const command of ['npm -w app test', 'npm run -w app test', 'npm --prefix=app test', 'npm --prefix app t', 'npm test --workspace=app', 'npm exec vitest', 'A=x/y npm ci', 'npm ci 2>/dev/null', 'npm ci > /dev/null', 'npm ci', 'node --test ./test/*.test.mjs', 'node --test test/**/*.test.mjs', 'npm test --workspace @x/app', 'pnpm --filter @x/app test', 'go test ./...', 'pytest test/a.test.mjs::test_a']) assert.deepEqual(npm(command), [], command);
  assert.match(npm('pytest test/b.py::test_a').join(), /needs test\/b\.py/);
  const tool = text => problems(head + good + row('`tools/run.sh`', '`sh tools/run.sh --selftest`'), { ...base, 'tools/run.sh': text });
  assert.deepEqual(tool('[ "$1" = --selftest ]'), []);
  assert.match(tool('echo hi').join(), /has no self-test now/);
});

test('it refuses a row that hides something', () => {
  assert.match(problems(head + good + row('`test/**`', '`node --test`')).join(), /too wide/);
  assert.match(problems(head + good + row('`**`', '`node --test`')).join(), /too wide/);
  assert.match(problems(head + good + row('`*/a.test.mjs`', '`node --test`')).join(), /too wide/);
  assert.match(problems(head + row('`test/a.test.mjs`', 'by hand')).join(), /run command/);
  for (const last of ['pass', 'ok 2026-12-27', 'fail 2026-12-27', 'not run', '', 'pass today']) assert.match(problems(head + row('`test/a.test.mjs`', '`node --test`', `x | yes | ${last} | -`)).join(), /Last result/, last);
  for (const safe of ['no', 'maybe', '']) assert.match(problems(head + row('`test/a.test.mjs`', '`node --test`', `x | ${safe} | pass 2026-12-27 | -`)).join(), /Safe/, safe);
});

// ---- command line

const full = setting => repo({ 'TICKETS.md': board, '.skillator/test-catalogue.md': head + good, ...(setting ? { [settingFile]: setting } : {}) }, product);
const results = join(tmp, 'results.json');
for (const [path, text] of Object.entries(goodLogs)) writeFileSync(join(tmp, path), text);
const later = seconds => { const at = new Date(Date.now() + seconds * 1000); utimesSync(results, at, at); };   // when the results were written

test('ready prints the close list only with auto, and every command only reads', () => {
  writeFileSync(results, JSON.stringify([{ id: 'F1', noLive: 'not-possible', items: [machine()] }, { id: 'F2', noLive: 'not-possible', items: [machine()] }, { id: 'B4', items: [person] }]));
  later(60);
  for (const [setting, close, confirm] of [['close: auto', 1, 1], ['close: confirm', 0, 2], ['close: maybe', 0, 2], [undefined, 0, 2]]) {
    const root = full(setting);
    const state = () => spawnSync('git', ['-C', root, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).stdout + readFileSync(join(root, 'TICKETS.md'), 'utf8');
    const before = state();
    const ready = cli(root, 'ready', results);
    assert.equal(ready.status, 0, ready.stderr);
    assert.match(ready.stdout, new RegExp(`Close now: ${close}\\n`), setting);
    assert.match(ready.stdout, new RegExp(`Ready to confirm by a person: ${confirm}\\n`), setting);
    assert.match(ready.stdout, /reuse 2, extend 0, repair 0, create 0/);
    for (const command of ['check', 'discover', 'tickets', 'setting']) assert.equal(cli(root, command).status, 0, command);
    assert.equal(state(), before);
  }
});

test('a yes does not count for results that are older than it', () => {
  writeFileSync(results, JSON.stringify([{ id: 'F1', noLive: 'not-possible', items: [machine()] }]));
  const root = full('close: auto');
  for (const [seconds, close] of [[-60, 0], [60, 1]]) {
    later(seconds);
    const { stdout } = cli(root, 'ready', results);
    assert.match(stdout, new RegExp(`Close now: ${close}\\n`), String(seconds));
    assert.equal(/^close: confirm \(these results are older than the yes/.test(stdout), !close);
  }
  const at = new Date();
  for (const file of [results, join(root, settingFile)]) utimesSync(file, at, at);
  assert.match(cli(root, 'ready', results).stdout, /Close now: 0\n/, 'the same moment');
  const asked = full();
  writeFileSync(results, readFileSync(results));
  cli(asked, 'setting', 'auto');
  assert.match(cli(asked, 'ready', results).stdout, /Close now: 0\n/, 'the run that asked');
});

test('ready closes nothing when the last result of the program is a failure', () => {
  writeFileSync(results, JSON.stringify([{ id: 'F1', noLive: 'not-possible', items: [machine()] }]));
  later(60);
  const run = (...last) => cli(repo({ 'TICKETS.md': board, [settingFile]: 'close: auto', '.skillator/test-catalogue.md': head + last.map(text => row('`test/a.test.mjs`', '`node --test test/a.test.mjs`', `Totals | yes | ${text} | -`)).join('') }, product), 'ready', results).stdout;
  assert.match(run('pass 2026-12-27'), /Close now: 1\n/);
  for (const last of [['fail 2026-12-30: total is 5'], ['not run: slow'], ['pass 2026-12-27', 'fail 2026-12-30: x']]) assert.match(run(...last), /Close now: 0\n[^]*Ready to confirm by a person: 1\n[^]*last result/, last.join());
});

test('ready says to ask the user only when a ticket is proved and no valid setting exists', () => {
  const ask = (setting, tickets) => {
    writeFileSync(results, JSON.stringify(tickets));
    return /^Ask the user one time/m.test(cli(full(setting), 'ready', results).stdout);
  };
  const proved = [{ id: 'F1', noLive: 'not-possible', items: [machine()] }];
  for (const setting of [undefined, 'close: maybe']) assert.equal(ask(setting, proved), true, String(setting));
  for (const setting of ['close: auto', 'close: confirm']) assert.equal(ask(setting, proved), false, setting);
  for (const items of [[person], [machine({ result: 'fail' })], [machine({ evidence: '' })]]) assert.equal(ask(undefined, [{ ...proved[0], items }]), false, 'nothing is proved');
});

test('ready closes nothing when the catalogue has a problem or the program is gone', () => {
  const run = files => { const root = repo({ 'TICKETS.md': board, [settingFile]: 'close: auto', ...files }, product); return cli(root, 'ready', results).stdout; };
  const write = extra => writeFileSync(results, JSON.stringify([{ id: 'F1', noLive: 'not-possible', items: [machine(extra)] }])) || later(60);
  write();
  assert.match(run({ '.skillator/test-catalogue.md': head + good }), /Close now: 1\n/);
  const bad = head + good + row('`test/old.test.mjs`', '`node --test test/old.test.mjs`');
  assert.match(run({ '.skillator/test-catalogue.md': bad }), /^close: confirm \(the catalogue has \d+ problems[^]*Close now: 0\n[^]*Ready to confirm by a person: 1\n/);
  write({ program: 'test/old.test.mjs' });
  assert.match(run({ '.skillator/test-catalogue.md': bad }), /Incomplete, not proved: 1\n/);
  write({ program: 'any/thing.mjs' });
  assert.match(run({ '.skillator/test-catalogue.md': head + good + row('`**`', '`node --test`') }), /Incomplete, not proved: 1\n/);
});

test('a submodule, which is a folder in the file list, does not stop the commands', () => {
  const root = full();
  const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  mkdirSync(join(root, 'vendor', 'three.js'), { recursive: true });
  assert.equal(git('update-index', '--add', '--cacheinfo', '160000,1111111111111111111111111111111111111111,vendor/three.js').status, 0);
  assert.match(git('ls-files').stdout, /vendor\/three\.js/);
  assert.equal(cli(root, 'check').status, 0, cli(root, 'check').stderr);
  assert.ok(discover(root).every(found => found.path !== 'vendor/three.js'));
});

test('tickets shows only [%] rows, by app or ID; check fails with exit 1; bad input with 2', () => {
  const root = full();
  assert.match(cli(root, 'tickets').stdout, /^F1 [^]*^F2 [^]*^B4 [^]*^3 \[%\] tickets$/m);
  assert.match(cli(root, 'tickets', '--app', 'api').stdout, /^F2 [^]*^B4 [^]*^2 \[%\] tickets$/m);
  assert.match(cli(root, 'tickets', 'f1', 'F3', 'F5').stdout, /^- \[%\] F1 [^]*^1 \[%\] tickets; not in \[%\]: F5, F3$/m);
  writeFileSync(join(root, 'test', 'new.test.mjs'), '');
  assert.equal(cli(root, 'check').status, 1);
  assert.equal(cli(root, 'nonsense').status, 2);
  writeFileSync(results, 'not json');
  assert.equal(cli(root, 'ready', results).status, 2);
});

test('a git.exe in the current folder is not started', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  const root = full();
  copyFileSync(join(process.env.SystemRoot, 'System32', 'whoami.exe'), join(root, 'git.exe'));
  // Some hosts set this variable, which hides the danger.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^NoDefaultCurrentDirectoryInExePath$/i.test(key)));
  const result = spawnSync(process.execPath, [script, 'setting'], { cwd: root, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^close: confirm/);
});

const cart = { 'src/cart.mjs': 'export const total = (p, d) => d > 100 ? 0 : p * (1 - d / 100);\n',
  'test/a.test.mjs': `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from '../src/cart.mjs';\ntest('adds two numbers', () => { console.log('ok 1 - no test'); assert.equal(total(5, 150), 0); });\ntest('b', () => {});\ntest('c', () => {});\n` };
const shop = join(tmp, 'shop');
cpSync(product, shop, { recursive: true });
for (const [path, text] of Object.entries(cart)) writeFileSync(join(shop, path), text);
git(shop, 'add', '-A'); git(shop, 'commit', '-qm', 'cart');
const broken = 'export const total = (p, d) => p * (1 - d / 100);\n';

test('run makes the three logs, and ready closes only while the code is the same', () => {
  const root = repo({ 'TICKETS.md': board, '.skillator/test-catalogue.md': head + good, [settingFile]: 'close: auto' }, shop);
  const copy = join(tmp, 'worktree');
  git(root, 'worktree', 'add', '-q', '--detach', copy);
  const place = join(tmp, 'logs');
  mkdirSync(place);
  const run = (cwd, log, ...more) => cli(cwd, 'run', 'test/a.test.mjs', '--log', join(place, log), ...more);
  const first = run(root, 'run.log');
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(JSON.parse(first.stdout), { ...clean, log: join(place, 'run.log') });
  assert.equal(run(copy, 'control.log').status, 0);
  writeFileSync(join(copy, 'src/cart.mjs'), broken);
  assert.equal(run(copy, 'fault.log', '--fault').status, 1);
  assert.match(readFileSync(join(place, 'run.log'), 'utf8'), /^commit [0-9a-f]{40}\nprogram test\/a\.test\.mjs\nTAP version 13\n[^]*\nexit 0\n$/);
  assert.match(readFileSync(join(place, 'fault.log'), 'utf8'), /^commit [0-9a-f]{40}\nprogram test\/a\.test\.mjs\nfault\nTAP version 13\n[^]*\nexit 1\n$/);
  const file = join(place, 'results.json');
  const at = new Date(Date.now() + 60_000);
  const write = extra => { writeFileSync(file, JSON.stringify([{ id: 'F1', noLive: 'not-possible', items: [machine(extra)] }])); utimesSync(file, at, at); };
  const ready = (cwd = root) => cli(cwd, 'ready', file).stdout;
  write();
  assert.match(ready(), /Close now: 1\n/);
  write({ controlRun: { ...control, log: './run.log' } });
  assert.match(ready(), /Close now: 0\n[^]*same content/);
  write();
  // ticket-meta closes on the board of the main checkout, so only a run there can give a close.
  for (const path of ['TICKETS.md', '.skillator/test-catalogue.md', settingFile]) { mkdirSync(dirname(join(copy, path)), { recursive: true }); copyFileSync(join(root, path), join(copy, path)); }
  writeFileSync(join(copy, 'src/cart.mjs'), cart['src/cart.mjs']);
  assert.match(ready(copy), /^close: confirm \(.*run ready in the main checkout\)\n[^]*Close now: 0\n[^]*confirm by a person: 1\n/, 'a worktree with the same code');
  for (const [what, row] of [['a new promise', board.replace('it adds. [app: web]', 'it adds; it prints the total. [app: web]')], ['a failure note', board.replace('[app: web]', '[app: web] \u274c 150 gave -50')]]) {
    assert.notEqual(row, board);
    writeFileSync(join(root, 'TICKETS.md'), row);
    for (const cwd of [root, copy]) assert.match(ready(cwd), /Close now: 0\n/, what);
  }
  // changes that are not code
  writeFileSync(join(root, 'TICKETS.md'), `${board}\n`); writeFileSync(join(root, '.skillator/note.txt'), 'x'); mkdirSync(join(root, '.claude/worktrees'), { recursive: true }); writeFileSync(join(root, '.claude/worktrees/x'), 'x');
  assert.match(ready(), /Close now: 1\n/);
  writeFileSync(join(root, 'src/new.mjs'), '');
  assert.match(ready(), /Close now: 0\n[^]*src\/new\.mjs/, 'a file that is in no commit');
  rmSync(join(root, 'src/new.mjs'));
  assert.match(ready(), /Close now: 1\n/);
  writeFileSync(join(root, 'src/cart.mjs'), broken);
  assert.match(ready(), /Close now: 0\n[^]*code changed/, 'not committed');
  for (const flag of ['assume-unchanged', 'skip-worktree']) {
    git(root, 'update-index', `--${flag}`, 'src/cart.mjs');
    assert.match(ready(), /Close now: 0\n[^]*hides[^\n]*src\/cart\.mjs/, flag);
    git(root, 'update-index', `--no-${flag}`, 'src/cart.mjs');
  }
  git(root, 'commit', '-qam', 'break the product');
  assert.match(ready(), /Close now: 0\n[^]*code changed/, 'committed');
  assert.match(ready(copy), /Close now: 0\n/, 'the main checkout is broken and the worktree is on the old, good commit');
  writeFileSync(join(root, 'src/cart.mjs'), cart['src/cart.mjs']);
  assert.match(ready(), /Close now: 0\n[^]*not committed/, 'the good code is on the disk, but the commit is broken');
  git(root, 'commit', '-qam', 'repair it');
  assert.match(ready(), /Close now: 1\n/, 'the same code in another commit');
  assert.deepEqual([root, copy, tmp].map(inMainCheckout), [true, false, false], 'a folder where git cannot tell the main checkout gives no close');
  writeFileSync(join(place, 'run.log'), readFileSync(join(place, 'run.log'), 'utf8').replace(/^commit \w+/, `commit ${'a'.repeat(40)}`));
  assert.match(ready(), /Close now: 0\n[^]*not known/);
  rmSync(join(place, 'run.log'));
  assert.match(ready(), /Close now: 0\n[^]*run\.log cannot be read/);
});

test('run refuses to start when the log would not show the code of the commit', () => {
  const root = repo({ 'TICKETS.md': board }, shop);
  const log = join(tmp, 'refused.log');
  const refused = (what, args, words) => {
    const result = cli(root, 'run', ...args);
    assert.deepEqual([result.status, existsSync(log)], [2, false], what);
    assert.match(result.stderr, words, what);
  };
  const test1 = ['test/a.test.mjs', '--log', log];
  refused('a fault run without a fault', [...test1, '--fault'], /no fault/);
  writeFileSync(join(root, 'src/new.mjs'), '');
  for (const more of [[], ['--fault']]) refused('an untracked file', [...test1, ...more], /src\/new\.mjs/);
  rmSync(join(root, 'src/new.mjs'));
  writeFileSync(join(root, 'src/cart.mjs'), broken);
  refused('a changed file', test1, /changed/);
  git(root, 'add', '-A', 'src');
  refused('a staged change', test1, /changed/);
  writeFileSync(join(root, 'test/a.test.mjs'), "throw new Error('x');\n");
  refused('the fault is in the test', [...test1, '--fault'], /in the test/);
  for (const flag of ['assume-unchanged', 'skip-worktree']) {
    git(root, 'reset', '-q', '--hard');
    git(root, 'update-index', `--${flag}`, 'src/cart.mjs');
    writeFileSync(join(root, 'src/cart.mjs'), broken);
    refused(flag, test1, /hides[^\n]*src\/cart\.mjs/);
    git(root, 'update-index', `--no-${flag}`, 'src/cart.mjs');
  }
  git(root, 'reset', '-q', '--hard');
  for (const name of [...'*?[]{}', '@(a)', '+(a)', '!(x)', 'a|b', '\u00e9']) refused(name, [`test/${name}.test.mjs`, '--log', log], /only letters/);
  copyFileSync(join(root, 'test/a.test.mjs'), join(root, 'test/my a-1_b.test.mjs')); git(root, 'add', 'test'); git(root, 'commit', '-qm', 'a name with a space');
  const spaced = cli(root, 'run', 'test/my a-1_b.test.mjs', '--log', join(tmp, 'spaced.log'));
  assert.deepEqual([spaced.status, JSON.parse(spaced.stdout).pass], [0, 3], spaced.stderr);
  for (const args of [[], ['test/a.test.mjs'], ['--log', log], [...test1, 'src/cart.mjs'], [...test1, '--fast']]) refused(args.join(' '), args, /usage/);
  refused('no such program', ['test/none.test.mjs', '--log', log], /not in the repo/);
  mkdirSync(join(root, '.skillator')); writeFileSync(join(root, '.skillator/x.test.mjs'), '');
  refused('a program that no commit check sees', ['.skillator/x.test.mjs', '--log', log], /not in the repo/);
  writeFileSync(log, 'keep');
  assert.equal(cli(root, 'run', ...test1).status, 2);
  assert.equal(readFileSync(log, 'utf8'), 'keep', 'it writes over no file');
  rmSync(log);
  writeFileSync(join(root, 'test/a.test.mjs'), "import { writeFileSync } from 'node:fs';\nwriteFileSync('src/cart.mjs', '');\n"); git(root, 'commit', '-qam', 'a test that writes');
  refused('the code changed during the run', test1, /during the run/);
});
