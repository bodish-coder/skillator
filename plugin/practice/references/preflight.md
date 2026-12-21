# Conflict pre-flight scan

Part of the task loop (`practice/task-loop.md`). Run once per design, after
PRACTICE.md §3 self-review and before you dispatch Task 1.

Scan the design for conflicts. Write what you checked as you check it:

- tasks that contradict each other or the design's `CONSTRAINTS:` block
- anything the design mandates that the review rubric would treat as a defect
  (a test that asserts nothing, verbatim duplication of a logic block)

The output is a **table**, not a verdict. One row for every pair of tasks that
share a file or an interface: the two tasks, what one produces against what the
other consumes, and what you found. One row for every task: whether its own text
agrees with itself — the tests it specifies against the code it specifies, the
files it creates against the files it later touches. "The scan is clean" without
those rows is not a scan you ran.

Write the table to the ledger beside the design file. Rule on everything you
find before execution begins — each finding against the plan text that
mandates it — and record each ruling in the ledger. If the scan is clean,
proceed without comment. Rule on each conflict the table surfaces; the design
is the binding authority; record the ruling beside its row, then dispatch Task
1. The per-task review loop remains the net for conflicts that only emerge from
implementation.

Merged from obra/superpowers `subagent-driven-development` v7.1 (MIT). See
[`../UPSTREAM.md`](../UPSTREAM.md).