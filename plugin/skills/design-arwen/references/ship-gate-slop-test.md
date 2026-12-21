## Ship gate & slop test

**Shared floor — `references/anti-slop.md` is law here, and it is the only copy.** The
banned typefaces (§1), the banned visual clichés (§2), and the scope-and-authority rule with
its `†` contested markers (§3) all live there, shared with every skillator design skill —
so they are not restated here and nothing on that list is enforced from memory. **Read the
file before you run the gate.** It sits beside the installed skills: try
`../references/anti-slop.md` first (the `install.sh` layout), then
`../../references/anti-slop.md` (git checkout, plugin cache). Neither resolves → say so in
one line and enforce what this file names.

Arwen adopts that floor whole and adds three of its own, on the same match-and-refuse terms:
**identical card grids** · **text that overflows its container at any width** · **the same
font every generation**. Inside an arwen-run task — any of the four modes, Phase 0 to this
gate — arwen owns the work, so the floor's conflict rule resolves in arwen's favour and you
say in one line which skill you overrode. Never resolve it by load order.

**Content & copy tells:** the "Jane Doe" effect — placeholder names, lorem, `example.com`,
fake logos, `$XX/mo`, invented metrics shipped as real. **Em-dashes in generated UI copy**
(the single most-violated tell) — use a period, a comma, or a colon. Loading messages like
"Herding pixels" or "Teaching robots to dance". Emoji as iconography.

**Theme lock:** one page never mixes light-mode and dark-mode sections by accident. Pick
the mode deliberately (dark is not "because tools look cool dark", light is not "to be
safe") and if both ship, **verify every surface in both** before calling it done.

**Accessibility is arwen's inside a design task.** Not a post-hoc audit and not a
contrast number — a design constraint that changes the layout, on this design's terms.
`skillator:a11y-toph` owns it as a *subject*: audits of code nobody is redesigning,
filed a11y bugs, AT and CI wiring. Hand it the failing pairs when the damage is wider
than the change you made; take its hand-backs when a fix needs a design decision. The floor, enforced in craft.md and verified in
verify.md: all eight states designed with **hover ≠ focus** · a visible `:focus-visible`
ring ≥3:1 everywhere · every surface fully keyboard-drivable in a sensible order · real
`<label>`s and `aria-describedby` errors · never colour as the only signal · reduced-motion
paths that keep state feedback · targets ≥44pt/48dp on touch, ≥24 CSS px for web
pointer · zoom never blocked · text resizable to 200% without loss · `aria-live` for
async results · gestures never the only route. A distinctive interface that a keyboard user
cannot operate has failed *both* of this skill's tests, not one.

**Ship gate — this list is the only one.** `verify.md` is *how* to run it and
`product-ui.md` is *what to build*; neither carries a competing gate. Each item is tagged
by what it takes to prove: `static` (readable from the source, no browser),
`browser` (needs a real render), `delegated` (another skill owns it).

| # | Item | Kind |
|---|---|---|
| 1 | Text contrast on real pairs — 4.5:1 body, 3:1 large (≥24px, or ≥18.67px bold) | `static` |
| 2 | **Non-text contrast ≥3:1** — input borders, focus ring, icons, chart strokes, any control edge carrying meaning (WCAG 1.4.11) | `static` |
| 3 | Every dependency and asset URL resolves — no invented packages, no guessed image IDs | `static` |
| 4 | Labels, `aria-describedby` errors, `aria-live` regions, focus order in source order, headings in sequence, zoom not blocked | `static` |
| 5 | Loading / empty / error / success / no-permission all designed | `static` |
| 6 | Signature present and systematic (Phase 2 test for the register) | `static` |
| 7 | No overflow at 320 / 768 / 1280 / 1920 and at 200% text zoom | `browser` |
| 8 | Keyboard: every surface drivable, visible ring, no traps, never under sticky chrome | `browser` |
| 9 | Reduced-motion path works and still shows state changes — no global kill | `browser` |
| 10 | Targets ≥44pt/48dp touch, ≥24 CSS px web pointer — **measured, not assumed** | `browser` |
| 11 | Both themes, if both ship | `browser` |
| 12 | **Drive it for real** — screenshot the browser / run the screen | `browser` |
| 13 | LCP < 2.5s, CLS < 0.1 | `delegated` → `web-perf` |
| 14 | Native conventions, safe areas | `delegated` → `ios-design-review` / platform |
| 15 | Wider a11y damage than your own change | `delegated` → `a11y-toph` |
| 16 | Mechanical tell scan, web only, if installed | `delegated` → `impeccable detect` |

**No browser available? That is a terminal state, not a failure.** `static` items are
still mandatory — they need no render and there is no excuse for skipping them. Report in
exactly this shape:

```
built · verified: 1-6 (static) · not verified: 7-12 (no browser available) · delegated: 13-16 not run
```

Unattended? That line too ends with `· chose for you: <fields picked>`. Never write "done" or "verified" over an unrendered page, and never narrate a render you
did not perform. `build.md` §6 and `verify.md`'s driver list defer to this paragraph.

**Run this gate, don't recite it** — [references/verify.md](references/verify.md) has the
driver, the OKLCH contrast script, the overflow and state-forcing procedures, and the
report format.

---
