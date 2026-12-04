#!/usr/bin/env node
// B55: /skillator-update-all step 1 - update skillator and ops-board in every Claude Code
// profile on this machine, not only the one running the command.
//   plan   (default) read-only: list the profiles, their real plugins folders and what would run
//   update refresh each marketplace and `claude plugin update` where skillator is installed
// Profiles are found as `ops --status` finds them (mods/ops-board/ops/status.ts discover):
// ~/.claude, ~/.claude-*, plus `claude` lines of ~/.skillator/profiles. A `-` (hidden) line only
// hides a profile from the status display; it is still updated here.
// Profiles whose plugins folder links to the same real folder are one install, updated once.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGINS = ['skillator', 'ops-board'];
const GIT_TIMEOUT = '600000';
const win = process.platform === 'win32';
const norm = p => resolve(p).replaceAll('\\', '/');
const key = p => (win ? norm(p).toLowerCase() : norm(p));
const readJson = p => { try { return JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

export function cmpVersion(a, b) {
  const x = String(a).split(/[.+-]/).map(Number), y = String(b).split(/[.+-]/).map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

// Every Claude profile dir, hidden ones included.
export function discover(home) {
  let names = [];
  try { names = readdirSync(home, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort(); } catch { /* no home */ }
  const out = [];
  if (existsSync(join(home, '.claude'))) out.push({ name: 'claude', dir: norm(join(home, '.claude')) });
  for (const n of names) if (n.startsWith('.claude-')) out.push({ name: n.slice(1), dir: norm(join(home, n)) });
  const text = (() => { try { return readFileSync(join(home, '.skillator', 'profiles'), 'utf8'); } catch { return ''; } })();
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+)\s+(\S+)\s+(.+)$/.exec(line.trim());
    if (!m || m[1].startsWith('#') || m[2] !== 'claude') continue;
    const dir = norm(m[3].replace(/^~(?=$|[\\/])/, home));
    const i = out.findIndex(p => key(p.dir) === key(dir));
    if (m[1] === '-') { if (i >= 0) out[i].hidden = true; }
    else if (i >= 0) out[i].name = m[1];
    else if (existsSync(dir)) out.push({ name: m[1], dir });
  }
  return out;
}

// One group per real plugins folder; the group runs as the profile that owns the folder (not a link).
export function groups(profiles) {
  const out = [], none = [];
  for (const p of profiles) {
    const plugins = join(p.dir, 'plugins');
    let real;
    try { real = norm(realpathSync(plugins)); } catch { none.push(p); continue; }
    let g = out.find(x => key(x.real) === key(real));
    if (!g) out.push(g = { real, profiles: [] });
    let link = true; // a profile owns its plugins folder when the real folder sits in its own dir
    try { link = key(realpathSync(p.dir)) !== key(resolve(real, '..')); } catch { /* keep */ }
    g.profiles.push({ ...p, link });
  }
  for (const g of out) g.runAs = (g.profiles.find(p => !p.link) ?? g.profiles[0]).dir;
  return { groups: out, none };
}

// Installed entries of <plugin>@<mkt>: from installed_plugins.json (plan) or `claude plugin list --json`.
export function entries(list, mkt) {
  const out = [];
  for (const e of list) {
    const [name, m] = String(e.id).split('@');
    // only an exact <plugin>@<mkt> id and a known scope reach the command line (a .cmd shim runs through cmd)
    if (m === mkt && PLUGINS.includes(name) && e.id === `${name}@${mkt}` && /^(user|project|local)$/.test(String(e.scope))) out.push({ name, id: e.id, version: e.version, scope: e.scope, projectPath: e.projectPath });
  }
  const rank = e => PLUGINS.indexOf(e.name) * 2 + (e.scope === 'user' ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}
function fileList(real) {
  const j = readJson(join(real, 'installed_plugins.json'));
  const out = [];
  for (const [id, arr] of Object.entries(j?.plugins ?? {})) for (const e of [].concat(arr)) out.push({ id, ...e });
  return out;
}

// A plugin's version in the group's marketplace copy (.claude-plugin/marketplace.json).
export function marketVersion(real, mkt, name = 'skillator') {
  const known = readJson(join(real, 'known_marketplaces.json'))?.[mkt];
  for (const dir of [known?.installLocation, join(real, 'marketplaces', mkt)].filter(Boolean)) {
    const v = readJson(join(dir, '.claude-plugin', 'marketplace.json'))?.plugins?.find(p => p.name === name)?.version;
    if (v) return v;
  }
  return null;
}

// A bare name is found on PATH only, never in the cwd: a project install runs with cwd set to
// that project, and Windows (cmd, CreateProcess) would run a claude.cmd/.exe planted there first.
export function onPath(name, env = process.env) {
  if (isAbsolute(name) || /[\\/]/.test(name)) return name;
  const exts = win ? ['', ...(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)] : [''];
  for (const d of (env.PATH || env.Path || '').split(win ? ';' : ':')) {
    if (!d || d === '.' || !isAbsolute(d)) continue;
    for (const x of exts) { const f = join(d, name + x); if (existsSync(f) && (!win || x)) return f; }
  }
  return null;
}

function claudeRunner(name) {
  const exe = onPath(name);
  return (args, configDir, cwd, timeout) => {
    if (!exe) return { ok: false, out: '', last: `${name} not found on PATH` };
    // NoDefaultCurrentDirectoryInExePath: cmd and a .cmd shim's bare `node` never resolve from the project cwd
    const env = { ...process.env, CLAUDE_CONFIG_DIR: configDir, NoDefaultCurrentDirectoryInExePath: '1' };
    if (!env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS) env.CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS = GIT_TIMEOUT;
    const js = /\.[cm]?js$/.test(exe);
    const viaCmd = !js && win && !/\.exe$/i.test(exe)   // a .cmd shim needs cmd; it runs by its quoted absolute path
    const r = spawnSync(js ? process.execPath : viaCmd ? `"${exe}"` : exe, js ? [exe, ...args] : args,
      { env, cwd, encoding: 'utf8', timeout, windowsHide: true, shell: viaCmd, stdio: ['ignore', 'pipe', 'pipe'] });
    const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim();
    const last = r.error ? String(r.error.code === 'ETIMEDOUT' ? `timed out after ${timeout / 1000}s` : r.error.message)
      : text.split(/\r?\n/).filter(Boolean).slice(-2).join(' | ');
    return { ok: r.status === 0 && !r.error, out: r.stdout ?? '', last };
  };
}

const label = g => g.profiles.map(p => p.name + (p.hidden ? ' (hidden)' : '')).join(', ');
const fmt = es => es.map(e => `${e.name} ${e.version} (${e.scope}${e.projectPath ? ' ' + e.projectPath : ''})`).join(', ');

export function plan({ home, mkt }) {
  const { groups: gs, none } = groups(discover(home));
  const lines = [];
  for (const g of gs) {
    const es = entries(fileList(g.real), mkt);
    const sk = es.some(e => e.name === 'skillator');
    lines.push(sk ? `update  ${g.real}  [${label(g)}]  ${fmt(es)}; marketplace copy has skillator ${marketVersion(g.real, mkt) ?? 'unknown'}`
      : `skip    ${g.real}  [${label(g)}]  skillator@${mkt} not installed`);
  }
  for (const p of none) lines.push(`skip    ${p.dir}  [${p.name}]  no plugins folder`);
  return lines;
}

// Update every group where skillator@<mkt> is installed; return report lines and whether all are current.
export function update({ home, mkt, claude }) {
  const run = claudeRunner(claude);
  const { groups: gs, none } = groups(discover(home));
  const work = [];
  for (const g of gs) {
    const before = entries(fileList(g.real), mkt);
    if (!before.some(e => e.name === 'skillator')) { work.push({ g, skip: `skillator@${mkt} not installed` }); continue; }
    const refresh = run(['plugin', 'marketplace', 'update', mkt], g.runAs, undefined, 15 * 60000);
    const results = [];
    for (const e of before) {
      if (e.scope === 'user') { results.push({ e, r: run(['plugin', 'update', e.id, '--scope', 'user'], g.runAs, undefined, 5 * 60000) }); continue; }
      if ((e.scope === 'project' || e.scope === 'local') && e.projectPath && existsSync(e.projectPath)) {
        results.push({ e, r: run(['plugin', 'update', e.id, '--scope', e.scope], g.runAs, e.projectPath, 5 * 60000) });
        continue;
      }
      results.push({ e, r: { ok: false, last: `${e.scope} install${e.projectPath ? ' in ' + e.projectPath : ''} not updatable from here` } });
    }
    const listed = run(['plugin', 'list', '--json'], g.runAs, undefined, 2 * 60000);
    let after = null;
    try { after = entries(JSON.parse(listed.out), mkt); } catch { /* fall back to the file */ }
    const market = Object.fromEntries(PLUGINS.map(n => [n, marketVersion(g.real, mkt, n)]));
    // A project install the CLI does not list from here is read from the file it wrote.
    const file = entries(fileList(g.real), mkt);
    const same = (a, e) => a.id === e.id && a.scope === e.scope && (a.projectPath ?? '') === (e.projectPath ?? '');
    const merged = before.map(e => (after ?? []).find(a => same(a, e)) ?? file.find(a => same(a, e))).filter(Boolean);
    work.push({ g, before, after: merged, refresh, results, market });
  }
  const latestOf = n => work.map(w => w.market?.[n]).filter(Boolean).sort(cmpVersion).at(-1) ?? null;
  const latest = latestOf('skillator');
  const anyRefresh = work.some(w => w.refresh?.ok);
  const lines = [`latest skillator in the refreshed marketplaces: ${latest ?? 'unknown'}${anyRefresh ? '' : ' (every refresh failed - may be behind the pushed version)'}`];
  let allOk = true;
  for (const w of work) {
    if (w.skip) { lines.push(`skip    ${w.g.real}  [${label(w.g)}]  ${w.skip}`); continue; }
    lines.push(`group   ${w.g.real}  [${label(w.g)}]  marketplace ${w.market.skillator ?? 'unknown'}${w.refresh.ok ? '' : ` - refresh failed: ${w.refresh.last}`}`);
    for (const { e, r } of w.results) {
      const now = w.after.find(a => a.id === e.id && a.scope === e.scope && (a.projectPath ?? '') === (e.projectPath ?? ''));
      const v = now?.version ?? e.version;
      const where = `${e.name} (${e.scope}${e.projectPath ? ' ' + e.projectPath : ''})`;
      let status = 'OK', why = '';
      const top = latestOf(e.name), mine = w.market[e.name];
      if (top && cmpVersion(v, top) < 0) {
        status = 'BEHIND';
        why = mine && cmpVersion(mine, top) < 0
          ? ` - stale marketplace ${mine}${w.refresh.ok ? '' : ' (refresh failed)'}, latest ${top}`
          : ` - ${r.ok ? 'not updated' : 'update failed: ' + r.last}, latest ${top}`;
      } else if (!r.ok && !top) { status = 'FAILED'; why = ` - ${r.last}`; }
      else if (!anyRefresh) status = 'UNVERIFIED';
      else if (!r.ok) why = ` - already at the latest; the call said: ${r.last}`;
      if (status !== 'OK') allOk = false;
      lines.push(`  ${status.padEnd(10)} ${where}: ${e.version} -> ${v}${why}`);
    }
  }
  for (const p of none) lines.push(`skip    ${p.dir}  [${p.name}]  no plugins folder`);
  return { lines, ok: allOk };
}

function main(argv) {
  const usage = 'Usage: claude-profiles.mjs [plan|update] [--mkt <name>] [--home <dir>] [--claude <exe>]';
  const opts = { mode: 'plan', mkt: 'skillator', home: process.env.HOME || process.env.USERPROFILE || homedir(), claude: 'claude' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === 'plan' || a === 'update') opts.mode = a;
    else if (['--mkt', '--home', '--claude'].includes(a) && argv[i + 1]) opts[a.slice(2)] = argv[++i];
    else { console.error(usage); return 2; }
  }
  if (!/^[\w.-]+$/.test(opts.mkt)) { console.error(`bad marketplace name: ${opts.mkt}`); return 2; }
  if (opts.mode === 'plan') { for (const l of plan(opts)) console.log(l); return 0; }
  const r = update(opts);
  for (const l of r.lines) console.log(l);
  return r.ok ? 0 : 1;
}

// B30: compare real paths, so a run through a linked plugins folder still reaches main.
const self = (() => { try { return realpathSync(process.argv[1] ?? ''); } catch { return ''; } })();
if (self && key(self) === key(realpathSync(fileURLToPath(import.meta.url)))) process.exitCode = main(process.argv.slice(2));
