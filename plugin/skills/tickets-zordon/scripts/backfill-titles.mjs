#!/usr/bin/env node
// F282: backfill-titles - find open tickets in TICKETS.md whose headline before `. ` exceeds
// 60 chars (tickets-zordon §The file) and update them with a concise short title while preserving
// the full original description, IDs, statuses, and tag area losslessly.
//
//   node backfill-titles.mjs [--root <repo>] [--max 60] [--apply] [--allow-dirty]
//
// Dry-run by default: prints the preview table and summary, writes nothing.
// --apply refuses a dirty TICKETS.md unless --allow-dirty is given (exit 2).
// Exit: 0 ok, 1 the board is locked or changed meanwhile (nothing written), 2 refused, 64 usage.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { replaceBoard, withLock } from '../../queue-jarvis/scripts/board-lock.mjs';

const USAGE = 'usage: backfill-titles.mjs [--root <repo>] [--max 60] [--apply] [--allow-dirty]';
const OPEN = [' ', '~', 'c', '%', 'b', '^', '!', '?'];
const ROW = /^([ \t]*- \[(.)\] ([A-Z]+\d+[a-z]?) — )(.*)$/;
const AREA_TAG = /^\[(app|src|priority|priority-rule|severity|release|depends-on|decide|decide-from|owner|session|tester|bench-tester|live-tester|by|working|work-history|progress|verified):([^\]]*)\]$/i;
const AREA_WORD = /(?:\*\*(?:Done|Cancelled) (?:[^*]|\*[^*])*\*\*|@[A-Za-z0-9_.-]+|Plan: S[0-9]+\.?)$/;

export function tagAreaStart(s) {
  let e = s.length;
  for (;;) {
    while (e > 0 && (s[e - 1] === ' ' || s[e - 1] === '\t')) e--;
    if (!e) break;
    let b = -1;
    if (s[e - 1] === ']') {
      const i = s.lastIndexOf('[', e - 1);
      if (i >= 0 && AREA_TAG.test(s.slice(i, e))) b = i;
    } else if (s[e - 1] === ')') {
      for (let i = e - 1, d = 0; i >= 0; i--) {
        if (s[i] === ')') d++;
        else if (s[i] === '(' && --d === 0) { b = i; break; }
      }
    } else {
      b = AREA_WORD.exec(s.slice(0, e))?.index ?? -1;
    }
    if (b < 0 || (b > 0 && s[b - 1] !== ' ' && s[b - 1] !== '\t')) break;
    e = b;
  }
  return e;
}

export function headlineOf(desc) {
  const s = desc.trim();
  const dot = s.indexOf('. ');
  return dot > 0 ? s.slice(0, dot).trim() : s;
}

function isBalanced(s) {
  let depth = 0, ticks = 0;
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') { if (--depth < 0) return false; }
    else if (ch === '`') ticks++;
  }
  return depth === 0 && ticks % 2 === 0;
}

export function proposeTitle(desc, maxLen = 60) {
  const s = desc.trim();
  const head = headlineOf(s);
  if (head.length <= maxLen) return null;

  // Prefer a natural boundary inside [12..maxLen] with balanced parens/backticks.
  const seps = [' — ', ' - ', ': ', '; ', ', ', ' ('];
  let bestSep = null;
  for (const sep of seps) {
    let from = 0;
    while (from < head.length) {
      const idx = head.indexOf(sep, from);
      if (idx < 0 || idx > maxLen) break;
      from = idx + 1;
      if (idx < 12) continue;
      const cand = head.slice(0, idx).trim().replace(/[.:;,—-]+$/, '').trim();
      if (cand.length >= 8 && cand.length <= maxLen && isBalanced(cand)) {
        if (!bestSep || idx > bestSep.idx) bestSep = { idx, sep, title: cand };
      }
    }
  }
  if (bestSep) {
    const rest = bestSep.sep === ' (' ? s.slice(bestSep.idx + 1).trimStart() : s.slice(bestSep.idx + bestSep.sep.length).trimStart();
    return { title: bestSep.title, nextDesc: rest ? `${bestSep.title}. ${rest}` : bestSep.title };
  }

  // Fallback: word-boundary cut <= maxLen (trimming any unclosed paren/backtick), prepended losslessly.
  const slice = head.slice(0, maxLen);
  const sp = slice.lastIndexOf(' ');
  let title = (sp >= Math.floor(maxLen * 0.5) ? slice.slice(0, sp) : slice).trim();
  while (title.length > 8 && !isBalanced(title)) {
    const cut = Math.max(title.lastIndexOf(' ('), title.lastIndexOf(' `'));
    title = cut >= 8 ? title.slice(0, cut).trim() : title.slice(0, title.lastIndexOf(' ')).trim();
  }
  title = title.replace(/[.:;,—-]+$/, '').trim();
  return { title, nextDesc: `${title}. ${s}` };
}

export function planTitles(lines, maxLen = 60) {
  const rows = [];
  let alreadyOk = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const m = ROW.exec(raw);
    if (!m || !OPEN.includes(m[2])) continue;
    const prefix = m[1], id = m[3], body = m[4];
    const start = tagAreaStart(body);
    const desc = body.slice(0, start).trimEnd();
    const tail = body.slice(start);
    const head = headlineOf(desc);
    const prop = proposeTitle(desc, maxLen);
    if (!prop) { alreadyOk++; continue; }
    const sep = tail && !tail.startsWith(' ') && !tail.startsWith('\t') ? ' ' : '';
    const nextLine = `${prefix}${prop.nextDesc}${tail ? sep + tail : ''}`;
    rows.push({ index: i, id, currentLen: head.length, title: prop.title, nextLine });
  }
  return { rows, alreadyOk };
}

function parseArgs(argv) {
  const o = { root: null, max: 60, apply: false, allowDirty: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') o.apply = true;
    else if (a === '--allow-dirty') o.allowDirty = true;
    else if (a === '--root' && i + 1 < argv.length) o.root = argv[++i];
    else if (a === '--max' && i + 1 < argv.length && /^\d+$/.test(argv[i + 1])) {
      o.max = Number(argv[++i]);
      if (o.max < 20 || o.max > 120) return null;
    } else return null;
  }
  return o;
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!o) { process.stderr.write(USAGE + '\n'); process.exit(64); }
  const root = o.root ?? process.cwd();
  const boardPath = join(root, 'TICKETS.md');
  if (!existsSync(boardPath)) {
    process.stderr.write(`backfill-titles: no TICKETS.md at ${root}\n`);
    process.exit(2);
  }
  if (o.apply && !o.allowDirty) {
    const st = spawnSync('git', ['status', '--porcelain', '--', 'TICKETS.md'], { cwd: root, encoding: 'utf8' });
    if (st.status === 0 && st.stdout.trim()) {
      process.stderr.write('backfill-titles: TICKETS.md has uncommitted changes - commit, stash, or pass --allow-dirty; nothing written\n');
      process.exit(2);
    }
  }
  if (!o.apply) return update(boardPath, o);
  try { withLock(boardPath, 'TICKETS.md is locked by another board edit; nothing was written. Retry after it finishes.', () => update(boardPath, o)); }
  catch (error) { process.stderr.write(`backfill-titles: ${error.message}\n`); process.exitCode = 1; }
}

function update(boardPath, o) {
  const bytes = readFileSync(boardPath);
  const raw = bytes.toString('utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const { rows, alreadyOk } = planTitles(lines, o.max);

  if (!rows.length) {
    process.stdout.write(`summary: 0 to update, ${alreadyOk} already <=${o.max}\n`);
    return;
  }
  const idW = Math.max(4, ...rows.map(r => r.id.length));
  process.stdout.write(`${'ID'.padEnd(idW)}  LEN   PROPOSED SHORT TITLE\n`);
  for (const r of rows) {
    process.stdout.write(`${r.id.padEnd(idW)}  ${String(r.currentLen).padStart(4)}  ${r.title}\n`);
  }
  process.stdout.write(`summary: ${rows.length} to update, ${alreadyOk} already <=${o.max}\n`);

  if (!o.apply) return;
  const out = [...lines];
  for (const r of rows) out[r.index] = r.nextLine;
  replaceBoard(boardPath, out.join(eol), statSync(boardPath).mode & 0o777, bytes);
  process.stdout.write(`applied: ${rows.length} ticket titles updated in TICKETS.md\n`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'))) {
  main();
}
