# MCP server build — four phases and eval harness

Pattern ported from anthropics **mcp-builder** (procedure only; no upstream install).

Use when the feature is an MCP server agents will call in production.

| Phase | Deliver |
|---|---|
| 1 Research | Protocol surface, auth model, rate limits, error shapes; cite MCP spec sections. |
| 2 Implementation | Tools with JSON schemas, idempotent reads, bounded writes, structured errors. |
| 3 Integration test | Smoke script against a local fixture; no live secrets in CI. |
| 4 Eval harness | Ten verifiable Q/A pairs an agent can answer from tool output alone |

## Eval harness (10 Q/A)

Keep answers in `evals/mcp-server-qa.json`. Each row:

- `id` — stable name
- `question` — what an operator asks
- `mustInclude` — substrings that must appear in a correct tool transcript

Run the stub grader (no model calls):

```sh
node plugin/skills/build-jarvis/scripts/mcp-eval.mjs selftest
```

Before `ticket-meta coded`, add or extend rows when new tools ship — the harness is the
regression gate for "agents can operate this server without reading source."

Live MCP review still goes through build-jarvis Phase 3 verify; this file is the **mcp-builder**
evaluation slice only.