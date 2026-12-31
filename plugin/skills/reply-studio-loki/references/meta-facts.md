# Meta's rules for reply-studio-loki

All pages were read on 2026-12-31. Read them again before you change an endpoint, a
limit or a setup step.

| Fact | Page |
|---|---|
| "Newly created apps can't set up the Instagram API with Instagram Login." Of existing apps: "Your existing integrations will continue to work. There is no end date yet." New apps use Unified Login. | [Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide) |
| Private reply: `POST /<IG_ID>/messages` with `{"recipient":{"comment_id":...},"message":{"text":...}}` and the token in the `Authorization: Bearer` header. The answer has `recipient_id` and `message_id`. | [Private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies) |
| One message for a commenter, within 7 days of the comment. More messages only after the person answers, within 24 hours. | the same |
| The message goes to the inbox of a follower, and to the requests of another person. Instagram adds a link to the post. | the same |
| Permissions with Instagram Login: `instagram_business_basic`, `instagram_business_manage_comments`; the messages page also names `instagram_business_manage_messages`. With Unified Login: `instagram_basic`, `instagram_manage_comments`, and for private replies `instagram_manage_messages`. This skill asks for all three. | the same; [Messaging](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api) |
| Text: UTF-8, 1000 bytes at most. A link in it must be a valid address. No page says that a preview of the link is shown. | [Messaging](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api) |
| Comments: `GET /<media>/comments`, newest first, 50 at most in one answer, no filter by time, only comments on the post itself. Polling is permitted; Meta recommends webhooks, which need a server. | [Comments](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-media/comments), [Moderation](https://developers.facebook.com/documentation/instagram-platform/comment-moderation) |
| `from` (ID and name) and `username` of a comment need the comment permission. `user` is there only for the owner's own comment. | [IG Comment](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment) |
| 750 private replies in an hour for each account. Other calls: 4800 x impressions in 24 hours. | [Overview](https://developers.facebook.com/documentation/instagram-platform/overview#rate-limiting) |
| An app that serves only an account that you own needs only Standard Access. A token lasts 60 days and can be refreshed. | [Overview](https://developers.facebook.com/documentation/instagram-platform/overview) |
| Where a law asks for it, people must be told that a program writes. | the same, "Automated Experiences" |
| Error codes: 190 token; 10 and 200-299 permission; 4, 613 limit; 551, 100/2534025, 10/2534022 this person or comment; 100/2534029 and 10/1893063 sending is stopped; 200/2534041 message access is off. | [Error codes](https://developers.facebook.com/documentation/business-messaging/messenger-platform/error-codes) |
| 80002: too many calls for this Instagram account. | [Rate limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting) |

## Not settled by a page

The first live comment of the owner shows these:

- **Standard Access and other people's comments.** The overview says that it is all you
  need for your own account. The same page warns that some features can fail before
  Advanced Access, and the
  [Messenger version of the private-replies page](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/private-replies)
  says that such an app gets data only for people with a role on it, and asks for
  Advanced Access. That page is for the other login. Advanced Access needs App Review
  and Business Verification.
- What a host really answers to a token of the other login, how long a Unified Login token
  from **Generate access tokens** lasts, and if that step works without a redirect URL.
- Which error a second private reply to the same comment gets. The program never tries.

## The two logins

| | Instagram Login (existing apps) | Unified Login (new apps) | Page |
|---|---|---|---|
| Host | `graph.instagram.com` | `graph.facebook.com` | [Private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies) |
| Account | `/me`, field `user_id` | `/me/assigned_instagram_accounts`; `/me` is not the Instagram account. "This `id` is the same value as the `user_id` field" of the other login | [Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide) |
| End of the token | 60 days, `refresh_access_token` | "Whether the access token expires depends on your configuration." A refresh needs the secret of the app | [Tokens](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication) |
| Token for your own account | **Generate token** | the app belongs to a business portfolio; **Generate access tokens**, account as Instagram Tester | [Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started) |
| Bodies of the calls | the same | "Most request bodies stay the same. Message IDs use a different format" | [Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide) |

No page says that comment IDs are the same in both logins. After a change of login the
program thus answers only comments from the new yes on.

How `setup` finds the login: it reads the account at `graph.instagram.com`. Only code 190
without a subcode of Meta's
[error page](https://developers.facebook.com/docs/graph-api/guides/error-handling) for a
known token (458, 459, 460, 463, 464, 467, 492) means "not a token of this host", and only
then it asks `graph.facebook.com`. Each other answer ends the setup.
