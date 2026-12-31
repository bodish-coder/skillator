#!/usr/bin/env node
// F284: Auto-commit and push planned run files + TICKETS.md with ticket-style
// union merge and colliding run-ID / ticket-ID renumbering (`(was RUN-<old>)`).
// A307: limit - an editor does not take the board lock, so a save between our last comparison and the
// rename after it (or between git's own check and its write) is not seen: a few milliseconds.
import { constants, copyFileSync, existsSync, lstatSync, readFileSync, statSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { lockHeld, replaceBoard, withLock } from '../../queue-jarvis/scripts/board-lock.mjs';

let runRel = '';   // the present name of the run: a renumber changes it, and each "run again" gives it (A313)
const again = () => `run again with --run ${runRel}`;

function die(msg, code = 1) {
  throw Object.assign(new Error(msg), { exit: code });   // A307: never process.exit, the board lock must be given back
}

function parseArgs(argv) {
  const out = { run: '', remote: 'origin' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--run' && i + 1 < argv.length) out.run = argv[++i];
    else if (a === '--remote' && i + 1 < argv.length) out.remote = argv[++i];
    else if (!a.startsWith('-') && !out.run) out.run = a;
    else die(`unknown argument: ${a}`, 2);
  }
  if (!out.run) die('usage: publish-plan.mjs --run <path> [--remote origin]', 2);
  return out;
}

function git(cwd, args, { allowFail = false, input } = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', input });
  const stdout = (r.stdout || '').replace(/\r\n/g, '\n');
  const stderr = (r.stderr || '').replace(/\r\n/g, '\n');
  if (r.status !== 0 && !allowFail) {
    die(`git ${args.join(' ')} failed (${r.status}): ${stderr.trim() || stdout.trim()}`);
  }
  return { status: r.status ?? 1, stdout, stderr };
}

const oneLine = r => (r.stderr.trim() || r.stdout.trim()).replace(/\s*\n\s*/g, ' ');
// A git call that fails stops the tool: an empty list would mean that nothing is staged.
const names = (root, ...args) => git(root, ['diff', '--name-only', '--no-renames', '-z', ...args]).stdout.split('\0').filter(Boolean);
const q = p => /^[\w./][\w./-]*$/.test(p) ? p : `'./${p.replaceAll("'", "'\\''")}'`;

// A307: the one way TICKETS.md is written here - under the board lock, and only over the bytes that were read.
function putBoard(path, text, was) {
  try { replaceBoard(path, text, statSync(path).mode & 0o777, was); }
  catch (error) { boardLost(`TICKETS.md was not written (${error.message.replace(' Nothing was written; run it again.', '')})`); }
}
function boardLost(why) {
  throw Object.assign(new Error(`${why}; nothing was merged or pushed, ${again().replace('run', 'run it')}`), { why });
}

function repoRootOf(startDir) {
  const common = git(startDir, ['rev-parse', '--path-format=absolute', '--git-common-dir'], { allowFail: true });
  if (common.status === 0) {
    const c = common.stdout.trim().replace(/\\/g, '/');
    if (c.endsWith('/.git')) return c.slice(0, -5);
  }
  const top = git(startDir, ['rev-parse', '--show-toplevel'], { allowFail: true });
  if (top.status === 0) return top.stdout.trim().replace(/\\/g, '/');
  return null;
}

function toPosixRel(root, absPath) {
  return relative(root, absPath).replace(/\\/g, '/');
}

function pad4(n) {
  return String(n).padStart(4, '0');
}

function parseRunBasename(name) {
  const m = /^run-(\d+)(?:-(.+))?\.md$/i.exec(name);
  if (!m) return null;
  const num = Number.parseInt(m[1], 10);
  if (!Number.isSafeInteger(num) || num < 0) return null;
  return { num, pad: pad4(num), tag: `RUN-${pad4(num)}`, slug: m[2] || '' };
}

function listRunFilesInRef(root, ref) {
  const r = git(root, ['ls-tree', '-r', '--name-only', ref, '--', '.skillator'], { allowFail: true });
  if (r.status !== 0) return [];
  const out = [];
  for (const p of r.stdout.split('\n').map(s => s.trim()).filter(Boolean)) {
    if (!p.startsWith('.skillator/')) continue;
    const base = p.slice('.skillator/'.length);
    if (base.includes('/')) continue;
    const info = parseRunBasename(base);
    if (info) out.push({ rel: p, ...info });
  }
  return out;
}

function blobHash(root, ref, rel) {
  const r = git(root, ['rev-parse', '-q', '--verify', `${ref}:${rel}`], { allowFail: true });
  return r.status === 0 ? r.stdout.trim() : null;
}

// A307: the board as git wrote it for the open merge: the index has it, or AUTO_MERGE in a conflict (git 2.34 and later).
function mergedBoard(root) {
  const [mode, oid, stage] = git(root, ['ls-files', '-s', '--', 'TICKETS.md']).stdout.split(/\s+/);
  return { mode, oid: stage === '0' ? oid : blobHash(root, 'AUTO_MERGE', 'TICKETS.md') };
}

// A313: a saved copy is never overwritten.
function freeCopy(root, name) {
  const first = `${name}.other-${process.pid}`;
  let copy = first;
  for (let n = 2; existsSync(join(root, copy)); n++) copy = `${first}-${n}`;
  return copy;
}

// A313: what this tool wrote in the open merge: { from: the text before its first write, text, torn: another program wrote between }.
const ours = new Map();
function wrote(name, was, text) {
  const last = ours.get(name);
  ours.set(name, { from: last ? last.from : was, text, torn: !!last && (last.torn || !was.equals(Buffer.from(last.text))) });
}

// A313: files with a change that is not from the merge and that git merge --abort would delete without a word: a staged
// one, or an edit in a file with a conflict. AUTO_MERGE is the tree that git made. A change that is only in the worktree
// is not in the list: git keeps it, or refuses the undo. Nor is the text of the board: undoMerge saves it.
function strangers(root) {
  if (git(root, ['rev-parse', '-q', '--verify', 'AUTO_MERGE'], { allowFail: true }).status !== 0) return names(root, '--cached', 'HEAD');   // git before 2.34: any of them can be
  const same = (name, input, oid) => !!oid && [`--path=${name}`, '--no-filters'].some(how => git(root, ['hash-object', how, '--stdin'], { allowFail: true, input }).stdout.trim() === oid);
  const isOurs = name => {
    const own = ours.get(name);
    return !!own && !own.torn && same(name, own.from, blobHash(root, 'AUTO_MERGE', name)) && same(name, own.text, blobHash(root, '', name));
  };
  const unmerged = new Set(names(root, '--diff-filter=U'));
  const staged = names(root, '--cached', 'AUTO_MERGE').filter(name => !unmerged.has(name) && !isOurs(name));
  const edited = [...unmerged].filter(name => name !== 'TICKETS.md' && lstatSync(join(root, name), { throwIfNoEntry: false })?.isFile()
    && !same(name, readFileSync(join(root, name)), blobHash(root, 'AUTO_MERGE', name)));
  return [...staged, ...edited].filter(name => name !== 'TICKETS.md.lock');
}

// A315: git add -A of another program can stage our lock file; it is never part of a commit.
const dropLock = root => git(root, ['rm', '-q', '-f', '--cached', '--ignore-unmatch', '--', 'TICKETS.md.lock']);

// A313: the message for a merge that must stay open: what to copy, and the undo that git accepts after it.
function leaveOpen(root, why, foreign) {
  const unmerged = names(root, '--diff-filter=U'), merged = names(root, '--cached', 'HEAD'), deleted = names(root, '--cached', '--diff-filter=D', 'HEAD');
  const later = names(root).filter(name => !unmerged.includes(name));      // the disk differs from the index: git refuses the undo for these
  const all = [...new Set([...foreign, ...later.filter(name => merged.includes(name) && name !== 'TICKETS.md')])];
  const onDisk = name => existsSync(join(root, name));
  const removed = all.filter(name => deleted.includes(name)), gone = all.filter(name => !removed.includes(name) && !onDisk(name));
  const copy = [...new Set([...all.filter(onDisk), 'TICKETS.md'])], add = copy.filter(name => later.includes(name) && !deleted.includes(name));
  const list = [
    all.filter(name => !removed.includes(name) && !gone.includes(name)).join(', '),
    removed.length && `staged as deleted: ${removed.join(', ')}`,
    gone.length && `staged, but not on the disk (git show :<file> gives the text): ${gone.join(', ')}`,
  ].filter(Boolean).join('; ');
  return `${why}. The merge is still open and nothing was pushed. It was not undone, because that deletes changes that are not from the merge: ${list}. `
    + `Copy ${copy.join(', ')} to another folder${add.length ? ' (that is the text on the disk; a different staged text is not kept)' : ''}, then run: ${add.length ? `git --literal-pathspecs add ${add.map(q).join(' ')} && ` : ''}git merge --abort ; then put the changes back, commit them, and ${again()}`;
}

// A313: the first conflict marker at the start of a line in what goes out (the index, or a commit), as "<file> line <n>", or ''.
// A line of only ======= can be a heading in a run file.
function conflictMarker(root, ref) {
  const r = git(root, ['--literal-pathspecs', '-c', 'core.quotePath=false', 'grep', '-n', '-a', '-E', '-e', '^(<{7}|[|]{7}|={7}|>{7})([[:space:]]|$)', ref, '--', 'TICKETS.md', 'TICKETS-archive.md', runRel], { allowFail: true });
  if (r.status > 1) die(`git grep failed: ${oneLine(r)}`);
  const hits = r.stdout.split('\n').map(line => /^(?:HEAD:)?(.+?):(\d+):(.)/.exec(line)).filter(hit => hit && (hit[3] !== '=' || hit[1] !== runRel));
  return hits.length ? `${hits[0][1]} line ${hits[0][2]}` : '';
}

// A307: git merge --abort overwrites an unmerged board without a look, but refuses a resolved one that
// differs from the index. So the index gets the text that may go; any other text is saved to a file first.
function undoMerge(root, why) {
  const board = join(root, 'TICKETS.md'), saved = [];
  const entries = git(root, ['ls-files', '-s', '--', 'TICKETS.md']).stdout;
  let { mode, oid } = mergedBoard(root), refusal = '', blocked = [];
  const back = (pairs, commit = '') => `put the other program's change ${pairs.map(([name, copy]) => `from ${copy} back into ${name}`).join(' and ')}, delete ${pairs.map(([, copy]) => copy).join(' and ')},${commit} and ${again()}`;
  const foreign = strangers(root);
  if (foreign.length) return leaveOpen(root, why, foreign);
  for (let i = 0; i < 3 && lockHeld(); i++) {
    if (oid) git(root, ['update-index', '-q', '--cacheinfo', `${mode},${oid},TICKETS.md`, '--refresh'], { allowFail: true });
    if (oid || !existsSync(board)) {
      const undone = git(root, ['merge', '--abort'], { allowFail: true });
      if (undone.status === 0) {
        return `${why}. The merge was undone and nothing was pushed. ${saved.length ? `The board as it was is saved in ${saved.map(([, copy]) => copy).join(' and ')} : ${back(saved)}` : `After the repair ${again()}`}`;
      }
      refusal = oneLine(undone);
      // git refuses for a file that the merge changed and that somebody changed again (it overwrites an unmerged one)
      const merged = new Set(names(root, '--cached', 'HEAD')), unmerged = new Set(names(root, '--diff-filter=U'));
      blocked = names(root).filter(name => merged.has(name) && !unmerged.has(name));
      if (blocked.join() !== 'TICKETS.md') break;
    }
    if (!existsSync(board)) break;
    const copy = freeCopy(root, 'TICKETS.md');
    copyFileSync(board, join(root, copy), constants.COPYFILE_EXCL);
    saved.push(['TICKETS.md', copy]);
    oid = git(root, ['hash-object', '-w', '--path=TICKETS.md', '--stdin'], { input: readFileSync(join(root, copy)) }).stdout.trim();
  }
  // A313: the index goes back as git left it: no board with conflict markers stays staged
  if (refusal) git(root, ['update-index', '--index-info'], { allowFail: true, input: `0 ${'0'.repeat(oid?.length || 40)}\tTICKETS.md\n${entries}` });
  const others = blocked.filter(name => name !== 'TICKETS.md'), all = [...others, 'TICKETS.md'];
  const copies = all.filter(name => existsSync(join(root, name))).map(name => [name, freeCopy(root, name)]);
  const cause = !lockHeld() ? 'Wait until no other program holds TICKETS.md.lock'
    : `Git did not undo it${others.length ? ` because of a change in ${others.join(', ')}` : ''}: ${refusal} - ${others.length ? 'save that change' : 'repair that'}`;
  const steps = [...copies.map(pair => `cp ${pair.map(q).join(' ')}`), `git --literal-pathspecs add ${all.map(q).join(' ')}`, 'git merge --abort'].join(' && ');
  return `${why}. The merge is still open and nothing was pushed. ${cause}, then run: ${steps} ; then ${back([...saved, ...copies], others.length ? ` commit ${others.join(', ')},` : '')}`;
}

// A313: a renumber that stopped between its git mv and its commit (kill -9, a refused commit): how to put it back, or ''.
// A rename by hand looks the same, so the steps keep a copy of the text.
function halfRenumbered(root) {
  const runs = filter => names(root, '--cached', `--diff-filter=${filter}`, 'HEAD', '--', '.skillator')
    .map(name => /^\.skillator\/run-\d+(-.+?)?(\.md|\.workflow\.js)$/i.exec(name)).filter(Boolean);
  const like = (list, run) => list.filter(other => other[1] === run[1] && other[2] === run[2]);
  const added = runs('A'), gone = runs('D').filter(run => like(added, run).length);
  if (!gone.length) return '';
  const moves = gone.map(run => [like(added, run)[0][0], run[0]]);
  const cause = 'a renumber stopped half way, or the file was renamed by hand';
  const twins = gone.some(run => like(gone, run).length > 1 || like(added, run).length > 1);
  const astray = moves.flatMap(([now, old]) => [!existsSync(join(root, now)) && `${now} is missing`, existsSync(join(root, old)) && `${old} is there again`]).filter(Boolean);
  if (twins || astray.length) {
    const list = runList => runList.map(run => run[0]).join(', ');
    return `${list(gone)} staged as deleted and ${list(added.filter(run => like(gone, run).length))} as new, without a commit: ${cause}. There are no steps for this, because ${twins ? 'more than one file has the same name after its number, so it is not clear which became which' : astray.join(' and ')}. Commit or undo the renames by hand, then ${again()}`;
  }
  runRel = moves.find(([now]) => now === runRel)?.[1] ?? runRel;
  const safe = moves.map(([now, old]) => [now, old, freeCopy(root, now)]);
  return `${moves.map(([now, old]) => `${old} was renamed to ${now}`).join(' and ')} and that is not committed: ${cause}. When no other program holds TICKETS.md.lock (delete it if its program is gone), put back the last commit of the run: ${safe.map(([now, old, copy]) => `cp ${q(now)} ${q(copy)} && git mv ${q(now)} ${q(old)} && git checkout HEAD -- ${q(old)}`).join(' && ')} ; your text is then in ${safe.map(([, , copy]) => copy).join(' and ')}: put back what you changed and delete the copy, then ${again()}. The copy holds the text on the disk; a different staged text is not kept.`;
}

function rewriteRunMarkdown(text, oldNum, oldTag, newTag) {
  const lines = text.split('\n');
  const reTag = new RegExp(`\\bRUN-0*${oldNum}\\b`, 'g');
  let headerDone = false;
  for (let i = 0; i < lines.length; i++) {
    if (!headerDone && /^#\s+(?:Relay:\s*)?RUN-0*\d+\b/.test(lines[i])) {
      lines[i] = lines[i].replace(
        new RegExp(`^(#\\s+(?:Relay:\\s*)?)RUN-0*${oldNum}\\b`),
        `$1${newTag} (was ${oldTag})`
      );
      headerDone = true;
    } else {
      lines[i] = replaceOutsideWas(lines[i], reTag, newTag);
    }
  }
  return lines.join('\n');
}

function replaceOutsideWas(line, re, replacement) {
  const tokens = [];
  const masked = line.replace(/\(was [^)]+\)/g, m => {
    const idx = tokens.length;
    tokens.push(m);
    return `\u0000WAS${idx}\u0000`;
  });
  const replaced = masked.replace(re, replacement);
  return replaced.replace(/\u0000WAS(\d+)\u0000/g, (_, idx) => tokens[Number(idx)]);
}

function rewriteWorkflowJs(text, oldNum, newTag) {
  const reTag = new RegExp(`\\bRUN-0*${oldNum}\\b`, 'g');
  return text.split('\n').map(l => replaceOutsideWas(l, reTag, newTag)).join('\n');
}

function rewriteLocalAddedLines(root, baseRef, remoteRef, relPath, re, replacement) {
  const abs = join(root, relPath);
  if (!existsSync(abs)) return false;
  const oldSet = new Set();
  for (const ref of [baseRef, remoteRef]) {
    const r = git(root, ['show', `${ref}:${relPath}`], { allowFail: true });
    if (r.status === 0) for (const l of r.stdout.split('\n')) oldSet.add(l);
  }
  const was = readFileSync(abs);
  const orig = was.toString('utf8').replace(/\r\n/g, '\n');
  let changed = false;
  const next = orig.split('\n').map(l => {
    if (oldSet.has(l)) return l;
    const upd = replaceOutsideWas(l, re, replacement);
    if (upd !== l) changed = true;
    return upd;
  }).join('\n');
  if (changed) {
    putBoard(abs, next, was);
    git(root, ['add', '--', relPath]);
  }
  return changed;
}

// Ticket-ID helpers matching renumber-tickets.sh semantics.
const TICKET_LINE_RE = /^(\s*- \[.\]\s*)([A-Z]+[0-9]+[a-z]*)(\s.*)$/;

function ticketIdsFromText(text) {
  const ids = [];
  for (const line of text.split('\n')) {
    const m = TICKET_LINE_RE.exec(line);
    if (m) ids.push({ id: m[2], line });
  }
  return ids;
}

function resolveTicketsUnion(root) {
  const unmerged = git(root, ['diff', '--name-only', '--diff-filter=U']).stdout
    .split('\n').map(s => s.trim()).filter(Boolean);
  if (!unmerged.includes('TICKETS.md')) return true;

  const board = join(root, 'TICKETS.md');
  const was = existsSync(board) ? readFileSync(board) : null;
  if (was) {
    const { oid } = mergedBoard(root);
    if (!oid) boardLost('git gives no AUTO_MERGE to compare TICKETS.md with (git 2.34 or later is necessary)');
    const isGits = how => git(root, ['hash-object', how, '--stdin'], { allowFail: true, input: was }).stdout.trim() === oid;
    if (!isGits('--path=TICKETS.md') && !isGits('--no-filters')) boardLost('another program changed TICKETS.md during the merge');
  }
  const tmp = mkdtempSync(join(tmpdir(), 'relay-pub-'));
  try {
    const o = git(root, ['show', ':1:TICKETS.md'], { allowFail: true }).stdout;
    const ours = git(root, ['show', ':2:TICKETS.md'], { allowFail: true }).stdout;
    const theirs = git(root, ['show', ':3:TICKETS.md'], { allowFail: true }).stdout;
    const fo = join(tmp, 'base'), fa = join(tmp, 'theirs'), fb = join(tmp, 'ours');
    writeFileSync(fo, o, 'utf8');
    writeFileSync(fa, theirs, 'utf8');
    writeFileSync(fb, ours, 'utf8');

    // Check that every conflicting hunk is pure append (empty base section in diff3).
    const diff3 = git(root, ['merge-file', '-p', '--diff3', fa, fo, fb], { allowFail: true });
    let inBase = false;
    let baseEdited = false;
    for (const line of diff3.stdout.split('\n')) {
      if (/^\|\|\|\|\|\|\|( |$)/.test(line)) { inBase = true; continue; }
      if (/^=======$/.test(line)) { inBase = false; continue; }
      if (inBase) { baseEdited = true; break; }
    }
    if (baseEdited) return false;

    const union = git(root, ['merge-file', '-p', '--union', fa, fo, fb], { allowFail: true }).stdout;
    const baseIds = new Set(ticketIdsFromText(o).map(x => x.id));
    const counts = new Map();
    for (const { id } of ticketIdsFromText(union)) counts.set(id, (counts.get(id) || 0) + 1);
    for (const [id, c] of counts) {
      if (c > 1 && baseIds.has(id)) return false;
    }
    if (!was) return false;
    putBoard(board, union, was);
    wrote('TICKETS.md', was, union);
    git(root, ['add', '--', 'TICKETS.md']);
    return true;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function renumberCollidingTickets(root, baseRef, remoteRef, localRef, localRunRel, localWfRel) {
  const absBoard = join(root, 'TICKETS.md');
  if (!existsSync(absBoard)) return [];
  const baseText = git(root, ['show', `${baseRef}:TICKETS.md`], { allowFail: true }).stdout;
  const remoteText = git(root, ['show', `${remoteRef}:TICKETS.md`], { allowFail: true }).stdout;
  const localText = git(root, ['show', `${localRef}:TICKETS.md`], { allowFail: true }).stdout;
  const was = readFileSync(absBoard);
  const workText = was.toString('utf8').replace(/\r\n/g, '\n');

  const baseIds = new Set(ticketIdsFromText(baseText).map(x => x.id));
  const remoteLines = new Map(ticketIdsFromText(remoteText).map(x => [x.id, x.line]));
  const workCounts = new Map();
  const maxByKind = new Map();
  for (const { id } of ticketIdsFromText(workText)) {
    workCounts.set(id, (workCounts.get(id) || 0) + 1);
    const m = /^([A-Z]+)(\d+)/.exec(id);
    if (m) {
      const n = Number.parseInt(m[2], 10);
      if (n > (maxByKind.get(m[1]) || 0)) maxByKind.set(m[1], n);
    }
  }

  const colliding = [];
  const seen = new Set();
  for (const { id, line } of ticketIdsFromText(localText)) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (baseIds.has(id)) continue;
    if (!remoteLines.has(id)) continue;
    if (remoteLines.get(id) === line) continue;
    if ((workCounts.get(id) || 0) < 2) continue;
    colliding.push(id);
  }
  if (!colliding.length) return [];

  const map = new Map();
  for (const oldId of colliding) {
    if (/[a-z]$/.test(oldId)) continue;
    const m = /^([A-Z]+)(\d+)$/.exec(oldId);
    if (!m) continue;
    const next = (maxByKind.get(m[1]) || 0) + 1;
    maxByKind.set(m[1], next);
    map.set(oldId, `${m[1]}${next}`);
  }
  if (!map.size) return [];

  const remoteLineSet = new Set(remoteText.split('\n'));
  const baseLineSet = new Set(baseText.split('\n'));
  const rewriteToken = (str) => str.replace(/\b([A-Z]+\d+)([a-z]*)\b/g, (full, par, suf) => {
    if (map.has(full)) return map.get(full);
    if (map.has(par)) return map.get(par) + suf;
    return full;
  });

  const nextBoard = workText.split('\n').map(line => {
    if (remoteLineSet.has(line) || baseLineSet.has(line)) return line;
    const m = TICKET_LINE_RE.exec(line);
    if (m) {
      const id = m[2];
      const par = id.replace(/[a-z]+$/, '');
      if (map.has(id) || map.has(par)) {
        const nid = map.has(id) ? map.get(id) : map.get(par) + id.slice(par.length);
        return `${m[1]}${nid} (was ${id})${replaceOutsideWas(m[3], /\b([A-Z]+\d+)([a-z]*)\b/g, (f, p, s) => (map.has(f) ? map.get(f) : map.has(p) ? map.get(p) + s : f))}`;
      }
    }
    return replaceOutsideWas(line, /\b([A-Z]+\d+)([a-z]*)\b/g, (f, p, s) => (map.has(f) ? map.get(f) : map.has(p) ? map.get(p) + s : f));
  }).join('\n');

  putBoard(absBoard, nextBoard, was);
  wrote('TICKETS.md', was, nextBoard);
  git(root, ['add', '--', 'TICKETS.md']);

  for (const rel of [localRunRel, localWfRel].filter(Boolean)) {
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const before = readFileSync(abs);
    const orig = before.toString('utf8').replace(/\r\n/g, '\n');
    const upd = orig.split('\n').map(l => rewriteToken(l)).join('\n');
    if (upd !== orig) {
      writeFileSync(abs, upd, 'utf8');
      wrote(rel, before, upd);
      git(root, ['add', '--', rel]);
    }
  }
  return [...map.entries()];
}

function main() {
  const { run: runArg, remote } = parseArgs(process.argv.slice(2));
  const absRun = resolve(runArg);
  const root = repoRootOf(dirname(absRun));
  if (root) {
    runRel = toPosixRel(root, absRun);
    for (const dir of [root, dirname(absRun)]) {
      if (git(dir, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFail: true }).status !== 0) continue;
      die(`a merge is open in ${git(dir, ['rev-parse', '--show-toplevel']).stdout.trim()}; nothing was committed or pushed. Finish it there (repair the conflicts, git add the files, git commit), or copy your own changes and undo it (git merge --abort). Then ${again()}`);
    }
    const half = halfRenumbered(root);
    if (half) die(half);
  }
  if (!existsSync(absRun)) die(`run file not found: ${absRun}`);
  if (!root) {
    process.stdout.write('note: run not in a git repository; commit/push skipped\n');
    return;
  }

  let info = parseRunBasename(basename(runRel));
  if (!info) die(`not a numbered run file: ${runRel}`);
  let wfRel = runRel.replace(/\.md$/i, '.workflow.js');
  if (!existsSync(join(root, wfRel))) wfRel = '';

  const pathsToCommit = [runRel];
  if (wfRel) pathsToCommit.push(wfRel);
  if (existsSync(join(root, 'TICKETS.md'))) pathsToCommit.push('TICKETS.md');

  // 1. Stage and commit the run files + TICKETS.md locally (only these paths).
  const hasHead = git(root, ['rev-parse', '-q', '--verify', 'HEAD'], { allowFail: true }).status === 0;
  const st = git(root, ['status', '--porcelain', '--', ...pathsToCommit]).stdout.trim();
  if (st) {
    git(root, ['add', '--', ...pathsToCommit]);
    const commitArgs = hasHead
      ? ['commit', '--only', '-q', '-m', `plan: ${info.tag}${info.slug ? ` (${info.slug})` : ''}`, '--', ...pathsToCommit]
      : ['commit', '-q', '-m', `plan: ${info.tag}${info.slug ? ` (${info.slug})` : ''}`];
    const cr = git(root, commitArgs, { allowFail: true });
    if (cr.status !== 0 && !/nothing to commit/i.test(cr.stdout + cr.stderr)) {
      die(`local commit failed: ${(cr.stderr || cr.stdout).trim()}`);
    }
  }

  // 2. Check branch and remote.
  const brRes = git(root, ['symbolic-ref', '--short', 'HEAD'], { allowFail: true });
  if (brRes.status !== 0 || !brRes.stdout.trim()) {
    process.stdout.write('note: run committed locally; push skipped (detached HEAD)\n');
    return;
  }
  const branch = brRes.stdout.trim();

  const remRes = git(root, ['remote', 'get-url', remote], { allowFail: true });
  if (remRes.status !== 0 || !remRes.stdout.trim()) {
    process.stdout.write(`note: run committed locally; push skipped (no remote '${remote}')\n`);
    return;
  }

  // 3. Fetch, sync/renumber on collision, merge, and push (retry once on push race).
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const fetchRes = git(root, ['fetch', '-q', remote], { allowFail: true });
    if (fetchRes.status !== 0) {
      const reason = (fetchRes.stderr || fetchRes.stdout).trim().split('\n')[0] || 'fetch failed';
      process.stdout.write(`note: run committed locally; push skipped (${reason}); the run is ${runRel}\n`);
      return;
    }

    const remoteRef = `refs/remotes/${remote}/${branch}`;
    const hasRemoteBranch = git(root, ['rev-parse', '-q', '--verify', remoteRef], { allowFail: true }).status === 0;

    if (hasRemoteBranch) {
      const isAnc = git(root, ['merge-base', '--is-ancestor', remoteRef, 'HEAD'], { allowFail: true }).status === 0;
      // A307: git writes the board in the merge and we write it around it, so one lock covers it all
      if (!isAnc) withLock(join(root, 'TICKETS.md'), `TICKETS.md is locked by another board edit; nothing was merged or pushed. After it finishes (delete TICKETS.md.lock if its program is gone) ${again()}`, () => {
        // what somebody else staged would go into our commits, and git refuses to merge over it
        dropLock(root);
        const staged = names(root, '--cached');
        if (staged.length) die(`other files are staged: ${staged.join(', ')}. Nothing was merged or pushed. Commit or unstage them, then ${again()}`);
        const baseRes = git(root, ['merge-base', 'HEAD', remoteRef], { allowFail: true });
        const baseRef = baseRes.status === 0 ? baseRes.stdout.trim() : '';
        const baseRuns = baseRef ? listRunFilesInRef(root, baseRef) : [];
        const remoteRuns = listRunFilesInRef(root, remoteRef);
        const localRuns = listRunFilesInRef(root, 'HEAD');

        const baseRelSet = new Set(baseRuns.map(r => r.rel));
        const remoteByNum = new Map();
        for (const r of remoteRuns) remoteByNum.set(r.num, r);

        let maxNum = 0;
        for (const r of [...baseRuns, ...remoteRuns, ...localRuns]) {
          if (r.num > maxNum) maxNum = r.num;
        }

        // Detect colliding locally-added runs and renumber them BEFORE merging so
        // both same-slug and different-slug collisions resolve with zero loss.
        for (const lr of localRuns) {
          if (baseRelSet.has(lr.rel)) continue;
          const rr = remoteByNum.get(lr.num);
          if (!rr) continue;
          if (rr.rel === lr.rel && blobHash(root, remoteRef, rr.rel) === blobHash(root, 'HEAD', lr.rel)) {
            continue;
          }
          maxNum += 1;
          const newPad = pad4(maxNum);
          const newTag = `RUN-${newPad}`;
          const newRel = `.skillator/run-${newPad}${lr.slug ? `-${lr.slug}` : ''}.md`;
          const oldWf = lr.rel.replace(/\.md$/i, '.workflow.js');
          const hasWf = existsSync(join(root, oldWf));
          const newWf = newRel.replace(/\.md$/i, '.workflow.js');

          // A307: the board first and one commit for each run: a refused board leaves nothing half done
          if (baseRef) {
            const reTag = new RegExp(`\\bRUN-0*${lr.num}\\b`, 'g');
            rewriteLocalAddedLines(root, baseRef, remoteRef, 'TICKETS.md', reTag, newTag);
          }

          git(root, ['mv', '--', lr.rel, newRel]);
          const mdText = readFileSync(join(root, newRel), 'utf8').replace(/\r\n/g, '\n');
          writeFileSync(join(root, newRel), rewriteRunMarkdown(mdText, lr.num, lr.tag, newTag), 'utf8');
          git(root, ['add', '--', newRel]);

          if (hasWf) {
            git(root, ['mv', '--', oldWf, newWf]);
            const wfText = readFileSync(join(root, newWf), 'utf8').replace(/\r\n/g, '\n');
            writeFileSync(join(root, newWf), rewriteWorkflowJs(wfText, lr.num, newTag), 'utf8');
            git(root, ['add', '--', newWf]);
          }

          dropLock(root);
          const rc = git(root, ['commit', '-q', '-m', `plan: renumber ${newTag} (was ${lr.tag})`], { allowFail: true });
          if (rc.status !== 0) die(`git did not commit the renumbered run: ${oneLine(rc)}. Nothing was merged or pushed. ${halfRenumbered(root)}`);
          process.stdout.write(`map: ${lr.tag} -> ${newTag}\n`);
          if (lr.rel === runRel) {
            runRel = newRel;
            wfRel = hasWf ? newWf : '';
            info = parseRunBasename(basename(runRel));
          }
        }

        // Merge remote into local (keeping remote's IDs as receiving branch).
        const localBeforeMerge = git(root, ['rev-parse', 'HEAD']).stdout.trim();
        ours.clear();
        const mr = git(root, ['merge', '--no-ff', '--no-commit', remoteRef], { allowFail: true });
        if (mr.status !== 0 && git(root, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFail: true }).status !== 0) {
          die(`git did not start the merge with ${remote}/${branch}: ${oneLine(mr)} - nothing was merged or pushed. Repair that, then ${again()}`);
        }
        let refused = '';
        try {
          if (mr.status !== 0) {
            const okTickets = resolveTicketsUnion(root);
            const stillUnmerged = names(root, '--diff-filter=U');
            if (!okTickets || stillUnmerged.length > 0) {
              refused = `merge conflict with ${remote}/${branch} in: ${stillUnmerged.join(', ') || 'TICKETS.md'} - resolve manually`;
            }
          }

          if (!refused && baseRef) {
            const ticketMaps = renumberCollidingTickets(root, baseRef, remoteRef, localBeforeMerge, runRel, wfRel);
            for (const [oldT, newT] of ticketMaps) {
              process.stdout.write(`map: ${oldT} -> ${newT}\n`);
            }
          }
        } catch (error) {
          refused = error.why || error.message;
        }
        const marker = !refused && conflictMarker(root, '--cached');
        if (marker) refused = `${marker} has a conflict marker`;
        if (refused) die(undoMerge(root, refused));

        const mergeMsg = `merge: sync ${info.tag} with ${remote}/${branch}`;
        dropLock(root);
        const mc = git(root, ['commit', '-q', '-m', mergeMsg], { allowFail: true });
        if (mc.status !== 0 && !/nothing to commit/i.test(mc.stdout + mc.stderr)) {
          die(undoMerge(root, `git did not commit the merge: ${oneLine(mc)}`));
        }
      });
    }

    // 4. Push to remote.
    const marker = conflictMarker(root, 'HEAD');
    if (marker) die(`${marker} has a conflict marker in the last commit; nothing was pushed. Repair and commit it, then ${again()}`);
    const pushRes = git(root, ['push', '-q', remote, branch], { allowFail: true });
    if (pushRes.status === 0) {
      process.stdout.write(`published: ${info.tag} (${runRel}) -> ${remote}/${branch}\n`);
      return;
    }
    const pushErr = (pushRes.stderr || pushRes.stdout).trim();
    if (attempt < maxAttempts && /non-fast-forward|fetch first|rejected/i.test(pushErr)) {
      continue;
    }
    // git's first line can be only "To <address>": its "! [rejected]" line has the reason
    const reason = (/^ *! .*/m.exec(pushErr) || /^(?!To ).+/m.exec(pushErr) || ['push failed'])[0].trim();
    process.stdout.write(`note: run committed locally; push skipped (${reason}); the run is ${runRel}\n`);
    return;
  }
}

try { main(); }
catch (error) {
  process.stderr.write(`publish-plan.mjs: ${error.message}\n`);
  process.exitCode = error.exit ?? 1;
}
