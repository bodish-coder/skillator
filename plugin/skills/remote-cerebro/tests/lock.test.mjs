// A306: the lock when the query for the identity of a process gives no answer in time.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { procIdentity, stateDir } from "../hooks/cerebro-core.mjs";

const BRIDGE = new URL("../hooks/cerebro-bridge.mjs", import.meta.url).href, DEAD = 2 ** 22 + 777;
// The real query runs too long and is stopped, after 0.2 s and not after 15 s. slow: "all", "others" (not for its own pid) or "none".
const SLOW = `import cp from "node:child_process"; import { syncBuiltinESMExports } from "node:module"; import fs from "node:fs";
const real = cp.spawnSync, read = fs.readFileSync, slow = process.env.SLOW, junk = process.env.JUNK;
const hit = (pid) => slow === "all" || slow === String(pid) || (slow === "others" && Number(pid) !== process.pid);
cp.spawnSync = (cmd, args, o) => { const pid = /^(?:ps|powershell\\.exe)$/.test(cmd) && /(?:GetProcessById\\(|-p )(\\d+)/.exec(args.join(" "))?.[1];
  if (pid && hit(pid) && junk) return { status: 0, stdout: junk }; return pid && hit(pid) ? real(process.execPath, ["-e", "setTimeout(() => {}, 1e5)"], { ...o, timeout: 200 }) : real(cmd, args, o); };
fs.readFileSync = (f, ...a) => { const pid = /^\\/proc\\/(\\d+)\\/stat$/.exec(f)?.[1]; if (pid && hit(pid)) throw new Error("no answer"); const got = read(f, ...a); if (/heartbeat$/.test(f)) fs.appendFileSync(home + "/turns", got + "\\n"); return got; };
syncBuiltinESMExports();
const br = await import(${JSON.stringify(BRIDGE)}), home = process.env.LOCK_HOME;
`;
const ARM = `process.on("message", () => { try { br.acquireLock(home, { kind: "bridge", host: "pi" }); process.send("got"); } catch (e) { process.send(e.kind + " " + e.message); } }); process.send("ready");`;
const STOP = `process.exitCode = await br.main(["stop"], { home });`;
function child(t, home, slow, code, stdio = ["ignore", "ignore", "inherit", "ipc"]) {
  const p = spawn(process.execPath, ["--input-type=module", "-e", SLOW + code], { stdio, env: { ...process.env, SLOW: slow, LOCK_HOME: home } });
  t.after(() => p.kill()); return p;
}
const next = (p) => new Promise((ok, no) => { p.once("message", ok); p.once("exit", (c) => no(new Error(`exit ${c}`))); });
function mkHome(t, lock) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cerebro-lock-")); t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  fs.mkdirSync(stateDir(home), { recursive: true }); const f = path.join(stateDir(home), "lock");
  fs.writeFileSync(f, JSON.stringify(lock)); return [home, f];
}
for (const slow of ["others", "all"]) test(`A306: six armings over one stale lock, no identity for ${slow}: one wins, the others say why`, { timeout: 120000 }, async (t) => {
  const [home, f] = mkHome(t, { pid: DEAD, kind: "bridge", host: "pi" });
  const all = Array.from({ length: 6 }, () => child(t, home, slow, ARM)); await Promise.all(all.map(next));
  const said = Promise.all(all.map(next)); for (const p of all) p.send("go");
  const outs = await said; // each winner stays alive until here
  assert.equal(outs.filter((o) => o === "got").length, 1, outs.join("\n"));
  for (const o of outs) if (o !== "got") assert.match(o, /^refused:lock .*cannot tell.*cerebro stop/);
  assert.equal(JSON.parse(fs.readFileSync(f, "utf8")).pid, all[outs.indexOf("got")].pid);
});
test("A306: a lock whose holder cannot be identified is freed by cerebro stop, which kills nothing", { timeout: 60000 }, async (t) => {
  const v = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); t.after(() => v.kill());
  const [home, f] = mkHome(t, { pid: v.pid, ident: "x", kind: "bridge", host: "pi" }), raw = fs.readFileSync(f, "utf8");
  const arm = child(t, home, "all", ARM); await next(arm); arm.send("go");
  assert.match(await next(arm), /^refused:lock .*cannot tell.*cerebro stop/); assert.equal(fs.readFileSync(f, "utf8"), raw);
  const stop = child(t, home, "all", STOP, ["ignore", "pipe", "inherit", "ipc"]); let out = ""; stop.stdout.on("data", (d) => { out += d; });
  assert.equal(await new Promise((ok) => stop.once("close", ok)), 0);
  assert.match(out, new RegExp(`pid ${v.pid}\\b.*not killed`)); assert.equal(v.exitCode ?? v.signalCode, null);
  assert.equal(fs.existsSync(f), false);
  const again = child(t, home, "none", ARM); await next(again); again.send("go"); assert.equal(await next(again), "got");
});
test("A306: cerebro stop lets a live bridge that it cannot identify stop by itself first", { timeout: 60000 }, async (t) => {
  // As a bridge does: it ends when it sees the KILL file.
  const [home] = mkHome(t, {});
  const b = spawn(process.execPath, ["-e", "setInterval(() => { if (require('fs').existsSync(process.argv[1])) process.exit(7); }, 1000)", path.join(stateDir(home), "KILL")], { stdio: "ignore" }); t.after(() => b.kill());
  fs.writeFileSync(path.join(stateDir(home), "lock"), JSON.stringify({ pid: b.pid, ident: "x", kind: "bridge", host: "pi" }));
  const stop = child(t, home, "all", STOP); await new Promise((ok) => stop.once("close", ok));
  assert.equal(b.exitCode, 7);
});
test("A306: a takeover that was so slow that another arming got the mutex does not replace the lock", { timeout: 60000 }, async (t) => {
  const [home, f] = mkHome(t, { pid: DEAD, kind: "bridge", host: "pi" }), raw = fs.readFileSync(f, "utf8"), mutex = `${f}.takeover`;
  // The cleanup of the dead arming runs this program: meanwhile the mutex goes to somebody else.
  const swap = `const fs = require("fs"), m = ${JSON.stringify(mutex)}; fs.rmdirSync(m); setTimeout(() => fs.mkdirSync(m), 50);`;
  fs.writeFileSync(path.join(stateDir(home), "state.json"), JSON.stringify({ armed: true, route: "agy-session", bin: { file: process.execPath, pre: ["-e", swap] } }));
  const arm = child(t, home, "none", ARM); await next(arm); arm.send("go");
  assert.match(await next(arm), /^refused:lock could not take the lock/); assert.equal(fs.readFileSync(f, "utf8"), raw); assert.ok(fs.existsSync(mutex));
});
// A311: the watchdog at the time limit, when the query gives no answer.
const WATCH = `process.send("ready"); process.once("message", async (o) => { const t = Date.now(); await br.runWatchdog(home, "w", o.sup, { pollMs: 50, graceMs: 0, unsureMs: o.unsureMs, wedgeMs: 1000 }); process.send({ ms: Date.now() - t }); });`;
const idle = (t) => { const p = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); t.after(() => p.kill()); return p; };
const quit = (p) => new Promise((ok) => { p.once("exit", ok); p.kill(); }); // before its folder goes
const over = (p) => p.exitCode !== null || p.signalCode !== null;
/** A supervisor that hangs after its time limit, and its host. ident: what the arming recorded. */
async function hung(t, who, unsureMs, ident = procIdentity, { ttl = -1000, beat } = {}) {
  const sup = idle(t), host = idle(t), [home, lock] = mkHome(t, { pid: sup.pid, ident: ident(sup.pid), kind: "native", host: "cursor" });
  const state = path.join(stateDir(home), "state.json");
  fs.writeFileSync(state, JSON.stringify({ armed: true, kind: "native", host: "cursor", route: "cursor-worker", pid: sup.pid, childPid: host.pid, childIdent: ident(host.pid), watchdogId: "w", expiresAt: new Date(Date.now() + ttl).toISOString() }));
  if (beat) fs.writeFileSync(path.join(stateDir(home), "heartbeat"), String(beat));
  const w = child(t, home, who === "host" ? String(host.pid) : who, WATCH); await next(w); w.send({ sup: sup.pid, unsureMs });
  return { sup, host, lock, w, home, state, armed: () => JSON.parse(fs.readFileSync(state, "utf8")).armed };
}
test("A311: a watchdog that cannot identify the supervisor keeps the lock and the state while it tries again", { timeout: 60000 }, async (t) => {
  const h = await hung(t, "others", 1e6); await new Promise((ok) => setTimeout(ok, 3000));
  assert.deepEqual([over(h.sup), over(h.host), fs.existsSync(h.lock), h.armed()], [false, false, true, true]); await quit(h.w);
});
test("A311: no answer to the end: the supervisor and the host are stopped before the lock goes", { timeout: 60000 }, async (t) => {
  const h = await hung(t, "others", 1500), { ms } = await next(h.w); await new Promise((ok) => setTimeout(ok, 500));
  assert.deepEqual([over(h.sup), over(h.host), fs.existsSync(h.lock), h.armed()], [true, true, false, false]); assert.ok(ms >= 1500, `${ms}`);
});
test("A311: a known supervisor is stopped at once, also when the host cannot be identified", { timeout: 60000 }, async (t) => {
  const h = await hung(t, "host", 20000), end = next(h.w); for (let i = 0; i < 300 && !over(h.sup); i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.deepEqual([over(h.sup), over(h.host), h.armed()], [true, false, true]);
  await end; await new Promise((ok) => setTimeout(ok, 500)); assert.deepEqual([over(h.host), fs.existsSync(h.lock), h.armed()], [true, false, false]);
});
test("A311: with an answer: the known supervisor is stopped at once, and a host pid that is another process now is left alone", { timeout: 60000 }, async (t) => {
  const h = await hung(t, "none", 1e6); await next(h.w); await new Promise((ok) => setTimeout(ok, 500));
  assert.deepEqual([over(h.sup), over(h.host), fs.existsSync(h.lock), h.armed()], [true, true, false, false]);
  const o = await hung(t, "none", 1e6, () => "another"); await next(o.w); await new Promise((ok) => setTimeout(ok, 500));
  assert.deepEqual([over(o.sup), over(o.host), fs.existsSync(o.lock)], [true, false, false]); // the watchdog identified its supervisor itself, at its start
});

test("A311: after a recovery the watchdog counts the time without an answer from zero, and gives the last reason", { timeout: 60000 }, async (t) => {
  const h = await hung(t, "others", 6000, procIdentity, { ttl: 1e6, beat: 1 }), beat = path.join(stateDir(h.home), "heartbeat"), good = String(Date.now() + 1e6);
  // Two turns of the watchdog that saw this heartbeat: one turn can take seconds, so a fixed pause is not enough.
  const turns = async (v) => { for (let i = 0; i < 400; i++) { let l = ""; try { l = fs.readFileSync(path.join(h.home, "turns"), "utf8"); } catch { /* no turn yet */ } if (l.split("\n").filter((x) => x === v).length > 1) return; await new Promise((ok) => setTimeout(ok, 50)); } assert.fail("no turn"); };
  await turns("1"); fs.writeFileSync(beat, good); await turns(good); // wedged for a time, then not
  await new Promise((ok) => setTimeout(ok, 3000));
  fs.writeFileSync(h.state, JSON.stringify({ ...JSON.parse(fs.readFileSync(h.state, "utf8")), expiresAt: new Date(Date.now() - 1000).toISOString() }));
  const from = Date.now(); await next(h.w); assert.ok(Date.now() - from >= 5000, `${Date.now() - from} ms`);
  const log = fs.readFileSync(path.join(stateDir(h.home), "audit.log"), "utf8"); assert.match(log, /watchdog: ttl/); assert.doesNotMatch(log, /wedged/);
});
test("A311: an answer of the Windows query that is no number is unknown, not another process", { skip: process.platform !== "win32", timeout: 60000 }, async (t) => {
  process.env.JUNK = "WARNING: profile"; t.after(() => { delete process.env.JUNK; });
  const h = await hung(t, "others", 1e6); await new Promise((ok) => setTimeout(ok, 3000)); assert.deepEqual([over(h.sup), over(h.host), fs.existsSync(h.lock), h.armed()], [false, false, true, true]); await quit(h.w);
});
