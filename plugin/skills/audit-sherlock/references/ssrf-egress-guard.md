# SSRF and egress guard (shared probe)

Re-expressed from obscura-ssrf ideas (Apache-2.0, pattern only — not a dependency).
**F304:** listener bind + token rules live in [listener-bind-guard.md](listener-bind-guard.md)
(shared obscura patterns; no duplicate probe text here).

## When to run

Any component that fetches a URL from an operator or end user: webhooks, link previews,
importers, image proxies, OAuth callbacks, server-side `fetch`/`curl` with user input.

## Default deny

Block requests whose resolved address is:

- Loopback (`127.0.0.0/8`, `::1`)
- Private RFC1918 (`10/8`, `172.16/12`, `192.168/16`)
- Link-local (`169.254.0.0/16`, including cloud metadata `169.254.169.254`)
- Unique local IPv6 (`fc00::/7`)

Deny by **resolved** IP at connection time, not only when the URL string looks public
(DNS rebinding). Re-check after each redirect (cap redirects).

## Explicit opt-in

A config flag must name the escape hatch (for example `allowPrivateNetwork`,
`ALLOW_PRIVATE_FETCH`). Default off. Document who may set it and in which environments.

## Evidence in the repo

| Look for | Grep recipe (repo root) |
|---|---|
| Server fetch of URL variables | `rg -n 'fetch\s*\(|axios\.(get\|post)|request\s*\(|urllib\.(request\|urlopen)|HttpClient|got\s*\(' --glob '!node_modules' --glob '!.git'` |
| User-controlled URL params | `rg -n '(webhook|callback|preview|proxy|import).*url|url.*(query\|param\|body)' -i` |
| Missing guard mentions | compare hits above to `allowPrivate|ssrf|privateNetwork|egress` in the same module |

## Finding template

```
dimension: boundaries (SSRF/egress)
file: <path>:<line>
claim: User-supplied URL reaches <client> without private-network deny and redirect re-check.
expected: Resolve host; reject private/link-local/metadata ranges unless <named flag> is on.
evidence: <quote the call site; note absent guard or wrong literal-IP-only check>
severity: high when reachable from untrusted input; medium when operator-only misconfig risk
ticket: <existing ID or propose new>
```

## Cross-links

- Whole-app audit dimension: `boundaries` in [phase-1-dispatch-the-investigators.md](phase-1-dispatch-the-investigators.md)
- Pre-commit SSRF line: `code-vader` SKILL.md → this file for whole-app depth