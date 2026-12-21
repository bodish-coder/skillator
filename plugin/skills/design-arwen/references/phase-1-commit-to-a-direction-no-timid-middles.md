## Phase 1 — Commit to a direction (no timid middles)

Pick **one** aesthetic lane and execute with precision. Bold maximalism and refined
minimalism both win — the enemy is the evenly-hedged middle. Match the lane to the
domain: daily-use tools default dense-quiet-scannable; portfolios/campaigns/games can
be expressive. Never force a landing-page hero onto a tool.

**Name a real reference before committing** — "Klim-style specimen", "Vercel pure-black
monochrome", "1970s terminal manual". Unnamed ambition collapses into beige.

**Let the user pick the look from mocks.** Before committing the lane on a `build` or
`redesign`, or when `improve` is asked for a mock, offer the **style menu** in
[references/styles.md](references/styles.md): Spatial UI, Bento grid, Maximalism, Liquid
glass, Glassmorphism, Brutalism, Minimalism and Skeuomorphism, plus the futuristic family
(Tactical HUD, Radial reactor HUD, Neon alert, Holo-table console, Cockpit line-art,
Bio-holographic, Hard-sci-fi ops panel, Neural network). Show all sixteen, mock each
style the user picks, and build only the one they choose. Skip the menu when the
direction is already pinned. Skip it too when nobody is there to answer, but still pick
one of the sixteen yourself and name it on the `Chose for you:` line (`style <name>`).
That line is the menu the user did not get to see, so write it as the offer: "Style:
Minimalism, my pick from the sixteen. Name another (Spatial UI, Bento grid, …) and I'll
mock it."

**Color strategy** (choose *before* colors), on the commitment axis:
Restrained (tinted neutrals + one accent ≤10%) · Committed (one saturated color 30–60%) ·
Full palette (3–4 named roles) · Drenched (the surface *is* the color).
Use **OKLCH**. Tint neutrals 0.005–0.015 toward the brand hue when it builds cohesion —
plain grey is valid; default-warm never is.
Keep the palette multi-dimensional — a UI drowned in one hue family reads uncommitted.
Modular type scale **≥1.25 ratio** (flat ~1.1 reads timid) — except product UI (above).

**Font selection is where generic dies.** Procedure: (1) write three *physical-object*
voice words ("warm and mechanical and opinionated", not "modern"); (2) list the fonts you'd
reach for by reflex and **reject any on the ban list**; (3) pick the font-as-object from a
real catalog (museum caption, diner receipt); (4) if the final pick matches your reflex,
start over. Pair on a *contrast* axis (serif+sans, geometric+humanist) or one family across
weights — never two near-identical sans.

**The product register's system-sans exemption waives this whole procedure** — it does not
send you round it again. Steps 1–4 have exactly one legal answer once the exemption
applies, so step 4 would loop forever: take `system-ui` / Inter / SF Pro, say in one line
that the product register chose it, and move on. Run the procedure only when you are
picking a display or brand face on top.

**The reflex-reject list is not in this file — read `references/anti-slop.md`**, the shared
design floor beside the installed skills (`../references/anti-slop.md`, else
`../../references/anti-slop.md`; see the *Shared floor* note below). §1 is the banned
typefaces and the four exemptions, §3 the `†` contested markers and the conflict rule.
One arwen-specific exemption to hold in mind: the **product register permits a familiar
system sans** for body text (Phase 0.2) where the floor's list would otherwise bite.

**Category-reflex check (two altitudes) — brand register only.** *First-order* — could
someone guess your theme+palette from the **category alone**? Rework. *Second-order* —
could they guess it from **category + the obvious anti-reference** ("AI tool that's *not*
SaaS-cream → editorial-typographic"; "fintech that's *not* navy-gold → terminal-dark")?
Rework until neither is guessable.

**In the product register this check is off, and that is not a concession.** Phase 0.2
says familiarity is a feature and `critique.md` forbids marking a conventional dashboard
down for being conventional; "unguessable from the category" pulls the opposite way, and
on a settings screen the two cancel and you ship generic-with-a-motif believing you
failed. **A settings screen a Linear user would recognise instantly is a correct outcome.** What replaces it: the signature must be **one systematic UX device**, not an
aesthetic — a status grammar, a reimagined component, a consistent way of showing
pending-vs-saved — applied everywhere that state occurs and defensible in a sentence. If
you cannot name that one device, you have no signature; a new hue is not one. Judge it by
"does this make the product easier to read at a glance", never by "would a competitor's
screenshot pass for mine" (in this register it usually would, and should).

**The three saturated AI looks — defaults, not choices.** Each is legitimate *when the
brief asks for it*, and a tell when it appears anyway: (1) cream/sand body (OKLCH
L 0.84–0.97, C<0.06, hue 40–100, regardless of the token name — `--paper`, `--linen`,
`--bone` are tells in themselves) + high-contrast serif display + terracotta accent (near
#D97757 ≈ oklch 0.67 0.13 39); (2) near-black (an untinted #0B0B0B / #111 counts) + one
acid-green or vermilion accent; (3) broadsheet — hairline rules,
zero radius, dense newspaper columns. **The named reflex-reject lane is
"editorial-typographic"** — italic display serif + small mono labels + ruled rules +
monochrome, no imagery. Carry warmth via accent + type + imagery, not body bg.
Where the brief *pins* a direction, the brief always wins, including when it asks for one
of these.

---
