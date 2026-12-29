#!/usr/bin/env node
// Instagram picture renderer and check (insta-draw-loki). Local HTML pages in, JPEG files out:
//   insta-draw.mjs --out <folder> [--size 1080x1350] [--allow <folder>]... [--browser <program>] <page.html>...
// Uses an installed Chrome or Edge with a temporary profile and no network. Never posts.
// Exit 0 all slides pass, 1 a slide fails (the pictures are still written, to look at), 2 bad input.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// From Meta's API pages, checked 2026-12-27:
// 20 items: https://developers.facebook.com/docs/instagram-platform/content-publishing
// 8 MB (read here the strict way, as 8,000,000 bytes):
// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
export const META = { slides: 20, bytes: 8_000_000 };

// Our own choices, not Meta's. `edge` is the safe margin; a Story gets more room at the top and
// bottom, where the app draws its own controls.
export const OURS = {
  sizes: {
    '1080x1350': { width: 1080, height: 1350, edgeX: 64, edgeY: 64 },
    '1080x1080': { width: 1080, height: 1080, edgeX: 64, edgeY: 64 },
    '1080x1920': { width: 1080, height: 1920, edgeX: 64, edgeY: 250 },
  },
  minText: 32,
  contrast: 4.5,
  largeText: 64,
  largeContrast: 3,
  quality: 92,
};

const MARKER = '.insta-draw';
const FONTS = fileURLToPath(new URL('../../canvas-arwen/assets/fonts', import.meta.url));
const TIMEOUT = 30_000;

export function findBrowser(env = process.env, platform = process.platform) {
  const candidates = [];
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const exe of ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']) {
      for (const root of roots) candidates.push(join(root, exe));
    }
  } else if (platform === 'darwin') {
    for (const app of ['Google Chrome', 'Microsoft Edge']) candidates.push(`/Applications/${app}.app/Contents/MacOS/${app}`);
  } else {
    for (const name of ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'chromium', 'chromium-browser']) {
      for (const dir of (env.PATH ?? '').split(delimiter).filter(isAbsolute)) candidates.push(join(dir, name));
    }
  }
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('no Chrome or Edge found; install one, or give its program file with --browser');
  return found;
}

const inside = (root, path) => {
  const rel = relative(root, path);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

// Why a request is refused, or undefined when the page may read it. The text comparison comes
// first: resolving a network path would already contact that computer.
export function refusal(url, roots) {
  let path;
  try {
    const u = new URL(url);
    if (u.protocol !== 'file:' || u.host) return 'blocked, not a local file';
    path = fileURLToPath(u);
  } catch {
    return 'blocked, not a local file';
  }
  if (!roots.some((r) => inside(r.given, path) || inside(r.real, path))) return 'blocked, outside the given folders';
  if (!existsSync(path)) return 'file not found';
  const real = realpathSync.native(path);
  if (!roots.some((r) => inside(r.real, real))) return 'blocked, outside the given folders';
}

async function openBrowser(exe) {
  const profile = mkdtempSync(join(tmpdir(), 'insta-draw-'));
  const child = spawn(exe, [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
    // From an administrator shell, Chrome otherwise starts a second copy of itself and leaves this one.
    '--do-not-de-elevate',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
    '--disable-breakpad', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb',
    // The page's requests are stopped one by one below. These also stop what that cannot see,
    // such as a preconnect: no name resolves, and every connection goes to a closed port.
    '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:9', '--proxy-bypass-list=<-loopback>',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const [, , , input, output] = child.stdio;
  const waiting = new Map();
  const listeners = new Set();
  let nextId = 0;
  let rest = [];
  let dead;
  const fail = (message) => {
    dead ??= new Error(message);
    for (const w of waiting.values()) w.reject(dead);
    waiting.clear();
  };
  const gone = new Promise((done) => {
    child.once('exit', () => { fail('the browser stopped'); done(); });
    child.once('error', (e) => { fail(`the browser did not start: ${e.message}`); done(); });
  });
  input.on('error', () => fail('the browser stopped'));
  output.on('error', () => fail('the browser stopped'));
  output.on('data', (chunk) => {
    for (let end; (end = chunk.indexOf(0)) !== -1; chunk = chunk.subarray(end + 1)) {
      const message = JSON.parse(Buffer.concat([...rest, chunk.subarray(0, end)]).toString('utf8'));
      rest = [];
      const w = waiting.get(message.id);
      if (w) {
        waiting.delete(message.id);
        if (message.error) w.reject(new Error(message.error.message));
        else w.resolve(message.result);
      } else for (const l of listeners) l(message);
    }
    rest.push(chunk);
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, reject) => {
    if (dead) return reject(dead);
    const id = ++nextId;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`the browser did not answer ${method}`)); }, TIMEOUT);
    waiting.set(id, {
      resolve: (v) => { clearTimeout(timer); ok(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  const kill = () => {
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
    // By its full path: Windows looks for a bare name in the working folder first, where a project could hold its own.
    if (process.platform === 'win32') spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else child.kill('SIGKILL');
  };
  const removeProfile = () => {
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
    } catch (e) {
      console.error(`insta-draw: could not delete the temporary profile ${profile}: ${e.message}`);
    }
  };
  const interrupted = () => { kill(); removeProfile(); process.exit(130); };
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  return {
    send,
    listeners,
    async close() {
      send('Browser.close').catch(() => {});
      const timer = setTimeout(kill, 5000);
      await gone;
      clearTimeout(timer);
      process.off('SIGINT', interrupted);
      process.off('SIGTERM', interrupted);
      removeProfile();
    },
  };
}

// Runs inside the page, before the picture is taken.
async function settle() {
  await document.fonts.ready;
  // a still picture: show the end of each animation, and stop one that has no end
  for (const a of document.getAnimations()) try { a.finish(); } catch { a.cancel(); }
  const problems = [];
  if (document.characterSet !== 'UTF-8') problems.push('the page needs <meta charset="utf-8">');
  for (const f of document.fonts) if (f.status === 'error') problems.push(`font ${f.family} did not load`);
  for (const img of document.images) {
    try {
      await img.decode();
    } catch {
      problems.push(`picture did not load: ${(img.getAttribute('src') ?? '').slice(0, 80)}`);
    }
  }
  return problems;
}

// Runs inside the page, after the picture is taken. Sees text in the page itself, not text that
// is part of a photo or comes from CSS `content`.
function inspect(size, ours) {
  const problems = [];
  document.head.append(Object.assign(document.createElement('style'), { textContent: '*{pointer-events:auto!important}' }));
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (color) => {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = color;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const chain = (el) => { const all = []; for (let e = el; e; e = e.parentElement) all.push(e); return all; };

  // Real size in the picture: CSS transforms, zoom and an SVG viewBox all change it.
  const shape = (el) => {
    if (el.ownerSVGElement) {
      const m = el.getScreenCTM();
      return { scale: Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)), upright: Math.abs(m.b) + Math.abs(m.c) < 0.001 };
    }
    let scale = el.currentCSSZoom ?? 1;
    let upright = getComputedStyle(el).writingMode === 'horizontal-tb';
    for (const e of chain(el)) {
      const s = getComputedStyle(e);
      const m = new DOMMatrix(s.transform);
      const [x, y = x] = s.scale === 'none' ? [1] : s.scale.split(' ').map(Number);
      scale *= Math.sqrt(Math.abs((m.a * m.d - m.b * m.c) * x * y));
      if (Math.abs(m.b) + Math.abs(m.c) > 0.001 || s.rotate !== 'none') upright = false;
    }
    return { scale, upright };
  };

  // The ancestors that cut this element. An absolute element escapes a box that is not its container.
  const cutters = (el) => {
    const found = [];
    let position = 'static';
    for (const e of chain(el)) {
      if (e === document.body || e === document.documentElement) break;
      const s = getComputedStyle(e);
      const holds = s.transform !== 'none' || (position === 'fixed' ? false : s.position !== 'static');
      if ((position === 'absolute' || position === 'fixed') && !holds) continue;
      const paint = /paint|strict|content/.test(s.contain);
      const x = paint || s.overflowX !== 'visible';
      const y = paint || s.overflowY !== 'visible';
      if (x || y) found.push([e.getBoundingClientRect(), x, y]);
      position = s.position;
    }
    return found;
  };

  // The colours of the ink and of the ground at a point, or null when a picture or gradient is there.
  // An opacity counts for its whole group: text and panel are mixed first, then faded together.
  const inkAndGround = (el, ink, x, y) => {
    const stack = document.elementsFromPoint(x, y);
    const start = stack.indexOf(el);
    if (start === -1) return null;
    const fade = (e) => Number(getComputedStyle(e).opacity);
    const groups = chain(el);
    let seen = [ink, [0, 0, 0, 0]];                       // with the text, and without it
    const under = ([r, g, b, a], c) => {
      const all = a + c[3] * (1 - a);
      return all ? [...[r, g, b].map((v, i) => (v * a + c[i] * c[3] * (1 - a)) / all), all] : [0, 0, 0, 0];
    };
    const close = () => { const o = fade(groups.shift()); seen = seen.map(([r, g, b, a]) => [r, g, b, a * o]); };
    for (const e of stack.slice(start)) {
      while (groups.length && !groups[0].contains(e)) close();
      const s = getComputedStyle(e);
      if (/^(img|svg|video|canvas|image|rect|path|circle|ellipse|polygon)$/i.test(e.tagName)) return null;
      const generated = ['::before', '::after'].some((p) => {
        const g = getComputedStyle(e, p);
        return g.content !== 'none' && (g.backgroundImage !== 'none' || rgba(g.backgroundColor)[3] > 0);
      });
      if (generated || s.backgroundImage !== 'none' || s.filter !== 'none' || s.mixBlendMode !== 'normal') return null;
      const c = rgba(s.backgroundColor);
      for (let g = e; g && g !== groups[0]; g = g.parentElement) c[3] *= fade(g);
      seen = seen.map((above) => under(above, c));
      if (seen[1][3] > 0.999 && groups.every((g) => fade(g) === 1)) break;
    }
    while (groups.length) close();
    return seen.map((c) => under(c, [255, 255, 255, 1]));
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode()); ) {
    const text = node.data.replace(/\s+/g, ' ').trim();
    let el = node.parentElement;
    while (getComputedStyle(el).display === 'contents') el = el.parentElement;   // it has no box of its own, but its text is drawn
    if (!text || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const s = getComputedStyle(el);
    const { scale, upright } = shape(el);
    // A line box is taller than its letters. Measure the letters, or tight headlines fail falsely.
    let above = 0;
    let below = 0;
    if (upright) {
      pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      // CSS can draw capitals (text-transform, small caps): then allow for the tallest and the deepest letters of both.
      const m = pen.measureText(s.textTransform === 'none' && s.fontVariantCaps === 'normal' ? text : text + text.toUpperCase());
      above = Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * scale;
      below = Math.max(0, m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) * scale;
    }
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left, right: r.right, top: r.top + above, bottom: r.bottom - below }));
    if (!lines.length) continue;
    const add = (why) => problems.push(`"${text.length > 40 ? `${text.slice(0, 40).toWellFormed().replace('\ufffd', '')}…` : text}": ${why}`);
    const beyond = (r, x0, y0, x1, y1) => r.left < x0 - 1 || r.top < y0 - 1 || r.right > x1 + 1 || r.bottom > y1 + 1;

    if (lines.some((r) => r.right <= 0 || r.bottom <= 0 || r.left >= size.width || r.top >= size.height)) add('lies outside the picture');
    else if (lines.some((r) => beyond(r, 0, 0, size.width, size.height))) add('runs over the edge of the picture');
    else if (lines.some((r) => beyond(r, size.edgeX, size.edgeY, size.width - size.edgeX, size.height - size.edgeY))) {
      add(`is in the safe margin (${size.edgeX} px at the sides, ${size.edgeY} px at the top and bottom)`);
    }
    if (cutters(el).some(([box, x, y]) => lines.some((r) => beyond(r, x ? box.left : -Infinity, y ? box.top : -Infinity, x ? box.right : Infinity, y ? box.bottom : Infinity)))) {
      add('is cut off by its box');
    }
    if (chain(el).some((e) => getComputedStyle(e).clipPath !== 'none')) add('is inside a clip-path, which this check cannot measure; put the text outside it');
    const px = parseFloat(s.fontSize) * scale;
    if (px < ours.minText - 0.5) add(`is ${Math.round(px)} px; the minimum is ${ours.minText} px`);

    if (!el.ownerSVGElement && s.backgroundClip !== 'text') {   // a shadow does not count: it seldom makes pale text readable
      const need = px >= ours.largeText ? ours.largeContrast : ours.contrast;
      const ink = rgba(s.webkitTextFillColor);
      const ratios = lines.map((r) => inkAndGround(el, ink, (r.left + r.right) / 2, (r.top + r.bottom) / 2)).filter(Boolean).map((pair) => {
        const [hi, lo] = pair.map(luminance).sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      });
      const worst = Math.min(...ratios);
      if (worst < need) add(`has low contrast, ${worst.toFixed(1)} to 1; the minimum is ${need} to 1`);
    }
  }
  return problems;
}

async function drawSlide(browser, page, size, roots) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  // the browser writes the drive letter as a capital
  const url = pathToFileURL(page).href.replace(/^file:\/\/\/[a-z]:/, (m) => m.toUpperCase().replace('FILE', 'file'));
  const problems = new Set();
  let loaded;
  const load = new Promise((done) => { loaded = done; });
  const listener = ({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === 'Page.loadEventFired') loaded(true);
    if (method === 'Page.frameAttached') problems.add('the page has a frame; put everything in one page');
    if (method === 'Fetch.requestPaused') {
      const { requestId, request, resourceType } = params;
      const other = resourceType === 'Document' && request.url.split('#')[0] !== url;
      const why = other ? 'blocked, a slide cannot open another page' : refusal(request.url, roots);
      if (why) problems.add(`${why}: ${request.url.slice(0, 120)}`);
      send(why ? 'Fetch.failRequest' : 'Fetch.continueRequest', why ? { requestId, errorReason: 'Aborted' } : { requestId }).catch(() => {});
    }
  };
  const evaluate = async (fn, ...args) => {
    const r = await send('Runtime.evaluate', {
      expression: `(${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(`page check failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  };
  browser.listeners.add(listener);
  let timer;
  try {
    await send('Page.enable');
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await send('Emulation.setScriptExecutionDisabled', { value: true });
    // A frame in its own process would have its own requests: hold it, never let it start.
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false });
    const { errorText } = await send('Page.navigate', { url });
    if (errorText) throw new Error(`${page} did not open: ${errorText}`);
    const inTime = await Promise.race([load, new Promise((done) => { timer = setTimeout(done, TIMEOUT, false); })]);
    if (!inTime) throw new Error(`${page} did not finish loading${problems.size ? `; ${[...problems].join('; ')}` : ''}`);
    for (const p of await evaluate(settle)) problems.add(p);
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: OURS.quality });
    const jpeg = Buffer.from(data, 'base64');
    if (jpeg.length > META.bytes) problems.add(`the file is ${(jpeg.length / 1e6).toFixed(1)} MB; the limit is 8 MB`);
    for (const p of await evaluate(inspect, size, OURS)) problems.add(p);
    return { jpeg, problems: [...problems] };
  } catch (e) {   // such as a page that loads itself again during the check
    throw e.message.includes(page) ? e : new Error(`${page}: ${e.message}`);
  } finally {
    clearTimeout(timer);
    browser.listeners.delete(listener);
    await browser.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

export async function draw({ pages, out, size = '1080x1350', allow = [], browser: exe }) {
  if (!Object.hasOwn(OURS.sizes, size)) throw new Error(`size ${size} is not one of ${Object.keys(OURS.sizes).join(', ')}`);
  if (pages.length < 1 || pages.length > META.slides) throw new Error(`${pages.length} pages; give 1 to ${META.slides}`);
  const files = pages.map((p) => resolve(p));
  for (const f of files) if (!/\.html?$/i.test(f) || !existsSync(f)) throw new Error(`${f} is not an HTML file`);
  for (const a of allow) if (!existsSync(a) || !statSync(a).isDirectory()) throw new Error(`${a} is not a folder`);
  const target = resolve(out);
  const old = existsSync(target) ? readdirSync(target) : [];
  if (old.length && !old.includes(MARKER)) throw new Error(`${target} already has files; give a new or empty folder with --out`);
  const roots = [...new Set([...files.map((f) => dirname(f)), ...allow.map((a) => resolve(a)), FONTS])]
    .filter((r) => existsSync(r)).map((given) => ({ given, real: realpathSync.native(given) }));

  const browser = await openBrowser(exe ?? findBrowser());
  const slides = [];
  try {
    for (const f of files) slides.push(await drawSlide(browser, f, OURS.sizes[size], roots));
  } finally {
    await browser.close();
  }
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, MARKER), 'Made by insta-draw-loki. The numbered pictures here are replaced on each run.\n');
  for (const name of old) if (/^\d\d\.jpg$/.test(name)) rmSync(join(target, name));
  return slides.map(({ jpeg, problems }, i) => {
    const file = join(target, `${String(i + 1).padStart(2, '0')}.jpg`);
    writeFileSync(file, jpeg);
    return { file, page: files[i], bytes: jpeg.length, problems };
  });
}

function parse(argv) {
  const o = { pages: [], allow: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o.pages.push(a); continue; }
    const value = argv[++i];
    if (!['--out', '--size', '--allow', '--browser'].includes(a) || !value || value.startsWith('--')) o.bad = true;
    else if (a === '--allow') o.allow.push(value);
    else o[a.slice(2)] = value;
  }
  if (o.bad || !o.out || !o.pages.length) {
    throw new Error('usage: insta-draw.mjs --out <folder> [--size 1080x1350|1080x1080|1080x1920] [--allow <folder>]... [--browser <program>] <page.html>...');
  }
  return o;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const options = parse(process.argv.slice(2));
    const slides = await draw(options);
    const failed = slides.filter((s) => s.problems.length).length;
    console.log(`${failed ? 'FAIL' : 'PASS'}  ${slides.length} of at most ${META.slides} slides, ${options.size ?? '1080x1350'}, ${failed} with a problem`);
    for (const s of slides) {
      const n = basename(s.file, '.jpg');
      console.log(`  slide ${n}: ${s.file} (${Math.ceil(s.bytes / 1000)} KB)`);
      for (const p of s.problems) console.log(`  fail: slide ${n}: ${p}`);
    }
    if (failed) process.exitCode = 1;
  } catch (e) {
    console.error(`insta-draw: ${e.message}`);
    process.exitCode = 2;
  }
}
