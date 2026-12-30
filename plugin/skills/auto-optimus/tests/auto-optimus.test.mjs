import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { caseTypes, checkCatalogue, closingSetting, discover, doneWhen, matcher, naReasons, readyList, settingFile, uncovered, whyTest } from '../scripts/auto-optimus.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'auto-optimus.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'auto-optimus-'));
after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

// One git init, copied: a process for each of the many small repos is slow on Windows.
const empty = join(tmp, 'empty');
assert.equal(spawnSync('git', ['init', '-q', '--template=', empty]).status, 0);
let count = 0;
function repo(files = {}) {
  const root = join(tmp, `repo-${++count}`);
  cpSync(empty, root, { recursive: true });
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
const clean = { exit: 0, pass: 3, fail: 0, skipped: 0 };
const machine = extra => ({ text: 'it adds', from: 'it adds', kind: 'machine', result: 'pass', program: 'test/a.test.mjs', command: 'node --test test/a.test.mjs',
  evidence: '3 pass', fault: 'removed the limit: -50 is no longer 0', control: 'the same copy with the limit: 3 pass', choice: 'reuse: it fits', cases, run: clean, controlRun: clean, faultRun: { exit: 1, pass: 2, fail: 1, skipped: 0 }, ...extra });
const person = { text: 'looks right', from: 'it adds', kind: 'person' };
const board = `- [%] F1 — One. Done when: it adds. [app: web]\n- [%] F2 — Two. Done when: it adds. [app: web, api] [verified: OWNER 2026-12-01]\n- [c] F3 — Three.\n- [%] B4 — Four. Done when: it adds. [app: api] [verified: PASS 2026-12-01]\n- [x] F5 — Five.\n`;
const programs = path => path === 'test/a.test.mjs' ? 'pass' : undefined;
const decide = (items, { setting = 'auto', id = 'F1', noLive = 'not-possible', rows = board, background, replaced, program = programs, ...other } = {}) => readyList([{ id, noLive, items, background, replaced, ...other }], rows, setting, program, source)[0];
const promised = (promise, tags = '[app: web]') => ({ rows: `- [%] F1 — One. Done when: ${promise} ${tags}\n` });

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
  const no = extra => { const row = decide([machine(extra)]); assert.deepEqual([row.status, row.close, row.why.length > 0], ['ready', 'confirm', true], JSON.stringify(extra)); };
  for (const name of ['run', 'controlRun']) for (const value of [undefined, null, 0, '3 pass', [0, 3, 0, 0], {}, { ...clean, exit: 1 }, { ...clean, pass: 0 }, { ...clean, fail: 1 }, { ...clean, skipped: 2 }, { ...clean, exit: '0' }, { ...clean, pass: true },
    { ...clean, pass: 1.5 }, { ...clean, pass: Infinity }, { ...clean, fail: null }, { ...clean, cancelled: 0 }, { exit: 0, pass: 3, fail: 0 }]) no({ [name]: value });
  for (const value of [undefined, 'it failed', clean, { ...clean, skipped: 1 }, { exit: 1 }, { ...clean, exit: -1 }, { ...clean, fail: '1' }]) no({ faultRun: value });
  for (const faultRun of [{ ...clean, exit: 1 }, { ...clean, fail: 1 }]) assert.equal(decide([machine({ faultRun })]).close, 'auto');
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
  assert.equal(readyList([{ id: 'F1', noLive: 'not-possible', items: [machine()] }], board, 'auto', programs)[0].close, 'confirm', 'the text of the program is not known');
});

test('a last result that is not a pass needs a person', () => {
  for (const last of ['fail', 'not run', true, 'passed']) assert.deepEqual([decide([machine()], { program: () => last }).status, decide([machine()], { program: () => last }).close], ['ready', 'confirm'], String(last));
});

test('only tags from the list may be on a row that closes by itself', () => {
  for (const tags of ['[verified: FAIL 2026-12-29]', '[verified: maybe]', '[verified: PASS]', '[verified: PASS 2026-12-29, one part left]', '[verified: PASS 2026-12-29] (testing: FAIL a.test.mjs; expected 0; actual 5)', '(testing: a.test.mjs, 3 pass)', '(verified FAIL 2026-12-01: one)', '(verified PASS 2026-12-01: one)',
    '[progress: 2 of 5 - left: login, mail]', '[progress: tests green; left commit]', '[progress: half]', '[progress: left: nothing much, only login]', '[live-tester: @c]', '[bench-tester: @c]', '[depends-on: F2]', '[decide: @sher]', '[decide-from: x]', '[new-tag: x]', '[App: web]',
    '(blocked: a key)', '(deferred: x)', '(no live test: planned)', '(a free note)', '@asha', '**Done 2026-12-01**']) for (const at of [`[app: web] ${tags}`, `${tags} [app: web]`]) {
    const row = decide([machine()], promised('it adds.', at));
    assert.notEqual(row.close, 'auto', at);
  }
  for (const tags of ['(blocked: a key)', '[decide: @sher]', '[live-tester: @c]']) assert.equal(decide([machine()], { rows: `- [%] F1 — One. ${tags} Done when: it adds. [app: web]\n` }).close, 'confirm', tags);
  for (const tags of ['', '[verified: PASS 2026-12-29]', '[progress: done: all - left: nothing]', '[src: owner] [priority: P2] [priority-rule: default] [owner: @a] [tester: @b] [by: @c] [session: x] [working: cc-1] [work-history: cc-1] (@cc-qapq:sabre:direct)']) assert.equal(decide([machine()], promised('it adds.', tags)).close, 'auto', tags);
});

test('one random change in a good ticket never gives a close, unless the new value is valid', () => {
  let seed = 316;
  const pick = list => list[(seed = (seed * 1103515245 + 12345) % 2147483648) % list.length];
  const quiet = Object.fromEntries(caseTypes.map(type => [type, naReasons[type].length ? `n/a: ${naReasons[type][0]}` : 'pass: "adds two numbers"']));
  const junk = [undefined, null, true, false, 0, 1, 2, -1, 1.5, NaN, '', ' ', '0', '3', 'pass', 'fail', 'open', 'none', 'n/a', 'yes', 'pass: ok', 'open: x', 'Open: x', 'fail: x', 'n/a: later', 'n/a: no input', 'n/a: one platform', 'pass: "adds two numbers"', 'machine', 'person', 'it adds', 'it', 'not run', [], {}, ['3 pass'], { exit: 0 }, clean, { ...clean, fail: 2 }, 'auto', 'system-test', 'not-possible', 'test/a.test.mjs', 'reuse: it fits'];
  const text = value => typeof value === 'string' && value.trim() !== '';
  const whole = value => Number.isSafeInteger(value) && value >= 0;
  const valid = {   // written from the rules, not from the program
    noLive: v => ['system-test', 'not-possible'].includes(v), background: v => v === undefined || (Array.isArray(v) && !v.length), replaced: v => v === undefined || (Array.isArray(v) && !v.length),
    text, command: text, evidence: v => text(v) && !['fail', 'none', 'n/a', 'not run', 'fail: x', 'n/a: later', 'n/a: no input', 'n/a: one platform', 'person'].includes(v), control: v => valid.evidence(v) || v === 'person', fault: v => valid.control(v),
    from: v => v === 'it adds', kind: v => v === 'machine', result: v => v === 'pass', program: v => v === 'test/a.test.mjs', choice: v => v === 'reuse: it fits',
    run: v => v === clean, controlRun: v => v === clean, faultRun: v => typeof v === 'object' && v?.fail === 2,
    exit: v => v === 0, pass: v => whole(v) && v >= 1, fail: v => v === 0, skipped: v => v === 0,
    case: (v, type) => v === 'pass: "adds two numbers"' || (type !== 'normal' && naReasons[type].some(reason => v === `n/a: ${reason}`)), extra: v => false,
  };
  valid.text = v => text(v) && v !== 'person';
  let closed = 0;
  for (let i = 0; i < 6000; i++) {
    const item = machine({ cases: { ...quiet }, run: { ...clean }, controlRun: { ...clean } }), ticket = { id: 'F1', noLive: 'not-possible', items: [item] };
    const value = pick(junk), field = pick(['noLive', 'background', 'replaced', ...Object.keys(item), 'case', 'case', 'exit', 'pass', 'fail', 'skipped', 'extra']);
    let ok;
    if (field === 'cases') { item.cases = value; ok = false; }
    else if (field === 'case') { const type = pick(caseTypes); item.cases[type] = value; ok = valid.case(value, type); }
    else if (['exit', 'pass', 'fail', 'skipped'].includes(field)) { item[pick(['run', 'controlRun'])][field] = value; ok = valid[field](value); }
    else if (field === 'extra') { pick([ticket, item, item.cases, item.run])[pick(['open', 'note', 'cancelled'])] = value; ok = false; }
    else { (['noLive', 'background', 'replaced'].includes(field) ? ticket : item)[field] = value; ok = valid[field](value); }
    const { close } = readyList([ticket], board, 'auto', programs, source)[0];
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
  const rows = '- [%] F1 — One. Done when: it adds; the total is blue. [app: web]\n';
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
  const rows = '- [%] F1 — One, live. Done when: it adds; it subtracts, and the total is blue. [app: web]\n';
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
const base = { 'test/a.test.mjs': source(), 'src/a.mjs': '' };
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

const full = setting => repo({ ...base, 'TICKETS.md': board, '.skillator/test-catalogue.md': head + good, ...(setting ? { [settingFile]: setting } : {}) });
const results = join(tmp, 'results.json');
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
  const run = (...last) => cli(repo({ ...base, 'TICKETS.md': board, [settingFile]: 'close: auto', '.skillator/test-catalogue.md': head + last.map(text => row('`test/a.test.mjs`', '`node --test test/a.test.mjs`', `Totals | yes | ${text} | -`)).join('') }), 'ready', results).stdout;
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
  const run = files => { const root = repo({ ...base, 'TICKETS.md': board, [settingFile]: 'close: auto', ...files }); return cli(root, 'ready', results).stdout; };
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
