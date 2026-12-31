# Setup: Instagram account, Meta app, give-away place

Read this in the first run, when an older `channel.md` has none of these rows, and when the user says "change my studio settings".

Ask for all three in the one round of the setup, each with its choices. The first two are only for Instagram: leave them out when the user makes videos for YouTube only, and ask when they choose Instagram or both the first time. Each answer can be "later". Write the answers to `channel.md`:

| Row | Values |
|---|---|
| `Instagram account` | The account name, and `business`, `creator` or `not ready` |
| `Instagram reply` | `ready: <way>`, `later`, `by hand` or `off`, with the date. The way is `ManyChat`, `Business Suite` or `own program` |
| `Give-away place` | The public address where the files go and who uploads them, or `later` |

An answer stays until the user changes it. Do not ask again in each episode. For `later`, say it in one line at Decision 2, because the end of the video depends on it.

## 1. Instagram account

Ask for the name of the account. For automatic replies it must be public, and a business or creator account. If it is a personal account, the user changes it in the settings of the Instagram app. A personal account can still post the Reel; then `Instagram reply` cannot be `ready`.

## 2. Automatic replies, and the Meta app if one is necessary

Say what it does: a person comments the keyword and gets the link by private message. Then ask:

- **Set it up now**: ManyChat (log in, no Meta app), Meta Business Suite (free, look first if it can do it), or our own program (free, needs a Meta app)
- **Later**: the first videos have an end without a keyword
- **I answer by hand**: the keyword stays in the video, and the user sends each link
- **No keyword**: the end asks for a follow or a save. Write `off`

For "now", load `skillator:reply-studio-loki` and show its table "Choose the way". For ManyChat or Business Suite, follow its `references/ways.md` as far as it goes without a live post, and write `ready: <way>` when the account is connected and the way can do it.

For the own program, follow its section "Setup, step by step". Ask first if the user already has a Meta app, because the steps are different. Give one step at a time and wait until it is done. The user stores the token in their own terminal. The token is never in `channel.md`, in this folder or in the chat.

Stop after the token is stored and **Allow access to messages** is on. A rule needs a live Reel, so `add`, the dry run and the yes come in Stage 6. Then run `status` of that skill:

- `token` is not `none stored`: write `ready: own program`. Say that only a test comment from a second account proves it, at the first Reel.
- `none stored`, or the skill is not installed: write `later`, and say what is missing.

The setup can stop at each step. Write `later` with the number of the last step that is done, and go on from there next time.

## 3. Give-away place

Ask where the PDF files are public, and offer:

- **Own site**: the address of the folder, and who uploads
- **Google Drive** or a similar service: each file shared as "anyone with the link"
- **Another place**, such as a public repository or a shop page
- **Later**: the PDF is made and given to the user as a file, with no link and no keyword

An address must start with `https` and open without a login. Test it with a file that is already public there. If there is none, say that the first PDF is the test. Do not upload a test file without the user's yes.
