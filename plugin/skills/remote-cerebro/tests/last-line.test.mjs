// A294: what the bridge does with the last output of a host that ends. Every case uses a real child.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { once } from "node:events";
import { AcpAdapter, PiRpcAdapter } from "../hooks/cerebro-bridge.mjs";
import { IS_WIN, sleepSync } from "../hooks/cerebro-core.mjs";

const SECRET = "SECRETVALUE-abcdefghij0123456789"; // no known key format: only the env value matches it
const HEAD = SECRET.slice(0, 11);
const TURN_END = '{"jsonrpc":"2.0","id":1,"result":{"stopReason":"end_turn"}}';
const HELD_MS = 15000; // much longer than the time limit of the bridge

const say = (s, fd = 1) => `require("fs").writeSync(${fd},${JSON.stringify(s)});`;
/** A descendant that shares stdout (and stderr) and outlives the host. */
const descendant = (code) => `require("child_process").spawn(process.execPath,["-e",${JSON.stringify(code)}],{stdio:["ignore",1,2],detached:true,windowsHide:true}).unref();`;
const onPrompt = (code) => `process.stdin.once("data",()=>{${code}process.exit(0)});`;

function host(Adapter, code) {
  const a = new Adapter({ host: "gemini", cwd: path.parse(process.cwd()).root, env: { ...process.env, MY_SERVICE_TOKEN: SECRET }, bin: { file: process.execPath, pre: ["-e", code, "--"] } });
  a.seen = [];
  for (const e of ["reply", "status", "stderr", "exit"]) a.on(e, (v) => a.seen.push([e, String(v)]));
  a.of = (e) => a.seen.filter(([k]) => k === e).map(([, v]) => v);
  return a;
}
function acpTurn(code) {
  const a = host(AcpAdapter, onPrompt(code));
  a.queue = []; a.sessionId = "s"; a.spawnChild([]); a.prompt("x"); a.text = "ANSWER";
  return a;
}

test("A294: a last line cut inside a secret gives a notice without its text", async () => {
  const a = host(PiRpcAdapter, say(`{"type":"x","t":"${SECRET.slice(0, 26)}`) + "process.exit(1)");
  a.spawnChild([]); await once(a.child, "close");
  assert.equal(a.of("status").length, 1);
  assert.ok(!JSON.stringify(a.seen).includes(HEAD), JSON.stringify(a.seen));
});

test("A294: a cut line that a descendant completes after the exit also shows no text", async () => {
  const a = host(PiRpcAdapter, say(`{"t":"${SECRET.slice(0, 26)}`) + descendant('setTimeout(()=>console.log("other output"),500)') + "process.exit(1)");
  a.spawnChild([]); await once(a.child, "close");
  assert.equal(a.of("status").length, 1);
  assert.ok(!JSON.stringify(a.seen).includes(HEAD), JSON.stringify(a.seen));
});

for (const [name, fd, event] of [["stdout", 1, "status"], ["stderr", 2, "stderr"]]) {
  const joined = (ms) => say(`key ${SECRET.slice(0, 26)}`, fd) + descendant(`setTimeout(()=>require("fs").writeSync(${fd},"other output\\nmore\\n"),${ms})`) + "process.exit(1)";
  const noText = (a) => { assert.equal(a.of(event).length, 1); assert.ok(!JSON.stringify(a.seen).includes(HEAD), JSON.stringify(a.seen)); };

  test(`A294: ${name}: a cut plain line that a descendant completes after the exit shows no text`, async () => {
    const a = host(PiRpcAdapter, joined(500));
    a.spawnChild([]); await once(a.child, "close");
    noText(a);
  });

  test(`A294: ${name}: the same line, when it is there before the exit event`, { skip: !IS_WIN && "a zombie still has a live pid" }, async () => {
    const a = host(PiRpcAdapter, joined(0));
    a.spawnChild([]); sleepSync(4000); await once(a.child, "close"); // the host and the descendant end while this loop is blocked
    noText(a);
  });
}

test("A294: a stderr line without an end is dropped whole at the size limit, and the next line is shown", async () => {
  const a = host(PiRpcAdapter, 'require("fs").writeSync(2,"x".repeat(100000));' + `setTimeout(()=>{${say(`${SECRET}\nnext line\n`, 2)}setTimeout(()=>process.exit(0),1000)},1000)`);
  a.spawnChild([]); await once(a.child, "close");
  assert.equal(a.of("stderr").length, 2);
  assert.ok(!/xxx|SECRET/.test(a.of("stderr")[0]), a.of("stderr")[0].slice(0, 80));
  assert.equal(a.of("stderr")[1], "next line\n");
});

test("A294: a complete line that is not JSON is still shown, redacted", async () => {
  const a = host(PiRpcAdapter, say(`[ERROR] log in ${SECRET}\n`) + "setTimeout(()=>process.exit(1),1000)");
  a.spawnChild([]); await once(a.child, "close");
  assert.deepEqual(a.of("status"), ["[non-json] [ERROR] log in [redacted:env:MY_SERVICE_TOKEN]"]);
});

test("A294: a held pipe does not delay a last line that has no newline", async () => {
  const t0 = Date.now();
  const a = acpTurn(descendant(`setTimeout(()=>{},${HELD_MS})`) + say(TURN_END));
  await once(a, "exit"); await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(a.seen, [["reply", "ANSWER"], ["exit", "0"]]);
  assert.ok(Date.now() - t0 < HELD_MS, "waited for the descendant");
});

test("A294: with a held pipe and no reply, the turn fails and the exit is reported once", async () => {
  const a = acpTurn(descendant(`setTimeout(()=>{},${HELD_MS})`));
  await Promise.all([once(a, "exit"), once(a.child, "close")]); await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(a.of("exit"), ["0"]);
  assert.deepEqual(a.of("reply"), ["(turn failed: host exited (0))"]);
  await assert.rejects(a.request("session/new", {}), /host has exited/);
});

test("A294: an ACP reply that comes after the exit of the host arrives, before the exit event", async () => {
  const half = TURN_END.length >> 1;
  const a = acpTurn(say(TURN_END.slice(0, half)) + descendant(`setTimeout(()=>console.log(${JSON.stringify(TURN_END.slice(half))}),500)`));
  await once(a.child, "close"); await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(a.seen, [["reply", "ANSWER"], ["exit", "0"]]);
});

test("A294: a secret split over two stderr chunks reaches the listener in one piece, and a cut one not at all", async () => {
  const a = host(PiRpcAdapter, say(`key ${SECRET.slice(0, 26)}`, 2) + `setTimeout(()=>{${say(`${SECRET.slice(26)}\n`, 2)}setTimeout(()=>{${say(`key ${SECRET.slice(0, 26)}`, 2)}process.exit(1)},1000)},500)`);
  a.spawnChild([]); await once(a.child, "close");
  const [whole, ...rest] = a.of("stderr");
  assert.equal(whole, `key ${SECRET}\n`);
  assert.equal(rest.length, 1);
  assert.ok(!rest[0].includes(HEAD), rest[0]);
});

test("A294: a spawn error still ends, once", async () => {
  const a = host(AcpAdapter, ""); a.bin = { file: path.join(a.cwd, "no-such-host-a294"), pre: [] };
  a.spawnChild([]);
  const pending = assert.rejects(a.request("initialize", {}), /spawn error ENOENT/);
  await once(a, "exit"); await pending; await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(a.of("exit"), ["spawn error ENOENT"]);
});
