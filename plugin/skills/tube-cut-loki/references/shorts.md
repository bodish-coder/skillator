# Shorts from a long video

A good Short is not the best moment. It is a moment that works without the video
around it.

1. Get the words with their times:
   `node <research-palantir>/scripts/transcript.mjs <transcript> --cues`.
   Also run `cuts`, so that a chosen span has no dead air or broken take in it.
2. Find spans where all three are true. Start with 20 to 55 seconds, which is a
   working range and not a YouTube rule.
   - It opens on a complete thought. A first line that needs the previous minute fails.
   - It turns: a claim, then something that proves or complicates it.
   - It ends on a line, not on a trail-off.
3. Show at most five, best first: start, end, length, first line, last line, and
   the reason in one sentence. Fewer than five good spans: show fewer.
4. For each span that the user keeps, write:
   - a new first line, because the original one expects context;
   - screen text for the first two seconds, in other words than the spoken line;
   - what the last line sets up, if the first line can answer it as a loop;
   - what a vertical crop would lose. Ask when the transcript cannot tell you.

YouTube treats a square or vertical video of up to three minutes as a Short
([YouTube Help](https://support.google.com/youtube/answer/15424877), seen 2026-12-27).
