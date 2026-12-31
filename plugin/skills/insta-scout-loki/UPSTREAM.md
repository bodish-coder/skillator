# insta-scout-loki upstream

Its sister skill `tube-scout-loki` is the model for the shape and for the ranking of an
item against its own account. That idea comes from one MIT repo. The code and text
here are new; no upstream file is vendored.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | insta-scout-loki files / sections |
|---|---|---|---|---|---|
| youtube-agent-skill | `Jakeschincariol/youtube-agent-skill` | `skills/yt-viral/swipe.py`<br>`skills/yt-viral/SKILL.md` | `a2feb2104981a375ffd4f87ee04f4f5344ac43c6` | 2026-12-27 | `scripts/insta.mjs` stats |

## Meta's pages

Read 2026-12-27; the rows for Unified Login 2026-12-31. Read them again before you change a field, metric or limit.

| Page | Used for |
|---|---|
| [Overview](https://developers.facebook.com/docs/instagram-platform/overview) | host, account types, access levels, token life |
| [Business login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login) | refresh rules, Standard Access for your own account |
| [Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started) | Generate token, `/me`, media list with cursors |
| [Create an app](https://developers.facebook.com/documentation/instagram-platform/create-an-instagram-app) | dashboard steps, default permissions |
| [Media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media) | fields; `caption` and `media_product_type` are marked Facebook Login only |
| [Media insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights) | metrics for each kind, 24-hour Stories, 48-hour delay, code 10 |
| [Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide) | "Newly created apps can't set up the Instagram API with Instagram Login." Existing ones go on, with no end date yet. The account ID is the same in both logins |
| [Unified Login: get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started), [tokens](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication) | setup of a new app, `graph.facebook.com`, `/me/assigned_instagram_accounts`, `/me` is not the account, the end date |
| [Create an app](https://developers.facebook.com/documentation/development/create-an-app) | the steps to the dashboard of a new app |
| [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) | the `Authorization: Bearer` header |
| [Refresh](https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token) | token in the query only |
| [Graph API results](https://developers.facebook.com/docs/graph-api/results), [errors](https://developers.facebook.com/docs/graph-api/guides/error-handling) | cursors, codes 190, 10, 200-299, 4, 17, 341, 368 |

Not confirmed by a page; the owner's first live run shows them:

- What a host answers to a token of the other login. `setup` expects code 190 with none
  of the subcodes that Meta's error page lists for a known token.
- **Generate token** for Unified Login without a redirect URL, and how long that token lasts.
- The header on `graph.instagram.com`: the page shows it with a placeholder host.
- `/me/stories` with this login: the page names Facebook Login only. A refusal is
  reported in `skipped`, and posts and Reels still work.
- `account_type`: asked for, and left out if Instagram refuses it.
- A Reel is known by `media_product_type` when given, else by `/reel/` in its link.

## Modifications

- The rank uses the median for each kind, and reports a missing number as missing.

## License

```
MIT License

Copyright (c) 2026 Jake Schincariol

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```
