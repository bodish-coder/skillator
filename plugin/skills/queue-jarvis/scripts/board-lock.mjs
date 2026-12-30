// The board lock for the node tools (A307: moved out of queue.mjs): queue-jarvis, backfill-titles, publish-plan.
// A held lock is refused at once, never broken; the rule: relay-morpheus LOCK_BOARD_S.
import { randomUUID } from 'node:crypto';
import { closeSync, fchmodSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

export function replaceBoard(path, contents, mode, was) {
  const temp = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(temp, 'wx', mode);
  try {
    try {
      writeFileSync(fd, contents);
      if (process.platform !== 'win32') fchmodSync(fd, mode);
    } finally { closeSync(fd); }
    // A305: a run that slept past the lock's limit has lost it (the rule: relay-morpheus LOCK_BOARD_S)
    if ((held && !lockHeld()) || !was.equals(readFileSync(path))) throw new Error(`Another program took the lock or changed ${basename(path)} meanwhile. Nothing was written; run it again.`);
    renameSync(temp, path);
  } catch (error) { unlinkSync(temp); throw error; }
}

let held;   // the lock withLock holds, and our name in it
export function lockHeld() {
  try { return !!held && readFileSync(held.lock, 'utf8') === held.owner; }
  catch { return false; }   // A290: the breaker is done already
}
export function withLock(path, busy, action) {
  const lock = `${path}.lock`;
  let fd;
  try { fd = openSync(lock, 'wx'); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // A307: our caller holds the lock (publish-plan's commit runs the priority hook): work under it
    let owner = '';
    try { owner = readFileSync(lock, 'utf8'); } catch { /* gone again: busy */ }
    if (!owner.trim() || owner.trim() !== process.env.BOARD_LOCK_ME) throw new Error(busy);
    held = { lock, owner };
    try { return action(); }
    finally { held = undefined; }
  }
  const owner = `${process.pid} queue-jarvis ${randomUUID()}\n`;
  try { writeFileSync(fd, owner); }
  catch (error) { closeSync(fd); unlinkSync(lock); throw error; }
  closeSync(fd);
  held = { lock, owner };
  const outer = process.env.BOARD_LOCK_ME;
  process.env.BOARD_LOCK_ME = owner.trim();
  try { return action(); }
  finally {
    held = undefined;
    if (outer === undefined) delete process.env.BOARD_LOCK_ME; else process.env.BOARD_LOCK_ME = outer;
    try { if (readFileSync(lock, 'utf8') === owner) unlinkSync(lock); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
