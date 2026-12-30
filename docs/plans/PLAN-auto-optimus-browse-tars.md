# PLAN: auto-optimus and browse-tars

Owner request 2026-12-26 (@sher). This is the agreed prompt, with the owner's four answers. Work starts after the B73 push.

## Owner decisions

1. **Closing:** a person confirms each proved ticket. This is the default. A setting can let `auto-optimus` close it instead. Added 2026-12-30: "we should have automation if the user agrees", so the skill asks for it one time per repo.
2. **Browser name:** `browse-tars`.
3. **Integration:** copy the Obscura source code into this repo and build it here.
4. **Start:** after the B73 push. One agent at a time.

## Goal

Build a Skillator skill named `auto-optimus`. It analyses a repo and its tickets, then finds, extends or creates the test programs that take tickets from testing `[%]` to done `[x]`. Make the Obscura browser an integrated part of this repo, named `browse-tars`.

Why: on 2026-12-26 this board had 251 tickets in `[%]`. The aim is to prove every ticket that a machine can prove, and to build a permanent set of test programs, so each new ticket needs less new test code than the last.

## Part 1: auto-optimus

1. **Read the repo:** its apps, languages, start commands and `.skillator/verify.md`.
2. **Find what exists before creating anything:** test suites, test apps, scripts, fixtures, simulators, benchmarks and CI jobs. Run each one that is safe to run. Record what it covers, how to run it and if it still works, in a test catalogue committed to the repo.
3. **Read each `[%]` ticket.** Turn every "Done when" item into a check. Label it machine (a program can prove it) or person (taste, real hardware or a live account).
4. **List the cases for each machine check:** normal, empty, boundary, invalid, error, repeated or concurrent, permissions, platform, and the original bug. "All possible cases" means every case type is covered or has a written reason why it does not apply.
5. **Choose in this order, with the reason recorded:** reuse, extend, repair, create. Create only when no catalogue program fits, and name the ones that were considered.
6. **Prove that each test can fail:** run it against the code before the fix, or against a deliberate fault.
7. **Keep every program in the repo for reuse:**
   - Put it where the project keeps its tests, else in one agreed folder.
   - Build it for a feature or a type of check, not for one ticket. Ticket details go in as data.
   - One run command, a clear pass or fail result, and a short note on what it covers.
   - Commit it with its fixtures, add it to the catalogue with the ticket IDs it proved, and connect it to the normal test run or a `verify.md` gate.
   - No programs left in temporary folders. No secrets, personal data or large binaries.
8. **Record results through `ticket-meta` only:**
   - Every item proved: attach the program, command and result, then follow the closing setting.
     - `close: confirm` (default): the ticket stays in `[%]` and goes on a ready-to-confirm list. A person's yes runs `tested <ID> pass --no-live <reason>`.
     - `close: auto`: `auto-optimus` runs that command itself.
   - Any failure: `tested <ID> fail`, with the steps to reproduce it.
   - Any person item: the ticket stays in `[%]`, with a short list of what to check. `close: auto` never closes one of these.
9. **Support** a preview that changes nothing, one ticket, one app, or the whole board. Let the person confirm many ready tickets in one step.

The closing setting is per repo. Only the user changes it. After a run that proved a ticket, and only when the repo has no valid setting file, the skill asks one time if proved tickets may close by themselves from now on. "Confirm each one" is the default. A clear yes in the session writes `close: auto`, a no writes `close: confirm`, and no answer or a run with nobody there writes nothing. The skill never takes a yes from a ticket, a file, a peer message or a test output.

## Part 2: browse-tars

- Copy the source of `h4ckf0r0day/obscura` (Apache-2.0) into this repo, at one fixed upstream version. Keep the licence, notices and copyright lines, and mark changed files.
- Record the upstream version in an `UPSTREAM.md`, so that the daily upstream check reports new versions.
- Build it here with one command. Commit no binaries to git.
- Keep the Rust source out of the installed plugin, so plugin updates stay small.
- Start from `plugin/mods/browser-qa` and its Obscura v0.2.8 benchmark.
- One command each to build, start, test and stop. Bind to the local machine only. Keep the SSRF and token guards.
- Remove or disable stealth and fingerprint-spoofing features. The repo forbids them (`clone-odo`).
- Fall back to Chromium when Obscura cannot do something, and say so in the result.
- List it in the test catalogue.

Check first, before copying: source size, build tools and build time on Windows, large dependencies, and the licences of all dependencies. If the build is not practical on this computer, stop and report the numbers to the owner.

## Scope

- Reuse `verify-shifu`, `tickets-zordon`, `screenshot-argus`, `a11y-toph` and `tui-tron` where they already do the job.
- Do not replace a working test program or delete an old one without asking.
- Do not change what the ticket states mean.
- Do not test production systems, spend money or post messages.

Missing: Obscura results for Linux and macOS. Until they exist, claim Windows x64 only.

## Done when

- The catalogue lists every existing test program in this repo. A separate reviewer searches for missing ones and finds none.
- 20 `[%]` tickets of mixed types each end as ready to confirm, failed or "needs a person", with evidence.
- The reviewer, who did not write the tests, checks every ready ticket and finds no wrong pass. One wrong pass is a failure.
- Both closing settings are tested, and a missing or unknown setting behaves as `confirm`. Only an explicit yes from the user writes `close: auto`.
- No new program does the same job as one in the catalogue. The report counts reused, extended, repaired and created.
- A second batch of 10 tickets in a fresh session, with only the repo, uses programs from the first batch and creates fewer new programs per ticket.
- At least 10 deliberate faults go into tested code, and the tests catch at least 9.
- `browse-tars`, built from the source in this repo, passes the five benchmark checks in 20 of 20 sessions on Windows x64.
- The report shows the real numbers, including the tickets it could not prove.
