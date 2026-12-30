# Local HTTP listeners (bind + secret)

Re-expressed from obscura CDP/MCP bind rules (Apache-2.0, pattern only — not a dependency).
**F304:** enforcement lives in `scripts/listener-bind-guard.mjs`; SSRF/egress stays in
[ssrf-egress-guard.md](ssrf-egress-guard.md).

## Default

- Bind `127.0.0.1` / `localhost` / `::1` only.
- Never `0.0.0.0` or a LAN IP unless the operator explicitly opts in.

## Non-loopback opt-in

If a listener binds outside loopback, it **must** require a bearer or HMAC secret of **at
least 32 decoded bytes** before `listen()`. Hex, base64 and base64url count decoded; other text counts as UTF-8. Exit with a clear error if the secret is
missing or too short.

Implementation: `import { assertListenAllowed } from '../scripts/listener-bind-guard.mjs'`.

## In-scope listeners (skillator)

| Component | Bind today | Rule |
|---|---|---|
| `teams-uhura` `team.mjs` | `127.0.0.1` | `assertListenAllowed` + HMAC on every request |
| `remote-cerebro` attach IPC | named pipe / Unix socket | exempt (not a TCP bind to the LAN) |
| `browser-qa` `remote/service.mjs` | `127.0.0.1` | `assertListenAllowed` + bearer on every request |
| ops-board | no HTTP listener | n/a |

## Audit grep

```text
rg -n '\.listen\s*\(' --glob '*.mjs' --glob '*.ts' plugin/skills plugin/mods
```

For each hit: confirm loopback host or `assertListenAllowed` with a 32-byte secret path.

## Finding template

```
dimension: boundaries (listener bind)
file: <path>:<line>
claim: HTTP server binds <host> without loopback default or without a >=32-byte secret.
expected: 127.0.0.1 default; non-loopback only with assertListenAllowed and a strong token.
evidence: <listen call site>
severity: high when reachable from the network; medium when misconfig risk only
ticket: <existing ID or propose new>
```