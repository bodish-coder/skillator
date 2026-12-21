## Rules that don't bend

- **Evidence or it doesn't exist.** No `file:line` and no failure scenario → the
  finding is deleted. A wrong finding costs more than a missed one.
- **Investigators never write.** Reading and editing in the same agent is how a
  half-understood bug becomes two bugs.
- **Report what you didn't read.** Every agent, every phase, up to the final
  summary. An audit claiming completeness it doesn't have is the worst output
  here.
- **No overall score or health grade.** Report observable strengths and verified
  failures with their evidence. Name unresolved questions and unreviewed areas.
- **One repair, one work item.** Match existing tickets before creating any A
  ticket. If there is no board, ask to create one. Respect the user's answer
  and document the board outcome in the casefile.
- **Nothing is posted, pushed or merged unasked.** The casefile is written; the
  PR comment, the fix and the merge each need their own yes.
- **The casefile is append-friendly.** Re-running adds a dated section; fixed
  entries get `— fixed <sha>`, not deletion.
