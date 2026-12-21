# Authenticated remote browser sessions (F256)

Self-hosted loopback service in front of the F255 sandbox runtime. Each remote
job gets its own CDP worker process. Session-scoped bearer tokens gate CDP
discovery; a separate service token gates session create and delete.

```js
import { createRemoteBrowserService } from './service.mjs'

const service = createRemoteBrowserService({ authToken: process.env.BROWSER_QA_SERVICE_TOKEN })
await service.listen(0)
// POST /v1/sessions with Authorization: Bearer <service token>
// GET /v1/sessions/:id/cdp with Authorization: Bearer <session token>
```

Workers launch Playwright `chromium.launchServer` with Chromium sandbox on and
the same allowlisted environment as `runtime/sandbox.mjs`. Do not expose this
service beyond loopback without an external TLS terminator and identity layer.

Tests:

```sh
cd plugin/mods/browser-qa/runtime && npm ci
node --test ../remote/remote.test.mjs
```

Integration with a live worker (optional, needs Chromium):

```sh
node --test ../remote/remote.integration.test.mjs
```