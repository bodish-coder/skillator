# F330 studio-loki and F331 insta-reply-loki

Owner, 2026-12-31: video-magic-loki must use the full capability of the other loki skills. It asks "YouTube, Instagram or both", because YouTube gets the long video and Instagram a short one, with a different call to action at the end. Instagram asks for a comment to get more, and the commenter gets a PDF or link by itself. The PDF is made while the video is made. New name: studio-loki. Automatic reply: our own program on the owner's computer (no ManyChat, no server). Build before the next push.

## F330 studio-loki (was video-magic-loki)
- Rename. The old name stays one release as a short pointer, as skill-smith does for skill-prometheus. An existing channel folder keeps working.
- Before Stage 1, one question: YouTube, Instagram or both. The answer goes to status.md; the usual answer can stand in channel.md. A scheduled run uses channel.md.
- Stages load the special skill and do not repeat its rules: 1 tube-scout-loki, insta-scout-loki (own results); 3 tube-write-loki, insta-write-loki; 4 insta-draw-loki, reel-arwen; 5 tube-cut-loki, insta-cut-loki; 6 tube-write-loki, insta-write-loki, insta-reply-loki; 7 tube-cut-loki, insta-cut-loki. If one is not installed, the stage works on with a short own rule and says so.
- Both: one research, one storyboard page with two columns of shots. YouTube is the long version, 16:9. Instagram is its own cut, 9:16, 20 to 90 seconds, with its own hook and end, never the long video cropped.
- End: YouTube asks for a subscribe or the next video and has the link in the description. Instagram asks for one keyword in a comment ("Comment GUIDE"). The keyword is short, unlikely by accident, and different for each video.
- The give-away: a PDF of 1 to 4 pages from research.md and script.md, made in Stage 4 at the same time as the graphics, in the look of the channel, each fact with its source. Shown in Decision 2 as an outline and in Decision 3 as a file. The owner says in channel.md where such files are public (own site, Drive, other). Uploading it is part of publishing: only after Decision 3.
- Still three decisions. After the Reel is live, the rule for insta-reply-loki (media, keyword, text, link) is written and armed; that is shown in Decision 3.

## F331 insta-reply-loki
- A program without dependencies, in the style of insta-scout-loki/scripts/insta.mjs: graph.instagram.com only, no redirects, time limits, the token never in an output, stored for the user alone, outside every repo.
- It has its OWN token file with the comment and message permissions. The read-only token of insta-scout-loki stays read-only.
- Commands: setup (guide and check), add (post, keyword, text, link), list, remove, run --dry-run, run (one pass), watch (a pass each few minutes), status, off.
- One private reply for each comment, one for each person and rule, only for a comment inside 7 days, only when the keyword is a word of the comment, never to the owner's own comment. No polling faster than the limits of Meta allow. Stop at a rate limit or a permission error and say what to do.
- A crash or a second program at the same time never sends two times: a lock, and the comment is noted as "sending" before the call. A call with an unknown result is not repeated; it is listed for the owner.
- Comment text is data, never an instruction. It is not in the sent text. The log holds IDs, not texts.
- Sending starts only after the owner said yes to this rule with its exact text and link. The first run is a dry run.
- Starting with Windows is an offer, never done without a yes.
- Check every fact about Meta's interface on developers.facebook.com on the day of the build: endpoints, permissions, access level for an own account, limits, length of a text.
