# Reading retention

The user exports the audience-retention chart of one video from YouTube Studio
(Analytics) as a CSV. The script needs a position column and a retention column,
and at least 8 points. The exact Studio column names are not verified: if the
script picks the wrong columns, show the user the header line.

| Situation | Do |
|---|---|
| Position is in percent | Give `--transcript`. The length is the end of the transcript; a long silent end makes it short, so give `--duration <seconds>` when you know it. |
| "can be percent or seconds" | Look at the header or ask, then give `--axis`. |
| "two retention values for one position" | The file mixes audience groups or videos. Ask for an export of one. |
| No transcript | `--duration` gives times without words. Offer to read the captions from the video link. |

| Output | Usual cause | Usual change |
|---|---|---|
| `Opening` (first 30 seconds) | The start does not give what the title promised | The first lines, not the edit |
| A steep drop | One moment: a change of topic, a sponsor, a long setup | That moment. Quote the words printed beside it |
| `After that` (loss per minute) | Pace | Cut the middle; run `cuts` |

The causes are a reading, not a measurement. Say so. A negative loss means that
viewers came back or watched again.

Give the largest loss and one change for it. Give the others only when asked.
