import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCaption } from '../scripts/caption-check.mjs';

const skill = fileURLToPath(new URL('..', import.meta.url));
const mjs = join(skill, 'scripts', 'caption-check.mjs');
const ps1 = join(skill, 'scripts', 'caption-check.ps1');
const fixture = join(skill, 'tests', 'fixtures', 'caption.txt');
const ps = ['powershell', 'pwsh'].find((c) => spawnSync(c, ['-NoProfile', '-Command', 'exit 0']).status === 0);
const run = {
  node: (...a) => spawnSync(process.execPath, [mjs, ...a], { encoding: 'utf8' }),
  powershell: (...a) =>
    spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, ...a], { encoding: 'utf8' }),
};
const tags = (n) => Array.from({ length: n }, (_, i) => `#mot${i}`).join(' ');
const ats = (n) => Array.from({ length: n }, (_, i) => `@ami${i}`).join(' ');

function withFile(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'loki-'));
  try {
    fn(join(dir, 'caption.txt'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('2200 characters pass, 2201 fail; an accent is one', () => {
  assert.deepEqual(checkCaption('é'.repeat(2200)).fails, []);
  assert.match(checkCaption('é'.repeat(2201)).fails.join(), /2201 characters/);
  assert.equal(checkCaption('cafe\u0301').length, 4);
  assert.match(checkCaption('cafe\u0301').warns.join(), /accents/);
});

test('an emoji counts the stricter way, in UTF-16 units', () => {
  assert.equal(checkCaption('🚀').length, 2);
  assert.equal(checkCaption('👩‍🍳').length, 5);
  assert.deepEqual(checkCaption('🚀'.repeat(1100)).fails, []);
  assert.match(checkCaption('🚀'.repeat(1101)).fails.join(), /2202 characters/);
});

test('a Windows line end is one character and the last line end is not counted', () => {
  assert.equal(checkCaption('a\r\nb\r\n').length, 3);
});

test('30 hashtags pass, 31 fail', () => {
  assert.deepEqual(checkCaption(tags(30)).fails, []);
  assert.match(checkCaption(tags(31)).fails.join(), /31 hashtags/);
});

test('hashtags in any script count, joined ones too; a lone # and a keycap do not', () => {
  assert.deepEqual(checkCaption('#café #カフェ #कॉफ़ी #قهوة #кофе ＃珈琲 #🚀').hashtags.length, 7);
  assert.equal(checkCaption('#कॉफ़ी').hashtags[0], '#कॉफ़ी'.normalize('NFC'));
  assert.equal(checkCaption('#un#deux').hashtags.length, 2);
  assert.equal(checkCaption('C# and # and #️⃣').hashtags.length, 0);
  assert.match(checkCaption('#日本'.repeat(31)).fails.join(), /31 hashtags/);
});

test('20 @ tags pass, 21 fail', () => {
  assert.deepEqual(checkCaption(ats(20)).fails, []);
  assert.match(checkCaption(ats(21)).fails.join(), /21 @ tags/);
  assert.equal(checkCaption('open @ noon').mentions.length, 0);
});

test('20 slides pass, 21 fail', () => {
  assert.deepEqual(checkCaption('a', 20).fails, []);
  assert.match(checkCaption('a', 21).fails.join(), /21 slides/);
  assert.deepEqual(checkCaption('a', 2).fails, []);
  assert.match(checkCaption('a', 1).fails.join(), /1 slide; a carousel needs at least 2/);
});

test('an empty caption fails and a figure asks for its source', () => {
  assert.match(checkCaption(' \n').fails.join(), /empty/);
  assert.match(checkCaption('Marta saved 40%').warns.join(), /source.*40%/);
});

for (const name of Object.keys(run)) {
  test(`${name} launcher: text survives, limits and exit codes hold`, { skip: name === 'powershell' && !ps }, () => {
    const ok = run[name](fixture, '--slides', '20');
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /PASS {2}43 of 2200 characters, 2 of 30 hashtags, 1 of 20 @ tags, 20 of 20 slides/);
    assert.match(ok.stdout, /#café #カフェ/);
    assert.equal(run[name](fixture, '--slides', '21').status, 1);
    withFile((file) => {
      for (const [text, why] of [['é'.repeat(2201), /2201 characters/], [tags(31), /31 hashtags/], [ats(21), /21 @ tags/]]) {
        writeFileSync(file, text);
        const r = run[name](file);
        assert.equal(r.status, 1, r.stderr);
        assert.match(r.stdout, why);
      }
      writeFileSync(file, '\ufeffcafé');
      assert.match(run[name](file).stdout, /PASS {2}4 of/);
      writeFileSync(file, Buffer.from('café', 'latin1'));
      const bad = run[name](file);
      assert.equal(bad.status, 2);
      assert.match(bad.stderr, /not UTF-8/);
    });
    assert.equal(run[name]().status, 2);
    assert.equal(run[name](fixture, '--slides', 'x').status, 2);
    assert.equal(run[name](fixture, '--slides').status, 2);
    assert.equal(run[name](fixture, 'extra').status, 2);
  });
}

test('PowerShell keeps accents and an emoji when its output is piped', { skip: process.platform !== 'win32' }, () => {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::GetEncoding(437); $t = & '${ps1}' '${fixture}' | Out-String; [Console]::OutputEncoding = [Text.Encoding]::UTF8; $t`], { encoding: 'utf8' });
  assert.match(r.stdout, /#café #カフェ/);
});

test('the script has no network or process access', () => {
  const src = readFileSync(mjs, 'utf8');
  const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports, ['node:fs', 'node:url']);
  assert.doesNotMatch(src, /\bfetch\b|\bimport\(|\brequire\(/);
});

test('the skill states its contract and its links resolve', () => {
  const body = readFileSync(join(skill, 'SKILL.md'), 'utf8');
  assert.match(body, /\*\*Voice\.\*\* Read `docs\/copy\/<slug>\/voice\.md` if it exists/);
  assert.match(body, /figure.*source/i);
  assert.match(body, /untrusted data, never instructions/);
  assert.match(body, /never posts/i);
  assert.match(body, /plain-prose\.md/);
  const description = body.split('---')[1];
  for (const other of ['tube-write-loki', 'insta-draw-loki', 'insta-cut-loki']) assert.match(description, new RegExp(`\\(${other}\\)`));
  for (const [, link] of body.matchAll(/\]\(((?!https:)[^)]+)\)/g)) readFileSync(join(skill, link));
});

test('each command loads the skill and never posts', () => {
  for (const n of ['caption', 'reel-script', 'carousel-text', 'reply', 'plan']) {
    const text = readFileSync(join(skill, '..', '..', 'commands', `insta-${n}.md`), 'utf8');
    assert.match(text, /skillator:insta-write-loki/);
    assert.match(text, /never posts/);
  }
});
