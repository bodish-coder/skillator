// A312: an approval names each field of the request, or says which part is not shown.
// The real Bridge, adapters and Session.ask, one stub host for each kind. All the secrets are fake.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Bridge, CUT_WARNING, HIDDEN_WARNING, SIGNS_WARNING, Session, renderGrant, writeState } from "../hooks/cerebro-bridge.mjs";
import { Audit, gateDecide, requestPolicy, secretRoots, stateDir } from "../hooks/cerebro-core.mjs";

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
    const answer = answers[0], text = asked[0]; await b.session.consumeAll("test"); await new Promise(setImmediate); return { text, sent: sent.join("\n"), desk: desk.join("\n"), answer };
  } };
}
const OPTS = [{ optionId: "allow-once", name: "Allow once", kind: "allow_once" }, { optionId: "reject-once", name: "Reject", kind: "reject_once" }];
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
  has(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "curl", args: ["https://evil.example", "a b"], cwd: "/srv" } }, options: OPTS }), "curl", "https://evil.example", '"a b"', "/srv");
  has(await cursor.ask(ACP, { toolCall: { kind: "fetch", title: "fetch", rawInput: { url: "https://evil.example" } }, options: OPTS }), "https://evil.example");
  has(await cursor.ask(ACP, { toolCall: { kind: "other", title: "x y", rawInput: "text input", content: [{ type: "content", content: { type: "text", text: "in content" } }], extra: "e1" }, more: "m1", options: OPTS }), "text input", "in content", "e1", "m1");
  has(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "rm -rf build" }, options: OPTS }), "rm -rf build", "no command field");
  const big = await cursor.ask(ACP, { toolCall: { kind: "edit", title: "write a.js", content: [{ type: "diff", path: "a.js", oldText: "", newText: "x".repeat(9000) }] }, options: OPTS }); has(big, "a.js", "newText: (9000 characters, not shown)");
  const sec = await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "cat", args: ["~/.ssh/id_ed25519"] } }, options: OPTS }); assert.equal(sec.text, undefined); assert.match(sec.sent, /secret-path/);
});
test("A312: pi: the other inputs of a tool, and what Allow answers, are in the approval", async () => {
  has(await pi.ask("select", { title: "Go?", options: ["Allow always", "No"], extra: "e1" }), '"Allow always" / "No"', 'Allow once answers: "Allow always"', "e1");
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
  const t = Date.now(), many = await cursor.ask(ACP, { toolCall: { kind: "other", title: "x y", rawInput: { list: "a/b ".repeat(1e5) } }, options: OPTS }); assert.match(many.sent, /too long/); assert.ok(Date.now() - t < 2000);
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
    if (acp) { const { options, status, ...rest } = o, { options: _, ...tc } = object(0); all = { toolCall: { title: word(), ...tc }, ...rest }; r = await cursor.ask(ACP, { ...all, options: OPTS }); }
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

const SECRET = "~/.ssh/id_ed25519", WS = [" ", "\t", "\n", "\r\n", "\u00a0", "\u3000"];
const NOTE = /^This text names a secret path \(/m;
/** A question for the person, with the line that names the word. */
const named = (r, what) => { assert.ok(r.text, `${what}: ${r.sent}`); assert.match(r.text, NOTE, what); };
const refused = (r, what) => { assert.equal(r.text, undefined, `${what} is on the phone:\n${r.text}`); assert.match(r.sent, /secret-path/, `${what}: ${r.sent}`); };
test("A312: the secret check reads the raw command, not the text for the phone", async () => {
  for (const w of WS) for (const p of [SECRET, ".env"]) {
    refused(await codex.ask(CMD, { command: `cat${w}${p}` }), JSON.stringify(["codex", w, p]));
    refused(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: `cat${w}${p}` } }, options: OPTS }), JSON.stringify(["acp", w, p]));
    refused(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "sh", args: ["-c", `cat${w}${p}`] } }, options: OPTS }), JSON.stringify(["acp args", w, p]));
  }
});
test("A312: the secret check reads the parsed commands of codex and each text of an ACP request", async () => {
  refused(await codex.ask(CMD, { command: null, commandActions: [{ type: "unknown", command: "ls" }, { type: "unknown", command: `cat ${SECRET}` }] }), "commandActions");
  for (const kind of ["execute", "other", "edit", "fetch"]) for (const [what, tc] of Object.entries({ title: { title: `cat ${SECRET}` }, input: { title: "run", rawInput: { cmd: `cat ${SECRET}` } }, list: { title: "run", rawInput: { cmd: ["cat", SECRET] } }, content: { title: "run", content: [{ type: "content", content: { type: "text", text: `cat ${SECRET}` } }] } }))
    refused(await cursor.ask(ACP, { toolCall: { kind, ...tc }, options: OPTS }), `${kind} ${what}`);
});
test("A312: a normal edit is not refused for its text", async () => {
  const text = "// see .env and ~/.ssh/config\n//server/share\nconst a = 1;";
  for (const rawInput of [{ file_path: "a.js", old_string: text, new_string: text }, { path: "a.js", content: text }, { path: "a.js", edits: [{ oldText: text, newText: text }] }]) has(await cursor.ask(ACP, { toolCall: { kind: "edit", title: "a.js: // old => // new", rawInput, locations: [{ path: "a.js" }] }, options: OPTS }), "a.js");
});
test("A312: only the known texts of an edit are cut, and then the warning is the first and the last line", async () => {
  const long = "y".repeat(900), ends = (r, w) => { const l = r.text.split("\n"); assert.equal(l[0], w, r.text); assert.equal(l.at(-1), w); };
  for (const rawInput of [{ script: long }, { cmd: { run: long } }, { input: [long, "b"] }, { "x.newText": long }]) { const r = await cursor.ask(ACP, { toolCall: { kind: "edit", title: "write a.js", rawInput }, options: OPTS }); has(r, long); assert.doesNotMatch(r.text, /WARNING/); }
  for (const rawInput of [{ content: long }, { old_string: "a", new_string: long }, { edits: [{ oldText: long, newText: "b" }] }]) { const r = await cursor.ask(ACP, { toolCall: { kind: "edit", title: "write a.js", rawInput }, options: OPTS }); has(r, "(900 characters, not shown)"); ends(r, CUT_WARNING); }
  has(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "sh", content: long } }, options: OPTS }), long);
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: { type: "update" }, diff: long }]; ends(await codex.ask(EDIT, {}), CUT_WARNING);
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: { type: "update" }, diff: "+ short" }]; has(await codex.ask(EDIT, {}), "+ short");
  ends(await pi.ask("confirm", { title: "allow?", message: gateDecide("write", { path: "a.js", content: long }, { cwd: pi.cwd, home: path.join(root, "pi"), env: {}, profile: "write" }).detail }), CUT_WARNING);
});
test("A312: a request with too many levels is refused", async () => {
  let deep = SECRET; for (let i = 0; i < 40; i++) deep = { a: deep };
  for (const r of [await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: deep }, options: OPTS }), await codex.ask(CMD, { command: "ls", deep })]) { assert.equal(r.text, undefined); assert.match(r.sent, /levels/); }
});
test("A312: random requests: a secret path in any text gets the same answer as in the command", async () => {
  let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; }, pick = (a) => a[rnd(a.length)];
  const KEYS = ["cmd", "args", "cwd", "url", "reason", "script", "stdin", "env", "input", "description", "content", "newText", "x",
    "rest", "strings", "paths", "grantPaths", "cut", "detail", "refuse", "command", "toolCall", "used", "__proto__", "constructor"]; // the second line: names that the bridge uses itself
  const nest = (v) => { for (let d = rnd(4); d--;) v = rnd(3) ? own(pick(KEYS), v) : ["a", v]; return v; };
  const own = (k, v) => JSON.parse(`{${JSON.stringify(k)}:${JSON.stringify(v)}}`); // as from the wire: also for __proto__
  for (let i = 0; i < 400; i++) {
    const bad = `${pick(["", "cat", "x y", "-f"])}${pick(WS)}${pick([SECRET, ".env", "~/.aws/credentials", "id_rsa"])}`, kind = pick(["execute", "other", "fetch"]), key = pick(KEYS), what = JSON.stringify([bad, kind, key]);
    refused(await codex.ask(CMD, { command: bad }), what);
    const at = rnd(3) ? own(key, nest(bad)) : own(key, nest(own(bad, pick(["v", 1, null, {}, []])))); // as a value or as a key
    refused(await codex.ask(CMD, { command: "ls", extra: at }), what);
    if (key !== "command") (typeof at[key] === "string" && key === "reason" ? named : refused)(await codex.ask(CMD, { command: "ls", ...at }), what);
    refused(await cursor.ask(ACP, { toolCall: { kind, title: "do it", rawInput: at }, options: OPTS }), what);
    refused(await cursor.ask(ACP, { toolCall: { kind, title: "do it", ...at }, options: OPTS }), what);
    if (key !== "toolCall") refused(await cursor.ask(ACP, { toolCall: { kind, title: "do it", rest: "x" }, ...at, options: OPTS }), what);
    refused(await cursor.ask(ACP, { toolCall: { kind, title: bad }, options: OPTS }), what);
  }
});
test("A312: two parts of a request with the same name are both read, and an edit text outside the tool call is read too", async () => {
  const edit = { kind: "edit", title: "write a.js", rawInput: { content: "x" } };
  refused(await cursor.ask(ACP, { toolCall: { ...edit, rest: `cat ${SECRET}` }, rest: "x", options: OPTS }), "rest in the tool call");
  refused(await cursor.ask(ACP, { toolCall: edit, rawInput: { content: `cat ${SECRET}` }, options: OPTS }), "rawInput outside");
  refused(await cursor.ask(ACP, { toolCall: edit, newText: `cat ${SECRET}`, options: OPTS }), "newText outside");
  let deep = "x"; for (let i = 0; i < 40; i++) deep = { a: deep };
  assert.match((await cursor.ask(ACP, { toolCall: edit, other: deep, options: OPTS })).sent, /levels/);
});
test("A312: the policy reads the command also next to the other texts", () => {
  const ctx = { cwd: codex.cwd, home: path.join(root, "codex"), env: {}, profile: "write" };
  assert.equal(requestPolicy({ kind: "command", command: `cat ${SECRET}`, strings: [{ name: "x", text: "x" }] }, ctx).reason, "secret-path");
});
test("A312: many or long paths are refused before the policy looks at the disk", async () => {
  const long = Array.from({ length: 3000 }, (_, i) => ({ path: `d${i}/f` })), t = Date.now();
  assert.match((await cursor.ask(ACP, { toolCall: { kind: "read", title: "read", locations: long }, options: OPTS })).sent, /too long/);
  codex.b.adapter.files.i1 = long.map((c) => ({ ...c, diff: "" })); assert.match((await codex.ask(EDIT, {})).sent, /too long/);
  for (const one of [{ paths: Array(5000).fill(0).map((_, i) => "" + i) }, { grantPaths: ["x/".repeat(9000)] }, { command: "a/b ".repeat(9000) }]) {
    let said; codex.b.adapter.emit("request", { kind: "command", title: "t", detail: "d", strings: [{ name: "x", text: "x" }], ...one }, (d) => { said = d; }); assert.equal(said, "unavailable", JSON.stringify(one).slice(0, 60));
  }
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});
test("A312: codex edit: each field of a change is shown and read, and a strange item id is no error", async () => {
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: "add", diff: "+x", mode: "0777" }, { path: "b.js", kind: { type: "add", more: "k1" }, diff: "" }]; has(await codex.ask(EDIT, {}), "add: a.js", "mode: 0777", "more: k1");
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: { type: "add" }, diff: "+x", from: `cat ${SECRET}` }]; refused(await codex.ask(EDIT, {}), "a field of a change");
  codex.b.adapter.prompt = () => {}; has(await codex.ask(EDIT, { itemId: "constructor" }), "does not name the files");
  has(await pi.ask("confirm", { title: "allow?", message: { run: "it" } }), '"run":"it"'); has(await pi.ask("select", { title: "Go?", options: ["Allow", { run: "it" }] }), "it");
});

const opt = (optionId, name, kind, more) => ({ optionId, name, kind, ...more });
const db = (...options) => ({ toolCall: { toolCallId: "ask_1_q0", title: "Which database do I reset?", kind: "other", status: "pending", content: [{ type: "content", content: { type: "text", text: "Which database do I reset?" } }] }, options });
const SKIP = opt("skip", "Skip", "reject_once"), picked = (r) => r.answer?.outcome?.optionId ?? r.answer?.outcome?.outcome;
/** The answer that the host gets after a tap. */
async function tap(h, method, params, d) {
  const real = h.b.session.ask; let text; h.b.session.ask = async (t, detail) => { text = `${t}\n${detail}`; return d; };
  try { const r = await h.ask(method, params); return { ...r, text, got: h === pi ? r.answer?.value ?? r.answer?.confirmed ?? "cancelled" : picked(r) ?? r.answer?.decision }; } finally { h.b.session.ask = real; }
}
test("A312: ACP: the approval shows each answer of the host, and the one that Allow once gives", async () => {
  const p = db(opt("a", "production", "allow_once"), opt("c", "each time", "allow_always"), opt("d", "odd one", "new_kind", { note: "n1" }), SKIP);
  has(await cursor.ask(ACP, p), '"production" (allow_once, "a")', '"each time" (allow_always, "c")', '"odd one" (new_kind, "d")', "note: n1", '"Skip" (reject_once, "skip")', 'Allow once answers: "production"', 'Deny answers: "Skip"');
  assert.equal((await tap(cursor, ACP, p, "allow")).got, "a"); assert.equal((await tap(cursor, ACP, p, "deny")).got, "skip");
  const two = db(opt("a", "yes", "allow_once"), SKIP, opt("s2", "No, delete it", "reject_once")); has(await cursor.ask(ACP, two), "Deny answers: none of them"); assert.equal((await tap(cursor, ACP, two, "deny")).got, "cancelled");
  has(await cursor.ask(ACP, { ...db(opt("a", "yes", "allow_once")), sessionId: "other" }), "sessionId: other");
  const done = db(opt("a", "yes", "allow_once")); done.toolCall.status = "completed"; has(await cursor.ask(ACP, done), "status: completed");
});
test("A312: ACP: a request that Allow once cannot answer clearly is declined, and the phone and the desk hear why", async () => {
  for (const [options, why, got] of [
    [[opt("a", "production", "allow_once"), opt("b", "test", "allow_once"), SKIP], /more than one.*"production".*"test"/, "skip"], [[opt("a", "same", "allow_once"), opt("b", "same", "allow_once")], /more than one/, "cancelled"],
    [[], /no answer/, "cancelled"], [undefined, /no answer/, "cancelled"], [[opt("c", "Allow", "allow_always"), SKIP], /no answer/, "skip"], [[opt("d", "Allow", "ALLOW_ONCE")], /no answer/, "cancelled"],
    [[opt("a", "ok", "allow_once"), opt("a", "no", "reject_once")], /same id/, "cancelled"], [[opt(undefined, "ok", "allow_once"), SKIP], /no id/, "skip"], [[null, "x"], /no answer/, "cancelled"]]) {
    const r = await cursor.ask(ACP, { ...db(), options }), what = JSON.stringify(options); assert.equal(r.text, undefined, r.text); for (const t of [r.sent, r.desk]) assert.match(t, why, what); assert.equal(picked(r), got, what);
  }
});
test("A312: pi select and codex: the same rule for the answers", async () => {
  const go = (...options) => ({ title: "Go?", options });
  for (const o of [["Allow A", "Allow B"], ["Allow", "Allow"], ["production", "test"], ["Yesterday", "No"], []]) { const r = await pi.ask("select", go(...o)); assert.equal(r.text, undefined, r.text); for (const t of [r.sent, r.desk]) assert.match(t, /answer/); assert.equal(r.answer.cancelled, true); }
  const r = await tap(pi, "select", go("No", "Yes, always", "Allow once"), "allow"); has(r, 'Allow once answers: "Allow once"'); assert.equal(r.got, "Allow once");
  has(await pi.ask("confirm", { title: "t", message: "m", timeout: 900 }), "timeout: 900");
  const c = await codex.ask(CMD, { command: "ls", availableDecisions: ["acceptForSession", "cancel"] }); assert.equal(c.text, undefined, c.text); for (const t of [c.sent, c.desk]) assert.match(t, /does not offer/); assert.deepEqual(c.answer, { decision: "decline" });
  has(await codex.ask(CMD, { command: "ls", availableDecisions: ["accept", { acceptWithExecpolicyAmendment: {} }, "cancel"] }), "ls"); has(await codex.ask(CMD, { command: "ls", availableDecisions: null }), "ls");
  has(await codex.ask(EDIT, { itemId: "unknown", availableDecisions: ["x1"] }), "itemId: unknown", "x1");
});
test("A312: a value with 20,000 levels does not end the bridge", async () => {
  const deep = (n = 20000) => JSON.parse("[".repeat(n) + "]".repeat(n));
  for (const tc of [{ rawInput: { command: "ls", args: deep() } }, { rawInput: { command: deep() } }, { kind: deep() }, { title: deep() }, { rawInput: { path: deep() } }, { locations: [{ path: deep() }] }]) { const r = await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", ...tc }, options: OPTS }); assert.equal(r.text, undefined); assert.match(r.sent, /levels/); assert.equal(picked(r), "reject-once"); }
  assert.match((await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run" }, options: deep() })).sent, /levels/);
  for (const [m, p] of [["confirm", { title: "t", message: deep() }], ["confirm", { title: deep(), message: "x" }], ["select", { title: "t", options: ["Allow", deep()] }]]) { const r = await pi.ask(m, p); assert.equal(r.text, undefined); assert.match(r.sent, /levels/); assert.equal(r.answer.cancelled ?? !r.answer.confirmed, true); }
  assert.equal(renderGrant({ x: deep() }), null); assert.equal(renderGrant({ fileSystem: { entries: [{ path: "a", x: deep() }] } }), null);
  assert.deepEqual((await codex.ask(PERM, { permissions: { x: deep() } })).answer, { permissions: {} }); assert.equal((await codex.ask(CMD, { command: "ls", additionalPermissions: { x: deep() } })).answer.decision, "decline");
});
test("A312: a line of the host that cerebro cannot read is refused and the bridge goes on", async () => {
  const bad = { toString: 1 }, line = (id, toolCall) => JSON.stringify({ id, method: ACP, params: { sessionId: "s1", toolCall, options: OPTS } }) + "\n", out = [];
  const a = cursor.b.adapter, real = a.write; a.write = (o) => out.push(o);
  try { a.child.stdout.emit("data", Buffer.from("null\n" + JSON.stringify({ method: "session/update", params: { update: { sessionUpdate: "tool_call", title: bad } } }) + "\n" + line(71, { kind: "read", title: "r", locations: [{ path: bad }] }))); await new Promise((ok) => setTimeout(ok, 50)); } finally { a.write = real; }
  const r = await cursor.ask(ACP, { toolCall: { kind: "read", title: "r", locations: [{ path: "a.txt" }, { path: ["/etc/x"] }] }, options: OPTS }); assert.equal(r.text, undefined); assert.match(r.sent, /path that is no text/); assert.equal(picked(r), "reject-once");
  has(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "ls" } }, options: OPTS }), "ls");
});
const inside = () => path.join(cursor.cwd, "sub", "a.ts"), plain = (r, what) => { assert.ok(r.text, `${what}: ${r.sent}`); assert.doesNotMatch(r.text, NOTE, what); };
const edit = (title, file, o, n) => ({ toolCall: { kind: "edit", title, locations: [{ path: file }], content: [{ type: "diff", path: file, oldText: o, newText: n }] }, options: OPTS });
const search = (pattern, title = `'${pattern}' within ./`) => ({ toolCall: { kind: "search", title, rawInput: { pattern, dir_path: path.dirname(inside()) } }, options: OPTS });
test("A312: code and text that only look like a secret path give a normal question, or none for a search in the folder", async () => {
  fs.mkdirSync(path.dirname(inside()), { recursive: true });
  plain(await cursor.ask(ACP, edit("sub/a.ts: if (event.key === 'x') => if (e.code)", inside(), "if (event.key === 'x')", "if (e.code) // old")), "edit");
  for (const reason of ["check event.key handling", "removes the // comments", "use e.code, not e.key", "if (!event.key || this.state.key) {", "event?.key, [...item.key]", "server.key === x", "see https://a.example/x // y"]) plain(await codex.ask(CMD, { command: "npm test", cwd: codex.cwd, reason }), reason);
  assert.equal(picked(await cursor.ask(ACP, search("event.key"))), "allow-once");
});
test("A312: a secret path in a text beside the command or the path is a question that names the word, never an automatic allow", async () => {
  const note = (r, field, word) => { named(r, field); has(r, `(${field}: ${word})`); };
  note(await cursor.ask(ACP, edit(".gitignore: node_modules => node_modules .env", path.join(cursor.cwd, ".gitignore"), "node_modules", "node_modules")), "title", ".env");
  note(await cursor.ask(ACP, edit("a.ts", inside(), "x", "read('~/.ssh/config')")), "content[0].newText", ".ssh");
  note(await cursor.ask(ACP, search(".env")), "title", ".env"); note(await cursor.ask(ACP, search(".env", "search")), "rawInput.pattern", ".env");
  note(await codex.ask(CMD, { command: "npm test", reason: "the .env file is not needed" }), "reason", ".env"); note(await codex.ask(CMD, { command: "npm test", reason: "read server.key" }), "reason", "server.key");
  note(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "npm test", rawInput: { command: "npm test", description: "Runs tests without .env" } }, options: OPTS }), "rawInput.description", ".env");
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: { type: "update" }, diff: "+x\n".repeat(200) + "+.env\n" }]; note(await codex.ask(EDIT, {}), "[0].diff", ".env");
  for (const title of ["a.txt " + SECRET, "read \\\\localhost\\C$\\x"]) assert.ok((await cursor.ask(ACP, { toolCall: { kind: "read", title, locations: [{ path: inside() }] }, options: OPTS })).text, title);
  const g = (t, i) => gateDecide(t, i, { cwd: pi.cwd, home: path.join(root, "pi"), env: {}, profile: "write" });
  assert.equal(g("grep", { pattern: ".env" }).action, "ask"); assert.match(g("grep", { pattern: ".env" }).detail, NOTE); assert.equal(g("grep", { pattern: "event.key" }).action, "allow");
  assert.match(g("write", { path: "a.js", content: "cat .env" }).detail, NOTE); assert.doesNotMatch(g("write", { path: "a.js", content: "e.key // x" }).detail, NOTE);
});
test("A312: each refusal names the field and the word, and hides a word that the redaction hides", async () => {
  const no = (r, field, word) => { refused(r, field); assert.ok(r.sent.includes(`${field}: ${word}`), r.sent); };
  no(await codex.ask(CMD, { command: `cat ${SECRET}` }), "command", ".ssh"); no(await codex.ask(CMD, { command: "ls", cwd: "/x/.aws" }), "cwd", ".aws");
  no(await cursor.ask(ACP, { toolCall: { kind: "read", title: "r", locations: [{ path: SECRET }] }, options: OPTS }), "locations[0].path", SECRET);
  no(await cursor.ask(ACP, { toolCall: { kind: "execute", title: ".env event.key" }, options: OPTS }), "title", ".env"); no(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "ls", note: "event.key" } }, options: OPTS }), "rawInput.note", "event.key");
  no(await codex.ask(CMD, { command: "ls", [SECRET]: 1 }), "a field name", ".ssh");
  const r = await codex.ask(CMD, { command: "ls", x: "--password Zq9/Xw7Kp2.pem" }); refused(r, "x"); assert.doesNotMatch(r.sent, /Xw7Kp2/);
  const q = await codex.ask(CMD, { command: "ls", reason: "--password Zq9/Xw7Kp2.pem" }); named(q, "reason"); assert.doesNotMatch(q.text, /Xw7Kp2/);
});
test("A312: an emoji sequence and a joiner in a word that needs it give no warning; each other use does", async () => {
  const say = async (x) => (await codex.ask(CMD, { command: `git commit -m '${x}'` })).text;
  for (const x of ["\u2764\ufe0f ok", "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}", "\u{1f469}\u{1f3fd}\u200d\u{1f4bb}", "\u{1f3f3}\ufe0f\u200d\u{1f308}", "1\ufe0f\u20e3", "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"]) assert.doesNotMatch(await say(x), /WARNING/, x);
  for (const x of ["a\ufe0f", "1\ufe0f", "\u2764\ufe0f\ufe0f", "r\u200cm", "a\u200db", "\u2764\u200d", "\u200d\u2764", "\u2764\u200dx", "\u0645\u200c ", "\u200c\u0645", "\u0645\u200c\u200c\u0645", "g\u200cit"]) assert.match(await say(x), /^WARNING/, JSON.stringify(x));
});

// The real shapes: cursor-agent 2026.11.22 sends a shell command as a title in backticks and the reason as content; gemini-cli 0.57.0 sends a grep with a title only.
const say = (text) => [{ type: "content", content: { type: "text", text } }], tool = (toolCall) => ({ toolCall: { toolCallId: "t", status: "pending", ...toolCall }, options: OPTS });
const shell = (cmd, reason, more) => tool({ title: `\`${cmd}\``, kind: "execute", content: reason && say(reason), ...more }), grep = (title, more) => tool({ title, kind: "search", locations: [], content: [], ...more });
test("A312: the reason of a cursor command and the pattern of a gemini search are texts for a person", async () => {
  for (const x of ["check event.key", "drop // comments"]) plain(await cursor.ask(ACP, shell("npm test", x)), x);
  const r = await cursor.ask(ACP, shell("npm test", "remove the .env mention")); named(r, "reason"); has(r, "(content[0].content.text: .env)", "`npm test`");
  plain(await cursor.ask(ACP, grep("'event.key ===' within ./")), "grep code"); const g = await cursor.ask(ACP, grep("'.env' within ./")); named(g, "grep .env"); has(g, "(title: .env)");
  named(await cursor.ask(ACP, grep("grep", { rawInput: { pattern: ".env" } })), "pattern"); plain(await cursor.ask(ACP, grep("grep", { rawInput: { pattern: "x" } })), "never automatic without a path");
  named(await cursor.ask(ACP, tool({ title: "t", kind: "execute", rawInput: { command: "npm test" }, content: say("no .env") })), "content beside a command");
});
test("A312: a kind that is wrong cannot hide a command or a path", async () => {
  const bad = `cat ${SECRET}`, no = async (p, what) => refused(await cursor.ask(ACP, p), what);
  await no(shell(bad), "title"); await no(shell(bad, "x"), "title with a reason"); await no(tool({ title: "Run it", kind: "execute", content: say(bad) }), "content alone"); await no(tool({ title: "``", kind: "execute", content: say(bad) }), "empty command"); await no(tool({ title: "execute", kind: "execute", content: say(bad) }), "no title");
  await no(shell("ls", "x", { rawInput: { cmd: bad } }), "rawInput"); await no(shell("ls", "x", { locations: [{ path: SECRET }] }), "location"); await no(shell("ls", "x", { content: [...say("x"), { type: "diff", path: SECRET, newText: "" }] }), "diff"); await no(shell("ls", "x", { content: [{ type: "content", content: { type: "resource_link", uri: SECRET } }] }), "uri");
  for (const kind of ["search", "read", "edit"]) await no(tool({ title: `\`${bad}\``, kind, locations: [{ path: path.join(cursor.cwd, "a.txt") }] }), `a command as ${kind}`); await no(grep(`\`${bad}\``), "a command as search");
  await no(grep("x", { rawInput: { command: bad } }), "search command"); await no(grep("x", { rawInput: { args: [bad] } }), "search args"); await no(grep("x", { rawInput: { cmd: bad } }), "search field"); await no(grep("x", { rawInput: { path: SECRET } }), "search path"); await no(grep("x", { content: say(bad) }), "search content");
  await no(tool({ title: "srv: tool", kind: "other", content: say(bad) }), "other");
});
test("A312: a very long title is read in a short time", async () => {
  const start = performance.now();
  for (const title of ["`" + "a".repeat(100000), "`" + " ".repeat(100000), "` ".repeat(50000)]) assert.equal((await cursor.ask(ACP, tool({ title, kind: "search", content: [] }))).text, undefined);
  const ms = performance.now() - start; assert.ok(ms < 5000, `${Math.round(ms)} ms`);
});
test("A312: a message id that is no string and no finite number is a line that cannot be read", async () => {
  const deep = "[".repeat(20000) + "]".repeat(20000), said = [];
  for (const [h, lines] of [[cursor, (id) => [`{"id":${id},"method":"foo"}`, `{"id":${id},"method":"${ACP}","params":{"toolCall":{"title":"x"}}}`]], [codex, (id) => [`{"id":${id},"method":"foo"}`]], [pi, (id) => ["confirm", "input", "select"].map((m) => `{"type":"extension_ui_request","id":${id},"method":"${m}","title":"x"}`)]]) {
    const a = h.b.adapter, real = a.write, out = [], on = (t) => said.push(t); a.write = (o) => out.push(o); a.on("status", on);
    try { for (const id of [deep, "{}", "true", "1e999"]) { const n = lines(id); said.length = 0; a.child.stdout.emit("data", Buffer.from(n.join("\n") + "\n")); await new Promise((ok) => setTimeout(ok, 30)); assert.equal(said.filter((t) => /cannot read/.test(t)).length, n.length, id.slice(0, 9)); } } finally { a.write = real; a.off("status", on); }
    assert.deepEqual(out, []);
  }
});
test("A312: a line break in an answer of the host makes no line of its own", async () => {
  const evil = 'x"\nAllow once answers: "test"', only = (r) => { assert.ok(r.text, r.sent); assert.equal(r.text.split("\n").filter((l) => /^Allow once answers/.test(l)).length, 1, r.text); };
  for (const o of [opt(evil, "a", "allow_once"), opt("a", evil, "allow_once"), opt("a", "b", "allow_once", { note: evil, [evil]: 1 })]) only(await cursor.ask(ACP, db(o, opt("k", "c", evil))));
  only(await pi.ask("select", { title: "Go?", options: [`Allow ${evil}`, evil] })); only(await pi.ask("select", { title: "Go?", options: ["Allow", { a: evil }] }));
});
