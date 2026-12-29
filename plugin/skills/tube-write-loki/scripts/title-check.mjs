#!/usr/bin/env node
// Title and thumbnail check (tube-write-loki). No network. Input is a UTF-8 JSON file:
//   [{ "title": "...", "thumbnail": "..." }]     thumbnail is optional
// A file, not arguments: shells damage accents and quotes. Exit 0 pass, 1 fail, 2 bad input.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TITLE_MAX = 100;
const THUMB_WORDS_MAX = 3;
// Cut points as given by Jakeschincariol/youtube-agent-skill; nobody here has measured them.
const CUTS = [[40, 'a mobile home feed'], [60, 'desktop search']];
// shortcut: English stop words, exact word match (agent/agents differ); add a language or a stemmer when one is missed.
const STOP = new Set(('a an the and or but if so of for to in on at by with from as into than then is are was were be been ' +
  'am do does did has have had can could will would should not no i me my we us our you your he him his she her it its ' +
  "they them their this that these those there here how what why when where who which i'm don't can't won't").split(' '));

const chars = (s) => [...s].length;
const WORD = String.raw`(?:[\p{L}\p{M}\p{N}]+(?:(?<=\p{N})[.,]\p{N}[\p{L}\p{M}\p{N}]*)*(?:['’]\p{L}+)*)`;   // 3.5M and 1,000 are one word
const words = (s) => s.toLowerCase().replaceAll('’', "'").match(new RegExp(WORD, 'gu')) ?? [];
const content = (s) => new Set(words(s).map((w) => w.replace(/'s$/, '')).filter((w) => !STOP.has(w)));

export function checkPair(rawTitle, rawThumb = '') {
  const title = rawTitle.normalize('NFC').trim();
  const thumb = rawThumb.normalize('NFC').trim();
  const fails = [];
  const warns = [];
  const n = chars(title);
  if (!n) fails.push('the title is empty');
  if (n > TITLE_MAX) fails.push(`the title has ${n} characters; the limit is ${TITLE_MAX}`);
  for (const [cut, where] of CUTS) {
    if (n > cut) warns.push(`${where} may cut the title near ${cut} characters (the source's figure, not verified): "${[...title].slice(0, cut).join('')}"`);
  }
  // A hyphenated word counts as one.
  const count = (thumb.match(new RegExp(`${WORD}(?:-${WORD})*`, 'gu')) ?? []).length;
  if (count > THUMB_WORDS_MAX) fails.push(`the thumbnail has ${count} words; the limit is ${THUMB_WORDS_MAX}`);
  const inTitle = content(title);
  const shared = [...content(thumb)].filter((w) => inTitle.has(w));
  if (shared.length) fails.push(`the thumbnail repeats the title: ${shared.join(', ')}`);
  const figures = `${title} ${thumb}`.match(/\p{N}+(?:[.,]\p{N}+)*%?/gu);
  if (figures) warns.push(`figures need a source from the user: ${figures.join(', ')}`);
  return { fails, warns };
}

export function readPairs(path) {
  let text;
  const bytes = readFileSync(path);
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); // also drops a BOM
  } catch {
    throw new Error(`${path} is not UTF-8; save it as UTF-8`);
  }
  const pairs = JSON.parse(text);
  const ok = Array.isArray(pairs) && pairs.length && pairs.every((p) =>
    typeof p?.title === 'string' && ['string', 'undefined'].includes(typeof p.thumbnail));
  if (!ok) throw new Error('expected a list: [{ "title": "...", "thumbnail": "..." }]');
  return pairs;
}

function main([path]) {
  if (!path || path.startsWith('-')) throw new Error('usage: title-check.mjs <pairs.json>');
  for (const { title, thumbnail } of readPairs(path)) {
    const { fails, warns } = checkPair(title, thumbnail);
    console.log(`${fails.length ? 'FAIL' : 'PASS'}  ${title}${thumbnail ? `  [${thumbnail}]` : '  (no thumbnail given)'}`);
    for (const f of fails) console.log(`  fail: ${f}`);
    for (const w of warns) console.log(`  warn: ${w}`);
    if (fails.length) process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`title-check: ${e.message}`);
    process.exitCode = 2;
  }
}
