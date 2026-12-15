# Rules - project

How this codebase is worked on, for everyone who pulls it. Committed with
the repo. rules-orko reads it at session start; rules-orko.sh add project
"<rule>" appends to it. A personal habit does not belong here - it goes to
~/.skillator/rules.md, which follows its owner and nobody else.

- Do not stop at 90% for 7-day quota; when 7-day quota reaches 97%, stop all agents and create a handoff (Ikran, 2026-11-02)
- Always bump the skillator version across all four manifests (.claude-plugin/marketplace.json, plugin/.claude-plugin/plugin.json, plugin/.muse-plugin/marketplace.json, plugin/.muse-plugin/plugin.json) before pushing (IkranActual, 2026-11-15)
- For Skillator release versions a.b.c, count the distinct tickets included in the release. For 1–2 tickets bump c. For 3–19 tickets bump b and set c to 0. For 20 or more tickets, or when the owner explicitly requests a major release, bump a and set b and c to 0. (IkranActual, 2026-12-05)
- The apps in this repo are skillator and ops-board. Use skltr as shorthand for skillator and opbd as shorthand for ops-board, including in ticket tags [app: skltr] and [app: opbd]. (IkranActual, 2026-12-05)
- before every push that lands product work, bump skillator and/or ops-board versions per the release bands and commit the release; never push product commits without a version bump (IkranActual, 2026-12-11)
- Whenever a user creates or plans a run, commit and push TICKETS.md and the run data (.skillator/run-*.md) to the repo so teammates see which runs are planned; on merge/pull conflicts, follow the same logic as tickets-zordon (merge disjoint additions as union, receiving branch keeps its ID, renumber colliding incoming IDs with (was <old>), never silently drop either side). (IkranActual, 2026-12-15)
