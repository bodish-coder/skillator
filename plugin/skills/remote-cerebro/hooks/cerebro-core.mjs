// remote-cerebro core: the policy that every route shares. Pure functions plus a
// few small classes, no I/O beyond the filesystem reads a policy needs. The bridge
// (cerebro-bridge.mjs) and the pi extension (pi-cerebro.ts) both import this file,
// so the secret denylist, the gate and the redaction live in exactly one place.
//
// Node >= 20 built-ins only. No dependencies.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawnSync, execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { StringDecoder } from "node:string_decoder";

export const IS_WIN = process.platform === "win32";
// Case-insensitive filesystems by default: NTFS and APFS/HFS+ (gemini's
// normalizePath makes the same call).
const FOLD_CASE = IS_WIN || process.platform === "darwin";
export const VERSION = "1.0.0";

// ---------------------------------------------------------------- locations --

export function stateDir(home) { return path.join(home, ".skillator", "cerebro"); }
export function credsPath(home) { return path.join(home, ".config", "skillator", "cerebro.env"); }
export function userDenyPath(home) { return path.join(home, ".config", "skillator", "cerebro-deny.txt"); }
export function codexHome(home, env) { return env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(home, ".codex"); }

// ------------------------------------------------------------ path handling --

const canon = (p) => {
  let s = path.normalize(p);
  if (s.length > 1 && (s.endsWith("/") || s.endsWith("\\")) && !/^[A-Za-z]:\\$/.test(s)) s = s.slice(0, -1);
  return FOLD_CASE ? s.toLowerCase() : s;
};
export function isUnder(child, parent) {
  const c = canon(child), p = canon(parent);
  if (c === p) return true;
  const sep = IS_WIN ? "\\" : "/";
  return c.startsWith(p.endsWith(sep) ? p : p + sep);
}

/** Turn whatever an agent typed into an absolute path: ~, $HOME, %USERPROFILE%,
 *  \\?\ prefixes, Git-Bash /c/... and relative paths all land on one spelling.
 *  The primary interpretation only; the gate classifies every spelling a host
 *  could open (pathCandidates). Throws Unnormalizable for a device or UNC path. */
export function normalizeInput(raw, { cwd, home, env = {} }) {
  const r = toAbs(String(raw ?? "").trim().replace(/^["']|["']$/g, ""), { cwd, home, env });
  if (r.unsafe) throw new Unnormalizable(r.unsafe, String(raw));
  return r.abs[0];
}
export class Unnormalizable extends Error { constructor(kind, raw) { super(`${kind}: ${raw}`); this.kind = kind; } }

function expandVars(p, home, env) {
  const vars = {
    HOME: home, USERPROFILE: env.USERPROFILE || home,
    APPDATA: env.APPDATA || path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: env.LOCALAPPDATA || path.join(home, "AppData", "Local"),
    CODEX_HOME: codexHome(home, env),
  };
  p = p.replace(/\$\{(\w+)\}|\$env:(\w+)|\$(\w+)|%(\w+)%/gi, (m, a, b, c, d) => vars[(a || b || c || d || "").toUpperCase()] ?? m);
  if (p === "~") return home;
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(home, p.slice(2));
  return p;
}

/** One typed spelling -> {abs: [absolute paths it can mean]} or {unsafe: kind}.
 *  Windows: \\?\X:\ and \\.\X:\ lose their prefix, \\?\UNC\ becomes UNC; every
 *  other device-namespace path (\\?\GLOBALROOT, \\?\Volume{..}, \\.\pipe, \??\)
 *  and EVERY UNC path (\\host\share, //host/share: admin shares, loopback, this
 *  machine's name) cannot be mapped onto the denylist and is refused outright. */
function toAbs(typed, { cwd, home, env }) {
  let p = expandVars(typed === "" ? "." : typed, home, env);
  const out = [];
  if (IS_WIN) {
    let q = p.replace(/\//g, "\\");
    if (/^\\\\[?.]\\/.test(q)) {
      const rest = q.slice(4);
      if (/^[A-Za-z]:(\\|$)/.test(rest)) q = rest;
      else if (/^UNC\\/i.test(rest)) q = "\\\\" + rest.slice(4);
      else return { unsafe: "device-path" };
    } else if (/^\\\?\?\\/.test(q)) return { unsafe: "device-path" };
    if (/^\\\\/.test(q)) return { unsafe: "unc-path" };
    const m = /^\\([a-zA-Z])(\\.*)?$/.exec(q); // Git-Bash /c/... (Node itself would read C:\c\...)
    if (m) out.push(`${m[1].toUpperCase()}:${m[2] || "\\"}`);
    p = q;
  }
  out.push(path.resolve(cwd, p));
  return { abs: out };
}

// pi-coding-agent 0.74.2 dist/core/tools/path-utils.js: expandPath strips ONE
// leading '@' (normalizeAtPrefix), maps Unicode spaces to ' ' (normalizeUnicodeSpaces),
// expands '~' and '~/' with os.homedir(); resolveReadPath then also tries the
// macOS AM/PM, NFD and curly-quote variants of a path that does not exist.
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
// gemini-cli 0.57.0: NULs are stripped, resolveDefensiveToolPath strips '@' and
// then leading slashes from a relative path, resolveToRealPath turns file:// URLs
// into paths and percent-decodes (decodeURIComponent) before resolving.
function typedVariants(s) {
  const out = new Set([s]); let bad = null;
  const add = (x) => { if (typeof x === "string") out.add(x); };
  for (let round = 0; round < 3; round++) {
    for (const v of [...out]) {
      add(v.replace(/\0/g, ""));
      if (v.startsWith("@")) { add(v.slice(1)); add(v.slice(1).replace(/^[\\/]+/, "")); }
      add(v.replace(UNICODE_SPACES, " "));
      if (/^file:/i.test(v)) { try { add(fileURLToPath(v)); } catch { bad = "file-url"; } }
      if (v.includes("%")) { try { add(decodeURIComponent(v)); } catch { /* not percent-encoded */ } }
    }
  }
  return { list: [...out].filter((x) => !/^file:/i.test(x)), bad };
}
// What the filesystem may open for one absolute path: Win32 drops an NTFS stream
// suffix (name::$DATA) and, for non-\\?\ callers, trailing dots and spaces;
// pi's read tries the AM/PM, NFD and curly-quote variants; NFC for macOS input.
function fsVariants(abs) {
  const out = new Set([abs]); let bad = null;
  if (IS_WIN) {
    const root = path.parse(abs).root; const parts = abs.slice(root.length).split("\\");
    const fixed = parts.map((c) => {
      if (c === "." || c === ".." || c === "") return c;
      const s = c.replace(/:.*$/, "").replace(/[. ]+$/, "");
      if (s === "") bad = "dots-only-component";
      return s;
    });
    out.add(root + fixed.join("\\"));
  }
  for (const v of [...out]) {
    out.add(v.replace(/ (AM|PM)\./gi, "\u202F$1.")); out.add(v.normalize("NFD")); out.add(v.normalize("NFC"));
    out.add(v.replace(/'/g, "\u2019")); out.add(v.normalize("NFD").replace(/'/g, "\u2019"));
  }
  return { list: [...out], bad };
}
/** Every absolute path a host could open for what the agent typed, under both
 *  the armed home and this process's own home (pi expands '~' with os.homedir()).
 *  {cands: [...], unsafe: kind|null}; unsafe means deny, whatever else is true. */
export function pathCandidates(raw, { cwd, home, env = {} }) {
  const typed = String(raw ?? "").trim().replace(/^["']|["']$/g, "");
  const { list, bad } = typedVariants(typed);
  const homes = [...new Set([home, os.homedir()].filter(Boolean))];
  const cands = new Set(); let unsafe = bad;
  for (const t of list) for (const h of homes) {
    const r = toAbs(t, { cwd, home: h, env });
    if (r.unsafe) { unsafe ||= r.unsafe; continue; }
    for (const a of r.abs) { const f = fsVariants(a); if (f.bad) unsafe ||= f.bad; for (const x of f.list) cands.add(x); }
  }
  return { cands: [...cands], unsafe };
}

/** Resolve symlinks, junctions and 8.3 short names through the longest existing
 *  prefix; the not-yet-existing remainder is appended as is. */
export function realResolve(abs) {
  let cur = abs; const rest = [];
  for (;;) {
    try {
      const r = fs.realpathSync.native(cur);
      return rest.length ? path.join(r, ...rest.reverse()) : r;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
}

// ------------------------------------------------------- secret-path denylist --

/** Directories and files under the user's home that are never readable from the
 *  phone. references/security.md mirrors this list; this constant is the truth. */
export const SECRET_HOME_PATHS = [
  ".ssh", ".gnupg", ".aws", ".azure", ".config/gcloud", ".kube",
  ".docker/config.json", ".npmrc", ".netrc", ".git-credentials", ".config/gh",
  ".config/skillator", ".skillator/cerebro",
  ".cursor/cli-config.json",
  ".gemini/oauth_creds.json", ".gemini/google_accounts.json", ".gemini/settings.json", ".gemini/.env",
  ".pi/agent/auth.json",
  ".claude.json",
  // browser profiles
  "AppData/Local/Google/Chrome/User Data", "AppData/Local/Microsoft/Edge/User Data",
  "AppData/Local/BraveSoftware", "AppData/Roaming/Mozilla/Firefox/Profiles",
  "Library/Application Support/Google/Chrome", "Library/Application Support/Firefox",
  ".config/google-chrome", ".config/chromium", ".config/BraveSoftware", ".mozilla",
];
// Secret-shaped file names, anywhere (inside the armed folder too).
const SECRET_FILE_NAMES = new Set([".npmrc", ".netrc", "_netrc", ".pgpass", ".git-credentials", ".pypirc", ".htpasswd", ".dockercfg",
  "credentials", "credentials.json", "credentials.yml", "credentials.yaml", "kubeconfig", "terraform.tfvars", "terraform.tfstate"]);
const SECRET_BASENAME = (name) => {
  const n = FOLD_CASE ? name.toLowerCase() : name;
  return n === ".env" || n.startsWith(".env.") || /\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx|tfstate)$/i.test(n) || /^id_/i.test(n)
    || SECRET_FILE_NAMES.has(n.toLowerCase()) || /^secrets?\.(ya?ml|json|toml|env|ini)$/i.test(n) || /^service[-_]?account.*\.json$/i.test(n);
};
// A path through one of these folder names is secret wherever it sits (a copied
// ~/.ssh inside a repo, a backup of ~/.aws).
const SECRET_DIR_NAMES = new Set([".ssh", ".gnupg", ".aws", ".azure", ".kube", ".password-store"]);

export function secretRoots(home, env = {}) {
  const roots = SECRET_HOME_PATHS.map((r) => path.join(home, ...r.split("/")));
  roots.push(path.join(codexHome(home, env), "auth.json"));
  // every ~/.codex*/auth.json and ~/.claude*/.credentials.json (profiles like ~/.codex-bodish)
  try {
    for (const d of fs.readdirSync(home)) {
      if (/^\.codex/i.test(d)) roots.push(path.join(home, d, "auth.json"));
      if (/^\.claude/i.test(d)) roots.push(path.join(home, d, ".credentials.json"));
    }
  } catch { /* home unreadable: the fixed list still applies */ }
  try {
    for (const line of fs.readFileSync(userDenyPath(home), "utf8").split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith("#")) continue;
      try { roots.push(normalizeInput(s, { cwd: home, home, env })); } catch { /* a UNC/device entry: those are refused anyway */ }
    }
  } catch { /* no local additions */ }
  const all = new Set();
  for (const r of roots) { all.add(r); all.add(realResolve(r)); }
  return [...all];
}

export function isSecretPath(abs, roots) {
  for (const r of roots) if (isUnder(abs, r)) return true;
  const parts = abs.split(/[\\/]+/).filter(Boolean).map((c) => (FOLD_CASE ? c.toLowerCase() : c));
  if (parts.slice(0, -1).some((c) => SECRET_DIR_NAMES.has(c)) || SECRET_DIR_NAMES.has(parts[parts.length - 1])) return true;
  return path.basename(abs) !== "" && SECRET_BASENAME(path.basename(abs));
}
/** The deny roots for the armed home AND this process's own home. */
export function allRoots(home, env = {}) {
  return [...new Set([...secretRoots(home, env), ...(os.homedir() && os.homedir() !== home ? secretRoots(os.homedir(), env) : [])])];
}

/** One answer per path: where it really is, whether it is secret, whether it is
 *  inside the armed cwd. Every spelling a host could open (pathCandidates) is
 *  checked, typed AND resolved: secret if ANY is secret, inside only if ALL are
 *  inside. A spelling that cannot be normalised (device or UNC path) is unsafe. */
export function classifyPath(raw, ctx) {
  const { cands, unsafe } = pathCandidates(raw, ctx);
  const roots = ctx.roots || allRoots(ctx.home, ctx.env);
  const realCwd = realResolve(path.resolve(ctx.cwd));
  let secretAt = null, inside = cands.length > 0, real = null; const reals = new Set();
  for (const c of cands) {
    const r = realResolve(c); real ??= r; reals.add(r);
    if (!secretAt && (isSecretPath(c, roots) || isSecretPath(r, roots))) secretAt = c;
    // Inside means the RESOLVED path is under the resolved cwd: a symlink or junction
    // inside the folder that points out of it is outside.
    if (!isUnder(r, realCwd)) inside = false;
  }
  const abs = secretAt || cands[0] || String(raw);
  return { abs, real: real || abs, reals: [...reals], secret: !!secretAt, inside: inside && !unsafe, unsafe };
}

const SECRET_WORDS = /(^|[\\/\s"'=])(\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.netrc|\.npmrc|\.git-credentials|cerebro\.env|arm\.token|auth\.json|cli-config\.json|oauth_creds\.json|google_accounts\.json|\.credentials\.json|\.claude\.json|id_(rsa|ed25519|ecdsa|dsa)[\w.]*|\.env(\.[\w.-]+)?|[\w.-]+\.pem|[\w.-]+\.key)(?=$|[\\/\s"';|&)<>])/i;

// The property "key" in code (event.key, this.state.key, x.key === y), which looks like the name of a key file. Only for a text that a person reads.
const CODE_KEY = /(?<![\w$\\/~%-]|[\w$\\/~]\.)(?:(?:this\??\.(?:[\w$]+\??\.)*|(?:[a-z_$]|ev|kv|el|evt|[Ee]vent|entry|item|node|row|pair|obj|object|prop|props|option|field|column|col|cell|tab|record|element|keyboardEvent)\??\.)key(?![\w$\\/-]|\.\w)|[\w$]+\??\.key(?=\s*[=!]==?))/g;
/** The same words in a text that a person reads, also after the + or - of a diff, without a look at the disk. */
const textSecretHit = (text) => SECRET_WORDS.exec(text.replace(/^[+-]/gm, " ").replace(CODE_KEY, " "))?.[2] ?? null;

/** Best-effort literal scan of a shell command for a secret path. An obfuscated
 *  command still goes to the phone for approval; this only hard-blocks the plain ones.
 *  ctx.prose: the text is not a command, so "//" in it is not a network path. ctx.code: a person reads it, and it can have code in it. */
export function commandSecretHit(command, ctx) {
  const cmd = ctx.code ? String(command ?? "").replace(CODE_KEY, " ") : String(command ?? "");
  const w = SECRET_WORDS.exec(cmd);
  if (w) return w[2];
  const roots = ctx.roots || allRoots(ctx.home, ctx.env);
  for (const tok of new Set(cmd.split(/[\s"'`|;&<>()=,]+/))) {
    if (!tok || !/[\\/~$%.@]/.test(tok)) continue;
    if (/^-/.test(tok) || /^[a-z][a-z0-9+.-]+:\/\//i.test(tok) && !/^file:/i.test(tok)) continue;
    const c = classifyPath(tok, { ...ctx, roots });
    if (c.secret || (c.unsafe && !ctx.prose)) return tok;
  }
  return null;
}

/** Could a recursive search of `dir` read a secret? Deny by default: a tree too
 *  big or too deep to scan counts as "possibly secret", like a hit. */
export function dirHasSecrets(dir, { limit = 3000, maxDepth = 8 } = {}) {
  let seen = 0; const stack = [[dir, 0]];
  while (stack.length) {
    const [d, depth] = stack.pop();
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (++seen > limit) return true;
      if (!e.isDirectory() && SECRET_BASENAME(e.name)) return true;
      if (e.isDirectory() && SECRET_DIR_NAMES.has(FOLD_CASE ? e.name.toLowerCase() : e.name)) return true;
      if (e.isDirectory() && e.name !== ".git") { if (depth >= maxDepth) return true; stack.push([path.join(d, e.name), depth + 1]); }
    }
  }
  return false;
}
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// ------------------------------------------------------------------- the gate --

export const PROFILE_TOOLS = {
  read: ["read", "grep", "find", "ls"],
  write: ["read", "grep", "find", "ls", "bash", "edit", "write"],
};

const EDIT_MAX = 300;
const cutText = (s) => (s.length > EDIT_MAX ? `(${s.length} characters, not shown)` : s);
/** Is a part of an approval left out? cutText and a value with too many levels say so. */
export const CUT = /\((?:\d+ characters|too many levels), not shown\)/;
/** The names of the old and new text of an edit: only these can be cut. */
export const EDIT_TEXT = /(?:^|\.)(?:oldText|newText|old_string|new_string)$|^rawInput\.content$/;
const PI_EDIT_TEXT = /(?:^|\.)(?:oldText|newText)$|^content$/;
/** A list of arguments on one line; one with a blank or a quote is in quotes. */
const argText = (list) => list.map((x) => (/[\s"']|^$/.test(x) ? JSON.stringify(x) : x)).join(" ");
const keyText = (k) => (/^[\w$-]+$/.test(k) ? k : JSON.stringify(k));
const TOO_DEEP = Symbol("too many levels");
/** Each value of a request as [name, raw value]; a list of texts is one value. The text for the phone and the secret check both come from here, so they cannot differ. keys gets each raw name. */
function leaves(v, name, keys, depth = 0) {
  if (v == null) return [];
  if (typeof v !== "object" || (Array.isArray(v) && v.length && v.every((x) => typeof x === "string"))) return [[name, v]];
  if (depth > 20) return [[name, TOO_DEEP]];
  const all = Object.entries(v);
  if (!all.length) return [[name, Array.isArray(v) ? "[]" : "{}"]];
  if (!Array.isArray(v)) for (const [k] of all) keys?.push(k);
  return all.flatMap(([k, x]) => leaves(x, Array.isArray(v) ? `${name}[${k}]` : name ? `${name}.${keyText(k)}` : keyText(k), keys, depth + 1));
}
const isCut = (cut, name, v) => !!cut && typeof v === "string" && cut.test(name);
/** Each field of a request as lines. used: names that the caller shows in another way. ids: names that
 *  do not decide what happens; the last line names them. A field that is in neither list is shown, also one that is new in the protocol. cut: names of long texts that are not shown. */
export function requestLines(request, { used = [], ids = [], cut } = {}) {
  const entries = Object.entries(request ?? {}).filter(([k]) => !used.includes(k));
  const lines = entries.filter(([k]) => !ids.includes(k)).flatMap(([k, v]) => leaves(v, keyText(k)))
    .map(([name, v]) => `${name}: ${v === TOO_DEEP ? "(too many levels, not shown)" : Array.isArray(v) ? argText(v) : isCut(cut, name, v) ? cutText(v) : v}`);
  const left = entries.filter(([k, v]) => ids.includes(k) && v != null).map(([k]) => k);
  return left.length ? [...lines, `not shown (they do not decide what happens): ${left.join(", ")}`] : lines;
}
/** Each text and each name in a request as the host sent it, for the policy: never the text for the phone. {name, text, level}, level "soft":
 *  a text that only a person reads (its name is in soft), "edit": an old or new text of an edit (cut), none: it can decide what happens. null: too many levels to read. */
export function requestStrings(request, { cut, soft = [] } = {}) {
  const keys = [], all = leaves(request, "", keys);
  if (all.some(([, v]) => v === TOO_DEEP)) return null;
  return [...all.flatMap(([name, v]) => [v].flat().filter((x) => typeof x === "string").map((text) => ({ name, text, level: isCut(cut, name, v) ? "edit" : typeof v === "string" && soft.includes(name) ? "soft" : undefined }))),
    ...keys.map((text) => ({ name: "a field name", text }))];
}
/** "field: word" for a hit {field, text, word}. The word alone has lost the name that makes it a secret: it is shown only if the redaction of the whole field leaves it. */
export function hitText({ field, text, word }, clean) {
  const cap = (x) => visible(x.length > 200 ? `${x.slice(0, 200)}...` : x);
  return `${cap(field)}: ${clean(`${field}: ${text}`).includes(word) ? cap(word) : "(hidden)"}`;
}
export const hitNote = (hit, clean) => `This text names a secret path (${hitText(hit, clean)}). Deny it if you do not expect that.`;
const firstHit = (list, find) => { for (const { name, text } of list) { const word = find(text); if (word) return { field: name, text, word }; } return null; };
/** The text of a change that codex names in an earlier message. */
export const diffText = (diff) => (typeof diff === "string" ? cutText(diff) : "(not in the request)");
// All that a screen does not show: control, format, private and unassigned characters, line separators, each blank but the normal one. U+2800 is blank, but no property says so.
// Not these: the variation selector and the joiner in an emoji sequence, and U+200C in a word of a script that needs it (Persian, Hindi).
const UNSEEN = /\r(?!\n)|(?!(?<=\p{ExtPict})\uFE0F|(?<=[0-9#*])\uFE0F(?=\u20E3)|(?<=\p{ExtPict}\uFE0F?|\p{Emoji_Modifier})\u200D(?=\p{ExtPict})|(?<=(?![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{L}\p{M}*)\u200C(?=\p{L}))(?![\t\n\r ])[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;
/** Text for an approval: a character that nobody can see is a code (<U+202E>), and a long blank part is cut. */
export const visible = (s) => s.replace(UNSEEN, (c) => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}>`)
  .replace(/\n(?:[ \t]*\r?\n){3,}/g, (m) => `\n[${m.split("\n").length - 2} blank lines are cut]\n`)
  .replace(/[ \t]{100,}/g, (m) => ` [${m.length} blank characters are cut] `);

/** The pi gate, deny by default. Returns {action: allow|ask|block, reason, detail}. */
export function gateDecide(toolName, input, ctx) {
  const tools = PROFILE_TOOLS[ctx.profile || "read"] || PROFILE_TOOLS.read;
  const roots = ctx.roots || allRoots(ctx.home, ctx.env);
  const c2 = { ...ctx, roots };
  const clean = (x) => redact(x, { env: ctx.env });
  const block = (reason, detail = "") => ({ action: "block", reason, detail });
  const secret = (field, text, word) => block("secret-path", hitText({ field, text: String(text), word }, clean));
  const ask = (reason, detail, cut, hit) => ({ action: "ask", reason, detail: [hit && hitNote(hit, clean), detail, ...requestLines(input, { used: [toolName === "bash" ? "command" : "path"], cut })].filter((x) => x != null).join("\n") });
  if (!tools.includes(toolName)) return block(PROFILE_TOOLS.write.includes(toolName) ? "tool-not-in-profile" : "unknown-tool", toolName);
  if (["read", "grep", "find", "ls"].includes(toolName)) {
    const c = classifyPath(input?.path ?? ".", c2);
    if (c.unsafe) return block("unnormalizable-path", `${c.unsafe}: ${input?.path}`);
    if (c.secret) return secret("path", input?.path ?? ".", String(input?.path ?? "."));
    if (toolName === "grep" && input?.glob && SECRET_WORDS.test(" " + input.glob)) return secret("glob", input.glob, String(input.glob));
    const hit = toolName === "grep" ? firstHit([{ name: "pattern", text: String(input?.pattern ?? "") }], textSecretHit) : null;
    if (!c.inside) return ask("outside-cwd", `${toolName} outside the armed folder: ${c.abs}`, undefined, hit);
    if (toolName === "grep" && c.reals.some((r) => isDir(r) && dirHasSecrets(r)))
      return ask("dir-has-secrets", `grep over ${c.abs}, which holds (or may hold) secret files (.env, keys); approving can send their contents to the phone`, undefined, hit);
    if (hit) return ask("names-secret", `grep in ${c.abs}`, undefined, hit);
    return { action: "allow", reason: "inside-cwd", detail: c.abs };
  }
  if (toolName === "bash") {
    const hit = commandSecretHit(input?.command, c2);
    if (hit) return secret("command", input.command, hit);
    return ask("bash", `bash: ${String(input?.command ?? "")}`);
  }
  // edit / write
  const c = classifyPath(input?.path ?? "", c2);
  if (c.unsafe) return block("unnormalizable-path", `${c.unsafe}: ${input?.path}`);
  if (c.secret) return secret("path", input?.path ?? ".", String(input?.path ?? "."));
  return ask(toolName, `${toolName}: ${c.abs}`, PI_EDIT_TEXT, firstHit((requestStrings(input, { cut: PI_EDIT_TEXT }) || []).filter((x) => x.level), textSecretHit));
}

/** The policy for a structured approval request from an ACP or codex-app host.
 *  req = {kind: read|search|edit|execute|other|command|file|permissions, paths[], command, strings: see requestStrings}.
 *  A deny and an ask can have a hit {field, text, word}: see hitText.
 *  Profile read is read-only on every host: a codex command approval (a command
 *  asking to leave the read-only sandbox) is denied like an ACP execute. */
export function requestPolicy(req, ctx) {
  const roots = ctx.roots || allRoots(ctx.home, ctx.env);
  const c2 = { ...ctx, roots };
  const classify = (list) => (list || []).filter(Boolean).map((p) => ({ ...classifyPath(p, c2), raw: String(p) }));
  const strings = req.strings || [], at = (c) => ({ field: strings.find((x) => x.text === c.raw)?.name ?? "path", text: c.raw, word: c.raw });
  const paths = classify(req.paths);
  // grantPaths: folders a grant covers as a whole (codex permissions, a fileChange
  // grantRoot). A grant over a folder that CONTAINS a secret root is a grant over the secret.
  const grants = classify(req.grantPaths);
  const uns = [...paths, ...grants].find((c) => c.unsafe);
  if (uns) return { action: "deny", reason: "unnormalizable-path", detail: `${uns.unsafe}: ${uns.abs}`, hit: at(uns) };
  const sec = [...paths, ...grants].find((c) => c.secret);
  if (sec) return { action: "deny", reason: "secret-path", detail: sec.abs, hit: at(sec) };
  for (const g of grants) {
    const inner = roots.find((r) => [g.abs, ...g.reals].some((x) => isUnder(r, x)));
    if (inner) return { action: "deny", reason: "grant-contains-secret", detail: `${g.abs} holds ${inner}`, hit: at(g) };
  }
  // Each raw text and name of the request that is not only for a person can say what runs, not only the command.
  if (req.strings === null) return { action: "deny", reason: "the request has too many levels to read" };
  const hard = [{ name: "command", text: req.command }, ...strings.filter((x) => !x.level)].filter((x) => x.text), soft = strings.filter((x) => x.level === "soft");
  const look = (x) => commandSecretHit(x, { ...c2, prose: !req.command && !["execute", "command"].includes(req.kind) });
  const said = look(hard.map((x) => x.text).join("\n")); // all at once: each path only one time
  if (said) return { action: "deny", reason: "secret-path", detail: said, hit: firstHit(hard, look) ?? { field: "request", text: said, word: said } };
  // A request that carries a command runs that command, whatever kind the host put on
  // it (ACP kinds are agent-supplied hints): it is treated as execute, never auto-allowed.
  const readish = ["read", "search", "fetch-local", "list"].includes(req.kind) && !req.command;
  if (ctx.profile === "read" && !readish) return { action: "deny", reason: "profile-read", detail: req.kind };
  // A text that only a person reads can name a secret path (an edit of .gitignore): then the person decides, and hears the word.
  const hit = firstHit(soft, (x) => commandSecretHit(x, { ...c2, prose: true, code: true })) ?? firstHit(strings.filter((x) => x.level === "edit"), textSecretHit);
  if (hit) return { action: "ask", reason: "names-secret", hit };
  if (soft.some((x) => /(?:^|[\s"'`(=,])\\\\[\w.$-]+\\/.test(x.text))) return { action: "ask", reason: "names-network-path" };
  if (readish && paths.length && paths.every((c) => c.inside)) {
    if (req.kind === "search" && paths.some((c) => c.reals.some((r) => isDir(r) && dirHasSecrets(r))))
      return { action: "ask", reason: "dir-has-secrets" };
    return { action: "allow", reason: "inside-cwd" };
  }
  return { action: "ask", reason: readish ? "outside-cwd" : req.kind };
}

// -------------------------------------------------------------- refused flags --

export function checkSpawnArgv(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]); const next = String(argv[i + 1] ?? "");
    const val = (flag) => (a === flag ? next : a.startsWith(flag + "=") ? a.slice(flag.length + 1) : null);
    if (a === "--yolo" || a === "-y") out.push(a);
    else if (a === "--force" || a === "-f") out.push(a);
    else if (/^--dangerously/.test(a)) out.push(a);
    else if (/^--(allowed-tools|computer-use|share-desktop|connect-workspace|sync-dashboard-secrets|mint-github-token|full-auto)\b/.test(a)) out.push(a);
    else if (val("--approval-mode") === "yolo") out.push("--approval-mode yolo");
    else if (val("-a") === "never" || val("--ask-for-approval") === "never") out.push("-a never");
    else if (val("-s") === "danger-full-access" || val("--sandbox") === "danger-full-access") out.push("-s danger-full-access");
    else if ((val("-c") ?? val("--config")) !== null) {
      const v = val("-c") ?? val("--config");
      if (/approval_policy\s*=\s*["']?never/.test(v) || /sandbox_mode\s*=\s*["']?danger-full-access/.test(v)) out.push(`-c ${v}`);
    } else if (val("--listen") !== null && /0\.0\.0\.0|\[::\]/.test(val("--listen"))) out.push(`--listen ${val("--listen")}`);
  }
  return out;
}

// ---------------------------------------------------------- widening configs --

/** Tiny TOML subset: [table], [[array-table]], key = "str" | 'str' | num | bool | [str,...] | {inline}. */
export function parseTomlLite(text) {
  const root = {}; let cur = root;
  for (const raw of String(text).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    let m;
    if ((m = /^\[\[([^\]]+)\]\]$/.exec(line))) { const k = m[1].trim(); (root[k] ||= []).push(cur = {}); continue; }
    if ((m = /^\[([^\]]+)\]$/.exec(line))) {
      cur = root; for (const part of m[1].split(".").map((s) => s.trim().replace(/^"|"$/g, ""))) cur = (cur[part] ||= {});
      continue;
    }
    if ((m = /^([A-Za-z0-9_."-]+)\s*=\s*(.+)$/.exec(line))) cur[m[1].replace(/^"|"$/g, "")] = tomlValue(m[2].trim());
    else throw new Error(`toml: cannot parse line: ${raw}`);
  }
  return root;
}
function tomlValue(v) {
  if (/^".*"$/.test(v)) return JSON.parse(v);
  if (/^'.*'$/.test(v)) return v.slice(1, -1);
  if (/^(true|false)$/.test(v)) return v === "true";
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^\[.*\]$/.test(v)) { const inner = v.slice(1, -1).trim(); return inner ? splitTop(inner).map((x) => tomlValue(x.trim())) : []; }
  if (/^\{.*\}$/.test(v)) { const o = {}; for (const kv of splitTop(v.slice(1, -1))) { const [k, ...r] = kv.split("="); if (k.trim()) o[k.trim()] = tomlValue(r.join("=").trim()); } return o; }
  throw new Error(`toml: unsupported value ${v}`);
}
function splitTop(s) {
  const out = []; let depth = 0, q = null, buf = "";
  for (const ch of s) {
    if (q) { buf += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; buf += ch; continue; }
    if (ch === "[" || ch === "{") depth++;
    if (ch === "]" || ch === "}") depth--;
    if (ch === "," && depth === 0) { out.push(buf); buf = ""; continue; }
    buf += ch;
  }
  if (buf.trim()) out.push(buf);
  return out;
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const readText = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

const CURSOR_SAFE_APPROVAL = new Set(["default", "ask", "manual", "prompt", "request"]);
const CURSOR_UNSAFE_SANDBOX = new Set(["disabled", "off", "none", "danger-full-access", "false"]);

/** gemini policy rules with decision "allow" that may stay in a user or workspace
 *  policy while armed. Deny by default: an allow rule auto-approves past the bridge
 *  (no session/request_permission, so the phone is never asked), whatever the tool -
 *  shell, edit, web_fetch, the read tools, MCP. PLAN-remote-cli.md failure mode 7
 *  permits none, so this list is empty; an entry is a predicate over the parsed rule. */
export const GEMINI_PERMITTED_ALLOW_RULES = [];

/** An admin token or root reaches the phone along with the shell. Unknown counts
 *  as elevated: the arm refuses rather than guess. */
export function whoamiElevated(status, stdout) {
  return status !== 0 || /S-1-16-(12288|16384)\b/.test(stdout || "");
}
export function isElevated() {
  if (!IS_WIN) return typeof process.geteuid === "function" && process.geteuid() === 0;
  const exe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "whoami.exe");
  const r = spawnSync(exe, ["/groups"], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  return whoamiElevated(r.status, r.stdout);
}

/** Failure mode 7: refuse to arm when a host config widens auto-approval. No override. */
export function checkWidening(host, { home, cwd, env = {} }) {
  const out = [];
  if (host === "gemini") {
    for (const f of [path.join(home, ".gemini", "settings.json"), path.join(cwd, ".gemini", "settings.json")]) {
      const j = readJson(f); if (!j) continue;
      const mode = j.general?.defaultApprovalMode ?? j.defaultApprovalMode;
      if (mode !== undefined && mode !== "default") out.push(`${f}: general.defaultApprovalMode = ${mode}`);
      const allowed = j.tools?.allowed ?? j.allowedTools;
      if (Array.isArray(allowed) && allowed.length) out.push(`${f}: tools.allowed is not empty`);
    }
    for (const dir of [path.join(home, ".gemini", "policies"), path.join(cwd, ".gemini", "policies")]) {
      let files = []; try { files = fs.readdirSync(dir).filter((n) => n.endsWith(".toml")); } catch { continue; }
      for (const n of files) {
        let t; try { t = parseTomlLite(readText(path.join(dir, n))); } catch { out.push(`${path.join(dir, n)}: unreadable policy`); continue; }
        for (const r of [].concat(t.rule || [])) {
          if (String(r?.decision ?? "").trim().toLowerCase() !== "allow") continue;
          if (GEMINI_PERMITTED_ALLOW_RULES.some((ok) => ok(r))) continue;
          const names = [].concat(r.toolName ?? []);
          out.push(`${path.join(dir, n)}: allow rule for ${[r.mcpName ? `mcp ${r.mcpName}` : null, names.join(",") || null, r.commandPrefix || r.commandRegex ? "shell commands" : null].filter(Boolean).join(" ") || "every tool"}`);
        }
      }
    }
  }
  if (host === "codex") {
    const f = path.join(codexHome(home, env), "config.toml");
    const t = readText(f);
    if (t) {
      for (const line of t.split(/\r?\n/)) {
        if (/^\s*approval_policy\s*=\s*["']?never/.test(line)) out.push(`${f}: approval_policy = never`);
        if (/^\s*sandbox_mode\s*=\s*["']?danger-full-access/.test(line)) out.push(`${f}: sandbox_mode = danger-full-access`);
      }
    }
  }
  if (host === "cursor") {
    const f = path.join(home, ".cursor", "cli-config.json");
    const j = readJson(f);
    if (j) {
      for (const e of [].concat(j.permissions?.allow ?? [])) if (/^(\*|[A-Za-z]+\(\*{1,2}\))$/.test(String(e).trim())) out.push(`${f}: permissions.allow has blanket entry ${e}`);
      if (j.approvalMode !== undefined && !CURSOR_SAFE_APPROVAL.has(String(j.approvalMode).toLowerCase())) out.push(`${f}: approvalMode = ${j.approvalMode}`);
      const sb = typeof j.sandbox === "object" && j.sandbox !== null ? (j.sandbox.mode ?? j.sandbox.enabled) : j.sandbox;
      if (sb !== undefined && CURSOR_UNSAFE_SANDBOX.has(String(sb).toLowerCase())) out.push(`${f}: sandbox = ${sb}`);
    }
  }
  return out;
}

// ------------------------------------------------------------------ redaction --

const SECRET_WORD = "(?:secret|passw(?:or)?d|passphrase|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)";
// A whole word that has one of these in it. The look back from its end keeps a long word fast.
const SECRET_NAME = String.raw`[A-Za-z0-9_.-]+(?![A-Za-z0-9_.-])(?<=${SECRET_WORD}[A-Za-z0-9_.-]*)`;
const SPACED_NAME = "(?:api|access|private|secret|signing|encryption|master|pre-?shared) keys?";
const ANY_NAME = `(?:${SECRET_NAME}|${SPACED_NAME})`;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi;
// The next line of a base64 key, with its indent. Not the name in "name: value", if it is no long run and has no padding.
const B64_LINE = String.raw`[ \t]*[A-Za-z0-9+/=]+(?![A-Za-z0-9+/=])(?:(?<===)|(?<=[A-Za-z0-9+/=]{24})(?=[_.-])|(?![_-]|\.\S|["']?[ \t]*:|[ \t]*=))`;
// Not one: the start of another secret, whose rest would show. NAME= is one only if its value is base64 too.
// The first part looks at a word that has other characters in it, the second at NAME= at the end of a word: so only one of them reads on.
const B64_NAME = String.raw`(?:[A-Za-z0-9+/=]*[+/=])?${SECRET_NAME}["']?[ \t]*[:=]`;
const B64_NOT = String.raw`(?:(?![A-Za-z0-9+/=]+(?:\s|$))${B64_NAME}|${B64_NAME}(?=\s|$)(?!\s*[A-Za-z0-9+/=]+(?:\s|$))|(?:[A-Za-z0-9+/=]*[+/=])?(?:Bearer\s|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{5,}\.|AIza[A-Za-z0-9]*[_-]))`;
const B64_LAST = /(\[redacted:private-key-b64\][ \t]*[\r\n]+[ \t]*)[A-Za-z0-9+/]+=+/g; // its last line can look like NAME=
// A token directly after a long word: the key takes the word, but not the start of the token.
const TOKEN_START = /(?:gh[pousr]|github|glpat|npm|hf|[rs]k|xox[abposr]|AIza[A-Za-z0-9]*)$/;
const b64Label = (m, at, all) => `[redacted:private-key-b64]${/[_-]/.test(all[at + m.length] ?? "") ? TOKEN_START.exec(m.slice(-40))?.[0] ?? "" : ""}`;
const ESCAPED_EOL = String.raw`(?:\\+r)?\\+n`; // a line end as "\n" in JSON or in a one-line env value
const PATTERNS = [
  ["bot-token", /\b\d{6,12}(?::|%3[aA])[A-Za-z0-9_-]{30,}\b/g],
  // PEM and PGP: "-----BEGIN ... KEY-----" and "-----BEGIN PGP PRIVATE KEY BLOCK-----"
  ["private-key", /-----BEGIN [A-Z0-9 ]*KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*KEY(?: BLOCK)?-----|$)/g],
  ["private-key-b64", new RegExp(String.raw`\bLS0tLS1CRUdJTi[A-Za-z0-9+/=]*(?:(?:[ \t]*[\r\n]+|${ESCAPED_EOL})(?![ \t]*${B64_NOT})${B64_LINE})*`, "gi")], // base64 of "-----BEGIN"
  // Distinctive prefixes match even glued to other word characters (xxxghp_...): a tool
  // line, a URL or a cut buffer has no word boundary to offer. sk- keeps its \b ("disk-").
  ["stripe-key", /[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ["openai-key", /\bsk-[A-Za-z0-9_-]{8,}/g],
  ["github-token", /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ["gitlab-token", /glpat-[A-Za-z0-9_-]{20,}/g],
  ["npm-token", /npm_[A-Za-z0-9]{30,}/g],
  ["huggingface-token", /\bhf_[A-Za-z0-9]{30,}/g],
  ["google-api-key", /AIza[0-9A-Za-z_-]{30,}/g],
  ["aws-key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["slack-token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/g],
  // From the start of a word, with the look back from the end of its first part: a long word with many "eyJ" stays fast.
  ["jwt", /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]+(?![A-Za-z0-9_-])(?<=(?:\b|(?<=\\[nrt]))eyJ[A-Za-z0-9_-]{5,})\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g],
  ["bearer", BEARER],
];
// In JSON a word can start directly after "\n", which is no \b.
const AFTER_EOL = PATTERNS.filter(([, re]) => re.source.startsWith("\\b")).map(([kind, re]) => [kind, new RegExp(`(?<=\\\\[nrt])${re.source.slice(2)}`, re.flags)]);
// scheme://user:PASSWORD@host - the password goes (it may hold '/'), the rest stays
// readable. host:PORT/path@x is not a password: a run of digits then '/' is skipped. An "@" in
// the password is a part of it, up to the last one before a "/".
const URL_CREDS = /([a-z][a-z0-9+.-]{0,60}:\/\/[^\s:/@]+:)(?!\d+\/)([^\s@]+(?:@[^\s@/]*(?=@))*)@/gi;
const URL_NO_USER = new RegExp(URL_CREDS.source.replace("@]+:", "@]*:"), URL_CREDS.flags); // redis://:PASSWORD@host
/** In https://a:b@x?c=@y and https://a:80;b@y the host can be x or a, and not y: if the hidden text can have such a character, the marker says so.
 *  Clear is only text that sh, PowerShell and cmd do not change (one %XX: two can be a %NAME% of cmd), and the marker of a token whose pattern takes only such text. */
const TOKEN_MARK = /\[redacted:(?:(?:stripe|openai|google-api|aws)-key|(?:github|gitlab|npm|huggingface|slack)-token|jwt)\]/g;
const urlMark = (all, head, p) => (/^\[redacted:url-password(?:,THE-HOST-IS-NOT-CLEAR)?\]$/.test(p) ? all : `${head}[redacted:url-password${/^[\w.+:-]*(?:%[\da-f]{2}[\w.+:-]*)?$/i.test(p.replace(TOKEN_MARK, "")) ? "" : ",THE-HOST-IS-NOT-CLEAR"}]@`);
/** The last step for each text, so that no rule can come after it: a marker that can hide the end of a host, because no clear host and "/" are visible
 *  before it, says so. Behind a space only if an "@" follows ("https://a.b, token: x" is text). A marker at the start of a line belongs to the line before too. */
const HOST_PART = /:\/\/|\[redacted:[^\]\r\n]{1,200}\]/g;
const HOST_SAFE = new RegExp(String.raw`^(?:${TOKEN_MARK.source}|\[redacted:(?:url-password|[^\]]*,THE-HOST-IS-NOT-CLEAR)\])$`);
const HOST_CLEAR = /:\/\/(?:[\w.+-]*(?::(?:\[redacted:url-password[^\]]{0,30}\])?)?@)?[\w.-]+(?::\d+)?[/?#]/y;
const markHosts = (s) => (!s.includes("://") ? s : s.replace(/[^\n]+(?:(?=\n\W{0,200}?\[redacted:)\n[^\n]*)*/g, (line) => {
  const at = line.lastIndexOf("@"); let open = false, space = false, pos = 0;
  return line.replace(HOST_PART, (m, i) => {
    space ||= /\s/.test(line.slice(pos, m.endsWith(" until its end]") ? i - 1 : i).replace(/(?<=[:=][ \t]{0,9})\r?\n\W*$/, "")); pos = i + m.length;
    if (m === "://") { HOST_CLEAR.lastIndex = i; open = !HOST_CLEAR.test(line); space = false; return m; }
    return !open || HOST_SAFE.test(m) || (space && at < i) ? m : `${m.slice(0, -1)},THE-HOST-IS-NOT-CLEAR]`;
  });
}));
/** Word by word and only up to the last "@": the pattern is slow on a long word without one. */
const redactUrls = (s, re = URL_CREDS) => (s.includes("@") ? s.replace(/\S+/g, (w) => {
  const i = w.lastIndexOf("@") + 1; return i ? w.slice(0, i).replace(re, urlMark) + w.slice(i) : w;
}) : s);
const NAME_START = "(?<![A-Za-z0-9_.-])"; // one start for each word: \b gives one at each "." of a long word
const YAML_PROP = String.raw`(?:!<[^<>\s]{0,200}>[^\s"',;]{0,1000}|!(?!<[^<>\s]{0,200}>)[^\s"',;]{0,1000}|&[^\s"',;&]{1,1000})[ \t]+`; // password: !!str x. Hidden too: it can be a part of the value.
const FLAG_NAME = "--(?:password|passwd|passphrase|token|secret|api-key|apikey|access-token|auth-token|client-secret)";
// After NAME: a --password, and after its line end a second NAME: or "NAME":, is no value: the next secret starts there.
const NOT_NAME = String.raw`(?!\s*${FLAG_NAME}\s|[^\S\r\n]*[\r\n]\s*(?:${SECRET_NAME}[ \t]*[:=][\s"']|["']${SECRET_NAME}["']\s*:))`;
// In token="a' password="..." the third quote opens the next value: it does not end the first one.
const NO_OPENING = String.raw`(?<!${SECRET_WORD}[A-Za-z0-9_.-]*(?:\\*["'])?\s*[:=]\s*|${FLAG_NAME}\s+)`;
// name = "a quoted value, spaces and all". The second form has the other quote or \" in it.
// Hundreds of tags are no YAML, and each name in them costs time: the rest of such a run goes, the value after it stays in reach.
const YAML_PROPS = new RegExp(`(?<!\\S)((?:${YAML_PROP}){100})(?:${YAML_PROP})+`, "g");
// <password hint='...> text</password>: the quote has no end.
const XML_OPEN_QUOTE = new RegExp(String.raw`(<(${SECRET_NAME})\s(?=[^<>]{0,200}["'])[^>]{0,400}>)(?!\[redacted)[^<]+(?=</\2\s*>)`, "gi");
const quoted = (esc) => new RegExp(String.raw`${NAME_START}(${SECRET_NAME}(?:${esc}["'])?\s*[:=]${NOT_NAME}\s*)(?:${YAML_PROP})*(${esc}(?:"""|'''|["']))(?!\[redacted)([^"'\n]{6,}?(?<!\\)\2|(?:(?!\2)(?:\\.|[^\\\n])){6,}?(?=\2)${NO_OPENING}\2|[^"'\n]{6,}?\2)`, "gi");
const QUOTED_ASSIGNED = quoted(""), QUOTED_ESCAPED = quoted(String.raw`\\*`); // the second: {\"password\": \"x\"}
// name = value / name: value where the name says secret (aws_secret_access_key=...,
// password: ..., api_key=...). The value goes; the name stays.
const assigned = (guard, esc = "") => new RegExp(String.raw`${NAME_START}(${SECRET_NAME}(?:${esc}["'])?\s*[:=]${guard}\s*(?:${esc}["'])?)(?!\[redacted)((?:(?:${YAML_PROP})+(?!${FLAG_NAME}\s|${SECRET_NAME}["']?\s*[:=]))?[^\s"',;]{6,})`, "gi");
const ASSIGNED = assigned(NOT_NAME), ASSIGNED_NAME = assigned(""), ASSIGNED_ESCAPED = assigned(NOT_NAME, String.raw`\\*`); // the second: a value can look like a name too (My-token1=)
// Space over lines, with the + or - of a diff at the start of a line.
const DIFF_GAP = String.raw`\s*(?:(?<=[\r\n])[-+](?=[\s"'<\]])\s*)*`;
// name: ["a", "b"] - each item. An item is one word or has quotes: "token: [see the page]" is text.
const LIST_ITEM = String.raw`\[redacted:[^\]\s]*\]|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|(?![-+](?:[\s"'\]]|$))[^\s"',\[\]{}]+`; // not the mark of a diff: DIFF_GAP takes it. Only an item on a changed line can come without a comma before it.
const LIST = new RegExp(String.raw`${NAME_START}(${ANY_NAME}["']?\s*[:=]\s*(?:${YAML_PROP}){0,2})(\[(?!redacted:)${DIFF_GAP}(?:(?:${LIST_ITEM})${DIFF_GAP}(?:,${DIFF_GAP}|(?=\]|$)|(?=["'])(?<=[\r\n][-+][ \t]*)))+)`, "gi");
const redactLists = (s) => s.replace(LIST, (_, head, list) => head + list.replace(new RegExp(LIST_ITEM, "g"), (w) => {
  const q = /^["']/.exec(w)?.[0] ?? ""; return w.length < 6 + 2 * q.length || /^["']?\[redacted:[^\]]*\]["']?$/.test(w) ? w : `${q}[redacted:assigned-secret]${q}`;
}));
// "name": and its value on the next line, in a diff: the old and the new one.
const DIFF_STRING = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`;
const DIFF_VALUE = new RegExp(String.raw`(${NAME_START}${SECRET_NAME}["']?[ \t]*:[ \t]*\r?\n)((?:[-+][ \t]*(?:${DIFF_STRING})[ \t]*(?:,[ \t]*)?(?:\r?\n|$))+)`, "gi");
const redactStrings = (_, head, x) => head + x.replace(new RegExp(DIFF_STRING, "g"), (v) => (v.length < 8 || /^.\[redacted:/.test(v) ? v : `${v[0]}[redacted:assigned-secret]${v[0]}`));
// name = "old" -> "new" (terraform): the new value.
const NEW_VALUE = new RegExp(String.raw`(${NAME_START}${SECRET_NAME}["']?[ \t]*[:=][ \t]*"(?:\\.|[^"\\\n])*"[ \t]*[-=]>[ \t]*)("(?:\\.|[^"\\\n])*")`, "gi");
// "a""b": a doubled quote does not end the value.
const DOUBLED = /(\[redacted:assigned-secret\](["']))(?:\2[^"'\n]+\2)+/g;
// \"name\":\"a\\\"b\": JSON in a string, with an escaped quote in the value.
const JSON_IN_STRING = new RegExp(String.raw`(${NAME_START}${SECRET_NAME}\\"\s*:\s*\\")(?!\[redacted)((?:[^"\\\n]|\\\\(?:\\["\\]|[^"\\\n]))+)(?=\\")`, "gi");
// CLI flags: --password hunter2, --token=x (the = form is ASSIGNED's).
const FLAG = new RegExp(String.raw`(^|\s)(${FLAG_NAME}\s+)(?!\[redacted|-)((?:"(?:\\.|[^"\\\n]){2,}"|'(?:\\.|[^'\\\n]){2,}')(?![A-Za-z0-9_$%+/=-])\S*|\S{4,})`, "gi");
const BASIC_AUTH = /\b(Authorization:\s*Basic\s+)[A-Za-z0-9+/]{6,}=*/gi;
const FLAG_AFTER_EOL = new RegExp(FLAG.source.replace("(^|\\s)", "((?<=\\\\[nrt]))"), "gi");
const BASIC_QUOTED = /(Authorization(?:\\*["'])?\s*[:=]\s*(?:\\*["'])?Basic\s+)[A-Za-z0-9+/]{6,}=*/gi;
const LINK = /^\s*["']?https?:\/\//i;
/** Replaces the values of ASSIGNED or QUOTED_ASSIGNED, but not a sign-in link below its line (see valueEnd). */
function redactAssigned(s, re) {
  return s.replace(re, (all, head, a, b, c) => {
    const quoted = re === QUOTED_ASSIGNED || re === QUOTED_ESCAPED, value = quoted ? b : a, offset = quoted ? c : b, nl = head.indexOf("\n");
    if (nl >= 0 && LINK.test(value)) {
      const line = s.slice(s.lastIndexOf("\n", offset) + 1, offset + nl);
      if (!hidesLink(line)) return head + redactAssigned(all.slice(head.length), re);
    }
    return quoted ? `${head}${a}[redacted:assigned-secret]${a}` : `${head}[redacted:assigned-secret]`;
  });
}

// XML: <password>x</password>, with CDATA, comments and child elements. One walker reads the
// whole text (redactXml) and a stream (BLOCKS), so that both find the same end.
const XML_OPEN = /<((?=[A-Za-z_])[\w:.-]{0,200}(?:passw(?:or)?d|secret|token|(?:api|access|private)[_-]?key|passphrase|credential)[\w:.-]{0,200})(?:(?:\s[^<>]*|\s(?:[^<>"']|"[^"]{0,500}"|'[^']{0,500}')*)?(?:(?<!\/)|(?<==[^\s"'{}<>]{1,200}\/))>|(?:\s[^<>]*)?$)/gi;
const XML_CLOSE = /<\/([\w:.-]{1,400})\s*(?:>|$)/g; // "$": the ">" can be on the next line
// In XML_OPEN and below: <x/> and <x a={b}/> have no text, but <x a=http://y/> has.
const XML_CHILD_TEXT = /^<[^<>]+>[^\s<\].,:;|)/]/; // <value>x, not "<file>  the path"
// plist: the name is the text of <key>, the value is in the next element.
const PLIST = new RegExp(String.raw`(<key>[^<>\n]{0,200}${SECRET_WORD}[^<>\n]{0,200}</key>${DIFF_GAP}<(string|data)>)(?!\s*\[redacted)([^<]+)`, "gi");
const XML_CLOSE_AT = new RegExp(XML_CLOSE.source, "y");
/** Reads s from i, inside the element st = { name, until, q, sure, weak, text, usage, glued }. Returns where it
 *  ends, -1 = not in s. st.close = the end of its closing tag; not set = this was no element.
 *  until: the end of the tag, CDATA or comment that is open. q: the quote that is open in that tag. sure: this is XML, only its closing
 *  tag ends it. Without that, "<token>  <file>" is a usage line: a child must have a closing tag (at
 *  lastClose) after it, come directly after the tag, or start a later line. After other text it must
 *  touch that text, or the closing tag of st must follow on the line. usage: the line starts
 *  with "usage", so a child on a later line must have its text directly after it. glued: a type such as
 *  Promise<Token>, a tag on a later line is no child.
 *  weak: only a child shows that it is XML. */
/** The place after the ">" that ends the tag, not one in a quoted attribute. A closing tag of st ends a quote that is never closed. */
function tagEnd(s, i, st) {
  for (; i < s.length; i++) {
    const c = s[i];
    if (st.q) {
      if (c === st.q) st.q = "";
      else if (c === "<" && s[i + 1] === "/" && s.slice(i + 2, i + 2 + st.name.length).toLowerCase() === st.name && !/[\w:.-]/.test(s[i + 2 + st.name.length] ?? "")) { st.q = ""; return i; }
    } else if (c === ">") return i + 1;
    else if ((c === '"' || c === "'") && /=\s*$/.test(s.slice(Math.max(0, i - 20), i)) && (s.includes(c, i + 1) || !s.includes(">", i))) st.q = c; // a quote with no end: the ">" counts
  }
  return -1;
}
function xmlWalk(s, i, st, lastClose) {
  let fresh = i || -1; // where the tag ended, if it is in s
  for (;;) {
    if (st.until) {
      const tag = st.until === ">", k = tag ? tagEnd(s, i, st) : s.indexOf(st.until, i);
      if (st.until === "?>") { // without an end: the closing tag of st ends it
        const c = s.slice(i, k < 0 ? s.length : k).toLowerCase().indexOf(`</${st.name}`); if (c >= 0) { i += c; st.until = ""; continue; }
      }
      if (k < 0) return -1;
      i = tag ? k : k + st.until.length;
      if (tag) { if (/(?<!=[^\s"'{}<>]{0,200})\/>$/.test(s.slice(Math.max(0, k - 201), k))) return i; fresh = i; }
      st.until = "";
    }
    const j = s.indexOf("<", i);
    if (!st.sure && !st.text && plain(j < 0 ? s.slice(i) : s.slice(i, j)).trim()) st.text = true;
    if (j < 0) return -1;
    XML_CLOSE_AT.lastIndex = j; const m = XML_CLOSE_AT.exec(s);
    if (m && m[1].toLowerCase() === st.name) { st.close = j + m[0].length; return j; }
    if (s.startsWith("<![CDATA[", j)) { st.sure = true; st.weak = false; st.until = "]]>"; i = j + 9; continue; }
    if (s.startsWith("<!--", j)) { st.sure = true; st.weak = false; st.until = "-->"; i = j + 4; continue; }
    if (/^<\?(?!php)[A-Za-z]/.test(s.slice(j, j + 5)) && (st.sure || j === fresh || lastClose === Infinity || !(st.text || st.usage || st.glued))) { st.sure = true; st.weak = false; st.until = "?>"; i = j + 2; continue; }
    // "<token> <file> ... <token>x</token>": the closing tag is that of the second one.
    if ((!st.sure || st.weak) && s.slice(j + 1, j + 1 + st.name.length).toLowerCase() === st.name && /[\s>]/.test(s[j + 1 + st.name.length] || ">")) return j;
    if (!st.sure) {
      const whole = lastClose === Infinity; // its closing tag is known to follow
      if (!(whole ? /[^/]/ : /[A-Za-z_]/).test(s[j + 1] || "")) return j;
      if (st.glued && fresh < 0) return j;
      const child = whole || (st.text
        ? lastClose > j && (/\S/.test(s[j - 1] || " ") || s.slice(j, j + 1000).toLowerCase().includes(`</${st.name}`))
        : lastClose > j || (fresh >= 0 ? j === fresh : !st.usage || XML_CHILD_TEXT.test(s.slice(j, j + 500))));
      if (!child) return j;
      st.sure = st.weak = true;
    } else if (s[j + 1] === "/" && !st.text) st.weak = false;
    i = j + 1;
  }
}
function redactXml(s) {
  const closes = new Map(); // name -> its last closing tag
  for (const m of s.matchAll(XML_CLOSE)) closes.set(m[1].toLowerCase(), m.index);
  if (!closes.size) return s;
  let out = "", pos = 0;
  for (const m of s.matchAll(XML_OPEN)) {
    const from = after(m), name = m[1].toLowerCase();
    if (m.index < pos || !m[0].endsWith(">") || !(closes.get(name) > from)) continue;
    const st = { name }, i = xmlWalk(s, from, st, Infinity);
    if (i >= 0 && !st.close) continue;
    out += s.slice(pos, from) + "[redacted:xml-secret]"; pos = i < 0 ? closes.get(name) : i;
  }
  return out + s.slice(pos);
}

// YAML: a key without its value on the line. mode "block" (password: |): the more-indented
// lines are the value. "value" (password: !!str # comment): they are, but not if the first is a
// link or a nested key. "bare" (password:): only a comment makes it a "value", ASSIGNED does the rest.
const YAML_KEY = new RegExp(String.raw`^([ \t]*)(?:- +)*(["']?)(${SECRET_NAME})\2[ \t]*:((?:[ \t]+[!&]\S*)*)(?:[ \t]*([|>][-+0-9]*))?([ \t]+#[^]*|\s*)$`, "i");
// The same key after other text: a comment, a time, "db password". Only with a tag, a comment or a block.
const YAML_KEY_IN = new RegExp(String.raw`()()${NAME_START}(${ANY_NAME})["']?[ \t]*:((?:[ \t]+[!&]\S*)*)(?:[ \t]*([|>][-+0-9]*))?([ \t]+#[^]*|\s*)$`, "i");
// private key: x, and **name:** x or `name`: x in Markdown for all names. On the next line, only a value in quotes or one word that is no name.
const MARK = "(?:\\*\\*|__|`)";
const BELOW = String.raw`(?!${SECRET_NAME}[ \t]*[:=]|["'][^"'\n]*["']\s*:|\S*:[ \t]*(?:[\r\n]|$))(?:\\*["']|\S+[ \t]*(?:[\r\n]|$))`;
const SPACED_ASSIGNED = new RegExp(String.raw`((?:(?:(?<![A-Za-z0-9])|(?<=\\[nrt]))${SPACED_NAME}(?:\\*["']|${MARK})?[ \t]*[:=]${MARK}?|${NAME_START}${SECRET_NAME}(?:${MARK}[ \t]*[:=]|[ \t]*[:=]${MARK}))[ \t]*(?:${YAML_PROP}){0,2}(?:[\r\n]\s*(?=${BELOW}))?)(?!\[redacted|\[\[redacted:[^\]]*\][\]}]*(?:[\s,;]|$))(?:(\\*(?:"{3}|'{3}|["']))(?:(?!\2)(?:\\.|[^\\\n])){6,}\2|(?:\\*["']{1,3})?[^\s"',;]{6,})`, "gi");
// "the secret key: see the page" is text: a short word of small letters, then another word that is no name.
const TEXT_WORD = /\(?[A-Z]?[a-z]{1,19}(?:[-'][a-z]{1,19}){0,3}[.,:;!?)]*[ \t]+(?![A-Za-z]+(?: keys?)?["'*_`]*[ \t]*[:=])[A-Za-z][a-z]*(?:[-'][a-z]+)*(?=[\s.,;:!?)\]]|$)/y;
function redactSpaced(s) {
  let out = "", pos = 0; SPACED_ASSIGNED.lastIndex = 0;
  for (let m; (m = SPACED_ASSIGNED.exec(s));) {
    const at = TEXT_WORD.lastIndex = m.index + m[1].length, q = m[2] ?? "";
    SPACED_ASSIGNED.lastIndex = at; if (TEXT_WORD.test(s)) continue;
    SPACED_ASSIGNED.lastIndex = Math.max(at, after(m) - 40); // a second name can start in the value and end after it. Only near its end: a long value stays fast
    if (at >= pos) out += `${s.slice(pos, at)}${q}[redacted:assigned-secret]${q}`;
    pos = Math.max(pos, after(m));
  }
  return out + s.slice(pos);
}
const CODE_WORD = /(?:^|\s)(?:readonly|let|const|var|grep|sed|awk|cat|echo)(?:\s|$)/;
const YAML_NESTED = /^\s*(?:- +)*(?:"[^"]*"|'[^']*'|[\w./-]+)\s*:(?:\s|$)/;
const YAML_COMMENT = /^\s*#/;
const YAML_MARKER = /^\s+(?:[!&]\S+|[|>][-+0-9]*)(?:\s+(?:[!&]\S+|[|>][-+0-9]*))*(?:\s+#[^]*|\s*)$/; // !!str, &a or | alone below its key
const indentOf = (l) => /^[ \t]*/.exec(l)[0].length;
/** Without colour codes and a BOM. A no-break space counts as a space. */
const plain = (l) => l.replace(/\x1b\[[0-9;]*m|\ufeff/g, "").replace(/\u00a0/g, " ");
/** st: indent = that of the key, col = its column. prefix = the text before the key, such as "# ", a time or
 *  the first word of a key with a space; lead = the indent of the whole line; diff: the line starts with + or -. */
function yamlKey(line) {
  const text = plain(line.slice(0, 1000)), l = text.replace(/^(?:\+|-(?! ))/, " "), diff = l !== text; // a line of a diff
  const m = YAML_KEY.exec(l); let k = m;
  const st = { lead: indentOf(l), prefix: "", diff };
  if (m) { st.indent = m[1].length; st.col = m[0].indexOf(m[3]) - m[2].length; } else {
    k = YAML_KEY_IN.exec(l); if (!k || !(k[5] || k[4] || k[6].trim())) return null;
    const [, prefix, space] = /^([^]*?)([ \t]*)(?:- +)*["']?$/.exec(l.slice(0, k.index)); Object.assign(st, { prefix, indent: space.length, col: 0 });
    if (prefix.includes("(") || (/\w$/.test(prefix) && !/(?:^|\s)["'][^"']*$/.test(prefix) && (k[5]?.[0] !== "|" || CODE_WORD.test(prefix)))) return null; // code (if token: # c), or a prompt (Enter the token: >)
  }
  return { ...st, mode: k[5] ? "block" : k[4] || k[6].trim() ? "value" : "bare", hard: !!k[2] || !/^tokens?$/i.test(k[3]), item: /^\s*-/.test(l) };
}
/** The line without the prefix of the key: its text and the indent that is not deeper than the key. */
function yamlText(line, st) {
  const l = st.diff ? plain(line).replace(/^[-+]/, " ") : plain(line), n = st.prefix.length, pad = indentOf(l) < st.lead && (/[^\d\s]$/.test(st.prefix) || l[n] === "\t"), shape = (x) => x.replace(pad ? /^ +(?=\d)|\d/g : /\d/g, (m) => "0".repeat(m.length)).replace(/[:-](?=0+[:-])|(?<=0)[:-]/g, ":"); // the time changes, "3:" is "4-" in the output of grep, and " 9" is "10" in that of cat -n
  if (st.diff && /^[-+]/.test(plain(line))) st.marked = true; // without a second mark, "-password:" can be a name and no diff
  if (n) return shape(l.slice(0, n)) === shape(st.prefix) ? [l.slice(n), st.indent] : [l, st.lead];
  return st.col && /^[-+]/.test(l) && !/^-\s+[\w."'-]+\s*:(?:\s|$)/.test(l) && (!l.slice(1).trim() || indentOf(l.slice(1)) + 1 > st.col) ? [` ${l.slice(1)}`, st.indent = st.col] : [l, st.diff && !st.marked ? st.indent - 1 : st.indent]; // a diff: then the key is not a list item
}
/** Only below the plain word token: (no quotes) is a link a sign-in page. Below each other name it is the value. */
const hidesLink = (line) => !/(?<![\w.-])tokens?\s*:\s*$/i.test(line.slice(-200));
/** Is this line (not blank) a part of the value of key st? null = a comment before the value. */
function yamlValue(line, st) {
  const [l, base] = yamlText(line, st); if (!l.trim()) return st.mode === "block" || null; // only the prefix
  const indent = indentOf(l), item = !st.item && indent === base && /^\s*- /.test(l); // a list can have the indent of its key
  const deeper = indent > base;
  if (st.mode === "block") return deeper || (!!st.list && item);
  if (YAML_COMMENT.test(l)) { st.mode = "value"; return null; }
  if (st.mode === "bare" ? !(deeper && YAML_MARKER.test(l)) : !(deeper || item) || YAML_NESTED.test(l) || (!st.hard && LINK.test(l))) return false;
  st.mode = "block"; st.list = item; return true;
}
function redactYamlBlocks(s, ctx) {
  if (!/[|>#!&]/.test(s)) return s;
  const lines = s.split(/(\r\n?|\n)/); let st = null, keys = [], hidden = ""; // line, line end, line, ...
  for (let i = 0; i < lines.length; i += 2) {
    const l = lines[i]; if (!l.trim()) continue;
    let hide = st ? yamlValue(l, st) : false;
    keys = keys.filter((k) => yamlValue(l, k) !== false); // the keys in the value: each can have its own after it
    if (hide === false && keys.length) { st = keys.shift(); hide = yamlValue(l, st); }
    if (hide && keys.length < 3) keys.push(...[yamlKey(l)].filter(Boolean));
    if (hide) { lines[i] = l.slice(0, indentOf(l)) + "[redacted:yaml-block]"; hidden = l.slice(-200); continue; }
    const from = hidden ? shownFrom(valueEnd(hidden, l), l, ctx) : 0; hidden = from ? l.slice(-200) : ""; // the last hidden line can end with a name
    if (from) lines[i] = SPLIT + l.slice(from);
    if (hide === false) st = yamlKey(l);
  }
  return lines.join("");
}
// base64 of a secret inside a longer base64 run: the characters that depend only on
// the secret's bytes, for each of the three byte alignments it can sit at.
function b64Cores(buf) {
  const out = [];
  for (let k = 0; k < 3; k++) {
    const s = Buffer.concat([Buffer.alloc(k), buf]).toString("base64").replace(/=+$/, "");
    const core = s.slice([0, 2, 3][k], s.length - ((k + buf.length) % 3 ? 1 : 0));
    if (core.length >= 8) out.push(core, core.replace(/\+/g, "-").replace(/\//g, "_"));
  }
  return out;
}
/** The spellings a literal secret takes when a tool prints it: as is, JSON-escaped,
 *  URL-encoded (upper/lower hex, '+' for space), base64 / base64url. Longest first. */
export function secretSpellings(v) {
  const s = String(v); const out = new Set([s, JSON.stringify(s).slice(1, -1)]);
  const u = encodeURIComponent(s);
  for (const x of [u, u.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase()), u.replace(/%20/g, "+"), encodeURI(s)]) out.add(x);
  for (const x of b64Cores(Buffer.from(s))) out.add(x);
  return [...out].filter((x) => x.length >= 6).sort((a, b) => b.length - a.length);
}
/** A value over several lines can be printed one line at a time: each line is a secret too.
 *  redact() uses these last: a line such as a PEM header would hide the start of another secret. */
const linesOf = (v) => (/\n/.test(v) ? String(v).split("\n").map((l) => l.trim()).filter((l) => l.length >= 6) : []);
const ENV_SECRET_NAME = /KEY|TOKEN|SECRET|PASSW|PASSPHRASE|CREDENTIAL|PRIVATE|COOKIE|DSN|_PAT$/i;
/** [spelling, label] for the bot token and every secret-named env value, built once
 *  per redaction context object (one per arming) instead of on every message. */
const SPELLINGS = new WeakMap();
function literalSpellings(ctx) {
  const hit = ctx && typeof ctx === "object" ? SPELLINGS.get(ctx) : null; if (hit) return hit;
  const { env = {}, token = null } = ctx || {}; const out = Object.assign([], { lines: [] });
  if (token) for (const v of secretSpellings(token)) out.push([v, "[redacted:bot-token]"]);
  for (const [k, v] of Object.entries(env)) {
    if (!v || String(v).length < 6 || /^(OLD)?PWD$/i.test(k)) continue;
    if (ENV_SECRET_NAME.test(k)) {
      for (const x of secretSpellings(v)) out.push([x, `[redacted:env:${k}]`]);
      for (const x of linesOf(v)) out.lines.push([x, `[redacted:env:${k}]`]);
    }
  }
  out.lines.sort((a, b) => b[0].length - a[0].length);
  if (ctx && typeof ctx === "object") SPELLINGS.set(ctx, out);
  return out;
}
export function redact(text, ctx = {}) {
  try { return redactAll(text, ctx); } catch { return NOT_CHECKED; }
}
/** Many megabytes without a break can be too much for a pattern. Show nothing then, and keep the bridge alive. */
export const NOT_CHECKED = "[redacted:not-checked]";
/** The rarer forms. After all other rules: a match here must not take the name that one of them needs. */
function redactMore(s) {
  s = s.replace(B64_LAST, "$1[redacted:private-key-b64]");
  s = s.replace(XML_OPEN_QUOTE, "$1[redacted:xml-secret]");
  s = redactUrls(s, URL_NO_USER).replace(PLIST, "$1[redacted:xml-secret]").replace(BASIC_QUOTED, "$1[redacted:basic-auth]");
  if (/\n[-+]/.test(s)) s = s.replace(DIFF_VALUE, redactStrings);
  if (/[-=]>/.test(s)) s = s.replace(NEW_VALUE, redactStrings);
  if (s.includes("[redacted:assigned-secret]")) s = s.replace(DOUBLED, "$1");
  if (!s.includes("\\")) return s;
  s = s.replace(JSON_IN_STRING, (all, head, v) => (v.length < 6 ? all : `${head}[redacted:assigned-secret]`));
  s = redactAssigned(redactAssigned(s, QUOTED_ESCAPED), ASSIGNED_ESCAPED).replace(FLAG_AFTER_EOL, "$1$2[redacted:flag-secret]");
  for (const [kind, re] of AFTER_EOL) s = s.replace(re, kind === "private-key-b64" ? b64Label : `[redacted:${kind}]`);
  return s;
}
function redactAll(text, ctx) {
  let s = String(text ?? "");
  const literals = literalSpellings(ctx);
  for (const [x, label] of literals) if (s.includes(x)) s = s.split(x).join(label);
  for (const [kind, re] of PATTERNS) s = s.replace(re, kind === "private-key-b64" ? b64Label : `[redacted:${kind}]`);
  s = redactUrls(s);
  s = s.replace(BASIC_AUTH, "$1[redacted:basic-auth]");
  s = redactXml(s);
  s = redactYamlBlocks(s, ctx);
  for (const [x, label] of literals.lines) if (s.includes(x) && x.search(LIST) >= 0) s = s.split(x).join(label); // before its items change
  s = redactLists(s);
  s = s.replace(YAML_PROPS, "$1![cut] ");
  s = redactAssigned(s, QUOTED_ASSIGNED);
  s = redactAssigned(s, ASSIGNED);
  s = s.replace(FLAG, "$1$2[redacted:flag-secret]");
  s = redactAssigned(s, ASSIGNED_NAME); // last: the values after these names are hidden now
  for (const [x, label] of literals.lines) if (s.includes(x)) s = s.split(x).join(label);
  return markHosts(redactSpaced(redactMore(s)));
}

// redact() sees one event. A secret over several lines can be split over events, so a stream
// also needs state. Each kind: start(line, last, raw), last = the line before and raw = the line before a cut, finds a block that is still open at the end of the
// line, { at, max } with max = characters withheld if it never ends (default BLOCK_MAX);
// end(line, started) is where it ends in a later line, -1 = not there.
const PEM_BEGIN = /-----BEGIN [A-Z0-9 ]*KEY(?: BLOCK)?-----/;
const PEM_END = /-----END [A-Z0-9 ]*KEY(?: BLOCK)?-----/g;
const B64_OPEN = new RegExp(String.raw`(?:\b|(?<=\\[nrt]))LS0tLS1CRUdJTi[A-Za-z0-9+/=]*(?:${ESCAPED_EOL}[A-Za-z0-9+/=]*)*[ \t]*`, "g");
const B64_NEXT = new RegExp(`^${B64_LINE}`);
const PLIST_OPEN = new RegExp(String.raw`<key>[^<>\n]{0,200}${SECRET_WORD}[^<>\n]{0,200}</key>\s*<(string|data)>([^<]*)$`, "gi");
const LIST_OPEN = new RegExp(String.raw`${NAME_START}${ANY_NAME}["']?\s*:\s*(?:${YAML_PROP}){0,2}\[(\s*(?:(?:${LIST_ITEM})\s*,\s*)*(?:(?:${DIFF_STRING})\s*)?)$`, "i");
const LIST_LINE = new RegExp(String.raw`^(?:[-+](?=[\s"'\]]))?\s*(?:,\s*)?(?:(?:${LIST_ITEM})\s*(?:,\s*|$|(?=\])))*(?:\]|$)`);
const LIST_NAME = new RegExp(String.raw`${NAME_START}${ANY_NAME}["']?\s*[:=]\s*$`, "i");
/** The "]" that is not in a string. */
const listEnd = (l) => l.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (m) => "x".repeat(m.length)).indexOf("]");
const LONG_B64 = /^\W{0,8}[A-Za-z0-9+/=]{40,}\W{0,4}$/; // a line of a long key: the size limit is for normal text, so it counts less
const DIFF_MARK = /^[-+](?! \S)/; // the start of a line in a diff; "- x" is an item of a list
const BLOCK_MAX = 65536, USAGE_MAX = 4096;
const after = (m) => (m ? m.index + m[0].length : -1);
const BLOCKS = {
  "private-key": {
    start(l) { const from = Math.max(0, after([...l.matchAll(PEM_END)].pop())); const i = l.slice(from).search(PEM_BEGIN); return i < 0 ? null : { at: from + i }; },
    end: (l) => after([...l.matchAll(PEM_END)][0]),
  },
  "private-key-b64": {
    start(l) { for (const m of l.matchAll(B64_OPEN)) if (after(m) === l.length) return { at: m.index }; return null; }, // "$" in the pattern would read on from each key of a long line
    end(l) { const i = after(B64_NEXT.exec(l)); return i < 0 ? 0 : l.slice(i).trim() ? i : -1; },
  },
  "xml-secret": {
    start(l, last) {
      const diff = DIFF_MARK.test(l); if (diff) l = ` ${l.slice(1)}`;
      const lastClose = l.lastIndexOf("</"); let pos = 0;
      for (const m of l.matchAll(XML_OPEN)) {
        if (m.index < pos) continue;
        // "usage: login <token>" is most probably no XML: hide less if there is no end.
        const before = plain(l.slice(Math.max(0, m.index - 200), m.index)), prose = !/(?:^|>)\s*$/.test(before);
        let q = /=\s*(["'])[^]*$/.exec(m[0].replace(/=\s*(?:"[^"]*"|'[^']*')/g, ""))?.[1] ?? ""; // the ">" is in this quote
        if (q && m[0].endsWith(">") && !l.includes(q, after(m))) q = ""; // it has no end here: the ">" counts
        const st = { diff, name: m[1].toLowerCase(), until: m[0].endsWith(">") && !q ? "" : ">", q, usage: prose && /^\s*usage\b/i.test(l), glued: /\w$/.test(before) };
        const i = xmlWalk(l, after(m), st, lastClose);
        if (i < 0) return { at: m.index, max: prose ? USAGE_MAX : BLOCK_MAX, st };
        pos = st.close || after(m);
      }
      const p = [...`${last}\n${l}`.matchAll(PLIST_OPEN)].pop();
      return p ? { at: Math.max(0, l.length - p[2].length), st: { name: p[1].toLowerCase(), sure: true, until: "" } } : null;
    },
    end(l, { st }) { if (!st.sure && !st.text && (st.diff ? /^[-+]/ : /^[-+](?:\s{2}|\t)/).test(l)) l = ` ${l.slice(1)}`; const i = xmlWalk(l, 0, st, l.lastIndexOf("</")); return st.close || i; },
  },
  "secret-list": { // "tokens": [ and the items on the next lines, up to the "]" that is not in a string
    start(l) { const m = LIST_OPEN.exec(l); return m && { at: l.length - m[1].length }; },
    end: (l) => (LIST_LINE.test(l) ? listEnd(l) : 0), // text that is no list ends it
  },
  "yaml-block": {
    start(l, last, raw) {
      const st = ((YAML_COMMENT.test(raw) || YAML_MARKER.test(raw)) && yamlKey(last)) || yamlKey(l);
      if (!st || (st.mode === "bare" && yamlValue(raw, st) === false)) return null;
      return { at: l.length, st, wait: st.mode === "value" }; // wait: nothing is withheld yet
    },
    end: (l, { st }) => (yamlValue(l, st) === false ? 0 : -1),
  },
};
/** The first block of the line that is still open at its end. */
function openBlock(l, last = "", raw = l) {
  let first = null;
  for (const [kind, { start, end }] of Object.entries(BLOCKS)) {
    const b = start(l, last, raw); if (b && (!first || b.at < first.at)) first = { max: BLOCK_MAX, ...b, kind, end: (x) => end(x, b) };
  }
  return first;
}
/** The same for the blocks in it: each one starts after the start of the one before. */
function openBlocks(l) {
  const all = []; let at = 0;
  for (let b; all.length < 3 && (b = openBlock(l.slice(at))); at += b.at + 1) all.push(b);
  return all;
}
const notice = ({ kind }) => `[redacted:${kind} until its end]`;
const OVER_NEWLINE = [LIST, PLIST, DIFF_VALUE, QUOTED_ASSIGNED, ASSIGNED, ASSIGNED_NAME, QUOTED_ESCAPED, ASSIGNED_ESCAPED, FLAG, BASIC_AUTH, BASIC_QUOTED, BEARER, SPACED_ASSIGNED]; // the name on one line, the value on the next
const VALUE_SCAN = 1024; // these patterns are slow on a long line
const LONG_QUOTED = new RegExp(String.raw`^(?:[-+](?=\s))?\s*(?:${YAML_PROP})*(["'])`);
/** Where the value ends in `l` if its name is at the end of the line before (0 = none). A
 *  plain link is no value: a host can print its sign-in page below "... a token:" (see hidesLink). */
function valueEnd(last, l) {
  if (LINK.test(l) && !hidesLink(last)) return 0;
  const head = `${last}\n`, long = l.length > VALUE_SCAN, q = long ? LONG_QUOTED.exec(l.slice(0, VALUE_SCAN))?.[1] ?? "" : "";
  const scan = l.slice(0, VALUE_SCAN), part = q ? scan.replace(/\\+$/, "") + q : scan; let cut = 0, listTo = 0; // with q: a long value in quotes ends here
  for (const re of OVER_NEWLINE) if (re !== DIFF_VALUE || /^[-+]/.test(l)) for (const m of (head + part).matchAll(re)) if (m.index < last.length) cut = Math.max(cut, after(m) - head.length);
  if (long && /^\s*\[/.test(l) && (cut || LIST_NAME.test(last))) { const end = listEnd(l); if (end < 0) return l.length; listTo = end; } // a list on one long line
  if (!long || cut < part.length) return Math.max(cut, listTo);
  if (!q) return Math.max(listTo, cut + (/<\/key>\s*$/i.test(last) ? /^[^<]*/ : /^\S*/).exec(l.slice(cut))[0].length);
  cut--; while (cut < l.length && l[cut] !== q) cut += l[cut] === "\\" ? 2 : 1;
  return Math.min(cut + 1, l.length);
}
const SPLIT = "[redacted:split-secret]";
/** Where the text to show starts in `l` if its first `cut` characters are a value: also after a secret that starts in them. */
function shownFrom(cut, l, ctx) {
  const own = cut ? redact(l, ctx) : l; if (own === l) return cut;
  let i = l.length; for (let d = own.length - i; i > cut && l[i - 1] === own[i - 1 + d]; i--);
  return i;
}
/** One per stream. Give it each line with its line end; it returns the line without the parts of a
 *  secret that starts on one line and ends on another ("" = show nothing). redact() does the rest.
 *  ctx: that of redact(), so that the filter does not cut a known secret in two. */
export function blockFilter(ctx = {}) {
  let open = null, inner = [], size = 0, last = "", cr = false; // inner: the blocks that start in the withheld text
  const step = (line) => {
    const eol = /[\r\n]*$/.exec(line)[0], raw = line.slice(0, line.length - eol.length); let l = raw, cut = 0, drop = false, before = "", scan = !open;
    if (!l.trim()) return open && !open.wait ? "" : line;
    if (open) {
      const i = open.end(l), at = inner.map((b) => b.end(l)), j = Math.max(0, ...at), end = Math.max(i, ...at), ends = end > i ? inner[at.indexOf(end)] : open; // ends: the one that ends last
      let more = openBlocks(l.slice(j, i < 0 ? l.length : end));
      if (i >= 0 && (more.length || at.some((a) => a < 0))) more = openBlocks(l.slice(j)); // the rest of the line is withheld too
      inner = [...inner.filter((_, k) => at[k] < 0), ...more.filter((b) => b.kind !== "secret-list" || open.kind !== "yaml-block")].slice(0, 3);
      size += LONG_B64.test(l) ? line.length / 16 : line.length;
      if (i < 0 && open.wait) {
        if (open.st.mode === "value" && !inner.length) { last = l.slice(-200); return line; } // one more comment
        open.wait = false; last = l.slice(-200); return `${l.slice(0, indentOf(l))}${notice(inner[0] || open)}${eol}`;
      }
      if (i < 0 && ((open.kind === "yaml-block" && !open.st.prefix) || size <= (open.st?.sure && !(open.st.usage && open.st.weak) ? BLOCK_MAX : open.max))) { last = l.slice(-200); return ""; }
      if (i < 0 || inner.length) { open = inner.shift() ?? null; size = 0; last = l.slice(-200); return ""; }
      // Base64 has no end marker: the cut word can be the name of the next secret, so drop the line but read it whole.
      drop = ends.kind === "private-key-b64" && end > 0;
      scan = !end; // a usual line, but the line before can end with a name
      open = null; l = drop ? l : l.slice(end); if (!scan) last = l;
    }
    if (scan) {
      cut = valueEnd(last, l);
      before = last; last = cut && /^-\s*["']/.test(l) && /["']?\s*:\s*$/.test(last) ? last : l; // the old value in a diff: the new one follows
    }
    // Two reads: a block can start in the value that is cut, and the text after it can look like the start of a line.
    const from = shownFrom(cut, l, ctx); open = openBlock(l, before, raw);
    let next = cut ? openBlock(l.slice(cut), before, raw) : null;
    if (next) next.at += cut;
    if (next && (!open || next.at <= open.at)) [open, next] = [next, open];
    if (next?.kind === open?.kind) next = null; // the same block
    let out = l.slice(from);
    if (open) {
      inner = next ? [next] : openBlocks(l.slice(open.at + 1)); size = 0;
      if (!open.wait) out = `${l.slice(from, Math.max(from, open.at))} ${notice(open)}`;
    }
    if (last.length > 200) last = (last.includes("://") ? "://?" : "") + last.slice(-200); // that a URL is open here must stay known
    if (from) out = markHosts(`${before}\n${SPLIT}${out}`).split("\n").pop(); // the URL can start on the line before
    return out && !drop ? out + eol : "";
  };
  const safe = (line) => { try { return step(line); } catch { open = { kind: "not-checked", max: BLOCK_MAX, end: () => -1 }; inner = []; size = 0; last = ""; return `${NOT_CHECKED}\n`; } }; // a block can start in this line
  const one = (line) => {
    const out = cr && line === "\n" ? line : safe(line); // the rest of a CRLF that was shown
    cr = out.endsWith("\r"); return out;
  };
  return (line) => line.split(/(?<=\r)(?!\n|$)/).map(one).join(""); // a lone CR ends a line too
}

/** Telegram caps a message at 4096 characters; a turn is capped at 20 chunks. */
export function chunkText(text, size = 4096, cap = 20) {
  const chars = Array.from(String(text ?? ""));
  const out = [];
  for (let i = 0; i < chars.length; i += size) out.push(chars.slice(i, i + size).join(""));
  if (out.length > cap) { out.length = cap; out[cap - 1] = "[truncated, see desk]"; }
  return out.length ? out : [""];
}

// ---------------------------------------------------------------------- audit --

/** Metadata only. prompt/reply get a short HMAC keyed per arming (discarded at
 *  disarm) so lines correlate within one arming; everything else gets no hash. */
export class Audit {
  constructor(file) { this.file = file; this.key = crypto.randomBytes(32); fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); }
  write(kind, { dir = "-", from = null, body = null, reason = null } = {}) {
    const line = { t: new Date().toISOString(), dir, kind, from, len: body == null ? 0 : Buffer.byteLength(String(body)) };
    if ((kind === "prompt" || kind === "reply") && body != null && this.key) line.h = crypto.createHmac("sha256", this.key).update(String(body)).digest("hex").slice(0, 16);
    if (reason) line.reason = reason;
    fs.appendFileSync(this.file, JSON.stringify(line) + "\n", { mode: 0o600 });
  }
  discardKey() { this.key = null; }
}

// ------------------------------------------------------------ attach (pi v1) --

export function armTokenPath(home) { return path.join(stateDir(home), "arm.token"); }

export function writeArmToken(home, ttlMs, now = Date.now()) {
  const token = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(stateDir(home), { recursive: true, mode: 0o700 });
  fs.writeFileSync(armTokenPath(home), JSON.stringify({ token, armedAt: now, expiresAt: now + ttlMs }), { mode: 0o600 });
  return token;
}
export function deleteArmToken(home) { try { fs.unlinkSync(armTokenPath(home)); } catch { /* gone */ } }

/** Does this pi extension instance get a channel? Only when `cerebro arm` launched
 *  it: a fresh token on disk that matches the nonce in its own environment. */
export function attachAuthorize({ home, env, now = Date.now(), selfPath = "" }) {
  const sp = canon(selfPath || "");
  if (/[\\/]\.pi[\\/](agent[\\/])?extensions([\\/]|$)/i.test(sp)) return { ok: false, reason: "auto-discovery-dir", notice: "cerebro: loaded from a pi auto-discovery folder; remove it from there. Not armed, no channel." };
  const nonce = env.CEREBRO_ARM_NONCE;
  if (!nonce) return { ok: false, reason: "no-nonce", notice: "cerebro: not armed" };
  let tok; try { tok = JSON.parse(fs.readFileSync(armTokenPath(home), "utf8")); } catch { return { ok: false, reason: "no-token", notice: "cerebro: not armed" }; }
  if (!tok?.token || now >= tok.expiresAt) return { ok: false, reason: "expired", notice: "cerebro: arm token expired, not armed" };
  const a = Buffer.from(String(tok.token)), b = Buffer.from(String(nonce));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: "mismatch", notice: "cerebro: not armed" };
  return { ok: true, reason: "armed", expiresAt: tok.expiresAt };
}

/** Remove CEREBRO_* from an environment object (in place) and return what was there. */
export function scrubEnv(env) {
  const taken = {};
  for (const k of Object.keys(env)) if (/^CEREBRO_/i.test(k)) { taken[k] = env[k]; delete env[k]; }
  return taken;
}

// ---------------------------------------------------------- creds and ACLs --

export function parseEnvFile(text) {
  const o = {};
  for (const line of String(text).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) o[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return o;
}
export function insideGitWorktree(p) {
  let d = path.dirname(path.resolve(p));
  for (;;) {
    if (fs.existsSync(path.join(d, ".git"))) return d;
    const up = path.dirname(d); if (up === d) return null; d = up;
  }
}
/** Parse `icacls <file>` output. User-only: the user and SYSTEM, nothing else. */
export function icaclsVerdict(output, user, file = "") {
  const bad = [];
  const lines = String(output).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    if (/^Successfully processed/i.test(l)) continue;
    if (i === 0 && file && l.toLowerCase().startsWith(String(file).toLowerCase())) l = l.slice(String(file).length).trim();
    const m = /^(.+?):\(/.exec(l); if (!m) continue;
    const who = m[1].trim(); const short = who.split("\\").pop().toLowerCase();
    if (short === String(user).toLowerCase() || short === "system") continue;
    bad.push(who);
  }
  return bad;
}
export function checkCredsFile(file, { user = os.userInfo().username, icacls = null } = {}) {
  const problems = [];
  if (!fs.existsSync(file)) return [`${file} does not exist`];
  const wt = insideGitWorktree(file); if (wt) problems.push(`${file} is inside a git worktree (${wt})`);
  if (IS_WIN) {
    const out = icacls ?? spawnSync("icacls", [file], { encoding: "utf8" }).stdout;
    const bad = icaclsVerdict(out, user, file);
    if (bad.length) problems.push(`${file} is readable by ${bad.join(", ")}; fix: icacls "${file}" /inheritance:r /grant:r "%USERNAME%:F"`);
  } else {
    const mode = fs.statSync(file).mode & 0o077;
    if (mode) problems.push(`${file} is group- or world-accessible; fix: chmod 600 "${file}"`);
  }
  return problems;
}

// ------------------------------------------------------------------- framing --

/** JSONL on \n only (pi rpc.md: readline is non-compliant, it splits on U+2028). */
export function lineSplitter(onLine) {
  const decoder = new StringDecoder("utf8");
  let buf = "";
  const feed = (chunk) => {
    if (chunk == null) { feed.flush(); return; }
    buf += typeof chunk === "string" ? chunk : decoder.write(chunk);
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      let line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.trim()) onLine(line);
    }
  };
  feed.flush = () => {
    buf += decoder.end();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      let line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.trim()) onLine(line);
    }
    if (buf.length > 0) {
      let line = buf; buf = "";
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.trim()) onLine(line);
    }
  };
  feed.end = (chunk) => {
    if (chunk != null) feed(chunk);
    feed.flush();
  };
  return feed;
}

// --------------------------------------------------------------- the gemini policy --

const ci = (s) => s.replace(/[a-z]/gi, (ch) => `[${ch.toLowerCase()}${ch.toUpperCase()}]`).replace(/\./g, "\\.");
/** argsPattern runs on the tool's stable-JSON args, so Windows separators appear as
 *  \\\\ in the JSON. JS RegExp has no inline (?i): case folding is spelled out. */
export function geminiSecretPattern() {
  const SEP = String.raw`(?:\\\\|/)`;
  const names = [".ssh", ".gnupg", ".aws", ".azure", ".kube", ".netrc", ".npmrc", ".git-credentials", "cerebro.env", "arm.token",
    "auth.json", "cli-config.json", "oauth_creds.json", "google_accounts.json", ".credentials.json", ".claude.json"];
  const dirs = names.map(ci).join("|");
  const parts = [
    `${SEP}(?:${dirs})(?:${SEP}|")`,
    `${SEP}${ci(".config")}${SEP}(?:${ci("gcloud")}|${ci("gh")}|${ci("skillator")})(?:${SEP}|")`,
    `${SEP}${ci(".skillator")}${SEP}${ci("cerebro")}(?:${SEP}|")`,
    `${SEP}${ci(".env")}(?:\\.[^"\\\\/]*)?"`,
    `${SEP}[iI][dD]_[^"\\\\/]*"`,
    `\\.(?:${ci("pem")}|${ci("key")})"`,
    `"(?:${ci(".env")}(?:\\.[^"\\\\/]*)?|[iI][dD]_[^"\\\\/]*|[^"\\\\/]*\\.(?:${ci("pem")}|${ci("key")}))"`,
  ];
  return parts.join("|");
}
export const GEMINI_READ_TOOLS = ["read_file", "read_many_files", "glob", "grep_search", "list_directory"];
export const GEMINI_WRITE_TOOLS = ["run_shell_command", "write_file", "replace", "web_fetch"];
export function geminiPolicyToml() {
  const q = (s) => `'${s}'`;
  const arr = (a) => `[${a.map((x) => `"${x}"`).join(", ")}]`;
  return [
    "# remote-cerebro gemini policy - GENERATED by geminiPolicyToml() in cerebro-core.mjs.",
    "# Do not edit by hand; `cerebro selftest` fails if this file and the generator differ.",
    "# Loaded only by `cerebro arm gemini` (gemini --acp --approval-mode default --policy <this>).",
    "",
    "# 1. Secret paths: hard deny, no prompt, every file and shell tool.",
    "[[rule]]",
    `toolName = ${arr([...GEMINI_READ_TOOLS, ...GEMINI_WRITE_TOOLS])}`,
    `argsPattern = ${q(geminiSecretPattern())}`,
    'decision = "deny"',
    "priority = 999",
    "",
    "# 2. Reads ask, so the bridge can auto-allow in-cwd reads and send the rest to the phone.",
    "[[rule]]",
    `toolName = ${arr(GEMINI_READ_TOOLS)}`,
    'decision = "ask_user"',
    "priority = 900",
    "",
    "# 3. Shell, edit, write and fetch always ask.",
    "[[rule]]",
    `toolName = ${arr(GEMINI_WRITE_TOOLS)}`,
    'decision = "ask_user"',
    "priority = 900",
    "",
    "# 4. Every MCP tool asks.",
    "[[rule]]",
    'toolName = "*"',
    'mcpName = "*"',
    'decision = "ask_user"',
    "priority = 800",
    "",
  ].join("\n");
}

// ------------------------------------------------------------- process helpers --

export function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
/** Who a pid IS, not just that it is alive: its start time (Linux: boot id +
 *  /proc starttime; macOS/BSD: `ps -o lstart`; Windows: Process.StartTime ticks).
 *  Recorded when cerebro starts a process and compared before it kills one, so a
 *  reused pid is never killed. null when it cannot be read: callers then do not kill. */
const identCmd = (pid) => IS_WIN
  ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `[System.Diagnostics.Process]::GetProcessById(${Number(pid)}).StartTime.ToUniversalTime().Ticks`]]
  : ["ps", ["-o", "lstart=", "-p", String(Number(pid))]];
/** Windows gives a number. Another text (a warning of a profile) is no answer, so not another process. */
const identOf = (out) => { const s = String(out || "").trim(); return (IS_WIN ? /^\d+$/.test(s) : s) ? `${IS_WIN ? "win" : "ps"}:${s}` : null; };
function linuxIdent(pid) {
  const st = fs.readFileSync(`/proc/${Number(pid)}/stat`, "utf8");
  const f = st.slice(st.lastIndexOf(")") + 2).split(" "); // field 3 (state) is f[0]; field 22 (starttime) is f[19]
  let boot = ""; try { boot = fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(); } catch { /* old kernel */ }
  return `linux:${boot}:${f[19]}`;
}
let selfIdent;
export function procIdentity(pid) {
  if (!pid || !pidAlive(pid)) return null;
  if (pid === process.pid && selfIdent !== undefined) return selfIdent;
  let id = null;
  try {
    if (process.platform === "linux") id = linuxIdent(pid);
    else { const [cmd, args] = identCmd(pid); const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 15000, windowsHide: true }); id = r.status === 0 ? identOf(r.stdout) : null; }
  } catch { id = null; }
  if (pid === process.pid) selfIdent = id;
  return id;
}
export function procIdentityAsync(pid) {
  if (!pid) return Promise.resolve(null);
  if (process.platform === "linux") { try { return Promise.resolve(linuxIdent(pid)); } catch { return Promise.resolve(null); } }
  const [cmd, args] = identCmd(pid);
  return new Promise((resolve) => execFile(cmd, args, { encoding: "utf8", timeout: 15000, windowsHide: true }, (e, out) => resolve(e ? null : identOf(out))));
}

/** Kill a process TREE: taskkill /T /F on Windows (it follows the parent-pid chain);
 *  on POSIX killTreePosix, because the hosts start every shell command in a NEW
 *  process group or session (pi bash.js detached:true, gemini detached + setsid), so
 *  killing the host's own group misses exactly the commands the phone approved. */
export function killTree(pid, opts) {
  if (!pid) return [];
  if (IS_WIN) { spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" }); return []; }
  return killTreePosix(pid, opts);
}

const SLEEP_CELL = new Int32Array(new SharedArrayBuffer(4));
export function sleepSync(ms) { Atomics.wait(SLEEP_CELL, 0, 0, ms); }
/** One /proc/<pid>/stat line -> {pid, ppid, pgid, sid}. comm may hold spaces and ')'. */
export function parseProcStat(line) {
  const s = String(line); const r = s.lastIndexOf(")");
  const f = s.slice(r + 2).trim().split(/\s+/); // f[0] state, f[1] ppid, f[2] pgrp, f[3] session
  return { pid: Number(s.slice(0, s.indexOf(" "))), ppid: Number(f[1]), pgid: Number(f[2]), sid: Number(f[3]), state: f[0] };
}
/** `ps -o pid=,ppid=,pgid=[,sid=]` text -> [{pid, ppid, pgid, sid|null}]. */
export function parseProcTable(text) {
  const out = [];
  for (const l of String(text).split(/\r?\n/)) {
    const n = l.trim().split(/\s+/).map(Number);
    if (n.length >= 3 && n.slice(0, 3).every(Number.isInteger)) out.push({ pid: n[0], ppid: n[1], pgid: n[2], sid: Number.isInteger(n[3]) ? n[3] : null });
  }
  return out;
}
/** The whole process table. Linux: /proc (pid, ppid, pgrp, session). Elsewhere
 *  (macOS, BSD): ps, which has no portable session-id column, so sid is null there and
 *  only the parent chain and process groups are followed. */
export function readProcTable() {
  if (process.platform === "linux") {
    const out = [];
    for (const d of fs.readdirSync("/proc")) { if (!/^\d+$/.test(d)) continue; try { out.push(parseProcStat(fs.readFileSync(`/proc/${d}/stat`, "utf8"))); } catch { /* exited */ } }
    return out;
  }
  const r = spawnSync("ps", ["-A", "-o", "pid=", "-o", "ppid=", "-o", "pgid="], { encoding: "utf8", timeout: 10000 });
  return r.status === 0 ? parseProcTable(r.stdout) : [];
}
function selfProc() {
  const me = { pid: process.pid, pgid: null, sid: null };
  try {
    if (process.platform === "linux") { const s = parseProcStat(fs.readFileSync("/proc/self/stat", "utf8")); me.pgid = s.pgid; me.sid = s.sid; }
    else { const r = spawnSync("ps", ["-o", "pgid=", "-p", String(process.pid)], { encoding: "utf8", timeout: 10000 }); me.pgid = Number(String(r.stdout).trim()) || null; }
  } catch { /* unknown: only pid 0/1 and ourselves are protected */ }
  return me;
}
// A zombie (exited, not yet reaped: our own child while this thread blocks) is gone.
function liveNotZombie(pid) {
  if (!pidAlive(pid)) return false;
  if (process.platform !== "linux") return true;
  try { return parseProcStat(fs.readFileSync(`/proc/${pid}/stat`, "utf8")).state !== "Z"; } catch { return false; }
}
export function descendantsOf(pid, procs) {
  const kids = new Map();
  for (const r of procs) { if (!kids.has(r.ppid)) kids.set(r.ppid, []); kids.get(r.ppid).push(r.pid); }
  const out = new Set([pid]); const q = [pid];
  while (q.length) { for (const c of kids.get(q.pop()) || []) if (!out.has(c)) { out.add(c); q.push(c); } }
  return out;
}
/** POSIX tree kill. 1) Snapshot every descendant of the host (before it dies and its
 *  children are reparented to init). 2) SIGTERM the host and give it graceMs to reap
 *  what it tracks itself. 3) SIGKILL every process group and session any descendant
 *  was in (this reaches double-forked, reparented commands), every descendant, then
 *  the host. A group or session is signalled ONLY when its leader (pgid / sid) is a
 *  descendant of the target, or is the target itself and `detached` says cerebro
 *  spawned it detached (so it leads a group/session cerebro created). A group or
 *  session inherited from above the target (a foreground bridge in the user's
 *  terminal: its group/session is the shell's) is never signalled. Never signals pid
 *  0/1, this process, or this process's group or session.
 *  Everything is injectable so the logic is tested off-POSIX. Returns the victims. */
export function killTreePosix(pid, { listProcs = readProcTable, kill = (p, s) => process.kill(p, s), alive = liveNotZombie, sleep = sleepSync, graceMs = 1500, self = selfProc(), detached = false } = {}) {
  const snap = () => { try { return listProcs() || []; } catch { return []; } };
  const sig = (p, s) => { try { kill(p, s); return true; } catch { return false; } };
  const guarded = (x) => x == null || !Number.isInteger(x) || x <= 1 || x === self.pid || x === self.pgid || x === self.sid;
  const before = snap();
  const tree = descendantsOf(pid, before);
  if (!sig(pid, "SIGTERM") && detached && !guarded(pid)) sig(-pid, "SIGTERM");
  for (let waited = 0; waited < graceMs && alive(pid); waited += 50) sleep(50);
  const now = snap();
  for (const p of descendantsOf(pid, now)) tree.add(p);
  // A leader we may signal: a descendant, or the target itself when cerebro made it a leader.
  const ours = (lead) => !guarded(lead) && (lead === pid ? detached : tree.has(lead));
  const groups = new Set(), sessions = new Set();
  if (detached && !guarded(pid)) groups.add(pid); // spawned detached: the host leads its own group
  for (const r of [...before, ...now]) if (tree.has(r.pid)) { if (ours(r.pgid)) groups.add(r.pgid); if (ours(r.sid)) sessions.add(r.sid); }
  const victims = new Set([...tree]);
  for (const r of now) if (groups.has(r.pgid) || (r.sid != null && sessions.has(r.sid))) victims.add(r.pid);
  for (const v of [...victims]) if (v <= 1 || v === self.pid) victims.delete(v);
  for (const g of groups) sig(-g, "SIGKILL");
  for (const v of victims) sig(v, "SIGKILL");
  return [...victims];
}

/** PATH lookup. On Windows only PATHEXT names count: an extensionless file on PATH
 *  is a Git-Bash shim, which CreateProcess cannot run (the cursor-agent defect). */
export function which(name, env = process.env) {
  const dirs = String(env.PATH || env.Path || "").split(path.delimiter).filter(Boolean);
  const exts = IS_WIN ? String(env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").map((e) => e.toLowerCase()) : [""];
  for (const d of dirs) for (const e of exts) {
    const f = path.join(d, name + e);
    try { if (fs.statSync(f).isFile()) return f; } catch { /* next */ }
  }
  return null;
}
