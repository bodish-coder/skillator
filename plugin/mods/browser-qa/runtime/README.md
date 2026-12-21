# Disposable browser QA sessions

This local Node library runs authorized QA against owned test applications. Each
session launches its own headless Chromium browser with the Chromium sandbox
enabled and creates a fresh Playwright context. Keep the browser and its web
traffic inside the same trust boundary as your test fixtures.

From this directory, install the pinned dependency and its browser, then run the
owned loopback fixtures.

```sh
npm ci
npx playwright install chromium
npm test
```

```js
import { createBrowserRuntime } from './index.mjs'

const runtime = createBrowserRuntime({ maxSessions: 2, sessionTtlMs: 30000 })
try {
  const session = await runtime.open()
  try {
    await session.goto('http://127.0.0.1:3000/')
    await session.fill('#name', 'Jamie')
    await session.click('#save')
    console.log(await session.text('#status'))
    const screenshot = await session.screenshot() // In-memory PNG Buffer
  } finally {
    await session.close()
  }
} finally {
  await runtime.close()
}
```

An `AbortSignal` passed as `runtime.open({ signal })` cancels startup or closes
the live session when aborted. An action failure or elapsed session TTL also
closes the session. `runtime.activeCount` includes sessions still launching or
closing. Calls beyond `maxSessions` and concurrent actions on the same session
are rejected. Both close methods are idempotent.

The defaults are two sessions, a 30-second session TTL, a 5-second action
timeout, and a 10-second browser launch timeout. Chromium's sandbox stays
enabled. The browser process receives an allowlist (`PATH`, home, locale,
and `PLAYWRIGHT_BROWSERS_PATH`), so tokens and cloud credentials in the parent
environment are not inherited. A passed `browserEnv` is filtered through that
same allowlist. Screenshots stay in memory. Downloads are refused and any
download directory is removed when the session closes.

The optional `allowedOrigin` accepts one canonical `http://127.0.0.1[:port]`
origin. In that mode, routing restricts requests to the origin, redirects,
WebSockets, and service workers are blocked, and Chromium resolves no host
except `127.0.0.1`. Run each trust boundary in its own worker. Do not point
this runtime at untrusted pages or publish it for remote clients until that
worker boundary is the one in front of the browser. For authenticated remote
CDP access on loopback, use `../remote/` (F256).
