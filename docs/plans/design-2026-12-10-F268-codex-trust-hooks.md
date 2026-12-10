grade: bounded · critical yes (persists hook trust in ~/.codex) · design - · build build=composer-2.5 · verify deep=gpt-5.6-sol-xhigh held · ceremony lean · ui none · mode single (named) · usage unobservable

# F268 — Codex: re-trust skillator hooks after update

GOAL: After skillator install/update, persist Codex hook trust for skillator-owned hooks via Codex's own app-server RPCs so "plugin contents changed; hook approval required" clears without interactive `/hooks`, without forging hashes and without trusting foreign hooks.

CHOSEN: Short-lived `codex app-server` stdio JSON-RPC: `initialize` → `hooks/list` → filter skillator hooks → `config/batchWrite` upserting each key's `trusted_hash` from Codex's `currentHash` → re-list to verify. Same pattern as Felt/Loop/Orca. Never `--dangerously-bypass-hook-trust` as the default path. Never self-compute the hash.

DESIGN:
- Script: `plugin/practice/scripts/codex-trust-hooks.mjs` (+ thin `.ps1` / `.sh` wrappers that call node).
- Skillator match (any one): `plugin_id` / `pluginId` contains `skillator` (case-insensitive); or command / source path contains `skillator`, `usage-watch`, `session-owner`, `team-hook`, or `self-update`.
- Non-matches never written.
- Older Codex (`hooks/list` missing / `-32601`): exit 0 with `approve via /hooks` note; config untouched.
- Always print: live Codex sessions keep stale in-memory trust until restarted.
- Install: when this run wrote `$CODEX_HOME/skills`, run the script (or dry-run note). Selftest asserts a summary line about trust hooks.
- Docs: `watch-cortana` Codex section + `PLATFORMS.md` Codex hook-trust note; skillator-update path for non-Claude hosts names the script after refresh.

CONSTRAINTS:
- Codex is the only hash authority (`currentHash` / `current_hash`).
- Only skillator-owned hooks; user and other-plugin hooks untouched.
- No default use of `--dangerously-bypass-hook-trust`.
- Offline `--selftest` with a fake app-server must pass without a real Codex login.
- `.sh` / `.ps1` twins stay in step for install wiring.

## TASKS

### Task 1 — trust script + selftest
build=build
Files: create `plugin/practice/scripts/codex-trust-hooks.mjs`, `codex-trust-hooks.ps1`, `codex-trust-hooks.sh`
Interfaces: `node …/codex-trust-hooks.mjs [--selftest]`; exports `isSkillatorHook`, `selectSkillatorHooks` for tests.
Steps:
1. RED: selftest fails before implementation.
2. GREEN: fake server; grants only skillator keys; leaves user/other keys alone; unsupported API soft-fails.
3. Real run uses PATH `codex`, `CODEX_HOME`, cwd = process.cwd().

### Task 2 — install + docs wire
build=build
Files: modify `plugin/install.ps1`, `plugin/install.sh`, `plugin/skills/watch-cortana/SKILL.md`, `plugin/PLATFORMS.md`
Steps:
1. After Codex skills dest written, invoke trust script (dry-run prints would-run).
2. Install selftest expects a trust-hooks summary line when Codex dest written.
3. Docs point at the script and restart note.

VERIFICATION:
```
node plugin/practice/scripts/codex-trust-hooks.mjs --selftest
```
Expected: prints `ok` and exits 0.

## Decisions
Ruling: F269 — `config/batchWrite` grant path uses the `edits` array (per-hook `keyPath` / `mergeStrategy` / `value`), not the obsolete top-level `keyPath`/`value` shape; still only Codex `currentHash`.
Ruling: mode single - one script + install/docs wire - cost if wrong: parallel agents fight install twins.
Ruling: critical yes - writes ~/.codex hook trust - cost if wrong: wrong keys trusted; mitigated by strict skillator match + Codex hashes only.
Ruling: soft-fail on old Codex - installer must not hard-fail - cost if wrong: silent untrusted hooks; mitigated by explicit /hooks message.
