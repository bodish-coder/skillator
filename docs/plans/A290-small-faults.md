# A290: small faults from the deep checks of 2026-12-27

Each line comes from the independent check of the named ticket. None of them
failed its ticket. Line numbers are from the day of the check. "Not proved"
means that the checker read it in the code and did not reproduce it: reproduce
it first, or strike it with the reason.

## Medium

- [ ] F319 `tube-write-loki/scripts/title-check.mjs:19`: a decimal such as `3.5M` splits into two words, so good title pairs fail.
- [ ] F318 `tube-cut-loki/scripts/tube-lists.mjs:55`: a restart has no time limit. A repeat 60 s later is marked `cut`, not `check`.
- [ ] F324 `insta-cut-loki` `insta-draw.mjs:201-316`: SKILL.md does not name these blind spots: list numbers in the margin, `foreignObject`, form fields, `::first-line`, shadow DOM, perspective, mask, filter, blend mode, `background-clip: text`, a font name without `@font-face`.
- [ ] F324 its order test passes with a reversed carousel.

## Low: Loki skills and transcripts

- [ ] F318 `tube-lists.mjs:120`: a numbered chapter list is read as 0 chapters. `:40`: a cue that ends before it starts gives a backward row.
- [ ] F319, F322 the UTF-8 output line of `title-check.ps1` and `caption-check.ps1` has no test that can fail; nor has the `voice.md` rule. `--slides 1` passes.
- [ ] F320 `tube-scout-loki/scripts/tube.mjs:80`: one bad timestamp stops a whole search. No test for `approximate_date` (`:61`) or `--top` (`:146`).
- [ ] F321 `tube.mjs:156-172`: the command line of `--in` and `--channels` has no test. The README and `triggers.json` do not name the channel search.
- [ ] F323 `insta-clips.mjs:48`: with overlapping captions the end can cut a caption without a warning. The cue sort has no test.
- [ ] F317, F323 `research-palantir/scripts/transcript.mjs`: a UTF-16 file fails without naming the encoding.
- [ ] F324 no test for the 8 MB check (`:364`) and the junction check (`:75`). A page that refreshes itself stops the run without its name. Accents touch at line-height 1.05.
- [ ] F325 `insta-scout-loki`: no test for the Reel ranking, for two refreshes at the same time, or for `insta.ps1`.

## Low: ops board and ticket scripts

- [ ] A276 `tests/late-buttons.test.tsx`: the refused path is not asserted, and no band button is pressed.
- [ ] A276 `hooks/band.tsx:78`: a refused prompt does not name the prompt or say "Not sent".
- [ ] A276 `hooks/pane.tsx:350`: the Tickets `ask` button passes no short label.
- [ ] A276, not proved, `hooks/runstab.tsx:150`: says "engaged" before the command is accepted.
- [ ] A277 its tests do not protect the fixed `all` entry. A zero-width space plus `all` gives a second entry that looks like `all`.
- [ ] A278 `hooks/runstab.tsx:548`: no test covers the page limit when runs vanish while the list is open.
- [ ] A278 `hooks/runstab.tsx:112`: a click on another tab leaves the run list open; `/ops <tab>` closes it.
- [ ] A278, not proved, `hooks/runstab.tsx:577`: focus on a shorter last page.
- [ ] A279 `ops/tests/app.test.mts`: the Setup login test runs with the real home folder. The cleanup retry is silent, and one held folder leaves the later ones.
- [ ] A280 `ticket-meta.sh` test: its CRLF label is not proved; it passes without the CR removal.
- [ ] A280 stage `02` prints as "02" in `sh` and "2" in `ps1`. A run file with a BOM and a stage row on line 1 is missed by `sh`.
- [ ] A280, not proved: one `awk` call that fails loses all stages, and reconcile still exits 0.

## Added by the later checks

- [ ] A280 `ops/state.ts`, `hooks/reconcile.tsx`: the Reconcile box can open up to two minutes after the press over the plain Tickets tab, and there `a` changes from "assign" to "accept all" at that moment. Accept all must not follow a key press that was meant for "assign".
- [ ] A280 `hooks/reconcile.tsx:40`, `hooks/intake.tsx:13`: `c`, then `i`: an answer that comes while the intake list loads covers the intake form.
- [ ] A280 `ops/state.ts:1000`: away from Tickets, an answer with only "stays" rows says "0 tickets to change".
- [ ] A280 `ops/state.ts`: `elsewhere` nearly repeats `pointerModal`; make one list. It does not name `gitAutoAsk` or `codex.panel`. No test fails if priorityEdit, autoPriority, ruleEdit or rulesPreview leave it.
- [ ] A280 `hooks/register.tsx:868`: a refused close is counted as a close. No test covers the unload close.
- [ ] A280 no test fails if `ops/nodehost.ts` ignores the shared table of limits. The header of `ticket-meta-a280.test.mjs` still names the 30 s limit.
- [ ] A281 `hooks/register.tsx:190`: if the session id cannot be read while the state is emptied, nothing is reset until it can be read again. The A281 test does not read the count before `/clear` and does no second `/clear`.
- [ ] A282 `hooks/lib/explorer.ts:685`: `git name-rev MERGE_HEAD` can give another name for the same commit, such as a tag. `MERGE_MSG` in the git folder holds the merged branch's name.
- [ ] A282, medium: `hooks/status.tsx`, `claim`: while an ask prompt waits, "MCQ decision", "Decision page" and Apply in a new form do nothing and say nothing. Say "still working".
- [ ] A282 `hooks/status.tsx:149`: no test covers a refused ask prompt; taken as sent, all tests pass.
- [ ] A282 `hooks/explorertab.tsx`, `handoffConflict`: a refused handoff also removes the retry and abort buttons.
- [ ] A282, not proved: `finish` and the success paths release the shared claim without a check of their own token, which matters after `/clear`; and a form that opens between the generation check and `cancel` would close.
- [ ] A283, medium: `teams-uhura/scripts/team.mjs`, `SKIPPED_MAX = 20`: with more skipped posts, a busy bot hides a teammate's post, and no option lists the rest. Group by sender, or list all on request.
- [ ] A283, medium: `graph.test.mjs`: no test fails if `cmdPull` does not print the list, if unlinked bots or unlinked people are left out, or if the oldest 20 are kept.
- [ ] A283 `hooks/lib/inbox.ts`, `pullToast`: the board's `p` shows counts only, with no pointer to `pull --days N`.
- [ ] A283 the hint: a name over 60 characters or with a control character cannot be linked as it is shown; it does not say to quote the name (not proved: an unquoted hostile name in a shell); `node team.mjs` has no path.
- [ ] A283 a cut can split an emoji; U+3164 and U+2800 look like an empty name; stacked accents pass; a body of 100 KB of `<` takes 6 s; the comment "Shown by `pull` only" is not exact.
- [ ] A284 `check-skill-layout.mjs`, `findBrokenLinks`: no test fails without its anchor part or without its call in `main()`. It misses reference-style and HTML links and wrong anchors, and reports links in `~~~` fences, indented code and comments; none of these occur now. A file with 100,000 repeats of `](a` takes 35 s.
- [ ] F326 terminal board and pane: below 44 columns (46 on the terminal Health tab) the session id is cut, so it cannot be copied in full. Older than F326.
- [ ] F326 `pi/ops.ts:116`, `antigravity/ops.ts:165`: these boards never set the session id or code, so they show `session unknown`. Found by reading, not run.
- [ ] F326 `ops/draw.ts`, `codeLineLast`: no terminal test covers an id equal to the code, nor the condition on the last row `…`; on the Health tab a profile text with several rows that are only `…` could lose one (not realistic).
- [ ] F326 drawing: the Dashboard body is drawn twice for the rule; at 120x40 on the real board that is 38 to 54 ms.
- [ ] A285 `transcript.mjs`, `videoId`: `/watch/?v=`, `/v/ID`, `gaming.youtube.com` and a link without `https://` are not known, so they count as another source; `embed/videoseries?list=A` and `?list=B` are taken for one video.
- [ ] A285 `transcript.mjs`, `fetchCaptions`: a line of a Python traceback can show a home path in the local message.
- [ ] A285, medium: `claim-support-check.mjs:115`: links to one page or non-YouTube video still count as two when they differ in a trailing slash, `?t=30`, `www.`, http or https, upper case in the host, or a fragment other than `#t=`. The schema text promises slightly more than the code does.
- [ ] A285 `transcript.mjs:147`: with no ERROR line, the last line of a warning over several lines is taken as the reason and hides the exit code or signal; a subtitle warning wins over the true last line of a failed run; exit 0 with another warning, such as "Unable to download API page", still says "no captions" (that yt-dlp ends with 0 there is not proved).
- [ ] A285 `claim-support-check.mjs:115`: a `url` or `source` that is an object becomes `[object Object]` or stops the checker; two rows with the url `n/a` are one source.
- [ ] A285 tests: none fails when the warning is tried before ERROR, or when `source` is not used at all.
- [ ] A286 `insta.mjs`: with `NODE_DEBUG=fetch` or `undici` set by the user, Node itself prints the refresh address with the token. Refuse to run, or clear it.
- [ ] A286 `insta.mjs`, `saveToken`: a `subst` drive that leads into a repo is accepted; try `realpathSync.native`.
- [ ] A286 `insta.mjs`, `freshToken`: if the refresh fails while a setup stores a newer token, this one run still uses the old token or asks for a new one.
- [ ] A286 `insta.mjs`, `hide`: a token in base64, or split into pieces under 16 characters over two fields, is not found.
- [ ] A286 `insta.mjs`, `saveToken`: if another program holds the lock file open, removing it throws after a good write; the note then says that the token was not stored, and the lock stays. Catch it and try again a few times.
- [ ] A286 `insta.mjs`, `saveToken`: the lock has no mark of its run, so a run can remove another one's lock after somebody deleted its own by hand. `real()` in the lock path looks redundant.
- [ ] A286 tests: none fails without the joiner step in `hide()` or without `inRepo(real(dirname(path)))`.
- [ ] A286 `insta.mjs`: `hide()` misses a token that is %-encoded twice, in HTML entities or split by spaces; `setup` with a link to a folder that is gone gives a raw ENOENT.
