// A312: an approval names each field of the request, or says which part is not shown.
// The real Bridge, adapters and Session.ask, one stub host for each kind. All the secrets are fake.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Bridge, CUT_WARNING, HIDDEN_WARNING, SIGNS_WARNING, Session, writeState } from "../hooks/cerebro-bridge.mjs";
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
  const t = Date.now(), many = await cursor.ask(ACP, { toolCall: { kind: "other", title: "x y", rawInput: { list: "a/b ".repeat(1e5) } }, options: [] }); assert.match(many.sent, /too long/); assert.ok(Date.now() - t < 2000);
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

const SECRET = "~/.ssh/id_ed25519", WS = [" ", "\t", "\n", "\r\n", "\u00a0", "\u3000"];
const refused = (r, what) => { assert.equal(r.text, undefined, `${what} is on the phone:\n${r.text}`); assert.match(r.sent, /secret-path/, `${what}: ${r.sent}`); };
test("A312: the secret check reads the raw command, not the text for the phone", async () => {
  for (const w of WS) for (const p of [SECRET, ".env"]) {
    refused(await codex.ask(CMD, { command: `cat${w}${p}` }), JSON.stringify(["codex", w, p]));
    refused(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: `cat${w}${p}` } }, options: [] }), JSON.stringify(["acp", w, p]));
    refused(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "sh", args: ["-c", `cat${w}${p}`] } }, options: [] }), JSON.stringify(["acp args", w, p]));
  }
});
test("A312: the secret check reads the parsed commands of codex and each text of an ACP request", async () => {
  refused(await codex.ask(CMD, { command: null, commandActions: [{ type: "unknown", command: "ls" }, { type: "unknown", command: `cat ${SECRET}` }] }), "commandActions");
  for (const kind of ["execute", "other", "edit", "fetch"]) for (const [what, tc] of Object.entries({ title: { title: `cat ${SECRET}` }, input: { title: "run", rawInput: { cmd: `cat ${SECRET}` } }, list: { title: "run", rawInput: { cmd: ["cat", SECRET] } }, content: { title: "run", content: [{ type: "content", content: { type: "text", text: `cat ${SECRET}` } }] } }))
    refused(await cursor.ask(ACP, { toolCall: { kind, ...tc }, options: [] }), `${kind} ${what}`);
});
test("A312: a normal edit is not refused for its text", async () => {
  const text = "// see .env and ~/.ssh/config\n//server/share\nconst a = 1;";
  for (const rawInput of [{ file_path: "a.js", old_string: text, new_string: text }, { path: "a.js", content: text }, { path: "a.js", edits: [{ oldText: text, newText: text }] }]) has(await cursor.ask(ACP, { toolCall: { kind: "edit", title: "a.js: // old => // new", rawInput, locations: [{ path: "a.js" }] }, options: [] }), "a.js");
});
test("A312: only the known texts of an edit are cut, and then the warning is the first and the last line", async () => {
  const long = "y".repeat(900), ends = (r, w) => { const l = r.text.split("\n"); assert.equal(l[0], w, r.text); assert.equal(l.at(-1), w); };
  for (const rawInput of [{ script: long }, { cmd: { run: long } }, { input: [long, "b"] }, { "x.newText": long }]) { const r = await cursor.ask(ACP, { toolCall: { kind: "edit", title: "write a.js", rawInput }, options: [] }); has(r, long); assert.doesNotMatch(r.text, /WARNING/); }
  for (const rawInput of [{ content: long }, { old_string: "a", new_string: long }, { edits: [{ oldText: long, newText: "b" }] }]) { const r = await cursor.ask(ACP, { toolCall: { kind: "edit", title: "write a.js", rawInput }, options: [] }); has(r, "(900 characters, not shown)"); ends(r, CUT_WARNING); }
  has(await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: { command: "sh", content: long } }, options: [] }), long);
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: { type: "update" }, diff: long }]; ends(await codex.ask(EDIT, {}), CUT_WARNING);
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: { type: "update" }, diff: "+ short" }]; has(await codex.ask(EDIT, {}), "+ short");
  ends(await pi.ask("confirm", { title: "allow?", message: gateDecide("write", { path: "a.js", content: long }, { cwd: pi.cwd, home: path.join(root, "pi"), env: {}, profile: "write" }).detail }), CUT_WARNING);
});
test("A312: a request with too many levels is refused", async () => {
  let deep = SECRET; for (let i = 0; i < 40; i++) deep = { a: deep };
  for (const r of [await cursor.ask(ACP, { toolCall: { kind: "execute", title: "run", rawInput: deep }, options: [] }), await codex.ask(CMD, { command: "ls", deep })]) { assert.equal(r.text, undefined); assert.match(r.sent, /levels/); }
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
    if (key !== "command") refused(await codex.ask(CMD, { command: "ls", ...at }), what);
    refused(await cursor.ask(ACP, { toolCall: { kind, title: "do it", rawInput: at }, options: [] }), what);
    refused(await cursor.ask(ACP, { toolCall: { kind, title: "do it", ...at }, options: [] }), what);
    if (key !== "toolCall") refused(await cursor.ask(ACP, { toolCall: { kind, title: "do it", rest: "x" }, ...at, options: [] }), what);
    refused(await cursor.ask(ACP, { toolCall: { kind, title: bad }, options: [] }), what);
  }
});
test("A312: two parts of a request with the same name are both read, and an edit text outside the tool call is read too", async () => {
  const edit = { kind: "edit", title: "write a.js", rawInput: { content: "x" } };
  refused(await cursor.ask(ACP, { toolCall: { ...edit, rest: `cat ${SECRET}` }, rest: "x", options: [] }), "rest in the tool call");
  refused(await cursor.ask(ACP, { toolCall: edit, rawInput: { content: `cat ${SECRET}` }, options: [] }), "rawInput outside");
  refused(await cursor.ask(ACP, { toolCall: edit, newText: `cat ${SECRET}`, options: [] }), "newText outside");
  let deep = "x"; for (let i = 0; i < 40; i++) deep = { a: deep };
  assert.match((await cursor.ask(ACP, { toolCall: edit, other: deep, options: [] })).sent, /levels/);
});
test("A312: the policy reads the command also next to the other texts", () => {
  const ctx = { cwd: codex.cwd, home: path.join(root, "codex"), env: {}, profile: "write" };
  assert.equal(requestPolicy({ kind: "command", command: `cat ${SECRET}`, strings: ["x"] }, ctx).reason, "secret-path");
});
test("A312: many or long paths are refused before the policy looks at the disk", async () => {
  const long = Array.from({ length: 3000 }, (_, i) => ({ path: `d${i}/f` })), t = Date.now();
  assert.match((await cursor.ask(ACP, { toolCall: { kind: "read", title: "read", locations: long }, options: [] })).sent, /too long/);
  codex.b.adapter.files.i1 = long.map((c) => ({ ...c, diff: "" })); assert.match((await codex.ask(EDIT, {})).sent, /too long/);
  for (const one of [{ paths: Array(5000).fill(0).map((_, i) => "" + i) }, { grantPaths: ["x/".repeat(9000)] }, { command: "a/b ".repeat(9000) }]) {
    let said; codex.b.adapter.emit("request", { kind: "command", title: "t", detail: "d", strings: ["x"], ...one }, (d) => { said = d; }); assert.equal(said, "unavailable", JSON.stringify(one).slice(0, 60));
  }
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});
test("A312: codex edit: each field of a change is shown and read, and a strange item id is no error", async () => {
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: "add", diff: "+x", mode: "0777" }, { path: "b.js", kind: { type: "add", more: "k1" }, diff: "" }]; has(await codex.ask(EDIT, {}), "add: a.js", "mode: 0777", "more: k1");
  codex.b.adapter.files.i1 = [{ path: "a.js", kind: { type: "add" }, diff: "+x", from: `cat ${SECRET}` }]; refused(await codex.ask(EDIT, {}), "a field of a change");
  codex.b.adapter.prompt = () => {}; has(await codex.ask(EDIT, { itemId: "constructor" }), "does not name the files");
  has(await pi.ask("confirm", { title: "allow?", message: { run: "it" } }), '"run":"it"'); has(await pi.ask("select", { title: "Go?", options: ["Allow", { run: "it" }] }), "it");
});
