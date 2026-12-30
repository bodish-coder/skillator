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
//   Any other key or type gives 400. The answer names the limit: allowedOrigin, or null for none.
// GET /v1/sessions/:id/cdp with Authorization: Bearer <session token>
//   The answer has the wsEndpoint of the session.
```

The `wsEndpoint` is a CDP browser WebSocket for external clients:

```js
const browser = await chromium.connectOverCDP(wsEndpoint)                    // Playwright; not chromium.connect
const browser = await puppeteer.connect({ browserWSEndpoint: wsEndpoint })   // Puppeteer
```

More than one client can connect, and a client can connect again. All clients of
a session control the same browser. `browser.close()` of Puppeteer sends
`Browser.close`, which ends the session; `browser.disconnect()` does not.
At `expiresAt` the browser ends, and with it each connection that is open.

## What a session can reach

**Without `allowedOrigin`, which is the default, a page and its client can reach
every address that this computer can reach:** the internet, the local network,
and every service on loopback. Give the tokens only to people and programs that
may use this computer's network, and open only pages that you trust.

With `allowedOrigin`, one canonical `http://127.0.0.1[:port]` origin, the worker
starts Chromium with switches that refuse every other host, port, and IP
address, WebRTC over UDP, and the multicast DNS of WebRTC, for the pages of the
session. The client cannot change these switches. The
worker process also refuses all connections of its own. Playwright's
`context.request`, `page.request`, and `route.fetch()` send their requests from
the process of the client, so the limit does not apply to them. The limit is a browser setting, not a firewall: it does not hold
against a page that takes over the browser process.

In both modes, a client that has the session's `wsEndpoint` controls the browser
fully. For example, it can open `file://` addresses, and so read files that this
user can read. On Windows that includes network shares (`file://host/share`), so
**`allowedOrigin` limits the pages, not a hostile client**. Through CDP, a client
can also write files, for example downloads, to every folder that this user can
write to. A web page cannot
open `file://` addresses. The `wsEndpoint` holds a secret path and needs no other token.
It is always on `127.0.0.1` of the computer of the service, also with another
`listenHost`; a client on another computer needs a tunnel to it.

Each worker starts the Chromium of Playwright with the sandbox on and
the same allowlisted environment as `runtime/sandbox.mjs`. It speaks CDP to
Chromium through a pipe, so there is no debugging port, and no `/json` address that
shows the secret path to other local programs. Its WebSocket refuses a request with an `Origin`
header (each web page sends one), a `Host` other than `127.0.0.1` or
`localhost`, another path, and a message of more than 100 MiB. It ends the connection of a
client that leaves more than 200 MiB of answers unread. The service
listens on `127.0.0.1`. With a `listenHost` outside loopback it refuses a service
token of less than 32 random bytes; make one with
`node -p "crypto.randomBytes(32).toString('base64url')"`. The service has no TLS: do
not expose it beyond loopback without an external TLS terminator and identity layer.

## What stays after a session

Each session has its own temporary folder, `skillator-bqa-*`, for the browser
profile. Downloads go to the folder that the client names. After close, delete, expiry, a lost client, or a killed
worker, the service ends the browser of that session and removes the folder. It
ends only a Chromium program whose `--user-data-dir` is in that folder. (On
macOS, a browser whose worker was killed must end by itself.)

`service.close()` waits for this, also for sessions that are still starting. So
does `DELETE`: a second `DELETE` during the first one waits too, and a later one
gets 410. On a loaded Windows computer an ended browser can hold its files for
minutes. After two minutes the wait stops, the service emits a process warning,
and it tries again every two minutes while its process lives. If the process ends
first, or was killed, the folder stays until the next service starts on this
computer with the same temporary folder. (A service that starts in the same
moment can miss it; the next start after that removes it.) That service removes a folder only if the file
`session-owner.json` in it names a service process of this computer that has
ended; it leaves all other folders alone. A container that starts again is, for
this proof, another computer: give it a temporary folder that does not outlive it.

When a worker does not start, the client gets only a general error. The reason, the
last part of what the worker and Chromium wrote, is in a process warning of the service.

Tests:

```sh
cd plugin/mods/browser-qa/runtime && npm ci
node --test ../remote/remote.test.mjs ../remote/cleanup.test.mjs
PUPPETEER_CORE=/path/to/node_modules/puppeteer-core node --test ../remote/remote.test.mjs   # also with the real Puppeteer
node --test multicast.test.mjs   # both limits; Linux only
```
