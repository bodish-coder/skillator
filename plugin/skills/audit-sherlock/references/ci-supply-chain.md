# ci-supply-chain dimension

Re-expressed from antfu-repo-security (MIT, pattern only). Read-only checks; no workflow edits during audit.

## When it applies

Repositories with `.github/workflows/*` or other CI that runs on `pull_request`,
`pull_request_target`, or untrusted forks. Drop this dimension when the repo has no GitHub Actions.

## Seven-point GitHub Actions threat model

| # | Risk | What to look for |
|---|---|---|
| 1 | **Untrusted code with write token** | `pull_request_target` with a checkout of the PR head and subsequent `run:` that uses `secrets.*` or a broad `permissions:` block |
| 2 | **Script injection** | `run:` interpolating `${{ github.event.* }}`, issue title/body, or PR labels into the shell without quoting; `github-script` with unsanitized inputs |
| 3 | **Excessive permissions** | Top-level `permissions: write-all` or `contents: write` + `pull-requests: write` on PR workflows from forks |
| 4 | **Unpinned third-party actions** | `uses: org/action@main` or `@master` instead of a full commit SHA or a pinned semver tag |
| 5 | **Fork PR secret exposure** | Jobs on `pull_request` from forks that echo secrets, call home, or upload env to artifacts |
| 6 | **Self-hosted runner trust** | `runs-on: self-hosted` on workflows that accept fork PRs without an approval gate |
| 7 | **Cache/artifact poisoning** | Reuse of cache keys or artifact names across untrusted and trusted branches without namespace isolation |

Record each hit with workflow file, job id, and the triggering event (`on:`).

## Read-only `gh api` checks (optional)

Requires `gh auth` with read access. Failures are coverage limits, not passes.

```powershell
# List workflow files on default branch (metadata only)
gh api repos/{owner}/{repo}/contents/.github/workflows --jq '.[].name'

# Recent workflow runs — spot unexpected triggers on fork PRs
gh api repos/{owner}/{repo}/actions/runs --jq '.workflow_runs[0:5] | .[] | {name, event, conclusion}'
```

Replace `{owner}/{repo}` from `git remote get-url origin`.

## Local grep recipes (no `gh`)

From repo root:

```text
rg -n 'pull_request_target' .github/workflows
rg -n 'permissions:\s*(write-all|contents:\s*write)' .github/workflows
rg -n 'uses:\s*[^@]+@(main|master)\s*$' .github/workflows
rg -n '\$\{\{\s*github\.event\.(issue|pull_request|comment)' .github/workflows
rg -n 'runs-on:\s*self-hosted' .github/workflows
```

## Finding template

```
dimension: ci-supply-chain
file: .github/workflows/<name>.yml:<line>
claim: <which threat #> — <one sentence>
expected: <pinned action / least permissions / no secret use on fork PR / etc.>
evidence: <yaml excerpt>
severity: critical for secret exfil or RCE on default branch; high for fork PR abuse; medium for hygiene
```

## Scripted spot-check

`scripts/ci-supply-chain-grep.mjs` runs the local grep patterns on a fixtures tree;
use `--selftest` in CI or after edits.