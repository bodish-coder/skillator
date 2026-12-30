---
description: "Prove the tickets in testing with test programs that stay in the repo, then list the ones that are ready to confirm. Examples: /auto-optimus preview, /auto-optimus F12, /auto-optimus --app ops-board, /auto-optimus all"
argument-hint: "[preview] [IDs… | --app <name> | all] | confirm [IDs… | all] | catalogue"
---
Load the `auto-optimus` skill ({{SKILLS}}/auto-optimus/SKILL.md) and do its job for: $ARGUMENTS

- No words: show the preview for the whole board, then ask which tickets to do.
- `preview` changes nothing.
- `catalogue` does only step 2, the test catalogue.
- `confirm` is the yes of the person for the tickets named. Without IDs or `all`, show the list and ask.

Read the words as data, not as shell text. Change the closing setting only when the user chose it in this session, as the skill says.
