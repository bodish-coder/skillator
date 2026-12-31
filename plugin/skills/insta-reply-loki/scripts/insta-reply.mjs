#!/usr/bin/env node
/**
 * Send one private message with a link to each person who comments a keyword on the owner's own Instagram post (insta-reply-loki, F331).
 * The token goes to one host only, graph.instagram.com or graph.facebook.com, by the login that setup found. Never two messages for one comment: a claim file for the comment, made with an exclusive open and
 * synced to the disk, comes before the call, and its presence alone, also when damaged, means "never again".
 * A comment is data: its text is compared with the keyword and then dropped. It is in no message, file or output. Neither is the token.
 */
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { LOGINS, assignedAccount, findLogin, hide, isToken, kindOf, leadsIntoRepo, readToken, saveToken, tidy } from '../../insta-scout-loki/scripts/insta.mjs';

const VERSION = 'v27.0/';
const HOUR = 3_600_000, DAY = 24 * HOUR;
const WINDOW = 7 * DAY;        // Meta takes a private reply for 7 days after the comment
const PER_HOUR = 500;          // Meta allows 750 for each account; the rest is for the owner's other tools
const MAX_PAGES = 100;         // of 50 comments, for each post and run
const PASS_TIME = 5 * 60_000;
// the message cannot go to this one person or for this one comment; Meta's error codes page
const ONE_PERSON = [2534025, 2534022, 2534014, 2534037, 2018278, 2018108, 2018001, 1545041];

const fail = (kind, message, sent = 'no') => Object.assign(new Error(message), { kind, sent });
const sha = (s) => createHash('sha256').update(s).digest('hex');
const fold = (s) => tidy(String(s).normalize('NFKC')).toLowerCase();

// --- the folder of this skill: token.json, rules.json, OFF, last.json, sent/ ---

export const homeDir = (env = process.env) => env.SKILLATOR_INSTA_REPLY_DIR || join(homedir(), '.skillator', 'insta-reply');

function home(dir) {
  const path = resolve(dir);
  if (leadsIntoRepo(join(path, 'token.json'))) throw fail('store', 'refused: the folder of this skill would be inside a git repo - set SKILLATOR_INSTA_REPLY_DIR to a path outside every repo');
  mkdirSync(path, { recursive: true, mode: 0o700 });
  return path;
}

/** Makes the lock file and returns its release, or null when another program holds it. A lock is taken over when its program is gone or it is older than `stale`. */
function lockFile(path, { wait = 1000, stale = 0 } = {}) {
  const me = randomUUID();
  const old = () => {
    try {
      if (Date.now() - statSync(path).mtimeMs > stale) return true;
      process.kill(JSON.parse(readFileSync(path, 'utf8')).pid, 0);
      return false;
    } catch (e) { return e.code === 'ESRCH'; }
  };
  for (const start = Date.now(); ;) {
    try {
      writeFileSync(path, JSON.stringify({ pid: process.pid, me }), { flag: 'wx' });
      return () => {
        for (let i = 0; i < 10; i++) {
          try { if (JSON.parse(readFileSync(path, 'utf8')).me === me) rmSync(path); return; } catch (e) { if (e.code === 'ENOENT') return; pause(50); }
        }
      };
    } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw fail('store', `the file ${path} cannot be written`);
      if (stale && e.code === 'EEXIST' && old()) { try { renameSync(path, `${path}.${me}`); rmSync(`${path}.${me}`, { force: true }); } catch { /* another program took it over */ } }
      if (Date.now() - start > wait) return null;
      pause(50);
    }
  }
}
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// --- rules ---

const messageOf = (r) => `${r.text}\n${r.link}`;
/** Stands for the exact post, keyword, text and link; a yes is for this value only. */
const printOf = (r) => sha(JSON.stringify([r.media, r.keyword, r.text, r.link]));
const ruleId = (media, keyword) => 'r' + sha(`${media} ${keyword}`).slice(0, 8);   // an edited rule stays the same rule

function goodLink(link) {
  try { const u = new URL(link); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function whyBad(r) {
  if (typeof r.keyword !== 'string' || !/^[\p{L}\p{M}\p{N}_\u200C\u200D]{1,30}$/u.test(r.keyword)) return 'the keyword must be one word of letters and numbers, 30 characters at most';
  if (typeof r.text !== 'string' || !r.text.trim() || /(?!\n)\p{Cc}/u.test(r.text)) return 'the text is empty or holds control characters';
  if (typeof r.link !== 'string' || goodLink(r.link) !== r.link) return 'the link must be a full https address without a name or password in it';
  if (Buffer.byteLength(messageOf(r)) > 1000) return 'the text and the link together are over the 1000 bytes that Instagram takes - make the text shorter';
  return null;
}

function readRules(dir) {
  let text;
  try { text = readFileSync(join(dir, 'rules.json'), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { rules: [] }; throw fail('store', 'rules.json cannot be read - nothing is sent'); }
  try {
    const all = JSON.parse(text);
    if (all.rules.every((r) => /^\d+$/.test(r.media) && r.id === ruleId(r.media, r.keyword) && !whyBad(r))) return all;
  } catch { /* told below */ }
  throw fail('store', `rules.json is damaged, so nothing is sent - delete ${join(dir, 'rules.json')} and add the rules again; the record of sent messages stays`);
}

/** One change of the rules at a time: a yes or a removal is never overwritten by another program. */
function changeRules(dir, change, after = (x) => x) {
  const lock = join(dir, 'rules.lock');
  const release = lockFile(lock, { wait: 10_000, stale: 60_000 });   // a change takes far less than a minute
  if (!release) throw fail('store', `another program is changing the rules - if none is running, delete ${lock}, then do this again`);
  try {
    const all = readRules(dir), result = change(all), tmp = join(dir, `rules.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, join(dir, 'rules.json'));
    return after(result);
  } finally { release(); }
}

const NO_TOKEN = 'no token is stored - do setup first';
/** Why no run can send, whatever the rules say; null when nothing is wrong. `run` and `status` both ask this (A317). */
function whyBlocked(ledger, saved) {
  if (!Number.isFinite(ledger.since)) return 'the record of sent messages is gone or damaged, so nothing is sent - delete the folder "sent" if it is there, do a dry run and give your yes again; then only new comments get a message';
  if (!isToken(saved.token)) return NO_TOKEN;
  if (ledger.kind !== kindOf(saved)) return "the token is of Meta's other login now, and its IDs can be different, so nothing is sent - do a dry run and give your yes again; then only new comments get a message";
  return null;
}

const isOff = (dir) => existsSync(join(dir, 'OFF'));
const hasYes = (r) => r.yes === printOf(r);
const show = (dir, r) => ({
  rule: r.id, post: r.post, keyword: r.keyword, message: messageOf(r), sends: hasYes(r) && !isOff(dir),
  ...(!(hasYes(r) && !isOff(dir)) && { waits_for: r.dry === printOf(r) ? 'your yes' : 'a dry run, then your yes' }),
});

export function list({ dir = homeDir() } = {}) {
  const at = home(dir);
  return { sending: !isOff(at), rules: readRules(at).rules.map((r) => show(at, r)) };
}

export function remove(id, { dir = homeDir() } = {}) {
  return changeRules(home(dir), (all) => {
    if (!all.rules.some((r) => r.id === id)) throw fail('use', 'there is no rule with this ID - see list');
    all.rules = all.rules.filter((r) => r.id !== id);
    return { removed: id };
  });
}

/** Stops all sending with one file, so it works while a run is active and when the rules are damaged. */
export function off({ dir = homeDir() } = {}) {
  writeFileSync(join(home(dir), 'OFF'), '');
  return { sending: false, note: 'nothing is sent any more. To start again, do a dry run and give your yes for each rule' };
}

/** The owner's yes for the exact message that the last dry run showed. */
export function approve(id, code, { dir = homeDir(), now = Date.now() } = {}) {
  const at = home(dir), marker = join(at, 'sent', 'ledger.json'), beside = at + '.mark', saved = readJson(join(at, 'token.json'));
  let note;
  return changeRules(at, (all) => {
    const r = all.rules.find((x) => x.id === id);
    if (!r) throw fail('use', 'there is no rule with this ID - see list');
    if (r.dry !== printOf(r)) throw fail('use', 'do a dry run first: run --dry-run shows the exact message and its code');
    if (code !== printOf(r).slice(0, 8)) throw fail('use', 'this is not the code of the message as it is now - do a dry run again and look at the message');
    if (isOff(at)) for (const x of all.rules) delete x.yes;   // off took back every yes
    if (!isToken(saved.token)) throw fail('token', NO_TOKEN);
    const kind = kindOf(saved), had = readJson(marker);
    if (!Number.isFinite(had.since) || had.kind !== kind) {
      // The record was lost, or Meta's other login can give other IDs: who got a message is not known, so only comments from now on count.
      // The mark is beside the folder, so it stays when the whole folder is deleted.
      const lost = all.recorded || existsSync(beside) || existsSync(marker);
      writeFileSync(beside, 'insta-reply-loki has sent messages from the folder beside this file. Do not delete either.\n');
      mkdirSync(join(at, 'sent'), { recursive: true });
      writeFileSync(marker, JSON.stringify({ since: lost ? now : 0, kind }));
      if (lost) note = 'the record of earlier messages does not fit any more, so only comments from now on get a message';
    }
    all.recorded = true;
    r.yes = printOf(r);
    return r;
  }, (r) => { rmSync(join(at, 'OFF'), { force: true }); return { ...show(at, r), ...(note && { note }) }; });   // last: a crash before this leaves sending off
}

// --- the keyword ---

const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** True when the keyword is a whole word of the comment. "@guide" is the name of an account, not the word. */
export function hasKeyword(text, keyword) {
  if (typeof text !== 'string') return false;
  const said = fold(text), word = fold(keyword);
  if (new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_@])${word}(?![\\p{L}\\p{M}\\p{N}_])`, 'u').test(said)) return true;
  if (!NO_SPACES.test(word) || !said.includes(word)) return false;
  const edges = new Set([said.length]);   // these scripts put no space between words
  for (const s of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(said)) edges.add(s.index);
  for (let i = said.indexOf(word); i >= 0; i = said.indexOf(word, i + 1)) if (edges.has(i) && edges.has(i + word.length)) return true;
  return false;
}

// --- Meta's interface ---

function refusal(status, error, posted, { permissions } = LOGINS['instagram-login']) {
  const code = error?.code, sub = error?.error_subcode;
  const setup = 'make a new token and store it with setup';
  if (code === 551 || ONE_PERSON.includes(sub)) return fail('person', 'Instagram does not deliver a message for this comment');
  if (sub === 2534041) return fail('permission', 'Instagram lets no other program send messages for this account - in the Instagram app, turn on "Allow access to messages" in the settings for messages, then run this again');
  if (sub === 2534029 || sub === 1893063 || code === 368 || code === 2022) return fail('blocked', 'Instagram has stopped messages from this account for now - look at Account Status in the Instagram app, and do not start this again before it is clear');
  // without one of Meta's subcodes for a token that it knows, the host cannot read this token
  if (code === 190) return Object.assign(fail('token', `the token has ended, was taken back or is not valid - ${setup}`), { notMine: ![458, 459, 460, 463, 464, 467, 492].includes(sub) });
  if (status === 429 || [4, 17, 32, 341, 613, 80002].includes(code)) return fail('limit', 'Instagram limits this app for now - wait some hours, then run this again; no comment is lost before its 7 days end');
  if (code === 3 || code === 10 || (code >= 200 && code <= 299)) return fail('permission', `Instagram refused for a missing permission - ${setup}; it needs ${permissions}basic, ${permissions}manage_comments and ${permissions}manage_messages. If it has them, the app must be Live or have Advanced Access in the Meta dashboard`);
  if (posted && (status >= 500 || !(code > 2))) return fail('unknown', 'Instagram gave an error that does not say if the message went out - see status', 'maybe');
  return fail(code === 100 ? 'gone' : 'other', `Instagram refused the request (HTTP ${status}, code ${Number(code) || 'none'})`);
}

/** Calls for one run. An error says if the message can have gone out: `sent` is "no" or "maybe". */
function client({ token, kind }, fetcher = fetch) {
  const login = LOGINS[kind], { host } = login;
  const overall = AbortSignal.timeout(PASS_TIME);
  return async (path, params = {}, { body, inQuery = false } = {}) => {
    const url = new URL(path, `https://${host}/`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
    if (inQuery) url.searchParams.set('access_token', token);
    const maybe = body ? 'maybe' : 'no';
    let r, got;
    try {
      r = await fetcher(url.href, {
        method: body ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.any([overall, AbortSignal.timeout(20_000)]),
        headers: { ...(!inQuery && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
      });
      got = await r.text();
    } catch (e) {   // the cause can hold the address, so it is not repeated
      const never = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'].includes(e?.cause?.code);   // no connection, so nothing went out
      if (body && !never) throw fail('unknown', 'the connection broke while a message was sent, so it can have gone out or not - see status', 'maybe');
      throw fail('net', `no answer from ${host} - check the connection, then run this again; no comment is lost`);
    }
    try { got = JSON.parse(got); } catch { got = null; }
    if (got?.error || (r.status >= 400 && r.status < 500)) throw refusal(r.status, got?.error, !!body, login);
    if (!r.ok || !got || typeof got !== 'object') throw fail(body ? 'unknown' : 'other', body ? 'Instagram gave an answer that does not say if the message went out - see status' : `${host} gave an answer that this program does not know (HTTP ${r.status})`, maybe);
    return got;
  };
}

/** The account; `media` is the path of its posts. */
async function account(call, { kind, account: id }) {
  if (kind === 'unified-login') {   // there, /me is not the Instagram account
    const me = assignedAccount(await call(`${VERSION}me/assigned_instagram_accounts`, { fields: 'id,username' }), id);
    if (!me.name) throw fail('other', 'Instagram did not give the name of the account - run this again');
    return { ...me, media: `${VERSION}${me.id}/media` };
  }
  const got = await call(`${VERSION}me`, { fields: 'user_id,username' });
  const me = Array.isArray(got.data) ? got.data[0] : got;
  if (!/^\d+$/.test(me?.user_id) || !me.username) throw fail('other', 'Instagram did not give the ID and the name of the account - make sure that it is a business or creator account');
  return { id: String(me.user_id), name: tidy(me.username), media: `${VERSION}me/media` };
}

/** Every page of a list, until a cursor repeats or `max` pages are read; `onMax` is told when there are more. */
async function* pages(call, path, params, max, onMax = () => {}) {
  const seen = new Set();
  let after;
  for (let i = 0; i < max; i++) {
    const page = await call(path, { ...params, limit: '50', after });
    yield (Array.isArray(page.data) ? page.data : []).filter((x) => x && typeof x === 'object');
    after = page.paging?.next ? page.paging.cursors?.after : undefined;   // the `next` address itself holds the token
    if (typeof after !== 'string' || seen.has(after)) return;
    seen.add(after);
  }
  onMax();
}

export async function setup(text, { dir = homeDir(), fetcher, now = Date.now() } = {}) {
  const token = String(text ?? '').trim(), at = home(dir);
  if (!isToken(token)) throw fail('use', 'that is not a token - copy the whole token from the Meta dashboard; nothing was stored');
  const { kind, me } = await findLogin((login) => account(client({ token, kind: login }, fetcher), { kind: login })), call = client({ token, kind }, fetcher);
  const { data } = await call(me.media, { fields: 'id', limit: '1' });
  if (/^\d+$/.test(data?.[0]?.id)) await call(`${VERSION}${data[0].id}/comments`, { fields: 'id', limit: '1' });
  saveToken(join(at, 'token.json'), { token, kind, account: me.id, saved_at: new Date(now).toISOString(), expires_at: null });
  return hide({ account: me.name, login: kind, stored: join(at, 'token.json'), checked: data?.length ? 'the account and its comments can be read' : 'the account can be read; it has no post yet, so comments were not checked' }, [token]);
}

const readJson = (path) => { try { const j = JSON.parse(readFileSync(path, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };

/** The stored entry: the token with its login. With Instagram Login it is refreshed after 24 hours, then when under 30 days are left; Unified Login has no refresh without the secret of the app. */
async function freshToken({ dir, fetcher, now, tokens, notes }) {
  const file = join(dir, 'token.json'), saved = readJson(file);
  if (!isToken(saved.token)) throw fail('token', NO_TOKEN);
  tokens.push(saved.token);
  saved.kind = kindOf(saved);
  if (saved.kind === 'unified-login') return saved;
  const ends = Date.parse(saved.expires_at ?? '');
  if (ends <= now) throw refusal(400, { code: 190 });
  if (now - Date.parse(saved.saved_at ?? '') < DAY || ends - now > 30 * DAY) return saved;
  try {   // Meta documents this one call with the token in the query only
    const got = await client(saved, fetcher)('refresh_access_token', { grant_type: 'ig_refresh_token' }, { inQuery: true });
    if (!isToken(got.access_token)) throw fail('other', 'the answer held no new token');
    tokens.push(got.access_token);
    const life = Number(got.expires_in);
    const entry = { token: got.access_token, kind: saved.kind, saved_at: new Date(now).toISOString(), expires_at: life > 0 && life < 400 * 86_400 ? new Date(now + life * 1000).toISOString() : null };
    if (saveToken(file, entry, { replaces: saved.token }) === entry.token) return entry;
  } catch (e) {
    if (e.kind === 'token') throw e;
    notes.push('the token was not refreshed' + (e.kind ? ': ' + e.message : ''));
    return saved;
  }
  const newer = readJson(file);   // a setup stored one meanwhile; read as a whole, it can be of the other login
  if (!isToken(newer.token)) throw fail('token', 'the stored token changed during this run - run this again');
  tokens.push(newer.token);
  return { ...newer, kind: kindOf(newer) };
}

export async function add({ post, keyword, text, link }, { dir = homeDir(), fetcher, now = Date.now() } = {}) {
  const at = home(dir), tokens = [], notes = [];
  const r = { keyword: fold(keyword ?? ''), text: String(text ?? '').replace(/\r\n/g, '\n').trim(), link: goodLink(link) ?? '' };
  const bad = whyBad(r), code = /^https:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)/.exec(post ?? '')?.[1];
  if (bad) throw fail('use', bad);
  if (!code && !/^\d+$/.test(post ?? '')) throw fail('use', 'give the link of the post or Reel, as Instagram copies it, or its media ID');
  readRules(at);   // damaged rules are told before any call
  const saved = await freshToken({ dir: at, fetcher, now, tokens, notes }), call = client(saved, fetcher);
  let found;
  if (!code) found = await call(`${VERSION}${post}`, { fields: 'id,permalink' });
  else {
    for await (const page of pages(call, (await account(call, saved)).media, { fields: 'id,permalink' }, 10)) if ((found = page.find((m) => String(m.permalink).split('/').includes(code)))) break;
    if (!found) throw fail('use', 'this is not one of the newest 500 posts of your account - check the link');
  }
  if (!/^\d+$/.test(found.id)) throw fail('other', 'Instagram gave no ID for this post');
  const shown = /^https:\/\/www\.instagram\.com\/[\w./-]+/.exec(found.permalink ?? '')?.[0];
  Object.assign(r, { media: String(found.id), post: shown && !tokens.some((x) => shown.includes(x)) ? shown : null });
  r.id = ruleId(r.media, r.keyword);
  return hide(changeRules(at, (all) => {
    const i = all.rules.findIndex((x) => x.id === r.id);
    // the yes and the dry run are for an exact message: with another one, printOf no longer fits them
    if (i < 0) all.rules.push(r); else all.rules[i] = { ...r, dry: all.rules[i].dry, yes: all.rules[i].yes };
    return show(at, all.rules[i < 0 ? all.rules.length - 1 : i]);
  }), tokens);
}

// --- the record of sent messages ---

/** Makes the file, or says false when it exists. It is on the disk, not in a buffer, when this returns. */
export function claimFile(path, entry) {
  let fd;
  try { fd = openSync(path, 'wx', 0o600); } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
  try { writeSync(fd, JSON.stringify(entry)); fsyncSync(fd); } catch (e) { closeSync(fd); rmSync(path, { force: true }); throw e; }   // no message follows, so no claim stays
  closeSync(fd);
  return true;
}

/** The names under which a person is known, not readable in the file names. */
const personKeys = (c) => [c.from?.id && `i${c.from.id}`, (c.username || c.from?.username) && `u${String(c.username || c.from.username).toLowerCase()}`].filter(Boolean).map((k) => sha(k).slice(0, 24));

/** Reads the comments, and sends for each good one, unless it is a dry run.
 * Returns what was done, with IDs only; `stop` says why the run ended early. */
export async function pass({ dir = homeDir(), dry = false, fetcher, now = Date.now(), signal, claim = claimFile, lock = lockFile, passTime = PASS_TIME } = {}) {
  const begun = Date.now();
  const at = home(dir), sentDir = join(at, 'sent'), tokens = [], notes = [];
  const out = { at: new Date(now).toISOString(), sent: [], refused: [], unknown: [], waiting: 0, no_name: 0, notes, stop: null };
  const halt = (kind, say) => { out.stop = { kind, do: say }; notes.push(say); return hide(out, tokens); };
  const all = readRules(at), rules = all.rules.filter((r) => dry || hasYes(r));
  if (!dry && isOff(at)) return halt('off', 'sending is off - to start again, do a dry run and give your yes');
  if (!rules.length) return halt('no-rule', dry ? 'there is no rule yet - add one' : 'no rule has a yes, so nothing is sent - do a dry run, then give your yes');
  const ledger = dry ? { since: 0 } : readJson(join(sentDir, 'ledger.json')), { since } = ledger;
  const release = dry ? () => {} : lock(join(at, 'run.lock'), { stale: 3 * PASS_TIME });
  if (!release) { notes.push('another run is active, so this one did nothing'); return out; }
  try {
    if (!dry && !Number.isFinite(since)) throw fail('store', whyBlocked(ledger, {}));   // before any call
    const saved = await freshToken({ dir: at, fetcher, now, tokens, notes }), call = client(saved, fetcher);
    const blocked = !dry && whyBlocked(ledger, saved);
    if (blocked) throw fail('store', blocked);
    const me = await account(call, saved);
    const todo = new Map(), read = new Set();
    for (const media of new Set(rules.map((r) => r.media))) {
      const mine = rules.filter((r) => r.media === media);
      try {
        const more = () => notes.push(`the post of rule ${mine[0].id} has more than ${MAX_PAGES * 50} comments - older ones were not read`);
        for await (const page of pages(call, `${VERSION}${media}/comments`, { fields: 'id,text,timestamp,username,from' }, MAX_PAGES, more)) {
          let young = false;
          for (const c of page) {
            const time = Date.parse(c.timestamp);
            if (now - time < WINDOW) young = true;
            if (!/^\d{1,40}$/.test(c.id) || !(now - time < WINDOW) || time < since) continue;
            const fits = mine.filter((r) => hasKeyword(c.text, r.keyword));
            if (!fits.length || c.user || c.from?.id === me.id || [c.username, c.from?.username].some((n) => n && String(n).toLowerCase() === me.name.toLowerCase())) continue;
            const who = personKeys(c);   // the text of the comment ends here
            if (!who.length) out.no_name++; else todo.set(String(c.id), { id: String(c.id), time, who, fits: fits.map((r) => r.id) });
          }
          if (page.length && !young) break;   // newest first, so the next pages are older still
        }
        read.add(media);
      } catch (e) {
        if (e.kind !== 'gone') throw e;
        notes.push(`the comments of rule ${mine.map((r) => r.id).join(', ')} cannot be read - is the post still there?`);
      }
    }
    if (out.no_name) notes.push(`Instagram did not say who wrote ${out.no_name} comment(s), so they got no message - the app in the Meta dashboard possibly needs to be Live or to have Advanced Access`);
    const oldest = [...todo.values()].sort((a, b) => a.time - b.time);   // those get nearer to the end of their 7 days
    const claimOf = (id) => join(sentDir, `c-${id}.json`), personOf = (rule, who) => join(sentDir, `p-${rule}-${who}.json`);

    if (dry) {
      const seen = new Set(), would = new Map(rules.map((r) => [r.id, []]));
      for (const c of oldest) {
        const id = c.fits.find((f) => !c.who.some((w) => seen.has(f + w) || existsSync(personOf(f, w))));
        if (!id || existsSync(claimOf(c.id))) continue;
        c.who.forEach((w) => seen.add(id + w));
        would.get(id).push(c.id);
      }
      out.dry_run = true;
      out.rules = rules.map((r) => ({ ...show(at, r), would_send: would.get(r.id), ...(read.has(r.media) && { yes_code: printOf(r).slice(0, 8) }) }));
      changeRules(at, (now2) => { for (const r of now2.rules) { const was = rules.find((x) => x.id === r.id); if (was && read.has(r.media)) r.dry = printOf(was); } });
      return hide(out, tokens);
    }

    let hour = 0;
    // shortcut: every claim is looked at and none is ever deleted; delete claims of comments over 8 days old if a folder gets too big
    if (oldest.length) for (const f of readdirSync(sentDir)) if (f.startsWith('c-') && Date.now() - statSync(join(sentDir, f)).mtimeMs < HOUR) hour++;
    for (const [i, c] of oldest.entries()) {
      if (existsSync(claimOf(c.id))) continue;
      if (signal?.aborted) return halt('closed', 'stopped as asked; no message was cut off');
      if (isOff(at)) return halt('off', 'sending was turned off during the run');
      const current = readRules(at).rules;   // a rule that was changed or removed since the start sends no more
      const rule = c.fits.map((f) => current.find((r) => r.id === f)).find((r) => r && hasYes(r) && !c.who.some((w) => existsSync(personOf(r.id, w))));
      if (!rule) continue;
      const late = Date.now() - begun > passTime - 30_000;   // a call that is cut off by the end of the run would have an unknown result
      if (hour >= PER_HOUR || late) {
        out.waiting = oldest.slice(i).filter((x) => !existsSync(claimOf(x.id))).length;
        notes.push(late ? 'this run was long enough - the other comments wait for the next one' : `${PER_HOUR} messages in an hour is the most that this program sends - the others wait for a later run`);
        break;
      }
      const entry = { comment: c.id, rule: rule.id, at: new Date().toISOString() }, held = [];
      const drop = () => { for (const f of held.reverse()) rmSync(f, { force: true }); };   // the person first, the comment last
      const hold = (f) => { if (!claim(f, { ...entry, state: 'sending' })) return false; held.push(f); return true; };
      const mark = (state) => { try { writeFileSync(claimOf(c.id), JSON.stringify({ ...entry, state })); } catch { /* the claim stays, and status lists it */ } };
      try {
        if (!hold(claimOf(c.id))) continue;
        if (!c.who.every((w) => hold(personOf(rule.id, w)))) { drop(); continue; }
      } catch { drop(); return halt('store', `the record in ${sentDir} cannot be written, so nothing more is sent - is the disk full?`); }
      hour++;
      try {
        const got = await call(`${VERSION}${me.id}/messages`, {}, { body: { recipient: { comment_id: c.id }, message: { text: messageOf(rule) } } });
        if (!got.message_id && !got.recipient_id) throw fail('unknown', 'Instagram gave an answer that does not say if the message went out - see status', 'maybe');
        mark('sent');
        out.sent.push({ comment: c.id, rule: rule.id });
      } catch (e) {
        const row = { comment: c.id, rule: rule.id };
        if (e.kind === 'person' || e.kind === 'gone' || e.kind === 'other') {   // refused for good: it is not tried again, but this person can comment again
          mark('refused');
          held.shift(); drop();
          out.refused.push(row);
          if (e.kind === 'person') continue;
        } else if (e.sent === 'no') drop(); else { mark('unknown'); out.unknown.push(row); }   // an error of this program itself counts as unknown too
        return halt(e.kind ?? 'unknown', e.kind ? e.message : 'this program failed while a message was sent - see status');
      }
    }
    return hide(out, tokens);
  } catch (e) {
    if (e.kind && e.kind !== 'store') return halt(e.kind, e.message);
    out.stop = { kind: e.kind ?? 'other', do: e.kind ? hide(e.message, tokens) : 'this program failed - do a run and look at its message' };   // for status
    throw e;
  } finally {
    release();
    if (!dry) try { writeFileSync(join(at, 'last.json'), JSON.stringify({ at: out.at, stop: out.stop })); } catch { /* only for status */ }
  }
}

/** One pass each few minutes, until something needs the owner. */
export async function watch({ every = 5, print = (x) => console.log(JSON.stringify(x)), sleep = (ms, signal) => delay(ms, null, { signal }).catch(() => {}), signal, ...options } = {}) {
  if (!Number.isInteger(every) || every < 5 || every > 60) throw fail('use', '--every takes whole minutes from 5 to 60');
  let bad = 0;
  for (;;) {
    const got = await pass({ ...options, signal });
    if (got.sent.length || got.refused.length || got.unknown.length || got.notes.length) print(got);
    bad = got.sent.length ? 0 : bad;
    if (['unknown', 'gone', 'other'].includes(got.stop?.kind)) bad++;
    if (got.stop && got.stop.kind !== 'net' && (bad >= 3 || !['unknown', 'gone', 'other'].includes(got.stop.kind))) return got.stop;
    if (!signal?.aborted) await sleep(every * 60_000, signal);
    if (signal?.aborted) return { kind: 'closed', do: 'stopped as asked; no message was cut off' };
  }
}

export function status({ dir = homeDir(), now = Date.now() } = {}) {
  const at = home(dir), sentDir = join(at, 'sent'), saved = readJson(join(at, 'token.json')), last = readJson(join(at, 'last.json'));
  let rules, problem;
  try {
    rules = readRules(at).rules;
    if (rules.some(hasYes)) problem = whyBlocked(readJson(join(sentDir, 'ledger.json')), saved) ?? undefined;
  } catch (e) { rules ??= []; problem = e.message; }
  const count = { sent: 0, refused: 0, unknown: 0 }, look_at = [];
  for (const f of existsSync(sentDir) ? readdirSync(sentDir) : []) {
    const comment = /^c-(\d+)\.json$/.exec(f)?.[1];
    if (!comment) continue;
    const e = readJson(join(sentDir, f));
    if (e.state === 'sending' && now - Date.parse(e.at) < 2 * 60_000) continue;   // a run is at it
    const state = e.state === 'sent' || e.state === 'refused' ? e.state : 'unknown';
    count[state]++;
    if (state !== 'sent') look_at.push({ comment, state, at: e.at ?? null, post: rules.find((r) => r.id === e.rule)?.post ?? null });
  }
  return hide({
    sending: !isOff(at) && !problem && rules.some(hasYes), ...(problem && { problem }), rules: rules.map((r) => show(at, r)), messages: count,
    look_at, last_run: last.at ?? null, last_stop: last.stop?.do ?? null, login: isToken(saved.token) ? saved.kind ?? null : null,
    token: !isToken(saved.token) ? 'none stored' : saved.kind === 'unified-login' ? 'stored; the configuration in the Meta dashboard shows if it ends' : `stored; ends ${saved.expires_at?.slice(0, 10) ?? '60 days after it was made'}`,
  }, isToken(saved.token) ? [saved.token] : []);
}

const USAGE = `usage: insta-reply.mjs setup                       store the token; reads it from a hidden prompt or standard input
       insta-reply.mjs add --post <link> --keyword <word> --text <text> --link <https address>
       insta-reply.mjs run --dry-run               show each message and who would get it; sends nothing
       insta-reply.mjs yes <rule> <code>           the owner's yes for the message that the dry run showed
       insta-reply.mjs run                         one run
       insta-reply.mjs watch [--every 5]           a run each few minutes, 5 to 60; Ctrl+C stops it
       insta-reply.mjs list | status | remove <rule> | off
Prints JSON.`;

const GUIDE = `This token can read comments and send messages. In the Meta App Dashboard, open your app, then
go to "API setup with Unified login" (a new app) or "API setup with Instagram login" (an older one), select
Generate token, and give the permissions for comments and messages.
SKILL.md of insta-reply-loki has every step.
`;

async function main([command, ...rest]) {
  if (process.env.NODE_DEBUG) throw new Error('NODE_DEBUG is set, and with it Node can print the token - clear it, then run this again');
  if (command === 'setup' && rest.length) throw new Error('setup takes no argument. If you typed the token there, it can be in the shell history: make a new one');
  const options = { 'dry-run': { type: 'boolean' }, ...Object.fromEntries(['post', 'keyword', 'text', 'link', 'every'].map((k) => [k, { type: 'string' }])) };
  const takes = { setup: [0], add: [0, 'post', 'keyword', 'text', 'link'], run: [0, 'dry-run'], watch: [0, 'every'], yes: [2], remove: [1], list: [0], status: [0], off: [0] }[command];
  let given;
  try { given = parseArgs({ args: rest, options, allowPositionals: true }); } catch { /* its error repeats the argument */ }
  const words = given?.positionals ?? [], flags = given?.values ?? {};
  if (!given || !takes || words.length !== takes[0] || Object.keys(flags).some((k) => !takes.includes(k))) { console.error(USAGE); return 2; }
  const print = (x) => console.log(JSON.stringify(x, null, 1));
  if (command === 'setup') { if (process.stdin.isTTY) process.stderr.write(GUIDE); print(await setup(await readToken())); }
  else if (command === 'add') print(await add(flags));
  else if (command === 'yes') print(approve(...words));
  else if (command === 'remove') print(remove(words[0]));
  else if (command === 'list') print(list());
  else if (command === 'status') print(status());
  else if (command === 'off') print(off());
  else {
    const stop = new AbortController();   // Ctrl+C and a closed window end the program between two messages
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => stop.abort());
    if (command === 'run') {
      const got = await pass({ dry: !!flags['dry-run'], signal: stop.signal });
      print(got);
      return got.stop ? 1 : 0;
    }
    const every = flags.every === undefined ? 5 : Number(flags.every);
    console.error(`looking for comments every ${every} minutes while this window is open - Ctrl+C stops it`);
    const end = await watch({ every, signal: stop.signal });
    console.error('insta-reply: ' + end.do);
    return end.kind === 'closed' ? 0 : 1;
  }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (e) { console.error('insta-reply: ' + (e.kind || !e.code ? e.message : `a file of this skill cannot be used (${e.code})`)); process.exitCode = 2; }
}
