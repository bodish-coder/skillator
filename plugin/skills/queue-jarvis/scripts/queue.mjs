#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fchmodSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const statuses = { ' ': 'pending', '~': 'in-progress', c: 'coded', '!': 'blocked', '?': 'decide', '%': 'dev', b: 'bench', '^': 'live', v: 'dev', '>': 'deferred', x: 'done', '-': 'cancelled' };
// F218: no verified status - a legacy [v] row reads as dev; a verdict is the [verified: ..] tag
// F262: [%] is dev testing, [b] is bench testing, both open
const open = new Set(['pending', 'in-progress', 'coded', 'blocked', 'decide', 'dev', 'bench', 'live']);
const types = { B: 'bug', F: 'feature', A: 'agent-found', D: 'documentation' };
const fields = ['id', 'app', 'src', 'owner', 'type', 'status', 'severity', 'release', 'depends-on'];
const metadata = /[ \t]*\[(app|src|priority|priority-rule|severity|release|depends-on|owner|decide|decide-from|by|session|tester|bench-tester|live-tester|working|work-history|progress|verified):[ \t]*([^\]\r\n]*)\]/gi;
// B52: a line's tag area - the trailing run of known [key: value] tags, (..) notes, **Done ..** stamps,
// bare @handles and a "Plan: S<n>" pointer, each standing alone; scanned from the end, the first other
// token ends it. Tags count only there, so example tags in the description stay text. The same rule as
// the ops board's lineTags (hooks/lib/board.ts) and ticket-meta sh/ps1.
const areaTag = /^\[(app|src|priority|priority-rule|severity|release|depends-on|decide|decide-from|owner|session|tester|bench-tester|live-tester|by|working|work-history|progress|verified):[^\]]*\]$/i;
const areaWord = /(?:\*\*(?:Done|Cancelled) (?:[^*]|\*[^*])*\*\*|@[A-Za-z0-9_.-]+|Plan: S[0-9]+\.?)$/;
function areaTagStarts(s) {
  const starts = new Set();
  for (let e = s.length; ;) {
    while (e > 0 && (s[e - 1] === ' ' || s[e - 1] === '\t' || s[e - 1] === '\r')) e--;
    if (!e) break;
    let b = -1, isTag = false;
    if (s[e - 1] === ']') { const i = s.lastIndexOf('[', e - 1); if (i >= 0 && areaTag.test(s.slice(i, e))) { b = i; isTag = true; } }
    else if (s[e - 1] === ')') { for (let i = e - 1, d = 0; i >= 0; i--) { if (s[i] === ')') d++; else if (s[i] === '(' && --d === 0) { b = i; break; } } }
    else b = areaWord.exec(s.slice(0, e))?.index ?? -1;
    if (b < 0 || (b > 0 && s[b - 1] !== ' ' && s[b - 1] !== '\t')) break;
    if (isTag) starts.add(b);
    e = b;
  }
  return [...starts].reverse();
}
// The tag matches of a row body, in the tag area only, in line order - each read at its own start (with the
// blanks before it, as metadata has them), so an unclosed `[owner:` in the description cannot swallow a real tag.
const metadataAt = new RegExp(metadata.source, 'iy');
const tagsOf = body => areaTagStarts(body).map(b => {
  let s = b;
  while (s > 0 && (body[s - 1] === ' ' || body[s - 1] === '\t')) s--;
  metadataAt.lastIndex = s;
  return metadataAt.exec(body);
}).filter(Boolean);
const row = /^(\uFEFF?[ \t]*- \[([ ~!?%v^cbx>-])\][ \t]+([A-Z]{1,3}\d+[a-z]?)(?:[ \t]+\(was[ \t]+[A-Z]{1,3}\d+[a-z]?\))?[ \t]*[—–-][ \t]*)(.*)$/;
const levels = ['P1', 'P2', 'P3', 'P4', 'P5'];
const tokenPattern = /^[a-f0-9]{64}$/;
const usage = `Queue Jarvis
  assign [--preview]   Fill missing owners, testers and priorities from team rules.
  list [selector ...]
  preview P1|P2|P3|P4|P5 selector ...
  apply <preview-token> P1|P2|P3|P4|P5 selector ...
  auto-preview [selector ...]
  auto-apply <preview-token> [selector ...]
  rules list
  rules add P1|P2|P3|P4|P5 field=value[,value...] ...
  rules add severity critical|high|medium|low field=value[,value...]|words=a,b ...
  rules edit <n> P1|P2|P3|P4|P5 field=value[,value...] ... [--rev <revision>]
  rules remove <n> [--rev <revision>]
  rules preview
  rules apply <preview-token>
  auto log|pending|start <ID>...   auto pick [ID...]
  aging
  Selectors: ${fields.map(field => `${field}=value`).join(' ')}`;

const clean = value => value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
const color = (code, value) => process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb'
  ? `\u001b[${code}m${value}\u001b[0m` : value;
const heading = state => color(96, `Queue Jarvis | ${state}`);

function ticketRows(lines) {
  return lines.flatMap((line, index) => {
    if (index % 2) return [];
    // B49: CRLF is the separator, so a CR left here is a stray one - read it as part of the row; a rewrite drops it
    const match = row.exec(line.replace(/\r/g, ''));
    if (!match) return [];
    const [, prefix, status, id, body] = match;
    const tags = tagsOf(body);
    const attributes = new Map(tags.map(tag => [tag[1].toLowerCase(), tag[2].trim().toLowerCase()]));
    attributes.set('id', id.toLowerCase());
    attributes.set('status', statuses[status]);
    attributes.set('type', types[/^[A-Z]+/.exec(id)[0]] ?? '');
    const label = clean(tags.length ? body.slice(0, tags[0].index) : body) || id;
    const priority = attributes.get('priority')?.toUpperCase();
    return [{ id, index, prefix, body, tags, attributes, label, priority: levels.includes(priority) ? priority : null }];
  });
}

function parseSelectors(args) {
  return args.map(arg => {
    const match = /^([a-z-]+)=(.+)$/i.exec(arg.trim());
    if (!match || !match[2].trim() || /[\p{Cc}\p{Cf}]/u.test(arg)) throw new Error(`Expected selector key=value: ${clean(arg)}`);
    const key = match[1].toLowerCase();
    const value = match[2].trim().toLowerCase();
    if (!fields.includes(key)) throw new Error(`Unknown selector ${key}. Choose from ${fields.join(', ')}.`);
    if (key === 'status' && !Object.values(statuses).includes(value)) throw new Error(`Unknown status: ${value}`);
    if (key === 'type' && !Object.values(types).includes(value)) throw new Error(`Unknown ticket type: ${value}`);
    return [key, value];
  });
}

function repoRoot(currentWorktree) {
  if (currentWorktree) {
    const result = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
    if (result.error || result.status !== 0 || !result.stdout.trimEnd()) throw new Error('Run Queue Jarvis inside a Git checkout.');
    return result.stdout.trimEnd();
  }
  const result = spawnSync('git', ['worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error('Run Queue Jarvis inside a Git checkout.');
  const [main, ...info] = result.stdout.split('\0');
  if (!main.startsWith('worktree ') || info[0] === 'bare') throw new Error('The main Git checkout is unavailable.');
  return main.slice('worktree '.length);
}
const boardPath = currentWorktree => join(repoRoot(currentWorktree), 'TICKETS.md');
const rulesPath = root => join(root, '.skillator', 'priority-rules.md');

function boardSnapshot(path) {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error('TICKETS.md must be a regular file.');
  const bytes = readFileSync(path);
  const lines = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).split(/(\r\n|\n)/);
  return { mode: stat.mode & 0o777, bytes, lines };
}

function fieldMatches(attributes, key, value) {
  const actual = attributes.get(key) ?? '';
  if (key === 'app' || key === 'depends-on') return actual.split(',').some(item => item.trim() === value);
  return actual === value;
}

function matching(tickets, selectors) {
  const explicitStatus = selectors.some(([key]) => key === 'status' || key === 'id');
  return tickets.filter(({ attributes }) => (explicitStatus || open.has(attributes.get('status')))
    && selectors.every(([key, value]) => fieldMatches(attributes, key, value)));
}

function previewToken(path, bytes, priority, selectors) {
  const canonical = [...new Set(selectors.map(([key, value]) => `${key}=${value}`))].sort();
  return createHash('sha256').update(JSON.stringify([path, priority, canonical])).update(bytes).digest('hex');
}

// A253: rule (the rules-apply rule number) writes the [priority-rule: N] marker after the priority;
// without it the marker goes - the priority is then hand-set.
function updateLine(ticket, priority, rule) {
  const { prefix } = ticket;
  const body = ticket.body.replace(/[ \t]*\[priority-rule:[^\]\r\n]*\]/gi, '');
  const tags = tagsOf(body);
  const set = `[priority: ${priority}]` + (rule ? ` [priority-rule: ${rule}]` : '');
  const current = tags.find(tag => tag[1].toLowerCase() === 'priority');
  if (current) {
    const leading = current[0].match(/^[ \t]*/)[0];
    return prefix + body.slice(0, current.index) + leading + set + body.slice(current.index + current[0].length);
  }
  return prefix + insertTag(body, set);
}

// A new tag goes after [app:]/[src:], else before the first tag or the trailing notes.
function insertTag(body, set) {
  const tags = tagsOf(body);
  const anchor = tags.filter(tag => ['app', 'src'].includes(tag[1].toLowerCase())).at(-1);
  const trailingNote = /(?:[ \t]+\([^()]*\))+[ \t]*$/.exec(body);
  const end = anchor ? anchor.index + anchor[0].length : tags[0]?.index ?? trailingNote?.index ?? body.trimEnd().length;
  return body.slice(0, end) + ' ' + set + body.slice(end);
}

function replaceBoard(path, contents, mode, was) {
  const temp = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(temp, 'wx', mode);
  try {
    try {
      writeFileSync(fd, contents);
      if (process.platform !== 'win32') fchmodSync(fd, mode);
    } finally { closeSync(fd); }
    // A305: a run that slept past the lock's limit has lost it (the rule: relay-morpheus LOCK_BOARD_S)
    let holder = '';
    try { if (held) holder = readFileSync(held.lock, 'utf8'); } catch { /* A290: the breaker is done already */ }
    if ((held && holder !== held.owner) || !was.equals(readFileSync(path))) throw new Error(`Another program took the lock or changed ${basename(path)} meanwhile. Nothing was written; run it again.`);
    renameSync(temp, path);
  } catch (error) { unlinkSync(temp); throw error; }
}

let held;   // the lock withLock holds, and our name in it
function withLock(path, busy, action) {
  const lock = `${path}.lock`;
  let fd;
  try { fd = openSync(lock, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(busy);
    throw error;
  }
  const owner = `${process.pid} queue-jarvis ${randomUUID()}\n`;
  try { writeFileSync(fd, owner); }
  catch (error) { closeSync(fd); unlinkSync(lock); throw error; }
  closeSync(fd);
  held = { lock, owner };
  try { return action(); }
  finally {
    held = undefined;
    try { if (readFileSync(lock, 'utf8') === owner) unlinkSync(lock); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

// plan(tickets) -> { changes: [{ ticket, level }], rule, selectors, done }
function apply(path, token, plan) {
  withLock(path, 'TICKETS.md is locked by another board edit. Retry after it finishes.', () => {
    const { bytes, lines, mode } = boardSnapshot(path);
    const { changes, rule, selectors, done } = plan(ticketRows(lines));
    if (previewToken(path, bytes, rule, selectors) !== token) throw new Error('The board or rule changed. Run a new preview before applying.');
    for (const { ticket, level, rule } of changes) lines[ticket.index] = updateLine(ticket, level, rule?.n);
    if (changes.length) replaceBoard(path, lines.join(''), mode, bytes);
    console.log(`${heading('Applied')}\n${changes.length} ticket(s) ${done}.`);
  });
}
const manualPlan = (priority, selectors) => tickets => ({
  changes: plannedChanges(tickets, selectors, priority).map(ticket => ({ ticket, level: priority })),
  rule: priority, selectors, done: 'updated to ' + priority,
});
const automaticPlan = selectors => tickets => {
  const changes = automaticChanges(tickets, selectors);
  return { changes, rule: automaticRule(changes), selectors, done: 'assigned a priority' };
};

function validateMatches(tickets, matches) {
  const seen = new Set();
  const duplicates = new Set();
  for (const { id } of tickets) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  for (const ticket of matches) {
    if (duplicates.has(ticket.id)) throw new Error(`Duplicate ticket ID ${ticket.id}. Resolve it before changing priority.`);
    if (ticket.tags.filter(tag => tag[1].toLowerCase() === 'priority').length > 1) {
      throw new Error(`Ticket ${ticket.id} has duplicate priority tags. Resolve them before changing priority.`);
    }
  }
}

function plannedChanges(tickets, selectors, priority) {
  const matches = matching(tickets, selectors);
  validateMatches(tickets, matches);
  // A253: a same-level ticket still carrying the rule marker changes too - the marker goes
  return matches.filter(ticket => ticket.priority !== priority || ticket.attributes.has('priority-rule'));
}

const severityPriority = new Map([
  ['critical', 'P1'], ['high', 'P2'], ['medium', 'P3'], ['low', 'P4'], ['trivial', 'P5'],
]);

function suggestedPriority({ attributes }) {
  const explicit = severityPriority.get(attributes.get('severity'));
  if (explicit) return explicit;
  if (attributes.get('verified')?.startsWith('pass')) return 'P5';
  if (attributes.get('type') === 'bug') return 'P2';
  if (attributes.get('type') === 'feature' || attributes.get('status') === 'in-progress') return 'P3';
  return 'P4';
}

function automaticChanges(tickets, selectors) {
  const eligible = tickets.filter(({ attributes }) => open.has(attributes.get('status')) && !attributes.has('priority'));
  const matches = matching(eligible, selectors);
  validateMatches(tickets, matches);
  return matches.map(ticket => ({ ticket, level: suggestedPriority(ticket) }));
}

const automaticRule = changes => ['auto', ...changes.map(({ ticket, level }) => [ticket.id, level])];

function automaticPreview(path, selectors) {
  const { bytes, lines } = boardSnapshot(path);
  const changes = automaticChanges(ticketRows(lines), selectors);
  console.log(`${heading('Auto-assign preview')}\n${changes.length} ticket(s) would change.`);
  console.log(levels.map(level => `${level}: ${changes.filter(change => change.level === level).length}`).join(' · '));
  for (const { ticket, level } of changes) console.log(`${ticket.id.padEnd(8)} Unranked -> ${level}   ${ticket.label}`);
  if (changes.length) console.log(`Preview token: ${previewToken(path, bytes, automaticRule(changes), selectors)}`);
}

const ruleLine = /^[-*][ \t]+(P[1-5])[ \t]*:[ \t]*(\S.*)$/i;
// F217: a severity rule - same file and grammar, plus words= (any of those words in the row text)
const severityLine = /^(?:[-*][ \t]+)?severity[ \t]+(critical|high|medium|low)[ \t]*:[ \t]*(\S.*)$/i;
const severities = ['critical', 'high', 'medium', 'low'];
const rulesHeader = [
  '# Priority rules',
  '# One rule per line:  - P1: type=bug app=a,b,c',
  '# Conditions in a rule are AND-ed. A comma means any of. Rules of the same level are OR-ed.',
  '# A ticket matching several levels gets the highest. Apply with: queue.mjs rules preview',
];

function parseConditions(parts, severity) {
  const seen = new Set();
  return parts.map(part => {
    const match = /^([a-z-]+)=(.*)$/i.exec(part.trim());
    if (!match || /[\p{Cc}\p{Cf}]/u.test(part)) throw new Error(`Expected field=value: ${clean(part)}`);
    const key = match[1].toLowerCase();
    if (!fields.includes(key) && !(severity && key === 'words')) throw new Error(`Unknown field ${key}. Choose from ${fields.join(', ')}${severity ? ', words' : ''}.`);
    if (seen.has(key)) throw new Error(`Field ${key} is repeated. Put its values in one comma list.`);
    seen.add(key);
    const values = [...new Set(match[2].split(',').map(value => value.trim().toLowerCase()).filter(Boolean))];
    if (!values.length) throw new Error(`Field ${key} needs a value.`);
    for (const value of values) {
      if (key === 'status' && !Object.values(statuses).includes(value)) throw new Error(`Unknown status: ${value}`);
      if (key === 'type' && !Object.values(types).includes(value)) throw new Error(`Unknown ticket type: ${value}`);
    }
    return [key, values];
  });
}

const ruleText = ({ level, conditions }) => `${severities.includes(level) ? 'severity ' : ''}${level}: ${conditions.map(([key, values]) => `${key}=${values.join(',')}`).join(' ')}`;
const ruleIdentity = ({ level, conditions }) => JSON.stringify([level, conditions.map(([key, values]) => [key, [...values].sort()]).sort()]);

function rulesSnapshot(path) {
  let stat;
  try { stat = lstatSync(path); }
  catch (error) {
    if (error.code === 'ENOENT') return { mode: 0o644, bytes: Buffer.alloc(0), lines: [''], missing: true };
    throw error;
  }
  if (!stat.isFile()) throw new Error('priority-rules.md must be a regular file.');
  const bytes = readFileSync(path);
  const lines = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).split(/(\r\n|\n)/);
  return { mode: stat.mode & 0o777, bytes, lines, missing: false };
}
const revisionOf = bytes => createHash('sha256').update(bytes).digest('hex');

// lines: the split-with-separators array; even indexes are lines.
function parseRules(lines) {
  const rules = [], invalid = [], severityRules = [];
  lines.forEach((raw, index) => {
    if (index % 2) return;
    const text = raw.replace(/^﻿/, '').trim();
    if (!text || text.startsWith('#')) return;
    try {
      const severity = severityLine.exec(text);
      if (severity) {
        const conditions = parseConditions(severity[2].trim().split(/[ \t]+(?=[a-z-]+=)/i), true);
        return severityRules.push({ n: `S${severityRules.length + 1}`, index, level: severity[1].toLowerCase(), conditions });
      }
      const match = ruleLine.exec(text);
      if (!match) throw new Error('Expected "- P1: field=value ..."');
      const conditions = parseConditions(match[2].trim().split(/[ \t]+(?=[a-z-]+=)/i));
      rules.push({ n: rules.length + 1, index, level: match[1].toUpperCase(), conditions });
    } catch (error) { invalid.push({ line: index / 2 + 1, reason: clean(error.message), text: clean(text) }); }
  });
  return { rules, invalid, severityRules };
}

function parseRuleArgs(args) {
  const severity = args[0]?.toLowerCase() === 'severity';
  if (severity) args = args.slice(1);
  const level = severity ? args[0]?.toLowerCase() : args[0]?.toUpperCase();
  if (severity && (!severities.includes(level) || args.length < 2)) throw new Error('A severity rule needs critical, high, medium or low and at least one condition.');
  if (!severity && (!levels.includes(level) || args.length < 2)) throw new Error('A rule needs P1–P5 and at least one field=value condition.');
  // The file splits a rule at whitespace before word=, so such a value would not read back as written.
  const split = args.slice(1).find(part => /[ \t]+[a-z-]+=/i.test(part.trim()));
  if (split !== undefined) throw new Error(`A value cannot contain whitespace followed by word=: ${clean(split)}. Pass each condition as its own argument.`);
  return { level, conditions: parseConditions(args.slice(1), severity) };
}

function editRules(path, rev, change) {
  // The lock file lives beside the rules file, so its folder must exist before locking.
  mkdirSync(dirname(path), { recursive: true });
  return withLock(path, 'priority-rules.md is locked by another edit. Retry after it finishes.', () => {
    const snapshot = rulesSnapshot(path);
    if (rev && rev !== revisionOf(snapshot.bytes)) throw new Error('The rules changed. Reload them and try again.');
    const { rules, severityRules } = parseRules(snapshot.lines);
    const lines = [...snapshot.lines];
    const eol = lines[1] ?? '\n';
    const result = change({ rules, severityRules, lines, eol, missing: snapshot.missing });
    const contents = lines.join('');
    if (snapshot.missing) writeFileSync(path, contents, { mode: snapshot.mode, flag: 'wx' });
    else replaceBoard(path, contents, snapshot.mode, snapshot.bytes);
    return { ...result, revision: revisionOf(Buffer.from(contents)) };
  });
}

function rulesCommand(root, args) {
  const at = args.indexOf('--rev');
  const rev = at < 0 ? null : args.splice(at, 2)[1];
  if (at >= 0 && !tokenPattern.test(rev ?? '')) throw new Error('--rev needs the revision printed by rules list.');
  const [action, ...rest] = args;
  const path = rulesPath(root);
  const numbered = rule => `${rule.n}  ${ruleText(rule)}`;
  const pick = (rules, text) => {
    const rule = /^\d+$/.test(text ?? '') ? rules[Number(text) - 1] : undefined;
    if (!rule) throw new Error(`No rule ${clean(text ?? '')}. Run rules list.`);
    return rule;
  };
  const unique = (rules, next, except) => {
    const twin = rules.find(rule => rule !== except && ruleIdentity(rule) === ruleIdentity(next));
    if (twin) throw new Error(`That rule already exists (rule ${twin.n}).`);
  };
  if (action === 'list') {
    if (rest.length) throw new Error('Rules list takes no arguments.');
    const { bytes, lines } = rulesSnapshot(path);
    const { rules, invalid, severityRules } = parseRules(lines);
    console.log(`${heading('Priority rules')}\n${rules.length} rule(s).`);
    for (const rule of rules) console.log(numbered(rule));
    if (severityRules.length) console.log(`${severityRules.length} severity rule(s).`);
    for (const rule of severityRules) console.log(numbered(rule));
    for (const { line, reason, text } of invalid) console.log(`Invalid line ${line}: ${reason} | ${text}`);
    return console.log(`Rules revision: ${revisionOf(bytes)}`);
  }
  if (action === 'add') {
    const next = parseRuleArgs(rest);
    const { n, revision } = editRules(path, rev, ({ rules, severityRules, lines, eol, missing }) => {
      const kin = severities.includes(next.level) ? severityRules : rules;
      unique(kin, next);
      if (missing || !lines.join('')) lines.splice(0, lines.length, rulesHeader.join(eol) + eol);
      else if (!/\n$/.test(lines.join(''))) lines.push(eol);
      lines.push(`- ${ruleText(next)}${eol}`);
      return { n: kin === rules ? rules.length + 1 : `S${kin.length + 1}` };
    });
    return console.log(`${heading('Rule added')}\n${n}  ${ruleText(next)}\nRules revision: ${revision}`);
  }
  if (action === 'edit') {
    const next = parseRuleArgs(rest.slice(1));
    if (severities.includes(next.level)) throw new Error('Rules edit takes P1-P5 only: edit a severity rule by hand or remove and add.');
    const { n, revision } = editRules(path, rev, ({ rules, lines }) => {
      const rule = pick(rules, rest[0]);
      unique(rules, next, rule);
      lines[rule.index] = /^﻿?[ \t]*/.exec(lines[rule.index])[0] + `- ${ruleText(next)}`;
      return { n: rule.n };
    });
    return console.log(`${heading('Rule updated')}\n${n}  ${ruleText(next)}\nRules revision: ${revision}`);
  }
  if (action === 'remove') {
    if (rest.length !== 1) throw new Error('Rules remove takes one rule number.');
    const { text, revision } = editRules(path, rev, ({ rules, lines }) => {
      const rule = pick(rules, rest[0]);
      lines.splice(rule.index, 2);
      return { text: ruleText(rule) };
    });
    return console.log(`${heading('Rule removed')}\n${text}\nRules revision: ${revision}`);
  }
  if (action !== 'preview' && action !== 'apply') throw new Error(`Unknown rules command: ${clean(action ?? '')}. See --help.`);
  const board = join(root, 'TICKETS.md');
  const plan = tickets => {
    const { bytes, lines } = rulesSnapshot(path);
    const { rules, invalid } = parseRules(lines);
    if (invalid.length) throw new Error(`Fix line ${invalid[0].line} of ${join('.skillator', 'priority-rules.md')} before applying rules: ${invalid[0].reason}`);
    if (!rules.length) throw new Error('No priority rules yet. Add one: rules add P1 type=bug');
    const changes = ruleChanges(tickets, rules);
    return { changes, rule: ['rules', revisionOf(bytes), ...changes.map(({ ticket, level }) => [ticket.id, level])], selectors: [], done: 'updated by the priority rules' };
  };
  if (action === 'apply') {
    if (rest.length !== 1 || !tokenPattern.test(rest[0])) throw new Error('Rules apply requires a preview token.');
    return apply(board, rest[0], plan);
  }
  if (rest.length) throw new Error('Rules preview takes no filters.');
  const { bytes, lines } = boardSnapshot(board);
  const { changes, rule } = plan(ticketRows(lines));
  console.log(`${heading('Rules preview')}\n${changes.length} ticket(s) would change.`);
  console.log(levels.map(level => `${level}: ${changes.filter(change => change.level === level).length}`).join(' · '));
  for (const { ticket, level, rule: winner } of changes) {
    console.log(`${ticket.id.padEnd(8)} ${(ticket.priority ?? 'Unranked').padEnd(8)} -> ${level}   rule ${winner.n}   ${ticket.label}`);
  }
  // A253: a priority without the [priority-rule:] marker was set by hand
  const lowered = changes.filter(({ ticket, level }) => ticket.priority && !ruleSet(ticket) && level > ticket.priority);
  if (lowered.length) {
    const list = lowered.map(({ ticket, level, rule: winner }) => `${ticket.id} ${ticket.priority} -> ${level} (rule ${winner.n})`).join(', ');
    console.log(`Warning: ${lowered.length} ticket${lowered.length > 1 ? 's go' : ' goes'} down from a priority set by hand: ${list}.`);
  }
  if (changes.length) console.log(`Preview token: ${previewToken(board, bytes, rule, [])}`);
}

function ruleFieldMatches(attributes, key, value) {
  return (attributes.get(key) ?? '').split(',').some(item => item.trim().toLowerCase() === value);
}

// a critical severity never drops below P1, in auto and in rules preview/apply alike
const criticalFloor = (ticket, rule) => ticket.attributes.get('severity') === 'critical' && (!rule || rule.level !== 'P1') ? { level: 'P1', n: 'critical' } : rule;
function ruleChanges(tickets, rules) {
  const hits = tickets.flatMap(ticket => {
    const { attributes } = ticket;
    const rule = rules.filter(({ conditions }) =>
      (conditions.some(([key]) => key === 'status') || open.has(attributes.get('status')))
      && conditions.every(([key, values]) => values.some(value => ruleFieldMatches(attributes, key, value))))
      .sort((a, b) => a.level.localeCompare(b.level) || a.n - b.n)[0];
    const best = criticalFloor(ticket, rule);
    return best ? [{ ticket, level: best.level, rule: best }] : [];
  });
  validateMatches(tickets, hits.map(hit => hit.ticket));
  return hits.filter(({ ticket, level }) => ticket.priority !== level);
}

// F217: the rules run on their own - a ticket logged, a run picking, a ticket back to pending.
// A priority without a [priority-rule:] marker is hand-set: a change to it is printed ASK, never written.
const pickable = new Set(['pending', 'in-progress', 'blocked']);
// only a marker the rules write counts; an empty or garbled one leaves the priority hand-set
const ruleSet = ticket => /^(\d+|critical|depends-on|default)$/.test(ticket.attributes.get('priority-rule') ?? '');
function autoCommand(root, [trigger, ...ids]) {
  if (!['log', 'pick', 'pending', 'start'].includes(trigger)) throw new Error('Auto needs log, pick, pending or start.');
  if (trigger !== 'pick' && !ids.length) throw new Error(`Auto ${trigger} needs a ticket ID.`);
  const { rules, invalid, severityRules } = parseRules(rulesSnapshot(rulesPath(root)).lines);
  if (invalid.length) throw new Error(`Fix line ${invalid[0].line} of ${join('.skillator', 'priority-rules.md')} first: ${invalid[0].reason}`);
  const board = join(root, 'TICKETS.md');
  withLock(board, 'TICKETS.md is locked by another board edit. Retry after it finishes.', () => {
    const { bytes, lines, mode } = boardSnapshot(board);
    const tickets = ticketRows(lines);
    const wanted = new Set(ids.map(id => id.replace(/^([a-z]{1,3})(\d+)([a-z]?)$/i, (_, prefix, n, suffix) => prefix.toUpperCase() + n + suffix.toLowerCase())));
    for (const id of wanted) if (!tickets.some(ticket => ticket.id === id)) throw new Error(`No ticket ${clean(id)} on the board.`);
    const scope = tickets.filter(ticket => {
      if (trigger === 'pick' && ticket.attributes.get('type') === 'documentation') return false;
      return wanted.size ? wanted.has(ticket.id) : pickable.has(ticket.attributes.get('status'));
    });
    validateMatches(tickets, scope);
    const live = scope.filter(({ attributes }) => open.has(attributes.get('status')));
    const was = new Map(tickets.map(ticket => [ticket, [ticket.priority, ticket.attributes.get('priority-rule')]]));
    const severitySet = new Map(), asks = [];
    const hits = (ticket, conditions) => conditions.every(([key, values]) => key === 'words'
      ? values.some(word => ticket.body.replace(metadata, ' ').toLowerCase().includes(word))
      : values.some(value => ruleFieldMatches(ticket.attributes, key, value)));
    const propose = (ticket, level, n) => {
      if (ticket.priority && !ruleSet(ticket)) {
        // a hand-set critical is asked when logged or back to pending, not on every pick - unless this run just made it critical
        const ask = trigger === 'pick' && n === 'critical' && !severitySet.has(ticket) ? `KEPT ${ticket.id} ${ticket.priority} critical, hand-set` : `ASK ${ticket.id} ${ticket.priority} -> ${level} rule ${n}`;
        if (ticket.priority !== level && !asks.includes(ask)) asks.push(ask);
        return false;
      }
      if (ticket.priority === level && ticket.attributes.get('priority-rule') === String(n)) return false;
      ticket.priority = level;
      ticket.attributes.set('priority-rule', String(n));
      return true;
    };
    for (const ticket of live) {
      if (ticket.attributes.has('severity')) continue;
      const level = severities.find(level => severityRules.some(rule => rule.level === level && hits(ticket, rule.conditions)));
      if (level) { ticket.attributes.set('severity', level); severitySet.set(ticket, level); }
    }
    for (const ticket of live) {
      const rule = rules.filter(({ conditions }) => (conditions.some(([key]) => key === 'status') || open.has(ticket.attributes.get('status'))) && hits(ticket, conditions))
        .sort((a, b) => a.level.localeCompare(b.level) || a.n - b.n)[0];
      const best = criticalFloor(ticket, rule);
      if (best) propose(ticket, best.level, best.n);
    }
    // F221: a ticket still unranked when logged, back to pending or started gets P3 default; a later rule replaces it; before depends-on, so its blockers rise to it
    if (trigger !== 'pick') for (const ticket of live) if (!ticket.priority) propose(ticket, 'P3', 'default');
    // a blocker takes at least the highest priority of the open tickets it blocks, until nothing moves
    const blocks = ticket => tickets.filter(other => open.has(other.attributes.get('status'))
      && (other.attributes.get('depends-on') ?? '').split(',').some(id => id.trim() === ticket.id.toLowerCase()));
    for (let moved = true; moved;) {
      moved = false;
      for (const ticket of tickets) {
        if (!open.has(ticket.attributes.get('status'))) continue;
        const blocked = blocks(ticket);
        if (wanted.size && !scope.includes(ticket) && !blocked.some(other => scope.includes(other))) continue;
        const top = blocked.map(other => other.priority).filter(Boolean).sort()[0];
        if (top && (!ticket.priority || ticket.priority > top) && propose(ticket, top, 'depends-on')) moved = true;
      }
    }
    const out = [];
    const changed = tickets.filter(ticket => severitySet.has(ticket) || was.get(ticket)[0] !== ticket.priority || was.get(ticket)[1] !== ticket.attributes.get('priority-rule'));
    for (const ticket of changed) {
      let body = ticket.body;
      if (severitySet.has(ticket)) { body = insertTag(body, `[severity: ${severitySet.get(ticket)}]`); out.push(`SEVERITY ${ticket.id} ${severitySet.get(ticket)}`); }
      if (was.get(ticket)[0] !== ticket.priority || was.get(ticket)[1] !== ticket.attributes.get('priority-rule')) {
        body = updateLine({ prefix: '', body }, ticket.priority, ticket.attributes.get('priority-rule'));
        out.push(`PRIORITY ${ticket.id} ${was.get(ticket)[0] ?? 'unranked'} -> ${ticket.priority} rule ${ticket.attributes.get('priority-rule')}`);
      }
      lines[ticket.index] = ticket.prefix + body;
    }
    if (changed.length) replaceBoard(board, lines.join(''), mode, bytes);
    out.push(...asks);
    if (trigger === 'pick') {
      const order = scope.filter(({ attributes }) => open.has(attributes.get('status'))).sort((a, b) => (a.priority ?? 'P6').localeCompare(b.priority ?? 'P6'));
      out.push(...order.map(ticket => `ORDER ${ticket.id} ${ticket.priority ?? 'unranked'}`));
      out.push(...order.filter(ticket => !ticket.priority).map(ticket => `UNRANKED ${ticket.id}`));
    }
    if (out.length) console.log(out.join('\n'));
  });
}

// F217: open P3-P5 tickets whose first row date is over 30 days old; read-only, never bumped.
function agingCommand(path) {
  const day = 86400000;
  for (const ticket of ticketRows(boardSnapshot(path).lines)) {
    const date = /\b(\d{4}-\d{2}-\d{2})\b/.exec(ticket.body)?.[1];
    if (!open.has(ticket.attributes.get('status')) || !['P3', 'P4', 'P5'].includes(ticket.priority) || !date) continue;
    const days = Math.floor((Date.now() - Date.parse(date)) / day);
    if (days > 30) console.log(`AGING ${ticket.id} ${ticket.priority} ${date} ${days}d`);
  }
}

// F309. Use explicit team rules only. Never infer people from the session.
function assignMissing(root, args) {
  if (args.length && (args.length !== 1 || args[0] !== '--preview')) throw new Error('Usage: assign [--preview]');
  const preview = args.length === 1;
  const path = join(root, 'TICKETS.md');
  const run = () => {
    const { bytes, lines, mode } = boardSnapshot(path);
    const all = ticketRows(lines);
    const tickets = all.filter(t => open.has(t.attributes.get('status')));
    validateMatches(all, tickets);
    const config = name => rulesSnapshot(join(root, '.skillator', name)).lines.join('');
    const team = config('team.md');
    const lead = team.match(/^lead:\s*(@[\w-]+)/m)?.[1];
    const members = new Set([...team.matchAll(/^-\s+(@[\w-]+):/gm)].map(m => m[1]));
    const ask = lead && members.has(lead) ? lead : 'Team lead (set lead in .skillator/team.md)';
    const { rules, invalid, severityRules } = parseRules(rulesSnapshot(rulesPath(root)).lines);
    if (invalid.length) throw new Error(ask + ', fix priority-rules.md line ' + invalid[0].line + ': ' + invalid[0].reason);
    const people = [];
    for (const raw of config('assignment-rules.md').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const match = /^- (owner|tester) (@[\w-]+):\s*(.+)$/.exec(line);
      if (!match || !members.has(match[2])) throw new Error(ask + ', correct the assignment rule or team handle: ' + clean(line));
      const conditions = match[3] === '*' ? [] : parseConditions(match[3].split(/\s+(?=[a-z-]+=)/i));
      people.push({ field: match[1], handle: match[2], conditions });
    }
    const missing = { owner: [], tester: [], priority: [] };
    let changed = 0;
    const report = [];
    for (const ticket of tickets) {
      const { attributes, id } = ticket;
      const matches = rule => rule.conditions.every(([key, values]) => values.some(value => key === 'words'
        ? ticket.label.toLowerCase().includes(value) : ruleFieldMatches(attributes, key, value)));
      if (!attributes.has('severity')) {
        const severity = severities.find(level => severityRules.some(r => r.level === level && matches(r)));
        if (severity) attributes.set('severity', severity);
      }
      const additions = [];
      for (const field of ['owner', 'tester']) {
        if (attributes.has(field)) continue;
        const rule = people.find(r => r.field === field && matches(r));
        if (!rule) { missing[field].push(id); continue; }
        attributes.set(field, rule.handle.toLowerCase());
        additions.push('[' + field + ': ' + rule.handle + ']');
      }
      if (!attributes.has('priority')) {
        const best = rules.filter(matches).sort((a, b) => a.level.localeCompare(b.level))[0];
        const rank = criticalFloor(ticket, best);
        if (rank) additions.unshift('[priority: ' + rank.level + '] [priority-rule: ' + rank.n + ']');
        else missing.priority.push(id);
      }
      if (!additions.length) continue;
      const tags = additions.join(' ');
      lines[ticket.index] = ticket.prefix + insertTag(ticket.body, tags);
      report.push(id + ' ' + tags);
      changed++;
    }
    if (!preview && changed) replaceBoard(path, lines.join(''), mode, bytes);
    console.log((preview ? 'Preview: ' : 'Updated: ') + changed + ' of ' + tickets.length + ' open tickets.');
    for (const line of report) console.log(line);
    for (const [field, ids] of Object.entries(missing)) {
      if (!ids.length) continue;
      const file = field === 'priority' ? 'priority-rules.md' : 'assignment-rules.md';
      console.log(ask + ', please set ' + field + ' rules in .skillator/' + file + ' for ' + ids.length + ' ticket(s): ' + ids.join(', '));
    }
  };
  return preview ? run() : withLock(path, 'The board is busy. Retry after the edit finishes.', run);
}

function main(args) {
  const currentWorktree = args[0] === '--current-worktree';
  if (currentWorktree) args.shift();
  const [mode, ...rest] = args;
  if (mode === 'assign') return assignMissing(repoRoot(currentWorktree), rest);
  if (!mode || mode === '--help' || mode === '-h') return console.log(usage);
  if (mode === 'rules') return rulesCommand(repoRoot(currentWorktree), rest);
  if (mode === 'auto') return autoCommand(repoRoot(currentWorktree), rest);
  if (mode === 'aging') return agingCommand(boardPath(currentWorktree));
  if (mode === 'auto-preview') {
    return automaticPreview(boardPath(currentWorktree), parseSelectors(rest));
  }
  if (mode === 'auto-apply') {
    const token = rest.shift();
    if (!tokenPattern.test(token ?? '')) throw new Error('Auto-apply requires a preview token.');
    return apply(boardPath(currentWorktree), token, automaticPlan(parseSelectors(rest)));
  }
  if (!['list', 'preview', 'apply'].includes(mode)) throw new Error(`Unknown command: ${clean(mode)}. See --help.`);
  const token = mode === 'apply' ? rest.shift() : null;
  const priority = mode === 'list' ? null : rest.shift()?.toUpperCase();
  if (mode === 'apply' && !tokenPattern.test(token ?? '')) throw new Error('Apply requires a preview token.');
  if (mode !== 'list' && (!levels.includes(priority) || !rest.length)) throw new Error('Preview and apply require P1–P5 and at least one selector.');
  const selectors = parseSelectors(rest);
  const path = boardPath(currentWorktree);
  if (mode === 'apply') return apply(path, token, manualPlan(priority, selectors));
  const { bytes, lines } = boardSnapshot(path);
  const tickets = ticketRows(lines);
  if (mode === 'preview') {
    const changes = plannedChanges(tickets, selectors, priority);
    console.log(`${heading('Preview')}\n${changes.length} ticket(s) would change.`);
    for (const ticket of changes) console.log(`${ticket.id.padEnd(8)} ${(ticket.priority ?? 'Unranked').padEnd(8)} -> ${color(33, priority)}${ticket.priority === priority ? ' (now hand-set)' : ''}   ${ticket.label}`);
    if (changes.length) console.log(`Preview token: ${previewToken(path, bytes, priority, selectors)}`);
    return;
  }
  const queue = matching(tickets, selectors).sort((a, b) => (a.priority ?? 'P6').localeCompare(b.priority ?? 'P6'));
  console.log(`${heading('Next up')}\n${queue.length} ticket(s) matched.`);
  for (const ticket of queue) console.log(`${ticket.id.padEnd(8)} ${(ticket.priority ?? 'Unranked').padEnd(8)} ${ticket.label}`);
}

try { main(process.argv.slice(2)); }
catch (error) { console.error(`Queue Jarvis: ${clean(error.message)}`); process.exitCode = 1; }
