# Watch drift

Detection only — no auto-merge.

## Commands

From plugin payload root (git checkout: `plugin/`; installed layout: skills root
parent per `grayskull-power` arming):

```bash
sh practice/scripts/upstream-check.sh [--daily] [manifest]
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File practice/scripts/upstream-check.ps1 [-Daily] [manifest]
```

Default manifest when omitted: `skills/design-arwen/UPSTREAM.md` (historical default).
Pass the manifest you own explicitly for other skills.

Per-skill wrappers (same contract, different manifest arg):

- `skills/code-yoda/upstream-check.{sh,ps1}`
- `skills/clone-odo/upstream-check.{sh,ps1}`

## Exit codes

| Code | Meaning |
|---|---|
| 0 | All rows `unchanged` (or `--daily` skipped) |
| 1 | At least one `changed` (compare URL on stdout) |
| 2 | `error` row (network, parse, missing path) |

## After `changed`

Follow the target manifest's `## When the check reports a change` section.
Typically: read compare URL → map → port → bump row → recheck → close absorb ticket.

`skillator:skillator-sync check` sweeps every `skills/*/UPSTREAM.md` plus optional
`--daily` stamps.