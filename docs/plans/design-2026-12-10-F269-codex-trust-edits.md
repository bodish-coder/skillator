grade: bounded · critical no · design - · build build=composer-2.5 · verify build=composer-2.5 · ceremony lean · ui none · mode per-task (asked) · usage unobservable

# F269 — Codex install re-trusts skillator hooks by default

GOAL: After skillator Codex install/update on the active `CODEX_HOME` (including profiles like `.codex-bodish`), skillator-owned hooks are trusted without interactive `/hooks`, using Codex's current `config/batchWrite` `edits` API and the full compound `currentHash`.

CHOSEN: Fix F268's `codex-trust-hooks.mjs` grant path only. Install already calls it; the live break is the old top-level `keyPath`/`value` batchWrite shape (`missing field edits`) plus compound hashes after plugin cache refresh. Do not auto-trust foreign/OpenAI plugins. Defer optional `$CODEX_HOME/hooks.json` Stop merge (user's failing path is marketplace plugin `skillator@skillator` hooks).

DESIGN:
- `grantTrust` builds `edits: [{ keyPath: 'hooks.state.' + JSON.stringify(key) + '.trusted_hash', mergeStrategy: 'replace', value: currentHash }]` for every selected skillator hook, then `config/batchWrite({ edits, reloadUserConfig: true })`.
- `value` is the full `currentHash` string from `hooks/list` (may be `sha256:decl/sha256:content`). Never forge; never strip the content half.
- Keep skillator-only selection (`skillator|usage-watch|session-owner|team-hook|self-update` on pluginId/sourcePath/command).
- Offline `--selftest` stub must accept the `edits` shape (reject old top-level keyPath-only writes) and still refuse foreign keys.
- Install.ps1/sh wiring stays; summary line `hooks Codex:` / `codex-trust-hooks:` already asserted.
- Restart note for live sessions stays.

CONSTRAINTS:
- Never `--dangerously-bypass-hook-trust` as default.
- Never trust non-skillator hooks.
- Never invent hashes; only `currentHash` / `current_hash` from Codex.
- `JSON.stringify(key)` for keyPath quoting (Codex keys contain `:` and `/`).
- Windows: still spawn `.mjs` via `process.execPath`.
- Do not edit `C:\Users\Ikran\.codex-bodish\config.toml` as product code; only the script + docs in-repo.

## Decisions
- Ruling: defer `$CODEX_HOME/hooks.json` Stop merge from this ticket - why: failing user path is marketplace plugin hooks under `.codex-bodish`, not missing Stop file; cost if wrong: watch-cortana Stop still manual on profiles that only use skills install.
- Ruling: `mergeStrategy: 'replace'` on each trusted_hash leaf - why: matches Codex effective_plugin_change / hooks_list tests; cost if wrong: soft-fail then `/hooks` fallback already printed.
- Ruling: mode per-task - user asked `2`.

TASKS:

### Task 1 — Fix grantTrust + selftest (build=build)
Files:
- Modify: `plugin/practice/scripts/codex-trust-hooks.mjs`

Interfaces:
- `grantTrust` must call `config/batchWrite` with `{ edits, reloadUserConfig: true }` (camelCase; snake_case twin optional).
- Each edit: `keyPath: \`hooks.state.${JSON.stringify(key)}.trusted_hash\``, `mergeStrategy: 'replace'`, `value: hash` (full currentHash).
- `--selftest` stub: on `config/batchWrite`, require `params.edits` array; accept only skillator keys inside edits; refuse foreign; after write, second `hooks/list` marks skillator hooks trusted.

Steps:
1. RED: run `node plugin/practice/scripts/codex-trust-hooks.mjs --selftest` after temporarily asserting edits-only in a failing way, or update stub first then fix grant — prefer: change stub to require `edits`, confirm current main fails selftest, then fix `grantTrust`.
2. Implement `grantTrust` edits write; remove obsolete top-level keyPath/value batchWrite body.
3. GREEN: `node plugin/practice/scripts/codex-trust-hooks.mjs --selftest` prints `ok` and exits 0.
4. Keep printResult restart note unchanged.

### Task 2 — Docs for edits API + CODEX_HOME profile (build=build)
Files:
- Modify: `plugin/skills/watch-cortana/SKILL.md` (Codex trust paragraph)
- Modify: `docs/plans/design-2026-12-10-F268-codex-trust-hooks.md` (one short note that F269 fixed batchWrite to edits; or leave a pointer)

Interfaces:
- Docs must say: install/update runs `codex-trust-hooks.mjs`; trust uses Codex `currentHash` via `config/batchWrite` `edits`; set `CODEX_HOME` for profiles like `.codex-bodish`; restart live sessions; foreign plugins still need `/hooks`.

Steps:
1. Update watch-cortana Codex section after F268 trust description to mention edits/compound hash and active CODEX_HOME.
2. Add a one-line F269 note on the F268 design doc Decisions or Done status.
3. No installer doc change required unless PLATFORMS already claims the old RPC shape — if so, one-line fix only.

VERIFICATION:
```
node plugin/practice/scripts/codex-trust-hooks.mjs --selftest
```
Expected: prints `ok`, exit 0.

Optional live (owner machine, do not require in CI):
```
$env:CODEX_HOME='C:\Users\Ikran\.codex-bodish'; node plugin/practice/scripts/codex-trust-hooks.mjs
```
Expected: `codex-trust-hooks: trusted N skillator hook(s)` or `no skillator hooks` / soft-fail; never `missing field edits`.
