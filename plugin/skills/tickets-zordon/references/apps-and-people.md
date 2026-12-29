## Apps and people

A ticket can say which apps it touches, who must decide it, who implements it
and who built it — trailing tags on its one line, in this order, before the
session tag:

```
- [ ] F12 — Bulk delete [app: web, api] [decide: @vidul] [owner: @asha] [by: @vidul, @asha] (@cc-k7q2:asha:direct)
```

Every tag is optional and lines without them stay valid; never add an empty one.

- **People** are `@handles` from `.skillator/team.md`, one per line:
  `- @vidul: vidul@ikran.in, other@x.com`. No team file = no people: no
  `decide`/`owner`/`by` tags, no assigning, nothing about people in a list.
- **Apps** are the workspace folders: `apps/*`, `packages/*`, `services/*`, and
  the package manager's workspaces (`package.json` `"workspaces"`,
  `pnpm-workspace.yaml`). For teams with different app boundaries, put `repo/relative/prefix=App Name`
  rules in `.skillator/apps.map`. Prefixes are case-sensitive, and `/` is the path separator.
  The longest matching prefix wins. For duplicate prefixes, the first rule wins.
  Paths without a matching rule use workspace detection. `apps` also lists names from the map.
- `decide` = the person who must make a decision on it. `owner` = the person
  who implements it. `by` = authors of commits whose subject
  names the ID as a word (`F1` never matches `F12`), mapped to handles; an email
  not in the team file shows as the email. `app` = apps those commits' files
  sit in. `tag` and `done` keep an existing `[app:]`. To change it, use `assign-app`
  or recompute it from commits with `tag --force-app`.
- `src` is one optional value for who or what raised the ticket, such as `owner`,
  `tester`, `agent`, or a tool name - or the done ticket it follows up (`[src: F12]`,
  O6: a failure after done is a new ticket, never a reopen). It follows `[app:]` when both are present.
- `[bench-tester: @handle]` - who rules a ticket in bench testing `[b]`; written by
  `ticket-meta bench`, a `.skillator/team.md` member designated a bench tester (an
  indented `  role: bench-tester` line). It follows `[tester:]`.
- `[live-tester: @handle]` - who rules a ticket in live testing `[^]`; written by
  `ticket-meta live`, a `.skillator/team.md` member designated a live tester (an
  indented `  role: live-tester` line under the member). It follows `[bench-tester:]`.
- `priority` is P1 through P5, highest first. Use `queue-jarvis` to preview bulk
  changes. Its filters also read optional `severity`, `release`, and `depends-on`
  tags. Put comma-separated ticket IDs in `[depends-on:]`.
- **Severity and priority rules (F203, F217)** live in `.skillator/priority-rules.md`. When
  the owner states in plain words what makes a ticket critical, high, medium or low in this
  repo ("anything losing data is critical", "payments bugs are high"), write it as a
  severity rule with queue-jarvis `rules add severity <level> <conditions>` (its SKILL.md has
  the grammar, `words=` included) and report the line as written; priority rules the same
  way with `rules add P1 ...`. They then run on their own (queue-jarvis `auto`): at logging
  (below), before a run picks (`/gauntlet-plan`, `/pending-sentinel`) and when a ticket
  returns to pending (`unblock`, `status <ID> pending` run `auto pending <ID>` themselves)
  and when it starts (`start` runs `auto start <ID>`, F221).
  A hand-set priority is never overwritten: each `ASK <ID> <from> -> <to> rule <N>` line is
  a question for the owner - keep it, or take the rule (`queue.mjs preview`/`apply`).
  F247: a git pre-commit hook (`ticket-meta hook install|uninstall|status`) runs `auto log` on
  every row a commit adds without a `[priority:]`, whoever wrote it, and re-stages `TICKETS.md`;
  it never blocks a commit. `ticket-meta hook status` says whether it is installed;
  `SKILLATOR_PRIORITY_HOOK=off` skips it.

`scripts/ticket-meta.sh` beside this file does all of it (Windows:
`ticket-meta.ps1`, same arguments) and edits only the one line, every other byte
kept, in the main checkout's `TICKETS.md`:

```sh
sh <skills>/tickets-zordon/scripts/ticket-meta.sh apps            # app names
sh <skills>/tickets-zordon/scripts/ticket-meta.sh app-of <path>.. # app of a path
sh <skills>/tickets-zordon/scripts/ticket-meta.sh by F12          # who built it
sh <skills>/tickets-zordon/scripts/ticket-meta.sh apps-of F12     # apps it touched
sh <skills>/tickets-zordon/scripts/ticket-meta.sh assign F12 @asha   # implements it
sh <skills>/tickets-zordon/scripts/ticket-meta.sh decide F12 @asha   # must decide it
sh <skills>/tickets-zordon/scripts/ticket-meta.sh decided F12        # decision made
sh <skills>/tickets-zordon/scripts/ticket-meta.sh coded F12                          # [~] -> [c] coded: landed, verify-shifu next
sh <skills>/tickets-zordon/scripts/ticket-meta.sh verify F12 pass unit tests green   # [c] -> [%] + [verified: PASS <date>]; fail -> [~]; owner -> [%]
sh <skills>/tickets-zordon/scripts/ticket-meta.sh testing F12 dev team run           # on [%]: the dev-team test it waits on
sh <skills>/tickets-zordon/scripts/ticket-meta.sh migrate-verified                   # F218, once: legacy [v] rows -> [%] + their [verified:] tag
sh <skills>/tickets-zordon/scripts/ticket-meta.sh bench F12 @ben      # [%] -> [b] bench testing, [bench-tester: @ben]
sh <skills>/tickets-zordon/scripts/ticket-meta.sh tested F12 pass --no-live system-test   # [%] or [b] -> [x], says why no live test (or: not-possible); fail -> [~]
sh <skills>/tickets-zordon/scripts/ticket-meta.sh live F12 @asha     # [b] -> [^] live testing, [live-tester: @asha]; [%] is refused
sh <skills>/tickets-zordon/scripts/ticket-meta.sh tested F12 pass    # the live tester's word: [^] -> [x]; fail -> [~]
sh <skills>/tickets-zordon/scripts/ticket-meta.sh done F12 --no-live system-test abc1234  # [%] or [b] -> [x] + tag, ` **Done <date>: ..**`; from [^]: done F12 abc1234
sh <skills>/tickets-zordon/scripts/ticket-meta.sh flow               # the allowed moves: key TAB [from] TAB [to]
sh <skills>/tickets-zordon/scripts/ticket-meta.sh block F12 S3 creds from ops     # [!] ` (blocked: ..)`
sh <skills>/tickets-zordon/scripts/ticket-meta.sh defer F12 after the parser rewrite  # [>] ` (deferred: ..)`
sh <skills>/tickets-zordon/scripts/ticket-meta.sh tag F12         # fill missing app, refresh by
sh <skills>/tickets-zordon/scripts/ticket-meta.sh tag --force-app F12 # refresh app from commits
sh <skills>/tickets-zordon/scripts/ticket-meta.sh src F12 tester     # set [src: tester]
sh <skills>/tickets-zordon/scripts/ticket-meta.sh whoami          # F80: my @handle; F109: + session: @<sid>  mode:
sh <skills>/tickets-zordon/scripts/ticket-meta.sh iam @asha       # F92: this session's owner
sh <skills>/tickets-zordon/scripts/ticket-meta.sh stamp F12       # F109: the (@sid:owner:mode) tag only
sh <skills>/tickets-zordon/scripts/ticket-meta.sh session         # F109: <sid> <mode>
sh <skills>/tickets-zordon/scripts/ticket-meta.sh pick F12 F14    # F80: pick / skip <ID> <owner>
sh <skills>/tickets-zordon/scripts/ticket-meta.sh pick --priority p1 --owner sher   # F212: @sher's open P1 tickets, picked on the named owner's permission
sh <skills>/tickets-zordon/scripts/ticket-meta.sh claim F12       # F80: [owner: <me>], box kept
sh <skills>/tickets-zordon/scripts/ticket-meta.sh team lead @asha # F80: set / hand over the lead
sh <skills>/tickets-zordon/scripts/ticket-meta.sh reconcile       # F81: read-only, `ID [now] -> [proposed]  reason`
sh <skills>/tickets-zordon/scripts/ticket-meta.sh unblock F12     # F81: [!] -> [ ], the blocked note dropped
sh <skills>/tickets-zordon/scripts/ticket-meta.sh start F12       # F81: [ ] -> [~]; F106: claims an unowned ticket to me, says when another owns it; F221: then `auto start F12`
```

`node scripts/backfill-tags.mjs [--tester <app>=@h]... [--apply]` (F280) fills missing app/owner/tester/priority on open tickets from evidence; dry-run by default.

The team file is kept with `ticket-meta team add @h "Name" email[,email]`,
`team remove @h` and `team list`. A member line is `- @handle: a@x, b@y`, with an
optional indented `  name: Full Name` line directly under it, and (F207) an optional
indented `  role: live-tester` line beside it, either order (several roles
comma-separated; only `live-tester` has meaning: who `ticket-meta live` may name).
`team remove` warns,
and still removes, when open tickets still name the handle.

**Roles, me, claims (F80).** The format, in full:

```
# Team
lead: @vidul

- @vidul: vidul@ikran.in
  name: Vidul
- @asha: asha@x.com
  role: live-tester
```

- **One lead**: the one `lead: @handle` line under `# Team` (a team file without
  it is valid: no lead). Everyone else listed is a member. `team lead @h` sets it
  when there is none, or hands it over when *me* is the lead; `team lead -` clears
  it (the lead only). `team remove` of the lead is refused until it is handed over.
  `team list` marks ` [lead]` and ` (you)`.
- **Me**: `ticket-meta whoami` reads, in order, this session's owner (F92:
  `ticket-meta iam @handle`, asked at session start by grayskull-power's arm,
  kept in git-ignored `.skillator/sessions/<sid>.owner` - line 1 the handle,
  line 2 `session: <id>`, a file naming another session ignored; the sid from
  `SKILLATOR_SESSION`, else Claude Code's session id → `cc-<4-char code>`), then
  `SKILLATOR_ME=@handle`, then this repo's git `user.email` through the team
  emails. A handle not on the team is refused. No match → `not on the team: add
  <email> to .skillator/team.md`.
- **Claims**: planning or dispatching a ticket (relay-morpheus `chain plan` /
  `chain dispatch`, `/pending-sentinel`, `/gauntlet-plan`) runs
  `ticket-meta claim <ID>...` — `[owner: <me>]`, the box kept. A ticket already
  owned by someone else is reassigned (`assign` or `claim`) only by that owner or
  the lead; anyone else is refused, the refusal naming both. Not on the team →
  claims are refused (`add <email> to team.md`).
- **Picking**: `ticket-meta pick [IDs]` prints `you: <me>` then `pick <ID>`
  (unassigned, or mine), `skip <ID> <owner>`, `skip <ID> coded` or `skip <ID> live` per ticket (no IDs: every `[ ]`
  `[~]` `[!]` ticket). Runs take only the picked; a skipped one is listed as
  skipped with its owner, never run. Not on the team → only unassigned tickets.
  No team file → every ticket is picked and nothing is claimed, as before.
  F212: `--priority <P1|P1,P2|p1-p3>` keeps the tickets of exactly those priorities - the `[priority: Pn]` tag, else the first `. Pn;` `. Pn,` `. Pn.` on the line; an unranked ticket matches none. `--owner <@handle>` keeps that owner's tickets and is the permission to take them: `pick <ID> owner <@handle>`; owners not named are still skipped. Both repeat. With IDs given, a ticket a filter drops prints `skip <ID> <Pn|unranked>` or `skip <ID> <owner|unowned>`. `SKILLATOR_PICK_OWNERS=@a,@b` is that permission with no filter - a run that named owners sets it on its `chain next` and `chain dispatch` calls.
- These checks are a **team convention, not security**: git's email is self-set
  and anyone can edit `team.md` or `TICKETS.md` by hand. They stop honest
  mistakes - two people running one ticket - not a determined teammate.

**An assignment keeps the box, and reopens only a cancelled ticket** (F216, O6):

- **"assign F12 to @asha"**, "assign it to asha" → `assign`: sets or replaces
  `[owner: ..]`; the box stays, except a cancelled `[-]` ticket, which reopens
  to `[ ]`. A done `[x]` ticket is refused (owner ruling O6): a failure after
  done (a beta test, a bug found later) is logged as a **new** ticket naming the
  old one with `[src: <old ID>]` (`ticket-meta src <new ID> <old ID>`).
- **"assign it for a decision to @asha"**, "Asha decides F12" → `decide`: sets or
  replaces `[decide: ..]` and the box becomes `[?]`, from `[ ]` or `[~]` only;
  from `[~]` it writes `[decide-from: ~]`.
- **"decided"**, "Asha decided F12" → `decided`: `[?]` back to where it was -
  `[~]` when the line has `[decide-from: ~]`, else `[ ]` - and the `[decide: ..]`
  and `[decide-from: ..]` tags cleared, so it leaves the decider's "Mine to decide" (which
  lists only `[?]` tickets). It refuses a ticket that is not `[?]`.
- The same handle again for the same kind, with the same owner (assign)
  or the box already `[?]` (decide), changes nothing and says `no change`; any other box still
  moves.
- Moving a `[~]` ticket keeps its trailing session tag `(@cc-…)` or `(@cc-…:…:…)` beside the new
  `[owner:]`/`[decide:]` — which session works it and who owns it are different
  facts — and warns which session was working it; tell that session its box
  moved. A relay lease is per stage and is released when that stage lands or fails.
- Both refuse a handle not in the team file — say so, and offer to add the
  person there; never invent one.
- `assign` of a ticket someone else owns is refused unless *me* is that owner
  or the lead (F80, above) — say who may, never edit the line by hand around it.
- **`tag <ID>`** when a ticket is closed (`[x]`), and when commits naming it land
  (a merge, a pull). It recomputes `app` and `by` from the commits; with none it
  leaves a hand-set `app` alone.
- **`done`, `block`, `defer`** (F64) set `[x]`, `[!]`, `[>]` only on the moves
  `ticket-meta flow` draws (F216): `done` from `[%]` with `--no-live` (A255) or
  from `[^]`, `block` from `[ ]` or `[~]`, `defer` from `[ ]` or `[~]` (owner ruling O2); `unblock` takes
  `[!]` back to `[ ]`. Any other box is refused (a done `[x]` stays done - a
  failure after it is a new ticket with `[src: <old ID>]`). `block`/`defer` replace an earlier `(blocked: ..)` or
  `(deferred: ..)` note — the line says only the current wait — and the same
  text again on the same box says `no change`. Tags, other notes and the session
  tag stay; leaving `[~]` warns like `assign`.
- Every edit prints the edited line — that is the read-back. All write under
  `TICKETS.md.lock`, the lock relay-morpheus's `board` flip takes, and refuse
  after 30 s rather than break someone else's. A write that lost the lock,
  or finds the board changed since it read it, says `nothing was written, run it again`.
- Tags go before the trailing `(..)` groups and before a bare `Plan: S<n>`, so
  `check-tickets.sh` still sees that pointer.
