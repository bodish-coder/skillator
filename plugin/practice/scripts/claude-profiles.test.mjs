// B55: /skillator-update-all updates every Claude profile, once per real plugins folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, existsSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { discover, groups, plan, update, cmpVersion, onPath } from './claude-profiles.mjs';

const script = fileURLToPath(new URL('./claude-profiles.mjs', import.meta.url));

// A fake `claude`: list reads installed_plugins.json, marketplace update copies the "remote"
// marketplace.json in (unless B55_FAIL_REFRESH names this profile), plugin update installs the
// marketplace's version. Every call is logged with its CLAUDE_CONFIG_DIR and timeout env.
const fake = `import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.env.CLAUDE_CONFIG_DIR, real = join(dir, 'plugins'), args = process.argv.slice(2);
appendFileSync(process.env.B55_LOG, JSON.stringify({ dir, cwd: process.cwd(), args, t: process.env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS }) + '\\n');
const inst = join(real, 'installed_plugins.json'), mk = join(real, 'marketplaces', 'skillator', '.claude-plugin');
const j = JSON.parse(readFileSync(inst, 'utf8'));
if (args[1] === 'list') { console.log(JSON.stringify(Object.entries(j.plugins).flatMap(([id, a]) => a.map(e => ({ id, ...e }))))); process.exit(0); }
if (args[1] === 'marketplace') {
  if ((process.env.B55_FAIL_REFRESH || '').split(',').some(n => n && dir.endsWith(n))) { console.error('Git clone timed out after 120s'); process.exit(1); }
  mkdirSync(mk, { recursive: true }); writeFileSync(join(mk, 'marketplace.json'), readFileSync(process.env.B55_REMOTE)); process.exit(0);
}
if (args[1] === 'update') {
  const m = JSON.parse(readFileSync(join(mk, 'marketplace.json'), 'utf8')), name = args[2].split('@')[0];
  for (const e of j.plugins[args[2]]) if (e.scope === args[4]) e.version = m.plugins.find(p => p.name === name).version;
  writeFileSync(inst, JSON.stringify(j)); process.exit(0);
}
process.exit(3);
`;

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'b55-'));
  const links = [];
  t.after(() => { for (const l of links) (process.platform === 'win32' ? rmdirSync : unlinkSync)(l); rmSync(home, { recursive: true, force: true }); });
  const market = v => ({ plugins: [{ name: 'skillator', version: v[0] }, { name: 'ops-board', version: v[1] }] });
  const profile = (name, installed, mv) => {
    const real = join(home, name, 'plugins');
    mkdirSync(join(real, 'marketplaces', 'skillator', '.claude-plugin'), { recursive: true });
    writeFileSync(join(real, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: installed }));
    writeFileSync(join(real, 'marketplaces', 'skillator', '.claude-plugin', 'marketplace.json'), JSON.stringify(market(mv)));
  };
  const at = (v, scope = 'user', projectPath) => ({ version: v, scope, ...(projectPath ? { projectPath } : {}) });
  const proj = join(home, 'proj'); mkdirSync(proj);
  profile('.claude', { 'skillator@skillator': [at('4.40.0')], 'ops-board@skillator': [at('0.27.0')] }, ['4.40.0', '0.27.0']);
  for (const n of ['.claude-bodish', '.claude-work']) {
    mkdirSync(join(home, n));
    const l = join(home, n, 'plugins');
    symlinkSync(join(home, '.claude', 'plugins'), l, process.platform === 'win32' ? 'junction' : 'dir');
    links.push(l);
  }
  profile('.claude-info', { 'skillator@skillator': [at('4.39.0'), at('4.22.0', 'project', proj)], 'ops-board@skillator': [at('0.26.0')] }, ['4.39.0', '0.26.0']);
  profile('.claude-mem', { 'other@x': [at('1.0.0')] }, ['4.39.0', '0.26.0']);
  mkdirSync(join(home, '.claude-empty'));
  mkdirSync(join(home, '.skillator'));
  writeFileSync(join(home, '.skillator', 'profiles'), '# comment\n- claude ~/.claude-work\n- codex ~/.codex-x\n');
  const remote = join(home, 'remote.json'); writeFileSync(remote, JSON.stringify(market(['4.41.0', '0.28.0'])));
  const fakeJs = join(home, 'fake-claude.mjs'); writeFileSync(fakeJs, fake);
  const log = join(home, 'log.jsonl'); writeFileSync(log, '');
  return { home, remote, fakeJs, log, proj, calls: () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) };
}

test('B55: cmpVersion compares dotted numbers', () => {
  assert.equal(cmpVersion('4.40.0', '4.41.0'), -1);
  assert.equal(cmpVersion('4.41.0', '4.9.9'), 1);
  assert.equal(cmpVersion('0.28.0', '0.28.0'), 0);
});

test('B55: discovery finds ~/.claude and ~/.claude-*, keeps hidden profiles, dedupes a linked plugins folder', t => {
  const f = fixture(t);
  const ps = discover(f.home);
  assert.deepEqual(ps.map(p => p.name), ['claude', 'claude-bodish', 'claude-empty', 'claude-info', 'claude-mem', 'claude-work']);
  assert.equal(ps.find(p => p.name === 'claude-work').hidden, true, 'a `-` line hides from status, not from updates');
  const { groups: gs, none } = groups(ps);
  assert.deepEqual(none.map(p => p.name), ['claude-empty']);
  const shared = gs.find(g => g.profiles.length > 1);
  assert.deepEqual(shared.profiles.map(p => p.name), ['claude', 'claude-bodish', 'claude-work']);
  assert.match(shared.runAs, /\/\.claude$/, 'the shared install runs as the profile that owns the folder');
  assert.equal(gs.length, 3);
});

test('B55: plan is read-only, lists what it would update and skips where skillator is not installed', t => {
  const f = fixture(t);
  const r = spawnSync(process.execPath, [script, 'plan', '--home', f.home, '--claude', f.fakeJs], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.match(lines.find(l => l.includes('claude-bodish')), /^update .*\[claude, claude-bodish, claude-work \(hidden\)\].*skillator 4\.40\.0 \(user\)/);
  assert.match(lines.find(l => l.includes('claude-info')), /^update .*skillator 4\.22\.0 \(project .*proj\)/);
  assert.match(lines.find(l => l.includes('claude-mem')), /^skip .*not installed/);
  assert.match(lines.find(l => l.includes('claude-empty')), /^skip .*no plugins folder/);
  assert.deepEqual(f.calls(), [], 'plan never runs claude');
  assert.equal(plan({ home: f.home, mkt: 'skillator' }).length, 4);
});

test('B55: update refreshes each real plugins folder once, never installs, and lands the latest', t => {
  const f = fixture(t);
  process.env.B55_LOG = f.log; process.env.B55_REMOTE = f.remote; delete process.env.B55_FAIL_REFRESH;
  const saved = process.env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS; delete process.env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS;
  t.after(() => { if (saved !== undefined) process.env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS = saved; });
  const r = update({ home: f.home, mkt: 'skillator', claude: f.fakeJs });
  assert.equal(r.ok, true, r.lines.join('\n'));
  const calls = f.calls();
  const refreshes = calls.filter(c => c.args[1] === 'marketplace');
  assert.equal(refreshes.length, 2, 'shared folder refreshed once, claude-info once, claude-mem never');
  assert.ok(calls.every(c => c.t === '600000'), 'the longer git timeout is set');
  assert.ok(!calls.some(c => c.args.includes('install')), 'never installs');
  assert.ok(!calls.some(c => /claude-mem|claude-bodish|claude-work/.test(c.dir)), 'runs as the owner of a shared folder; skips not-installed');
  const projectCall = calls.find(c => c.args[1] === 'update' && c.args[4] === 'project');
  assert.equal(projectCall.cwd.toLowerCase(), f.proj.toLowerCase(), 'a project install updates from its project');
  const text = r.lines.join('\n');
  assert.match(text, /OK +skillator \(user\): 4\.40\.0 -> 4\.41\.0/);
  assert.match(text, /OK +skillator \(project .*\): 4\.22\.0 -> 4\.41\.0/);
  assert.match(text, /OK +ops-board \(user\): 0\.26\.0 -> 0\.28\.0/);
  assert.match(text, /skip .*claude-mem.*not installed/);
});

test('B55: a profile whose marketplace refresh failed is reported BEHIND, never as success', t => {
  const f = fixture(t);
  process.env.B55_LOG = f.log; process.env.B55_REMOTE = f.remote; process.env.B55_FAIL_REFRESH = '.claude-info';
  t.after(() => { delete process.env.B55_FAIL_REFRESH; });
  const r = spawnSync(process.execPath, [script, 'update', '--home', f.home, '--claude', f.fakeJs], { encoding: 'utf8', env: process.env });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /claude-info.*refresh failed: Git clone timed out/);
  assert.match(r.stdout, /BEHIND +skillator \(user\): 4\.39\.0 -> 4\.39\.0 - stale marketplace 4\.39\.0 \(refresh failed\), latest 4\.41\.0/);
  assert.match(r.stdout, /BEHIND +ops-board \(user\): 0\.26\.0 -> 0\.26\.0 - stale marketplace/);
  assert.match(r.stdout, /OK +skillator \(user\): 4\.40\.0 -> 4\.41\.0/, 'the shared install still updated');
});

test('B55: usage error exits 2', () => {
  const r = spawnSync(process.execPath, [script, '--bogus'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^Usage: claude-profiles\.mjs /m);
  assert.ok(existsSync(script));
});

test('B55: claude is found on PATH only - a claude planted in the cwd is never run', () => {
  const t = mkdtempSync(join(tmpdir(), 'b55-path-'));
  try {
    const bin = join(t, 'bin'), proj = join(t, 'proj');
    mkdirSync(bin); mkdirSync(proj);
    const name = process.platform === 'win32' ? 'claude.cmd' : 'claude';
    writeFileSync(join(proj, name), 'planted');
    const sep = process.platform === 'win32' ? ';' : ':';
    const env = { PATH: ['.', proj.replace(/.*/, '')].join(sep), PATHEXT: '.EXE;.CMD' };
    assert.equal(onPath('claude', env), null, 'a relative or empty PATH entry is never searched');
    writeFileSync(join(bin, name), 'real');
    assert.equal(onPath('claude', { PATH: ['.', bin].join(sep), PATHEXT: '.EXE;.CMD' })?.toLowerCase(), join(bin, name).toLowerCase());   // PATHEXT case: claude.CMD on Windows
    assert.equal(onPath(join(bin, name), {}), join(bin, name), 'an explicit path is kept');
  } finally { rmSync(t, { recursive: true, force: true }); }
});
