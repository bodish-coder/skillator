# Local consolidation, 24 December 2026

Destination main at e97138b0. Temporary branch integration/all-local-20261224. No push.

The September recovery was already staged in isolation when merge-smith was requested. The team guide follows it. The two sources share no changed paths. The recovery has high risk because the installer layout changed. The guide has low risk.

All detached tips and the ccr and sif branches are already ancestors of main. The F310 patch matches the integrated patch by SHA-256. The detached F306 row is an older pending copy of a verified ticket.

## Proposed resolutions for a773e433

Independent reviewers checked the installer, harness, ticket and Taskwork changes. The main session applied the candidate. No migration paths or root build script. No board change.

| Path | Source lines | Class | Take | Reason |
|---|---|---|---|---|
| PLATFORMS.md | 55 | semantic | destination | Current platform guide moved under plugin and reflects later probes |
| TICKETS.md | 65 | semantic | destination | A33 completed |
| TICKETS.md | 90 | semantic | destination | A58b completed |
| TICKETS.md | 96 | semantic | destination | A62b completed |
| TICKETS.md | 99 | semantic | destination | A63b completed |
| TICKETS.md | 108 | semantic | destination | A71 archived and fix retained in Taskwork |
| TICKETS.md | 112,3 | semantic | destination | A73 superseded. The unrelated A74 is closed. Preserve the old rejected proposal in the handoff. |
| docs/handoffs/HANDOFF-2026-09-15-board-drain.md | 1,120 | clean | source | Archive original observations |
| install.ps1 | 23,4 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.ps1 | 39,2 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.ps1 | 49,38 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.ps1 | 101,5 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.sh | 29,13 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.sh | 43,3 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.sh | 52,6 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.sh | 64,6 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.sh | 78,2 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.sh | 123,42 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| install.sh | 180,7 | semantic | destination | Keep root launcher and current host-specific plugin installer. Do not revert shared-directory policy or change legacy Pi installation. |
| practice/scripts/baseline-harness.sh | 31,32 | semantic | destination | Current isolation and permission checks supersede preliminary notes |
| practice/scripts/baseline-harness.sh | 68,8 | semantic | destination | Current isolation and permission checks supersede preliminary notes |
| practice/scripts/selftest.sh | 20,2 | clean | source | Test Unicode and lowercase heading handling |
| practice/scripts/selftest.sh | 79,6 | clean | source | Test Unicode and lowercase heading handling |
| practice/scripts/taskwork.ps1 | 37,3 | semantic | both | Retain UTF-8 handling and apply case-sensitive task parsing |
| practice/scripts/taskwork.ps1 | 44 | semantic | both | Retain UTF-8 handling and apply case-sensitive task parsing |
| practice/scripts/taskwork.ps1 | 56 | semantic | both | Retain UTF-8 handling and apply case-sensitive task parsing |

## Stage 427 approved and merged at 7a241592

The source check fdb44818..a773e433 found eight paths. The handoff is identical. The seven reverse-patch exceptions below correspond to the hunk decisions above.

- FAIL M PLATFORMS.md and FAIL M TICKETS.md. Keep the updated platform guide and completed board records.
- FAIL M install.ps1 and FAIL M install.sh. Preserve the launchers, current host paths and default Pi install policy.
- FAIL M practice/scripts/baseline-harness.sh. The current plugin harness already handles isolation.
- FAIL M practice/scripts/selftest.sh and FAIL M practice/scripts/taskwork.ps1. The files moved under plugin. Checked the recovered lines in their new locations.

Compared the full destination tree by Git object ID and mode. Only the three intended paths differ. Removing the approved additions and case changes reproduces the two prior scripts. The Taskwork shell and PowerShell twin tests passed, including Unicode, task boundaries and review packets.

## Stage 428

Merge the guide from 3ebb5582. Verify the PDF object and README link.
Stage 428 merged at 72e6195b. Source reconciliation bd750154..3ebb5582 passed both paths. The guide blob matches and removing its link reproduces the old README exactly. Every other destination entry retained its Git object and mode.

## Verification and local delivery

Approved local verification. Windows Taskwork twin tests passed. Git for Windows sort and Node started in 6.4 s and 5.5 s, exceeding the 3 s validator probe and fixture timeouts. The same CI workflow on a Git archive of 72e6195b passed in local Ubuntu 24.04 with Node 22.23.4. Size, layout and hidden-content gates passed. Node passed 24/24 and validation passed 5/5 with no skipped or blocked checks. No remote push.
