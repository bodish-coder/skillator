# Test suite for F121: Adaptive gauntlet-plan (suggest parallel or sequential)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pluginDir = Split-Path -Parent $here

$files = @(
    (Join-Path $pluginDir 'commands\gauntlet-plan.md'),
    (Join-Path $pluginDir 'host-commands\antigravity\gauntlet-plan\SKILL.md'),
    (Join-Path $pluginDir 'host-commands\cursor\gauntlet-plan.md'),
    (Join-Path $pluginDir 'host-commands\gemini\gauntlet-plan.toml'),
    (Join-Path $pluginDir 'host-commands\opencode\gauntlet-plan.md'),
    (Join-Path $pluginDir 'host-commands\pi\gauntlet-plan.md')
)

$marathonRef = Join-Path $pluginDir 'skills\relay-morpheus\references\marathon.md'

$passCount = 0
$failCount = 0

function Assert-Condition([bool]$cond, [string]$msg) {
    if ($cond) {
        $script:passCount++
    } else {
        $script:failCount++
        Write-Host "FAIL: $msg" -ForegroundColor Red
    }
}

Write-Host "Testing F121 requirements on gauntlet-plan commands..."

foreach ($f in $files) {
    $rel = $f.Substring($pluginDir.Length + 1)
    $content = [IO.File]::ReadAllText($f)

    # 1. Must specify adaptive suggestion when invoked without arguments instead of silently defaulting
    Assert-Condition ($content -match 'without arguments' -or $content -match 'No arguments') `
        "$rel specifies behavior when invoked without arguments"
    
    # 2. Must analyze open eligible tickets
    Assert-Condition ($content -match 'eligible tickets' -or $content -match 'open eligible') `
        "$rel mentions analyzing eligible tickets"

    # 3. Must compute file disjointness from bodies/history
    Assert-Condition ($content -match 'file disjointness' -and ($content -match 'bodies' -or $content -match 'history')) `
        "$rel mentions computing file disjointness from ticket bodies/history"

    # 4. Must identify tickets that can run in parallel without conflict
    Assert-Condition ($content -match 'parallel worktrees' -or $content -match 'without file conflicts' -or $content -match 'without conflict') `
        "$rel mentions identifying parallel worktrees without file conflicts"

    # 5. Must suggest recommended parallel grouping (or sequential) with confirmation choice
    Assert-Condition (($content -match 'recommended parallel' -or $content -match 'suggest') -and ($content -match 'confirmation choice' -or $content -match 'choice')) `
        "$rel suggests recommended grouping with confirmation choice before generating plan"

    # 6. Must preserve F112 table and syntax
    Assert-Condition ($content.Contains('| `parallel 2`, `2` | parallel, capped | at most 2 file-disjoint tickets | 2 |')) `
        "$rel preserves F112 mode table row"
    Assert-Condition ($content.Contains('say it is not an option and stop')) `
        "$rel preserves invalid argument rejection"
}

Write-Host "Testing F121 requirements on marathon.md..."
$mContent = [IO.File]::ReadAllText($marathonRef)

Assert-Condition ($mContent -match 'Adaptive marathon-plan' -or $mContent -match 'Adaptive planning') `
    "marathon.md has Adaptive marathon-plan section"
Assert-Condition ($mContent -match 'file disjointness') `
    "marathon.md explains file disjointness"
Assert-Condition ($mContent -match 'ticket bodies' -and $mContent -match 'history') `
    "marathon.md references ticket bodies and history"
Assert-Condition ($mContent -match 'confirmation choice') `
    "marathon.md mentions confirmation choice before generating plan"
Assert-Condition ($mContent.Contains('### Mode - sequential or parallel (F112)')) `
    "marathon.md retains F112 section"

Write-Host "Testing F212 requirements (priority and owner words)..."
function Get-HostCopies([string]$name) {
    @(
        (Join-Path $pluginDir "commands\$name.md"),
        (Join-Path $pluginDir "host-commands\antigravity\$name\SKILL.md"),
        (Join-Path $pluginDir "host-commands\cursor\$name.md"),
        (Join-Path $pluginDir "host-commands\gemini\$name.toml"),
        (Join-Path $pluginDir "host-commands\opencode\$name.md"),
        (Join-Path $pluginDir "host-commands\pi\$name.md")
    )
}
foreach ($name in @('gauntlet-plan', 'pending-sentinel')) {
    foreach ($f in (Get-HostCopies $name)) {
        $rel = $f.Substring($pluginDir.Length + 1)
        $content = [IO.File]::ReadAllText($f)
        Assert-Condition ($content.Contains('`p1 p2`') -and $content.Contains('`p1-p2`')) "$rel names the priority words"
        Assert-Condition ($content.Contains('`sher` or `@sher`')) "$rel names the owner words"
        Assert-Condition ($content.Contains('--priority') -and $content.Contains('--owner')) "$rel maps the words to ticket-meta pick flags"
        Assert-Condition ($content.Contains('named in the arguments')) "$rel reports a named-owner pick"
        Assert-Condition ($content.Contains('SKILLATOR_PICK_OWNERS')) "$rel carries the permission to the chain"
        Assert-Condition ($content -match 'not an\s+option') "$rel keeps the not-an-option stop"
        Assert-Condition ($content.Contains('Remove-Item Env:SKILLATOR_PICK_OWNERS') -and $content.Contains('per call')) "$rel passes the permission per call, removed in the same PowerShell line"
        Assert-Condition (-not $content.Contains('$env:SKILLATOR_PICK_OWNERS = ')) "$rel never sets the permission for the session"
        Assert-Condition ($content.Contains('cleared when the run ends')) "$rel says the permission is cleared when the run ends"
        Assert-Condition ($content.Contains('the first `. Pn;`, `. Pn,` or `. Pn.` on its line') -and $content.Contains('(any case)')) "$rel reads priority as tickets-zordon does"
        Assert-Condition (-not $content.Contains('leading its body')) "$rel drops the old leading-Pn wording"
        Assert-Condition ($content.Contains('is written with its `@`')) "$rel says a priority- or ID-like handle needs its @"
    }
}
foreach ($f in (Get-HostCopies 'gauntlet-run')) {
    $rel = $f.Substring($pluginDir.Length + 1)
    $content = [IO.File]::ReadAllText($f)
    Assert-Condition ($content.Contains('PLAN.owners')) "$rel honors a saved plan's named owners"
    Assert-Condition (-not $content.Contains('--priority')) "$rel takes no priority words (ruling 3)"
    Assert-Condition ($content.Contains('Remove-Item Env:SKILLATOR_PICK_OWNERS') -and $content.Contains('cleared when the run ends')) "$rel passes the saved owners per call"
    Assert-Condition ($content.Contains('ticket-meta coded <ID>') -and -not $content.Contains("verify-shifu next'")) "$rel lands with ticket-meta coded (F216)"
    Assert-Condition (-not $content.Contains("RM board <ID> '%'")) "$rel no longer lands with a bare board flip"
}
Assert-Condition ($mContent.Contains('PLAN.owners') -and $mContent.Contains('SKILLATOR_PICK_OWNERS')) "marathon.md carries the saved owner permission"
Write-Host "Testing F213 requirements (closing verify-shifu pass)..."
foreach ($name in @('gauntlet-plan', 'gauntlet-run')) {
    foreach ($f in (Get-HostCopies $name)) {
        $rel = $f.Substring($pluginDir.Length + 1)
        $content = [IO.File]::ReadAllText($f)
        Assert-Condition ($content.Contains('verify-shifu') -and $content.Contains('F213')) "$rel carries the closing verify-shifu pass"
        Assert-Condition ($content.Contains('Coded `[c]`')) "$rel lands each ticket in Coded (F216)"
    }
}
foreach ($f in (Get-HostCopies 'gauntlet-run')) {
    $rel = $f.Substring($pluginDir.Length + 1)
    $content = [IO.File]::ReadAllText($f)
    Assert-Condition ($content.Contains('verify-shifu: <n> verified - <p> PASS, <f> FAIL, <o> OWNER - report: <path>')) "$rel names the end-report line"
    Assert-Condition ($content.Contains('before the push question')) "$rel places the pass before the push question"
}
foreach ($f in (Get-HostCopies 'pending-sentinel')) {
    $rel = $f.Substring($pluginDir.Length + 1)
    Assert-Condition (-not [IO.File]::ReadAllText($f).Contains('ticket-meta verify')) "$rel runs no closing verify-shifu pass (F213)"
}
Assert-Condition ($mContent.Contains('### After the last phase: verify-shifu (F213)')) "marathon.md has the verify-shifu section"
Assert-Condition ($mContent.Contains('{shifu: true, repo') -and $mContent.Contains('shifu.mjs report')) "marathon.md names the Workflow call and the report"
$tContent = [IO.File]::ReadAllText((Join-Path $pluginDir 'skills\relay-morpheus\templates\marathon-workflow.js'))
Assert-Condition ($tContent.Contains("{ title: 'Verify'")) "the template's meta shows the Verify phase"
Write-Host "Total passes: $passCount, failures: $failCount"
if ($failCount -gt 0) {
    exit 1
}
exit 0
