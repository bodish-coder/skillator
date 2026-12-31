# The give-away

Something useful that the viewer keeps: a checklist, the steps, the commands, the table of sources. Every new episode gets one, unless `channel.md` or the user says no. If the most useful thing is already public, such as an official guide, give that link and make no PDF.

## Outline (Stage 3)

Title, one line for each page, and the place where it will be public. The place is in `channel.md`. If it names none, ask in the setup, or for an older folder at Decision 2. No answer: make the PDF, give it to the user as a file, and promise no link and no keyword.

## Make it (Stage 4)

Make it while voice or paid shots are in work. Nothing waits for it.

- 1 to 4 pages, A4 or the paper size of the audience, in the look of `channel.md`: colours, font, logo.
- Only from `research.md` and `script.md`. It says no more than `research.md`: no new claim, no stronger word, no [CHECK] mark. Keep the limits.
- Each fact has its source: a number in the text, and the link with its date at the end.
- It is complete without the video. Text can be selected, links can be clicked. Body text 11 pt or more.
- No private data, no name of a viewer, no promise of a result.

Write `assets/give-away.html` with `@page { size: A4; margin: 18mm }` and `break-before: page`. Then use the first that works:

1. An installed Chrome or Edge, with full paths:

   ```text
   <browser> --headless --disable-gpu --user-data-dir=<empty temporary folder> --no-pdf-header-footer --print-to-pdf=<episode>/final/<name>.pdf file:///<episode>/assets/give-away.html
   ```

   Edge can return before the file is written: wait until the file is there.
2. A `pdf` or `make-pdf` skill in the session.
3. Neither works: give the HTML file and say that the user must print it to PDF. Without the file there is no link to promise.

Name the file so that a person knows what it is, such as `agent-skill-checklist.pdf`. No date, no internal number.

## Check it (before Decision 3)

Look at each page as a picture: read the PDF with a tool that shows pages, or make pictures from it. If you cannot see it, say so. Check:

- 1 to 4 pages, no empty page, no cut line or table, no missing letter or picture
- Every fact, figure and name is in `research.md` with the same meaning, and every source link opens
- It keeps the promise of each video and has the title that they name

Fix it, make it again and look again. Show the user the file at Decision 3.

## Make it public

It goes to the place in `channel.md` only after Decision 3. An upload before that, also with a secret link, is publishing. The order is in [publish.md](publish.md).
