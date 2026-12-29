#!/usr/bin/env node
// Instagram caption check (insta-write-loki). No network. Input is a UTF-8 text file:
//   caption-check.mjs <caption.txt> [--slides N]
// A file, not an argument: shells damage accents and emoji. Exit 0 pass, 1 fail, 2 bad input.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Limits checked 2026-12-27:
// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
const MAX = { characters: 2200, hashtags: 30, '@ tags': 20, slides: 20 };

const HASHTAG = /[#＃][\p{L}\p{N}_\p{Extended_Pictographic}\p{RI}][\p{L}\p{M}\p{N}_\p{Extended_Pictographic}\p{RI}\u200c\u200d]*/gu;
const MENTION = /[@＠][\p{L}\p{N}_][\p{L}\p{M}\p{N}_.]*/gu;

export function checkCaption(raw, slides) {
  const text = raw.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const caption = text.normalize('NFC');
  const hashtags = caption.match(HASHTAG) ?? [];
  const mentions = caption.match(MENTION) ?? [];
  // Meta does not say how it counts an emoji. UTF-16 units are the stricter way: 🚀 is 2.
  const length = caption.length;
  const counts = { characters: length, hashtags: hashtags.length, '@ tags': mentions.length };
  if (slides !== undefined) counts.slides = slides;
  const fails = [];
  const warns = [];
  if (!caption.trim()) fails.push('the caption is empty');
  for (const [what, n] of Object.entries(counts)) {
    if (n > MAX[what]) fails.push(`${n} ${what}; the limit is ${MAX[what]}`);
  }
  if (slides === 1) fails.push('1 slide; a carousel needs at least 2');
  if (text !== caption) warns.push('some accents are stored as separate characters; they are counted here in the composed form');
  const figures = caption.match(/\p{N}+(?:[.,]\p{N}+)*%?/gu);
  if (figures) warns.push(`figures need a source from the user: ${figures.join(', ')}`);
  return { length, hashtags, mentions, counts, fails, warns };
}

function readCaption(path) {
  const bytes = readFileSync(path);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes); // also drops a BOM
  } catch {
    throw new Error(`${path} is not UTF-8; save it as UTF-8`);
  }
}

function main([path, flag, slides, ...rest]) {
  const badFlag = flag !== undefined && !(flag === '--slides' && /^[1-9]\d*$/.test(slides ?? ''));
  if (!path || path.startsWith('-') || badFlag || rest.length) {
    throw new Error('usage: caption-check.mjs <caption.txt> [--slides N]');
  }
  const r = checkCaption(readCaption(path), flag && Number(slides));
  const summary = Object.entries(r.counts).map(([what, n]) => `${n} of ${MAX[what]} ${what}`).join(', ');
  console.log(`${r.fails.length ? 'FAIL' : 'PASS'}  ${summary}`);
  if (r.hashtags.length) console.log(`  hashtags: ${r.hashtags.join(' ')}`);
  if (r.mentions.length) console.log(`  @ tags: ${r.mentions.join(' ')}`);
  for (const f of r.fails) console.log(`  fail: ${f}`);
  for (const w of r.warns) console.log(`  warn: ${w}`);
  if (r.fails.length) process.exitCode = 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`caption-check: ${e.message}`);
    process.exitCode = 2;
  }
}
