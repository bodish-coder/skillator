#!/usr/bin/env node
// F280: backfill-tags - fill missing app / owner / tester / priority tags on the open tickets of
// TICKETS.md from evidence, and list by ID whatever has none. Never guesses, never edits the board
// by hand: every write is a ticket-meta call (assign-app, assign-tester, assign) or queue.mjs
// `auto log <ID>` (the F221 default P3), so their rules and refusals hold.
//
//   node backfill-tags.mjs [--root <repo>] [--tester <app>=@handle]... [--apply]
//
// Dry-run by default: the table and the summary, nothing written. --apply refuses a dirty board
// (exit 2), writes each row with SKILLATOR_BOARD_NO_COMMIT=1 (one commit per call would bury the
// history), runs check-tickets.sh, then makes one `board: backfill-tags (..)` commit.
// Exit: 0 ok, 2 refused or check failed (no commit), 3 some rows refused, 64 usage.
//
// The rules mirror ops-board's isMissing (hooks/lib/board.ts): open boxes only, tags read from the
// line's tag area only, a D ticket never needs a tester, priority means a ranked P1..P5 tag.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const USAGE = 'usage: backfill-tags.mjs [--root <repo>] [--tester <app>=@handle]... [--apply]';
const FIELDS = ['app', 'owner', 'tester', 'priority'];

function args(argv) {
  const o = { root: null, testers: new Map(), apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') o.apply = true;
    else if (a === '--root' && i + 1 < argv.length) o.root = argv[++i];
    else if (a === '--tester' && i + 1 < argv.length && /^[^=\s]+=@[\w.-]+$/.test(argv[i + 1])) {
      const [app, h] = argv[++i].split('=');
      o.testers.set(app, h.toLowerCase());
    } else return null;
  }
  return o;
}

// board.ts OPEN: [ ] [~] [c] [%] [b] [^] [!] [?]; deferred, done, cancelled are out of scope
const OPEN = [' ', '~', 'c', '%', 'b', '^', '!', '?'];
const ROW = /^\s*- \[(.)\] ([A-Z]+\d+[a-z]?) — (.*)$/;
// A port of board.ts lineTags: the tag area is walked back from the line end over [key: v] tags,
// balanced (..) notes and AREA_WORDs; the first other text ends it, so a tag in prose is text.
const AREA_TAG = /^\[(app|src|priority|priority-rule|severity|release|depends-on|decide|decide-from|owner|session|tester|bench-tester|live-tester|by|working|work-history|progress|verified):([^\]]*)\]$/i;
const AREA_WORD = /(?:\*\*(?:Done|Cancelled) (?:[^*]|\*[^*])*\*\*|@[A-Za-z0-9_.-]+|Plan: S[0-9]+\.?)$/;
function area(s) {
  const tags = [];
  let e = s.length;
  for (;;) {
    while (e > 0 && (s[e - 1] === ' ' || s[e - 1] === '\t')) e--;
    if (!e) break;
    let b = -1, t = null;
    if (s[e - 1] === ']') { const i = s.lastIndexOf('[', e - 1); if (i >= 0 && (t = AREA_TAG.exec(s.slice(i, e)))) b = i; }
    else if (s[e - 1] === ')') { for (let i = e - 1, d = 0; i >= 0; i--) { if (s[i] === ')') d++; else if (s[i] === '(' && --d === 0) { b = i; break; } } }
    else b = AREA_WORD.exec(s.slice(0, e))?.index ?? -1;
    if (b < 0 || (b > 0 && s[b - 1] !== ' ' && s[b - 1] !== '\t')) break;
    if (t) tags.unshift({ key: t[1].toLowerCase(), value: t[2].trim() });
    e = b;
  }
  return { tags, start: e };
}
const tagOf = (tags, k) => tags.find(t => t.key === k)?.value ?? null;
const handles = v => (v ?? '').split(/[\s,]+/).filter(Boolean);

const OPS = /\bops[- ]?board\b|\bops (?:pane|app)\b|\bthe pane\b|\bDashboard\b|\b(?:Tickets|Health|Messages|Explorer|Build|Log|Help|Workflows|Priorities|Docs|Peers) tab\b/i;
const SKILL = /\bskills?\b|SKILL\.md|\bscripts?\b|\.(?:sh|ps1|mjs|py)\b|\binstaller\b|plugin\.json|marketplace\.json/i;
const STAMP = /\s\((@[\w.]+-[\w.:-]+)\)\s*$/;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readTeam(root) {
  const p = join(root, '.skillator', 'team.md');
  const text = existsSync(p) ? readFileSync(p, 'utf8').replace(/\r/g, '') : '';
  const members = new Set([...text.matchAll(/^\s*- (@[\w.-]+):/gm)].map(m => m[1].toLowerCase()));
  const lead = /^\s*lead:\s*(@[\w.-]+)/m.exec(text)?.[1]?.toLowerCase() ?? null;
  return { members, lead };
}

function skillDirs(root) {
  const base = join(root, 'plugin', 'skills');
  try { return readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(base, d.name, 'SKILL.md'))).map(d => d.name); }
  catch { return []; }
}

const readBoard = path => readFileSync(path, 'utf8').split('\n').map(l => l.replace(/\r/g, ''));

// One row per (ticket, field) the ticket lacks: { id, field, value|null, evidence }
function plan(lines, team, dirs, testers) {
  const dirRe = dirs.length ? new RegExp(`\\b(?:${dirs.map(esc).join('|')})\\b`) : null;
  const out = [];
  for (const raw of lines) {
    const m = ROW.exec(raw);
    if (!m || !OPEN.includes(m[1])) continue;
    const id = m[2], body = m[3];
    const { tags, start } = area(body);
    const desc = body.slice(0, start);
    const apps = handles(tagOf(tags, 'app'));
    const rows = [];
    let newApp = null;
    if (!apps.length) {
      const o = OPS.exec(desc), k = o ? null : SKILL.exec(desc) ?? dirRe?.exec(desc) ?? null;
      if (o) rows.push({ id, field: 'app', value: newApp = 'ops-board', evidence: `text: "${o[0]}"` });
      else if (k) rows.push({ id, field: 'app', value: newApp = 'skillator', evidence: `text: "${k[0]}"` });
      else rows.push({ id, field: 'app', value: null, evidence: 'LISTED: no app keyword' });
    }
    if (!tagOf(tags, 'owner')) {
      const st = STAMP.exec(body), parts = st ? st[1].split(':') : [];
      const by = handles(tagOf(tags, 'by'));
      let h = null, ev = null, why = null;
      // a stamp's owner field '-' (no owner known) is no evidence: fall through to [by:]
      if (parts.length >= 2 && /^[\w.]+$/.test(parts[1])) { h = '@' + parts[1].toLowerCase(); ev = `stamp (${st[1]})`; }
      else if (by.length === 1) { h = by[0].toLowerCase(); ev = `[by: ${by[0]}]`; }
      else why = by.length > 1 ? 'several in [by:]' : 'no stamp or [by:]';
      if (h && !team.members.has(h)) { why = `${h} not in .skillator/team.md`; h = null; }
      rows.push(h ? { id, field: 'owner', value: h, evidence: ev } : { id, field: 'owner', value: null, evidence: 'LISTED: ' + why });
    }
    if (!/^D\d+[a-z]?$/i.test(id) && !tagOf(tags, 'tester')) {
      const pool = apps.length ? apps : newApp ? [newApp] : [];
      const app = pool.find(a => testers.has(a) || (dirs.includes(a) && testers.has('skillator')));
      const h = app ? testers.get(app) ?? testers.get('skillator') : null;
      rows.push(h ? { id, field: 'tester', value: h, evidence: `app ${app} -> ${h}` }
        : { id, field: 'tester', value: null, evidence: `LISTED: no tester rule for app ${pool.join(',') || 'none'}` });
    }
    if (!/^P[1-5]$/i.test(tagOf(tags, 'priority') ?? '')) rows.push({ id, field: 'priority', value: 'P3 [priority-rule: default]', evidence: 'unranked - F221 default' });
    out.push(...rows);
  }
  return out;
}

const table = rows => ['ID      FIELD     VALUE                        EVIDENCE',
  ...rows.map(r => `${r.id.padEnd(7)} ${r.field.padEnd(9)} ${(r.value ?? '-').padEnd(28)} ${r.evidence}`)].join('\n');
const summary = rows => 'summary: ' + FIELDS.map(f => {
  const of = rows.filter(r => r.field === f);
  return `${f} ${of.filter(r => r.value).length}/${of.filter(r => !r.value).length}`;
}).join(' · ');

const metaSh = join(here, 'ticket-meta.sh');
function whoami(root) {
  const r = spawnSync('sh', [metaSh, 'whoami'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? (r.stdout.replace(/\r/g, '').split('\n')[0] || '').trim() || null : null;
}

function main() {
  const o = args(process.argv.slice(2));
  if (!o) { console.error(USAGE); return 64; }
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const root = o.root ?? (top.status === 0 ? top.stdout.trim() : process.cwd());
  const board = join(root, 'TICKETS.md');
  if (!existsSync(board)) { console.error(`backfill-tags: no board at ${board}`); return 2; }
  const team = readTeam(root);
  if (o.apply && spawnSync('git', ['-C', root, 'diff', '--quiet', 'HEAD', '--', 'TICKETS.md']).status !== 0) {
    console.error('backfill-tags: TICKETS.md has uncommitted changes - commit or stash them first; nothing written');
    return 2;
  }
  const rows = plan(readBoard(board), team, skillDirs(root), o.testers);
  console.log(table(rows));
  console.log(summary(rows));
  const ownerRows = rows.filter(r => r.field === 'owner' && r.value).length;
  if (ownerRows && team.lead) {
    const me = whoami(root);
    if (me?.toLowerCase() !== team.lead) console.log(`NOTE: assign needs the lead ${team.lead}; you are ${me ?? 'unknown'} - ${ownerRows} owner rows will be refused`);
  }
  if (!o.apply) return 0;

  // TEAMS_STATUS_POSTS=off: a batch backfill is not news - no Teams status post per row
  // Clear session env so ticket-meta preserves each ticket's original (@sid:owner:mode) stamp
  // instead of overwriting it with the backfill runner's own stamp (which would invent owner evidence).
  const me = whoami(root);
  const env = { ...process.env, SKILLATOR_BOARD_NO_COMMIT: '1', TEAMS_STATUS_POSTS: 'off', SKILLATOR_SESSION: '', CLAUDE_CODE_SESSION_ID: '' };
  if (me && !env.SKILLATOR_ME) env.SKILLATOR_ME = me;
  const refused = [], done = { app: 0, owner: 0, tester: 0, priority: 0 };
  for (const r of rows.filter(x => x.value)) {
    const argv = r.field === 'priority' ? ['node', [join(here, '..', '..', 'queue-jarvis', 'scripts', 'queue.mjs'), 'auto', 'log', r.id]]
      : ['sh', [metaSh, r.field === 'app' ? 'assign-app' : r.field === 'tester' ? 'assign-tester' : 'assign', r.id, r.value]];
    const x = spawnSync(argv[0], argv[1], { cwd: root, encoding: 'utf8', env });
    if (x.status === 0) done[r.field]++;
    else refused.push(`REFUSED ${r.id} ${r.field}: ${((x.stderr || x.stdout || '').replace(/\r/g, '').split('\n').find(Boolean) ?? `exit ${x.status}`).trim()}`);
  }
  const check = [join(here, '..', '..', '..', 'practice', 'scripts', 'check-tickets.sh'), join(here, '..', '..', 'practice', 'scripts', 'check-tickets.sh')].find(existsSync);
  if (check) {
    const c = spawnSync('sh', [check, board], { cwd: root, encoding: 'utf8' });
    if (c.status !== 0) {
      console.log(c.stdout + c.stderr);
      console.error('backfill-tags: check-tickets.sh failed - not committed; TICKETS.md left as written for review');
      return 2;
    }
  } else console.log('backfill-tags: check-tickets.sh not found - committed unchecked');
  if (spawnSync('git', ['-C', root, 'diff', '--quiet', 'HEAD', '--', 'TICKETS.md']).status !== 0) {
    const msg = `board: backfill-tags (app ${done.app}, owner ${done.owner}, tester ${done.tester}, priority ${done.priority})`;
    const c = spawnSync('git', ['-C', root, 'commit', '-q', '-m', msg, '--', 'TICKETS.md'], { encoding: 'utf8' });
    if (c.status !== 0) { console.error(`backfill-tags: git commit refused: ${c.stderr.trim()}`); return 2; }
  }
  for (const l of refused) console.log(l);
  const after = plan(readBoard(board), team, skillDirs(root), o.testers);
  console.log('missing now: ' + FIELDS.map(f => `${f} ${after.filter(r => r.field === f).length}`).join(' · '));
  return refused.length ? 3 : 0;
}

process.exitCode = main();
