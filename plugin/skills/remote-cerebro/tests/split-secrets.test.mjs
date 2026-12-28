// A296: a secret that is split over events or chunks, and the last reply on the attach socket.
// Every case uses a real child or a real socket. All the secrets are fake.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { AttachIpcAdapter, Bridge, NativeSupervisor } from "../hooks/cerebro-bridge.mjs";
import * as core from "../hooks/cerebro-core.mjs";
const { redact } = core;

const ENV_SECRET = "SECRETVALUE-abcdefghij0123456789"; // no known key format: only the env value matches it
const PRIVATE = "PRIVATE KEY"; // joined at run time, so that a secret scanner does not see a key here
const env = { ...process.env, MY_SERVICE_TOKEN: ENV_SECRET, MY_MULTI_SECRET: "firstpart-hidden\nsecondpart-hidden" };
// Each has text that contains "hidden". redact() finds it when the text is whole.
const SAMPLES = {
  pem: `key: -----BEGIN ${PRIVATE}-----\nhiddenAAAA\n\nhiddenBBBB\n-----END ${PRIVATE}-----`,
  pgp: `-----BEGIN PGP ${PRIVATE} BLOCK-----\nVersion: hidden\n\nhiddenCCCC=\n-----END PGP ${PRIVATE} BLOCK-----`,
  pemB64: "LS0tLS1CRUdJTiBhidden\nhiddenDDDD\nhiddenEE==",
  yaml: "db:\n  password: |\n    hidden one\n\n    hidden two\n  host: db1",
  xml: "<cfg><password>\n  hidden one\n  hidden two\n</password><b>shown</b></cfg>",
  xmlInline: "<api_key>hidden one\nhidden two</api_key>",
  xmlTag: '<password\n  type="x">hidden-value</password>',
  assigned: "password:\n  hidden-value",
  quoted: 'api_key =\n"hidden value with spaces"',
  flag: "run --password\nhidden-value",
  bearer: "Authorization: Bearer\nhidden-value",
  basic: "Authorization: Basic\nhiddenvalue",
  env: "x firstpart-hidden\nsecondpart-hidden y",
};
const LINES = Object.entries(SAMPLES).flatMap(([k, s]) => [...s.split("\n"), `-- after ${k}`]);
const AFTER = Object.keys(SAMPLES).map((k) => `-- after ${k}`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await sleep(25); return f(); };
/** Child code: one write for each part, with time between, so that each part is its own chunk. */
const writes = (home, parts, fd) => {
  fs.writeFileSync(path.join(home, "parts.json"), JSON.stringify(parts.map((p) => Buffer.from(p).toString("base64")))); // too long for a command line
  return `const w=JSON.parse(require("fs").readFileSync("parts.json","utf8"));const n=()=>{if(w.length){require("fs").writeSync(${fd},Buffer.from(w.shift(),"base64"));setTimeout(n,40)}else setTimeout(()=>{},1e6)};n();`;
};
const nodeRun = (code) => ({ file: process.execPath, pre: ["-e", code, "--"] });
function tempHome(t, childOf) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cerebro-a296-"));
  t.after(async () => {
    const child = childOf();
    if (child && child.exitCode == null && child.signalCode == null) { const gone = once(child, "exit"); child.kill("SIGKILL"); await gone; }
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  return home;
}

test("A296: redact() finds each sample when it is whole", () => {
  for (const [k, s] of Object.entries(SAMPLES)) assert.ok(!redact(s, { env }).includes("hidden"), `${k}: ${redact(s, { env })}`);
});

/** The real listeners of the bridge, with a session that keeps what the phone would get. */
async function bridgeOutput(t, parts, fd, last) {
  let b; const mirror = [], phone = [];
  const home = tempHome(t, () => b?.adapter?.child);
  b = new Bridge({ host: "gemini", home, cwd: home, env, bin: nodeRun(writes(home, parts, fd)), mirror: (s) => mirror.push(s) });
  b.redactCtx = { env }; b.queued = [];
  b.session = { send: async (s) => { phone.push(redact(s, b.redactCtx)); }, disarm: async () => {} };
  b.startChild().catch(() => {});
  const out = fd === 1 ? phone : mirror;
  assert.ok(await until(() => out.some((s) => s.includes(last))), `no "${last}" in ${JSON.stringify(out)}`);
  return out;
}

for (const [name, fd] of [["stdout to the phone", 1], ["stderr to the mirror", 2]]) {
  test(`A296: ${name}: a secret over several lines, one event for each line, shows no text`, async (t) => {
    const out = await bridgeOutput(t, LINES.map((l) => `${l}\n`), fd, AFTER.at(-1));
    assert.deepEqual(out.filter((s) => s.includes("hidden")), []);
    for (const a of [...AFTER, "host: db1", "<b>shown</b>"]) assert.ok(out.some((s) => s.includes(a)), `${a} is lost`);
  });
}

test("A296: stderr: a line that is dropped at the size limit can still open and close a block", async (t) => {
  const long = "x".repeat(70000);
  const out = await bridgeOutput(t, [`${long}-----BEGIN ${PRIVATE}-----`, "\nhiddenAAAA\n", `${long}-----END ${PRIVATE}-----`, "\nshown again\n"], 2, "shown again");
  assert.deepEqual(out.filter((s) => /hidden|xxx/.test(s)), []);
});

const NORMAL = "a normal line\n";
/** Opens a block, then counts the normal lines that are withheld. */
function withheld(f, opener) {
  assert.match(f(opener), /\[redacted:/);
  let n = 0; while (f(NORMAL) === "") assert.ok(++n < 1e5, "never shown again");
  return n * NORMAL.length;
}
test("A296: a block that never ends is withheld up to a size limit, a small one for a <token> in a sentence", () => {
  const f = core.blockFilter();
  const small = withheld(f, "use: login <token>\n"), large = withheld(f, "<token>\n");
  assert.ok(small > 3000 && small < 5000, `${small}`);
  assert.ok(large > 60000 && large < 70000, `${large}`);
});

test("A296: a key that starts in a block that never ends stays hidden when the limit runs out", () => {
  for (const first of [`-----BEGIN ${PRIVATE}-----\n`, `text -----BEGIN ${PRIVATE}----- `]) {
    const f = core.blockFilter(); let out = f("use: login <token>\n");
    for (let i = 0; i < 200; i++) out += f(NORMAL);
    out += f(first);
    for (let i = 0; i < 200; i++) out += f("hiddenAAAAAAAA\n");
    out += f(`-----END ${PRIVATE}-----\n`) + f("shown\n");
    assert.ok(!out.includes("hidden") && out.includes("shown"), out.slice(0, 200));
  }
});

test("A296: a word that looks like the last base64 line of a key can be the name of the next secret", () => {
  for (const next of ["password: hidden-value", "password:\n  hidden-value", 'api_key =\n"hidden value x"', "password: |\n  hidden one"]) {
    const f = core.blockFilter();
    const out = `LS0tLS1CRUdJTiBhidden\nhiddenEE==\n${next}\nshown again`.split("\n").map((l) => redact(f(`${l}\n`))).join("");
    assert.ok(!out.includes("hidden") && out.includes("shown again"), out);
  }
});

test("A296: a sign-in link below a line that ends with a secret name is shown", () => {
  const f = core.blockFilter();
  assert.equal(f("Open this page to get a token:\n") + f("  https://example.com/device\n"), "Open this page to get a token:\n  https://example.com/device\n");
});

test("A296: one long line does not block the bridge", () => {
  for (const unit of ["a.", "some.pkg-name.", "<token ", "<tokentoken", "token", `-----BEGIN ${PRIVATE}-----`, "password: | "]) {
    const l = unit.repeat(65536 / unit.length), f = core.blockFilter(), t0 = Date.now();
    f(`${l}\n`); f(`${l}\n`);
    assert.ok(Date.now() - t0 < 1500, `${unit}: ${Date.now() - t0} ms`);
  }
});

test("A296: the lines of an env value do not weaken the other rules", () => {
  const pem = (b) => `-----BEGIN ${PRIVATE}-----\n${b}\n-----END ${PRIVATE}-----`;
  const e = { MY_PRIVATE_KEY: pem("envBodyLine1"), A_SECRET: 'hunter22\n"password":\nother-line', DB_PASSWORD: "hunter22-hidden" };
  for (const s of [pem("hiddenBody"), "pw hunter22-hidden end", '"password": hiddenvalue', "x envBodyLine1 hunter22 other-line"]) {
    assert.ok(!/hidden|envBody|hunter|other/.test(redact(s, { env: e })), redact(s, { env: e }));
  }
});

test("A296: the native desk log shows the error of a host that fails at once, but not a cut last line", async (t) => {
  let s; const log = [];
  const home = tempHome(t, () => s?.child);
  const code = `if(!process.argv.includes("worker")){console.log("stub 1");process.exit(0)}require("fs").writeSync(2,"error: not signed in\\nkey ${ENV_SECRET.slice(0, 20)}");process.exit(1)`;
  s = new NativeSupervisor({ host: "cursor", home, cwd: home, env, bin: nodeRun(code), elevated: false, confirm: async () => true, log: (l) => log.push(l) });
  await s.start();
  assert.ok(await until(() => log.some((l) => l.includes("withheld"))), JSON.stringify(log));
  assert.ok(log.includes("[cursor] error: not signed in"), JSON.stringify(log));
  assert.ok(!log.join("\n").includes("SECRETVALUE"));
});

for (const [name, fd] of [["stdout", 1], ["stderr", 2]]) {
  test(`A296: the desk log of the native supervisor: ${name}: split token, env value, split character, several lines`, async (t) => {
    let s; const log = [];
    const home = tempHome(t, () => s?.child);
    const token = `ghp_${"a1B2".repeat(9)}`, euro = Buffer.from("price 10 €\n"), cut = euro.indexOf(0xe2) + 1;
    const parts = [`tok ${token.slice(0, 14)}`, `${token.slice(14)} end\n`, `val ${ENV_SECRET}\n`, euro.subarray(0, cut), euro.subarray(cut), ...LINES.map((l) => `${l}\n`)];
    const code = `if(!process.argv.includes("worker")){console.log("stub 1");process.exit(0)}const go=setInterval(()=>{if(!require("fs").existsSync("go"))return;clearInterval(go);${writes(home, parts, fd)}},25);`; // start() blocks the loop, which would join the chunks
    s = new NativeSupervisor({ host: "cursor", home, cwd: home, env, bin: nodeRun(code), elevated: false, confirm: async () => true, log: (l) => log.push(l) });
    await s.start(); fs.writeFileSync(path.join(home, "go"), "");
    assert.ok(await until(() => log.some((l) => l.includes(AFTER.at(-1)))), JSON.stringify(log));
    const all = log.join("\n");
    assert.ok(!all.includes(token.slice(0, 14)) && !all.includes(token.slice(14)), "a part of the token is shown");
    assert.ok(!all.includes("SECRETVALUE"), "the env value is shown");
    assert.ok(all.includes("price 10 €"), "the character is damaged");
    assert.deepEqual(log.filter((l) => l.includes("hidden")), []);
    for (const a of AFTER) assert.ok(all.includes(a), `${a} is lost`);
  });
}

/** An adapter whose child ends on demand, and an authenticated peer on its real socket. */
async function attached(t) {
  let a;
  const home = tempHome(t, () => a?.child);
  a = new AttachIpcAdapter({ home, cwd: home, env, armToken: "test-nonce", profile: "read", stdio: ["pipe", "ignore", "ignore"], bin: nodeRun('process.stdin.once("data",()=>process.exit(0))') });
  const seen = [];
  for (const e of ["reply", "exit"]) a.on(e, (v) => seen.push([e, v]));
  await a.start();
  const peer = net.createConnection(a.ipc); peer.on("error", () => {});
  t.after(() => { peer.destroy(); a.kill(); });
  await once(peer, "connect");
  peer.write('{"type":"hello","nonce":"test-nonce"}\n');
  assert.ok(await until(() => a.sock), "the bridge did not accept the peer");
  return { a, peer, seen, endChild: async () => { const gone = once(a.child, "exit"); a.child.stdin.write("x"); await gone; } };
}

test("A296: attach: a last reply that is read after the exit of the child comes before the exit event", async (t) => {
  const { peer, seen, endChild } = await attached(t);
  await endChild();
  peer.end('{"type":"reply","text":"LAST"}');
  await until(() => seen.length === 2);
  assert.deepEqual(seen, [["reply", "LAST"], ["exit", 0]]);
});

test("A296: attach: a socket that stays open delays the exit event for a limited time, and it comes once", async (t) => {
  const { seen, endChild } = await attached(t);
  const t0 = Date.now();
  await endChild();
  assert.deepEqual(seen, []);
  assert.ok(await until(() => seen.length), "no exit event");
  assert.ok(Date.now() - t0 < 9000, "no time limit");
  await sleep(300);
  assert.deepEqual(seen, [["exit", 0]]);
});
