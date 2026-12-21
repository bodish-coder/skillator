# Mode dial

Set `mode` in `state.md` at pre-flight. The dial trades depth for time.

| Mode | Recency (days) | Target claims | Min evidence per claim | Anchor quotes | Max validation cycles | Follow-up |
|------|----------------|---------------|------------------------|---------------|----------------------|-----------|
| **quick** | 90 | 3–5 | 1 | optional | 1 | skip unless blocker |
| **standard** | 365 | 5–12 | 1 | required for **verified** | 2 | one gap pass |
| **deep** | 1825 | 8–20 | 2 | required for **supported** and above | 3 | until gaps logged or cycles exhausted |

**Validation cycle** = full pass: adjust claims → run `claim-support-check.mjs` → fix.

When the user did not pick a mode, use **standard**.