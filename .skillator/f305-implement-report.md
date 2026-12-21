# F305 implement report (RUN-0057 stage 425)

## Commit

- **message:** F305: engineering skill ports into existing [cu-pend21]

## Deliverables

| Port | Landing |
|---|---|
| webapp-testing `with_server` | `live-friday` → `scripts/with-server.mjs` + `.sh`/`.ps1`, `references/with-server.md` |
| doc-coauthoring reader test | `handoff-cortana` + `spec-watson` → `references/cold-reader.md`, SKILL hooks; reuses F303 `practice/scripts/cold-reader.mjs` |
| dev-browser ARIA refs | `plugin/mods/browser-qa` → `runtime/aria-refs.mjs`, `ariaSnapshot`/`clickRef`, `references/aria-refs.md` |
| mcp-builder eval harness | `build-jarvis` → `references/mcp-server.md`, `evals/mcp-server-qa.json`, `scripts/mcp-eval.mjs` |
| repomix + Skill_Seekers index | `skill-prometheus` → `references/reference-index.md`, `scripts/reference-index.mjs` |

## Verification

```text
node plugin/skills/live-friday/scripts/with-server.mjs selftest
node plugin/skills/build-jarvis/scripts/mcp-eval.mjs selftest
node plugin/skills/skill-prometheus/scripts/reference-index.mjs selftest
node --test plugin/skills/handoff-cortana/tests/cold-reader.test.mjs
node --test plugin/skills/spec-watson/tests/cold-reader.test.mjs
cd plugin/mods/browser-qa/runtime && npm test   # 7/7 incl. ariaSnapshot
```

## Left (out of MVP scope)

- Full `with-server` integration test spawning a real dev server subprocess
- Live cold-reader subagent dispatch (deterministic gate only)
- SQLite cited search / Skill_Seekers port (`absorb-rogue` owns upstream pack)
- Live MCP eval with model graders (`mcp-eval` stub only)
- F256 remote-browser sessions (explicitly out of scope for this ticket)