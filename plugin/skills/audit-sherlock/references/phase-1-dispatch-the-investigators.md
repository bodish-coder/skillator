## Phase 1 — dispatch the investigators

Dispatch independent investigations concurrently using the host's **deep**
reasoning tier (Fable on a host that offers it). If delegation is unavailable,
make separate read-only passes in-session and record the limitation.

Dimensions. Drop the ones that don't exist in this repo; never invent one to
pad the report:

| Dimension | What it hunts |
|---|---|
| `backend` | Wrong logic, unchecked returns, race/ordering, transaction and rollback gaps, N+1 and unbounded queries, resource leaks |
| `frontend` | State that desyncs, effects with wrong deps, unkeyed lists, stale closures, loading/empty/error states missing, a11y basics |
| `boundaries` | Every place untrusted input enters: validation, coercion, auth checks, error shape leaking internals |
| `data` | Schema vs. code drift, nullable columns read as non-null, migrations that can't run twice, indexes missing on hot paths |
| `deps` | Unpinned/duplicated/abandoned packages, majors behind, a dependency used for what stdlib does, vendored copies, install scripts, licence surprises |
| `errors` | Swallowed exceptions, bare `catch {}`, promises with no rejection handler, logs that log nothing useful, retries with no ceiling |
| `config` | Secrets in the tree, env vars read with no default and no failure, dev-only settings reachable in prod, build flags that disable checks |
| `architecture` | Layers reaching through each other, circular imports, duplicated logic in N places, god modules, the thing the code clearly outgrew |
| `tests` | What is untested that carries risk; tests that pass without asserting; fixtures that hide the bug |
| `dead` | Unreachable code, unused exports, feature flags never flipped, TODOs older than the code around them |
| `conventions` | `CLAUDE.md`/`AGENTS.md`, lint and type config, and code comments that state a rule — code that violates a rule the project wrote down for itself. Quote the rule and its file |
| `history` | Trace ticket acceptance criteria and fixes through commits to current behavior. Use churn, reverted fixes and changed contracts to choose what to inspect |
| `delivery and operations` | Build and packaging paths, CI and release gates, upgrade and rollback, deployment configuration, detection and recovery. Trace what the shipped artifact or operator actually uses |
| `ci-supply-chain` | GitHub Actions on PRs and forks: `pull_request_target`, permissions, unpinned actions, script injection, self-hosted runners, cache isolation — [references/ci-supply-chain.md](ci-supply-chain.md) |

Give every investigator the same contract:

> Investigate `<dimension>` across `<paths/journeys>`; read only. Return
> up to 15 defects, each with a current `file:line`, claim, expected behavior,
> ordinary input/state → actual failure, supporting evidence, severity and any
> matching real ticket IDs. Return the coverage, ticket verdicts and any proven
> strengths separately. Give the source or check behind each. List what you
> sampled, could not inspect or did not exercise. Omit conjectures and generic
> advice. For security controls use defensive source review and existing benign
> evidence. Exclude secrets, exploit construction, reproduction and live probing.

Request structured results (use a schema when supported). Each investigator
applies the lifecycle questions in the field guide to the paths assigned.
