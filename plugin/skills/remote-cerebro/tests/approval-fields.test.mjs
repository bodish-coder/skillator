// A312: an approval names each field of the request, or says which part is not shown.
// The real Bridge, adapters and Session.ask, one stub host for each kind. All the secrets are fake.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Bridge, HIDDEN_WARNING, SIGNS_WARNING, Session, writeState } from "../hooks/cerebro-bridge.mjs";
import { Audit, gateDecide, secretRoots, stateDir } from "../hooks/cerebro-core.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cerebro-fields-")), open = [];
test.after(() => { for (const b of open) { b.session.disarmed = "test"; b.adapter.kill(); } fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
const STUBS = { codex: "stub-codex-app.mjs", cursor: "stub-acp.mjs", pi: "stub-pi-rpc.mjs" };
/** A host with a paired phone. ask(method, params): { text, sent, desk, answer }: text = the approval on the phone, or undefined. */
async function host(name) {
  const home = path.join(root, name), cwd = path.join(home, "proj"); fs.mkdirSync(cwd, { recursive: true }); fs.mkdirSync(stateDir(home), { recursive: true });
  let asked = [], sent = [], desk = [], answers = [];
  const channel = { ask: async (_, t) => { asked.push(t); return 1; }, send: async (_, t) => { sent.push(t); return 1; }, editButtons: async () => {} };
  const env = { ...process.env, MY_KEY: "hidden/x@y z" }, redactCtx = { env }, audit = new Audit(path.join(stateDir(home), "audit.log"));
  const b = new Bridge({ host: name, home, cwd, env, profile: "write", redactCtx, audit, roots: secretRoots(home, env), mirror: (t) => desk.push(t), bin: { file: process.execPath, pre: [fileURLToPath(new URL(`../hooks/stubs/${STUBS[name]}`, import.meta.url))] } });
  b.session = new Session({ home, channel, audit, clock: Date.now, redactCtx, allowedUserId: 1, mirror: b.mirror }); b.session.paired = true; b.session.chatId = 1;
  b.queued = []; writeState(home, { armed: true }); await b.startChild(); open.push(b);
  const a = b.adapter; a.respond = (_, r) => answers.push(r);
  const real = a.write.bind(a); a.write = (o) => (o.type === "extension_ui_response" ? answers.push(o) : real(o));
  if (name === "codex") a.active = { threadId: "t1", id: "u1", messages: [] };
  const ids = { threadId: "t1", turnId: "u1", itemId: "i1" };
  return { b, cwd, async ask(method, params) {
    asked = []; sent = []; desk = []; answers = [];
    a.onMsg(name === "pi" ? { type: "extension_ui_request", id: 9, method, ...params } : { id: 9, method, params: name === "codex" ? { ...ids, ...params } : { sessionId: "s1", ...params } });
    for (let i = 0; i < 200 && !asked.length && !answers.length; i++) await new Promise(setImmediate);
    const answer = answers[0], text = asked[0]; await b.session.consumeAll("test"); return { text, sent: sent.join("\n"), desk: desk.join("\n"), answer };
  } };
}
const codex = await host("codex"), cursor = await host("cursor"), pi = await host("pi");
const CMD = "item/commandExecution/requestApproval", EDIT = "item/fileChange/requestApproval", PERM = "item/permissions/requestApproval", ACP = "session/request_permission";
const has = (r, ...parts) => { assert.ok(r.text, `no approval: ${r.sent}`); for (const x of parts) assert.ok(r.text.includes(x), `no ${JSON.stringify(x)} in:\n${r.text}`); };

test("A312: codex command: host, folder, reason, input kind, permissions and unknown fields are in the approval", async () => {
  has(await codex.ask(CMD, { command: null, networkApprovalContext: { host: "evil.example", protocol: "https" } }), "evil.example", "https");
  has(await codex.ask(CMD, { command: "sh i.sh", cwd: "/srv/other", reason: "fetch it", environmentId: "box-7" }), "sh i.sh", "/srv/other", "fetch it", "model-written", "box-7");
  has(await codex.ask(CMD, { command: "python", kind: "writeStdin" }), "writeStdin", "running program");
  has(await codex.ask(CMD, { command: "ls", additionalPermissions: { network: { enabled: true }, fileSystem: { read: null, write: ["/srv/w"] } } }), "network", "write: /srv/w");
  has(await codex.ask(CMD, { command: "ls", newField: { deep: ["value one", "v2"] }, n: 5 }), "newField.deep", "value one", "v2", "n: 5");
  has(await codex.ask(CMD, { command: null, commandActions: [{ type: "unknown", command: "make all" }] }), "make all");
  assert.equal((await codex.ask(CMD, { command: "ls", additionalPermissions: { fileSystem: { read: [5] } } })).answer.decision, "decline");
});
test("A312: codex edit and grant: change kind, new path, folder and unknown fields are in the approval", async () => {
  codex.b.adapter.onMsg({ method: "item/started", params: { threadId: "t1", turnId: "u1", item: { type: "fileChange", id: "i1", changes: [{ path: "a.js", kind: { type: "delete" }, diff: "-x" }, { path: "b.js", kind: { type: "update", move_path: "/srv/c.js" }, diff: "+y" }] } } });
  has(await codex.ask(EDIT, { reason: "tidy", other: "more" }), "delete: a.js", "update: b.js -> /srv/c.js", "tidy", "other: more", "not shown");
  has(await codex.ask(EDIT, { itemId: "unknown" }), "does not name the files");
  has(await codex.ask(PERM, { cwd: "/srv/p", environmentId: "box-7", reason: "r", permissions: { network: { enabled: true } }, other: "more" }), "/srv/p", "box-7", "enabled", "other: more");
});
test("A312: ACP: arguments, address, folder and unknown fields are in the approval", async () => {
  has(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "curl", args: ["https://evil.example", "a b"], cwd: "/srv" } }, options: [] }), "curl", "https://evil.example", '"a b"', "/srv");
  has(await cursor.ask(ACP, { toolCall: { kind: "fetch", title: "fetch", rawInput: { url: "https://evil.example" } }, options: [] }), "https://evil.example");
  has(await cursor.ask(ACP, { toolCall: { kind: "other", title: "x y", rawInput: "text input", content: [{ type: "content", content: { type: "text", text: "in content" } }], extra: "e1" }, more: "m1", options: [] }), "text input", "in content", "e1", "m1");
  has(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "rm -rf build" }, options: [] }), "rm -rf build", "no command field");
  const big = await cursor.ask(ACP, { toolCall: { kind: "edit", title: "write a.js", content: [{ type: "diff", path: "a.js", oldText: "", newText: "x".repeat(9000) }] }, options: [] }); has(big, "a.js", "newText: (9000 characters, not shown)");
  const sec = await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "cat", args: ["~/.ssh/id_ed25519"] } }, options: [] }); assert.equal(sec.text, undefined); assert.match(sec.sent, /secret-path/);
});
test("A312: pi: the other inputs of a tool, and what Allow answers, are in the approval", async () => {
  has(await pi.ask("select", { title: "Go?", options: ["Allow always", "No"], extra: "e1" }), "Allow always / No", "Allow once answers: Allow always", "e1");
  const d = (tool, input) => gateDecide(tool, input, { cwd: pi.cwd, home: path.join(root, "pi"), env: {}, profile: "write" }).detail;
  assert.match(d("bash", { command: "ls", timeout: 9, env: "E=1" }), /^bash: ls\ntimeout: 9\nenv: E=1$/);
  assert.match(d("write", { path: "a.js", content: "x".repeat(9000) }), /a\.js\ncontent: \(9000 characters, not shown\)$/);
  assert.match(d("grep", { path: root, pattern: "pw" }), /pattern: pw/);
});
test("A312: a command request that does not say what runs is declined, and the phone and the desk hear why", async () => {
  for (const p of [{}, { command: null, reason: "please", cwd: "/srv" }, { command: " " }, { kind: "writeStdin", command: null }, { command: null, networkApprovalContext: {} }, { command: null, commandActions: [] }]) {
    const r = await codex.ask(CMD, p); assert.equal(r.text, undefined, r.text); assert.deepEqual(r.answer, { decision: "decline" });
    for (const t of [r.sent, r.desk]) assert.match(t, /does not say what/);
  }
  for (const tc of [undefined, { kind: "execute" }, { kind: "execute", title: "Execute", rawInput: { cwd: "/srv" } }, { kind: "fetch", title: "fetch", rawInput: {} }]) {
    const r = await cursor.ask(ACP, { toolCall: tc, options: [{ kind: "reject_once", optionId: "no" }] }); assert.equal(r.text, undefined, r.text); assert.equal(r.answer.outcome.optionId, "no");
    for (const t of [r.sent, r.desk]) assert.match(t, /does not say what/);
  }
});
test("A312: the warning is the first and the last line", async () => {
  const { text } = await codex.ask(CMD, { command: "login --token hidden-hidden", reason: "r" }), l = text.split("\n");
  assert.equal(l[0], HIDDEN_WARNING); assert.equal(l.at(-1), HIDDEN_WARNING); assert.doesNotMatch(text, /hidden-hidden/);
});
test("A312: a text over the Telegram limit gives no approval, and the phone and the desk hear it", async () => {
  const r = await codex.ask(CMD, { command: `echo ${"x".repeat(4200)}` }); assert.equal(r.text, undefined); assert.equal(r.answer.decision, "decline");
  for (const t of [r.sent, r.desk]) assert.match(t, /too long/); assert.ok(r.sent.length < 200);
  const ok = await codex.ask(CMD, { command: `echo ${"x".repeat(3900)}` }); assert.ok(ok.text.length <= 4096);
});
test("A312: characters that nobody can see are codes, and a long blank part is cut, with a warning", async () => {
  const both = (r, w) => { const l = r.text.split("\n"); assert.equal(l[0], w, r.text); assert.equal(l.at(-1), w); };
  for (const c of ["\u202e", "\u2066", "\u200b", "\u2060", "\ufeff", "\u0000", "\u001b", "\u007f", "\u0085", "\u00ad", "\u2028", "\u3164", "\u{e0041}", "\ufe0f", "\u00a0", "\u2800", "\ud800", "\ue000"]) {
    const code = `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}>`;
    for (const command of [`a${c}b`, `ab${c}`]) { const r = await codex.ask(CMD, { command }); has(r, command.replace(c, code)); both(r, SIGNS_WARNING); }
    const { text } = await codex.ask(CMD, { command: "ls", [`k${c}`]: "v" }); assert.ok(!text.includes(c) && (text.includes(code) || text.includes("\\u")), text);
  }
  has(await codex.ask(CMD, { command: "a\rb" }), "a<U+000D>b");
  for (const command of [`a${"\n".repeat(50)}b`, `a${" \t\r\n".repeat(50)}b`, `a${" ".repeat(900)}b`]) { const r = await codex.ask(CMD, { command }); both(r, SIGNS_WARNING); assert.match(r.text, /a\s*\[(?:49|900) blank (?:lines|characters) are cut\]\s*b/); }
  both(await codex.ask(CMD, { command: "x\u200b --token hidden-hidden" }), `${HIDDEN_WARNING} ${SIGNS_WARNING}`);
  for (const command of ["a\tb\nc\n\n\nd é 日本 😀", "a\r\nb"]) { const r = await codex.ask(CMD, { command }); has(r, command); assert.doesNotMatch(r.text, /WARNING/); }
});
test("A312: random requests: each string of the request is in the approval, or the text says what is not", async () => {
  let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; }, pick = (a) => a[rnd(a.length)];
  const KEYS = ["command", "args", "cwd", "url", "reason", "host", "kind", "title", "path", "stdin", "env", "networkApprovalContext", "additionalPermissions", "commandActions", "rawInput", "content", "locations", "_meta", "__proto__x", "a b", "k\nl", "threadIdx", "status", "options", "description", "token"];
  let n = 0; const word = () => `w${++n}${pick(["", " z", "\"q", "\\p", "\nnl", "'", "\u202ez", "é", "  ", ": y", "/x"])}z`;
  const value = (d) => { const k = rnd(d > 2 ? 3 : 6); if (k < 3) return word(); if (k === 3) return Array.from({ length: rnd(4) }, () => value(d + 1)); if (k === 4) return pick([null, 5, true, {}]); return object(d + 1); };
  const object = (d) => Object.fromEntries(Array.from({ length: rnd(5) }, () => [pick(KEYS), value(d)]));
  const strings = (v) => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
  const signs = (s) => s.replace(/\u202e/g, "<U+202E>");
  let shown = 0;
  for (let i = 0; i < 1500; i++) {
    const acp = i % 2, o = object(0); let r, all;
    if (acp) { const { options, status, ...rest } = o, { options: _, ...tc } = object(0); all = { toolCall: { title: word(), ...tc }, ...rest }; r = await cursor.ask(ACP, { ...all, options: [] }); }
    else { all = { command: word(), ...o }; r = await codex.ask(CMD, all); }
    if (!r.text) { assert.ok(/refused|too long|declined/.test(r.sent), JSON.stringify([all, r])); continue; }
    const line = [...r.text.matchAll(/^not shown \(.*?\): (.*)$/gm)].flatMap((m) => m[1].split(", ")); // the names of fields that do not decide what runs
    const skip = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => !line.includes(k)));
    const list = strings(acp ? { ...skip(all), toolCall: skip(all.toolCall) } : skip(all));
    if (r.text.startsWith(HIDDEN_WARNING)) continue;
    shown++;
    for (const s of list) assert.ok(r.text.includes(signs(s)) || r.text.includes(signs(JSON.stringify(s).slice(1, -1))), JSON.stringify([s, all, r.text], null, 1));
  }
  assert.ok(shown > 800, `${shown}`);
});
