grade: architectural · critical no · design deep=opus · build build=opus · verify deep=opus · ceremony full · ui none · mode per-task (ruled) · usage 5h 21% · tiers: defaults

# F306 — shift-cortana manual orchestrator + conductor pane (DESIGN)

> Phase-1 DESIGN seat. This file specifies; it implements nothing. Every interface
> below is pinned to real code read in this session (paths + line anchors inline).
> Build on `docs/plans/orchestrator-manual-2026-12-17.md` (the brief); this refines it.

## REQUIREMENTS (the ticket, verbatim intent)

shift-cortana manual orchestrator + conductor pane. The owner pins ONE session as
orchestrator and can switch it; the pool routes around a stale or usage-limited lead;
participants may be any CLI on any profile; driven from an ops-like pane. Extend
`shift.mjs orchestrate` with `lead @code` / `switch @code` / `lead -` (owner-pinned lead
overriding the lowest-code auto-election; a stale/over-threshold lead falls back visibly,
pin kept until `lead -`); add an ops-board **Orchestrator** pane showing pool, lead chip
pinned-vs-auto, each participant's cli/profile/headroom/last-seen/assignment/listening-state
with buttons shelling to orchestrate commands; surface honestly that an idle session acts
only at its next listen-loop turn. Participation stays any-CLI; launch stays claude/codex v1.

**Done when:** lead/switch/clear + fallback unit tests pass; the pane pins every state under
`claude plugin test` and tsc; a two-session dry-run proves pin → switch → usage-fallback.

## GOAL

Give the orchestrator that already exists in `shift.mjs` a **manual mode** (an owner-pinned,
switchable lead that survives transient fallback) and a **face** (an ops-board pane). Not a
second engine: a pin field in `orchestrate.json`, a decision tweak in the `tick` election, and
a read-only pane that drives the pin through fixed shell-outs — exactly the way the band's
`shift off` button already shells to `shift.mjs off --by ops-board`.

## CHOSEN

Extend, three additive tasks, no new engine and no new bus:

- **F306a** — `shift.mjs`/`orchestrate.mjs`: `orchestrate lead|switch|lead -`; additive
  `lead`/`lead_by`/`lead_at` + a `seen` snapshot + a `fallback` marker in `orchestrate.json`;
  a pure `leadOf()` election decision used by `tick`; `status` extension; unit tests.
- **F306b** — ops-board **Orchestrator** pane: a pure `hooks/lib/orch.ts` (parse + chip +
  row model, COPIED-and-kept-in-step with the engine, like `lib/peers.ts`), a `pollOrch`,
  a `hooks/orchestratortab.tsx` renderer, `register.tsx` wiring + `ui.press` handlers that
  `runCall` fixed orchestrate commands (new `calls.ts` entries), pane + pure-lib tests, tsc clean.
- **F306c** — honesty copy: listening/idle marking from last-seen, the `lead @x → @y (reason)`
  route-around banner + toast, and the turn-constraint sentence in `SKILL.md` + pane help.

Rejected: a new plugin (re-implements peers/quota/claim — brief §6); folding into the Peers
tab (conflates presence with conducting; a named tab is cheaper to test and reason about —
Decision D2); the mod running the engine's election (the mod reads, the owner's press drives).

---

## DESIGN

### 1. The data on disk — `orchestrate.json` (additive, backward-compatible)

Today (shift.mjs:584-631, orchestrate.mjs mergeOrch:145-148) the file is:

```jsonc
{ "v": 1,
  "pool": { "tickets": ["F1","F2"] } | { "run": "RUN-0012" },
  "assigned": { "F1": { "to": "cc-b", "at": "<iso>" } },
  "quota":    { "<profileKey>": { "q": {..}, "at": 1734… } },
  "at": "<iso>" }
```

F306a ADDS (every field optional; an old file with none reads as pure auto-election):

```jsonc
{ … as above …,
  "lead":     "cc-b" | null,     // owner-pinned participant code (no @). absent/null => auto
  "lead_by":  "@cc-a" | null,    // who pinned (handle)
  "lead_at":  "<iso>" | null,    // when pinned
  "seen": {                      // tick-written snapshot so status + the pane agree w/o re-deriving
    "cc-b": { "cli": "claude", "profile": "<profileKey>", "h7": 73, "h5": 61, "at": "<iso>" }
  },
  "fallback": { "pin": "cc-b", "to": "cc-c", "reason": "usage 92%|gone", "at": "<iso>" } | null
}
```

Rules:
- `lead`/`lead_by`/`lead_at` are written ONLY by `orchestrate lead|switch|lead -` (never by
  `tick`). A transient fallback NEVER clears them — only `lead -` does (brief §3.4, §7).
- `tick` owns `assigned`, `quota`, `seen`, `fallback` (adds them to its write payload); it
  carries `lead*` through untouched via `mergeOrch` (which spreads `...cur` — shift.mjs:650,
  orchestrate.mjs:145). `mergeOrch` gains `seen`/`fallback` pass-through (§3 below).
- `seen` is keyed by participant **code** (not profileKey) so the pane can join it to peers
  live records directly; `cli` = the peers `host`, `profile` = `profileKey(profile_dir)`,
  `h7`/`h5` = the two-window headroom percentages the tick already computes.

### 2. `orchestrate.json` writers — the CLI (shift.mjs `case 'orchestrate'`, :584-632)

The current switch validates ALL positionals as ticket ids up front (shift.mjs:589:
`for (const t of ids) if (!TICKET_RE.test(t)) return bad(...)`). `lead @cc-b` / `lead -`
would be rejected there. **Fix:** guard that loop to the ticket-pool subs only, then handle
`lead`/`switch` before it:

```js
// shift.mjs, inside case 'orchestrate', replacing the blanket ticket check at :589
if (['on', 'add', 'drop'].includes(sub)) {
  for (const t of ids) if (!TICKET_RE.test(t)) return bad(`bad ticket id ${t}`)
}
```

New subcommands (insert into the inner `switch (sub)`):

```js
case 'lead': case 'switch': {
  const raw = ids[0]
  if (!cur?.pool) return bad('no pool - orchestrate on <IDs | --run RUN-x> first')
  if ((sub === 'lead') && (raw === '-' )) {        // clear the pin -> auto election
    const old = cur.lead
    withOrchLock(sd, () => { const c = readJson(f); if (c) writeJson(f, { ...c, lead: null, lead_by: null, lead_at: null, fallback: null }) })
    logLine(loc.common, `orchestrate lead - (cleared${old ? ' @' + old : ''})`)
    say('orchestrate: lead cleared - auto lowest-code election'); return 0
  }
  const code = String(raw ?? '').replace(/^@/, '')
  if (!P.CODE_RE.test(code)) return bad('usage: orchestrate lead @<code> | lead - | switch @<code>')
  // validate: a LIVE participant of THIS owner on a discovered profile (the shift law)
  const w = who(); if (!w.code) return bad('no session code')
  const owner = deps.owner ?? ownerFileOf(loc.main, { code: w.code, sid: w.sid })
  const staleS = (() => { try { return P.readConfig(loc.peers, { main: loc.main }).stale_after_s } catch { return P.DEFAULTS.stale_after_s } })()
  const live = (deps.livePeers ?? (() => P.livePeers(loc.peers, Date.now(), staleS)))().map(r => ({ ...r, owner: ownerFileOf(loc.main, r) }))
  const parts = participants(live, w.code, owner, discover(home))
  if (!parts.some(p => p.code === code)) {
    const other = live.find(r => r.code === code)
    return bad(other && other.owner !== owner ? `@${code} is another owner's session` : `@${code} is not a live participant of the pool`)
  }
  const old = cur.lead ?? null
  withOrchLock(sd, () => { const c = readJson(f); if (c) writeJson(f, { ...c, lead: code, lead_by: '@' + w.code, lead_at: new Date().toISOString(), fallback: null }) })
  logLine(loc.common, sub === 'switch' ? `orchestrate lead switched ${old ? '@' + old : '-'} -> @${code} by @${w.code}` : `orchestrate lead pinned @${code} by @${w.code}`)
  say(`orchestrate: lead @${code} (pinned by @${w.code})`); return 0
}
```

Notes:
- `participants`, `P.CODE_RE`, `P.readConfig`, `P.DEFAULTS`, `discover`, `ownerFileOf` are
  all already imported/defined in shift.mjs (:13-18, :302, orchestrate.mjs:21). Only
  `participants` must be added to the `orchestrate.mjs` import (shift.mjs:18).
- `deps.livePeers` / `deps.owner` are the test injection seams, mirroring the existing
  `deps.relay` / `deps.owner` on `orchestrate on --run` (shift.mjs:596-601).
- `switch` is a thin alias that differs only in the log verb (old→new), per brief §4 table.

### 3. The election decision — `leadOf()` + `tick` (orchestrate.mjs)

New pure function (place beside `elect`, orchestrate.mjs:16-18):

```js
import { profileKey } from './sequence.mjs'
import { headroom } from './quota.mjs'   // already imported :7

// orchestrate.json's pin resolved against the live participants + their headroom.
// Returns the effective orchestrator and, on fallback, why. The pin is NOT mutated here.
export function leadOf(orch, parts, quota, max) {
  const auto = elect(parts)                                  // lowest live code, or null
  const pin = orch?.lead ?? null
  if (!pin) return { code: auto, pinned: false, reason: null, pin: null, to: auto }
  const p = parts.find(x => x.code === pin)
  if (!p) return { code: auto, pinned: true, reason: 'gone', pin, to: auto }   // not live/stale
  const h = headroom(new Map(Object.entries(quota).map(([d, q]) => [profileKey(d), q])).get(profileKey(p.profile_dir)), max)
  if (h === null || h < 0) return { code: auto, pinned: true, reason: `usage ${h === null ? '?' : max - h}%`, pin, to: auto }
  return { code: pin, pinned: true, reason: null, pin, to: pin }               // pin leads
}
```

`tick` (orchestrate.mjs:151-196) changes at the election gate (:158-160) and gains the
fallback note. Today:

```js
const parts = participants(live, deps.me, deps.owner, deps.profiles())
if (elect(parts) !== deps.me) return []
orch.assigned ??= {}
const quota = await quotaFor(parts, deps, orch)
```

Becomes:

```js
const parts = participants(live, deps.me, deps.owner, deps.profiles())
orch.assigned ??= {}
const quota = await quotaFor(parts, deps, orch)          // quota needed before the pin decision
const lead = leadOf(orch, parts, quota, max)
// write the pool snapshot every tick (code -> cli/profile/headroom), for status + the pane
const seen = Object.fromEntries(parts.map(p => {
  const q = new Map(Object.entries(quota).map(([d, x]) => [profileKey(d), x])).get(profileKey(p.profile_dir))
  // quota record is { five, seven, known } where five/seven are USED % (quota.mjs:37,66);
  // per-window headroom = max - used, or null when the window/quota is unknown.
  const hd = (w) => (q && q.known && q[w] !== null && q[w] !== undefined ? max - q[w] : null)
  return [p.code, { cli: p.host, profile: profileKey(p.profile_dir), h7: hd('seven'), h5: hd('five'), at: new Date(deps.now()).toISOString() }]
}))
if (lead.code !== deps.me) { deps.writeOrch({ assigned: orch.assigned, quota: orch.quota, seen }); return [] }
const lines = []
if (lead.pinned && lead.reason) {                        // the effective (auto) lead is me, pin fell back
  const note = { pin: lead.pin, to: lead.code, reason: lead.reason, at: new Date(deps.now()).toISOString() }
  const prev = orch.fallback
  if (!prev || prev.pin !== note.pin || prev.to !== note.to || prev.reason !== note.reason) {
    const line = `orchestrate: lead @${lead.pin} unavailable (${lead.reason}) -> auto @${lead.code}`
    deps.log(line); lines.push(line)                     // the hook prints returned lines (= the toast)
  }
  orch.fallback = note
} else orch.fallback = null                               // pin is leading (or none): clear the marker
```

and `tick`'s writes carry the two new fields: every `deps.writeOrch(...)` call (:177, :179,
:194) sends `{ assigned, quota, seen, fallback: orch.fallback }`. `mergeOrch` (:145-148)
gains the pass-through:

```js
export function mergeOrch(cur, mine) {
  if (!cur?.pool) return null
  return { ...cur, assigned: { ...(cur.assigned ?? {}), ...(mine.assigned ?? {}) },
    quota: mine.quota ?? cur.quota ?? {}, seen: mine.seen ?? cur.seen ?? {},
    ...(mine.fallback !== undefined ? { fallback: mine.fallback } : {}) }
}
```

Only the **effective lead session** proceeds; only it writes the fallback note, and only on a
reason CHANGE (so the log isn't spammed every 120 s). The pin stays in the file across all of
this (it is never in any write payload).

### 4. `status` extension (shift.mjs `case 'orchestrate'` → `status`, :624-629)

```js
case 'status': {
  if (!cur?.pool) { say('orchestrate: off'); return 0 }
  say(`orchestrate: on - pool: ${cur.pool.run ?? cur.pool.tickets.join(' ')}`)
  const seen = cur.seen ?? {}
  // the lead line: pinned (if pin leads) | auto; a fallback shows the route-around
  if (cur.fallback) say(`  lead: @${cur.fallback.to} (auto; pin @${cur.fallback.pin} unavailable - ${cur.fallback.reason})`)
  else if (cur.lead) say(`  lead: @${cur.lead} (pinned by owner)`)
  else say(`  lead: ${Object.keys(seen).sort()[0] ? '@' + Object.keys(seen).sort()[0] : '-'} (auto lowest-code)`)
  for (const [code, s] of Object.entries(seen)) {
    const a = Object.entries(cur.assigned ?? {}).find(([, v]) => v.to === code)
    say(`  @${code} · ${s.cli} · ${s.profile.split('/').pop()} · 7d ${s.h7 ?? '-'}% 5h ${s.h5 ?? '-'}% · ${a ? a[0] : 'idle'}`)
  }
  for (const [k, v] of Object.entries(cur.assigned ?? {})) say(`  ${k} -> @${v.to} at ${v.at}`)
  return 0
}
```

(Per-participant last-seen/listening is live data the CLI does not re-read here; it is the
pane's job — the CLI prints the snapshot + assignments, which is what the owner's terminal needs.)

### 5. The pane — data shape (hooks/lib/orch.ts, pure)

A new pure module, COPIED-and-kept-in-step with `orchestrate.mjs` (the same discipline as
`hooks/lib/peers.ts`:12-17 — the mod ships apart from the skill, so it re-derives, never
imports). It parses `orchestrate.json`, validates like `lib/peers.ts` does (strings bounded,
codes `CODE_RE`, no controls), and joins the `seen` snapshot to the live peer rows.

```ts
export type OrchPool = { kind: 'tickets'; ids: string[] } | { kind: 'run'; id: string }
export type OrchLead = { code: string | null; pinned: boolean; by: string | null;
                         fallback: { pin: string; to: string; reason: string } | null }
export type OrchRow = { code: string; cli: string; profile: string; h7: number | null; h5: number | null;
                        lastSeen: string | null; assignment: string | null; listening: boolean; isLead: boolean }
export type OrchView = { pool: OrchPool | null; lead: OrchLead; rows: OrchRow[] } | null   // null => no pool file

export const LISTEN_WINDOW_S = 90   // seen within this => "listening"; else "idle - acts on next turn"

export function parseOrch(text: string | null): { pool: OrchPool | null; lead: Pick<OrchLead,'pinnedCode'|'by'>; … }  // validated
export function orchView(parsed, peersLive: PeerLive[], now: number): OrchView   // joins seen+assigned with live rows
export function orchPath(inboxDir: string): string   // <common>/skillator/shift-cortana/orchestrate.json
```

`orchView` rules:
- `lead.code`/`pinned`/`fallback` come straight from the parsed file (`lead`, `fallback`).
  Chip: `fallback` present → `@<to> auto · pin @<pin> unavailable (<reason>)`; else `lead` set
  → `@<lead> pinned`; else lowest live code → `@<x> auto`.
- one row per live peer (peersA, fresh every 2 s): `cli`/`profile`/`h7`/`h5` from `seen[code]`
  (or `-` when the snapshot has not caught up); `lastSeen` from the peer record; `listening =
  now - lastSeen < LISTEN_WINDOW_S*1000`; `assignment` = the `assigned` key whose `.to === code`.
- A row in `seen` but not in live peers is dropped (the pane shows who is actually present).

`orchPath(inboxDir)` = `inboxDir.replace(/\/peers$/,'')…` — concretely the peers dir resolves
to `<common>/skillator/peers` (peers.ts peersPaths:145-151); orchestrate.json sits at
`<common>/skillator/shift-cortana/orchestrate.json` (arm.mjs shiftDir:10). So from the inbox
dir (`<common>/skillator`, messagestab inboxDirSeen:71): `inboxDir + '/shift-cortana/orchestrate.json'`.

### 6. The pane — poll, render, buttons

- **Atom + poll.** New `orchA` atom (register.tsx, beside `peersA`). `pollOrch($)` lives in
  `messagestab.tsx` (where `inboxDirSeen` is module-local, :50/:71); register calls it right
  after `pollPeers($, tag)` in `poll()` (register.tsx:229). It stats + reads
  `inboxDirSeen + '/shift-cortana/orchestrate.json'` (re-read on mtime/size change, like the
  bus :115-120), parses via `parseOrch`, stores the parsed object; the render joins it to `peersA`.
- **Render.** `hooks/orchestratortab.tsx` `OrchestratorTab($, els, cols)` reads `orchA` + `peersA`,
  builds the `OrchView`, draws:
  - header: `Orchestrator` · pool (`tickets: F1 F2` / `run RUN-0012` / `no pool`) · the lead chip.
  - a `fallback` banner line (warning colour) when present: `lead @<pin> → @<to> (<reason>)`.
  - one row per participant: `@code · cli · profile · 7d NN% 5h NN% · seen Ns · <assignment|idle> ·
    listening|idle` — an **idle** row is drawn dim (brief §3.3/C), its tail reading
    `idle - acts on next turn`.
  - buttons (see map). Row/press keys mirror peerstab (`orch:lead:<code>` etc.).
  Wire into pane.tsx exactly where `'peers'` is (pane.tsx:931-938): a `tab === 'orchestrator'`
  block calling `OrchestratorTab`.
- **Tab registration.** Add `'orchestrator'` to `type Tab` (pane.tsx), `TAB_NAME`
  (register.tsx:548 → `orchestrator: 'Orchestrator'`), `WORDS` (:552, + alias `'orch'`),
  `OPS_ARGS`/`USAGE` (:554-555), and the pane's tab-bar order list (every `'peers'` Tab site —
  `grep "'peers'" pane.tsx`). `/ops orchestrator` opens it (register.tsx:602-666 handles it
  generically once it's a known `Tab`).

**Button → command map** (each a fixed `runCall`, code re-validated with `isPeerCode` at the
press, mirroring band `shiftOff` :59-67 and peerstab's `isPeerCode` guard :41):

| Pane control | Element key | runCall | shift.mjs argv |
|---|---|---|---|
| per-row **lead** (non-lead rows) | `orch:lead:<code>` | `orchestrate-lead` `[code]` | `orchestrate lead @<code>` |
| per-row **switch** (when a different pin leads) | `orch:switch:<code>` | `orchestrate-switch` `[code]` | `orchestrate switch @<code>` |
| header **clear pin** (only when pinned) | `orch:clear` | `orchestrate-clear` `[]` | `orchestrate lead -` |
| header **off** | `orch:off` | `orchestrate-off` `[]` | `orchestrate off` |

New `calls.ts` entries (NODE map, beside `shift-off` :132-134 — node calls, so excluded from
`TABLE` and added to the `Call` union + the `ScriptCall` Exclude list :45-46):

```ts
const SHIFT_JS = 'shift-cortana/scripts/shift.mjs'
'orchestrate-lead':   { script: SHIFT_JS, args: a => ['orchestrate', 'lead', '@' + (a[0] ?? '')] },
'orchestrate-switch': { script: SHIFT_JS, args: a => ['orchestrate', 'switch', '@' + (a[0] ?? '')] },
'orchestrate-clear':  { script: SHIFT_JS, args: () => ['orchestrate', 'lead', '-'] },
'orchestrate-off':    { script: SHIFT_JS, args: () => ['orchestrate', 'off'] },
```

Handlers in register.tsx (new `ui.press` blocks, pattern of `key:resume` :880-883): run the
call, toast its first stderr/stdout line, then `pollOrch($)` to re-read. Each lead/switch
handler guards `isPeerCode(code)` before running (as peerstab hand-over does :41).

**Out of scope for the pane v1 (Decision D3):** Add/Drop tickets and Reassign-a-stage need id
selection / a form and are NOT on the Done-when line; the CLI (`orchestrate add|drop`,
`chain unassign`) already does them. The pane help points there. v1 ships lead/switch/clear/off
— the manual-lead core the ticket is graded on.

### 7. Honesty + route-around copy (F306c)

- **listening vs idle**: the pane marks a row `listening` when `now - lastSeen < LISTEN_WINDOW_S`
  (§5), else dim `idle - acts on next turn`. Never render a silent session as obeying (brief §3.3).
- **route-around**: the `fallback` banner (pane) and the tick's returned line / toast (§3) both
  read `lead @<pin> → @<to> (<reason>)`. `status` prints the same (§4).
- **the turn truth, in prose**: one paragraph appended to `SKILL.md` `## Orchestrator`
  (plugin/skills/shift-cortana/SKILL.md:147-162) and the pane help: *"Pinning a lead is manual
  conducting: an idle session has no turn and cannot read the bus or act until its listen-loop
  next runs (Claude Code hooks, or `peers inbox --if-due` elsewhere). The Orchestrator pane marks
  who is actually listening; a dim row is present but not attentive."* Copy + wiring only, no engine.

### Key edge cases

1. **Pin the session that is also the auto lead** — `leadOf` returns `{code: pin, pinned: true}`;
   that session leads, no fallback. Owner may pin self. Allowed.
2. **Pin, then pinned session goes over threshold** — `leadOf` → `reason: 'usage NN%'`, auto leads,
   pin kept in file; recovers automatically next tick when headroom returns (no clear).
3. **Pin, then pinned session disappears/stales** — not in `parts` → `reason: 'gone'`, auto leads,
   pin kept. (Ruling R1: stale and gone collapse to `gone`; the tick's `live` set already drops
   stale records, so the two are indistinguishable from here — honest, not guessed.)
4. **`lead -` with no pin** — no-op success (`cleared`), returns to auto.
5. **`lead @x` where x is another owner's live session** — refused: `@x is another owner's session`.
6. **`lead @x` where x is not live / not a participant** — refused: `@x is not a live participant`.
7. **Old orchestrate.json (no `lead`)** — `leadOf` sees `pin: null` → pure auto election. The pane
   shows `auto` chip. Fully backward-compatible.
8. **Fallback flap** — the `fallback`-change guard (§3) logs/toasts once per distinct
   (pin,to,reason); recovery clears `orch.fallback` and the banner.
9. **Two leads race (both think they lead)** — impossible: `leadOf` is a pure function of the shared
   file + the same live/quota inputs; `elect` is a total order on codes. Only one `code` is returned.
10. **Pane press on a row that just went stale** — `isPeerCode` passes but shift.mjs re-validates
    liveness and refuses; the toast shows the refusal. The mod never writes orchestrate.json itself.

### Out of scope

relay-morpheus `chain drive` (brief §7); adding launch CLIs (v1 claude/codex stays); peers coord
trust / the shift law; the standalone **ops terminal app** (`ops/draw.ts`, `ops/state.ts`,
`ops/engine.ts`) Orchestrator view — see Decision D4 (deferred; a separate renderer, not on the
Done-when line). Add/Drop/Reassign pane buttons (D3). Auto-clearing a pin (never — §1, brief §7).

---

## CONSTRAINTS

[GLOBAL_CONSTRAINTS]
- **The shift law** (shift-cortana SKILL.md, orchestrate.mjs:4-5): never assign to another owner;
  never launch under teammate creds; every peer message stays a fixed validated template. A
  worker acts because the ticket/stage is on its owner's board queue, never because a message said so.
- **Participation stays any-CLI** (claude/codex/agy/cursor/pi/opencode/gemini when already live);
  **launching a fresh session stays claude/codex v1** — unchanged (shift.mjs pick:103 `launch unsupported (v1)`).
- **`orchestrate.json` changes are ADDITIVE and backward-compatible**: an old file with no `lead`
  reads as auto election. `lead`/`lead_by`/`lead_at`/`seen`/`fallback` all optional.
- **One pool per repo** (unchanged — shift.mjs:592). **Pin is never auto-cleared on a transient
  fallback** — only `orchestrate lead -` clears it.
- **Pure-ASCII scripts, LF, no BOM.** shift.mjs/orchestrate.mjs are Node — **no `.sh`/`.ps1` twin
  to mirror** (confirmed: shift-cortana/scripts holds `*.mjs` only; the band shells it as a node
  call, calls.ts:134). The relay/ticket twins it already calls stay via `relayCommand` (shift.mjs:335).
- **The mod never writes, deletes or arms orchestrate.json / `on` itself** — it reads, and the
  owner's press shells a fixed `shift.mjs` command (band.tsx:56-67 precedent). Peer text, codes,
  branches are data: drawn only after validation (`lib/peers.ts` discipline), controls stripped.
- **`claude plugin test .` green and tsc clean on TOUCHED files.** Baselines that are NOT new
  failures: ~9 pre-existing tsc errors (status.tsx, ops/draw.ts, ops/state.ts) and ~8 known-flaky
  timer tests — the verification accounts for them.

---

## TASKS (PRACTICE §2 shape — one block per F306a/b/c; build=build each; ordered A→B→C)

### F306a — shift.mjs manual lead + fallback election (build=opus)

**Files**
- `plugin/skills/shift-cortana/scripts/orchestrate.mjs` — add `leadOf()`; `tick` election +
  `seen`/`fallback`; `mergeOrch` pass-through.
- `plugin/skills/shift-cortana/scripts/shift.mjs` — `case 'orchestrate'`: ticket-check guard,
  `lead`/`switch`/`lead -`, `status` extension; add `participants` to the orchestrate.mjs import (:18).
- `plugin/skills/shift-cortana/scripts/orchestrate.test.mjs` — new election + tick tests.
- `plugin/skills/shift-cortana/scripts/shift.test.mjs` — new CLI tests (lead/switch/clear/refusals).

**Interfaces**
- `export function leadOf(orch, parts, quota, max) -> { code, pinned, reason, pin, to }` (§3).
- `mergeOrch(cur, mine)` carries `seen`, `fallback` (§3).
- CLI: `orchestrate lead @<code>`, `orchestrate switch @<code>`, `orchestrate lead -`; test seams
  `deps.livePeers`, `deps.owner` (as `deps.relay`/`deps.owner` already exist :596-601).

**Test-first steps** (node:test, like orchestrate.test.mjs:20-57; `rec`/`quotaOf` helpers there):
1. `leadOf` — pin live & under threshold leads:
   ```js
   const parts = [rec('a'), rec('b'), rec('c')], quota = quotaOf({ a:[50,50], b:[70,70], c:[30,30] })
   assert.deepEqual(leadOf({ lead:'cc-b' }, parts, quota, 85), { code:'cc-b', pinned:true, reason:null, pin:'cc-b', to:'cc-b' })
   ```
2. pinned **gone** → falls back, reason 'gone', pin reported:
   ```js
   assert.deepEqual(leadOf({ lead:'cc-z' }, parts, quota, 85), { code:'cc-a', pinned:true, reason:'gone', pin:'cc-z', to:'cc-a' })
   ```
3. pinned **over threshold** → falls back, reason `usage NN%`:
   ```js
   const q2 = quotaOf({ a:[50,50], b:[2,2], c:[30,30] })   // b headroom < 0 at max 85
   assert.match(leadOf({ lead:'cc-b' }, parts, q2, 85).reason, /^usage \d+%$/)
   assert.equal(leadOf({ lead:'cc-b' }, parts, q2, 85).code, 'cc-a')
   ```
4. **cleared** (no pin) → pure auto: `assert.equal(leadOf({}, parts, quota, 85).code, elect(parts))`.
5. `tick` **pin kept across fallback** — orch.lead set, pinned session stale; tick (me = auto lead)
   returns the fallback line and the written file still has `lead` (use the `fakes()` harness
   orchestrate.test.mjs:60-77; set `o.orch.lead` + a `live` set omitting the pin; assert
   `state.orch.lead` unchanged and a `orchestrate: lead @… unavailable (gone) -> auto @…` line).
6. `tick` **fallback logged once** — two ticks same reason → one line (the change-guard).
7. CLI (cli() harness shift/orchestrate.test.mjs:182-206, inject `deps.livePeers`/`deps.owner`):
   - `orchestrate lead @cc-b` with a live same-owner `cc-b` → exit 0, file `lead:'cc-b'`, `lead_by`.
   - `orchestrate switch @cc-c` → log `switched @cc-b -> @cc-c`.
   - `orchestrate lead -` → `lead:null`, `fallback:null`.
   - refuse-non-participant (no live record) → exit 2, `/not a live participant/`.
   - refuse-other-owner (live record, `owner !== me`) → exit 2, `/another owner's session/`.
8. Implement to green.

**Commands**
```
node --test plugin/skills/shift-cortana/scripts/orchestrate.test.mjs
node --test plugin/skills/shift-cortana/scripts/shift.test.mjs
node --test plugin/skills/shift-cortana/scripts/        # full shift suite, no regressions
```

### F306b — ops-board Orchestrator pane (build=opus)

**Files**
- `plugin/mods/ops-board/hooks/lib/orch.ts` — pure: `parseOrch`, `orchView`, `orchPath`,
  `LISTEN_WINDOW_S`, types (§5). COPIED-and-kept-in-step note at top (mirrors lib/peers.ts:12-17).
- `plugin/mods/ops-board/hooks/lib/orch.test.ts` — standalone pure-fn tests (no engine mount).
- `plugin/mods/ops-board/hooks/orchestratortab.tsx` — `OrchestratorTab($, els, cols)` (§6).
- `plugin/mods/ops-board/hooks/messagestab.tsx` — `export async function pollOrch($)` (uses `inboxDirSeen`).
- `plugin/mods/ops-board/hooks/lib/calls.ts` — 4 new node-call entries + `Call` union/Exclude (§6).
- `plugin/mods/ops-board/hooks/register.tsx` — `orchA` atom, `pollOrch` call in `poll()`, `Tab`
  additions (`TAB_NAME`/`WORDS`/`OPS_ARGS`), tab-bar order, 4 `ui.press` handlers.
- `plugin/mods/ops-board/hooks/pane.tsx` — `type Tab` + `tab === 'orchestrator'` render block
  (mirror :931-938) + every `'peers'` Tab-list site.
- `plugin/mods/ops-board/tests/orchestrator.test.tsx` — pane mount tests (mirror tests/shift.test.tsx).

**Interfaces** — §5/§6 above. The pane reads `orchA` + `peersA`; presses `runCall` the fixed
calls; `isPeerCode` guards each code before the call (peerstab:41 pattern).

**Test-first steps**
1. `lib/orch.test.ts` (pure, like a `lib/peers` unit test): `parseOrch` rejects controls/overlong;
   `orchView` pins the five states the ticket names:
   - **no pool** → `null`.
   - **pinned lead** (`lead:'cc-b'`, no fallback, cc-b live) → chip pinned, cc-b `isLead`.
   - **auto lead** (no `lead`, cc-a lowest live) → chip auto, cc-a `isLead`.
   - **stale lead showing fallback** (`fallback:{pin:'cc-b',to:'cc-c',reason:'gone'}`) → chip auto,
     banner `lead @cc-b → @cc-c (gone)`, cc-c `isLead`.
   - **idle participant dim** (a live row seen > LISTEN_WINDOW_S ago) → `listening:false`.
2. `tests/orchestrator.test.tsx` (engine mount, world() harness like tests/shift.test.tsx:20-59):
   seed `orchestrate.json` + peers `live/*.json` files; mount the pane; assert the header chip,
   the rows, and the idle dimming for each state above; assert a press of `orch:lead:cc-b`
   runs exactly `['<node>', '<…>/shift.mjs', 'orchestrate', 'lead', '@cc-b']` and nothing writes
   orchestrate.json from the mod (mirror tests/shift.test.tsx:122-159).
3. Implement lib → tab → wiring to green; keep rows within `cols` (cut with `…`, never wrap —
   lib/peers.ts `fit`).

**Commands** (from `plugin/mods/ops-board`)
```
claude plugin test .
npx -y -p typescript@latest tsc -p tsconfig.json
```

### F306c — honesty + route-around copy (build=opus)

**Files**
- `plugin/skills/shift-cortana/SKILL.md` — the turn-constraint paragraph under `## Orchestrator`
  (:147-162) + the `lead`/`switch`/`lead -` rows in the command table (:77) and the fallback note.
- `plugin/mods/ops-board/hooks/orchestratortab.tsx` — the dim `idle - acts on next turn` tail, the
  `lead @x → @y (reason)` banner, and a one-line help footer (copy only; wiring from F306b).
- (optional) `plugin/mods/ops-board/hooks/helptab.tsx` — add an Orchestrator line beside the
  shift line (:209).

**Interfaces** — none new; copy + the surfacing already wired in F306b.

**Test-first steps** — assert the strings in the F306b pane tests (banner text; the dim tail on an
idle row); a `docs.test.mjs`-style check that SKILL.md names `lead`, `switch`, `lead -` and the
turn-constraint sentence (shift-cortana already has `docs.test.mjs`).

**Commands** — the F306b commands (the copy is asserted by the same suites) + `node --test
plugin/skills/shift-cortana/scripts/docs.test.mjs`.

---

## VERIFICATION

Run from the repo root unless noted. Expected output and how to read the baselines:

1. **shift engine unit tests (F306a):**
   ```
   node --test plugin/skills/shift-cortana/scripts/orchestrate.test.mjs
   node --test plugin/skills/shift-cortana/scripts/shift.test.mjs
   ```
   Expect `# pass` for every test incl. the six named: pin-live-leads, pinned-gone-falls-back
   (pin kept), pinned-over-threshold-falls-back (pin kept), cleared-auto-election,
   refuse-non-participant, refuse-other-owner. `# fail 0`.
2. **full shift suite (no regressions):** `node --test plugin/skills/shift-cortana/scripts/` →
   all green (sequence/arm/quota/launch/shift/orchestrate/e2e/docs).
3. **pane + pure-lib tests (F306b/c):** from `plugin/mods/ops-board`: `claude plugin test .`
   → the new `lib/orch.test.ts` and `tests/orchestrator.test.tsx` green; the five pane states
   pinned. **Baseline:** up to ~8 known-flaky TIMER tests may flap — re-run once; a failure that
   is one of those (timer/clock-advance assertions in the pre-existing suites, not in
   orchestrator.test.tsx / orch.test.ts) is NOT a new failure. Your new tests must be
   deterministic and green on every run.
4. **tsc on touched files:** from `plugin/mods/ops-board`:
   `npx -y -p typescript@latest tsc -p tsconfig.json`
   → **Baseline:** ~9 pre-existing errors confined to `status.tsx`, `ops/draw.ts`, `ops/state.ts`.
   PASS = that exact set, unchanged — ZERO errors naming orchestratortab.tsx, hooks/lib/orch.ts,
   hooks/lib/calls.ts, messagestab.tsx, register.tsx, pane.tsx. Diff the error list against a
   pre-change run; any new file in it fails the gate.
5. **two-session dry-run (Done-when):** two live same-owner sessions (B, C) + `orchestrate on F1`.
   - `shift.mjs orchestrate lead @B` → `status` shows `lead: @B (pinned by owner)`; pane chip `@B pinned`.
   - `shift.mjs orchestrate switch @C` → log `switched @B -> @C`; `status`/pane show `@C pinned`.
   - drop C's quota below threshold (e.g. `SKILLATOR_SHIFT_MAX_PCT` low, or a seeded quota) → next
     tick logs `lead @C unavailable (usage NN%) -> auto @B`; `status` + pane banner show the
     route-around; `orchestrate.json` still has `lead:"cc-c"` (pin kept). `orchestrate lead -`
     returns to auto. Record the three transitions in the run file as the proof.

## Decisions

- **R1 (ruling):** stale and gone collapse to reason `gone` in `leadOf`/the fallback note — the
  tick's `live` set (`P.livePeers` at `staleS`) already drops stale records, so from the election's
  inputs the two are indistinguishable. `usage NN%` IS distinguished. Honest to the mechanism; the
  brief's `<stale|usage NN%|gone>` wording is satisfied by `gone` + `usage NN%`.
- **D2:** a NAMED `Orchestrator` tab, not a fold into Peers — conducting ≠ presence; a dedicated
  tab is cheaper to test and keeps the Peers tab read-only. (Brief left this to build; decided here.)
- **D3:** pane v1 ships **lead / switch / clear / off** buttons only. Add/Drop/Reassign need id
  selection or a form and are not on the Done-when line; the CLI already does them and the pane help
  points there. Keeps F306b tractable and matched to grading.
- **D4:** the **standalone ops terminal app** (`ops/draw.ts`/`state.ts`/`engine.ts`) Orchestrator
  view is DEFERRED to a follow-up (track as F306d). It is a second, large renderer; the ticket's
  Done-when is met by the mod pane + pure-lib tests under `claude plugin test` + tsc + the
  two-session dry-run. "Pane + standalone tests" is read as the mod pane mount test + the
  engine-free pure `lib/orch.test.ts` — the same split `lib/peers.ts` already uses.
- **D5:** lead/switch/clear/off buttons **shell a fixed `shift.mjs` command** (the `shift off`
  precedent, band.tsx:56-67, calls.ts:134) rather than submit a phrase (the peers hand-over
  precedent). Justification: these are bounded, owner-pressed state writes that shift.mjs itself
  re-validates against the shift law; the code argument comes from a `CODE_RE`-validated peer row
  and is re-checked with `isPeerCode` at the press.
- **D6:** `tick` writes an additive `seen` snapshot (code→cli/profile/headroom) so `status` AND the
  pane render consistently without the pane re-deriving quota — the mod's `PeerLive` (lib/peers.ts)
  deliberately drops `profile_dir`, so the pane cannot key the quota cache itself. `seen` is the
  bridge; the pane overlays peers' fresh `lastSeen` for the listening/idle bit.
- **D7:** the ticket-id validation loop (shift.mjs:589) is scoped to `on|add|drop` so `lead @code`
  and `lead -` reach their handler.
