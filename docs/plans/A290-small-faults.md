# A290: small faults from the deep checks of 2026-12-27

Each line comes from the independent check of the named ticket. None of them
failed its ticket. Line numbers are from the day of the check. "Not proved"
means that the checker read it in the code and did not reproduce it: reproduce
it first, or strike it with the reason.

`[x] Repaired` or `[x] Struck` ends a line. `Part two` marked a line in files that other work
changed during part one (2026-12-29); none is left. `Open` says what a line still needs.

## Medium

- [x] F319 `tube-write-loki/scripts/title-check.mjs:19`: a decimal such as `3.5M` splits into two words, so good title pairs fail. **Repaired.**
- [x] F318 `tube-cut-loki/scripts/tube-lists.mjs:55`: a restart has no time limit. A repeat 60 s later is marked `cut`, not `check`. **Repaired**: after a wait of more than 10 s the repeat is a `check`.
- [x] F324 `insta-cut-loki` `insta-draw.mjs:201-316`: SKILL.md does not name these blind spots: list numbers in the margin, `foreignObject`, form fields, `::first-line`, shadow DOM, perspective, mask, filter, blend mode, `background-clip: text`, a font name without `@font-face`. **Repaired**: in the SKILL.md of `insta-draw-loki`, which has that script.
- [x] F324 its order test passes with a reversed carousel. **Repaired.**

## Low: Loki skills and transcripts

- [x] F318 `tube-lists.mjs:120`: a numbered chapter list is read as 0 chapters. `:40`: a cue that ends before it starts gives a backward row. **Repaired**: the backward cue is corrected in `transcript.mjs`, for every skill that reads one.
- [x] F319, F322 the UTF-8 output line of `title-check.ps1` and `caption-check.ps1` has no test that can fail; nor has the `voice.md` rule. `--slides 1` passes. **Repaired.**
- [x] F320 `tube-scout-loki/scripts/tube.mjs:80`: one bad timestamp stops a whole search. No test for `approximate_date` (`:61`) or `--top` (`:146`). **Repaired.**
- [x] F321 `tube.mjs:156-172`: the command line of `--in` and `--channels` has no test. The README and `triggers.json` do not name the channel search. **Repaired.**
- [x] F323 `insta-clips.mjs:48`: with overlapping captions the end can cut a caption without a warning. The cue sort has no test. **Repaired.**
- [x] F317, F323 `research-palantir/scripts/transcript.mjs`: a UTF-16 file fails without naming the encoding. **Repaired.**
- [x] F324 no test for the 8 MB check (`:364`) and the junction check (`:75`). A page that refreshes itself stops the run without its name. Accents touch at line-height 1.05. **Repaired**: the line height of the sample page is 1.3 now, with a note about accents.
- [x] F325 `insta-scout-loki`: no test for the Reel ranking, for two refreshes at the same time, or for `insta.ps1`. **Repaired.**

## Low: ops board and ticket scripts

- [x] A276 `tests/late-buttons.test.tsx`: the refused path is not asserted, and no band button is pressed. **Repaired** by A282 and A276: both refused paths have a test now. Struck: a band button, because it calls the same `sendQuick`.
- [x] A276 `hooks/band.tsx:78`: a refused prompt does not name the prompt or say "Not sent". **Repaired.**
- [x] A276 `hooks/pane.tsx:350`: the Tickets `ask` button passes no short label. **Repaired.**
- [x] A276, not proved, `hooks/runstab.tsx:150`: says "engaged" before the command is accepted. **Repaired**: "engaged" is said when the command has ended without a refusal.
- [x] A277 its tests do not protect the fixed `all` entry. A zero-width space plus `all` gives a second entry that looks like `all`. **Repaired** by A288; its test covers `all` with an invisible letter.
- [x] ~~A278 `hooks/runstab.tsx:548`: no test covers the page limit when runs vanish while the list is open.~~ **Struck.** The page number is limited on each drawing; a test needs a list of runs that shrinks while the list is open, for a wrong page that corrects itself.
- [x] A278 `hooks/runstab.tsx:112`: a click on another tab leaves the run list open; `/ops <tab>` closes it. **Repaired.**
- [x] ~~A278, not proved, `hooks/runstab.tsx:577`: focus on a shorter last page.~~ **Struck.** Not reproduced.
- [x] A279 `ops/tests/app.test.mts`: the Setup login test runs with the real home folder. The cleanup retry is silent, and one held folder leaves the later ones. **Repaired.**
- [x] A280 `ticket-meta.sh` test: its CRLF label is not proved; it passes without the CR removal. **Repaired.**
- [x] A280 stage `02` prints as "02" in `sh` and "2" in `ps1`. A run file with a BOM and a stage row on line 1 is missed by `sh`. **Repaired.**
- [x] A280, not proved: one `awk` call that fails loses all stages, and reconcile still exits 0. **Repaired**: reconcile proposes nothing and ends with 1.

## Added by the later checks

- [x] A280 `ops/state.ts`, `hooks/reconcile.tsx`: the Reconcile box can open up to two minutes after the press over the plain Tickets tab, and there `a` changes from "assign" to "accept all" at that moment. Accept all must not follow a key press that was meant for "assign". **Repaired**: when the answer took more than 1 s, Accept all does nothing in the first second after the box opens, and says so.
- [x] A280 `hooks/reconcile.tsx:40`, `hooks/intake.tsx:13`: `c`, then `i`: an answer that comes while the intake list loads covers the intake form. **Repaired**: intake does not open over another form.
- [x] A280 `ops/state.ts:1000`: away from Tickets, an answer with only "stays" rows says "0 tickets to change". **Repaired**: the terminal board opens no box and lists the "stays" rows.
- [x] A280 `ops/state.ts`: `elsewhere` nearly repeats `pointerModal`; make one list. It does not name `gitAutoAsk` or `codex.panel`. No test fails if priorityEdit, autoPriority, ruleEdit or rulesPreview leave it. **Repaired**: `elsewhere` uses `pointerModal`. Struck: `gitAutoAsk`, because that question lives on Workflows only.
- [x] ~~A280 `hooks/register.tsx:868`: a refused close is counted as a close. No test covers the unload close.~~ **Struck.** The only result is a message instead of the box: press `c` again.
- [x] A280 no test fails if `ops/nodehost.ts` ignores the shared table of limits. The header of `ticket-meta-a280.test.mjs` still names the 30 s limit. **Repaired**: the header of the test. Struck: a test that waits for a real time limit.
- [x] ~~A281 `hooks/register.tsx:190`: if the session id cannot be read while the state is emptied, nothing is reset until it can be read again. The A281 test does not read the count before `/clear` and does no second `/clear`.~~ **Struck.** The next poll, 2 s later, reads the id again and does the reset.
- [x] ~~A282 `hooks/lib/explorer.ts:685`: `git name-rev MERGE_HEAD` can give another name for the same commit, such as a tag. `MERGE_MSG` in the git folder holds the merged branch's name.~~ **Struck.** Each name that git gives is a right name for the same commit, and the prompt names the commit itself as MERGE_HEAD.
- [x] A282, medium: `hooks/status.tsx`, `claim`: while an ask prompt waits, "MCQ decision", "Decision page" and Apply in a new form do nothing and say nothing. Say "still working". **Repaired**: the button says "still working".
- [x] A282 `hooks/status.tsx:149`: no test covers a refused ask prompt; taken as sent, all tests pass. **Repaired** by A282 (`tests/status.test.tsx`).
- [x] A282 `hooks/explorertab.tsx`, `handoffConflict`: a refused handoff also removes the retry and abort buttons. **Repaired.**
- [x] ~~A282, not proved: `finish` and the success paths release the shared claim without a check of their own token, which matters after `/clear`; and a form that opens between the generation check and `cancel` would close.~~ **Struck.** Not reproduced. It needs a `/clear` and a second write in the time of one ticket-meta run; the board text check then refuses the late one.
- [x] A283, medium: `teams-uhura/scripts/team.mjs`, `SKIPPED_MAX = 20`: with more skipped posts, a busy bot hides a teammate's post, and no option lists the rest. Group by sender, or list all on request. **Repaired**: one line for each sender, with the count of its older posts.
- [x] A283, medium: `graph.test.mjs`: no test fails if `cmdPull` does not print the list, if unlinked bots or unlinked people are left out, or if the oldest 20 are kept. **Repaired.**
- [x] ~~A283 `hooks/lib/inbox.ts`, `pullToast`: the board's `p` shows counts only, with no pointer to `pull --days N`.~~ **Struck.** A toast is one short line; the teams-uhura skill names the option.
- [x] A283 the hint: a name over 60 characters or with a control character cannot be linked as it is shown; it does not say to quote the name (not proved: an unquoted hostile name in a shell); `node team.mjs` has no path. **Repaired**: the hint gives the full path, puts the name in quotes and says to type it, and to read a cut name in Teams.
- [x] A283 a cut can split an emoji; U+3164 and U+2800 look like an empty name; stacked accents pass; a body of 100 KB of `<` takes 6 s; the comment "Shown by `pull` only" is not exact. **Repaired.**
- [x] A284 `check-skill-layout.mjs`, `findBrokenLinks`: no test fails without its anchor part or without its call in `main()`. It misses reference-style and HTML links and wrong anchors, and reports links in `~~~` fences, indented code and comments; none of these occur now. A file with 100,000 repeats of `](a` takes 35 s. **Repaired**: the test of the command. Struck: the anchor part (the A293 test fails without it); the other link forms, `~~~` fences and the slow file, because no skill has them and the input is only our own Markdown.
- [x] ~~F326 terminal board and pane: below 44 columns (46 on the terminal Health tab) the session id is cut, so it cannot be copied in full. Older than F326.~~ **Struck.** The id has 36 letters. Make the window wider to copy it.
- [x] ~~F326 `pi/ops.ts:116`, `antigravity/ops.ts:165`: these boards never set the session id or code, so they show `session unknown`. Found by reading, not run.~~ **Struck.** pi and Antigravity give the board no Claude Code session, so `unknown` is true.
- [x] ~~F326 `ops/draw.ts`, `codeLineLast`: no terminal test covers an id equal to the code, nor the condition on the last row `…`; on the Health tab a profile text with several rows that are only `…` could lose one (not realistic).~~ **Struck.** The checker calls the case not realistic.
- [x] ~~F326 drawing: the Dashboard body is drawn twice for the rule; at 120x40 on the real board that is 38 to 54 ms.~~ **Struck.** At most 54 ms, on the biggest board we have.
- [x] A285 `transcript.mjs`, `videoId`: `/watch/?v=`, `/v/ID`, `gaming.youtube.com` and a link without `https://` are not known, so they count as another source; `embed/videoseries?list=A` and `?list=B` are taken for one video. **Repaired.**
- [x] A285 `transcript.mjs`, `fetchCaptions`: a line of a Python traceback can show a home path in the local message. **Repaired**: the home folder shows as `~`.
- [x] A285, medium: `claim-support-check.mjs:115`: links to one page or non-YouTube video still count as two when they differ in a trailing slash, `?t=30`, `www.`, http or https, upper case in the host, or a fragment other than `#t=`. The schema text promises slightly more than the code does. **Repaired**: a bare number in `t=` is a start time only on Vimeo, Dailymotion, Twitch and TED, because forums number their threads so.
- [x] A285 `transcript.mjs:147`: with no ERROR line, the last line of a warning over several lines is taken as the reason and hides the exit code or signal; a subtitle warning wins over the true last line of a failed run; exit 0 with another warning, such as "Unable to download API page", still says "no captions" (that yt-dlp ends with 0 there is not proved). **Repaired**: the exit code or signal is always told, and "Unable to download" is given as the reason. Not proved: that yt-dlp ends with 0 there.
- [x] A285 `claim-support-check.mjs:115`: a `url` or `source` that is an object becomes `[object Object]` or stops the checker; two rows with the url `n/a` are one source. **Repaired.**
- [x] A285 tests: none fails when the warning is tried before ERROR, or when `source` is not used at all. **Repaired.**
- [x] A286 `insta.mjs`: with `NODE_DEBUG=fetch` or `undici` set by the user, Node itself prints the refresh address with the token. Refuse to run, or clear it. **Repaired**: the command refuses to run with NODE_DEBUG set.
- [x] A286 `insta.mjs`, `saveToken`: a `subst` drive that leads into a repo is accepted; try `realpathSync.native`. **Repaired.**
- [x] A286 `insta.mjs`, `freshToken`: if the refresh fails while a setup stores a newer token, this one run still uses the old token or asks for a new one. **Repaired.**
- [x] ~~A286 `insta.mjs`, `hide`: a token in base64, or split into pieces under 16 characters over two fields, is not found.~~ **Struck.** The text comes from Meta or from the owner's own captions. Only somebody who already has the token could write it in those forms.
- [x] A286 `insta.mjs`, `saveToken`: if another program holds the lock file open, removing it throws after a good write; the note then says that the token was not stored, and the lock stays. Catch it and try again a few times. **Repaired.**
- [x] A286 `insta.mjs`, `saveToken`: the lock has no mark of its run, so a run can remove another one's lock after somebody deleted its own by hand. `real()` in the lock path looks redundant. **Repaired.**
- [x] A286 tests: none fails without the joiner step in `hide()` or without `inRepo(real(dirname(path)))`. **Repaired**: the second test needs the right to make file links, so on most Windows computers that part does not run.
- [x] A286 `insta.mjs`: `hide()` misses a token that is %-encoded twice, in HTML entities or split by spaces; `setup` with a link to a folder that is gone gives a raw ENOENT. **Repaired**: the link to a folder that is gone. Struck: the other forms of the token, for the reason given above.

## Added by the checks of 2026-12-28 and later

- [x] A291 low: messagestab.tsx forgetMessages - a sign-in that answers in the 2 s between /clear and the next poll brings the setup form back (probe). **Repaired**: only an open setup form can be drawn again.
- [x] ~~A291 low, not reproduced: register.tsx loadAscii - with SKILLATOR_ASCII=1 a mod reload loses the /ops ascii off choice.~~ **Struck.** Not reproduced.
- [x] A291 low, older: register.tsx startNotes - its notes do not come back after /clear. **Repaired** for the hidden CLAUDE.md. The note of what the last session restored is shown one time only, as intended.
- [x] A213 low, older: SEC9 of the bridge selftest fails at times under load, on old and new code. **Repaired** in c76876e4: the test waits 45 s, because the watchdog needs 15 to 19 s on a busy computer, in old and new code.
- [x] F327 medium: commands/tube-transcript.md:8 - with no question the command gives a summary, not the timed transcript that its name promises. **Repaired.**
- [x] A287 low: browse-tars/windows-x64-results.json has 0 memory samples, because of the old 2 s limit; run the benchmark again on a quiet computer. **Repaired.** Measured again on 2026-12-31 with a new build: 5 memory samples, peak 94.54 MiB, five checks pass in 20 of 20 sessions.
- [x] ~~A287 low: benchmark.mjs:134 - the change to a ws address has no test of its own.~~ **Struck.** A test needs a false engine program and a proxy, for a tool that is started by hand. A wrong address stops its first run with `setupError`.
- [x] F255 low: browser-qa runtime index.mjs:80 hides a failed folder removal; index.mjs:108 can hide the launch error; worker job.mjs:39 gives 404 for a page URL with a query (all read only). **Repaired.**
- [x] A293 medium: practice/scripts/installed-links.test.mjs:14 starts a bare sh; without it on PATH the test fails with the message 0. Use Git's sh by full path, as muse-installer.test.mjs does. **Repaired.**
- [x] A293 low: that test takes 2 to 4 min under load (the catalogue says 40 s) and installs for the gemini host only; findBrokenLinks skips reference-style and html links. **Repaired**: the time in the catalogue. Struck: the other hosts, because each installer copies the same skill folders; and the other link forms, because no skill has them.
- [x] A288 medium to low, older: hooks/lib/board.ts:123 handles removes only Cc and Cf; U+FE0F, U+034F, U+3164, U+2800 and similar still make a second, look-alike filter entry. Also remove Default_Ignorable_Code_Point and the set that peers.ts:25 uses. **Repaired.**
- [x] A288 low, older: @asha and @Asha in team.md are two who entries with the same tickets. **Repaired.**
- [x] A288 low, older, read only: with mine on in the terminal, Down in who starts from all, not from your own handle. **Repaired.**
- [x] A288 low, older, read only: [app: web, web] draws the chip twice and insights.ts:148 gets it twice. **Repaired.**
- [x] A288 low, older: a ticket line with U+2028 or U+2029 is not read as a ticket. **Repaired.**
- [x] ~~A291 low: tests/late-buttons.test.tsx:360-365 gives 5 tsc errors.~~ **Struck.** No program in this repo runs `tsc` on the tests, and `claude plugin validate` finds no error.
- [x] A292 low, read only: if PowerShell is blocked or always too slow, each peers command that starts a keepalive tries the slow start again; a session that ends while its command waits for the launcher can show as live until the stale limit. **Moved to a new ticket** (A310): a pause after a failed start needs a new state file in the `live` folder with its own rules for age and removal, because a `.ka` file with process 0 already means "start it". The second part is struck: it is the stale limit at work.
- [x] A195 low: in the Files tree of the Explorer the rows still use the cleaned path, so the arrow keys can stick at two names that look the same. **Repaired.**
- [x] ~~A195 low, read only: on Linux two non-UTF-8 names that decode to the same text share a row key, so a press could take a real file with that decoded name.~~ **Struck.** The host gives the output of git as text, so the bytes are gone before our code sees them.
- [x] A287 medium: benchmark/memory.mjs:57 gaveUp - one query that reaches its limit stops all sampling for that engine, also on Linux and macOS with the 2 s limit. Stop only after two or three in a row, say in the report that sampling stopped, and test it. The comment at line 6 is wrong: the process query takes the time, not PowerShell alone. **Repaired.**
- [x] F273 low: a second click on the [Auto-fetch off] button answers yes to the open auto-fetch question, because it has the same action as [Enable auto-fetch] (ops/explorer.ts). **Repaired**: a second click closes the question.
- [x] ~~F273 low: a section opened on the last visible line of the terminal board has its text below the ... until the next Down.~~ **Struck.** The next Down shows it, and the `...` says that there is more.
- [x] F273 test: both tests in ops/tests/quota-tail time out on this computer, also alone. They run only the usage-watch scripts of watch-cortana. Find out if the scripts or the limits are at fault. **Repaired**: the limits were at fault. They were 5 s for the whole process, but Windows PowerShell alone took 3 to 13 s to start on a busy computer (0.7 s on a quiet one), and the board itself allows 30 s. The test now limits the processor time of the reader (about 2.5 s; the old reader does not end in 60 s).
- [x] A195 low, older: a path with two records in Changes (git rm --cached a.txt gives D and ??) has two rows with one key, so the down key cannot reach the rows below, and a press on the ?? row unstages the deletion. If the A195 repair closes it, strike this line. **Struck**: A195 closed it, with a test.
- [x] A300 low, all in ops/mouse.ts (one repair, details in verify/A300): (1) :90 after alt+[ or alt+shift+O the board waits for ever for the rest, so the next key is lost or changed (older, low to medium: D becomes a left arrow); (2) :12 and :90 digits typed without a 1.1 s pause after a cut mouse report are lost, count the limit from the time-out and not from the last part; (3) :77 pieces of a late tail come back as typed keys if another key interrupts it; (4) :65 text pasted within 1.1 s after Esc can lose its start; (5) :18 the rare form ESC O 5 D is not covered, a late one gives D; (6) 1 of 100 Esc-then-key at 300 ms still joined, compare the elapsed time in write(). **Repaired**: all six. A paste of fewer than 4 characters soon after Esc can still lose its start.
- [x] A302 low, older, read only: /ops with the Teams setup form open reopens the pane without closeOnEscape, because openPane does not count that form. **Repaired.**
- [x] ~~F273 low, older: at 40x10 and 26x12 the key rows of the terminal board use all the space, so no list row is drawn.~~ **Struck.** Ten rows are too few for this board.
- [x] A302 low: hooks/register.tsx:659 and :880 - after the host dropped the pane (unload) with a form up, a /clear can open the board by itself. In freeEsc open only if $.ui.panes() still lists the pane. **Repaired** by A302 itself: an unload clears both marks, so nothing opens (register.tsx, ui.close).
- [x] A302 low to medium, older: Teams setup cancelled with Esc leaves closeOnEscape on, so the second Esc closes the board; closeSetup does not open the pane again as the other forms do (same place as the /ops case above). **Repaired.**
- [x] A302 low, older: `claude plugin validate` on the ops-board mod gives 87 errors, those read are about the import in types/index.d.ts:293. **Repaired**: the contract has no import now, and the command passes.
- [x] F255 nit: runtime/sandbox.mjs allowlist ignores letter case on Linux too, so separate variables named home or path pass. **Repaired.**
- [x] F255 nit: runtime/multicast.test.mjs:44 counts packets on bqa0 only, not on lo, so a DNS query to a loopback resolver would stay unseen. **Repaired**: the test also counts the UDP packets of all interfaces, with a control that sends one over `lo`. Proved with Chromium in Ubuntu 24.04 (WSL).

## Added by the checks of 2026-12-29

From F273 check 4:

- [x] Medium: `ticketRunMap`: an old run with a landed stage claims a ticket that another run has in flight. **Repaired.**
- [x] "not read again - its stages are from the last read" stays after a later good read. **Repaired**: it goes at the next poll.
- [x] ~~`hooks/runstab.tsx:408`: with two runs of one id, `r` in the pane can do nothing.~~ **Struck.** Not reproduced; two run files with one id are a fault of the files.
- [x] ~~Failed polls of an open finished metered run keep the old stages without a message.~~ **Struck.** Not reproduced; the stages of a finished run do not change.
- [x] ~~`ops/state.ts`, `onRuns`: if the marked run leaves the list, `p` acts at once on the run now marked.~~ **Struck.** F273 gives the mark to the run in its place on purpose; the message names the run, and the stages go to a follow-up run.
- [x] ~~A bare-table title with the ticket in the middle shows the id two times.~~ **Struck.** The id is in the title that somebody wrote.

From A298, A299, A303 and A304:

- [x] A298 the terminal board keeps Reconcile results only in the toast, and the same Reconcile can start twice. **Repaired**: all results are told also when another message comes between them, and `c` waits for the last write.
- [x] A299 `close()` does not stop the removal of old folders at the start. **Repaired**: it stops between two folders. Struck: one process query for all folders.
- [x] A299 if the owner file cannot be written, an empty folder stays. **Repaired.**
- [x] ~~A299 the query fails but the folder goes: a browser that holds no file yet can live on.~~ **Struck.** The service repeats the query five times; only a stand-in showed the case.
- [x] A299 a service that starts in the same moment can miss the folder. **Repaired** in the README, which says so now.
- [x] A303 while an abort runs, the terminal board says "git merge is still running" and draws [a abort]. **Repaired.**
- [x] ~~A303 `explorerLines` cuts the refusal after 6 rows at 40 columns.~~ **Struck.** A wider window shows it all.
- [x] ~~A303 the pane names .git/index.lock when the place of the lock cannot be read.~~ **Struck.** The text says "may be left"; git itself names the place at the next try.
- [x] ~~A304 a list already shown does not say that it is old while git is slow.~~ **Struck.** A read that is slow or fails is told since A304.

From A305 (M1, L1 to L5):

- [x] M1 `ticket-meta.sh migrate-verified` prints before the write. **Repaired.**
- [x] L1 `queue.mjs`, `intake.mjs`: a raw ENOENT for the lock file. **Repaired.**
- [x] L2 `queue.mjs` does not compare the board text before the rename. **Repaired.**
- [x] L3 a board flip waits up to 300 s without a message. **Repaired**: `sh` and `ps1` say "waiting for the lock".
- [x] L4 a loser renews the lock of the new holder. **Repaired** in both programs and both forms.
- [x] ~~L5 no test for a clock that goes back, or for the "unchecked" warning at "documentation complete" and Connect "add person".~~ **Struck.** The first needs a false clock in `sh` and `ps1`. The second goes through the one function that all board writes use, and that has tests (`tests/host.test.ts`, `ops/tests/nodehost.test.mts`).

From A292 (peers-uhura):

- [x] `peers post` starts the keepalive before it writes the live record, so a caller that stops it leaves a claim on the bus and no ticket in the record. **Repaired**: the record goes first.
- [x] `peers.test.mjs` waits only 10 s for the first beat of `keepalive.ps1`, and `peers-hook.test.mjs` has a fixed limit for the time of a hook; both fail on a slow computer. **Repaired**: the first waits up to 90 s; the second allows 5 s for the median, half of the hook's own limit.
