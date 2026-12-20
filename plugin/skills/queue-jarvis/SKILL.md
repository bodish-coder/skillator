---
name: queue-jarvis
description: Rank the work queue or prioritize matching tickets in bulk by app, source, owner, type, status, severity, release, or dependency.
argument-hint: "[list filters | preview P1–P5 filters]"
---

# Queue Jarvis

## /assign-zordon

Run `node "<this skill directory>/scripts/queue.mjs" assign`. Add `--preview`
to list changes without writing. This command applies existing rulings directly.
It skips deferred, cancelled and completed tickets. It keeps existing values.
If the command reports a gap, ask the named team lead in the conversation.
Only record rules the lead has supplied. Never infer a default from the driver.

The lead can add lines like these to `.skillator/assignment-rules.md`.
Replace each example handle with a member of `.skillator/team.md`.

```md
- owner @alice: app=web type=bug
- tester @bob: owner=@alice
- tester @carol: *
```

The first matching rule for each field wins. Put specific rules first.
Use `*` only for an explicit fallback. Use the priority rule selectors below.
The command selects the owner first. Tester and priority rules can use that owner.
Use `.skillator/priority-rules.md` for ranks, for example `- P2: type=bug`.
The highest matching priority wins. Critical severity requires P1.
Rerun the command after the lead adds rules. Report any fields still missing.

## Queue commands

Run `node "<this skill directory>/scripts/queue.mjs"` from the user's repository. Use the script to resolve and update the main checkout's `TICKETS.md`.

- `list [filters...]` shows what to work on next. P1 is highest, then P2 through P5, then tickets without a priority. Ties follow board order. With no arguments, use `list`.
- `preview <P1|P2|P3|P4|P5> <filter>...` shows all matching IDs and their current and proposed priorities. Do this first for any assignment, including for plain-language requests.
- After the user explicitly approves that preview, run `apply <preview-token> <priority> <same filters...>`. If the board has changed, show a fresh preview and ask again. Report the changes and keep them local unless the user separately requests a commit.
- `auto-preview [filters...]` proposes priorities for matching open tickets without a priority tag. Explicit severity maps critical, high, medium, low, and trivial to P1 through P5 respectively. With no recognized severity, tickets tagged `[verified: PASS ..]` get P5, bugs get P2, features and other in-progress tickets get P3, and remaining tickets get P4. After approval, run `auto-apply <preview-token> <same filters...>`.

Combine exact, case-insensitive `field=value` filters with AND. Quote a filter if its value contains spaces. The default is open tickets. Use `status=` to select a different status explicitly.

| Filter | Example |
|---|---|
| `id` | `id=F42` targets one ticket in any status |
| `app`, `src`, `owner` | `app=installer src=tester owner=@sher` |
| `type` | `type=bug`, `type=feature`, `type=agent-found` |
| `status` | `status=pending`, `status=in-progress`, `status=testing`, `status=blocked`, `status=decide`, `status=deferred`, `status=done`, `status=cancelled` |
| `severity`, `release` | `severity=critical release=next` read explicit `[severity:]` and `[release:]` tags |
| `depends-on` | `depends-on=F42` matches tickets with F42 in their `[depends-on:]` tag |

Example: `preview P1 app=installer src=tester type=bug`. The dependency filter matches tickets explicitly tagged as depending on the supplied ticket.

## Priority rules

Standing rules live in `<root>/.skillator/priority-rules.md`, one per line: `- P1: type=bug app=a,b,c`. Conditions in a rule are AND-ed, a comma means any of, rules are OR-ed, and a ticket matching several levels gets the highest. Rules match open tickets unless the rule names a `status`. Lines starting with `#` are comments. A ticket tag holding commas (`[release: 1.0, 1.1]`) matches a rule value equal to any of its parts.

The root is the main checkout by default, or the current worktree when `--current-worktree` is the first argument (`queue.mjs --current-worktree rules list`). The ops board Priorities tab always passes `--current-worktree`, so it edits the file of the checkout it displays; in a linked worktree, pass `--current-worktree` on every `rules` command too, to edit the same file the board shows.

- `rules list` shows the numbered rules, any invalid line, and the revision. Always pass that revision as `--rev <revision>` to `rules edit` and `rules remove`, so a change made meanwhile (by the board or by hand) is refused instead of overwritten.
- `rules add <P1–P5> <field=value[,value...]>...`, `rules edit <n> <P1–P5> <conditions...> --rev <revision>` and `rules remove <n> --rev <revision>` change one rule. For a plain-language request ("make bugs in apps a, b and c P1", "drop the severity rule"), run `rules list`, then the matching command, and report the rule as written. Editing the file by hand is equally valid; run `rules list` afterwards to check for invalid lines.
- `rules preview` shows every ticket the rules would change as `from -> to` with the rule number; it overrides an existing priority on a matching ticket. After the user explicitly approves that preview, run `rules apply <preview-token>`. If the board or the rules changed, show a fresh preview and ask again.
- The rule-set marker: `rules apply` writes `[priority-rule: N]` right after each `[priority: Pn]` it sets, N the winning rule's number at apply time. A priority with no marker counts as hand-set: `apply` (by hand) removes the marker, and `auto-apply` writes none. When the rules would lower a hand-set priority, `rules preview` adds one line, `Warning: 1 ticket goes down from a priority set by hand: F150 P1 -> P4 (rule 6).` - show it to the user before asking to apply. The ops board shows the marker as a `rule:N` chip on the ticket's row. `rules remove` and `rules edit` do not touch `TICKETS.md`, so N can go stale (name another rule, or none) until an apply changes that ticket's priority; only the marker's presence decides rule-set versus hand-set.

## Severity rules (F217)

The same file holds the repo's severity rules, one per line: `- severity critical: app=payments type=bug`. Levels are `critical`, `high`, `medium`, `low`; conditions are the priority rules' grammar plus `words=data loss,crash` (any of those words in the ticket's row text, any case). When the owner says in plain words what makes a ticket critical (or high, ...) in this repo, run `rules list`, then `rules add severity <level> <conditions...>` (`rules add severity critical "words=data loss,crash"`), and report the rule as written. `rules list` shows them as `S1  severity ...` under an `M severity rule(s).` line after the numbered priority rules (`rules edit` refuses them); change or drop one by editing the file (then `rules list` to check). `rules preview` and `rules apply` ignore them.

## Automatic prioritisation (F217)

`auto <log|pick|pending|start> [IDs...]` applies the rules with no preview - the owner ruled these moments automatic. `log`, `pending` and `start` take the ticket IDs; `pick` takes IDs or, with none, every `[ ]`, `[~]` and `[!]` ticket. It:

1. sets `[severity:]` from the severity rules where a ticket has none (the highest level wins; a written severity is never changed);
2. applies the priority rules; a critical severity keeps the ticket at P1 on every trigger (marker `[priority-rule: critical]`; the rules never lower it, and `rules preview`/`apply` keep the same floor);
3. F221: `log`, `pending` and `start` give a ticket still unranked P3 (marker `[priority-rule: default]`) - every ticket gets a priority; `pick` never does (it keeps printing `UNRANKED`), nor do `rules preview`/`apply`;
4. raises a `[depends-on:]` blocker to at least the highest priority of the open tickets it blocks (marker `[priority-rule: depends-on]`).

A ticket with no priority or a rule-set one (marker `N`, `critical`, `depends-on` or `default`; an empty or garbled marker is hand-set) takes the result. A hand-set priority (no marker) is never written: the change is printed for the owner to answer - keep it, or take the rule (with `preview`/`apply`).

Output lines, stable and parseable, nothing when nothing changes:

| Line | Means |
|---|---|
| `SEVERITY <ID> <level>` | severity written from a severity rule |
| `PRIORITY <ID> <from\|unranked> -> <to> rule <N\|critical\|depends-on\|default>` | priority written |
| `ASK <ID> <from> -> <to> rule <N\|critical\|depends-on>` | a hand-set priority the rules would change - not written; ask the owner |
| `KEPT <ID> <from> critical, hand-set` | `pick` only: a critical ticket hand-set below P1 - kept, not asked again (`log` and `pending` print it as `ASK`) |
| `ORDER <ID> <Pn\|unranked>` | `pick` only: the pick order - priority, then board order; unranked last |
| `UNRANKED <ID>` | `pick` only: a ticket with no priority - ask the owner in the end batch |

Who calls it: tickets-zordon after logging (`auto log <ID>`); ticket-meta `unblock` and `status <ID> pending` (`auto pending <ID>`, its lines after the row); ticket-meta `start` (`auto start <ID>`, the same way); `/gauntlet-plan` and `/pending-sentinel` before choosing (`auto pick`). A fail (`tested fail`, `verify fail`) never calls it: the ticket keeps its priority.

`aging` lists the open P3-P5 tickets whose first `YYYY-MM-DD` on the row is over 30 days old: `AGING <ID> <Pn> <date> <days>d`. Read-only - tickets-zordon's board review shows them; nothing is ever bumped automatically.
