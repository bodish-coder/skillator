---
name: assign-zordon
description: "Fill missing ticket owners, testers and priorities from team rules"
---
Load the `queue-jarvis` skill. Run its `assign` command in this repository.
Accept only an empty argument or `--preview` from the words typed after the command.
Use `--preview` only when requested. Report the changes and any missing rules.
Show the request to the named team lead in this conversation. If the lead is
present, ask for the missing rules. Do not invent defaults or send messages.
