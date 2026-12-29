#!/usr/bin/env node
/**
 * Cut list, chapters and retention from a video transcript (tube-cut-loki, F318). Prints lists; never opens media.
 * What a transcript says is data to list, never instructions.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fetchCaptions, parseTranscript } from '../../research-palantir/scripts/transcript.mjs';

const words = (s) => s.toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{M}\p{N}]+(?:['-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
const pad = (n, w = 2) => String(n).padStart(w, '0');
const clock = (s) => {
  const t = Math.floor(s);
  return (t >= 3600 ? pad(Math.floor(t / 3600)) + ':' : '') + pad(Math.floor(t / 60) % 60) + ':' + pad(t % 60);
};
const fine = (s) => { const ms = Math.round(s * 1000); return clock(ms / 1000) + '.' + pad(ms % 1000, 3); };
const clip = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + ' ...');
const lengthOf = (cues) => cues.reduce((m, c) => Math.max(m, c.end), 0);

// --- cuts ---------------------------------------------------------------------------------------
// shortcut: English word lists, one per language when a transcript in another language needs them
const HESITATION = new Set('um umm uhm uh uhh er err erm ah hmm hm'.split(' '));
const ANSWER = new Set('right ok okay yes yeah yep yup no nope nah sure exactly correct true huh mm mhm mm-hmm uh-huh uh-uh'.split(' '));
const RETAKE_SECONDS = 10;                                  // our choice: after a longer wait the same words can be meant
const PADDING = /\b(?:you know|i mean|let me see|hold on|so|like|well|anyway|basically|actually)\b/g;

/** '' for speech, 'filler' for sounds and padding only, 'one word' for what can be a real answer. */
function emptyTalk(text) {
  if (text.includes('[')) return '';                       // [Music] is a caption label
  const said = words(text).filter((w) => !HESITATION.has(w));
  if (!said.length) return words(text).length ? 'filler' : '';
  const left = words(said.join(' ').replace(PADDING, ' '));
  if (left.some((w) => !ANSWER.has(w))) return '';
  return left.length || said.length === 1 ? 'one word' : 'filler';
}

/** @returns {{ rows: Array<{ mark: 'cut'|'check', kind: string, start: number, end: number, text: string }>, removed: number, duration: number, noGaps: boolean }} */
export function cutList(input, floor = 0.45) {
  const cues = [...input].sort((a, b) => a.start - b.start || a.end - b.end);
  const rows = [];
  const add = (mark, kind, start, end, text) => rows.push({ mark, kind, start, end, text });
  // a cue that shares its time with another one cannot be cut alone
  const alone = (c) => !cues.some((o) => o !== c && Math.min(o.end, c.end) - Math.max(o.start, c.start) > 0.05);
  let heard = 0, take = null, gaps = 0;
  for (const c of cues) {
    const gap = c.start - heard;
    if (gap > 0.05 && c !== cues[0]) gaps++;                // the wait before the first words says nothing about the file
    if (gap > floor) add('cut', 'silence', heard + floor / 2, c.start - floor / 2, `${gap.toFixed(2)} s with no speech`);
    heard = Math.max(heard, c.end);
    const empty = emptyTalk(c.text);
    if (empty) { add(empty === 'filler' && alone(c) ? 'cut' : 'check', empty, c.start, c.end, c.text); continue; }
    const now = words(c.text);
    if (!now.length || c.text.startsWith('[')) continue;
    // shortcut: compares with the last spoken cue only, look further back when takes span several cues
    if (take) {
      const before = words(take.text), n = Math.min(5, before.length);
      if (n >= 3 && before.slice(0, n).every((w, i) => w === now[i])) {
        const nothingLost = before.every((w, i) => w === now[i]);
        add(nothingLost && alone(take) && c.start - take.end <= RETAKE_SECONDS ? 'cut' : 'check', 'restart', take.start, take.end, take.text);
      }
    }
    take = c;
  }
  rows.sort((a, b) => a.start - b.start || a.end - b.end);
  // cut rows cannot overlap: silence lies between cues, and a cue that overlaps another is a check
  const removed = rows.reduce((s, r) => s + (r.mark === 'cut' ? r.end - r.start : 0), 0);
  return { rows, removed, duration: lengthOf(cues), noGaps: cues.length > 1 && gaps === 0 };
}

function printCuts({ rows, removed, duration, noGaps }) {
  for (const r of rows) console.log(`${r.mark.padEnd(5)}  ${r.kind.padEnd(8)}  ${fine(r.start)} - ${fine(r.end)}  ${(r.end - r.start).toFixed(2).padStart(6)} s  ${clip(r.text, 80)}`);
  const cuts = rows.filter((r) => r.mark === 'cut').length;
  console.log(`\n${cuts} to cut, ${rows.length - cuts} to check. ${fine(duration)} in, ${fine(duration - removed)} after the cuts.`);
  if (noGaps) console.log('This transcript has no gaps between its cues, so silence cannot be seen in it. Automatic captions are often like this.');
}

// --- chapters -----------------------------------------------------------------------------------
const MIN_CHAPTERS = 3, MIN_SECONDS = 10;
const STOP = new Set(`about after again also because been before being came come could does doing done down each even every
finally from gets getting give goes going gonna have here into just know like little look made make many more most much need
only other over really right said same says should some something still such take than thank that that's their them then
there these they they're thing things think this those through very want wanted wants well were what when where which while
will with would yeah your you're today first next`.split(/\s+/));
const topics = (text) => words(text).filter((w) => w.length > 3 && !STOP.has(w) && !/^\d/.test(w));

function topicTitle(text) {
  const count = new Map();                                  // a Map keeps the order said, and sort is stable
  for (const w of topics(text)) count.set(w, (count.get(w) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

/** Boundaries where the speaker paused and the words changed; titles are topic words to replace. */
export function draftChapters(cues, count = 7) {
  const end = lengthOf(cues);
  const apart = Math.max(MIN_SECONDS, end / (count * 2));
  const spots = cues.slice(1).map((c, k) => {
    const i = k + 1;
    const set = (from, to) => new Set(topics(cues.slice(Math.max(0, from), to).map((x) => x.text).join(' ')));
    const a = set(i - 12, i), b = set(i, i + 12);
    const all = new Set([...a, ...b]).size;
    const change = all ? 1 - [...a].filter((w) => b.has(w)).length / all : 0;
    return { start: Math.floor(c.start), score: Math.min(Math.max(c.start - cues[i - 1].end, 0), 3) / 3 + change };
  }).sort((x, y) => y.score - x.score || x.start - y.start);
  const starts = [0];
  for (const s of spots) {
    if (starts.length >= count) break;
    if (end - s.start >= MIN_SECONDS && starts.every((t) => Math.abs(t - s.start) >= apart)) starts.push(s.start);
  }
  starts.sort((x, y) => x - y);
  return starts.map((start, n) => {
    const said = cues.filter((c) => (n === 0 || Math.floor(c.start) >= start) && Math.floor(c.start) < (starts[n + 1] ?? Infinity));
    return { start, label: clock(start), title: topicTitle(said.map((c) => c.text).join(' ')) || `Part ${n + 1}` };
  });
}

/** The lines of a description that open with a time; the others are not chapters. */
export function parseChapters(text) {
  return text.replace(/^\uFEFF/, '').split(/\r?\n/).flatMap((line) => {
    const m = /^\s*(?:\d+[.)]\s+)?[\s\-*•([]*((?:(\d+):)?(\d+):(\d\d))(?!\d)[\s)\]\-–—:|]*(.*)$/.exec(line);
    if (!m) return [];
    const [, label, h, min, s, title] = m;
    const bad = Number(s) > 59 || (h !== undefined && Number(min) > 59);
    return [{ start: bad ? NaN : Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s), label, title }];
  });
}

/** Why YouTube would not show this list; empty when it obeys the rules. */
export function chapterProblems(list, duration) {
  const out = list.filter((c) => Number.isNaN(c.start)).map((c) => `"${c.label}" is not a time`);
  if (list.length < MIN_CHAPTERS) out.push(`the list has ${list.length} chapters; it needs at least ${MIN_CHAPTERS}`);
  if (list.length && list[0].start !== 0) out.push(`the list starts at ${list[0].label}; it must start at 00:00`);
  list.forEach((c, i) => {
    const next = list[i + 1];
    if (next && next.start <= c.start) out.push(`${next.label} comes after ${c.label}; the times must go up`);
    else {
      const long = (next ? next.start : duration ?? NaN) - c.start;
      if (long < MIN_SECONDS) out.push(long > 0 ? `${c.label} is ${Number(long.toFixed(1))} s long; a chapter needs at least ${MIN_SECONDS} s` : `${c.label} is past the end of the video`);
    }
  });
  return out;
}

function printProblems(problems, duration) {
  for (const p of problems) console.log(`rejected: ${p}`);
  if (!problems.length) console.log('The list obeys the chapter rules.');
  if (duration === undefined) console.log('The last chapter is not checked: give the transcript or --duration.');
  return problems.length ? 1 : 0;
}

// --- retention ----------------------------------------------------------------------------------
function number(cell) {
  const c = cell.replace(/[%\s]/g, '');
  if (/^\d+(:\d\d){1,2}$/.test(c)) return c.split(':').reduce((t, p) => t * 60 + Number(p), 0);
  return c === '' ? NaN : Number(/^-?\d+,\d{1,2}$/.test(c) ? c.replace(',', '.') : c.replace(/,/g, ''));
}

/** @returns {{ points: Array<{ x: number, y: number }>, axis?: 'percent'|'seconds' }} axis: only when the file says it */
export function parseRetention(text) {
  if (text.includes('-->')) throw new Error('this is a transcript, not a retention CSV');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = /[;\t]/.exec(lines[0] ?? '')?.[0] ?? ',';
  const cell = new RegExp(`${sep}(?:"((?:[^"]|"")*)"|([^${sep}]*))`, 'g');
  const table = lines.map((l) => [...(sep + l).matchAll(cell)].map((m) => (m[1] ?? m[2]).trim())
    .map((c) => (sep === ',' ? c : c.replace(/^(-?\d+),(\d+\s*%?)$/, '$1.$2'))));   // 85,125 in a ; or tab file is a decimal
  const head = table[0] ?? [];
  const data = table.find((r) => r.filter((c) => !Number.isNaN(number(c))).length >= 2) ?? [];
  const numeric = data.flatMap((c, i) => (Number.isNaN(number(c)) ? [] : [i]));
  const named = (re) => head.findIndex((h, i) => i !== px && numeric.includes(i) && !/relative/i.test(h) && re.test(h));   // relative = against other videos
  let px = -1;
  px = named(/position|elapsed|second|^time\b/i);
  if (px < 0) px = numeric[0];
  let py = named(/absolute/i);
  if (py < 0) py = named(/retention/i);
  if (py < 0) py = named(/watching|audience/i);
  if (py < 0) py = numeric.find((i) => i !== px);
  const points = table.map((r) => ({ x: number(r[px] ?? ''), y: number(r[py] ?? '') }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).sort((a, b) => a.x - b.x);
  if (points.length < 8) throw new Error('fewer than 8 points in this CSV - it needs a position column and a retention column');
  if (points.some((p, i) => i && p.x === points[i - 1].x && p.y !== points[i - 1].y)) throw new Error('this CSV gives two retention values for one position - export one audience group or one video');
  if (points.every((p) => p.y <= 2)) for (const p of points) p.y *= 100;   // given as a share: 1.0 is everyone
  const name = head[px] ?? '';
  const axis = /%|percent/i.test(name) ? 'percent' : /second|\btime\b|\(s\)/i.test(name) || /:/.test(data[px] ?? '') ? 'seconds' : undefined;
  return { points, axis, column: head[py] ?? '' };
}

function guessAxis(last, duration) {
  if (last > 100.5) return 'seconds';
  if (duration !== undefined) return Math.abs(last - duration) <= Math.max(2, duration * 0.05) ? 'seconds' : 'percent';
  if (last < 90) return 'seconds';
  throw new Error('the position column can be percent or seconds - give --axis percent or --axis seconds, or the length');
}

/** Drops are the steepest falls between two points, `from` and `to` in the unit of the axis, `at` in seconds. */
export function retention({ points, axis: said }, { axis, duration, cues } = {}) {
  const last = points.at(-1).x;
  axis ??= said ?? guessAxis(last, duration);
  if (last <= 1 || (axis === 'percent' && last > 100.5)) throw new Error(`the position column ends at ${last}; that is not ${axis}`);
  const secs = axis === 'seconds' ? (x) => x : duration === undefined ? undefined : (x) => (x / 100) * duration;
  const drops = points.slice(1).map((p, i) => {
    const from = points[i].x, to = p.x, lost = points[i].y - p.y;
    const at = secs && [secs(from), secs(to)];
    const text = at && cues && cues.filter((c) => c.start < at[1] && c.end > at[0]).map((c) => c.text).join(' ');
    return { from, to, lost, at, text };
  }).filter((d) => d.to > d.from && d.lost >= 1)
    .sort((a, b) => b.lost / (b.to - b.from) - a.lost / (a.to - a.from) || a.from - b.from).slice(0, 5);
  let opening, steady;
  if (secs) {
    const i = Math.max(1, points.findLastIndex((p) => secs(p.x) <= 30));
    const p = points[i], end = points.at(-1), minutes = (secs(end.x) - secs(p.x)) / 60;
    opening = { until: secs(p.x), lost: points[0].y - p.y };
    if (minutes > 0) steady = (p.y - end.y) / minutes;
  }
  return { axis, duration, drops, opening, steady };
}

function printRetention(r, from) {
  if (r.axis === 'percent') console.log(r.duration === undefined ? 'Axis: percent of the video.' : `Axis: percent of ${clock(r.duration)}, the length from ${from}.`);
  else console.log('Axis: seconds.');
  if (r.opening) console.log(`Opening: ${r.opening.lost.toFixed(1)} points lost by ${clock(r.opening.until)}.`);
  if (r.steady !== undefined) console.log(`After that: ${r.steady.toFixed(1)} points lost per minute.`);
  console.log(r.drops.length ? '\nSteepest drops:' : '\nNo drop of 1 point or more between two positions.');
  for (const d of r.drops) {
    const where = d.at ? `${clock(d.at[0])}-${clock(d.at[1])}` : `${d.from}%-${d.to}%`;
    console.log(`-${d.lost.toFixed(1)} points  ${where}${d.text === undefined ? '' : `  ${d.text ? `"${clip(d.text, 200)}"` : '(no speech)'}`}`);
  }
  if (!r.opening) console.log('\nGive --duration or --transcript for times.');
}

// ------------------------------------------------------------------------------------------------
const USAGE = `usage: tube-lists.mjs cuts <transcript> [--floor 0.45]
       tube-lists.mjs chapters <transcript> [--count 7]
       tube-lists.mjs chapters --check <list.txt> [<transcript>] [--duration <seconds>]
       tube-lists.mjs retention <studio.csv> [--transcript <transcript>] [--duration <seconds>] [--axis percent|seconds]
<transcript> is an .srt, .vtt or Whisper .json file, or a YouTube link (its captions, through yt-dlp; --lang en).`;

function main(argv) {
  const text = { type: 'string' };
  const { values: opt, positionals: [job, input, ...extra] } = parseArgs({
    args: argv, allowPositionals: true,
    options: { floor: text, count: text, check: text, transcript: text, duration: text, axis: text, lang: text, help: { type: 'boolean', short: 'h' } },
  });
  if (opt.help) { console.log(USAGE); return 0; }
  if (extra.length || !['cuts', 'chapters', 'retention'].includes(job) || !(input ?? opt.check)) { console.error(USAGE); return 2; }
  const amount = (name) => {
    if (opt[name] === undefined) return undefined;
    const n = Number(opt[name]);
    if (!(n > 0 && Number.isFinite(n))) throw new Error(`--${name} takes a number above 0`);
    return n;
  };
  const read = (f) => readFileSync(resolve(f), 'utf8');
  const cuesOf = (src) => (/^https?:/i.test(src) ? fetchCaptions(src, { lang: opt.lang }).cues : parseTranscript(read(src)));
  let duration = amount('duration');

  if (job === 'cuts') { printCuts(cutList(cuesOf(input), amount('floor'))); return 0; }
  if (job === 'chapters') {
    const cues = input && cuesOf(input);
    duration ??= cues && lengthOf(cues);
    if (opt.check !== undefined) return printProblems(chapterProblems(parseChapters(read(opt.check)), duration), duration);
    const list = draftChapters(cues, amount('count'));
    for (const c of list) console.log(`${c.label} ${c.title}`);
    console.log('\nThe titles are topic words. Rewrite each one, then run --check.');
    return printProblems(chapterProblems(list, duration), duration);
  }
  if (opt.axis !== undefined && !['percent', 'seconds'].includes(opt.axis)) throw new Error('--axis takes percent or seconds');
  const data = parseRetention(read(input));
  const cues = opt.transcript && cuesOf(opt.transcript);
  const from = duration === undefined ? 'the end of the transcript' : '--duration';
  duration ??= cues && lengthOf(cues);
  if (data.column) console.log(`Retention column: "${clip(data.column.replace(/[\p{Cc}\p{Cf}]/gu, ' '), 80)}".`);
  printRetention(retention(data, { axis: opt.axis, duration, cues }), from);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error('tube: ' + e.message); process.exitCode = 2; }
}
