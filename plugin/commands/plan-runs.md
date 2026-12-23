---
description: Plan staged relay-morpheus runs over the named tickets (or the open board) for the ops board's Runs tab
argument-hint: "[ticket ids, e.g. F46 F47 F48]"
---

Load `skillator:relay-morpheus` and plan staged runs (its `references/chain.md`).

Tickets: $ARGUMENTS

No tickets named: plan over every open ticket on `TICKETS.md`. For the plan run
`relay-morpheus init --owner <your team handle>` once, then one `chain plan` per
coding stage with its `--tickets`, `--files` and `--after` (stages that share a file are
ordered, never parallel). Park decisions for the owner instead of guessing them.
Plan one Test stage per run with `--after` listing every coding stage,
before the final verify/review/bump/push stage. Follow chain.md Step 3.
Dispatch nothing: this command plans, it does not start the run. Stages run one
after another. The plan ends with one verify-shifu process over the tickets
that land Coded, once, after Test (F264). End with the run id,
`relay-morpheus.sh <id> report`, and: "open the Runs tab (/ops runs) to start it".
