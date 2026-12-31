# Publish

Read this in Stage 6.

## Before Decision 3

**YouTube.** Prepare title, description with source links, chapters, tags, thumbnail and captions. Upload with the first of these that works in the session:

1. A connected publishing tool that can upload a video file to the user's own channel. Confirm that from its description
2. The YouTube Data API, set up by the user on their own machine. **Set the privacy to private in the request, because leaving it out makes the video public.** A new API project may be restricted to private uploads until Google reviews it
3. By hand: give the user the MP4, thumbnail, captions and text ready to paste

Upload as private only, then send the link; the user sees it when logged in to their own channel. An unlisted link is already publishing, because each person who has it can watch the video.

**Instagram.** Do not upload the Reel before Decision 3. Show the file, the cover and the caption. After the yes, use a connected publishing tool for the user's own account, or give the user the files to post by hand. The insta- skills do not post, and the token of `insta-scout-loki` only reads. Do not ask for a password.

**The give-away.** Show the PDF file and the address that it will have.

**The private message.** Show the keyword and the message word for word: its text, then the link on the next line. Text and link together have 1000 bytes at most. The text says that it is automatic, such as "This is an automatic message. Here is your guide:". Say also who sends it: ManyChat, Business Suite, or the program on the user's computer, which sends it one time to each person.

Ask one question for all of it: publish these versions, and send this message to each person who comments the keyword? If the answer leaves the message open, ask about the message at once and hold the Reel until it is answered, or change its end so that it promises nothing. The other versions can go out.

## After the yes

Only what the user named, in this order. Before each step, read `status.md`: a version that has a live link there is done, so never publish it again. Write each link to `status.md` at once, before the next step. If a run stopped in the middle of a step and there is no link, look at the account first, or ask the user, before you publish.

1. **PDF.** Put it at its place, or let the user do it. Open the address without a login and check that it is this file. A different address than shown changes the description and the message: correct both, and ask the user about the new message in step 4.
2. **YouTube.** Make the video public or schedule it. Open the live link and the link in the description.
3. **Instagram.** Publish the Reel, or the user posts it and gives its link. Not before the PDF is public.
   **Another platform**, such as LinkedIn: use a connected publishing tool for the user's own account, or give the user the file and its text to post by hand. Only if Decision 3 showed that version.
4. **Automatic reply.** Only after the Reel is live, because the dry run needs the live Reel, and only with a keyword. Load `skillator:insta-reply-loki`. With ManyChat or Business Suite, follow its `references/ways.md`: give the user the post, the keyword, the text and the link of Decision 3 to paste, compare what they entered word for word, and let them switch it on. With the own program:
   - `add` with the link of the Reel, the keyword, the text and the link. Then `run --dry-run`.
   - Compare the post, the keyword and the `message` of the dry run, word for word, with Decision 3. Decision 3 is the user's yes to exactly this message, so that skill does not need a second one.
   - All the same: run `yes <rule> <code>`, then `run` or `watch` as the skill says. Tell the user how many people get it now (`would_send`).
   - Anything differs, or Decision 3 did not show the message: never run `yes`. Show the message of the dry run and ask again. That is a repair, not a fourth decision.
   - Comments that came before the rule are answered at the first run, up to 7 days.
5. **Write down** `Reply rule: active` or `Reply rule: waiting for ...`, in `status.md`.

If the reply cannot be started, tell the user at once: which Reel, which keyword, which link, and that each comment needs an answer by hand until then. Do not leave it for the weekly report.

A scheduled Reel gets its rule when it is live, not before. Say who does that and when.
