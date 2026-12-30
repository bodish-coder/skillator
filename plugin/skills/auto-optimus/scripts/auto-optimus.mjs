#!/usr/bin/env node
// auto-optimus: the parts of the skill that a machine decides. It never runs a test
// program or changes a ticket, and it writes one file only: the closing setting, on `setting auto|confirm`.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { selectTickets } from '../../tickets-zordon/scripts/shifu.mjs';

export const catalogueFile = '.skillator/test-catalogue.md';
export const settingFile = '.skillator/auto-optimus.md';
export const caseTypes = ['normal', 'empty', 'boundary', 'invalid', 'error', 'repeated', 'order', 'permissions', 'platform', 'original-bug'];
const usage = `usage: node auto-optimus.mjs <command>    (all but setting auto|confirm only read)
  discover                       list the test programs in the repo, and those the catalogue misses
  check                          compare ${catalogueFile} with the repo; exit 1 on a problem
  tickets [--app <name>] [IDs]   list the [%] tickets; with IDs, show the full rows
  setting                        show the closing setting
  setting auto|confirm           write it, only after the user in this session chose it
  ready <results.json>           decide which tickets are ready, failed, for a person or incomplete`;

// ---- repo files

// Windows looks for a bare program name in the current folder first, so find git on PATH.
function gitPath() {
  const name = process.platform === 'win32' ? 'git.exe' : 'git';
  const dir = (process.env.PATH ?? '').split(delimiter).find(d => isAbsolute(d) && existsSync(join(d, name)));
  if (!dir) throw new Error('git is not on PATH');
  return join(dir, name);
}

function git(cwd, ...args) {
  const result = spawnSync(gitPath(), ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(result.error?.message ?? result.stderr.trim());
  return result.stdout;
}

const repoFiles = repo => [...new Set(git(repo, 'ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0'))]
  // A submodule is one path in the list, and a folder on disk.
  .filter(file => file && statSync(join(repo, file), { throwIfNoEntry: false })?.isFile()).sort();

// ---- discover

const code = /\.(?:[cm]?[jt]sx?|py|sh|bash|ps1|cmd|bat|rb|go|rs|java|kt|cs|php|swift|dart|c|cc|cpp|lua|pl)$/i;
const testName = /(?:^|[-_.])(?:tests?|specs?|self-?test|e2e|smoke|bench(?:mark)?|simulat(?:e|or|ion)|fixtures?|mock|stub|check|validate|lint|probe|verify|evals?|gate|guard|harness|score|parity)(?=[-_.])|(?:Tests?|Spec)\.(?:java|kt|cs|swift|php)$/i;
const testFolder = /(?:^|\/)(?:tests?|__tests__|e2e|fixtures?|bench(?:es|marks?)?|simulat(?:ors?|ions?)|mocks?|stubs?|evals)\//i;
const documents = /\.(?:md|txt|html|pdf|png|jpe?g|gif|svg)$/i;
const testContent = /self-?test|#\[(?:cfg\()?(?:tokio::)?test\b|['"](?:node:test|vitest|@jest\/globals|@playwright\/test)['"]|^\s*(?:import|from) (?:unittest|pytest)\b/im;
const testScript = /^(?:test|bench|e2e|smoke|check|lint|verify)/;

/** Why a file can be a test program or a part of one; empty when it is neither. */
export function whyTest(file, read) {
  if (/^(?:\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.yml|azure-pipelines\.yml|Jenkinsfile|\.circleci\/config\.yml)$/.test(file)) return 'CI job';
  const name = file.slice(file.lastIndexOf('/') + 1);
  if (name === 'package.json') {
    let scripts;
    try { scripts = Object.keys(JSON.parse(read(file)).scripts ?? {}); } catch { return 'package.json that cannot be read'; }
    const found = scripts.filter(script => testScript.test(script));
    return found.length ? `package.json script: ${found.join(', ')}` : '';
  }
  if (/(?:^|\/)fixtures?\//i.test(file)) return 'fixture';
  if (testFolder.test(file) && !documents.test(name)) return 'in a test folder';
  if (!code.test(name)) return '';
  if (testName.test(name)) return 'test name';
  return testContent.test(read(file)) ? 'has or calls a self-test, or holds tests' : '';
}

export function discover(repo, files = repoFiles(repo)) {
  const read = file => readFileSync(join(repo, file), 'utf8');
  return files.flatMap(path => {
    // Another program can remove a file after git listed it.
    try { const why = whyTest(path, read); return why ? [{ path, why }] : []; }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  });
}

// ---- catalogue

const columns = ['Program', 'Run', 'Covers', 'Safe', 'Last result', 'Proved'];
const cells = line => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'));
const ticked = cell => [...cell.matchAll(/`([^`]+)`/g)].map(match => match[1]);

/** `* ` matches in one folder, `**` in all folders below. */
export function matcher(pattern) {
  const source = pattern.split(/(\*\*\/|\*\*|\*)/).map(part => part === '**/' ? '(?:.*/)?' : part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('');
  return new RegExp(`^${source}$`);
}

export function parseCatalogue(text) {
  const entries = [], excluded = [], problems = [];
  let table;
  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, index) => {
    if (!line.trim().startsWith('|')) { table = undefined; return; }
    const row = cells(line);
    if (row.every(cell => /^:?-+:?$/.test(cell))) return;
    if (!table) {
      table = row.join() === columns.join() ? entries : row.join() === 'Not a test program,Reason' ? excluded : null;
      return;
    }
    const at = `line ${index + 1}`;
    const paths = ticked(row[0]);
    if (!paths.length) { problems.push(`${at}: the first cell names no file in backticks`); return; }
    for (const path of paths) if (/\*/.test(path.split('/').slice(0, path.includes('**') ? 2 : 1).join('/'))) problems.push(`${at}: ${path} is too wide`);
    if (table === excluded) {
      if (row.length !== 2 || !row[1]) problems.push(`${at}: give a reason for ${paths[0]}`);
      excluded.push({ at, paths });
      return;
    }
    const [, run, covers, safe, last] = row;
    const command = ticked(run ?? '')[0];
    if (row.length !== columns.length || !command || !covers) problems.push(`${at}: ${paths[0]} needs ${columns.length} cells, with a run command in backticks and what it covers`);
    if (!/^(?:yes|no: .+)$/.test(safe ?? '')) problems.push(`${at}: Safe is "yes" or "no: <reason>"`);
    if (!/^(?:pass \d{4}-\d\d-\d\d(?:: .+)?|fail \d{4}-\d\d-\d\d: .+|not run: .+)$/.test(last ?? '')) problems.push(`${at}: Last result is "pass <date>", "fail <date>: <what>" or "not run: <reason>"`);
    entries.push({ at, paths, command, last });
  });
  return { entries, excluded, problems };
}

/** What a run command needs from the repo and does not find. Commands start in the repo root. */
export function missingTargets(command, repo, files) {
  let words = (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(word => word.replace(/^(["'])(.*)\1$/, '$2'));
  // Not a path: a redirection, a variable (A=b/c), an option, an absolute path, an address, a placeholder, a package (@scope/name) or a Go pattern (./...).
  const gone = words.map(word => word.replace(/::.*$/, '').replace(/^\.\//, '')).filter(word => (word.includes('/') || code.test(word)) && !/^\d*[<>]|^\w+=|^[-/<$@]|:\/\/|^[A-Za-z]:|\.\.\./.test(word))
    .filter(word => word.includes('*') ? !files.some(file => matcher(word).test(file)) : !existsSync(join(repo, word)));
  if (words[0] === 'npm') {
    words = words.flatMap(word => /^--(?:prefix|workspace)=/.test(word) ? word.split('=') : [word]);
    const at = words.findIndex(word => ['--prefix', '-C', '-w', '--workspace'].includes(word));
    const folder = at < 0 ? '.' : words[at + 1] ?? '.';
    const rest = words.slice(1).filter((word, i) => !word.startsWith('-') && !(at >= 0 && i === at));
    // A workspace can be a package name: its folder is then not in the command.
    if (/^(?:-w|--workspace)$/.test(words[at]) && !existsSync(join(repo, folder, 'package.json'))) return gone;
    if (!['run', 'run-script', 'test', 't', 'start'].includes(rest[0])) return gone; // npm exec, npm ci: no script
    const script = rest[0].startsWith('run') ? rest[1] : rest[0] === 't' ? 'test' : rest[0];
    let scripts = {};
    try { scripts = JSON.parse(readFileSync(join(repo, folder, 'package.json'), 'utf8')).scripts ?? {}; } catch { /* reported as a missing script */ }
    if (!scripts[script]) gone.push(`npm script ${script} in ${folder}`);
  }
  return gone;
}

export function checkCatalogue(repo, files = repoFiles(repo)) {
  const found = discover(repo, files);
  const path = join(repo, catalogueFile);
  if (!existsSync(path)) return { problems: [`${catalogueFile} does not exist`], missing: found, entries: [], found };
  const { entries, excluded, problems } = parseCatalogue(readFileSync(path, 'utf8'));
  if (!entries.length) problems.push('the catalogue has no entries');
  for (const { at, paths, command } of [...entries, ...excluded]) {
    for (const pattern of paths) if (!files.some(file => matcher(pattern).test(file))) problems.push(`${at}: ${pattern} is gone`);
    if (!command) continue;
    for (const target of missingTargets(command, repo, files)) problems.push(`${at}: the run command needs ${target}, which is gone`);
    if (/self-?test/i.test(command.replace(/\S*\/\S*/g, '')) && existsSync(join(repo, paths[0])) && !/self-?test/i.test(readFileSync(join(repo, paths[0]), 'utf8'))) problems.push(`${at}: ${paths[0]} has no self-test now`);
  }
  const known = [...entries, ...excluded].flatMap(row => row.paths.map(matcher));
  const missing = found.filter(({ path }) => !known.some(match => match.test(path)));
  for (const { path, why } of missing) problems.push(`no entry covers ${path} (${why})`);
  return { problems, missing, entries, found };
}

// ---- closing setting

/** Only a file whose one setting is exactly `close: auto` gives auto. All else gives confirm. */
export function closingSetting(repo) {
  let text;
  try { text = readFileSync(join(repo, settingFile), 'utf8'); }
  catch (error) { return { close: 'confirm', note: error.code === 'ENOENT' ? 'default, no setting file' : `setting file cannot be read: ${error.code}` }; }
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const value = lines.length === 1 ? /^close:\s*(auto|confirm)$/.exec(lines[0])?.[1] : undefined;
  return value ? { close: value, note: settingFile, chosen: true } : { close: 'confirm', note: `${settingFile} is not exactly one line "close: auto" or "close: confirm"` };
}

/** Write the user's choice. A rename puts the whole file there, or nothing. */
export function writeSetting(repo, value) {
  if (!['auto', 'confirm'].includes(value)) throw new Error('The setting is auto or confirm');
  const path = join(repo, settingFile);
  const part = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  try { writeFileSync(part, `close: ${value}\n`, { flag: 'wx' }); renameSync(part, path); }
  finally { rmSync(part, { force: true }); }
}

// ---- ready list

const text = value => typeof value === 'string' && value.trim() !== '';
const choice = /^(reuse|extend|repair|create): \S/;
const caseResult = /^(?:pass|fail|n\/a|open|open-central): \S/;
const ticketFields = ['id', 'noLive', 'items', 'background', 'replaced'];
const itemFields = ['text', 'from', 'kind', 'result', 'program', 'command', 'evidence', 'fault', 'control', 'choice', 'cases', 'run', 'controlRun', 'faultRun'];
/** The only reasons of a case that cannot occur which need no person. Another reason is a judgement. */
export const naReasons = { normal: [], empty: ['no input'], boundary: ['no limit'], invalid: ['no input'], error: ['no outside call'], repeated: ['no state'], order: ['no events'],
  permissions: ['no permission involved'], platform: ['one platform'], 'original-bug': ['not a bug ticket'] };
// Text never permits a close. These words only add a doubt, when the text says something else than the numbers.
const doubtWords = /\b(?:not|never|nobody|no one|none|nothing|n\/a|later|untested|unverified|skip\w*|cancel\w*|todo|tbd|maybe|probably|fail\w*|red|green|crash\w*|0 pass\w*|exit (?:code )?[1-9]\d*)\b/i;
// Words that say a person or a real thing must decide. A machine item that has one is never closed without a person.
const personWords = /\b(?:owner|person|human|by hand|by eye|live|real|phone|device|looks?|feels?|beautiful|nice|pretty|taste)\b/i;

// What ticket-meta puts after the text of a row: tags, the free notes behind a tag, and its own notes.
const rowEnd = new RegExp('(?:\\s*(?:'
  + '\\[(?:app|bench-tester|by|decide|decide-from|depends-on|live-tester|owner|priority|priority-rule|progress|session|src|tester|verified|work-history|working):[^\\]]*\\](?:\\s*(?:\\([^()]*\\)|@[\\w.-]+))*'
  + '|\\((?:testing:|verified |no live test:|blocked:|deferred:|@[\\w.]+-)[^()]*\\)))+\\s*$');

/** The "Done when" text of a board row, without the tags and notes after it; empty when it has none.
 * It is a label at the start of a sentence: "must not look done when the total is zero" is not one. */
export function doneWhen(line) {
  const start = [/(?<=^|[.;:!?)\]*`"'—–-]\s+)(?:Done[- ]when\b:?|done[- ]when:|[Dd]one\s*=)\s*/, /(?<=[.;:!?)\]]\s+)Done:\s+/].map(form => form.exec(line)).filter(Boolean).sort((a, b) => a.index - b.index)[0];
  return start ? line.slice(start.index + start[0].length).replace(rowEnd, '').trim() : '';
}

/** The parts of `whole` that no quote covers. Joining words and punctuation do not count. */
export function uncovered(whole, quotes) {
  const covered = new Array(whole.length).fill(false);
  for (const quote of quotes) for (let at = whole.indexOf(quote); quote && at >= 0; at = whole.indexOf(quote, at + 1)) covered.fill(true, at, at + quote.length);
  return whole.split('').map((char, i) => covered[i] ? '\0' : char).join('').split(/\0+/)
    .map(part => part.replace(/^(?:[^\p{L}\p{N}]+|(?:and|or|then|also|plus|with|the|a)\b)+/iu, '').trim()).filter(Boolean);
}

/** True when `quote` is one whole part of the promise: at least two words, from one border to the next, and no second part in it. */
function wholePart(promise, quote) {
  if ((quote.match(/[\p{L}\p{N}]+/gu) ?? []).length < 2 || /[;.!?]\s+\S|,?\s(?:and|or)\s/i.test(quote)) return false;
  for (let at = promise.indexOf(quote); at >= 0; at = promise.indexOf(quote, at + 1)) {
    const before = promise.slice(0, at), after = promise.slice(at + quote.length);
    if (/(?:^|[.,;:!?()[\]"'`—–]\s*|\s-\s|(?:^|\s)(?:and|or|then|also|plus|with|the|an?|that)\s)$/i.test(before) && (/[.,;:!?)]$/.test(quote) || /^\s*(?:$|[.,;:!?()[\]"'`—–]|-\s|(?:and|or|then|also|plus|with)\s)/i.test(after))) return true;
  }
  return false;
}

/** What is missing from the evidence of one machine item. */
function gaps(item, program) {
  const missing = [];
  if (!program(item.program)) missing.push('a program that is in the catalogue and in the repo');
  for (const key of ['command', 'evidence', 'fault', 'control']) if (!text(item[key])) missing.push(key);
  if (!choice.test(item.choice ?? '')) missing.push('choice');
  if (!['pass', 'fail'].includes(item.result)) missing.push('result pass or fail');
  for (const field of Object.keys(item)) if (!itemFields.includes(field)) missing.push(`a known field: unknown field ${field}`);
  for (const type of Object.keys(item.cases ?? {})) if (!caseTypes.includes(type)) missing.push(`a known case: unknown case ${type}`);
  const cases = caseTypes.filter(type => !text(item.cases?.[type]) || !caseResult.test(item.cases[type]));
  if (cases.length) missing.push(`cases with "pass: ..", "fail: ..", "open: <what is not tested>", "open-central: <what is not tested>" or "n/a: <reason>": ${cases.join(', ')}`);
  if (/^(?:n\/a|open)/.test(item.cases?.normal ?? '')) missing.push('a normal case, which always applies');
  return missing;
}

/** The numbers of one run, or nothing when they are not four whole numbers. */
const runOf = run => run && typeof run === 'object' && Object.keys(run).sort().join() === 'exit,fail,pass,skipped' && Object.values(run).every(n => Number.isSafeInteger(n) && n >= 0) ? run : undefined;
const cleanRun = run => runOf(run) && run.exit === 0 && run.pass >= 1 && run.fail === 0 && run.skipped === 0;

/** What in one proved machine item does not permit to close a ticket without a person. */
function doubts(item, id, promise, program, source) {
  const why = [];
  for (const name of ['run', 'controlRun']) if (!cleanRun(item[name])) why.push(`${name} is not a clean run with exit 0, pass 1 or more, fail 0 and skipped 0: ${JSON.stringify(item[name])}`);
  if (!(runOf(item.faultRun) && (item.faultRun.exit > 0 || item.faultRun.fail > 0))) why.push(`faultRun does not show a failure: ${JSON.stringify(item.faultRun)}`);
  if (program(item.program) !== 'pass') why.push(`the last result of ${item.program} in the catalogue is not a pass`);
  for (const type of caseTypes) {
    const [, word, reason] = /^(pass|n\/a): (.*)$/s.exec(item.cases[type]) ?? [];
    if (word === 'pass') {
      const test = /^"([^"]*)"$/.exec(reason)?.[1] ?? '';
      if (test.trim().length < 8 || !source(item.program).includes(test)) why.push(`case ${type} does not quote the name of a test in ${item.program}: ${reason}`);
    } else if (word === 'n/a' && (!naReasons[type].includes(reason) || (type === 'original-bug' && /^B\d/.test(id)))) why.push(`a person must judge why case ${type} does not apply: ${reason}`);
  }
  for (const name of ['evidence', 'control', 'fault']) if (doubtWords.test(item[name].replace(/\b0 (?:fail\w*|skip\w*|cancel\w*|todo)\b/gi, ''))) why.push(`read the ${name}: ${item[name]}`);
  if (promise && !wholePart(promise, item.from)) why.push(`the quote is not one whole part of Done when: ${item.from}`);
  if (personWords.test(`${item.text} ${item.from ?? ''} ${item.evidence}`)) why.push(`can need a person: ${item.text}`);
  return why;
}

// The only tags and notes of a row that say nothing against closing it. The one note is the session that holds the ticket.
const quietTags = /\[(?:(?:app|src|priority|priority-rule|owner|tester|by|session|working|work-history): [^[\]]*|verified: PASS \d{4}-\d\d-\d\d|progress: (?:[^[\]]* )?left: nothing)\]|\(@[\w.-]+(?::[\w.-]*)*\)/g;

/** The first tag or note of the row that can say something against closing it. */
function rowDoubt(line, promise) {
  const end = line.indexOf(promise) + promise.length;
  const left = line.slice(end).replace(quietTags, '').trim();
  // In the text before the tags, brackets are normal; only the form of a tag or a note counts.
  return left || /[[(][a-z][a-z -]*:[^\])]*[\])]?/i.exec(line.slice(0, end).replace(quietTags, ''))?.[0];
}

/** Decide one ticket. `close` is "auto" only when no rule asks for a person.
 * `program` gives the last result of a catalogue program (pass, fail or not run), and nothing for another file. `source` gives its text. */
export function judge(ticket, rows, setting, program, source) {
  const { id, items, noLive, background = [], replaced = [] } = ticket;
  const answer = (status, why = []) => ({ id, status, why, close: 'no' });
  if (rows.length !== 1) return answer('incomplete', ['it is not one [%] ticket on the board']);
  if (!Array.isArray(items) || !items.length) return answer('incomplete', ['no Done-when items']);
  const failed = items.filter(item => item?.result === 'fail' || Object.values(item?.cases ?? {}).some(value => /^\s*fail/i.test(value)));
  if (failed.length) return answer('failed', failed.map(item => `${item.text}: ${item.evidence ?? 'no evidence'}`));
  const incomplete = items.flatMap((item, i) => {
    if (!text(item?.text)) return [`item ${i + 1}: no text`];
    if (item.kind === 'person') return [];
    if (item.kind !== 'machine') return [`${item.text}: kind is machine or person`];
    const missing = gaps(item, program);
    return missing.length ? [`${item.text}: missing ${missing.join('; ')}`] : [];
  });
  for (const field of Object.keys(ticket)) if (!ticketFields.includes(field)) incomplete.push(`unknown field ${field}`);
  if (!['system-test', 'not-possible'].includes(noLive)) incomplete.push('noLive is system-test or not-possible');
  const promise = doneWhen(rows[0].line);
  if (!Array.isArray(background) || !background.every(text)) incomplete.push('background is a list of quotes');
  else if (!Array.isArray(replaced) || !replaced.every(part => text(part?.from) && /^[A-Z]{1,3}\d+[a-z]?$/.test(part.by) && (!promise || promise.includes(part.from)))) incomplete.push('replaced is a list of { "from": an exact quote, "by": the newer ticket ID }');
  else if (promise) {
    for (const item of items) if (!text(item?.from) || !promise.includes(item.from)) incomplete.push(`${item?.text}: "from" is not an exact quote from the Done when of the ticket`);
    for (const part of uncovered(promise, [...items.map(item => item?.from), ...background, ...replaced.map(part => part.from)].filter(text))) incomplete.push(`no item for this part of Done when: ${part}`);
  }
  if (incomplete.length) return answer('incomplete', incomplete);
  const why = replaced.map(part => `replaced by ${part.by}: ${part.from}`);
  for (const item of items) for (const [type, value] of Object.entries(item.cases ?? {})) if (/^open: /.test(value)) why.push(`not tested: ${item.text}: ${type}, ${value.slice(6)}`);
  // The exact steps of the report are the promise of a bug ticket, so they are always central.
  const central = items.flatMap(item => Object.entries(item.cases ?? {}).filter(([type, value]) => /^open-central: /.test(value) || (type === 'original-bug' && /^open: /.test(value)))
    .map(([type, value]) => `${item.text}: ${type}, ${value.replace(/^\S+ /, '')}`));
  const person = items.filter(item => item.kind === 'person');
  if (person.length || central.length) return answer('person', [...person.map(item => item.text), ...central, ...why]);
  const tag = promise && rowDoubt(rows[0].line, promise);
  if (tag) why.push(`the row has a tag or a note that a person must read: ${tag}`);
  if (!promise) why.push('the ticket has no Done when: compare the items with the ticket');
  for (const part of background) why.push(`left out as background: ${part}`);
  for (const item of items) why.push(...doubts(item, id, promise, program, source));
  return { id, status: 'ready', why, close: setting === 'auto' && !why.length ? 'auto' : 'confirm', command: `tested ${id} pass --no-live ${noLive}` };
}

export function readyList(tickets, board, setting, program, source = () => '') {
  if (!Array.isArray(tickets) || !tickets.length) throw new Error('The results file is a list of tickets: [{"id", "noLive", "items": [..]}]');
  const ids = tickets.map(ticket => ticket?.id);
  const bad = ids.find((id, i) => !/^[A-Z]{1,3}\d+[a-z]?$/.test(id ?? '') || ids.indexOf(id) !== i);
  if (bad !== undefined || ids.includes(undefined)) throw new Error(`Bad or repeated ticket ID: ${bad}`);
  const testing = selectTickets(board, 'analyse', ids).tickets.filter(row => row.state === 'Testing');
  return tickets.map(ticket => judge(ticket, testing.filter(row => row.id === ticket.id), setting, program, source));
}

// ---- output

const line = value => String(value).replace(/\s+/g, ' ').trim();

function printReady(repo, file) {
  const files = repoFiles(repo);
  const { entries, problems } = checkCatalogue(repo, files);
  // A catalogue with a problem can name a program that is gone, so nothing closes on its word.
  const setting = closingSetting(repo);
  // A yes counts from the next run: results that are older than the yes, or of the same moment, wait for a person.
  const old = setting.close === 'auto' && statSync(file).mtimeMs <= statSync(join(repo, settingFile)).mtimeMs;
  const { close, note } = problems.length ? { close: 'confirm', note: `the catalogue has ${problems.length} problems, run check` }
    : old ? { close: 'confirm', note: 'these results are older than the yes of the user' } : setting;
  const program = path => {
    const last = files.includes(path) ? entries.filter(row => row.paths.some(pattern => matcher(pattern).test(path))).map(row => /^(?:pass|fail|not run)/.exec(row.last)?.[0] ?? 'not run') : [];
    return last.find(result => result !== 'pass') ?? last[0];
  };
  const tickets = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const results = readyList(tickets, readFileSync(join(repo, 'TICKETS.md'), 'utf8'), close, program, path => readFileSync(join(repo, path), 'utf8'));
  console.log(`close: ${close} (${note})`);
  const section = (title, rows, show) => {
    console.log(`\n${title}: ${rows.length}`);
    for (const row of rows) { console.log(`  ${row.id}${show ? `  ticket-meta ${row.command}` : ''}`); for (const why of row.why) console.log(`      ${line(why)}`); }
  };
  section('Close now', results.filter(row => row.close === 'auto'), true);
  section('Ready to confirm by a person', results.filter(row => row.close === 'confirm'), true);
  section('Needs a person to check', results.filter(row => row.status === 'person'));
  section('Failed', results.filter(row => row.status === 'failed'));
  section('Incomplete, not proved', results.filter(row => row.status === 'incomplete'));
  const counts = { reuse: 0, extend: 0, repair: 0, create: 0 };
  for (const item of tickets.flatMap(ticket => Array.isArray(ticket.items) ? ticket.items : [])) { const kind = choice.exec(item?.choice ?? '')?.[1]; if (kind) counts[kind]++; }
  console.log(`\nChecks by choice: ${Object.entries(counts).map(([kind, n]) => `${kind} ${n}`).join(', ')}`);
  if (!setting.chosen && results.some(row => row.status === 'ready')) console.log('\nAsk the user one time: may proved tickets in this repo close by themselves from now on? No valid setting file exists.');
}

function printTickets(repo, args) {
  const at = args.indexOf('--app');
  const app = at < 0 ? undefined : args.splice(at, 2)[1];
  if (at >= 0 && !app) throw new Error('--app needs a name');
  const { tickets, unavailable } = selectTickets(readFileSync(join(repo, 'TICKETS.md'), 'utf8'), 'analyse', args);
  const apps = row => (/\[app:\s*([^\]]*)\]/.exec(row)?.[1] ?? '').split(',').map(name => name.trim());
  const rows = tickets.filter(row => row.state === 'Testing' && (!app || apps(row.line).includes(app)));
  for (const row of rows) console.log(args.length ? row.line : `${row.id}  [${apps(row.line)}]  ${/\[verified:[^\]]*\]/.exec(row.line)?.[0] ?? ''}  ${line(row.line.replace(/^\s*- \[.\]\s+\S+\s+\S\s+/, '')).slice(0, 100)}`);
  const others = [...unavailable, ...tickets.filter(row => args.length && row.state !== 'Testing').map(row => row.id)];
  console.log(`${rows.length} [%] tickets${others.length ? `; not in [%]: ${others.join(', ')}` : ''}`);
}

function main([command, ...args]) {
  if (!command || ['help', '--help', '-h'].includes(command)) { console.log(usage); return; }
  const repo = git(process.cwd(), 'rev-parse', '--show-toplevel').trim();
  if (command === 'discover') {
    const { found, missing } = checkCatalogue(repo);
    for (const row of found) console.log(`${missing.includes(row) ? 'MISSING' : 'listed '}  ${row.path}  (${row.why})`);
    console.log(`${found.length} files, ${missing.length} not in the catalogue`);
  } else if (command === 'check') {
    const { problems, entries, found } = checkCatalogue(repo);
    for (const problem of problems) console.log(problem);
    console.log(`${entries.length} entries, ${found.length} test files, ${problems.length} problems`);
    if (problems.length) process.exitCode = 1;
  } else if (command === 'tickets') printTickets(repo, args);
  else if (command === 'setting' && args.length < 2) { if (args.length) writeSetting(repo, args[0]); const { close, note } = closingSetting(repo); console.log(`close: ${close} (${note})`); }
  else if (command === 'ready' && args.length === 1) printReady(repo, args[0]);
  else throw new Error(usage);
}

const isMain = process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href.toLowerCase() === import.meta.url.toLowerCase();
if (isMain) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
