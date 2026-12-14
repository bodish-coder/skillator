// F279 T11: relay-morpheus stage assignment - chain assign|unassign|drive,
// next --assignable, the assignee's dispatch and heartbeat, and only the
// driver landing an assigned stage. Each case runs relay-morpheus.sh and, on
// win32, relay-morpheus.ps1, in its own temp repo, and compares the two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { spawnSync, spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..', '..', '..');
const GIT_CONFIG_GLOBAL = join(REPO_ROOT, '.skillator', '.gitconfig').replace(/\\/g, '/');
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
const KINDS = process.env.T11_KINDS ? process.env.T11_KINDS.split(',') : [...(SH ? ['sh'] : []), ...(process.platform === 'win32' ? ['ps1'] : [])];

const env = (cwd, kind, extra = {}) => ({
  ...process.env,
  GIT_CONFIG_GLOBAL,
  RELAY_WORKTREE: 'off',
  RELAY_TICKET_META: join(cwd, kind === 'sh' ? 'nope.sh' : 'nope.ps1').replace(/\\/g, '/'),
  RELAY_LEVEL_CMD: kind === 'sh' ? 'echo src=claude-code 5h=40 7d=10 ctx=5 max=40' : "echo 'src=claude-code 5h=40 7d=10 ctx=5 max=40'",
  RELAY_CHAIN_DRIVER: '',
  ...extra,
});

// One generic op -> the argv of either port.
function argv(kind, op, run) {
  const [verb, a = {}] = op;
  const S = kind === 'sh';
  const ch = (act, n) => (S ? ['chain', act, ...(n != null ? [String(n)] : [])] : ['-Mode', 'chain', '-Action', act, ...(n != null ? ['-N', String(n)] : [])]);
  const fl = (sh, ps, v) => (v == null ? [] : S ? [sh, v] : [ps, v]);
  const sw = (sh, ps, v) => (v ? [S ? sh : ps] : []);
  let r;
  switch (verb) {
    case 'plan': r = [...ch('plan', a.n), ...fl('--prompt-file', '-PromptFile', a.prompt), ...fl('--files', '-Files', a.files)]; break;
    case 'assign': r = [...ch('assign', a.n), ...fl('--to', '-To', a.to), ...fl('--by', '-By', a.by)]; break;
    case 'unassign': r = [...ch('unassign', a.n), ...fl('--by', '-By', a.by), ...fl('--why', '-Why', a.why)]; break;
    case 'drive': r = [...ch('drive'), ...fl('--driver', '-Driver', a.driver), ...fl('--from', '-From', a.from)]; break;
    case 'next': r = [...ch('next'), ...sw('--assignable', '-Assignable', a.assignable), ...sw('--all', '-All', a.all)]; break;
    case 'status': r = ch('status'); break;
    case 'dispatch': r = [...ch('dispatch', a.n), ...fl('--driver', '-Driver', a.driver)]; break;
    case 'heartbeat': r = S ? ['heartbeat', String(a.n), '--driver', a.driver] : ['-Mode', 'heartbeat', '-N', String(a.n), '-Driver', a.driver]; break;
    case 'stage': r = S ? ['stage', String(a.n), a.state, a.owner || '', a.landed || ''] : ['-Mode', 'stage', '-N', String(a.n), '-State', a.state, ...(a.owner ? ['-Owner', a.owner] : []), ...(a.landed ? ['-Landed', a.landed] : [])]; break;
    default: throw new Error(verb);
  }
  return S ? r : [...r, ...(run ? ['-Run', run] : [])];
}
function spec(kind, cwd, op, run, extra) {
  const e = env(cwd, kind, { ...(kind === 'sh' && run ? { RELAY_RUN: run.replace(/\\/g, '/') } : {}), ...extra });
  return kind === 'sh'
    ? { bin: SH, args: [RELAY_SH, ...argv(kind, op, run)], cwd, env: e }
    : { bin: 'powershell', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RELAY_PS1, ...argv(kind, op, run)], cwd, env: e };
}
function R(kind, cwd, op, run, extra = {}) {
  const s = spec(kind, cwd, op, run, extra);
  const r = spawnSync(s.bin, s.args, { cwd, env: s.env, encoding: 'utf8' });
  return { status: r.status, out: (r.stdout || '').replace(/\r/g, '').trim(), err: (r.stderr || '').replace(/\r/g, '').trim() };
}
function Rasync(kind, cwd, op, run, extra = {}) {
  const s = spec(kind, cwd, op, run, extra);
  return new Promise((res) => {
    const c = spawn(s.bin, s.args, { cwd, env: s.env });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (status) => res({ status, out, err }));
  });
}
function git(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL } });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}

// A run with three planned chain stages on disjoint files.
function setup(kind, { worktree = false } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), `f279-t11-${kind}-`));
  git(tmp, ['init', '-q']);
  git(tmp, ['config', 'user.name', 'test']);
  git(tmp, ['config', 'user.email', 'test@example.invalid']);
  git(tmp, ['config', 'core.autocrlf', 'false']);
  if (worktree) { writeFileSync(join(tmp, 'README'), 'x\n'); git(tmp, ['add', 'README']); git(tmp, ['commit', '-qm', 'init']); }
  const dir = join(tmp, '.skillator').replace(/\\/g, '/');
  mkdirSync(dir, { recursive: true });
  const wt = worktree ? { RELAY_WORKTREE: 'on' } : {};
  const init = kind === 'sh'
    ? spawnSync(SH, [RELAY_SH, 'init', 'T.md', 'assign run', 'stage a', 'stage b', 'stage c'], { cwd: tmp, env: env(tmp, kind, { RELAY_DIR: dir, ...wt }), encoding: 'utf8' })
    : spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RELAY_PS1, '-Mode', 'init', '-Plan', 'T.md', '-Title', 'assign run', '-Stages', 'stage a,stage b,stage c', '-Dir', dir], { cwd: tmp, env: env(tmp, kind, wt), encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  const run = init.stdout.replace(/\r/g, '').split('\n')[0].trim();
  const text = readFileSync(run, 'utf8');
  const s = ['a', 'b', 'c'].map((x) => text.match(new RegExp(`^\\|\\s*(\\d+)\\s*\\|\\s*stage ${x}\\s*\\|`, 'm'))[1]);
  const prompt = join(tmp, 'p.txt'); writeFileSync(prompt, 'do work\n');
  s.forEach((n, i) => {
    const p = R(kind, tmp, ['plan', { n, prompt, files: `src/${'abc'[i]}.py` }], run);
    assert.equal(p.status, 0, p.err);
  });
  const x = (op, extra) => R(kind, tmp, op, run, extra);
  return { tmp, run, s, x, read: () => readFileSync(run, 'utf8'), done: () => rmSync(tmp, { recursive: true, force: true }) };
}
const stamp = (minsAgo) => new Date(Date.now() - minsAgo * 60000).toISOString().slice(0, 16) + 'Z';
function setDriver(ctx, cell) {
  const t = ctx.read().replace(/^driver: .*?(     hold: )/m, `driver: ${cell}$1`);
  writeFileSync(ctx.run, t);
}
// Outputs across ports: stage numbers and W codes made comparable.
const norm = (ctx, s) => ctx.s.reduce((a, n, i) => a.replace(new RegExp(`\\b${n}\\b`, 'g'), `S${i}`), s).replace(/\b[A-Z0-9]{4}\b(?= *$)/gm, 'CODE').replace(/\d{4}-\d\d-\d\dT\d\d:\d\dZ/g, 'T');

function eachKind(fn) {
  const outs = {};
  for (const kind of KINDS) {
    const ctx = setup(kind, fn.opts || {});
    try { outs[kind] = fn(ctx, kind); } finally { ctx.done(); }
  }
  if (outs.sh !== undefined && outs.ps1 !== undefined) assert.deepEqual(outs.ps1, outs.sh, 'sh and ps1 differ');
}

test('assign writes assigned: into the stage block; status shows it; next lists IDLE assigned', () => eachKind((c) => {
  const [a] = c.s;
  const r = c.x(['assign', { n: a, to: '@cc-b', by: '@cc-a' }]);
  assert.equal(r.status, 0, r.err);
  assert.match(c.read(), new RegExp(`### [A-Z0-9]{4} - stage ${a} - [^\\n]*\\n(?:[^#\\n][^\\n]*\\n)*assigned: @cc-b \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\dZ\\n`));
  assert.match(c.read(), /^driver: @cc-a \d{4}/m, 'a driver-less chain is taken by the assigner');
  const st = c.x(['status']);
  assert.match(st.out, /^assigned: @cc-b /m);
  const nx = c.x(['next']);
  assert.match(nx.out, new RegExp(`^IDLE ${a} assigned @cc-b$`, 'm'));
  assert.doesNotMatch(nx.out, new RegExp(`^NEXT ${a} `, 'm'));
  return [norm(c, r.out), norm(c, nx.out)];
}));

test('assign refused: stage ~ or x; already assigned to a fresh assignee; --by not the fresh driver', () => eachKind((c) => {
  const [a, b, d] = c.s;
  assert.equal(c.x(['assign', { n: a, to: '@cc-b', by: '@cc-a' }]).status, 0);
  const codes = [];
  let before = c.read();
  const again = c.x(['assign', { n: a, to: '@cc-c', by: '@cc-a' }]);
  assert.equal(again.status, 2, again.err); assert.match(again.err, /already assigned to @cc-b/); assert.equal(c.read(), before);
  const notDriver = c.x(['assign', { n: b, to: '@cc-c', by: '@cc-z' }]);
  assert.equal(notDriver.status, 2, notDriver.err); assert.match(notDriver.err, /driven by @cc-a/); assert.equal(c.read(), before);
  assert.equal(c.x(['dispatch', { n: b, driver: '@cc-a' }]).status, 0);
  before = c.read();
  const inflight = c.x(['assign', { n: b, to: '@cc-c', by: '@cc-a' }]);
  assert.equal(inflight.status, 2); assert.equal(c.read(), before);
  assert.equal(c.x(['stage', { n: d, state: 'x', owner: 'build:opus', landed: 'abc1234' }]).status, 0);
  before = c.read();
  const landed = c.x(['assign', { n: d, to: '@cc-c', by: '@cc-a' }]);
  assert.equal(landed.status, 2); assert.equal(c.read(), before);
  codes.push(again.status, notDriver.status, inflight.status, landed.status);
  return codes;
}));

test('assign by a non-driver while the driver is stale takes the driver and appends a Ruling line', () => eachKind((c) => {
  setDriver(c, `@cc-old ${stamp(45)}`);
  const r = c.x(['assign', { n: c.s[0], to: '@cc-b', by: '@cc-a' }]);
  assert.equal(r.status, 0, r.err);
  assert.match(c.read(), /^driver: @cc-a \d{4}/m);
  assert.match(c.read(), /Ruling: driver taken by @cc-a for assign \(old @cc-old stale 4[5-6]m\) - cost if wrong: two drivers until the old one re-reads/);
  return r.status;
}));

test('dispatch of an assigned stage: assignee ok (own stage worktree even when nothing else is in flight); anyone else exit 2 "assigned to"', () => eachKind(Object.assign((c) => {
  const [a] = c.s;
  assert.equal(c.x(['assign', { n: a, to: '@cc-b', by: '@cc-a' }]).status, 0);
  const other = c.x(['dispatch', { n: a, driver: '@cc-a' }]);
  assert.equal(other.status, 2, other.err); assert.match(other.err, new RegExp(`stage ${a} is assigned to @cc-b`));
  const mine = c.x(['dispatch', { n: a, driver: '@cc-b' }]);
  assert.equal(mine.status, 0, mine.err);
  assert.match(mine.err, new RegExp(`stage ${a} works and commits in: .*\\.s${a} `));
  assert.match(c.read(), new RegExp(`### stage ${a} - [^\\n]*@cc-b\\)\\nrun: -\\nworktree: [^\\n]*\\.s${a}\\n`));
  return [other.status, mine.status];
}, { opts: { worktree: true } })));

test('assignee dispatch does not replace the chain driver line', () => eachKind((c) => {
  assert.equal(c.x(['assign', { n: c.s[0], to: '@cc-b', by: '@cc-a' }]).status, 0);
  const drv = c.read().match(/^driver: .*$/m)[0];
  assert.equal(c.x(['dispatch', { n: c.s[0], driver: '@cc-b' }]).status, 0);
  assert.equal(c.read().match(/^driver: .*$/m)[0], drv);
  // the assigned stage in flight does not take the driver's slot: the driver dispatches beside it
  const nx = c.x(['next']);
  assert.match(nx.out, new RegExp(`^NEXT ${c.s[1]} `, 'm'), nx.out);
  const d = c.x(['dispatch', { n: c.s[1], driver: '@cc-a' }]);
  assert.equal(d.status, 0, d.err);
  return [norm(c, nx.out)];
}));

test('two concurrent assigns of one stage: exactly one exit 0', async () => {
  for (const kind of KINDS) {
    const c = setup(kind);
    try {
      const op = (to) => ['assign', { n: c.s[0], to, by: '@cc-a' }];
      const [p, q] = await Promise.all([Rasync(kind, c.tmp, op('@cc-b'), c.run), Rasync(kind, c.tmp, op('@cc-c'), c.run)]);
      assert.deepEqual([p.status, q.status].sort(), [0, 2], `${kind}: ${p.err} / ${q.err}`);
      assert.equal((c.read().match(/^assigned: /gm) || []).length, 1);
    } finally { c.done(); }
  }
});

test('unassign clears the line, appends a Ruling, sets ~ to ! keeping the In-flight block', () => eachKind((c) => {
  const [a] = c.s;
  assert.equal(c.x(['assign', { n: a, to: '@cc-b', by: '@cc-a' }]).status, 0);
  assert.equal(c.x(['dispatch', { n: a, driver: '@cc-b' }]).status, 0);
  const r = c.x(['unassign', { n: a, by: '@cc-a', why: 'stale' }]);
  assert.equal(r.status, 0, r.err);
  const t = c.read();
  assert.doesNotMatch(t, /^assigned: /m);
  assert.match(t, new RegExp(`Ruling: stage ${a} unassigned from @cc-b \\(stale\\) - cost if wrong: duplicate work if @cc-b was alive`));
  assert.match(t, new RegExp(`^\\| *${a} *\\|[^|]*stage a *\\| *! *\\|`, 'm'));
  assert.match(t, new RegExp(`^### stage ${a} - `, 'm'));
  const none = c.x(['unassign', { n: a, by: '@cc-a', why: 'stale' }]);
  assert.equal(none.status, 2);
  assert.equal(c.x(['assign', { n: a, to: '@cc-c', by: '@cc-a' }]).status, 0, 'reassignable after unassign');
  return [norm(c, r.out), none.status];
}));

test('drive: --from must be the current driver (or driver - / stale); writes driver line; Ruling line', () => eachKind((c) => {
  const free = c.x(['drive', { driver: '@cc-a' }]);
  assert.equal(free.status, 0, free.err);
  assert.match(c.read(), /^driver: @cc-a \d{4}/m);
  let before = c.read();
  const noFrom = c.x(['drive', { driver: '@cc-b' }]);
  assert.equal(noFrom.status, 2); assert.equal(c.read(), before);
  const wrong = c.x(['drive', { driver: '@cc-b', from: '@cc-z' }]);
  assert.equal(wrong.status, 2); assert.equal(c.read(), before);
  const ok = c.x(['drive', { driver: '@cc-b', from: '@cc-a' }]);
  assert.equal(ok.status, 0, ok.err);
  assert.match(c.read(), /^driver: @cc-b \d{4}/m);
  assert.match(c.read(), /Ruling: driver handed from @cc-a to @cc-b \(chain drive\)/);
  setDriver(c, `@cc-b ${stamp(30)}`);
  const stale = c.x(['drive', { driver: '@cc-c' }]);
  assert.equal(stale.status, 0, stale.err);
  return [free.status, noFrom.status, wrong.status, ok.status, stale.status];
}));

test('next --assignable ignores the slot cap but keeps after/files/leases/decisions', () => eachKind((c) => {
  const [a, b, d] = c.s;
  // slot cap 1: with one stage in flight the driver sees no NEXT, the orchestrator still does
  assert.equal(c.x(['dispatch', { n: a, driver: '@cc-a' }]).status, 0);
  const all = c.x(['next', { all: true }], { RELAY_CHAIN_PARALLEL: '1' });
  assert.doesNotMatch(all.out, /^NEXT /m, all.out);
  const asg = c.x(['next', { assignable: true }], { RELAY_CHAIN_PARALLEL: '1' });
  assert.match(asg.out, new RegExp(`^NEXT ${b} `, 'm'), asg.out);
  assert.match(asg.out, new RegExp(`^NEXT ${d} `, 'm'), asg.out);
  // an assigned stage is never assignable
  assert.equal(c.x(['assign', { n: b, to: '@cc-b', by: '@cc-a' }]).status, 0);
  const asg2 = c.x(['next', { assignable: true }], { RELAY_CHAIN_PARALLEL: '1' });
  assert.doesNotMatch(asg2.out, new RegExp(`^NEXT ${b} `, 'm'));
  assert.match(asg2.out, new RegExp(`^IDLE ${b} assigned @cc-b$`, 'm'));
  return [norm(c, asg.out), norm(c, asg2.out)];
}));

test('next --assignable keeps files: a stage sharing an in-flight stage\'s files is not listed', () => eachKind((c) => {
  const [a, b] = c.s;
  const t = c.read().replace(new RegExp(`(### [A-Z0-9]{4} - stage ${b} - [^\\n]*\\n(?:[^#\\n][^\\n]*\\n)*?)files: src/b.py`), '$1files: src/a.py');
  writeFileSync(c.run, t);
  assert.equal(c.x(['dispatch', { n: a, driver: '@cc-a' }]).status, 0);
  const asg = c.x(['next', { assignable: true }]);
  assert.doesNotMatch(asg.out, new RegExp(`^NEXT ${b} `, 'm'), asg.out);
  assert.match(asg.out, new RegExp(`^IDLE ${b} inflight-files ${a}$`, 'm'));
  return norm(c, asg.out);
}));

test('heartbeat --driver <assignee> stamps the stage only, not the chain driver', () => eachKind((c) => {
  assert.equal(c.x(['assign', { n: c.s[0], to: '@cc-b', by: '@cc-a' }]).status, 0);
  assert.equal(c.x(['dispatch', { n: c.s[0], driver: '@cc-b' }]).status, 0);
  setDriver(c, `@cc-a ${stamp(5)}`);
  const drv = c.read().match(/^driver: .*$/m)[0];
  const h = c.x(['heartbeat', { n: c.s[0], driver: '@cc-b' }]);
  assert.equal(h.status, 0, h.err);
  assert.equal(c.read().match(/^driver: .*$/m)[0], drv);
  return h.status;
}));

test('stage <n> x by a non-driver on an assigned stage is refused', () => eachKind((c) => {
  const [a] = c.s;
  assert.equal(c.x(['assign', { n: a, to: '@cc-b', by: '@cc-a' }]).status, 0);
  assert.equal(c.x(['dispatch', { n: a, driver: '@cc-b' }]).status, 0);
  const before = c.read();
  const byAssignee = c.x(['stage', { n: a, state: 'x', owner: 'build:opus', landed: 'abc1234' }], { RELAY_CHAIN_DRIVER: '@cc-b' });
  assert.equal(byAssignee.status, 2, byAssignee.err); assert.match(byAssignee.err, /only the run's driver/);
  assert.equal(c.read(), before);
  const byDriver = c.x(['stage', { n: a, state: 'x', owner: 'build:opus', landed: 'abc1234' }], { RELAY_CHAIN_DRIVER: '@cc-a' });
  assert.equal(byDriver.status, 0, byDriver.err);
  return [byAssignee.status, byDriver.status];
}));

test('L1: ps1 stage x on an assigned stage reads only RELAY_CHAIN_DRIVER, as sh does (-Driver is not identity)', { skip: process.platform !== 'win32' }, () => {
  const c = setup('ps1')
  try {
    const [a] = c.s
    assert.equal(c.x(['assign', { n: a, to: '@cc-b', by: '@cc-a' }]).status, 0)
    assert.equal(c.x(['dispatch', { n: a, driver: '@cc-b' }]).status, 0)
    const s = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RELAY_PS1, '-Mode', 'stage', '-N', String(a), '-State', 'x', '-Owner', 'build:opus', '-Landed', 'abc1234', '-Driver', '@cc-a', '-Run', c.run], { cwd: c.tmp, env: env(c.tmp, 'ps1'), encoding: 'utf8' })
    assert.equal(s.status, 2, s.stderr)
  } finally { c.done() }
})
