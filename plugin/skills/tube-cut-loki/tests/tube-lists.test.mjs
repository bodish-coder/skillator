import { describe, it, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chapterProblems, cutList, draftChapters, parseChapters, parseRetention, retention } from '../scripts/tube-lists.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const talk = join(here, 'fixtures', 'talk.srt');
const csv = join(here, 'fixtures', 'retention-percent.csv');
const script = (ext) => join(here, '..', 'scripts', 'tube-lists.' + ext);
const tmp = mkdtempSync(join(tmpdir(), 'tube-cut-loki-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const file = (name, text) => { const p = join(tmp, name); writeFileSync(p, text); return p; };

const viaNode = (...a) => spawnSync(process.execPath, [script('mjs'), ...a], { encoding: 'utf8' });
const viaPs = (...a) => spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script('ps1'), ...a], { encoding: 'utf8' });
const launchers = process.platform === 'win32' ? { node: viaNode, powershell: viaPs } : { node: viaNode };

const cue = (start, end, text) => ({ start, end, text });
const row = (text, r = cutList([cue(0, 2, 'We start here now'), cue(2, 3, text), cue(3, 5, 'Then we go on')])) =>
  r.rows.map((x) => `${x.mark} ${x.kind}`).join();

for (const [name, run] of Object.entries(launchers)) {
  describe(`through ${name}`, () => {
    it('gives the same cut list on two runs, and leaves the transcript as it was', () => {
      const before = readFileSync(talk);
      const a = run('cuts', talk), b = run('cuts', talk);
      assert.equal(a.status, 0, a.stderr);
      assert.equal(a.stdout, b.stdout);
      assert.equal(a.stdout, viaNode('cuts', talk).stdout);
      assert.match(a.stdout, /cut +filler .*Um, uh\./);
      assert.match(a.stdout, /cut +restart .*So the first tent/);
      assert.match(a.stdout, /cut +silence/);
      assert.match(a.stdout, /check +one word .*Right\./);
      assert.doesNotMatch(a.stdout, /cut .*Right\./);
      assert.deepEqual(readFileSync(talk), before);
    });
    it('drafts valid chapters, the same on two runs', () => {
      const a = run('chapters', talk, '--count', '3');
      assert.equal(a.status, 0, a.stdout + a.stderr);
      assert.match(a.stdout, /^00:00 /m);
      assert.equal(a.stdout, run('chapters', talk, '--count', '3').stdout);
    });
    it('rejects a bad chapter list with the reason', () => {
      for (const [text, why] of [
        ['00:00 A\n00:20 B\n', /has 2 chapters.*at least 3/],
        ['00:05 A\n00:20 B\n00:40 C\n', /starts at 00:05.*00:00/],
        ['00:00 A\n00:20 B\n00:29 C\n', /00:20 is 9 s.*at least 10/],
      ]) {
        const r = run('chapters', '--check', file('list.txt', text), '--duration', '60');
        assert.equal(r.status, 1, text);
        assert.match(r.stdout, why);
      }
      assert.equal(run('chapters', '--check', file('ok.txt', '00:00 A\n00:20 B\n00:40 C\n'), '--duration', '60').status, 0);
    });
    it('prints the words at each drop of a percent axis, the length taken from the transcript', () => {
      const r = run('retention', csv, '--transcript', talk);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /00:50.*transcript/);
      assert.match(r.stdout, /-18\.0 .*00:20-00:25.*stove boils/);
      assert.match(r.stdout, /-13\.0 .*00:35-00:40.*backpack strap/);
    });
    it('says what is wrong with an input, exit 2', () => {
      for (const a of [['cuts'], ['nope', talk], ['cuts', join(tmp, 'missing.srt')], ['cuts', talk, '--floor', 'x'], ['retention', talk], ['retention', csv, '--duration', '-4']]) {
        const r = run(...a);
        assert.equal(r.status, 2, a.join(' '));
        assert.match(r.stderr, /tube: |usage:/);
        assert.doesNotMatch(r.stderr, /\n\s+at /);
      }
    });
  });
}

describe('cut list', () => {
  it('never cuts a possible answer', () => {
    for (const t of ['Right.', 'Okay.', 'Yes.', 'No.', 'So.', 'Um, right.', 'Uh-huh.', 'Yeah, okay.']) assert.equal(row(t), 'check one word', t);
    for (const t of ['Um.', 'Uh... er', 'You know, um', 'So, basically,']) assert.equal(row(t), 'cut filler', t);
    for (const t of ['Tents.', 'No, never.', '2026', '[Music]']) assert.equal(row(t), '', t);
  });
  it('cuts a broken-off take, across a filler; a take with other words is a check', () => {
    const r = cutList([cue(0, 2, 'The best way to'), cue(2, 3, 'um'), cue(3, 6, 'The best way to pack is flat')]);
    assert.deepEqual(r.rows.map((x) => [x.mark, x.kind, x.start]), [['cut', 'restart', 0], ['cut', 'filler', 2]]);
    const other = cutList([cue(0, 2, 'We sold the first tent on Monday'), cue(2, 4, 'We sold the first tent on Friday')]);
    assert.equal(other.rows[0].mark, 'check');
    // A290: the same words a minute later can be meant
    const mark = (wait) => cutList([cue(0, 2, 'The best way to'), cue(2 + wait, 6 + wait, 'The best way to pack is flat')]).rows.find((x) => x.kind === 'restart').mark;
    assert.deepEqual([mark(10), mark(11), mark(60)], ['cut', 'check', 'check']);
  });
  it('trims silence from the middle and does not count overlaps twice', () => {
    const r = cutList([cue(0, 1, 'One two'), cue(3, 4, 'Three four')], 0.5);
    assert.deepEqual(r.rows.map((x) => [x.start, x.end]), [[1.25, 2.75]]);
    assert.equal(r.removed, 1.5);
    assert.deepEqual(cutList([cue(0, 9, 'A long line'), cue(1, 2, 'um'), cue(9, 10, 'The end')]).rows.map((x) => x.mark), ['check']);
  });
  it('says when the captions hold no gaps', () => {
    assert.equal(cutList([cue(0, 2, 'One two'), cue(2.01, 4, 'Three')]).noGaps, true);
    assert.equal(cutList([cue(0, 2, 'One two'), cue(2.2, 4, 'Three')]).noGaps, false);
  });
});

describe('chapters', () => {
  it('breaks a tie between topic words by which was said first', () => {
    const cues = Array.from({ length: 8 }, (_, i) => cue(i * 10, i * 10 + 9, 'zebra apple mango'));
    assert.ok(draftChapters(cues, 4).every((c) => c.title === 'Zebra Apple Mango'));
  });
  it('checks order, times that are no time, an empty list and the last chapter', () => {
    assert.match(chapterProblems(parseChapters('00:00 A\n00:40 B\n00:20 C')).join(), /00:20.*after 00:40/);
    assert.match(chapterProblems(parseChapters('00:00 A\n00:75 B\n02:00 C')).join(), /"00:75" is not a time/);
    assert.match(chapterProblems(parseChapters('no times here')).join(), /has 0 chapters/);
    assert.match(chapterProblems(parseChapters('00:00 A\n00:20 B\n00:40 C'), 45).join(), /00:40 is 5 s/);
    assert.deepEqual(chapterProblems(parseChapters('About this video\n\n0:00 A\n- 0:10 B\n1:00:00 C'), 3700), []);
    assert.deepEqual(parseChapters('1. 00:00 A\n2) 0:20 B\n 10. (1:00:00) C').map((c) => [c.start, c.title]), [[0, 'A'], [20, 'B'], [3600, 'C']]);
  });
  it('a video too short for three chapters is rejected', () => {
    assert.match(chapterProblems(draftChapters([cue(0, 5, 'One two'), cue(6, 12, 'Three')], 7), 12).join(), /at least 3/);
  });
});

describe('retention', () => {
  const plain = (xs, head = 'position,retention') => head + '\n' + xs.map((x, i) => `${x},${100 - i * 3}`).join('\n');
  const upTo = (n, step) => Array.from({ length: Math.floor(n / step) + 1 }, (_, i) => i * step);
  it('does not read a short video on a seconds axis as percent', () => {
    assert.equal(retention(parseRetention(plain(upTo(60, 5)))).axis, 'seconds');
    assert.equal(retention(parseRetention(plain(upTo(100, 10), 'Time (seconds),Retention (%)'))).axis, 'seconds');
    assert.equal(retention(parseRetention(plain(upTo(100, 10))), { duration: 100 }).axis, 'seconds');
    assert.equal(retention(parseRetention(plain(upTo(100, 10))), { duration: 600 }).axis, 'percent');
    assert.throws(() => retention(parseRetention(plain(upTo(100, 10)))), /--axis/);
    assert.equal(retention(parseRetention(plain(upTo(100, 10))), { axis: 'percent' }).axis, 'percent');
  });
  it('a percent axis with no length prints positions, no times', () => {
    const r = retention(parseRetention(readFileSync(csv, 'utf8')));
    assert.equal(r.duration, undefined);
    assert.equal(r.drops[0].from, 40);
    assert.match(viaNode('retention', csv).stdout, /40%-50%[\s\S]*--duration/);
  });
  it('takes --duration before the file', () => {
    assert.match(viaNode('retention', '--duration', '600', csv).stdout, /04:00-05:00/);
  });
  it('reads quoted cells, a decimal comma, a time column and another column order', () => {
    const p = parseRetention('Date;Absolute audience retention (%);Video position (%)\n' + upTo(100, 10).map((x) => `2026-12-01;"${90 - x / 10},5";${x}`).join('\n'));
    assert.deepEqual(p.points[1], { x: 10, y: 89.5 });
    const t = parseRetention('Time,Retention\n' + upTo(80, 10).map((x) => `0:${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')},50`).join('\n'));
    assert.equal(retention(t).axis, 'seconds');
    assert.equal(t.points.at(-1).x, 80);
  });
});

test('silence before the first words is listed, and does not hide a file without gaps', () => {
  const cues = [{ start: 8, end: 10, text: 'hello my friends' }, { start: 10, end: 12, text: 'this is the tent' }];
  const got = cutList(cues);
  assert.deepEqual(got.rows.map((r) => [r.kind, r.start]), [['silence', 0.225]]);
  assert.equal(got.noGaps, true);
});

test('retention columns: an unnamed index, a text column about the audience, and shares of 1', () => {
  const file = (head, row) => [head, ...Array.from({ length: 11 }, (_, i) => row(i * 10, 100 - i * 5, i))].join('\n');
  const want = Array.from({ length: 11 }, (_, i) => ({ x: i * 10, y: 100 - i * 5 }));
  const near = (csv) => parseRetention(csv).points.map((p) => ({ x: p.x, y: Math.round(p.y) }));
  assert.deepEqual(near(file(',Video position (%),Audience retention (%)', (x, y, i) => `${i},${x},${y}`)), want);
  assert.deepEqual(near(file('Video position (%),Audience type,Retention (%)', (x, y) => `${x},New viewers,${y}`)), want);
  assert.deepEqual(near(file('Video position (%),Absolute audience retention', (x, y) => `${x},${y / 100}`)), want);
});

test('the relative retention column, which compares with other videos, is not taken', () => {
  const rows = Array.from({ length: 11 }, (_, i) => `${i * 10},0.5,${100 - i * 5}`);
  const got = parseRetention(['Video position (%),Relative audience retention (%),Audience watch ratio (%)', ...rows].join('\n'));
  assert.equal(got.column, 'Audience watch ratio (%)');
  assert.equal(got.points.at(-1).y, 50);
});

test('it runs through a linked skill folder, and PowerShell keeps accents', { skip: process.platform !== 'win32' }, () => {
  const link = join(tmp, 'skills');
  symlinkSync(join(here, '..', '..'), link, 'junction');
  const srt = file('accents.srt', '1\n00:00:01,000 --> 00:00:02,000\nEuh, déjà vu – ñandú\n\n2\n00:00:02,000 --> 00:00:03,000\nRight.\n\n3\n00:00:03,000 --> 00:00:04,000\nEuh, déjà vu – ñandú encore\n');
  const js = spawnSync(process.execPath, [join(link, 'tube-cut-loki/scripts/tube-lists.mjs'), 'cuts', srt], { encoding: 'utf8' });
  assert.match(js.stdout, /déjà vu – ñandú/);
  const piped = spawnSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::GetEncoding(437); $t = & '${script('ps1')}' cuts '${srt}' | Out-String; [Console]::OutputEncoding = [Text.Encoding]::UTF8; $t`], { encoding: 'utf8' });
  assert.match(piped.stdout, /déjà vu – ñandú/);
});

test('a decimal comma keeps its value in a semicolon file, whatever its digits', () => {
  const rows = Array.from({ length: 11 }, (_, i) => `${i * 10};${100 - i * 5},125`);
  assert.equal(parseRetention(['Video position (%);Audience retention (%)', ...rows].join('\n')).points[3].y, 85.125);
  const shares = Array.from({ length: 11 }, (_, i) => `${i * 10};0,${900 - i * 40}`);
  assert.equal(Math.round(parseRetention(['Video position (%);Audience retention', ...shares].join('\n')).points[1].y), 86);
});

test('two audience groups in one file are refused, not mixed into false drops', () => {
  const rows = Array.from({ length: 11 }, (_, i) => `${i * 10},New,50\n${i * 10},Returning,90`);
  assert.throws(() => parseRetention(['Video position (%),Audience type,Retention (%)', ...rows].join('\n')), /one audience group/);
});
