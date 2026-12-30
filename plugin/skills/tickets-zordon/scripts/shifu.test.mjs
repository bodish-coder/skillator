import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { combine, configureApps, listApps, parseSequence, report, runApp, selectTickets, sequence, snapshot, storeResult } from './shifu.mjs';
import registerShifuCompletion, { shifuSuggestions } from './shifu-pi.mjs';

const board = '- [%] F190 — Testing. Done = run checks.\n- [v] F191 — Verified. Done = inspect behavior.\n- [x] F192 — Done.\n';

function project(t) {
  const repo = mkdtempSync(join(tmpdir(), 'shifu-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, 'TICKETS.md'), board);
  git(repo, 'init', '-q');
  return repo;
}

function git(repo, ...args) {
  const result = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}

test('select: verify takes no untagged Testing row, legacy [v] included (F216/F218); analyse takes both', () => {
  assert.deepEqual(selectTickets(board, 'verify').eligible, []);
  assert.deepEqual(selectTickets(board, 'verify').tickets, []);
  assert.deepEqual(selectTickets(board, 'analyse').eligible, ['F190', 'F191']);
  const selected = selectTickets(board, 'analyse', ['F191', 'F192', 'F191']);
  assert.deepEqual(selected.tickets.map(row => row.id), ['F191']);
  assert.deepEqual(selected.unavailable, ['F192']);
  assert.deepEqual(selectTickets(board, 'verify', ['F191']).unavailable, ['F191']);
  const children = `${board}- [c] AB190a — Child.\n- [c] AB190abc — Invalid.\n`;
  assert.deepEqual(selectTickets(children, 'verify', ['ab190a', 'AB190']).tickets.map(row => row.id), ['AB190a']);
  assert.deepEqual(selectTickets(children, 'verify', ['AB190']).unavailable, ['AB190']);
});

test('Pi completions show flags and live eligible IDs and omit supplied IDs', t => {
  const coded = `${board}- [c] F193 — Coded.
`;
  const values = (input, rows = coded) => shifuSuggestions(input, rows)?.items.map(item => item.value);
  assert.equal(values('/something-else '), undefined);
  assert.deepEqual(values('/verify-shifu --d'), ['--deep']);
  // F216/F218: verify completes Coded (and verified Testing) rows; analyse completes Coded and Testing
  assert.deepEqual(values('/verify-shifu F'), ['F193']);
  assert.equal(values('/verify-shifu F', board), undefined);
  assert.deepEqual(values('/analyse-shifu F'), ['F190', 'F191', 'F193']);
  assert.deepEqual(values('/verify-shifu --deep F'), ['F193']);
  assert.equal(values('/verify-shifu --ids F'), undefined);
  assert.equal(values('/verify-shifu F190 --'), undefined);
  assert.equal(values('/analyse-shifu --configure F'), undefined);
  assert.deepEqual(values('/analyse-shifu F190 F'), ['F191', 'F193']);
  const cwd = project(t);
  const existing = { triggerCharacters: ['@'], getSuggestions: () => 'existing suggestions', shouldTriggerFileCompletion: () => false };
  let provider;
  const context = { cwd, ui: { addAutocompleteProvider: wrap => { provider = wrap(existing); } } };
  registerShifuCompletion({ on: (event, callback) => {
    assert.equal(event, 'session_start');
    callback({}, { cwd, ui: {} });
    callback({}, context);
  } });
  const partial = '/analyse-shifu F';
  assert.deepEqual(provider.getSuggestions([partial], 0, partial.length).items.map(item => item.value), ['F190', 'F191']);
  const verifyPartial = '/verify-shifu F';
  assert.equal(provider.getSuggestions([verifyPartial], 0, verifyPartial.length), null);
  const terminal = '/verify-shifu --ids ';
  assert.equal(provider.getSuggestions([terminal], 0, terminal.length), null);
  const emptyArgs = '/verify-shifu ';
  assert.equal(provider.shouldTriggerFileCompletion([emptyArgs], 0, emptyArgs.length), true);
  assert.equal(provider.shouldTriggerFileCompletion(['/other'], 0, 6), false);
  assert.equal(provider.getSuggestions(['/other'], 0, 6), 'existing suggestions');
  assert.deepEqual(provider.triggerCharacters, ['@']);
});

test('documentation tickets never enter verification queues', () => {
  const rows = '- [c] D1 - Research findings\n- [%] D2 - Published design\n- [c] F1 - Implementation\n';
  assert.deepEqual(selectTickets(rows, 'verify').eligible, ['F1']);
  assert.deepEqual(selectTickets(rows, 'analyse', ['D1', 'D2']).unavailable, ['D1', 'D2']);
});

test('testing app choices persist, can change, and report unavailable host adapters', t => {
  const repo = project(t);
  const host = [{ id: 'local-browser', label: 'Local browser' }, { id: 'test-device', label: 'Test device' }];
  assert.deepEqual(listApps(repo, host).selected, []);
  assert.throws(() => configureApps(repo, host, ['unknown']), /currently available/);
  assert.throws(() => listApps(repo, [...host, host[0]]), /duplicate/);
  assert.deepEqual(configureApps(repo, host, ['local-browser', 'test-device']), ['local-browser', 'test-device']);
  assert.deepEqual(listApps(repo, [host[0]]).unavailable, ['test-device']);
  configureApps(repo, host, ['local-browser']);
  assert.deepEqual(listApps(repo, host).selected, ['local-browser']);
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=Shifu Test', '-c', 'user.email=shifu@example.test', 'commit', '-qm', 'Initial board');
  const worktree = join(repo, '.git', 'second-worktree');
  git(repo, 'worktree', 'add', '-q', '--detach', worktree);
  assert.deepEqual(listApps(worktree, host).selected, ['local-browser']);
});

test('local npm app tests run on each request', t => {
  const repo = project(t);
  const packageDir = join(repo, 'packages', 'example');
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ scripts: { test: 'node check.cjs' } }));
  writeFileSync(join(packageDir, 'check.cjs'), "require('node:fs').appendFileSync('runs', 'ran\\n');");
  git(repo, 'add', 'packages/example/package.json');
  const app = listApps(repo).available.find(app => app.label === 'npm test in packages/example');
  if (!app) return t.skip('npm is unavailable');
  assert.match(app.id, /^npm-packages-example-[a-f0-9]{8}$/);
  configureApps(repo, [], [app.id]);
  assert.equal(runApp(repo, app.id).verdict, 'PASS');
  assert.equal(runApp(repo, app.id).verdict, 'PASS');
  assert.equal(readFileSync(join(packageDir, 'runs'), 'utf8'), 'ran\nran\n');
});

test('deep cache ignores board status and verdict edits and invalidates criteria or implementation changes', t => {
  const repo = project(t);
  writeFileSync(join(repo, 'impl.cjs'), 'module.exports = 1;');
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=Shifu Test', '-c', 'user.email=shifu@example.test', 'commit', '-qm', 'Implement F190');
  const base = snapshot(repo, 'F190');
  storeResult(repo, { ...base, verdict: 'PASS', evidence: 'Reviewed' });
  const registered = [{ id: 'local-browser', label: 'Local browser' }, { id: 'test-device', label: 'Test device' }];
  configureApps(repo, registered, ['local-browser', 'test-device']);
  const app = { id: 'local-browser', verdict: 'PASS', evidence: 'Fresh browser check' };
  const notApplicable = { id: 'test-device', verdict: 'N/A', evidence: 'No device requirement' };
  assert.equal(combine(repo, { id: 'F190', apps: [app, notApplicable] }).verdict, 'PASS');
  assert.equal(combine(repo, { id: 'F190', apps: [app] }).verdict, 'FAIL');
  assert.equal(combine(repo, { id: 'F190', apps: [app, notApplicable], owner: 'Owner checks hardware' }).verdict, 'OWNER');
  // F216/F218: a [c] -> [%] verify PASS (tag and note) keeps the deep cache
  writeFileSync(join(repo, 'TICKETS.md'), board.replace('[%]', '[c]'));
  assert.equal(snapshot(repo, 'F190').identity, base.identity);
  writeFileSync(join(repo, 'TICKETS.md'), board.replace('run checks.', 'run checks. [verified: PASS 2026-01-01] (verified PASS 2026-01-01: Reviewed)'));
  assert.equal(snapshot(repo, 'F190').cached.verdict, 'PASS');
  report(repo, { results: [] });
  assert.equal(snapshot(repo, 'F190').identity, base.identity);
  writeFileSync(join(repo, 'TICKETS.md'), board.replace('run checks.', 'run more checks.'));
  assert.equal(snapshot(repo, 'F190').cached, null);
  writeFileSync(join(repo, 'TICKETS.md'), board);
  assert.equal(snapshot(repo, 'F190').cached.verdict, 'PASS');
  writeFileSync(join(repo, 'impl.cjs'), 'module.exports = 2;');
  assert.equal(snapshot(repo, 'F190').cached, null);
  assert.equal(combine(repo, { id: 'F190', apps: [app, notApplicable] }).verdict, 'FAIL');
  assert.throws(() => storeResult(repo, { ...base, verdict: 'PASS', evidence: 'Stale' }), /changed during/);
  writeFileSync(join(repo, 'impl.cjs'), 'module.exports = 1;');
  writeFileSync(join(repo, 'new-implementation.cjs'), 'module.exports = 3;');
  assert.equal(snapshot(repo, 'F190').cached, null);
});

test('HTML escapes evidence, reads back state, and provides offline filters and details', t => {
  const repo = project(t);
  const results = [
    { id: 'F190', verdict: 'FAIL', previous: 'Testing', state: 'Testing', evidence: '</script><img src=x>', checks: ['a & b'] },
    { id: 'F191', verdict: 'PASS', previous: 'Coded', evidence: 'browser passed' },
  ];
  const output = readFileSync(report(repo, { deep: true, results }), 'utf8');
  assert.match(output, /2 selected · 1 PASS · 1 FAIL · 0 OWNER/);
  assert.match(output, /<details data-verdict="FAIL" data-state="Testing">/);
  assert.match(output, /Coded → Testing/);   // F218: a legacy [v] row reads as Testing
  assert.match(output, /&lt;\/script&gt;&lt;img src=x&gt;/);
  assert.match(output, /a &amp; b/);
  assert.doesNotMatch(output, /<img|<script src=/);
  const controls = Object.fromEntries(['search', 'verdict', 'state', 'visible'].map(id => [id, {
    value: '', addEventListener(_event, callback) { this.input = callback; },
  }]));
  const rows = results.map((row, index) => ({ dataset: { verdict: row.verdict, state: index === 0 ? 'Testing' : 'Coded' }, textContent: `${row.id} ${row.evidence}` }));
  runInNewContext(output.match(/<script>([\s\S]+)<\/script>/)[1], { document: {
    getElementById: id => controls[id], querySelectorAll: () => rows,
  } });
  assert.equal(controls.visible.textContent, '2 shown');
  controls.search.value = 'browser';
  controls.search.input();
  assert.deepEqual(rows.map(row => row.hidden), [true, false]);
  controls.verdict.value = 'FAIL';
  controls.verdict.input();
  assert.equal(controls.visible.textContent, '0 shown');
  controls.search.value = '';
  controls.verdict.value = '';
  controls.state.value = 'Testing';
  controls.state.input();
  assert.deepEqual(rows.map(row => row.hidden), [false, true]);
  assert.match(readFileSync(report(repo, { results: [], unavailable: ['F999'] }), 'utf8'), /0 selected · 0 PASS · 0 FAIL · 0 OWNER[\s\S]+Unavailable IDs: F999/);
});

test('F207: a [^] live-testing ticket is never eligible for verify or analyse', () => {
  const live = `${board}- [^] F300 — Live. [live-tester: @asha]\n`;
  assert.deepEqual(selectTickets(live, 'analyse').eligible, ['F190', 'F191']);
  assert.deepEqual(selectTickets(live, 'analyse', ['F300']).unavailable, ['F300']);
  assert.deepEqual(selectTickets(live, 'verify', ['F300']).tickets, []);
});

test('F216: a report names a [^] row Live testing, not missing from the board', t => {
  const repo = project(t);
  writeFileSync(join(repo, 'TICKETS.md'), `${board}- [^] F300 — Live. [live-tester: @asha]\n`);
  const output = readFileSync(report(repo, { results: [{ id: 'F300', verdict: 'PASS', previous: 'Testing', evidence: 'ok' }] }), 'utf8');
  assert.match(output, /<details data-verdict="PASS" data-state="Live testing">/);
  assert.match(output, /Testing → Live testing/);
});

test('F216/F218: select verify takes coded rows, and a verified testing row when named; analyse also takes testing', () => {
  const board = '- [c] F1 - coded\n- [%] F2 - testing\n- [v] F3 - legacy verified\n- [~] F4 - wip\n- [%] F5 - re-verify [verified: PASS 2026-01-01]\n';
  assert.deepEqual(selectTickets(board, 'verify').tickets.map(t => [t.id, t.state]), [['F1', 'Coded']]);
  assert.deepEqual(selectTickets(board, 'verify').eligible, ['F1', 'F5']);
  const picked = selectTickets(board, 'verify', ['F1', 'F2', 'F3', 'F5']);
  assert.deepEqual(picked.tickets.map(t => t.id), ['F1', 'F5']);
  assert.deepEqual(picked.unavailable, ['F2', 'F3']);
  assert.deepEqual(selectTickets(board, 'analyse').tickets.map(t => [t.id, t.state]), [['F1', 'Coded'], ['F2', 'Testing'], ['F3', 'Testing'], ['F5', 'Testing']]);
});

test('F228: no .skillator/verify.md resolves to the default sequence', t => {
  const repo = project(t);
  const resolved = sequence(repo);
  assert.equal(resolved.source, 'default');
  assert.equal(resolved.mode, 'run-all');
  assert.deepEqual(resolved.steps.map(s => `${s.n} ${s.step} ${s.on ? 'on' : 'off'}`), ['0 pre-check on', '1 done-list on', '2 gates on', '3 tests on',
    '4 code-review on', '5 code-vader off', '6 evidence on', '7 record on']);
  assert.deepEqual(resolved.steps[2].gates, [{ name: 'build', auto: true }, { name: 'ticket-meta', auto: true }]);
  assert.equal(sequence(repo, { deep: true }).steps[5].on, true);
  mkdirSync(join(repo, '.skillator'));
  writeFileSync(join(repo, '.skillator', 'verify.md'), '# verify\nmode: stop-first\n');
  assert.equal(sequence(repo).source, '.skillator/verify.md');
  assert.equal(sequence(repo).mode, 'stop-first');
});

test('F228: verify.md mode and toggles parse; unknown or fixed steps are refused', () => {
  assert.equal(parseSequence('mode: stop-first').mode, 'stop-first');
  assert.throws(() => parseSequence('mode: sometimes'), /stop-first or run-all/);
  const on = Object.fromEntries(parseSequence('tests: off\ncode-review: on\ncode-vader: on\r\ngates: off').steps.map(s => [s.step, s.on]));
  assert.deepEqual([on.tests, on['code-review'], on['code-vader'], on.gates, on.record], [false, true, true, false, true]);
  assert.throws(() => parseSequence('code-vader: yes'), /on or off/);
  assert.throws(() => parseSequence('record: off'), /always runs/);
  assert.throws(() => parseSequence('ake: on'), /line 1: unknown step ake/);
  assert.throws(() => parseSequence('just words'), /unknown line/);
  assert.throws(() => parseSequence('tests: on\ntests: off'), /line 2: tests is already set/);
  assert.equal(parseSequence('```\nmode: stop-first\n```').mode, 'stop-first');
});

test('F228: custom gates parse after the auto gates; a bad gate is refused', () => {
  const gates = parseSequence('gate: lint run="npm run lint -- --max-warnings 0" pass=/0 problems|^$/').steps[2].gates;
  assert.deepEqual(gates.at(-1), { name: 'lint', run: 'npm run lint -- --max-warnings 0', pass: '0 problems|^$' });
  assert.throws(() => parseSequence('gate: lint run="x" pass=/(/'), /bad pass regex/);
  assert.throws(() => parseSequence('gate: lint run=x pass=/ok/'), /gate: <name> run=/);
  assert.throws(() => parseSequence('gate: build run="make" pass=/ok/'), /already defined/);
  assert.throws(() => parseSequence('gate: a run="x" pass=/ok/\ngate: a run="y" pass=/ok/'), /line 2: gate a is already defined/);
});

test('F228: the report shows per-step results and refuses an unknown step', t => {
  const repo = project(t);
  const steps = [{ step: 'pre-check', result: 'PASS', evidence: 'row eligible' }, { step: 'tests', result: 'FAIL', evidence: '<2 failed>' }, { step: 'code-vader', result: 'OFF' }];
  const output = readFileSync(report(repo, { results: [{ id: 'F190', verdict: 'FAIL', previous: 'Coded', evidence: 'tests failed', steps }] }), 'utf8');
  assert.match(output, /<td>0 pre-check<\/td><td class="pass">PASS<\/td><td>row eligible<\/td>/);
  assert.match(output, /<td>3 tests<\/td><td class="fail">FAIL<\/td><td>&lt;2 failed&gt;<\/td>/);
  assert.match(output, /<td>5 code-vader<\/td><td class="off">OFF<\/td>/);
  assert.throws(() => report(repo, { results: [{ id: 'F190', verdict: 'PASS', evidence: 'x', steps: [{ step: 'bite', result: 'PASS' }] }] }), /Invalid report row/);
  assert.throws(() => report(repo, { results: [{ id: 'F190', verdict: 'PASS', evidence: 'x', steps: [{ step: 'tests', result: 'FAIL' }] }] }), /Invalid report row/);
  assert.throws(() => report(repo, { results: [{ id: 'F190', verdict: 'PASS', evidence: 'x', steps: [{ step: 'evidence', result: 'OWNER' }] }] }), /Invalid report row/);
});

test('F228: the first-run text of grayskull shows the default sequence, and the file it writes is that default', () => {
  const arming = readFileSync(new URL('../../grayskull-power/references/arming.md', import.meta.url), 'utf8');
  const section = arming.slice(arming.indexOf('**`.skillator/verify.md`**')).split(/\n(?=\*\*`|## )/)[0].replace(/\s+/g, ' ');
  const defaults = parseSequence().steps;
  const names = ['pre-check', 'done list', 'gates', 'tests', '/code-review', 'code-vader', 'evidence check', 'record'];
  defaults.forEach((step, i) => {
    const shown = new RegExp(`(?:: |, )${i} ${names[i]}([^,;]*)`).exec(section.slice(section.indexOf('shifu.mjs sequence')));
    assert.ok(shown, `step ${i} ${names[i]}`);
    if (['tests', 'code-review', 'code-vader'].includes(step.step)) assert.match(shown[1], new RegExp(`\\(${step.on ? 'on' : 'off'}\\)`), step.step);
  });
  assert.match(section, /Per project only, never global/);
  assert.match(section, /asked once, on the first invoke where it is missing/);
  const keep = /Keep writes `\.skillator\/verify\.md` with (.*?)\. Change opens/.exec(section)[1];
  const file = [...keep.matchAll(/`([^`]+)`/g)].map(match => match[1]).join('\n');
  assert.equal(file.split('\n').length, 5);
  assert.deepEqual(parseSequence(file), parseSequence());
});

test('F228: a verify.md in the home folder is not read', t => {
  const repo = project(t), home = project(t);
  mkdirSync(join(home, '.skillator'));
  writeFileSync(join(home, '.skillator', 'verify.md'), 'mode: stop-first\n');
  const script = fileURLToPath(new URL('./shifu.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script, 'sequence'], { cwd: repo, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual([JSON.parse(run.stdout).source, JSON.parse(run.stdout).mode], ['default', 'run-all']);
});

/** The sequence page in a small stand-in for the browser: its fields, its buttons, and the file text that it shows. */
function sequencePage() {
  const made = {};
  const element = id => made[id] ??= { value: '', checked: false, textContent: '', on: {}, addEventListener(event, call) { this.on[event] = call; }, append() {}, replaceChildren() {} };
  const mode = { value: 'run-all' };
  const document = { getElementById: element, createElement: () => element({}), querySelectorAll: () => [],
    querySelector: selector => selector.endsWith(':checked') ? mode : { set checked(_) { mode.value = /value="([^"]+)"/.exec(selector)[1]; } } };
  const page = readFileSync(new URL('../verify-sequence.html', import.meta.url), 'utf8');
  runInNewContext(page.match(/<script>([\s\S]+)<\/script>/)[1], { document });
  const click = (id, fields = {}) => { for (const [name, value] of Object.entries(fields)) element(name).value = value; element(id).on.click(); return element('err').textContent; };
  return { click, text: () => element('out').value };
}

test('F265: a gate command from the sequence page reaches the script unchanged, also with quotes and backslashes', () => {
  const runs = ['npm test', 'npm test -- "unit a"', 'grep -c "\\bfoo" x', 'node C:\\t\\a.mjs', '\\\\server\\x\\', 'echo \\"', 'a\\\\"b"'];
  const page = sequencePage();
  runs.forEach((run, i) => assert.equal(page.click('add', { 'g-name': `g${i}`, 'g-run': run, 'g-pass': 'ok \\d' }), '', run));
  const read = text => parseSequence(text).steps[2].gates.slice(2);
  assert.deepEqual(read(page.text()), runs.map((run, i) => ({ name: `g${i}`, run, pass: 'ok \\d' })));
  const again = sequencePage();
  assert.equal(again.click('load', { paste: page.text() }), '');
  assert.equal(again.text(), page.text(), 'the page reads its own file');
  const byHand = 'gate: a run="grep \\d C:\\t" pass=/ok/';
  assert.equal(read(byHand)[0].run, 'grep \\d C:\\t', 'one backslash before another letter stays');
  assert.equal(again.click('load', { paste: byHand }), '');
  assert.deepEqual(read(again.text()), read(byHand));
  for (const bad of ['gate: a run="x "y" z" pass=/ok/', 'gate: a run="C:\\" pass=/ok/', 'gate: a run="" pass=/ok/']) {
    assert.throws(() => parseSequence(bad), /write a gate as/, bad);
    assert.match(again.click('load', { paste: bad }), /Could not read/, bad);
  }
});

test('F228: both reviews fail at high, code-vader uses all lenses, and stop-first stops at the first failed step', () => {
  for (const deep of [false, true]) assert.deepEqual(parseSequence('', { deep }).steps.filter(step => step.failAt).map(step => `${step.step} ${step.failAt}`), ['code-review high', 'code-vader high']);
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const command = read('../../../commands/verify-shifu.md');
  const step = n => new RegExp(` ${n} \`[^\`]+\` - (.*?)(?= ${n + 1} \`|$)`).exec(command)[1];
  assert.match(step(2), /then each custom gate: run its `run` command and match its output against `pass`\./);
  assert.match(step(4), /^`\/code-review` on the ticket's commits; a high or critical finding fails it\./);
  assert.match(step(5), /^code-vader with all lenses on the range below; a high or critical finding fails it\./);
  assert.match(step(7), /^the verdict and per-step results on the ticket line\./);
  assert.match(command, /`mode: stop-first` ends a ticket's checks at its first failed step, the remaining checks reported SKIP, and still records its FAIL; `run-all` runs every step, then reports\./);
  const arming = read('../../grayskull-power/references/arming.md');
  assert.match(arming, /, 4 \/code-review fail at high \(on\), 5 code-vader all lenses fail at high \(off\), 6 evidence check, 7 record per-step results on the ticket line\./);
  const board = read('../references/draining-the-board.md');
  for (const { step: name, on } of parseSequence().steps.filter(step => step.failAt)) {
    const rule = new RegExp(`\\*\\*${name} step\\*\\* \\(([^)]*)\\): (.*?)(?= - \\*\\*| 2\\. )`).exec(board);
    assert.match(rule[1], new RegExp(`; ${on ? 'on' : 'off'} by default$`), name);
    assert.match(rule[2], /`critical` or `high` finding/, name);
  }
});
