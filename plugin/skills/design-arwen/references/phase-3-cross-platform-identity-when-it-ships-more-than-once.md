## Phase 3 — Cross-platform identity (when it ships more than once)

One identity, **idiomatic per platform** — never a web layout stuffed into a phone.
- **Shared (travels everywhere):** palette, type *personality*, the signature, motion
  character, spacing rhythm, voice/copy.
- **Divergent (obeys the platform):** navigation model, control shapes, gestures,
  transitions, density, safe-area/status handling. An iOS tab bar and a web top-nav are
  *the same identity making different correct choices*.
- **Tokens are the bridge.** Name the theme + pin the font pairing, then define
  color/space/type/radius/motion as platform-agnostic tokens mapped to: CSS variables (web),
  Asset colors + Dynamic Type (iOS), theme resources (Android), a JS theme object (RN),
  a capability-tiered palette + glyph set (terminal).
- **Terminal is a platform too — CLI, TUI, tmux status.** It takes a cell grid instead
  of a canvas and no font of your own, so identity moves to glyph vocabulary, density and
  alignment. Read [references/terminal.md](references/terminal.md) before designing one.

---
