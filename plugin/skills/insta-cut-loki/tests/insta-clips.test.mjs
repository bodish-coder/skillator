import { after, describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clips, parseSpan } from '../scripts/insta-clips.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const talk = join(here, 'fixtures', 'interview.srt');
const script = (ext) => join(here, '..', 'scripts', 'insta-clips.' + ext);
const tmp = mkdtempSync(join(tmpdir(), 'insta-cut-loki-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const viaNode = (...a) => spawnSync(process.execPath, [script('mjs'), ...a], { encoding: 'utf8' });
const viaPs = (...a) => spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script('ps1'), ...a], { encoding: 'utf8' });
const launchers = process.platform === 'win32' ? { node: viaNode, powershell: viaPs } : { node: viaNode };

const cue = (start, end, text = 'A full sentence.') => ({ start, end, text });
const one = (cues, span) => clips(cues, [span]).rows[0];
const minutes = (n) => Array.from({ length: n * 6 }, (_, i) => cue(i * 10, i * 10 + 10, `Sentence ${i}.`));   // equal lines would be read as scrolling captions

for (const [name, run] of Object.entries(launchers)) {
  describe(`through ${name}`, () => {
    it('snaps to whole captions, keeps accents, and gives the same output on two runs', () => {
      const before = readFileSync(talk);
      const a = run(talk, '0:05-0:15', '16.4-24');
      assert.equal(a.status, 0, a.stdout + a.stderr);
      assert.match(a.stdout, /^1\. ok +00:00:04\.200 - 00:00:16\.200 +12\.00 s$/m);
      assert.match(a.stdout, /first: "Zoë opened the café with no money,"/);
      assert.match(a.stdout, /last: +"So we sold crêpes\."/);
      assert.match(a.stdout, /^2\. ok +00:00:16\.400 - 00:00:24\.000 +7\.60 s$/m);
      assert.doesNotMatch(a.stdout, /warning/);
      assert.equal(a.stdout, run(talk, '0:05-0:15', '16.4-24').stdout);
      assert.equal(a.stdout, viaNode(talk, '0:05-0:15', '16.4-24').stdout);
      assert.deepEqual(readFileSync(talk), before);
    });
    it('warns when a span opens or ends inside a sentence', () => {
      const r = run(talk, '10-20', '17-30');
      assert.equal(r.status, 0);
      const [first, second] = r.stdout.split('2. ok');
      assert.match(first, /warning: opens in the middle of a sentence.*"Zoë opened the café with no money,"/);
      assert.doesNotMatch(first, /warning: ends/);
      assert.match(second, /warning: ends in the middle of a sentence.*"and the second one paid the oven\."/);
      assert.doesNotMatch(second, /warning: opens/);
    });
    it('refuses each bad span with its reason, and still prints the good one', () => {
      const long = join(tmp, 'long.json');
      writeFileSync(long, JSON.stringify(minutes(20)));
      const r = run(talk, '14.5-15', '20-10', '30-90', '50-60', '16.4-24');
      assert.equal(r.status, 1);
      assert.match(r.stdout, /1\. refused +14\.5-15: 2\.00 s .*at least 3 s/);
      assert.match(r.stdout, /2\. refused +20-10: .*end is not after the start/);
      assert.match(r.stdout, /3\. refused +30-90: .*past the end of the transcript.*00:00:40\.000/);
      assert.match(r.stdout, /4\. refused +50-60: .*past the end of the transcript/);
      assert.match(r.stdout, /5\. ok/);
      const l = run(long, '0:00-15:10');
      assert.equal(l.status, 1);
      assert.match(l.stdout, /refused +0:00-15:10: 910\.00 s .*at most 15 minutes/);
    });
    it('exit 2 for bad input', () => {
      for (const a of [[talk], [talk, 'soon'], [join(tmp, 'none.srt'), '1-9']]) assert.equal(run(...a).status, 2, a.join(' '));
    });
  });
}

test('the limits are measured on the whole captions, and the limit itself passes', () => {
  assert.equal(one([cue(4.2, 7.2)], '5-6').refused, undefined);
  assert.match(one([cue(4.2, 7.199)], '4.2-7.2').refused, /at least 3 s/);
  assert.equal(one(minutes(20), '0-900').refused, undefined);
  assert.match(one([cue(0, 900.001)], '0-900').refused, /at most 15 minutes/);
});

test('a span with no captions is refused; a last second rounded up is not', () => {
  assert.match(one([cue(0, 5), cue(20, 25)], '8-15').refused, /no captions/);
  assert.equal(one([cue(0, 9.6)], '0:00-0:10').end, 9.6);
});

test('a transcript with no punctuation says once that sentences are not checked', () => {
  const r = clips([cue(0, 5, 'so we went'), cue(5, 10, 'to the shop'), cue(10, 15, 'and back')], ['5-10']);
  assert.equal(r.unpunctuated, true);
  assert.deepEqual(r.rows[0].warnings, []);
});

test('a caption label is not half a sentence', () => {
  const cues = [cue(0, 5, 'It worked.'), cue(5, 6, '[Laughter]'), cue(6, 12, 'Then it broke.'), cue(12, 14, '[Applause] (cheers)')];
  assert.deepEqual(one(cues, '6-14').warnings, []);
});

test('A290: an edge that falls inside an overlapping caption is a warning', () => {
  const cues = [cue(0, 5), cue(4, 9, 'Over the end.'), cue(9, 12)];
  assert.match(one(cues, '0-3.5').warnings.join(), /cuts through a caption.*"Over the end\."/);
  assert.deepEqual(one(cues, '0-8').warnings, []);
  assert.match(one([cue(0, 5, 'Before.'), cue(4, 9)], '6-9').warnings.join(), /"Before\."/);
});

test('cues in any order give the same span', () => {
  const cues = [cue(8, 12, 'Three.'), cue(0, 4, 'One.'), cue(4, 8, 'Two.')];
  const r = one(cues, '1-11');
  assert.deepEqual([r.start, r.end, r.first, r.last, r.warnings], [0, 12, 'One.', 'Three.', []]);
});

test('times: seconds, m:ss, h:mm:ss, SRT commas; nothing else', () => {
  assert.deepEqual(parseSpan('75:30-1:16:00,5'), { start: 4530, end: 4560.5 });
  for (const bad of ['', '5', '1:75-2:00', '1:60:00-2:00:00', '1-2-3', 'a-b', '1e3-2e3']) assert.throws(() => parseSpan(bad), /not a span/, bad);
});

test('the skill folder can be reached through a link', () => {
  const link = join(tmp, 'skills');
  symlinkSync(join(here, '..', '..'), link, 'junction');
  const r = spawnSync(process.execPath, [join(link, 'insta-cut-loki', 'scripts', 'insta-clips.mjs'), talk, '4.2-16.2'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^1\. ok/);
});

test('PowerShell keeps accents when its output is piped', { skip: process.platform !== 'win32' }, () => {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::GetEncoding(437); $t = & '${script('ps1')}' '${talk}' 4.2-16.2 | Out-String; [Console]::OutputEncoding = [Text.Encoding]::UTF8; $t`], { encoding: 'utf8' });
  assert.match(r.stdout, /Zoë opened the café[^]*crêpes/);
});
