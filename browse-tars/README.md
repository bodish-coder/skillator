# browse-tars

A small headless browser for tests on this computer, built from the source in `source/`
(a modified copy of Obscura, see [UPSTREAM.md](UPSTREAM.md)). It is not in the installed plugin.
Proved on Windows x64 only: the five benchmark checks pass in 20 of 20 sessions ([report](windows-x64-results.json)).

| Command | Does |
|---|---|
| `node browse-tars/browse-tars.mjs build` | Builds the program into `browse-tars/target` (not in git) |
| `node browse-tars/browse-tars.mjs start` | Starts one server on a free `127.0.0.1` port and prints the address |
| `node browse-tars/browse-tars.mjs test` | Runs the tests, then the five benchmark checks in 20 sessions |
| `node browse-tars/browse-tars.mjs stop` | Stops that server |

**You need:** Node.js 22, Rust 1.100 with the MSVC build tools, 5 GB of free disk, and one
`npm install` and `npx playwright install chromium` in `plugin/mods/browser-qa/benchmark`. The first
build takes about 30 minutes with two jobs (`CARGO_BUILD_JOBS`), and downloads a ready-made V8.

**Guards:** each server gets a new random token. `start` writes it to `browse-tars/.run/state.json`.
Send it as `Authorization: Bearer <token>`. Pages cannot open private or local addresses unless you
start with `--allow-private-network`. Use that only to test your own local app.

**Token file on Windows:** `state.json` gets the rights of its folder. If other people use this
computer and can read this repo, set `BROWSE_TARS_RUN_DIR` to a folder in your user profile before
`start` and `stop`. On Linux and macOS, only you can read the file.

**Proxy:** `browse-tars.mjs` does not use the proxy of the shell: not for its requests to the server,
and not for the pages. One proxy for all pages works when you start the program directly, with
`--proxy <address>` or `OBSCURA_PROXY`. A session with its own proxy (`newContext({ proxy })`) is
refused.

**Use it for your own apps and for pages that you trust.** It is a young browser. It runs the frames
of all sites in one engine, without the process sandbox of Chrome. We found and fixed four security
faults in it on 2026-12-27 (see [UPSTREAM.md](UPSTREAM.md)), and there can be more. Do not log in to
a real account and open an unknown site in the same session. For unknown sites, use Chrome.

**In a script,** `run` with `allowPrivateNetwork: true` falls back to Chromium and says so. The job
can run twice, so it must be safe to repeat. Without that option there is no fallback, because
Chromium cannot block private addresses. The job then fails with the reason.

```js
import { run } from './browse-tars/browse-tars.mjs'

const { engine, fallback, fallbackReason, value } = await run(async (browser) => {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:3000/')
  return page.title()
}, { allowPrivateNetwork: true })
```
