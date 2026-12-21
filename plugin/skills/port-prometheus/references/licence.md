# Licence triage

Read upstream `LICENSE`, `COPYING`, or README licence section **before** copying
bytes into `plugin/`.

## Allow (typical)

- MIT, BSD-2/3, Apache-2.0 — port with attribution; Apache-derived adaptations
  need a **Modifications** section per §4(b) (see design-arwen `UPSTREAM.md`).
- Public domain / CC0 — still record provenance in the manifest row.

## Stop and escalate

- GPL, AGPL, SSPL, or ambiguous "open source" with no SPDX — do not copy until
  the owner picks a clean-room or link-only strategy.
- Unknown or missing licence — treat as **no port**; link upstream in a plan doc only.

## Record

- Upstream repo URL and commit in the UPSTREAM.md row
- `## License` or `## Modifications` in the target manifest when required
- For skill bodies: skillator voice rewrite counts as adaptation — say what changed

The dry-run planner flags `licence: unknown` and exits non-zero.