## The artifact board

Generate the HTML board only when the user explicitly requests it. Publish the
board only when they request publication.

`skills/tickets-zordon/board/artifact.mjs` bakes `TICKETS.md` into an
Artifact-shaped HTML file (no `<!doctype>`/`<html>`/`<body>` — the wrapper adds
those). From the repo root:

```sh
node <skills>/tickets-zordon/board/artifact.mjs            # ./TICKETS.md -> ./.tickets-board.html
node <skills>/tickets-zordon/board/artifact.mjs --selftest # parser + count-line check
```

`<skills>` is wherever tickets-zordon is installed (`~/.claude/skills`,
`~/.agents/skills`, …); in the skillator repo itself it is `skills/`. Add
`.tickets-board.html` to `.gitignore` — it is generated, never committed.

### Publish and republish

1. Regenerate: `node <skills>/tickets-zordon/board/artifact.mjs`
2. Find the existing board — `Artifact` with `action: "list"`, look for the title
   `TICKETS · <repo>`. **The first publish of a session must look**, because
   publishing without a `url` from a conversation that did not publish it creates
   a *second* board and the user's link goes stale.
3. If `list` found one, `action: "read"` it at that `url` **before publishing**.
   A publish to an artifact this conversation has neither read nor published is
   refused, so skipping the read fails the first republish of every new session —
   which is exactly the session where step 2 found something.
4. Publish `.tickets-board.html` with that `url`. If `list` found nothing this is
   the board's first publish, so it needs a `favicon` (one or two emoji) and no
   `url` — that is the only publish that takes a favicon.
5. Later publishes in the same session just reuse the same file path: no `url`,
   no `favicon`, no re-read.
6. Give the user the link the first time it is published or found in a session,
   then stop repeating it — one line, after the ticket list.

Off `claude-code`, or with no `Artifact` tool: generate the file, say where it
is, and skip the publish. Never claim a publish that did not happen.

When HTML is requested, generate it once from the current board after the
turn's edits. If requested publication fails, report the failure and continue
the ticket work.
