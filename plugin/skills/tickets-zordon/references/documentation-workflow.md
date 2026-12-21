## Documentation workflow

1. Reserve a `D` ID using `next-id.sh D` (Windows `next-id.ps1 D`). Add the row
   to `## Documentation` and keep the ID when the result moves to the archive.
2. Record short answers in the row. For a longer answer, keep a short summary
   there and link the primary Markdown file using a repository-relative path.
   Use `docs/research/` if the project has no established directory for this work.
   The Ops Board Docs tab lists D tickets and their linked documents. D tickets
   also remain visible in Tickets.
3. For a large design, architecture, or implementation plan, link supporting
   documents from one primary Markdown file. Record decisions, relevant evidence,
   and open questions. For a critical design or architecture decision that needs
   review, use `holo-r2d2` to generate standalone HTML from that Markdown, then
   link both files directly from the D ticket, for example
   `[Design](docs/research/D2-import.md) [HTML](docs/research/D2-import.html)`.
4. Close the ticket with `ticket-meta done D<n> <findings or linked document>`
   after recording its answer. Ops Board can complete a D ticket with a linked
   document; a short answer without a link uses the command with its findings.
   D tickets do not enter coding, verification, or testing
   queues. Open questions can be recorded as findings when their resolution is
   outside the documentation request.
5. If the result leads to implementation, log a separate `F`, `B`, or other
   actionable ticket with its own scope and acceptance criteria. Use `[src: D<n>]`
   to link it to the original research or decision.
