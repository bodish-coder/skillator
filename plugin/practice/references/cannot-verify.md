# "Cannot verify from diff" items

Part of the task loop. The task reviewer may report `⚠️ Cannot verify from diff`
items — requirements that live in unchanged code or span tasks. These do not
block the rest of the review, but **you** must resolve each one before marking
the task complete: you hold the design and cross-task context the reviewer
lacks. If you confirm an item is a real gap, treat it as a failed spec review —
it enters the fix loop with the other findings.

Merged from obra/superpowers `subagent-driven-development` v7.1 (MIT). See
[`../UPSTREAM.md`](../UPSTREAM.md).