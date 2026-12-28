# Title and thumbnail

Treat the title and the thumbnail as one unit: different words, one promise.

1. Write about ten titles with a thumbnail text for each. Put the subject early.
   Prefer a name, a date or a sourced figure to an adjective. A name is enough; a
   title does not need a digit.
2. Write the pairs to a temporary UTF-8 JSON file with your file-write tool, not
   through the shell: `[{ "title": "...", "thumbnail": "..." }]`.
3. Run `node <skill dir>/scripts/title-check.mjs <file>`
   (PowerShell: `title-check.ps1 <file>`), then delete the file.

| Output | Meaning |
|---|---|
| `fail` | The pair shares a content word, the thumbnail has more than three words, or the title is empty or over 100 characters. Fix it and run again. |
| `warn` near 40 or 60 characters | Where a feed may cut the title. It is the source's figure, not verified. Read the part that is left: is the subject in it? |
| `warn` figures | Each figure needs the user's source. A count of items in the video is sourced by the script. |

The check compares exact words, so look for `agent` and `agents` yourself. Its list
of small words is English; in another language it can fail a pair on an article.

Show the best three pairs, with their warnings and the reason for each. For the one
that the user picks, add a thumbnail brief: subject, framing, text, and a background
that keeps the text readable at small size. Never promise something the video does
not show.
