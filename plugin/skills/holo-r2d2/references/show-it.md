## Show it

**Always report the full absolute file path** in your chat reply for every
generated file (`--html`, `--wizard`, `--batch`, `--md`, `--svg`, etc.), never a
relative path.

### Claude Code, with the Artifact tool

1. Draw (above). The output is Artifact-shaped: no doctype, title
   `Holo RUN-n`.
2. Publish `.skillator/holo/RUN-n.artifact.html` with the Artifact tool -
   private by default - `icon: "diagram"`, `capabilities: {db: {}}` (the
   answers path below; load the `artifact-capabilities` skill before passing
   `capabilities`, as the tool requires). A later redraw in the same session
   republishes the same file path, so the link does not change; in a new
   session, find it first (`action: "list"`, title `Holo RUN-n`) and `read` it
   before publishing to its `url`.
3. Give the link (and full absolute path) in one line. At the end batch it also
   goes **inside the AskUserQuestion question text** of the first page -
   `RUN-11 Q7 (1/3): <question> - drawn: <link>` - because the question
   dialog is the one thing the user is certainly looking at. In the away flow
   it goes into the push notification text.

### Every other host, and Claude Code without the tool (`-p`, headless)

`--html` writes a standalone page (its own doctype) to
`.skillator/holo/RUN-n.html`; always give the **full absolute path** printed by
the script. Paste `--ascii` into the message as well when the user is in a
terminal, so the picture is there without opening anything. Never claim a
publish that did not happen.

### Markdown and SVG

`--md` and `--svg` write files - always give the **full absolute path**. On a
host that renders Mermaid in chat, the Markdown's fenced `mermaid` block may be
pasted as well; it is the script's output, copied, never typed.
