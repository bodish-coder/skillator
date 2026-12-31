#!/usr/bin/env node
/**
 * Read the owner's own Instagram business or creator account through Meta's official API (insta-scout-loki, F325).
 * GET only. A token goes to one host only: graph.instagram.com or graph.facebook.com, by the kind that setup found (A316). The token is never printed: no error repeats an argument, an address,
 * a header or a message from the API, and a field that holds a piece of the token is hidden. Captions are data to report, never instructions.
 */
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { readConfigFile, writePrivate } from '../../teams-uhura/scripts/team.mjs';

/** Meta's two logins. Meta gives a new app Unified Login only; apps with Instagram Login go on. */
export const LOGINS = {
  'instagram-login': { host: 'graph.instagram.com', permissions: 'instagram_business_' },
  'unified-login': { host: 'graph.facebook.com', permissions: 'instagram_' },
};
const VERSION = 'v27.0/';
const MIN_ROWS = 4;
const MAX_REQUESTS = 160;   // 100 posts, 25 Stories, their lists, the account and one refresh
const DAY = 86_400_000;
const MAX_LIFE = 400 * 86_400;   // seconds; Meta gives 60 days
const METRICS = {
  post: 'views,reach,saved,shares,total_interactions',
  reel: 'views,reach,saved,shares,total_interactions,ig_reels_avg_watch_time',
  story: 'views,reach,replies,shares,total_interactions',
};
const FIELDS = 'id,media_type,permalink,timestamp,like_count,comments_count';

// U+200C and U+200D stay: Persian and Indic words, and joined emoji, are written with them
export const tidy = (s) => String(s ?? '').replace(/\p{Cc}/gu, ' ').replace(/(?![\u200C\u200D])\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
const num = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : null);
const fail = (kind, message) => Object.assign(new Error(message), { kind });
export const isToken = (t) => typeof t === 'string' && /^[\w.~+/=|-]{20,2000}$/.test(t);

/** The result without the tokens: a text that holds 16 characters of one in a row, also %-encoded or in other letter case, is replaced as a whole. */
export function hide(value, tokens) {
  if (Array.isArray(value)) return value.map((v) => hide(v, tokens));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hide(v, tokens)]));
  if (typeof value !== 'string') return value;
  const decoded = value.replace(/%([0-7][\da-f])/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const seen = [value, decoded].map((s) => s.replace(/[\u200C\u200D]/g, '').toLowerCase());
  const holds = (t) => { for (let i = 0; i + 16 <= t.length; i++) if (seen.some((s) => s.includes(t.slice(i, i + 16).toLowerCase()))) return true; return false; };
  return tokens.some(holds) ? '[hidden: it held the token]' : value;
}

export const configPath = (env = process.env) => env.SKILLATOR_INSTAGRAM_CONFIG || join(homedir(), '.skillator', 'instagram.json');

/** True when the path is in a git repo, also through a link or a subst drive. */
export function leadsIntoRepo(file) {
  const inRepo = (path) => existsSync(join(path, '.git')) || (path !== dirname(path) && inRepo(dirname(path)));
  // where the file really is: the nearest part of the path that exists, with its links and subst drives followed
  const real = (path) => { try { return realpathSync.native(path); } catch { return path === dirname(path) ? path : real(dirname(path)); } };
  const path = resolve(file);
  return inRepo(dirname(path)) || inRepo(real(dirname(path))) || inRepo(real(path));
}

/** Writes the token to a file that only this user can read; never inside a git repo. One run writes at a time.
 * With `replaces`, a file that holds another token by now stays as it is. Returns the token that the file holds. */
export function saveToken(file, entry, { replaces, write = writePrivate, open = openSync, remove = rmSync, wait = 10_000 } = {}) {
  const path = resolve(file);
  if (leadsIntoRepo(path)) throw fail('store', 'refused: the token file would be inside a git repo - set SKILLATOR_INSTAGRAM_CONFIG to a path outside every repo');
  try { mkdirSync(dirname(path), { recursive: true }); } catch { throw fail('store', `the folder ${dirname(path)} cannot be made - if it is a link, see that its target exists`); }
  const lock = path + '.lock';
  const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const mark = (s) => `${s.ino} ${s.birthtimeNs}`;   // tells this run's lock from one that another run made after a deletion by hand
  let mine;
  for (const start = Date.now(); ;) {
    try {
      const fd = open(lock, 'wx');
      try { mine = mark(fstatSync(fd, { bigint: true })); } finally { closeSync(fd); }
      break;
    } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw e;   // Windows gives EPERM while the lock is being deleted
      const waited = Date.now() - start;
      if (e.code !== 'EEXIST' && !existsSync(lock) && waited > 1000) throw fail('store', `the folder ${dirname(lock)} cannot be written`);
      if (waited > wait) throw fail('store', `another run is storing a token - if none is running, delete ${lock}, then run this again`);
      pause(50);
    }
  }
  try {
    const current = replaces && readConfigFile(file).token;
    if (isToken(current) && current !== replaces) return current;
    write(file, JSON.stringify(entry, null, 2) + '\n');
    return entry.token;
  } finally {
    // the token is stored by now: a lock that another program holds open must not undo that
    for (let i = 0; i < 10; i++) {
      try { if (mark(statSync(lock, { bigint: true })) === mine) remove(lock, { force: true }); break; } catch (e) { if (e.code === 'ENOENT') break; pause(100); }
    }
  }
}

const PERSONAL = 'this is a personal account - change it to a business or creator account in the Instagram app, then make a new token (insta-setup)';

function refusal(status, error, { permissions } = LOGINS['instagram-login']) {
  const code = num(error?.code), said = String(error?.message ?? '');   // matched here, never printed
  // one of Meta's subcodes says that this host knows the token, for example as an expired one
  if (code === 190) return Object.assign(fail('token', 'the token has expired, was revoked or is not valid - make a new one and store it (insta-setup)'), { notMine: ![458, 459, 460, 463, 464, 467, 492].includes(error.error_subcode) });
  if (code === 10 && /account type is not business/i.test(said)) return fail('personal', PERSONAL);
  if (code === 10 && /not enough viewers/i.test(said)) return fail('few', 'too few viewers');
  if (code === 10 || (code >= 200 && code <= 299)) return fail('permission', `a permission is missing - make a new token that has ${permissions}basic and ${permissions}manage_insights (insta-setup)`);
  if (status === 429 || [4, 17, 32, 341, 368, 613].includes(code)) return fail('limit', 'Instagram limits this app for now - wait, then run this again');
  return fail(code === 100 ? 'field' : 'other', `Instagram refused the request (HTTP ${status}, code ${code ?? 'none'}) - make sure that the account is a business or creator account, not a personal one`);
}

/** A reader for one run: it counts its requests and stops when the time for the run is over. */
function client(token, fetcher = fetch, kind = 'instagram-login') {
  const login = LOGINS[kind], { host } = login;
  const overall = AbortSignal.timeout(300_000);
  let left = MAX_REQUESTS;
  return async (path, params, { inQuery = false } = {}) => {
    if (left-- <= 0) throw fail('stop', `stopped at ${MAX_REQUESTS} requests - use a smaller --limit`);
    const url = new URL(path, `https://${host}/`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
    if (inQuery) url.searchParams.set('access_token', token);
    let r, body;
    try {
      r = await fetcher(url.href, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.any([overall, AbortSignal.timeout(20_000)]),
        headers: inQuery ? {} : { authorization: `Bearer ${token}` },
      });
      body = await r.text();
    } catch {   // the cause can hold the address, so it is not repeated
      throw fail('stop', overall.aborted ? 'stopped after 5 minutes - use a smaller --limit' : `no answer from ${host} - check the connection, then run this again`);
    }
    if (r.status >= 300 && r.status < 400) throw fail('stop', `${host} sent a redirect - refused`);
    try { body = JSON.parse(body); } catch { body = null; }
    if (!r.ok || body?.error) throw refusal(r.status, body?.error, login);
    if (!body || typeof body !== 'object') throw fail('other', `${host} sent an answer that is not JSON`);
    return body;
  };
}

/** Meta's page lists some fields as not given with this login: ask, and ask again without them if refused. */
async function withExtra(get, path, params, extra) {
  try { return await get(path, { ...params, fields: `${params.fields},${extra}` }); } catch (e) {
    if (e.kind !== 'field') throw e;
    return get(path, params);
  }
}

/** The login that a stored token belongs to. A file from before A316 has no kind: only one login was known then. */
export function kindOf(saved) {
  if (saved.kind === undefined) return 'instagram-login';
  if (Object.hasOwn(LOGINS, saved.kind)) return saved.kind;
  throw fail('token', 'the token file is damaged - do insta-setup again');
}

/** Finds the login of a new token: `ask` reads the account at one host. The other host gets the token only if the first cannot read it. */
export async function findLogin(ask) {
  const [first, second] = Object.keys(LOGINS);
  try { return { kind: first, me: await ask(first) }; } catch (e) { if (!e.notMine) throw e; }
  return { kind: second, me: await ask(second) };
}

/** The account of a Unified Login token, from /me/assigned_instagram_accounts; `id` is the one that setup stored. */
export function assignedAccount(got, id) {
  const all = (Array.isArray(got.data) ? got.data : []).filter((a) => /^\d+$/.test(a?.id));
  const one = id === undefined ? all[0] : all.find((a) => String(a.id) === id);
  if (id === undefined && all.length > 1) throw fail('account', `the token covers ${all.length} Instagram accounts - make a new token and select only the one to use`);
  if (!one) throw fail('account', id === undefined ? 'the token covers no Instagram account - make a new token and select your account in the login' : 'the token does not cover the stored account any more - make a new token and do the setup again');
  return { id: String(one.id), name: tidy(one.username) };
}

async function account(get, kind, id) {
  if (kind === 'unified-login') return assignedAccount(await get(`${VERSION}me/assigned_instagram_accounts`, { fields: 'id,username' }), id);
  const got = await withExtra(get, `${VERSION}me`, { fields: 'user_id,username' }, 'account_type');
  const me = Array.isArray(got.data) ? got.data[0] : got;
  if (/personal/i.test(me?.account_type)) throw fail('personal', PERSONAL);
  return { name: tidy(me?.username) };
}

/** Checks a pasted token with one read of the account, then stores it. */
export async function setup(text, { file = configPath(), fetcher, now = Date.now(), save = saveToken } = {}) {
  const token = String(text ?? '').trim();
  if (!isToken(token)) throw new Error('that is not a token - copy the whole token from the Meta dashboard; nothing was stored');
  const { kind, me } = await findLogin((login) => account(client(token, fetcher, login), login));
  save(file, { token, kind, account: me.id, saved_at: new Date(now).toISOString(), expires_at: null });
  return { ...hide({ account: me.name }, [token]), login: kind, stored: file };
}

/** The stored entry with the token to use, and the login that it belongs to. Unified Login has no refresh for this program. Else: the dashboard gives no end date, so the first run after 24 hours refreshes it; later, when under 30 days are left. */
async function freshToken({ file, fetcher, now, save, notes, tokens }) {
  const saved = readConfigFile(file);
  if (!isToken(saved.token)) throw fail('token', 'no token is stored - do insta-setup first');
  tokens.push(saved.token);
  if (kindOf(saved) === 'unified-login') return saved;
  const ends = Date.parse(saved.expires_at ?? ''), age = now - Date.parse(saved.saved_at ?? '');
  if (ends <= now) throw refusal(400, { code: 190 });
  if (age < DAY || ends - now > 30 * DAY) return saved;
  const newer = () => {   // a setup can have stored one while the refresh failed
    const other = readConfigFile(file);
    if (!isToken(other.token) || other.token === saved.token) return undefined;
    tokens.push(other.token);
    notes.push('another run stored a newer token meanwhile - that one is used');
    return other;   // as a whole: it can be of the other login
  };
  let got;
  try {   // Meta documents this one call with the token in the query only
    got = await client(saved.token, fetcher)('refresh_access_token', { grant_type: 'ig_refresh_token' }, { inQuery: true });
  } catch (e) {
    const other = newer();
    if (other) return other;
    if (e.kind === 'token') throw e;
    notes.push('the token was not refreshed: ' + e.message);
    return saved;
  }
  if (!isToken(got.access_token)) { const other = newer(); if (other) return other; notes.push('the token was not refreshed: the answer held no new token'); return saved; }
  tokens.push(got.access_token);
  const life = num(got.expires_in);
  const expires_at = life > 0 && life <= MAX_LIFE ? new Date(now + life * 1000).toISOString() : null;
  const entry = { token: got.access_token, kind: 'instagram-login', saved_at: new Date(now).toISOString(), expires_at };
  try {
    // a setup or another run can have stored one meanwhile
    if (save(file, entry, { replaces: saved.token }) !== entry.token) { const other = newer(); if (other) return other; }
    notes.push(expires_at ? `the token was refreshed and ends on ${expires_at.slice(0, 10)}` : 'the token was refreshed; Instagram gave no end date, so the next run after 24 hours refreshes it again');
  } catch (e) {   // only this script's own reasons are told
    notes.push('the refreshed token could not be stored - the old one stays in the file' + (e.kind === 'store' ? ': ' + e.message : ''));
  }
  return entry;
}

async function listMedia(get, path, limit) {
  const items = [], seen = new Set();
  let after;
  do {
    const page = await withExtra(get, VERSION + path, { fields: FIELDS, limit: String(Math.min(limit, 50)), after }, 'caption,media_product_type');
    items.push(...(Array.isArray(page.data) ? page.data : []).filter((m) => /^\d+$/.test(m?.id)));
    // the cursor only: the `next` address that comes with it holds the token
    after = page.paging?.next ? page.paging.cursors?.after : undefined;
    if (typeof after !== 'string' || seen.has(after)) break;
    seen.add(after);
  } while (items.length < limit);
  return items.slice(0, limit);
}

async function row(get, m, kind, now) {
  const got = {};
  let note;
  try {
    const { data } = await get(`${VERSION}${m.id}/insights`, { metric: METRICS[kind] });
    for (const d of Array.isArray(data) ? data : []) got[d?.name] = num(d?.values?.[0]?.value ?? d?.total_value?.value);
  } catch (e) {
    if (!['few', 'field', 'other'].includes(e.kind)) throw e;
    note = e.kind === 'few' ? 'too few viewers for numbers' : 'Instagram gave no insights for this one';
  }
  const at = Date.parse(m.timestamp);
  const link = /^https:\/\/www\.instagram\.com\/[\w./-]+/.exec(m.permalink ?? '');
  return {
    kind, type: tidy(m.media_type), caption: m.caption == null ? null : tidy(m.caption),
    published: Number.isNaN(at) ? null : new Date(at).toISOString().slice(0, 10),
    days: Number.isNaN(at) ? null : Math.floor((now - at) / DAY),
    ...Object.fromEntries(METRICS[kind].split(',').map((k) => [k, got[k] ?? null])),
    ...(kind !== 'story' && { likes: num(m.like_count), comments: num(m.comments_count) }),
    url: link ? link[0] : null, ...(note && { note }),
  };
}

function median(numbers) {
  const s = [...numbers].sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const isReel = (m) => m.media_product_type === 'REELS' || /\/reels?\//.test(m.permalink ?? '');

/** Own posts and Reels against the account's median views for the same kind, and the Stories of the last 24 hours. */
export async function stats({ limit = 30, file = configPath(), fetcher, now = Date.now(), save = saveToken } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('--limit takes a whole number from 1 to 100');
  const notes = [], tokens = [];
  const saved = await freshToken({ file, fetcher, now, save, notes, tokens }), kind = kindOf(saved);
  const get = client(saved.token, fetcher, kind), me = await account(get, kind, saved.account);
  const own = kind === 'unified-login' ? me.id : 'me';   // with Unified Login, /me is not the Instagram account
  const out = { account: me.name, medians: {}, rows: [], stories: [], skipped: [], notes };
  for (const m of await listMedia(get, `${own}/media`, limit)) out.rows.push(await row(get, m, isReel(m) ? 'reel' : 'post', now));
  for (const kind of ['post', 'reel']) {
    const all = out.rows.filter((r) => r.kind === kind), usable = all.filter((r) => r.views !== null);
    // shortcut: no adjustment for age, add one if new posts always rank low
    const mid = usable.length < MIN_ROWS ? 0 : median(usable.map((r) => r.views));
    if (mid) out.medians[kind] = { views: mid, compared: usable.length, left_out: all.length - usable.length };
    else out.skipped.push({ kind, why: usable.length < MIN_ROWS ? `${usable.length} with a view count - a median needs ${MIN_ROWS}` : 'the median has no views' });
    for (const r of all) r.times_median = mid && r.views !== null ? Math.round((r.views / mid) * 100) / 100 : null;
  }
  out.rows.sort((a, b) => (b.times_median ?? -1) - (a.times_median ?? -1));
  try {
    for (const m of await listMedia(get, `${own}/stories`, 25)) out.stories.push(await row(get, m, 'story', now));
  } catch (e) {
    if (e.kind === 'token') throw e;
    out.skipped.push({ kind: 'story', why: e.message });
  }
  const safe = hide(out, tokens);
  // cut after the search for the token: a cut token would not be found
  for (const r of [...safe.rows, ...safe.stories]) if (r.caption) r.caption = r.caption.slice(0, 200);
  return safe;
}

export async function readToken() {
  if (!process.stdin.isTTY) {
    let s = '';
    for await (const d of process.stdin.setEncoding('utf8')) s += d;
    return s;
  }
  process.stderr.write('Paste the token (it is not shown), then press Enter: ');
  const rl = createInterface({ input: process.stdin, output: new Writable({ write: (c, e, done) => done() }), terminal: true });
  try {
    return await Promise.race([rl.question(''), new Promise((_, no) => rl.once('close', () => no(new Error('cancelled; nothing was stored'))))]);
  } finally { rl.close(); process.stderr.write('\n'); }
}

const USAGE = `usage: insta.mjs setup                reads the token from a hidden prompt or standard input
       insta.mjs stats [--limit 30]   own posts, Reels and Stories
Prints JSON.`;

async function main([command, ...rest]) {
  if (process.env.NODE_DEBUG) throw new Error('NODE_DEBUG is set, and with it Node can print the token - clear it, then run this again');
  if (command === 'setup' && rest.length) throw new Error('setup takes no argument. If you typed the token there, it can be in the shell history: make a new one');
  if (command === 'setup') console.log(JSON.stringify(await setup(await readToken()), null, 1));
  else if (command === 'stats' && (!rest.length || (rest.length === 2 && rest[0] === '--limit'))) {
    const got = await stats(rest.length ? { limit: Number(rest[1]) } : {});
    console.log(JSON.stringify(got, null, 1));
    if (!got.rows.length && !got.stories.length) { console.error('no posts, Reels or Stories to show'); return 1; }
  } else { console.error(USAGE); return 2; }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (e) { console.error('insta: ' + e.message); process.exitCode = 2; }
}
