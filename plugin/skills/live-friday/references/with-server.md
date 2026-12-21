# with-server — scripted QA behind a dev server

Pattern ported from anthropics **webapp-testing** `with_server` (re-expressed; not installed).

**When:** integration tests or a one-shot smoke must run **while** the app is up, and you
want teardown even when the test fails.

**Tool:** `scripts/with-server.mjs` (twins: `with-server.sh`, `with-server.ps1`).

```sh
# wait for 5173, start Vite, run tests, stop Vite
node plugin/skills/live-friday/scripts/with-server.mjs \
  --port 5173 -- npm run dev -- npm test
```

Windows:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/live-friday/scripts/with-server.ps1 `
  --port 5173 -- npm run dev -- npm test
```

Multiple ports (API + web):

```sh
... --port 3000 --port 5173 -- npm run dev:all -- npm run test:e2e
```

Rules:

- Loopback only — ports are waited on `127.0.0.1`.
- The server process gets `SIGTERM` after the run command finishes (pass or fail).
- For **live exposure** during a build (user watches hot reload), use `live-friday` itself;
  this helper is for **tests and verification**, not the opening `live:` line.

Selftest: `node plugin/skills/live-friday/scripts/with-server.mjs selftest`