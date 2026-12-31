# Meta's rules for insta-reply-loki

All pages were read on 2026-12-31. Read them again before you change an endpoint, a
limit or a setup step.

| Fact | Page |
|---|---|
| **A new app cannot set up "Instagram API with Instagram Login" (`graph.instagram.com`).** Existing apps continue to work, with no end date yet. New apps use Unified Login. | [Migration guide](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide) |
| Private reply: `POST /<IG_ID>/messages` with `{"recipient":{"comment_id":...},"message":{"text":...}}` and the token in the `Authorization: Bearer` header. The answer has `recipient_id` and `message_id`. | [Private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies) |
| One message for a commenter, within 7 days of the comment. More messages only after the person answers, within 24 hours. | the same |
| The message goes to the inbox of a follower, and to the requests of another person. Instagram adds a link to the post. | the same |
| Permissions on that page: `instagram_business_basic`, `instagram_business_manage_comments`. The messages page also names `instagram_business_manage_messages`. This skill asks for all three. | the same; [Messaging](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api) |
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
- Which error a second private reply to the same comment gets. The program never tries.

## Unified Login, the way for a new app

[Get started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started):
the app belongs to a business portfolio, the dashboard has **Generate access tokens** for an
account that is an Instagram Tester, the host is `graph.facebook.com`, the permissions are
`instagram_basic`, `instagram_manage_comments` and `instagram_manage_messages`, and
`GET /me/assigned_instagram_accounts` gives the account ID in place of `/me`. The bodies of
the calls stay the same. This program does not do it yet: it sends the token to
`graph.instagram.com` only.
