# Browser engine benchmark

Compare Chromium and Obscura with the same Playwright client, local HTTP fixtures, and concurrency. Chromium uses Playwright's protocol and Obscura uses CDP. Results measure each complete browser stack, including its transport overhead. The fixtures exercise HTML navigation, JavaScript modules and DOM interaction, a same-origin frame, PNG capture, and a form submission. The harness starts its own loopback server and uses disposable browser sessions without a user profile or credentials.

## Run

Use Node.js 22 or newer. From this directory, install the pinned client and Chromium revision.

```sh
npm install
npx playwright install chromium
```

Download the standard, render-enabled archive for your host from [Obscura v0.2.8](https://github.com/h4ckf0r0day/obscura/releases/tag/v0.2.8). Verify the SHA-256 digest on the release page, extract the archive, and keep both executables together. On Windows x64, use `obscura-x86_64-windows.zip`.

```powershell
# Windows example, with the absolute Obscura executable path
node benchmark.mjs --obscura 'C:/path/to/obscura.exe' --sessions 20 --concurrency 4
```

The defaults are 20 sessions in batches of four per engine. Use `--engine chromium` to run Chromium alone. Use `--engine obscura --obscura <path>` to run Obscura alone. Run as a regular user with Chromium's sandbox available.

## Read the report

- **Environment.** JSON records the host platform, CPU, memory, Node.js version, Playwright version, actual engine versions, and Obscura executable digest. Playwright 1.65.2 supplies the Chromium revision.
- **Latency.** One cold-connect measurement covers engine spawn through client attachment. Warm session startup covers creating a fresh context and tab on an attached engine. First action covers navigation to the local fixture and reading its heading. The p50 and p95 use the nearest rank across successful samples. The report includes counts for failed startups, actions, and cleanup.
- **Compatibility.** Check passes, failures, and skipped cases separately. HTML navigation is a prerequisite for the remaining checks. The PNG check validates the signature and dimensions. Visual fidelity, arbitrary site compatibility, cross-origin behavior, and security isolation require separate evaluation.
- **Memory.** The harness samples each engine's process tree during active batches and before teardown. It reports the highest observed sum of RSS on Unix or working sets on Windows. Shared pages may be counted more than once, and sampling can miss short peaks. A null result means no samples were available. After three queries in a row that reach their time limit, sampling stops for that engine, and the report says so in `samplingStopped`.

Repeat the benchmark on the same host with identical settings before comparing results. Choose the engine based on the required fixture outcomes, measured costs, and the separately verified production isolation model.

## Windows x64 baseline

At four concurrent sessions, both stacks passed all five checks in all 20 sessions. Chromium used the Playwright protocol and Obscura used CDP, so these measurements compare the supported stacks on this host.

| Engine | Session start p50 / p95 | First action p50 / p95 | Peak sampled working set |
| --- | ---: | ---: | ---: |
| Chromium 159.0.8154.6 | 160.67 / 319.92 ms | 140.24 / 364.79 ms | 504.42 MiB (5 samples) |
| Obscura 0.2.8 | 55.91 / 88.03 ms | 243.47 / 285.68 ms | 86.94 MiB (3 samples) |

Some Windows process queries failed, so the working-set numbers are observed samples. See [the full report](windows-x64-results.json) for the host, settings, and sample diagnostics.
