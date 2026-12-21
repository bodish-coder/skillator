# ARIA snapshot with clickable refs

Pattern ported from **SawyerHood/dev-browser** (re-expressed on the disposable runtime;
no third-party install).

The runtime exposes:

- `session.ariaSnapshot()` — YAML-like lines with `[ref=eN]` on interactive controls.
- `session.clickRef('e2')` — click the element tagged in the last snapshot.

Use on **owned loopback fixtures** only (`runtime/README.md`). Flow:

```js
const session = await runtime.open()
await session.goto(origin)
const tree = await session.ariaSnapshot()
// tree lists refs; pick one
await session.clickRef('e2')
```

Implementation: `runtime/aria-refs.mjs` (tags `data-bqa-ref` on interactive nodes for the
session lifetime). For named long-lived sessions against a dev server, prefer one session per
scenario and close after the script — the runtime TTL still applies.