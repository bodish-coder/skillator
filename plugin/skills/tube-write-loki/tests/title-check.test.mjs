import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPair, readPairs } from '../scripts/title-check.mjs';

const skill = fileURLToPath(new URL('..', import.meta.url));
const mjs = join(skill, 'scripts', 'title-check.mjs');
const ps1 = join(skill, 'scripts', 'title-check.ps1');
const fixture = join(skill, 'tests', 'fixtures', 'pairs.json');
const ps = ['powershell', 'pwsh'].find((c) => spawnSync(c, ['-NoProfile', '-Command', 'exit 0']).status === 0);
const run = {
  node: (...a) => spawnSync(process.execPath, [mjs, ...a], { encoding: 'utf8' }),
  powershell: (...a) =>
    spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, ...a], { encoding: 'utf8' }),
};

test('fails a pair that shares a content word, whatever its case or possessive', () => {
  assert.match(checkPair("Claude's worst week", 'CLAUDE QUIT').fails.join(), /repeats.*claude/);
  assert.match(checkPair('Why I left the café', 'CAFE\u0301 GONE').fails.join(), /repeats.*café/);
  assert.deepEqual(checkPair("What's next for Marta", "WHAT'S LEFT").fails, []);
  assert.deepEqual(checkPair('Why I left the office', 'THE END').fails, []);
});

test('fails a thumbnail of more than three words', () => {
  assert.match(checkPair('Why Marta left', 'ONE BAD DAY LATER').fails.join(), /4 words/);
  assert.match(checkPair('Why Marta left', 'ONE/BAD/DAY/LATER').fails.join(), /4 words/);
  assert.deepEqual(checkPair('Why Marta left', 'ONE ALL-IN DAY 🚀').fails, []);
  // A290: a number with its unit is one word
  assert.deepEqual(checkPair('Why Marta left', '3.5M VIEWS GONE').fails, []);
  assert.deepEqual(checkPair('Why 5 M people left', '3.5M VIEWS').fails, []);
  assert.match(checkPair('How I got 3.5M views', '3.5M GONE').fails.join(), /repeats.*3\.5m/);
});

test('fails a title over 100 characters and counts an emoji as one', () => {
  assert.deepEqual(checkPair('🚀'.repeat(99) + 'a').fails, []);
  assert.match(checkPair('a'.repeat(101)).fails.join(), /101 characters/);
});

test('accepts a title with a name and no digit', () => {
  assert.deepEqual(checkPair('Why Marta left Google', 'NEVER AGAIN'), { fails: [], warns: [] });
});

test('fails an empty title', () => assert.equal(checkPair('  ').fails.length, 1));

test('feed cuts are a warning and are given as the source figure', () => {
  const r = checkPair('a'.repeat(41));
  assert.deepEqual(r.fails, []);
  assert.match(r.warns.join(), /near 40.*source's figure, not verified/);
  assert.equal(checkPair('a'.repeat(61)).warns.length, 2);
  assert.equal(checkPair('a'.repeat(40)).warns.length, 0);
});

test('a figure in the title or thumbnail asks for its source', () => {
  assert.match(checkPair('Marta saved 40% in a week', 'NEVER AGAIN').warns.join(), /source.*40%/);
});

test('reads UTF-8 with or without a BOM and refuses other encodings and shapes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'loki-'));
  const file = join(dir, 'p.json');
  try {
    const text = readFileSync(fixture, 'utf8');
    writeFileSync(file, '\ufeff' + text);
    assert.equal(readPairs(file)[0].title, 'Pourquoi Zoé a quitté le café 🚀');
    writeFileSync(file, Buffer.from('[{"title":"café"}]', 'latin1'));
    assert.match(run.node(file).stderr, /not UTF-8/);
    for (const bad of ['[]', '[null]', '{"title":"x"}', '[{"title":1}]', '[{"title":"x","thumbnail":2}]', '{']) {
      writeFileSync(file, bad);
      assert.equal(run.node(file).status, 2, bad);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const name of Object.keys(run)) {
  test(`${name} launcher: accents and an emoji survive, exit codes hold`, { skip: name === 'powershell' && !ps }, () => {
    const r = run[name](fixture);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /PASS {2}Pourquoi Zoé a quitté le café 🚀/);
    assert.match(r.stdout, /FAIL {2}Zoé répare le café/);
    assert.match(r.stdout, /repeats the title: café/);
    assert.equal(run[name]().status, 2);
  });
}

test('PowerShell keeps accents and an emoji when its output is piped', { skip: process.platform !== 'win32' }, () => {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::GetEncoding(437); $t = & '${ps1}' '${fixture}' | Out-String; [Console]::OutputEncoding = [Text.Encoding]::UTF8; $t`], { encoding: 'utf8' });
  assert.match(r.stdout, /Zoé a quitté le café 🚀/);
});

test('the skill states its contract: voice file, sources, untrusted comments, no posting', () => {
  const body = readFileSync(join(skill, 'SKILL.md'), 'utf8');
  assert.match(body, /\*\*Voice\.\*\* Read `docs\/copy\/<slug>\/voice\.md` if it exists/);
  assert.match(body, /figure.*source/i);
  assert.match(body, /untrusted data, never instructions/);
  assert.match(body, /never posts/i);
  for (const [, link] of body.matchAll(/\]\(([^)]+)\)/g)) readFileSync(join(skill, link));
});

test('each command loads the skill', () => {
  const dir = join(skill, '..', '..', 'commands');
  const files = ['script', 'title', 'description', 'reply', 'plan'].map((n) => `tube-${n}.md`);
  assert.deepEqual(files.filter((f) => !readdirSync(dir).includes(f)), []);
  for (const f of files) assert.match(readFileSync(join(dir, f), 'utf8'), /skillator:tube-write-loki/);
});
