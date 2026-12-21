# F304 implement report (RUN-0057 stage 424)

## Commit

- **sha:** `b77afea5`
- **message:** F304: Obscura SSRF token detect-only [cu-pend21]

## Deliverables

| Area | Landing |
|---|---|
| audit-sherlock SSRF | Extended F299: field-guide listener section; `listener-bind-guard.md`; F304 cross-link in `ssrf-egress-guard.md`; SKILL index row |
| 32-byte non-loopback | `scripts/listener-bind-guard.mjs` + `teams-uhura` `startListener` enforcement + test |
| design-arwen detect-only | `references/verify.md` obscura driver row (#3); `live-friday` pointer; `clone-odo` guard #7 (no stealth browsers) |

## F299 overlap

SSRF egress probe text unchanged in `ssrf-egress-guard.md`. Listener bind is separate doc + shared module.

## Verification

```text
node plugin/skills/audit-sherlock/scripts/listener-bind-guard.mjs --selftest
node --test plugin/skills/teams-uhura/scripts/team.test.mjs   # 54 pass
node --test plugin/skills/design-arwen/tests/handoff.test.mjs   # 16/17 pass; 1 pre-existing F150 SKILL handoff link fail (unrelated)
```

## Left

- Repo-wide listener grep in CI (procedure in `listener-bind-guard.md` only)
- `ssrf-egress-grep.mjs` automated scan (F299 left item; not required for F304 MVP)
- probe-k2so skill (deferred in obscura plan)
- Live obscura fetch exercise on owner machine