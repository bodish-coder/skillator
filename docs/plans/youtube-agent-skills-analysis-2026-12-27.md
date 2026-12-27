# YouTube agent skills and open-higgsfield: what to port

Date: 2026-12-27. Method: read the source of three shallow clones. No code from the clones was run.

Tags: **[V]** = verified in the files, or by the named check. **[I]** = inferred.

| Short name | Repo | Commit read |
|---|---|---|
| jake | Jakeschincariol/youtube-agent-skill | `a2feb210` |
| zeropoint | ZeroPointRepo/youtube-skills | `4f7994b9` |
| higgsfield | wide-trace/open-higgsfield | `b16a0efe` |

Paths in each section are relative to that repo.

## 1. The answer

- **jake: port a small part.** Take the transcript parser, cut list, chapter rules and title/thumbnail check. Rewrite them, because the scripts have real defects. Do not port the eleven skills.
- **zeropoint: do not port.** It is a set of instructions for one paid web service. Build a local transcript path in `research-palantir` instead.
- **higgsfield: do not port.** It has no licence, so we may not copy its code. It is also a web app, not a skill.

The most useful result is not a YouTube skill. It is that `research-palantir` can cite a video with a timestamp.

## 2. The repos

### 2.1 jake (MIT)

**What it is.** Eleven Claude skills for a person who runs a YouTube channel. Six of them have a Python script. The other five are prompts only. [V]

**How it works.**

- `yt-edit/deadair.py` reads SRT, VTT or Whisper JSON (lines 25-39). It lists gaps, filler-only cues and restarted sentences (lines 53-72). It does not edit media.
- `yt-chapters/chapters.py` scores each cue boundary by pause length and vocabulary change (lines 42-48). It then enforces three rules: start at zero, three or more chapters, 10 seconds each (lines 50-65).
- `yt-package/title.py` checks length, vague words, capitals and words shared with the thumbnail (lines 25-57).
- `yt-script/hookscore.py` scores a hook with keyword counts (lines 33-66). The result is 60% mean and 40% weakest part (line 81).
- `yt-retention/retention.py` finds the steepest drops in a retention CSV (lines 53-61).
- `yt-viral/swipe.py` divides views by the median of the same channel (lines 43-53). It skips channels with fewer than four videos.
- The skills share one voice file, `~/.claude/youtube/voice.md` (`templates/voice.md`). They tell the agent not to invent numbers.

**Defects found by reading.** All are [V] unless tagged.

| Where | Defect |
|---|---|
| `yt-edit/deadair.py:29` | A JSON file that is a bare list crashes. The code calls `d.get` before it tests for a list. |
| `yt-edit/deadair.py:37` | A spoken line that is only digits, such as "2026", is dropped as a cue number. |
| `yt-edit/deadair.py:32-38` | A blank line does not end a cue. VTT `NOTE` text and named cue ids join the previous cue. |
| `yt-edit/deadair.py:17-18,54` | A cue that is only "Right." or "Okay." is a cut. A real answer can be lost. |
| `yt-edit/deadair.py:66-72` | YouTube automatic VTT repeats lines between cues. This can give false REPEAT cuts. The skill recommends that caption source. [I] |
| `yt-chapters/chapters.py:60-62` | Keywords come from an unordered set. Draft titles can change between runs when counts tie. |
| `yt-retention/retention.py:60,70` | With a percent axis and no `--duration`, `--transcript` prints no words. `yt-retention/SKILL.md:16` shows that exact command. |
| `yt-retention/retention.py:39-40` | `--duration 600 file.csv` takes "600" as the file and prints help. |
| `yt-retention/retention.py:44` | A video of 100 seconds or less on a seconds axis is read as percent. |
| `yt-viral/swipe.py:39` | A dict is read only from the key `videos`. The skill recommends `yt-dlp -J`, which uses `entries` and `view_count` [I]. The result is then an empty report, not an error. |
| `yt-viral/swipe.py:43-50` | Views are not adjusted for age. An old video beats a new one unfairly. |
| `yt-package/title.py:54-55` | The skill says three thumbnail words maximum. The code accepts four. |
| `yt-package/title.py:40-42` | The message asks for a "number, date or name". The code looks for digits only, so a name still fails. |
| `title.py:72`, `hookscore.py:20,112`, `swipe.py:22,38` | Files are opened with no encoding. On Windows, UTF-8 text can be damaged. |
| `yt-script/hooks.json` | The formula patterns fail on their own examples. I wrote a separate copy of the matching rule. It named 13 of 21 correctly. "The List" does not match its own example, because the pattern needs a digit and the example says "Seven". |
| `hookscore.py:71-76`, `swipe.py:24-30` | The two scripts break ties differently. The same title can get two formula names. |

**Limits of the scores.** The author says that the hook score separates a creator's hits from misses "barely at all" (`hookscore.py:12-15`). The 74 test hooks are not in the repo. Some example hooks contain figures with no source, such as "97%" (`hooks.json:16`). Do not copy them.

**Security and privacy.** The scripts make no network calls and start no processes. [V] They read the files that you name. The voice file goes in the user's home folder. No unsafe instruction was found.

**Dependencies.** Python 3 standard library. `chapters.py` and `retention.py --transcript` import `deadair.py` from the next folder, so one skill copied alone can break. [V] There are no tests.

**Licence.** MIT. We may port with the notice in the receiving skill's `UPSTREAM.md`.

### 2.2 zeropoint (MIT)

**What it is.** Twelve skills that call TranscriptAPI.com. There is no program code. The skills are HTTP examples. The repo owner sells the service. [V]

**Duplicates.** I compared the twelve files in `skills/`.

- `youtube-full` covers every endpoint that the other eleven use. [V]
- `captions`, `subtitles`, `transcript` and `video-transcript` all use one endpoint, `/transcript`. They differ in wording and examples. [V]
- `youtube-data` has the same 13 endpoints as `youtube-full`. [V]
- `transcriptapi`, `youtube-api` and `youtube-channels` are subsets with more examples. `yt`, `youtube-search` and `youtube-playlist` are smaller subsets. [V]
- The README calls many of them "narrower variants or aliases" (`README.md:149`).
- `clawhub/` holds a second, different version of all twelve (15 to 168 changed lines each). All 24 `auth-setup.md` files are byte-identical. [V]

So this is one skill with twelve sets of trigger words. That is a poor pattern for us, because each description uses context.

**What the service receives.** [V] from the request formats:

- The API key and the agent name, on each request.
- Each video, channel and playlist that you look up, and each search phrase.
- Your email address, if the agent creates the account (`auth-setup.md:42-49`).

This is a record of what you research. I did not read the service's privacy policy.

**What it costs.** 100 free credits, once. Then $5 for 1,000 credits each month (`README.md:172-176`). Most calls cost 1 credit. Channel resolve, latest uploads and `/info` are free (`skills/youtube-full/SKILL.md:215-231`). These are the repo's figures. I did not check the live price.

**Problems.**

- **Unsafe pattern:** the setup tells the agent to keep tokens out of its output because some hosts redact them (`auth-setup.md:51,85`). Hiding a token from the log is good. But the stated aim is to get past the host's redaction.
- **Unsafe pattern:** the user pastes the key or the one-time code into the chat (`auth-setup.md:19,69`). The agent then writes the key to a permanent shell or config file (`auth-setup.md:107-113`).
- The `youtube-full` description says to use it "even if not mentioned" (`skills/youtube-full/SKILL.md:3`). It would trigger on ordinary research and spend credits.
- The README says that you can request a language (`README.md:275`). The documented transcript parameters have no language option (`skills/youtube-full/SKILL.md:42-47`).
- `CONTRIBUTING.md:9` requires `scripts/tapi-auth.js`. That file is not in the repo.

**Dependencies.** An account, a key and internet access. **Licence.** MIT for the text. This gives no right to the service.

### 2.3 higgsfield (no licence)

**What it is.** A Next.js 16 web studio for AI images and video. The README says that it has 38 models, 8 image and 30 video. The user needs a paid platform key. "Free" means the studio only (`README.md:11-12`).

**Which provider.** One generation API, set by `HF_API_BASE_URL` (`src/generation/actions.ts:70-72`). The repo does not give the address (`.env.example`). [V] The `HF_` prefix, the `higgsfield-ai/soul` paths (`to-platform.ts:8-9`) and the `Key id:secret` header (`credentials.ts:45-47`) point to Higgsfield's own platform API. [I] So it is another front end for Higgsfield, not a replacement for its models.

**How it works.**

- A catalog entry declares each model's settings and media slots (`src/generation/catalog/types.ts:22-30`). The screen and the validator both use it.
- `to-platform.ts:7-29` maps one common request to each model's fields.
- The server submits the job, then polls every 4 seconds for up to 10 minutes (`poll.ts:7-8`).

**How it handles keys.**

- The key is in an httpOnly cookie for 30 days (`credentials.ts:3-9`). Page scripts cannot read it. The value is plain JSON, not encrypted (`credentials.ts:18-20`).
- The server reads the cookie for each call. On the hosted site, the site operator's server therefore receives your key. [V] for the code path. I have no evidence of misuse.
- The key is not logged. Prompts, media URLs and full responses are logged (`platform.ts:55,66`).

**Security problems.**

- `/api/blob` has no login check. The code says "Anyone who can hit this route can upload" (`src/app/api/blob/route.ts:12`). It sets no size limit. A public deployment can receive files at the owner's cost.
- Uploads are public URLs (`upload.ts:20`). Anyone with the link can open them.
- `pnpm-workspace.yaml` exempts `next`, `rollup` and others from pnpm's minimum package age. This weakens a supply-chain guard.

**Defects.**

- One failed status check ends the watch on a paid job (`poll.ts:90-93`). The three-miss allowance does not help, because `actions.ts:52-57` turns each error into a result.
- The cancel URL is parsed but never used (`platform.ts:91`). There is no cancel.
- If a start frame is present, reference files are dropped with no message (`to-platform.ts:118-123,163-168`).
- There are no tests.

**Licence.** There is no licence file, no `license` field in `package.json` and no licence text in the README. [V] GitHub also reports none, checked today. The README says "open-source", but that is not a grant.

**Consequence.** Default copyright applies. Do not copy code, CSS, catalog data or text. General ideas are not protected, but write them from our own needs and from the provider's documents. An owner who wants the code must ask the author to add a licence.

**Dependencies.** Next, React, Zustand, TanStack Virtual, Vercel Blob, a Blob token and a paid key.

## 3. What to do with each capability

"None" means that no current skill, plan or ticket covers it. I searched `TICKETS.md`, `TICKETS-archive.md` and `docs/plans/`, including untracked plans. The only related item is `reel-arwen` (F301, in testing).

| Capability | Best source | Skillator now | Recommendation | Size |
|---|---|---|---|---|
| Read SRT, VTT, Whisper JSON | jake `yt-edit/deadair.py:20-39` | None | Port into `research-palantir`, rewritten | S |
| Cite a video at a timestamp | Own design. zeropoint shows the need | `research-palantir` has web evidence only | Extend `research-palantir` | M |
| Cut list from a transcript | jake `yt-edit/deadair.py:53-72` | `reel-arwen` has no footage step | Extend `reel-arwen` | S |
| Chapters with rule checks | jake `yt-chapters/chapters.py:42-65` | None | Extend `reel-arwen` | S |
| Title and thumbnail check | jake `yt-package/title.py:25-57` | `copy-hermes` covers landing, README, release | Extend `copy-hermes` | S |
| Author voice file | jake `templates/voice.md` | `plain-prose.md` is a shared floor, not one person's voice | Extend `copy-hermes` | S |
| Hook formulas and score | jake `hooks.json`, `hookscore.py` | `copy-hermes` one-liner score | Skip the score. It does not predict results | - |
| Result against own median | jake `yt-viral/swipe.py:43-53` | `research-palantir` rank fusion | Skip until a real need appears | S |
| Retention CSV reader | jake `yt-retention/retention.py` | None | Skip. Only for channel owners | S |
| Shorts, comments, plan, SEO, audit | jake prompts | None | Skip. Not a skillator job | - |
| Hosted transcripts and search | zeropoint `skills/youtube-full` | None | Skip. Paid, and it sends research topics out | - |
| Twelve alias skills | zeropoint | `skill-prometheus` description rules | Skip. A bad example | - |
| Image and video generation | higgsfield | None. `canvas-arwen` and `reel-arwen` draw with code | Skip. No licence, paid key | L |
| One catalog drives screen and checks | higgsfield `catalog/types.ts` | Not a skill topic | Skip. Common idea, no code needed | - |

## 4. Proposed tickets, in order

Three are worthwhile. Ticket numbers are for the owner to assign. Ticket 2 needs ticket 1.

**1. `research-palantir`: use a video transcript as evidence.** Size M, P2.
Add a Node script with a PowerShell twin. It reads SRT, VTT or Whisper JSON. It cleans repeated automatic captions and writes evidence rows with a timestamp link. Input is a local file. If `yt-dlp` is already installed, the skill may show the caption command, but runs it only on request. Add a URL rule so that `youtu.be`, `watch?v=` and `shorts/` forms of one video count as one source.
*Done =* fixtures for all three formats, a bare-list JSON, a digits-only line, a VTT `NOTE` and a repeated-caption file give the expected rows in both scripts; `claim-support-check` passes a real quote and rejects a changed quote; three URL forms of one video give one source; the test makes no network call.

**2. `reel-arwen`: cut list and chapters from a transcript.** Size M, P3.
Use the parser from ticket 1. Print cuts and chapters. Never change media, so the current render gate stays. Mark one-word answers as "check", not as cuts.
*Done =* on a fixture, both scripts give the same cut list on two runs; "Right." is marked "check"; a list with two chapters, a late first entry or a 9-second chapter is rejected with a reason; the current gate selftest still passes.

**3. `copy-hermes`: video title surface and author voice file.** Size S, P3.
Add `video.md` to the surfaces table and a title/thumbnail check. Add an optional `docs/copy/<slug>/voice.md` with words to use, words to avoid and claims not to make.
*Done =* the check fails a pair that shares a content word, a four-word thumbnail and a title over 100 characters; it accepts a title with a name and no digit; it reads a UTF-8 file correctly on Windows; the skill reads `voice.md` when it exists.

For each: add the jake MIT notice and commit `a2feb210` to the receiving `UPSTREAM.md`. Write the failing test first, as `skill-prometheus` requires.

## 5. Not verified

- No clone code was run. The defects come from reading. The formula count came from my own copy of the matching rule.
- The YouTube figures for title length, chapters and "25% is healthy" are jake's. Check the chapter rules against YouTube Help before a port.
- The Studio export format, the `yt-dlp` field names and the automatic VTT format are from general knowledge. Test them with real files.
- TranscriptAPI's live prices, privacy policy, terms and data retention were not checked.
- The higgsfield provider address is inferred. The hosted site was not opened, and it may differ from this code.
- YouTube's terms on caption download were not reviewed. The owner must decide before a skill downloads captions by default.
- The clones are shallow, so repo history was not reviewed.
