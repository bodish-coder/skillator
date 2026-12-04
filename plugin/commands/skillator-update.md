---
description: "Update Skillator and Ops Board for the current CLI profile only"
---

Update Skillator for the CLI and profile running this command.<!-- host-section:arguments --><!-- /host-section:arguments --> Never update a different host or profile. Never push or edit a ticket board.

<!-- host-section:profile -->
This entry point runs in Claude Code. Use its effective `CLAUDE_CONFIG_DIR` (default `~/.claude` only for the default profile). Run its own `claude plugin list --json` with that profile selected. Verify the Skillator and Ops Board entries belong to this profile before writing. If a listed user installation points at another profile, stop and report the shared installation. Use the listed marketplace and the applicable installation scope. Refresh that marketplace with `CLAUDE_CODE_PLUGIN_GIT_TIMEOUT_MS=600000` unless it is already set (the full re-clone outlasts the 120 s default), then run `claude plugin update <id> --scope <scope>` for installed Skillator and, if installed, Ops Board. Stop for any marketplace command confirmation. Verify the new versions with the same profile and report that a restart is required. Compare each new version with that plugin's `version` in the marketplace copy's `.claude-plugin/marketplace.json` (the marketplace's `installLocation` in this profile's `plugins/known_marketplaces.json`): lower -> report it `BEHIND` (update failed), never as updated. A failed refresh leaves that copy stale -> report the versions as unverified (marketplace refresh failed), never as current. This completes the Claude Code update.
<!-- /host-section:profile -->

<!-- host-section:records -->
Stop here: Claude Code updates only through its plugin manager. Do not clone, pull or run an installer.
<!-- /host-section:records -->
