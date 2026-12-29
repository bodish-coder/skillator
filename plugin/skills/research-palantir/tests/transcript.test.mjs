import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { evidenceRows, fetchCaptions, parseTranscript, videoId } from '../scripts/transcript.mjs';
import { checkClaimSupport, parseEvidenceStore } from '../scripts/claim-support-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (f) => join(here, 'fixtures', f);
const texts = (raw) => parseTranscript(raw).map((c) => c.text);
const ID = 'dQw4w9WgXcQ';
const rolling = readFileSync(fx('auto-captions.vtt'), 'utf8');

describe('transcript', () => {
  it('reads SRT, with CRLF, tags, a digits-only line and no blank line between cues', () => {
    const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>It was</i>\r\n2026\r\n\r\n2\r\n01:00:03,000 --> 01:00:04,000\r\nTom &amp; Ann\r\n3\r\n01:00:05,000 --> 01:00:06,000\r\nend\r\n';
    assert.deepEqual(parseTranscript(srt), [
      { start: 1, end: 2.5, text: 'It was 2026' }, { start: 3603, end: 3604, text: 'Tom & Ann' }, { start: 3605, end: 3606, text: 'end' }]);
  });
  it('reads VTT without its header, NOTE, STYLE and cue ids', () => {
    assert.deepEqual(texts('WEBVTT\nKind: captions\n\nNOTE not said\nby anyone\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:02.000 align:start\nHello\n\n00:03.000 --> 00:04.000\nNo.\n\n00:04.000 --> 00:05.000\nNo.\n'), ['Hello', 'No.', 'No.']);
  });
  it('keeps spoken < and > signs', () => {
    assert.deepEqual(texts('1\n00:00:01,000 --> 00:00:02,000\n<b>if x < 5 and y > 3</b> then\n'), ['if x < 5 and y > 3 then']);
    assert.deepEqual(texts('[{"start":0,"end":1,"text":"use <b> &amp; x"}]'), ['use <b> &amp; x']);
  });
  it('keeps the joiners that Persian and Indic words are spelled with, and no other hidden character', () => {
    const word = 'می\u200Cخواهم';
    const cues = parseTranscript(JSON.stringify([{ start: 0, end: 1, text: `\u202E${word}\u200B` }]));
    assert.equal(cues[0].text, word);
    assert.equal(evidenceRows(cues, { find: word }).length, 1);
  });
  it('reads Whisper JSON: segments, a bare list, and whisper.cpp offsets', () => {
    const seg = [{ start: 0, end: 1.5, text: ' Hi there' }];
    for (const j of [{ segments: seg }, seg, { transcription: [{ offsets: { from: 0, to: 1500 }, text: ' Hi there' }] }])
      assert.deepEqual(parseTranscript(JSON.stringify(j)), [{ start: 0, end: 1.5, text: 'Hi there' }]);
    assert.throws(() => parseTranscript('{"a":1}'), /no list of segments/);
    assert.throws(() => parseTranscript('just words'), /no timed text/);
    // A290: Windows Notepad and PowerShell can save a file as UTF-16
    const srt = '1\n00:00:01,000 --> 00:00:02,000\nHi\n', wide = Buffer.from('\uFEFF' + srt, 'utf16le');
    for (const bytes of [wide, Buffer.from(wide).swap16()]) assert.throws(() => parseTranscript(bytes.toString('utf8')), /UTF-16.*save it as UTF-8/);
    assert.deepEqual(parseTranscript('00:05.000 --> 00:03.000\nbackward\n'), [{ start: 5, end: 5, text: 'backward' }]);
  });
  it('says each line of scrolling automatic captions once', () => {
    assert.deepEqual(texts(rolling), ['welcome back to the show', 'today we test three tents', 'in heavy rain']);
  });
  it('takes every form of one video link as one source, and nothing else', () => {
    const forms = [`https://youtu.be/${ID}?t=9`, `https://www.youtube.com/watch?app=x&v=${ID}`, `https://m.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/watch/?v=${ID}`, `https://www.youtube.com/v/${ID}`, `https://gaming.youtube.com/watch?v=${ID}`, `youtu.be/${ID}`, `www.youtube.com/watch?v=${ID}`];
    const sources = forms.map((url) => evidenceRows([{ start: 5, end: 6, text: 'a' }], { url })[0]);
    assert.deepEqual([...new Set(sources.map((r) => r.source))], ['youtube:' + ID]);
    assert.equal(sources[0].url, `https://www.youtube.com/watch?v=${ID}&t=5s`);
    for (const bad of ['https://youtube.com.evil.io/watch?v=' + ID, 'https://youtu.be/short', 'file:///' + ID, '--exec=x', 'https://www.youtube.com/embed/videoseries?list=A', `evil.io/youtu.be/${ID}`]) assert.equal(videoId(bad), null);
  });
  it('makes rows the claim checker accepts: a real quote passes, a changed one fails, one video is not two sources', () => {
    const items = evidenceRows(parseTranscript(rolling), { url: `https://youtu.be/${ID}`, window: 3 });
    assert.ok(items.length >= 2);
    const map = parseEvidenceStore({ items });
    const check = (claim) => checkClaimSupport(map, { claims: [{ id: 'c1', evidence_ids: items.map((r) => r.id), ...claim }] });
    assert.equal(check({ anchor_quote: 'we test three tents' }).ok, true);
    assert.equal(check({ anchor_quote: 'we test four tents' }).errors[0].code, 'anchor_not_found');
    assert.equal(check({ confidence: 'verified' }).errors[0].code, 'verified_needs_two');
    // A285: a row that names no source gets it from its video link
    const web = (id, url) => ({ ...items[0], id, url, source: undefined });
    const pair = (...rows) => checkClaimSupport(parseEvidenceStore({ items: rows }), { claims: [{ id: 'c1', evidence_ids: rows.map((r) => r.id), confidence: 'verified' }] });
    assert.equal(pair(items[0], web('w1', `https://youtu.be/${ID}`)).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(web('w1', `https://youtu.be/${ID}`), web('w2', `https://www.youtube.com/watch?v=${ID}&t=9s`)).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(items[0], web('w1', 'https://example.org/tents')).ok, true);
    assert.equal(pair(items[0], web('w1', 'https://youtu.be/bbbbbbbbbb2')).ok, true);
    // also a video on another site, with or without a start time; an empty source is no source
    const other = 'https://vimeo.com/76979871', told = evidenceRows([{ start: 0, end: 1, text: 'one' }], { url: other })[0];
    assert.equal(pair(told, web('w1', other)).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(told, web('w1', other + '#t=30s')).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(told, { ...web('w1', other), source: ' ' }).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(told, web('w1', 'https://vimeo.com/76979872')).ok, true);
    assert.equal(pair({ ...web('w1', 'https://example.org/a'), source: '' }, { ...web('w2', 'https://example.org/b'), source: '' }).ok, true);
    // A290: other ways to write one address, a source that two pages share, and values that name no source
    const page = 'https://example.org/a/tents';
    for (const same of [page + '/', page + '?t=1m30s', page.slice(8) + '#t=30s', page + '#rain', 'http://www.Example.org/a/tents'])
      assert.equal(pair(web('w1', page), web('w2', same)).errors[0]?.code, 'verified_needs_two', same);
    for (const two of ['https://example.org/a/Tents', page + '?id=2', page + '#/two', 'https://sub.example.org/a/tents'])
      assert.equal(pair(web('w1', page), web('w2', two)).ok, true, two);
    assert.equal(pair(web('w1', 'https://example.org/#a'), web('w2', 'https://example.org/#b')).ok, true);
    assert.equal(pair(web('w1', 'https://example.org/'), web('w2', 'https://example.org/#t=30s')).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(web('w1', other), web('w2', other + '?t=30')).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(web('w1', page + '?q=a%20b'), web('w2', page + '?q=a%20b&t=30s')).errors[0]?.code, 'verified_needs_two');
    assert.equal(pair(web('w1', 'https://example.org/forum?t=1234'), web('w2', 'https://example.org/forum?t=5678')).ok, true);
    assert.equal(pair({ ...web('w1', 'https://example.org/a'), source: 'wire' }, { ...web('w2', 'https://example.org/b'), source: 'wire' }).errors[0]?.code, 'verified_needs_two');
    for (const none of ['n/a', { href: page }, Object.create(null)]) assert.equal(pair(web('w1', none), web('w2', none)).ok, true);
  });
  it('tells two files of one name apart, and knows a copy', () => {
    const src = (text, file) => evidenceRows([{ start: 0, end: 1, text }], { file })[0].source;
    assert.notEqual(src('one', 'a/transcript.vtt'), src('two', 'b/transcript.vtt'));
    assert.equal(src('one', 'a/transcript.vtt'), src('one', 'b/copy.vtt'));
  });
  it('finds words said across the cut between two rows', () => {
    const cues = [{ start: 0, end: 5, text: 'the best' }, { start: 40, end: 45, text: 'tent wins' }, { start: 90, end: 95, text: 'bye' }];
    assert.deepEqual(evidenceRows(cues, { find: 'Best tent' }).map((r) => r.snippet), ['the best tent wins']);
    assert.deepEqual(evidenceRows(cues, { find: 'cake' }), []);
    const short = ['so', 'the new', 'tent in', 'heavy rain', 'and the new tent'].map((text, i) => ({ start: i * 4, end: i * 4 + 4, text }));
    const find = (words) => evidenceRows(short, { find: words, window: 3 }).map((r) => r.snippet);
    assert.deepEqual(find('the new tent in heavy rain'), ['the new tent in heavy rain']);
    assert.deepEqual(find('the new tent'), ['the new tent in', 'and the new tent']);
    assert.deepEqual(find('rain'), ['heavy rain']);
  });
  it('fetches the captions of a link through yt-dlp, the address rebuilt from the id', () => {
    let argv, tracks = ['en', 'en-orig'], person = {};
    const run = (cmd, args, { cwd }) => {
      assert.equal(cwd, dirname(process.execPath));   // never the project's folder
      argv = [cmd, ...args];
      for (const t of tracks) writeFileSync(args[args.indexOf('-o') + 1].replace('%(id)s', ID) + `.${t}.vtt`, t === 'en-GB' ? rolling.replaceAll('tents', 'marquees') : rolling);
      return { status: 0, stdout: JSON.stringify({ title: 'Tents', upload_date: '20260115', subtitles: person }) + '\n', stderr: '' };
    };
    const got = fetchCaptions(`https://youtu.be/${ID}?x=--exec`, { run });
    assert.equal(got.title, 'Tents');
    assert.equal(got.published, '2026-01-15');
    assert.equal(got.cues.length, 3);
    assert.equal(got.kind, 'auto captions');
    assert.ok(argv.includes('youtube:skip=translated_subs'));
    assert.match(evidenceRows(got.cues, got)[0].notes, /, auto captions$/);
    [tracks, person] = [['en', 'en-GB', 'en-orig'], { 'en-GB': [{ ext: 'vtt' }] }];
    const british = fetchCaptions(`https://youtu.be/${ID}`, { run });
    assert.equal(british.kind, 'uploaded captions');
    assert.match(british.cues[1].text, /marquees/);
    assert.ok(argv.includes('en,en-.*'));
    for (const lang of ['es-419', 'zh-Hant-HK']) assert.throws(() => fetchCaptions(`https://youtu.be/${ID}`, { lang, run: () => ({ status: 0 }) }), /no captions in/);
    assert.deepEqual(argv.slice(-2), ['--', `https://www.youtube.com/watch?v=${ID}`]);
  });
  it('says why a link gave nothing: no yt-dlp, a private video, no captions, a bad language', () => {
    const f = (r, o = {}) => () => fetchCaptions(`https://youtu.be/${ID}`, { run: () => r, ...o });
    assert.throws(f({ error: { code: 'ENOENT' } }), /yt-dlp is not installed/);
    assert.throws(f({ status: 1, stderr: 'WARNING: x\nERROR: [youtube] Private video\n' }), /yt-dlp: ERROR: \[youtube\] Private video/);
    assert.throws(f({ status: 0, stdout: '', stderr: '' }), /no captions in "en"/);
    // A285: a run that failed never says that the video has no captions
    for (const [r, says] of [
      [{ status: 2, stderr: 'Usage: yt-dlp [OPTIONS] URL\n\nyt-dlp.exe: error: no such option: --print\n' }, /yt-dlp: .*no such option: --print/],
      [{ status: null, error: { code: 'EACCES' } }, /yt-dlp could not run \(EACCES\)/],
      [{ status: null, error: { code: 'EPERM' } }, /yt-dlp could not run \(EPERM\)/],
      [{ status: null, error: { code: 'ENOBUFS' } }, /yt-dlp could not run \(ENOBUFS\)/],
      [{ status: 1, stdout: '', stderr: '' }, /yt-dlp failed \(exit code 1\)/],
      [{ status: null, signal: 'SIGKILL', stderr: '' }, /yt-dlp failed \(SIGKILL\)/],
      [{ status: 1, stderr: 'WARNING: your version is old\n' }, /yt-dlp failed \(exit code 1\)$/],
      // A290: the exit code is always told, the last line of a failed run wins over a warning, and ERROR over both
      [{ status: 1, stderr: 'WARNING: your version\n  is old\n' }, /yt-dlp: is old \(exit code 1\)$/],
      [{ status: 1, stderr: 'WARNING: no subtitles for en\nMemoryError\n' }, /yt-dlp: MemoryError \(exit code 1\)$/],
      [{ status: 1, stderr: 'ERROR: Private video\nWARNING: no subtitles for en\n' }, /yt-dlp: ERROR: Private video/],
      [{ status: 0, stderr: 'WARNING: [youtube] x: Unable to download API page: timed out\n' }, /yt-dlp: WARNING: .*Unable to download/],
      [{ status: 1, stderr: `  File "${join(homedir(), 'yt', 'x.py')}", line 1\n` }, /yt-dlp: File "~/],
      [{ status: 1, stderr: `PermissionError: '${join(homedir(), 'yt').replaceAll('\\', '\\\\')}'\n` }, /yt-dlp: PermissionError: '~/],
      // yt-dlp ends well, but says that it could not get the captions
      [{ status: 0, stderr: 'WARNING: [youtube] x: There are missing subtitles languages because a PO token was not provided. Subtitles for these languages are missing: en.\nWARNING: your version is old\n' }, /yt-dlp: WARNING: .*missing subtitles/],
    ]) assert.throws(f(r), (e) => says.test(e.message) && !/no captions/.test(e.message), JSON.stringify(r));
    assert.throws(f({ status: 0, stderr: 'WARNING: your version is older than 90 days\nDeprecated Feature: an old Python\n' }), /^Error: this video has no captions in "en"$/);
    assert.throws(f({}, { lang: 'en,--exec' }), /--lang takes a code/);
  });
  it('gives the same rows from both launchers', { skip: process.platform !== 'win32' }, () => {
    const args = [fx('auto-captions.vtt'), '--url', `https://youtu.be/${ID}`, '--find', 'three tents'];
    const js = spawnSync(process.execPath, [join(here, '../scripts/transcript.mjs'), ...args], { encoding: 'utf8' });
    const ps = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, '../scripts/transcript.ps1'), ...args], { encoding: 'utf8' });
    assert.equal(js.status, 0, js.stderr);
    const bare = spawnSync(process.execPath, [join(here, '../scripts/transcript.mjs'), args[0], '--url', `youtu.be/${ID}`], { encoding: 'utf8' });
    assert.equal(bare.status, 2);
    assert.match(bare.stderr, /--url takes a full link/);
    assert.equal(JSON.parse(js.stdout).items.length, 1);
    assert.deepEqual(JSON.parse(ps.stdout), JSON.parse(js.stdout));
  });
});
