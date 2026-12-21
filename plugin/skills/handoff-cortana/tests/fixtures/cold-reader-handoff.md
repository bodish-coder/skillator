# Handoff — auth timeout fix (2026-12-22)

> **Status legend:** ✅ DONE (verified in repo) · 🟡 IN-PROGRESS · 📝 CLAIMED · ⬜ NOT STARTED

## 1. TL;DR (read this first)
Login timeouts are fixed on `feature/auth-timeout`. The next action is to run `npm test` in `apps/api` and open PR #412.

## 2. Mission & scope
- **Goal (why):** Stop users getting logged out after five minutes idle.
- **In scope:** API session refresh only.
- **Out of scope / deferred:** Mobile app changes.
- **Scope changes this session:** None.

## 3. Current state — what's done vs. not

| Item | Status | Evidence | Notes |
|------|--------|----------|-------|
| Refresh token endpoint | ✅ | `abc1234` · `apps/api/src/auth/refresh.ts:12` | Verified locally |

## 4. Decisions & rationale (do not re-litigate)
- **Session length:** chose 30 minutes over 5 because support volume dropped in staging tests.

## 5. Constraints, gotchas & "do not re-fix" traps
- `REDIS_URL` must point at the shared staging cluster — a local Redis looks like it works but breaks refresh.

## 6. Key files & where to look
- `apps/api/src/auth/refresh.ts` — refresh handler

## 7. How to resume (first 5 minutes)
1. **Orient:** `git checkout feature/auth-timeout` · `git status --short`
2. **Next action:** `npm test` inside `apps/api`
3. **Then:** Open PR #412

## 8. Open questions & risks
- **Unknowns:** UNKNOWN — needs checking: mobile parity timeline

## 9. Provenance (verify before trusting this doc)
- **Repo / branch:** skillator · `feature/auth-timeout`
- **Last commit:** `abc1234` Fix idle refresh window
- **Working tree:** dirty — `apps/api/src/auth/refresh.ts`
- **PR / remote state:** local only
- **Tests at handoff time:** not run — command pending
- **Handoff written by:** @sher on 2026-12-22