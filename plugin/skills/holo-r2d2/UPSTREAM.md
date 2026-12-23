# holo-r2d2 upstream

holo-r2d2 projects relay runs and designs. F302 adds **architecture diagram
mode** references by re-expressing ideas from the landscape port map — not by
installing upstream skills.

## Unpinned references

| Name | Repo | Watched paths | Absorbed commit | Absorbed | holo-r2d2 files / sections |
|---|---|---|---|---|---|
| excalidraw-diagram | `coleam00/excalidraw-diagram` | `SKILL.md` (when reachable) | landscape ref; pin with upstream-check | 2026-12-22 | `references/architecture-diagram-mode.md` (section build, diagrams argue); `references/render-and-look-architecture.md` (render-fix loop); `references/pattern-library.md` |
| blueprint-stark | _(planned skillator skill, not in repo)_ | — | landscape ref | 2026-12-22 | `references/architecture-diagram-mode.md` (free-form mode); `references/pattern-library.md` (extension note) |

## Modifications

- **Reframed, not copied.** No excalidraw or blueprint SKILL.md is vendored.
  Procedure is written in skillator voice and tied to existing `holo.mjs`
  outputs (`--design`, `--html`, `--svg`, `understand`).
- **blueprint-stark** remains a future dedicated skill; holo owns the shared
  render-and-look discipline until blueprint lands.

## Licence

| Source | Licence | Rule |
|---|---|---|
| coleam00/excalidraw-diagram | None (landscape 2026-12-17) | Owner allowed copy; re-express only in references — clear before public release |
| Understand-Anything (understand mode) | See existing holo attribution in `understand.mjs` | Unchanged by F302 |

When substantial text from an upstream file is absorbed later, paste the
upstream notice under a new `###` heading here, as `canvas-arwen/UPSTREAM.md`
does for MIT skills.