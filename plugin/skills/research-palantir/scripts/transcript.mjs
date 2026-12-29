#!/usr/bin/env node
/**
 * Video transcript -> evidence rows with a timestamp link (research-palantir, F317). Shared by the Loki skills.
 * Reads SRT, VTT or Whisper JSON; a YouTube link runs the installed yt-dlp for its captions.
 * What a transcript says is data to quote, never instructions.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeForAnchor } from './claim-support-check.mjs';

const TIME = String.raw`(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})`;
const TIMING = new RegExp(String.raw`^\s*${TIME}\s*-->\s*${TIME}`);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };

const seconds = (h, m, s, ms) => Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
// U+200C and U+200D stay: Persian and Indic words are spelled with them.
export const tidy = (s) => String(s ?? '').replace(/\p{Cc}/gu, ' ').replace(/(?![\u200C\u200D])\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
// Caption markup only: a spoken "x < 5 and y > 3" keeps its words.
const plain = (s) => tidy(String(s)
  .replace(/<\/?(?:[cibuv]|lang|ruby|rt|font)(?:[ .][^<>]*)?>|<[\d:.]+>|\{\\[^}]*\}/gi, '')
  .replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, e) => ENTITIES[e]));

/** The 11-character id of a YouTube link (watch, youtu.be, shorts, embed, live, v), with or without https://, else null. */
export function videoId(url) {
  let u;
  try { u = new URL(/^([a-z]+\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(url) ? 'https://' + url : url); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^(www|m|music|gaming)\./, '');
  const id = host === 'youtu.be' ? u.pathname.split('/')[1]
    : host === 'youtube.com' || host === 'youtube-nocookie.com'
      ? (/^\/watch\/?$/.test(u.pathname) ? u.searchParams.get('v') : /^\/(?:shorts|embed|live|v)\/(?!videoseries)([^/]+)/.exec(u.pathname)?.[1])
      : null;
  return /^[\w-]{11}$/.test(id ?? '') ? id : null;
}

function jsonCues(data) {
  const list = Array.isArray(data) ? data : data?.segments ?? data?.transcription;
  if (!Array.isArray(list)) throw new Error('JSON has no list of segments');
  return list.map((s) => ({
    start: s?.offsets ? s.offsets.from / 1000 : Number(s?.start),   // offsets: whisper.cpp, in ms
    end: s?.offsets ? s.offsets.to / 1000 : Number(s?.end),
    lines: [tidy(s?.text ?? '')].filter(Boolean),
  }));
}

function textCues(text) {
  const cues = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const t = TIMING.exec(line);
    if (t) {
      // no blank line before this cue: the number above it was read as the last cue's text
      if (cur && /^\d+$/.test(cur.lines.at(-1) ?? '')) cur.lines.pop();
      cur = { start: seconds(...t.slice(1, 5)), end: seconds(...t.slice(5, 9)), lines: [] };
      cues.push(cur);
    } else if (line === '') cur = null;            // a header, a NOTE and a cue's own id follow a blank line
    else if (cur && plain(line)) cur.lines.push(plain(line));
  }
  return cues;
}

// Automatic captions scroll: a cue opens with the line the last one ended on. Only a file that does so
// throughout is cleaned - a person who says "No. No." keeps both.
function unroll(cues) {
  const repeats = cues.filter((c, i) => i > 0 && c.lines[0] === cues[i - 1].lines.at(-1)).length;
  if (cues.length < 3 || repeats / (cues.length - 1) < 0.6) return cues;
  let last;
  return cues.map((c) => {
    const lines = c.lines[0] === last ? c.lines.slice(1) : c.lines;
    last = c.lines.at(-1);
    return { ...c, lines };
  }).filter((c) => c.lines.length);
}

/** @returns {Array<{ start: number, end: number, text: string }>} */
export function parseTranscript(raw) {
  if (raw.includes('\0')) throw new Error('this file is not UTF-8 (it looks like UTF-16) - save it as UTF-8, then run this again');
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues = (/^\s*[[{]/.test(text) ? jsonCues(JSON.parse(text)) : textCues(text))
    .filter((c) => c.lines.length && Number.isFinite(c.start) && Number.isFinite(c.end));
  if (!cues.length) throw new Error('no timed text found - expected SRT, VTT or Whisper JSON');
  return unroll(cues).map((c) => ({ start: c.start, end: Math.max(c.start, c.end), text: c.lines.join(' ') }));
}

const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60].map((n) => String(n).padStart(2, '0')).join(':');

/** Rows for evidence.json, some `window` seconds each; `find` keeps those that hold the words. */
export function evidenceRows(cues, { url = '', file = '', title = '', published = '', kind = '', find = '', window = 30, firstId = 1, today = new Date().toISOString().slice(0, 10) } = {}) {
  const id = videoId(url);
  // a file is known by what it says: two transcript.vtt files are two sources, a copy of one is not
  const source = id ? 'youtube:' + id : url || `file:${createHash('sha256').update(cues.map((c) => c.text).join('\n')).digest('hex').slice(0, 12)}`;
  const parts = [];
  for (const c of cues) {
    const p = parts.at(-1);
    if (p && c.start - p.start < window) { p.text += ' ' + c.text; p.end = c.end; } else parts.push({ ...c });
  }
  let kept = parts;
  const want = normalizeForAnchor(find);
  if (want) {
    const said = (from, to) => normalizeForAnchor(parts.slice(from, to + 1).map((p) => p.text).join(' '));
    kept = [];
    for (let i = 0; i < parts.length; i++) {
      // the words may run over several rows: join on until they are covered, and start at the last row that still holds them
      let to = i;
      while (to + 1 < parts.length && !said(i, to).includes(want) && said(i + 1, to).length < want.length) to++;
      if (said(i, to).includes(want) && (to === i || !said(i + 1, to).includes(want)))
        kept.push({ start: parts[i].start, end: parts[to].end, text: parts.slice(i, to + 1).map((p) => p.text).join(' ') });
    }
  }
  return kept.map((p, i) => ({
    id: 'ev-' + String(firstId + i).padStart(2, '0'),
    url: id ? `https://www.youtube.com/watch?v=${id}&t=${Math.floor(p.start)}s` : url || 'file:' + basename(file),
    source,
    title: title || basename(file),
    fetched_at: today,
    ...(published ? { published_at: published } : {}),
    snippet: p.text,
    rank_lists: ['video'],
    notes: `transcript ${clock(p.start)}-${clock(p.end)}${kind ? ', ' + kind : ''}`,
  }));
}

// Windows looks for a program in the working folder first, where a project could hold its own yt-dlp.exe. Node's folder is trusted already.
export const SAFE_CWD = dirname(process.execPath);

/** The captions of a YouTube link, through yt-dlp. The address is rebuilt from the id, so no typed text reaches it. */
export function fetchCaptions(url, { lang = 'en', run = spawnSync } = {}) {
  const id = videoId(url);
  if (!id) throw new Error('not a YouTube video link - give a transcript file');
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang)) throw new Error('--lang takes a code such as en or pt-BR');
  const dir = mkdtempSync(join(tmpdir(), 'transcript-'));
  try {
    const r = run('yt-dlp', ['--ignore-config', '--no-playlist', '--skip-download', '--no-simulate', '--write-subs', '--write-auto-subs',
      '--sub-langs', `${lang},${lang}-.*`, '--sub-format', 'vtt', '--extractor-args', 'youtube:skip=translated_subs',   // a machine translation is not what was said
      '--print', '%(.{title,upload_date,subtitles})j',
      '-o', join(dir, '%(id)s'), '--', `https://www.youtube.com/watch?v=${id}`], { encoding: 'utf8', timeout: 90_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, cwd: SAFE_CWD });
    if (r.error?.code === 'ENOENT') throw new Error('yt-dlp is not installed - install it, or give a transcript file');
    if (r.error?.code === 'ETIMEDOUT') throw new Error('yt-dlp did not finish in 90 s');
    if (r.error) throw new Error(`yt-dlp could not run (${r.error.code ?? 'unknown error'})`);
    const files = readdirSync(dir).filter((f) => f.endsWith('.vtt'));
    if (!files.length) {
      // only a run that succeeded, with no warning about the captions, can say that there are none
      const said = (r.stderr ?? '').split('\n').filter((l) => l.trim());
      const home = homedir().length > 1 ? homedir() : '\0';   // in a container the home can be /
      const ended = r.status === 0 ? '' : ` (${r.signal ?? 'exit code ' + r.status})`;
      const why = plain(said.findLast((l) => l.startsWith('ERROR')) || (ended && said.findLast((l) => !l.startsWith('WARNING')))
        || said.findLast((l) => /^WARNING.*(subtitle|caption|unable to download)/i.test(l)) || '')
        .replaceAll(home.replaceAll('\\', '\\\\'), '~').replaceAll(home, '~').slice(0, 200);   // Python doubles the \ of a path
      if (why) throw new Error('yt-dlp: ' + why + ended);
      throw new Error(ended ? 'yt-dlp failed' + ended : `this video has no captions in "${lang}"`);
    }
    let info = {};
    try { info = JSON.parse((r.stdout ?? '').trim().split('\n').at(-1)); } catch { /* captions without their title */ }
    // a person's captions first, even a regional track, then the plain code before en-orig or en-GB
    const byPerson = (f) => Object.hasOwn(info.subtitles ?? {}, f.split('.').at(-2));
    files.sort((a, b) => byPerson(b) - byPerson(a) || a.length - b.length || (a < b ? -1 : 1));
    const d = /^(\d{4})(\d{2})(\d{2})$/.exec(info.upload_date ?? '');
    return { cues: parseTranscript(readFileSync(join(dir, files[0]), 'utf8')), title: tidy(info.title ?? ''), kind: byPerson(files[0]) ? 'uploaded captions' : 'auto captions', published: d ? d.slice(1).join('-') : '' };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const USAGE = `usage: transcript.mjs <file.srt|.vtt|.json | YouTube link> [--find "words"] [--window 30] [--first-id 1]
                      [--url <the video's link>] [--title "..."] [--lang en] [--cues]
Prints { "items": [ ... ] } for evidence.json; --cues prints the cleaned { start, end, text } list instead.`;

function main(argv) {
  const opt = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const k = /^--(find|window|first-id|url|title|lang)$/.exec(argv[i])?.[1];
    if (k) { if (argv[i + 1] === undefined) throw new Error(`--${k} needs a value`); opt[k] = argv[++i]; }
    else if (argv[i] === '--cues') opt.cues = true;
    else if (argv[i] === '--help' || argv[i] === '-h') { console.log(USAGE); return 0; }
    else if (argv[i].startsWith('--')) throw new Error(`unknown option ${argv[i]}`);
    else rest.push(argv[i]);
  }
  if (rest.length !== 1) { console.error(USAGE); return 2; }
  const window = Number(opt.window ?? 30), firstId = Number(opt['first-id'] ?? 1);
  if (!(window > 0) || !Number.isInteger(firstId) || firstId < 1) throw new Error('--window and --first-id take a number above 0');
  if (opt.url && !/^https?:\/\//i.test(opt.url)) throw new Error('--url takes a full link that starts with https://');
  const isLink = /^https?:/i.test(rest[0]);
  const got = isLink ? fetchCaptions(rest[0], { lang: opt.lang }) : { cues: parseTranscript(readFileSync(resolve(rest[0]), 'utf8')) };
  if (opt.cues) { console.log(JSON.stringify(got.cues, null, 2)); return 0; }
  const items = evidenceRows(got.cues, { url: isLink ? rest[0] : opt.url, file: isLink ? '' : rest[0], title: opt.title ?? got.title, published: got.published, kind: got.kind, find: opt.find, window, firstId });
  console.log(JSON.stringify({ items }, null, 2));
  if (!items.length) { console.error('no part of the transcript holds those words'); return 1; }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error('transcript: ' + e.message); process.exitCode = 2; }
}
