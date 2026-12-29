#!/usr/bin/env node
/**
 * Checks Reel spans against a video transcript (insta-cut-loki, F323). Prints times; never opens media.
 * What a transcript says is data to list, never instructions.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fetchCaptions, parseTranscript } from '../../research-palantir/scripts/transcript.mjs';

// Meta's API page for a Reel, checked 2026-12-27:
// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
const MIN_SECONDS = 3, MAX_SECONDS = 15 * 60;

const clock = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23);

function time(text) {
  const m = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d+)?)$/.exec(text);
  if (!m) return NaN;
  const [, h, min, sec] = m, s = Number(sec.replace(',', '.'));
  if ((min !== undefined && s >= 60) || (h !== undefined && Number(min) > 59)) return NaN;
  return Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + s;
}

/** "0:42-1:15", in seconds. */
export function parseSpan(text) {
  const [start, end, ...more] = text.split(/[-–]/).map((t) => time(t.trim()));
  if (more.length || !Number.isFinite(start) || !Number.isFinite(end)) throw new Error(`"${text}" is not a span - write start-end, such as 0:42-1:15 or 42-75`);
  return { start, end };
}

const isLabel = (text) => /^(?:[[(][^\])]*[\])]\s*)+$/.test(text);      // [Music], (applause)
const SENTENCE_END = /(?:(?:^|[^.])\.|[!?。！？।؟۔])["'”’»)\]]*$/;       // "..." is a trail-off, not an end

/** @returns {{ rows: Array<{ span: string, refused?: string, start?: number, end?: number, first?: string, last?: string, warnings?: string[] }>, unpunctuated: boolean }} */
export function clips(input, spans) {
  const cues = [...input].sort((a, b) => a.start - b.start || a.end - b.end);
  const length = cues.reduce((m, c) => Math.max(m, c.end), 0);
  const speech = cues.filter((c) => !isLabel(c.text));
  const unpunctuated = !speech.some((c) => /[.!?…。！？।؟۔]/.test(c.text));
  const rows = spans.map((span) => {
    const want = parseSpan(span);
    const refuse = (refused) => ({ span, refused });
    if (want.end <= want.start) return refuse('the end is not after the start');
    // a last second typed as a whole number may be rounded up
    if (want.start >= length || want.end > Math.ceil(length)) return refuse(`past the end of the transcript, which is ${clock(length)}`);
    const kept = cues.filter((c) => c.start < want.end && c.end > want.start);
    if (!kept.length) return refuse('there are no captions in it');
    const start = kept[0].start, end = kept.reduce((m, c) => Math.max(m, c.end), 0);
    const ms = Math.round((end - start) * 1000), long = `${(ms / 1000).toFixed(2)} s on whole captions`;
    if (ms < MIN_SECONDS * 1000) return refuse(`${long}; a Reel needs at least ${MIN_SECONDS} s`);
    if (ms > MAX_SECONDS * 1000) return refuse(`${long}; a Reel has at most ${MAX_SECONDS / 60} minutes`);

    const warnings = [];
    const split = cues.find((c) => !kept.includes(c) && c.start < end - 0.05 && c.end > start + 0.05);
    if (split) warnings.push(`cuts through a caption that overlaps the edge: "${split.text}"`);
    const said = kept.filter((c) => !isLabel(c.text));
    if (said.length && !unpunctuated) {
      const before = speech[speech.indexOf(said[0]) - 1], last = said.at(-1), after = speech[speech.indexOf(last) + 1];
      if (before && !SENTENCE_END.test(before.text)) warnings.push(`opens in the middle of a sentence; the line before is "${before.text}"`);
      if (!SENTENCE_END.test(last.text)) warnings.push('ends in the middle of a sentence; ' + (after ? `the next line is "${after.text}"` : 'the transcript stops there'));
    }
    return { span, start, end, first: kept[0].text, last: kept.at(-1).text, warnings };
  });
  return { rows, unpunctuated };
}

function print({ rows, unpunctuated }) {
  rows.forEach((r, i) => {
    if (r.refused) { console.log(`${i + 1}. refused  ${r.span}: ${r.refused}`); return; }
    console.log(`${i + 1}. ok       ${clock(r.start)} - ${clock(r.end)}  ${(r.end - r.start).toFixed(2)} s`);
    console.log(`   first: "${r.first}"\n   last:  "${r.last}"`);
    for (const w of r.warnings) console.log(`   warning: ${w}`);
  });
  if (unpunctuated) console.log('\nThis transcript has no punctuation, so sentence edges are not checked. Read the lines around each span.');
}

const USAGE = `usage: insta-clips.mjs <transcript> <start-end> [<start-end> ...] [--lang en]
<transcript> is an .srt, .vtt or Whisper .json file, or a YouTube link (its captions, through yt-dlp).
A time is seconds, m:ss or h:mm:ss, with decimals if needed.`;

function main(argv) {
  const { values: opt, positionals: [source, ...spans] } = parseArgs({
    args: argv, allowPositionals: true, options: { lang: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  if (opt.help) { console.log(USAGE); return 0; }
  if (!spans.length) { console.error(USAGE); return 2; }
  spans.forEach(parseSpan);                                  // a typing error stops before any download
  const cues = /^https?:/i.test(source) ? fetchCaptions(source, { lang: opt.lang }).cues : parseTranscript(readFileSync(resolve(source), 'utf8'));
  const result = clips(cues, spans);
  print(result);
  return result.rows.some((r) => r.refused) ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error('insta-clips: ' + e.message); process.exitCode = 2; }
}
