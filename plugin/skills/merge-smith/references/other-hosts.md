## Other hosts

Sonnet/Fable/Opus and the Agent tool above are the **Claude Code** defaults. On
Cursor, Codex, Antigravity, Pi, or Prime Agent, map through `PLATFORMS.md` (beside the
installed skills, or at the repo/plugin root): branch analysis → **cheap tier**,
conflict classification → **build tier**, trivial conflicts → **cheap tier**,
semantic conflicts *decided* (and second-reviewed, and reconcile failures diagnosed)
by **the deep tier** — the `deep` row of `PLATFORMS.md` §Role tiers, never a slug
copied here — then *applied* in the main session, with verification failures and
rework on the **build tier**. Where the host has only one top tier, it does both. No delegation available → resolve semantic
conflicts in-session and say so; never hand them to a cheaper agent. Where
the host can't run analysis agents in parallel, analyse branches sequentially and
write each summary to the merge log as you go — slower, same result. The approval
gates (verification, push/PR) do not relax on any host.
