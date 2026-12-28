# Authenticated remote browser sessions (F256)

Self-hosted loopback service that starts one worker process with its own
Chromium for each remote session. Session-scoped bearer tokens gate CDP
discovery; a separate service token gates session create and delete.

```js
import { createRemoteBrowserService } from './service.mjs'

const service = createRemoteBrowserService({ authToken: process.env.BROWSER_QA_SERVICE_TOKEN })
await service.listen(0)
// POST /v1/sessions with Authorization: Bearer <service token>
//   optional JSON body: { "allowedOrigin": "http://127.0.0.1:3000" }
// GET /v1/sessions/:id/cdp with Authorization: Bearer <session token>
```

## What a session can reach

**Without `allowedOrigin`, which is the default, a page and its client can reach
every address that this computer can reach:** the internet, the local network,
and every service on loopback. Give the tokens only to people and programs that
may use this computer's network, and open only pages that you trust.

With `allowedOrigin`, one canonical `http://127.0.0.1[:port]` origin, the worker
starts Chromium with switches that refuse every other host, port, and IP
address, WebRTC over UDP, and the multicast DNS of WebRTC, for the pages of the
session. The client cannot change these switches. The
worker process also refuses all connections of its own, so Playwright's
`context.request`, `page.request`, and `route.fetch()` do not work in such a
session. The limit is a browser setting, not a firewall: it does not hold
against a page that takes over the browser process.

In both modes, a client that has the session's `wsEndpoint` controls the browser
fully. For example, it can open `file://` addresses, and so read files that this
user can read. On Windows that includes network shares (`file://host/share`), so
**`allowedOrigin` limits the pages, not a hostile client**. A web page cannot
open `file://` addresses. The `wsEndpoint` holds a secret path and needs no other token.

Workers launch Playwright `chromium.launchServer` with Chromium sandbox on and
the same allowlisted environment as `runtime/sandbox.mjs`. Do not expose this
service beyond loopback without an external TLS terminator and identity layer.

## What stays after a session

Nothing: each session has its own temporary folder for the browser profile and
downloads. After close, delete, expiry, or a killed worker, the service ends the
browser of that session and removes the folder (Windows and Linux; on macOS, a
browser whose worker was killed must end by itself). Close and
delete wait for that. On a loaded Windows computer an ended browser can hold its
files for a minute or more; after two minutes the service stops trying and emits
a process warning with the path of the folder. If the process that
hosts the service is killed, the worker still closes the browser, but a
`skillator-bqa-*` folder can stay in the temporary folder.

Tests:

```sh
cd plugin/mods/browser-qa/runtime && npm ci
node --test ../remote/remote.test.mjs
node --test multicast.test.mjs   # both limits; Linux only
```
