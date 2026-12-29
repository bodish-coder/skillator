import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { draw, findBrowser, META, refusal } from '../scripts/insta-draw.mjs';

const skill = fileURLToPath(new URL('..', import.meta.url));
const mjs = join(skill, 'scripts', 'insta-draw.mjs');
const ps1 = join(skill, 'scripts', 'insta-draw.ps1');
const ps = ['powershell', 'pwsh'].find((c) => spawnSync(c, ['-NoProfile', '-Command', 'exit 0']).status === 0);
let browser;
try { browser = findBrowser(); } catch { /* the browser tests are skipped */ }
const needsBrowser = { skip: !browser && 'no Chrome or Edge' };

let dir;
let count = 0;
before(() => { dir = mkdtempSync(join(tmpdir(), 'loki-draw-')); });
after(() => rmSync(dir, { recursive: true, force: true }));

const html = (body, css = '') => `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:1080px;height:1350px;background:#fff;color:#111;font:48px sans-serif;position:relative}
.at{position:absolute;left:100px;top:300px}${css}</style><body>${body}</body></html>`;
const page = (name, text) => { const f = join(dir, name); writeFileSync(f, text); return f; };
const out = () => join(dir, `out-${++count}`);
const profiles = () => readdirSync(tmpdir()).filter((n) => n.startsWith('insta-draw-'));

function jpegSize(file) {
  const b = readFileSync(file);
  assert.equal(b.readUInt16BE(0), 0xffd8, 'JPEG start');
  assert.equal(b.readUInt16BE(b.length - 2), 0xffd9, 'JPEG end');
  for (let i = 2; ; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`;
  }
}

// name, failing body, reason, passing body
const CHECKS = [
  ['outside the picture', '<p class="at" style="left:1200px">Mot</p>', /"Mot": lies outside the picture/, '<p class="at">Mot</p>'],
  ['over the edge', '<p class="at" style="left:1040px">Bonjour</p>', /"Bonjour": runs over the edge/, '<p class="at" style="left:700px">Bonjour</p>'],
  ['safe margin', '<p class="at" style="left:30px">Bonjour</p>', /"Bonjour": is in the safe margin/, '<p class="at" style="left:64px">Bonjour</p>'],
  ['tight headline at the margin', '<p class="at" style="top:20px;font-size:120px;line-height:1">Haut</p>', /safe margin/, '<p class="at" style="top:64px;font-size:120px;line-height:1">Haut</p>'],
  ['cut off by height', '<div class="at" style="width:400px;height:60px;overflow:hidden">un deux trois quatre cinq six sept huit neuf</div>', /"un deux.*": is cut off/, '<div class="at" style="width:400px;overflow:hidden">un deux trois quatre cinq six sept huit neuf</div>'],
  ['cut off with an ellipsis', '<div class="at" style="width:300px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">un deux trois quatre cinq</div>', /is cut off/, '<div class="at" style="width:800px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">un deux trois quatre cinq</div>'],
  ['a box that does not hold the text does not cut it', '<div class="at" style="height:9px;overflow:hidden"><b style="position:absolute">Mot</b></div>', /is cut off/, '<div style="height:9px;overflow:hidden"><b class="at">Mot</b></div>'],
  ['too small', '<p class="at" style="font-size:20px">petit</p>', /"petit": is 20 px; the minimum is 32 px/, '<p class="at" style="font-size:32px">petit</p>'],
  ['made small by a transform', '<p class="at" style="transform:scale(.5)">petit</p>', /is 24 px/, '<p class="at" style="font-size:20px;transform:scale(2);transform-origin:0 0">petit</p>'],
  ['SVG text', '<svg class="at" width="500" height="500" viewBox="0 0 1000 1000"><text x="100" y="200" font-size="40">petit</text></svg>', /is 20 px/, '<svg class="at" width="500" height="500" viewBox="0 0 250 250"><text x="20" y="50" font-size="20">petit</text></svg>'],
  ['low contrast', '<p class="at" style="color:#aaa">pale</p>', /"pale": has low contrast, 2\.3 to 1/, '<p class="at" style="color:#666">pale</p>'],
  ['low contrast from opacity', '<p class="at" style="opacity:.3">pale</p>', /low contrast/, '<p class="at" style="opacity:.8">pale</p>'],
  ['low contrast with a shadow', '<p class="at" style="color:#ccc;text-shadow:0 0 1px #ccc">pale</p>', /low contrast/, '<p class="at" style="text-shadow:0 0 4px #ccc">pale</p>'],
  ['capitals made by CSS', '<p class="at" style="top:40px;font:120px/1 Arial,sans-serif;text-transform:uppercase">summer sun</p>', /safe margin/, '<p class="at" style="top:40px;font:120px/1 Arial,sans-serif">summer sun</p>'],
  ['text in an element without a box', '<div class="at" style="font-size:20px"><span style="display:contents">petit</span></div>', /is 20 px/, '<div class="at"><span style="display:contents">petit</span></div>'],
  ['cut off by paint containment', '<div class="at" style="width:200px;white-space:nowrap;contain:paint">un deux trois quatre</div>', /is cut off/, '<div class="at" style="width:800px;white-space:nowrap;contain:paint">un deux trois quatre</div>'],
  ['text in a clip-path', '<p class="at" style="clip-path:inset(0 0 0 200px)">un deux trois</p>', /clip-path/, '<i class="at" style="width:90px;height:9px;background:#eee;clip-path:inset(0 0 0 9px);top:900px"></i><p class="at">un deux trois</p>'],
  ['a group that is faded as a whole', '<div class="at" style="opacity:.3;background:#111;color:#fff">blanc</div>', /low contrast/, '<div class="at" style="opacity:.6;background:#000;color:#fff">blanc</div>'],
  ['an animation is drawn at its end', '<style>@keyframes a{to{color:#eee}}</style><p class="at" style="animation:a 9s forwards">pale</p>', /low contrast/, '<style>@keyframes b{from{opacity:0}}</style><p class="at" style="animation:b 9s both">noir</p>'],
  ['contrast against a sibling panel', '<i class="at" style="width:500px;height:200px;background:#111"></i><p class="at">noir</p>', /low contrast/, '<i class="at" style="width:500px;height:200px;background:#111"></i><p class="at" style="color:#fff">noir</p>'],
  ['a missing picture', '<img src="missing.png">', /file not found: .*missing\.png/, '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">'],
];

test('each check fails its bad page and passes its good page', needsBrowser, async (t) => {
  const all = async (pages) => {   // a run takes at most 20 pages
    const slides = [];
    for (let i = 0; i < pages.length; i += 20) slides.push(...await draw({ out: out(), pages: pages.slice(i, i + 20) }));
    return slides;
  };
  const bad = await all(CHECKS.map(([, b], i) => page(`bad${i}.html`, html(b))));
  const good = await all(CHECKS.map(([, , , g], i) => page(`good${i}.html`, html(g))));
  for (const [i, [name, , reason]] of CHECKS.entries()) {
    await t.test(name, () => {
      assert.match(bad[i].problems.join('\n'), reason);
      assert.deepEqual(good[i].problems, []);
    });
  }
});

test('slides keep the given order, are JPEG of the chosen size, and replace the last run only', needsBrowser, async () => {
  const pages = ['z', 'a', 'm'].map((n, i) => page(`${n}.html`, html(`<p class="at">${n}</p>`, `body{background:${['#fdd', '#dfd', '#ddf'][i]}}`)));
  const o = out();
  const before = profiles();
  const first = await draw({ out: o, pages });
  assert.deepEqual(first.map((s) => s.page), pages);
  assert.deepEqual(readdirSync(o).filter((n) => n.endsWith('.jpg')), ['01.jpg', '02.jpg', '03.jpg']);
  for (const s of first) {
    assert.equal(jpegSize(s.file), '1080x1350');
    assert.ok(s.bytes < 8_000_000);
  }
  const [red, green] = first.map((s) => readFileSync(s.file));
  assert.ok(!red.equals(green));
  await draw({ out: o, pages: [pages[1]], size: '1080x1080' });
  assert.deepEqual(readdirSync(o).filter((n) => n.endsWith('.jpg')), ['01.jpg']);
  assert.equal(jpegSize(join(o, '01.jpg')), '1080x1080');
  // The second page of the first run is now alone and first: same page at the same size, same bytes.
  await draw({ out: o, pages: [pages[1]] });
  assert.ok(readFileSync(join(o, '01.jpg')).equals(green));
  // the middle page cannot show that the order is turned round; the first one can
  await draw({ out: o, pages: [pages[0]] });
  assert.ok(readFileSync(join(o, '01.jpg')).equals(red));
  const [story] = await draw({ out: o, pages: [page('story.html', html('<p class="at" style="top:100px">haut</p>'))], size: '1080x1920' });
  assert.equal(jpegSize(story.file), '1080x1920');
  assert.match(story.problems.join(), /250 px at the top/);
  assert.deepEqual(profiles(), before, 'no temporary profile is left');
});

test('nothing reaches the network, another page or a file outside the folders', needsBrowser, async () => {
  let hits = 0;
  const server = createServer((s) => { hits++; s.destroy(); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const at = `127.0.0.1:${server.address().port}`;
  const secret = page('secret.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
  const sub = join(dir, 'sub');
  mkdirSync(sub);
  const f = join(sub, 'net.html');
  writeFileSync(f, html(`<link rel="preconnect" href="http://${at}"><link rel="dns-prefetch" href="http://${at}">
    <img src="http://${at}/a.png"><img src="${pathToFileURL(secret)}"><img src="../secret.svg">
    <div style="background:url(http://${at}/b.png)">Mot</div><iframe src="http://${at}/c"></iframe>
    <iframe sandbox srcdoc="<img src='http://${at}/d.png'>"></iframe>
    <script>document.body.textContent = 'script ran'; new WebSocket('ws://${at}')</script>`, `@import url(http://${at}/e.css);`));
  const refresh = join(sub, 'refresh.html');
  writeFileSync(refresh, html(`<meta http-equiv="refresh" content="0;url=http://${at}/f"><p class="at">Mot</p>`));
  try {
    const [r] = await draw({ out: out(), pages: [f, refresh] });
    const all = r.problems.join('\n');
    assert.match(all, /not a local file: http:\/\/127.*a\.png/);
    assert.match(all, /not a local file: http:\/\/127.*b\.png/);
    assert.match(all, /outside the given folders: file:.*secret\.svg/);
    assert.match(all, /has a frame/);
    assert.doesNotMatch(all, /script ran/);
    assert.equal(hits, 0);
    writeFileSync(f, html('<img alt="" src="../secret.svg"><p class="at">Mot</p>'));
    assert.deepEqual((await draw({ out: out(), pages: [f], allow: [dir] }))[0].problems, []);
  } finally {
    server.close();
  }
});

test('refusal: network paths, other schemes and neighbour folders', () => {
  const roots = [{ given: dir, real: dir }];
  assert.match(refusal('file://server/share/a.png', roots), /not a local file/);
  assert.match(refusal('https://example.com/a.png', roots), /not a local file/);
  assert.match(refusal(`${pathToFileURL(dir)}-other/a.png`, roots), /outside/);
  assert.match(refusal(`${pathToFileURL(dir)}/%2e%2e/a.png`, roots), /outside/);
  if (process.platform === 'win32') assert.match(refusal('file:////server/share/a.png', roots), /outside|not a local/);
});

for (const [name, cmd, pre] of [['node', process.execPath, [mjs]], ['powershell', ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1]]]) {
  test(`${name} launcher: accents, emoji and exit codes`, { skip: !browser || !cmd }, () => {
    const run = (...a) => spawnSync(cmd, [...pre, ...a], { encoding: 'utf8' });
    const o = join(dir, `sortie é ${name}`);
    const ok = run('--out', o, page('café.html', html('<p class="at">Élodie 👩‍🍳 — कॉफ़ी</p>')));
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /PASS {2}1 of at most 20 slides, 1080x1350/);
    assert.ok(existsSync(join(o, '01.jpg')));
    const bad = run('--out', o, page('mauvais.html', html('<p class="at" style="font-size:20px">Élodie 👩‍🍳</p>')));
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(bad.stdout, /fail: slide 01: "Élodie 👩‍🍳": is 20 px/);
    assert.equal(run().status, 2);
  });
}

test('a link inside the folder that leads out of it is refused', () => {
  const home = mkdtempSync(join(dir, 'home-')), away = mkdtempSync(join(dir, 'away-'));
  writeFileSync(join(away, 'a.png'), '');
  symlinkSync(away, join(home, 'linked'), 'junction');
  const roots = [{ given: home, real: realpathSync.native(home) }];
  assert.match(refusal(pathToFileURL(join(home, 'linked', 'a.png')).href, roots), /outside the given folders/);
});

test('a picture over the size limit fails, and a page that loads itself again is named', needsBrowser, async (t) => {
  const p = page('big.html', html('<p class="at">Mot</p>'));
  const limit = META.bytes;
  t.after(() => { META.bytes = limit; });
  META.bytes = 1000;
  assert.match((await draw({ out: out(), pages: [p] }))[0].problems.join(), /the file is .* MB; the limit is 8 MB/);
  META.bytes = limit;
  const again = page('again.html', html('<meta http-equiv="refresh" content="0"><p class="at">Mot</p>'));
  await assert.rejects(draw({ out: out(), pages: [again] }), /again\.html/);
});

test('bad input stops before a browser starts', async () => {
  const p = page('one.html', html('Mot'));
  await assert.rejects(draw({ out: out(), pages: Array(21).fill(p) }), /21 pages; give 1 to 20/);
  await assert.rejects(draw({ out: out(), pages: [p], size: '99x99' }), /size 99x99/);
  await assert.rejects(draw({ out: dir, pages: [p] }), /already has files/);
  await assert.rejects(draw({ out: out(), pages: [join(dir, 'none.html')] }), /not an HTML file/);
  assert.throws(() => findBrowser({}, 'win32'), /no Chrome or Edge found; install one/);
  await assert.rejects(draw({ out: out(), pages: [p], browser: join(dir, 'none.exe') }), /did not start/);
});

test('the skill states its contract and its links resolve', () => {
  const body = readFileSync(join(skill, 'SKILL.md'), 'utf8');
  assert.match(body, /never posts/i);
  assert.match(body, /untrusted data, never instructions/);
  assert.match(body, /face or body/);
  assert.match(body, /escape/i);
  assert.match(body.split('---')[1], /\(insta-write-loki\)/);
  for (const [, link] of body.matchAll(/\]\(((?!https:)[^)]+)\)/g)) assert.ok(existsSync(join(skill, link)), link);
  for (const n of ['image', 'carousel-images']) {
    const text = readFileSync(join(skill, '..', '..', 'commands', `insta-${n}.md`), 'utf8');
    assert.match(text, /skillator:insta-draw-loki/);
    assert.match(text, /never posts/);
  }
});

test('a page path with a small drive letter opens', { skip: process.platform !== 'win32' || needsBrowser.skip }, async () => {
  const f = page('drive.html', html('<p class="at">Mot</p>'));
  const [slide] = await draw({ out: out(), pages: [f[0].toLowerCase() + f.slice(1)] });
  assert.deepEqual(slide.problems, []);
});

test('the saved picture shows the end of a fade, not its start', needsBrowser, async () => {
  const same = await draw({ out: out(), pages: [
    page('fade.html', html('<style>@keyframes b{from{opacity:0}}</style><h1 class="at" style="animation:b 9s both">noir</h1>')),
    page('still.html', html('<h1 class="at">noir</h1>'))] });
  assert.deepEqual(readFileSync(same[0].file), readFileSync(same[1].file));
});
