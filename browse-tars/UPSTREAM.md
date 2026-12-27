# browse-tars upstream

`source/` is a modified copy of Obscura **v0.2.8** (2026-11-30), Apache-2.0. This is the version
that the `plugin/mods/browser-qa/benchmark` baseline used. The daily check (`skillator-sync`) reads
the table below in a checkout of this repo. Keep the table in its current shape.

The check compares commits, not release tags. Look at
[the releases](https://github.com/h4ckf0r0day/obscura/releases) before an update.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | browse-tars files / sections |
|---|---|---|---|---|---|
| obscura | `h4ckf0r0day/obscura` | `crates` | `2a79d28c6cca58949a96f54c859be32d075ee3e2` | 2026-12-27 | `source/` (all) |

## Changes

Each changed file has a notice in its first line.

**Removed:** stealth mode and its TLS impersonation (`wreq_client.rs`, `vendor/wreq-util`, the `stealth`
features and `--stealth`), rotating browser profiles, WebGL preview, the `obscura` library crate,
integration tests (one fixture that unit tests load stays), docs, scripts, sponsor images, and fonts that nothing loads. Some upstream code
behind `cfg(feature = "stealth")` is still in the files, but no build can enable it. Unit tests of
`obscura-render` and `cosmic-text` that load removed fixtures do not compile here.

**True identity:**

| Value | Upstream | Here |
|---|---|---|
| User agent, CDP version | Chrome 143 or 145 | `browse-tars/0.2.8` on the real platform |
| `navigator.webdriver` | `false` | `true` |
| `window.chrome`, `userAgentData`, `sec-ch-ua` headers, plugins, `vendor` | copies of Chrome | absent or empty |
| CPU count | random | the real count |
| Screen | random from a list | 1920x1080, unless the client emulates one |
| `deviceMemory`, `performance.memory`, battery, media devices, speech voices | random or invented | absent or empty |
| Audio | random, tuned to match Chrome | fixed defaults, silence |
| Time zone | Europe/Berlin | the zone of this computer |
| Geolocation | a random point near Frankfurt | denied, unless `OBSCURA_GEOLOCATION` is set |

A client can still set a user agent (`--user-agent`, CDP emulation), as in each developer browser.
Built-in functions that Obscura writes in JavaScript still print as `[native code]`. Common web
libraries test for that text.

**Guards:** `--host` accepts only loopback addresses, also with a token. The token, origin and private
address (SSRF) guards are unchanged.

**Local patch, redirects:** `authorization`, `cookie` and `proxy-authorization` that the caller sets
are not sent again after a redirect leaves the first origin, also if the chain returns. Upstream
v0.2.8, v0.2.9 and `main` at `508d54e` remove only `authorization`, and only from the headers of one
request. Keep this patch at each update until upstream has the same rule. Headers that a client sets
for all requests still go to each address that a page opens directly, as in Chromium.

**Local patch, refused connections:** the CDP server reads the request before it closes a refused
connection. Upstream does not, so on Windows about one client in five got a connection reset and not
the 401 or 403 response.

**Local patch, SVG files:** an `<image>` in an SVG loads only `data:` addresses. Upstream lets a web
page draw picture files of this computer, or of a network path.

**Local patch, page address:** a page can change its own address only inside its own origin. The
browser now checks this itself. Upstream trusts a value that the page can write, so a page could
report the address of another site.

**Local patch, proxy:** a proxy address that is not valid, or has an unknown scheme, stops the
request. Upstream then sends it without the proxy. `Target.createBrowserContext` with a `proxyServer`
is refused. Upstream ignores the value, and the pages connect without the proxy. `OBSCURA_PROXY`
applies to each command. In upstream, only `serve` and the scrape workers read it.

**Local patch, removed frames:** code that still runs in a removed frame gets an empty document
without cookies, storage or client. Upstream gives it the state of the page, so a frame of another
site could read the text, the cookies and the storage of the page that removed it.

Look for these four in upstream at each update. Keep the patches until upstream has the same rules.

**Unit tests:** run them with `cargo test -p <crate> --lib`. On Windows
`read_body_capped_reads_body_within_cap` fails because its test server closes too early. Some tests
change settings of the whole process, so about eight fail in a full run and pass alone. Run a failed
test alone (`-- --exact <name>`) before you trust the failure.

**Fonts:** Liberation 2.1.5 (SIL OFL 1.1) replaces 1.07.4 (GPLv2 with exceptions), by the owner's
ruling of 2026-12-27.
