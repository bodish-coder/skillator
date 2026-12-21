## Guarded individual status (F116)

`ticket-meta.sh status <ID> <pending|blocked|deferred> <expected-row> [reason]`
(the `.ps1` twin takes the same positional arguments). Pass the exact displayed
`[box] ID - title ...` row token, preserving its dash, metadata and trailing spaces,
as one argv value. Pending accepts only Blocked/Deferred and no reason; the two
wait states require exactly one nonempty, single-line reason without parentheses.
The shared lock checks freshness, the snapshot, source state and current owner/lead
before even a no-op. Unowned tickets remain unowned. Existing session claims stay;
Pending removes managed wait notes, while a wait target retains one current note.
Nested/unrecognized parentheses and unrelated metadata remain. A stale snapshot
requires rereading and explicitly choosing again. Legacy block/defer/unblock stay
unchanged; this command posts no Teams notification. F217: Pending, like `unblock`, then
runs queue-jarvis `auto pending <ID>` (Node and queue-jarvis found, else skipped) and prints
its lines after the row - ask any `ASK` line; a fail move (`tested fail`, `verify fail`)
never runs it, so the ticket keeps its priority.
