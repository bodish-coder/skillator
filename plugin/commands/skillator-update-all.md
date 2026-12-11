---
description: "Update skillator and the ops board to the latest pushed version: the Claude Code plugins, then every other host via the installer"
argument-hint: "[clone path]"
---

Update skillator and its ops board to the latest pushed version, on every host this machine has.
Arguments: `$ARGUMENTS` (optional: the path to a skillator git clone, used as the source in step 2).
Never push, never edit any repo's TICKETS.md, never guess or search the disk for a path.

1. **Claude Code, every profile** - only when `claude` is on PATH. `<mkt>` is the part after `@`
   of `skillator@<mkt>` (this repo's marketplace is `skillator`). The helper is
<!-- host-section:helper -->
   `practice/scripts/claude-profiles.mjs` in this plugin's folder (the install path of
   `skillator@<mkt>` in this profile's `claude plugin list --json`, read before any update);
<!-- /host-section:helper -->
   it needs `node`. It finds every Claude profile as `ops --status` does (`~/.claude`,
   `~/.claude-*`, the `claude` lines of `~/.skillator/profiles`; a hidden `-` profile is still
   updated - hiding is only a status-display choice) and treats profiles whose `plugins` folder
   links to the same real folder as one install, updated once and reported with every profile
   sharing it.
   - `node "<helper>" plan --mkt <mkt>` - read-only; show its lines: `update` (skillator
     installed, user and project scope), `skip` (not installed - never install it, or no plugins
     folder).
   - `node "<helper>" update --mkt <mkt>` - per install, with that profile's `CLAUDE_CONFIG_DIR`:
     `claude plugin marketplace update <mkt>` (with `CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS=600000`
     unless already set - the full re-clone outlasts the 120 s default), then
     `claude plugin update <id> --scope <scope>` for skillator and ops-board where listed; a
     project-scope install runs from its project path, and one it cannot reach is reported with
     that path. It then lists again and compares each version with the newest marketplace copy it
     saw: `OK`, `BEHIND` (with the reason: stale marketplace / refresh failed, or update failed),
     `FAILED`, or `UNVERIFIED` (every refresh failed). Exit 1 when any row is not `OK`. A `BEHIND`
     row is never reported as updated.
   A failure that asks to confirm a marketplace-declared command → stop and show it to the user;
   never pass `-y` on your own. No `node` → say so, and run the same commands by hand for this
   profile only. Keep every row for step 5.
2. **Source for the other hosts** - the first of these that exists, and say which:
   a. the path in the arguments, if given;
<!-- host-section:source-pointer -->
   b. a source pointer the installer left: the one line in `.skillator-source` beside the skills
      in `~/.codex/skills`, `~/.cursor/skills`, `~/.pi/agent/skills`, `~/.gemini/config/skills`,
      `~/.gemini/skills`, `~/.gemini/antigravity-cli/skills` or `~/.config/opencode/skills` - the dir
      it last installed from, used only if it still holds both installers; skip a pointer whose
      path contains `/.skillator-update-source` or `\.skillator-update-source` (a scoped
      /skillator-update's private checkout, not the user's clone);
<!-- /host-section:source-pointer -->
   c. Claude Code's plugin after step 1: the `installPath` of `skillator@<mkt>` in
      `claude plugin list --json`, when it holds `install.sh` and `install.ps1`;
   d. ask the user for a skillator clone's path. Headless or no answer → stop and say
      `source: none found`.
   Resolve the installer directory: use the selected source itself if it holds both `install.sh`
   and `install.ps1`, otherwise its `plugin/` child if that holds both; neither → report and stop.
   Retain this installer directory as `<src>` (also the `.skillator-source` value); do not replace
   it with the checkout root. Run `git -C <src> rev-parse --show-toplevel` to detect checkout
   membership, including a plugin subdirectory or linked worktree whose `.git` is a file.
   Success → use its output as `<checkout-root>` and run `git -C <checkout-root> pull --ff-only`.
   Pull fails (diverged, dirty, no upstream): never merge, reset, stash or force. From a., c. or
   d. → report it and stop before installation. From b. the pointer is a hint, not an order →
   say the pull failed and go on to c. If c. resolves to the directory of the failed b. checkout,
   report it and stop: the fallback must be a different directory. A confirmed nongit cache
   proceeds without pulling; missing Git or any other lookup error → report and stop, not a
   cache fallback.
   Re-check both installers in the retained `<src>` after pulling; either missing → report and stop.
   Stale pointer - only when the source came from b.: after the pull, or for a nongit cache, read
   the `version` in `<src>/.claude-plugin/plugin.json`. Still older than the newest Claude Code
   skillator version from step 1 → skip the pointer, say so, and go on to c. - never a downgrade. With no
   skillator version in step 1 (no `claude`, or skillator not listed) there is nothing to
   compare: use the pointer and say so.
3. **Re-run the installer** from that source, for codex, cursor, gemini, agy, pi, opencode and the
   Antigravity IDE's ops board: on Windows
   `powershell -NoProfile -ExecutionPolicy Bypass -File "<src>/install.ps1" -Force`, elsewhere
   `sh "<src>/install.sh" --force`. A non-zero exit → show the last lines of its output and stop.
   The installer **always** ends with Codex hook re-trust on every Codex profile
   (`node <src>/practice/scripts/codex-trust-hooks.mjs --all-homes`: `.codex`, `.codex-*`,
   and `codex` lines in `~/.skillator/profiles`) so "plugin contents changed; hook approval
   required" does not stick after update. Confirm the install log has a `hooks Codex:` /
   `codex-trust-hooks` line; if missing, run that `node … --all-homes` command once yourself
   and report its output. Restart live Codex sessions after trust rewrites.
4. **Muse** - handled by the installer in step 3; do not repeat installation afterward.
   The installer verifies the installed version against `<src>/.muse-plugin/plugin.json`.
   For enabled user-level native-local installs it also verifies the selected source path,
   migrating from an older cache when needed without deleting plugin data. Marketplace
   installs retain their provenance; a stale version is an error requiring manual attention,
   never permission to convert to a local install. Disabled or unsupported scopes stop safely.
   The shell installer's Muse integration requires Node for JSON validation; other host skill
   copying does not. Missing Muse is skipped: report `Muse: not installed/skipped`, not updated.
   Report the installer's verified Muse version/source, or its failure; do not infer success
   from step 2's source version. If old version was not captured, report `unknown`.
   Runtime capabilities awaiting approval → show `muse plugins approve skillator` to the user,
   never execute approval automatically. A verified version does not imply runtime approval.
5. **Report** one table: host, old -> new version (Claude Code: one row per install from step 1,
   naming its profiles and its status - `BEHIND` stays `BEHIND`; Muse: verified result from step 4;
   other hosts' new: `version` in
   `<src>/.claude-plugin/plugin.json`, or `<src>/plugin/.claude-plugin/plugin.json` when `<src>` is a
   clone root; old: step 1's list for Claude Code, else that file in the
   dir `.skillator-source` named before step 3 rewrote it, else `unknown`), what was written.
   Claude Code updated → say "restart Claude Code to load it"; the other hosts read the new
   files on their next session.
