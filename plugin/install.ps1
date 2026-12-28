# Install skillator skills into the global skills dir of every agent CLI found.
# Skips any skill a CLI already has (including Claude Code's plugin install).
#   .\install.ps1            install what's missing
#   .\install.ps1 -DryRun    show what it would do
#   .\install.ps1 -Force     refresh skills that are already installed
#   .\install.ps1 -Link      install as symlinks into this repo (stay live on git pull)
#   .\install.ps1 -SelfTest  install into a temp HOME and profile, check what was written; prints ok
#   .\install.ps1 -Force -TargetHost <host> -TargetProfile <absolute profile root>
#                            refresh that profile's skills, commands and board copy
#   -Profile <path>          the profile that gets `function ops` (default: your
#                            CurrentUserAllHosts profile) - there so a test never
#                            touches the real one; with no -Profile and a USERPROFILE
#                            that is not your user profile dir the step is skipped (B9)
# F54: /skillator-pending, /list-ticket-zordon, /engage-picard, /archive-zordon, /sync-zordon, /skillator-update, /team-messages and /pending-sentinel are written as each host's own command file (codex
# skills (F90), Gemini CLI commands, cursor commands, pi prompt templates, opencode commands,
# Antigravity skill-commands) from host-commands\<host>\, rewritten every run - see Write-Commands.
# Claude Code is left to its plugin install whenever one exists, -Force included.
# Skills already symlinked to this repo are left alone - they are always current.
param([switch]$DryRun, [switch]$Force, [switch]$Link, [switch]$SelfTest, [int]$OpsFontSize = 0,
      # B9: the default - SKILLATOR_DEFAULT_PROFILE stands in for $PROFILE so the selftest
      # can check a skipped default without the real profile in reach
      [string]$Profile = $(if ($env:SKILLATOR_DEFAULT_PROFILE) { $env:SKILLATOR_DEFAULT_PROFILE } else { $PROFILE.CurrentUserAllHosts }),
      # F204: after -Profile, so the old positional order (-OpsFontSize, -Profile) still binds
      [string]$TargetHost,
      [string]$TargetProfile)
# B12: with no [CmdletBinding()] an unknown switch lands in $args - refuse it before anything is written
$usage = 'usage: install.ps1 [-DryRun] [-Force] [-Link] [-SelfTest] [-Profile <path>] [-OpsFontSize <6-72>] [-TargetHost <host> -TargetProfile <absolute path>]'
if ($args) { [Console]::Error.WriteLine("unknown option: $args`n$usage"); exit 2 }
# as install.sh: an unknown host is one line plus usage and exit 2, never a parameter-binding error;
# exact, as install.sh's case (-cnotin: Pi is not pi)
if ($TargetHost -and $TargetHost -cnotin 'codex','cursor','gemini','agy','antigravity','pi','opencode','claude-code','muse') {
  [Console]::Error.WriteLine("unknown target host: $TargetHost`n$usage"); exit 2
}
if ($OpsFontSize -and ($OpsFontSize -lt 6 -or $OpsFontSize -gt 72)) { [Console]::Error.WriteLine("ops font size must be 6..72, got $OpsFontSize`n$usage"); exit 2 }

$ErrorActionPreference = 'Stop'
if ([bool]$TargetHost -ne $PSBoundParameters.ContainsKey('TargetProfile') -or ($TargetHost -and -not $TargetProfile) -or
    ($TargetHost -and ($SelfTest -or $OpsFontSize -or $PSBoundParameters.ContainsKey('Profile')))) {
  [Console]::Error.WriteLine($usage); exit 2
}
# Test-FsRoot <path>: a drive or UNC share root (C:\, \\server\share). Both sides trimmed:
# GetPathRoot('\\server\share') has no trailing slash while C:\ has one. String-only, so it
# runs before any Test-Path (a missing share would only time out).
function Test-FsRoot([string]$path) {
  $full = try { [IO.Path]::GetFullPath($path).TrimEnd('\', '/') } catch { return $false }
  return [string]::Equals($full, [IO.Path]::GetPathRoot($full + '\').TrimEnd('\', '/'), [StringComparison]::OrdinalIgnoreCase)
}
# as install.sh: a bad target is one line on stderr and exit 2, not a thrown error
function Stop-Target([string]$message) { [Console]::Error.WriteLine($message); exit 2 }
if ($TargetHost) {
  # A254: a drive or UNC path on Windows; pwsh on Linux/macOS takes a POSIX one
  $posixHost = $PSVersionTable.PSEdition -eq 'Core' -and -not $IsWindows
  $absolute = if ($posixHost) { [IO.Path]::IsPathRooted($TargetProfile) } else { $TargetProfile -match '^(?:[A-Za-z]:[\\/]|[\\/]{2})' }
  if (-not $absolute) { Stop-Target 'TargetProfile must be an existing, absolute profile directory' }
  if (Test-FsRoot $TargetProfile) { Stop-Target 'TargetProfile must be a profile directory below the filesystem root' }
  if (-not (Test-Path -LiteralPath $TargetProfile -PathType Container)) { Stop-Target 'TargetProfile must be an existing, absolute profile directory' }
  $TargetProfile = (Get-Item -LiteralPath $TargetProfile -Force).FullName
  if (Test-FsRoot $TargetProfile) { Stop-Target 'TargetProfile must be a profile directory below the filesystem root' }
  # as install.sh: C:\x\ is C:\x, or pi's "$piAgent\skills" check never matches its dest
  $TargetProfile = $TargetProfile.TrimEnd('\', '/')
}
$src = Join-Path $PSScriptRoot 'skills'
$selfPath = $PSCommandPath
$pluginVersion = try { "$(([IO.File]::ReadAllText([IO.Path]::Combine($PSScriptRoot, '.claude-plugin', 'plugin.json')) | ConvertFrom-Json).version)".Trim() } catch { '' }

$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { "$HOME\.codex" }
# F67: opencode's config dir - $env:XDG_CONFIG_HOME\opencode when that is set, else
# %USERPROFILE%\.config\opencode (opencode 1.19.4 `debug paths`: on Windows its home is
# USERPROFILE, a changed HOME is ignored); skills in <config>\skills, commands in
# <config>\commands\<n>.md
$ocHome = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
$ocConfig = if ($env:XDG_CONFIG_HOME) { Join-Path $env:XDG_CONFIG_HOME 'opencode' } else { "$ocHome\.config\opencode" }
$cursorConfig = "$HOME\.cursor"
$piAgent = "$HOME\.pi\agent"
$geminiConfig = "$HOME\.gemini"
$claudeConfig = "$HOME\.claude"

# host -> marker dir proving the CLI is installed + the global skills dir(s) to fill.
# A73: no row for the shared ~/.agents/skills dir - every host that reads it also
# reads its own dir filled here, so it only registered each skill twice (codex does
# not dedupe; Gemini CLI lets the shared copy win). See install.sh for the measurements.
$targets = [ordered]@{
  # keep in sync with install.sh, which carries the reasoning for each path.
  'claude-code' = @{ Marker = "$HOME\.claude"; Dests = @("$HOME\.claude\skills") }
  'cursor'      = @{ Marker = "$HOME\.cursor"; Dests = @("$HOME\.cursor\skills") }
  'codex'       = @{ Marker = $codexHome;       Dests = @("$codexHome\skills") }
  'antigravity' = @{ Marker = "$HOME\.gemini"; Dests = @("$HOME\.gemini\config\skills", "$HOME\.gemini\skills", "$HOME\.gemini\antigravity-cli\skills") }
  'pi'          = @{ Marker = "$HOME\.pi";     Dests = @("$HOME\.pi\agent\skills", "$HOME\.pi\skills") }
  'opencode'    = @{ Marker = $ocConfig;        Dests = @("$ocConfig\skills") }
}

# Claude Code can also have them via the plugin marketplace - that counts as installed.
$pluginDirs = @(Get-ChildItem -LiteralPath "$claudeConfig\plugins" -Recurse -Depth 3 -Directory `
                  -Filter 'skillator' -ErrorAction SilentlyContinue)

$skills = @(Get-ChildItem $src -Directory)
# Ordinal sort, the order install.sh uses under any locale - so the manifest is the
# same bytes and the output lines come in the same order.
[string[]]$shipped = @($skills | ForEach-Object { $_.Name })
[IO.DirectoryInfo[]]$skillArr = $skills
[Array]::Sort($shipped, $skillArr, [StringComparer]::Ordinal)
$skills = @($skillArr)

# A96: a skill dir this script copies gets an ownership marker (.skillator-owned), and
# each skills dir a manifest (.skillator-installed). The v2 marker hashes every file.
# Retired copies are removed only while every byte and filename matches, or when
# they are verified links into this repo. Unverifiable legacy copies are retained.
$manifest = '.skillator-installed'
$owned = '.skillator-owned'
# Every name this repo shipped and has since dropped - keep in sync with install.sh.
$legacy = @('a11y-proof','brainstorm-build-lite','brainstorm-build-mid','brainstorm-build-prime',
  'deploy-wizard','func-ui','handoff','handoff-resume','handoff-watch','live-build','merge-prep',
  'merge-agent','r2d2-relay','replicator-agent','screenshot-loop','sherlock-codes','spec-trace',
  'ticket-master','tui-proof','relay','dev-alfred','ticket-checker','skillator-brainstorm-build',
  'skillator-brainstorm-build-lite','skillator-brainstorm-build-mid',
  'skillator-brainstorm-build-prime','skillator-deploy-wizard','skillator-design-arwen',
  'skillator-func-ui','skillator-handoff','skillator-handoff-resume','skillator-merge-agent',
  'skillator-merge-prep')
# first 16 hex of sha256 (CRs stripped) of every committed version of every legacy SKILL.md
$legacyHashes = @(
  '0009e598c9887d2e','0327c5edb2681ae4','08b432f4c65c6135','0bedc2fa45a45931','0cb23bc0b96941a1','0ea43dea3c62ec7d',
  '0ecac5c2a0a3e71f','1107311baf373879','112d37f54dd83705','12acc44be0dc0153','1319e84408b0646d','15f537bf3b456993',
  '161d9927d9d69785','1b18effb2fa1982a','1e1c6b7b884a65e2','1e5762879ac88933','222687335a01c6fb','2244a525c048db19',
  '230ceb1aef744128','264e7c4f9886f1b2','274a48ec314681c0','27f9be5222bd411e','2ceae32c8ea1b722','2fbf2ba065397b8d',
  '32d5f13dc1c55ec5','33a478f1c4f6b52d','36fd905f1b402683','39abb1cb448388af','3bc0624a4c57c0c8','3df7c34ff7b73bf8',
  '404be36ebda47aa9','425d42785f00a61c','450beb828bb84a77','476b7af1867c4e60','4b4b9ff6c1fc065f','4bf4cd2e965d2f04',
  '4bfb87bf5b86e219','4c61e0beea88dd0e','4e3daf97f2a6c330','5121015b65df6266','51360864d1495842','55d01195aaf1c6f1',
  '56c2917bdd05f9e9','5bbf46627d7308f6','5eb995c9e439d3ee','5f26973497a6c9fd','63fc7c050b438606','664e2a7b09e3b595',
  '6cb4e69b30283b4d','6db8a2259debd055','73d0d25bc0fdd108','74a90d9a297ec3f1','7546ec23a742f29a','758895cbba45ca83',
  '7659fd60c931526a','7cfdccc482c23ec9','7d0fbf4ae48dbf48','7d4b60230597a7a7','7d6078efea4dc7f8','7fc304fe9eeef0e3',
  '8038cf3385d716f3','816b4541c180a7f0','81de147e3087fe07','83823ed9bbce1099','85ced780dba9643c','8d791d2ccfbb9e11',
  '8ff21a3f735f5649','9156cbecb1032c26','936d877d3fe0d634','9422cc1dc8249f40','94ecf278cc72d236','95052b376e6a4460',
  '992291008c94f856','9ad39ab2ab2b7c37','9c4f6512a12d6185','a3f7413e192cb280','a4888c3f30af760c','a51219fd635ed267',
  'a52588b0eefe4872','a5e1ca39d7d55588','abab43aa09a7f598','acf32c583ee14a03','b179b693b7fb9128','b1cb6e4cff9eeba1',
  'b32cfd9dddc102d0','b5e53acb7bec50b7','b8d2f949f0b1cccf','bd412ea1773d074a','bfb6709d377023a1','c010dd2ad2163947',
  'c03665f75b0d0759','c067ed4b8faff5d6','c1876bd68c9106c9','c315c6e2a1de208c','c37ab0aa3810b954','c3b40352c0455072',
  'c43de748ae562b31','c6b510920de93736','c911cef1308a9c1f','c99e7246d734db0e','d33cb54725fe5c5e','d6e9403a0c244878',
  'd75dfe9daf8b0f37','d79da86d058b0304','d8e5dd8088aaa579','db48fe92027b7696','db9b91ab4d15c331','dbc42e117e0f9411',
  'dcce5d2f9e54faac','e0143e6c0d4ff150','e332be80f98615a7','e39445137df99708','e534ae6ad21c50c9','e67fd852f783d5ff',
  'e90178d77b6751bf','e9db28a7ede6168d','ef1dbe8fad5729a1','eff8d2ec867664a7','f020a67e985e48cb','f0332efbbdbec2b0',
  'f055093d2a0c6688','f2a45373d278c81e','f41b28f2e0ecaf81','f53099f72cf63b00','f5c8c7960b962b8d','f6e533ee576149bc',
  'f71241e6fc57e4a6','fe7d7760dfc144d0'
)

# first 16 hex of sha256 over the file with CRs stripped - same value as install.sh
function Get-SkillHash([string]$file) {
  $bytes = [IO.File]::ReadAllBytes($file)
  $ms = New-Object IO.MemoryStream
  foreach ($x in $bytes) { if ($x -ne 13) { $ms.WriteByte($x) } }
  $h = [Security.Cryptography.SHA256]::Create().ComputeHash($ms.ToArray())
  -join ($h[0..7] | ForEach-Object { $_.ToString('x2') })
}

# the name: value from SKILL.md frontmatter
function Get-FmName([string]$file) {
  foreach ($l in [IO.File]::ReadAllLines($file)) {
    if ($l -match '^name:\s*(.*?)\s*$') { return $Matches[1] }
  }
  return ''
}

# Enumerate without following any reparse point, including the root and marker.
function Get-RelFiles([string]$dir) {
  $rootItem = Get-Item -LiteralPath $dir -Force -ErrorAction Stop
  if ($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'linked skill' }
  $full = $rootItem.FullName.TrimEnd('\')
  $pending = New-Object 'Collections.Generic.Stack[string]'
  $pending.Push($full)
  $files = New-Object 'Collections.Generic.List[string]'
  while ($pending.Count) {
    foreach ($item in Get-ChildItem -LiteralPath $pending.Pop() -Force -ErrorAction Stop) {
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'linked content' }
      $rel = $item.FullName.Substring($full.Length + 1).Replace('\', '/')
      if ($rel -match '[\r\n:]') { throw 'unsupported filename' }
      if ($item.PSIsContainer) { $pending.Push($item.FullName) }
      elseif ($rel -cne $owned) { $files.Add($rel) }
    }
  }
  $files.Sort([StringComparer]::Ordinal)
  return $files.ToArray()
}

function Get-OwnershipManifest([string]$dir) {
  $lines = @('skillator-owned 2')
  foreach ($f in (Get-RelFiles $dir)) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = -join ($sha.ComputeHash([IO.File]::ReadAllBytes((Join-Path $dir $f))) | ForEach-Object { $_.ToString('x2') }) }
    finally { $sha.Dispose() }
    $lines += "file $hash $f"
  }
  return (($lines -join "`n") + "`n")
}

function Write-Owned([string]$dir, [string]$srcDir) {
  try { $text = Get-OwnershipManifest $srcDir }
  catch { Write-Host "        left $dir unowned (unverifiable contents)"; return }
  [IO.File]::WriteAllText((Join-Path $dir $owned), $text, (New-Object Text.UTF8Encoding $false))
}

function Test-OwnedIntact([string]$dir) {
  try {
    $actual = Get-OwnershipManifest $dir
    $utf8 = New-Object Text.UTF8Encoding $false, $true
    $recorded = $utf8.GetString([IO.File]::ReadAllBytes((Join-Path $dir $owned))).Replace("`r`n", "`n")
    return [string]::Equals($actual, $recorded, [StringComparison]::Ordinal)
  } catch { return $false }
}

function Test-SameContents([string]$left, [string]$right) {
  try { return [string]::Equals((Get-OwnershipManifest $left), (Get-OwnershipManifest $right), [StringComparison]::Ordinal) }
  catch { return $false }
}

function Remove-Unshipped([string]$dest) {
  if (-not (Test-Path -LiteralPath $dest -PathType Container)) { return }
  $mf = Join-Path $dest $manifest
  if (Test-Path -LiteralPath $mf -PathType Leaf) {
    # one name per line, read whole and trimmed
    $mode = 'manifest'; $why = 'not shipped any more'; $cands = @(Get-Content -LiteralPath $mf)
  } elseif (Test-Path -LiteralPath (Join-Path $dest 'PLATFORMS.md') -PathType Leaf) {
    $mode = 'legacy'; $why = 'renamed, pre-manifest install'; $cands = $legacy
  } else { return }
  foreach ($raw in $cands) {
    $nm = "$raw".Trim()
    if ($nm -eq '' -or $nm -eq '.' -or $nm -eq '..' -or $nm -match '[\\/*?\[]') { continue }
    if ($shipped -ccontains $nm) { continue }
    $p = Join-Path $dest $nm
    $item = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue
    if (-not $item) { continue }
    $isLink = [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
    $md = Join-Path $p 'SKILL.md'
    if ($isLink) {
      # only a link into this repo's skills\ - never a link the user made elsewhere
      if (-not ("$($item.Target)" -like (Join-Path $src '*'))) { continue }
    } elseif (-not (Test-Path -LiteralPath $md -PathType Leaf)) {
      continue
    } elseif ($mode -eq 'manifest') {
      if (-not (Test-OwnedIntact $p)) {
        Write-Host "        kept $nm (modified or unverifiable since install) in $dest" -ForegroundColor Yellow
        continue
      }
    } else {
      Write-Host "        kept $nm (modified or unverifiable legacy install) in $dest" -ForegroundColor Yellow
      continue
    }
    if ($DryRun) {
      Write-Host "        would remove $nm ($why) from $dest"
    } else {
      # a link is deleted as a link - never recurse through it into the repo
      if ($isLink) { $item.Delete() } else { Remove-Item -LiteralPath $p -Recurse -Force }
      Write-Host "        - removed $nm ($why) from $dest" -ForegroundColor Yellow
    }
  }
}

# the ops\ dir of the installed Claude Code plugin (its installPath in
# installed_plugins.json + \mods\ops-board\ops), or '' when that has no ops.ps1.
function Get-PluginOps {
  $ipj = Join-Path $HOME '.claude\plugins\installed_plugins.json'
  if ($pluginDirs.Count -eq 0 -or -not (Test-Path -LiteralPath $ipj -PathType Leaf)) { return '' }
  try { $j = [IO.File]::ReadAllText($ipj) | ConvertFrom-Json } catch { return '' }
  if (-not $j.plugins) { return '' }
  foreach ($p in $j.plugins.PSObject.Properties) {
    if ($p.Name -notlike 'skillator@*') { continue }
    foreach ($e in @($p.Value)) {
      if (-not $e.installPath) { continue }
      $ops = Join-Path $e.installPath 'mods\ops-board\ops'
      if (Test-Path -LiteralPath (Join-Path $ops 'ops.ps1') -PathType Leaf) { return $ops }
    }
    break
  }
  return ''
}

# Write-OpsFunction <shimSrc> <profile>: `function ops` between marker comments,
# idempotent - an existing block is replaced in place, none -> appended after one blank
# line, several (a damaged profile) -> the first replaced, the rest removed. Every other
# line is kept; the file's encoding (UTF-8 with or without BOM, UTF-16 LE/BE with BOM)
# and line endings are kept; a new profile is UTF-8 without BOM, LF. Returns the
# duplicates removed.
function Write-OpsFunction([string]$shimSrc, [string]$path) {
  $text = ''; $enc = New-Object Text.UTF8Encoding $false
  if (Test-Path -LiteralPath $path -PathType Leaf) {
    $bytes = [IO.File]::ReadAllBytes($path)
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
      $enc = New-Object Text.UTF8Encoding $true
    } elseif ($bytes.Length -ge 2 -and $bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) {
      $enc = New-Object Text.UnicodeEncoding $false, $true
    } elseif ($bytes.Length -ge 2 -and $bytes[0] -eq 0xFE -and $bytes[1] -eq 0xFF) {
      $enc = New-Object Text.UnicodeEncoding $true, $true
    }
    $text = [IO.File]::ReadAllText($path, $enc)
  } else {
    $dir = Split-Path -Parent $path
    if ($dir) { New-Item -ItemType Directory -Force $dir | Out-Null }
  }
  $nl = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
  $q = $shimSrc.Replace("'", "''")
  $block = "# >>> skillator ops >>>" + $nl +
    "function ops { & powershell -NoProfile -ExecutionPolicy Bypass -File '$q\ops.ps1' @args }" + $nl +
    "# <<< skillator ops <<<" + $nl
  $re = [regex]'(?s)# >>> skillator ops >>>.*?# <<< skillator ops <<<(\r?\n)?'
  $n = $re.Matches($text).Count
  if ($n -eq 0) {
    if ($text.Length -gt 0) {
      if (-not $text.EndsWith("`n")) { $text += $nl }
      $text += $nl
    }
    $text += $block
  } else {
    $m = $re.Match($text)
    $rest = $re.Replace($text.Substring($m.Index + $m.Length), '')
    $text = $text.Substring(0, $m.Index) + $block + $rest
  }
  [IO.File]::WriteAllText($path, $text, $enc)
  return [Math]::Max($n - 1, 0)
}

# Write-Cmd <template> <skills-dir> <target>: one command file (or say it would). The
# template with {{SKILLS}} replaced by the skills dir as the host sees it (C:\...); no
# other templating, except that Gemini CLI's skillator-pending.toml runs pending.ps1 in place of
# pending.sh. UTF-8 without BOM, LF - the bytes install.sh writes but for the separators
# inside {{SKILLS}} and that shell line (pi's frontmatter and gemini's TOML reject a BOM).
function Write-Cmd([string]$tpl, [string]$skillsDir, [string]$target) {
  $probe = $target
  while ($probe -and -not (Get-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue)) { $probe = Split-Path -Parent $probe }
  if ($probe -and (Test-UnderLink $probe)) { Write-Host "        kept ${target}: a link or under one"; return }
  if ($DryRun) { Write-Host "        would write $target"; return }
  $text = [IO.File]::ReadAllText($tpl).Replace("`r", '')
  $re = [regex]'(?m)^!\{sh "\{\{SKILLS\}\}/tickets-zordon/scripts/pending\.sh"\}$'
  if ($tpl -match '[\\/]gemini[\\/]skillator-pending\.toml$') {
    if (-not $re.IsMatch($text)) { throw "no pending.sh shell line in $tpl" }
    $text = $re.Replace($text,
      '!{powershell -NoProfile -ExecutionPolicy Bypass -File "{{SKILLS}}\tickets-zordon\scripts\pending.ps1"}')
  }
  $text = $text.Replace('{{SKILLS}}', $skillsDir)
  New-Item -ItemType Directory -Force (Split-Path -Parent $target) | Out-Null
  [IO.File]::WriteAllText($target, $text, (New-Object Text.UTF8Encoding $false))
  Write-Host "        * $target"
}

# Write-PiExt <skills-dir>: F56 - /ops in pi. pi 0.74 loads every ~\.pi\agent\extensions\*.ts
# (probed 2026-10-22); this one re-exports the board's extension from the dest's
# ops-board\pi\ (forward slashes), so the data layer has one copy. Rewritten every run,
# UTF-8 without BOM, LF - the bytes install.sh writes. Same as install.sh put_pi_ext.
function Write-PiExt([string]$skillsDir) {
  $ext = [IO.Path]::Combine($piAgent, 'extensions', 'skillator-ops.ts')
  $shifuExt = [IO.Path]::Combine($piAgent, 'extensions', 'skillator-shifu.ts')
  if ($DryRun) { Write-Host "        would write $ext"; Write-Host "        would write $shifuExt"; return }
  New-Item -ItemType Directory -Force (Split-Path -Parent $ext) | Out-Null
  $to = $skillsDir.Replace('\', '/').Replace('"', '\"')
  $text = "// skillator ops board in pi (/ops) - written by the skillator installer, rewritten every run.`nexport { default } from `"$to/ops-board/pi/index.ts`";`n"
  [IO.File]::WriteAllText($ext, $text, (New-Object Text.UTF8Encoding $false))
  $shifuText = "// Shifu command completion - written by the skillator installer.`nexport { default } from `"$to/tickets-zordon/scripts/shifu-pi.mjs`";`n"
  [IO.File]::WriteAllText($shifuExt, $shifuText, (New-Object Text.UTF8Encoding $false))
  Write-Host "        * $ext"
  Write-Host "        * $shifuExt"
}

# Write-PiIgnore <dest>: A145 - pi (0.74) loads every top-level .md in its skills dir as a
# skill, so the canon docs beside the skills warned "description is required" at each
# start. Its skill loader honours .ignore / .gitignore / .fdignore in that dir (core\
# skills.js addIgnoreRules), so list the three docs there: pi skips them, the files stay
# at ..\ for every skill. Missing lines are appended (LF, no BOM - the bytes install.sh
# writes); a user's own lines are kept. Same as install.sh pi_ignore.
function Write-PiIgnore([string]$dest) {
  $ig = Join-Path $dest '.ignore'
  $enc = New-Object Text.UTF8Encoding $false
  if (-not (Test-Path -LiteralPath $ig -PathType Leaf)) {
    [IO.File]::WriteAllText($ig, "# written by the skillator installer: pi must not load these docs as skills`n", $enc)
  } else {
    $cur = [IO.File]::ReadAllText($ig)
    if ($cur.Length -gt 0 -and -not $cur.EndsWith("`n")) { [IO.File]::AppendAllText($ig, "`n", $enc) }
  }
  $have = @([IO.File]::ReadAllLines($ig) | ForEach-Object { $_.TrimEnd("`r") })
  foreach ($d in 'PLATFORMS.md', 'PRACTICE.md', 'WORKFLOW.md') {
    if ($have -cnotcontains "/$d") { [IO.File]::AppendAllText($ig, "/$d`n", $enc) }
  }
}

# Get-AgyIde: the Antigravity IDE's CLI (the VS Code fork, not agy) - $env:SKILLATOR_AGY_IDE
# when set (the selftest's fake), else antigravity-ide on PATH, else the default per-user
# install. '' when none is there. Same as install.sh agy_ide.
function Get-AgyIde {
  if ($env:SKILLATOR_AGY_IDE) { if (Test-Path -LiteralPath $env:SKILLATOR_AGY_IDE -PathType Leaf) { return $env:SKILLATOR_AGY_IDE } else { return '' } }
  $c = Get-Command antigravity-ide -CommandType Application, ExternalScript -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  $candidates = @(
    "$env:LOCALAPPDATA\Programs\Antigravity IDE\bin\antigravity-ide.cmd",
    "$env:LOCALAPPDATA\Programs\antigravity\bin\antigravity-ide.cmd",
    "$env:ProgramFiles\Antigravity IDE\bin\antigravity-ide.cmd",
    "${env:ProgramFiles(x86)}\Antigravity IDE\bin\antigravity-ide.cmd"
  )
  foreach ($d in $candidates) {
    if ($d -and (Test-Path -LiteralPath $d -PathType Leaf)) { return $d }
  }
  return ''
}

# Normalize-MusePath: a source path as Muse and the installer may both spell it, for comparison
# A231: the same string as install.sh muse_json's norm; both resolve links with
# GetFinalPathNameByHandle (Node's realpathSync.native), then spell the result one way
function Normalize-MusePath([string]$path) {
  # A234: the platform, not $env:OS, which any caller can set; off Windows / is the separator
  $win = [Environment]::OSVersion.Platform -eq 'Win32NT'
  if ($win) { $path = $path.Replace('/', '\') -replace '^\\\\\?\\UNC\\', '\\' -replace '^\\\\\?\\', '' }
  # step -> failed once, one note per step; only a failed compile is never tried again
  if ($null -eq $script:MuseFailed) { $script:MuseFailed = @{} }
  $step = 'full path'
  try {
    $long = $false
    try { $path = [IO.Path]::GetFullPath($path) } catch [IO.PathTooLongException] { $long = $true }
    if (-not $win) {
      # Compare the resolved path, including symlinks in ancestor directories.
      $step = 'realpath'
      $real = $null
      $node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($node) {
        $real = & $node.Source -e "try { console.log(require('fs').realpathSync.native(process.argv[1])) } catch { process.exit(1) }" -- $path
      } else {
        $realpath = Get-Command realpath -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($realpath) { $real = & $realpath.Source $path 2>$null }
      }
      if ($real -and $LASTEXITCODE -eq 0) { $path = $real }
    } else {
      $step = 'Add-Type'
      if ($script:MuseFailed[$step]) { throw }
      # the name is versioned: an older type compiled earlier in this session cannot be replaced
      if (-not ('MuseFinalPath2' -as [type])) { Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class MuseFinalPath2 {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr sa, uint disposition, uint flags, IntPtr template);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern uint GetFinalPathNameByHandleW(IntPtr handle, StringBuilder buffer, uint length, uint flags);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern uint GetFullPathNameW(string name, uint length, StringBuilder buffer, IntPtr filePart);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  public static string Get(string path) {
    IntPtr h = CreateFileW(path, 0, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero);
    if (h == new IntPtr(-1)) return null;
    try {
      StringBuilder b = new StringBuilder(32768);
      uint n = GetFinalPathNameByHandleW(h, b, (uint)b.Capacity, 0);
      return n == 0 || n >= b.Capacity ? null : b.ToString();
    } finally { CloseHandle(h); }
  }
  public static string Full(string path) {
    StringBuilder b = new StringBuilder(32768);
    uint n = GetFullPathNameW(path, (uint)b.Capacity, b, IntPtr.Zero);
    if (n == 0 || n >= b.Capacity) throw new System.ComponentModel.Win32Exception();
    return b.ToString();
  }
}
'@
      }
      if ($long) {
        # Windows PowerShell 5.1 can stop GetFullPath at 260 characters; the Win32 call has no such limit
        $step = 'long path'
        $path = [MuseFinalPath2]::Full($path)
      }
      $step = 'final path'
      # the long-path form, so a path over 260 characters still opens
      $real = [MuseFinalPath2]::Get($(if ($path.StartsWith('\\')) { '\\?\UNC\' + $path.Substring(2) } else { '\\?\' + $path }))
      if ($real) { $path = $real -replace '^\\\\\?\\UNC\\', '\\' -replace '^\\\\\?\\', '' }
    }
  } catch {
    if (-not $script:MuseFailed[$step]) {
      $script:MuseFailed[$step] = $true
      # stderr, so stdout carries only what the caller asked for
      [Console]::Error.WriteLine("note: path resolution unavailable (${step}: $($_.Exception.GetBaseException().Message)) - comparing paths as written")
    }
  }
  $path = $path.Replace('\', '/')
  # as Node does: lowercase on Windows only
  if ($win) { $path = $path.ToLowerInvariant() }
  $path = $path.TrimEnd('/')
  if ($path -match '^[a-z]:$') { $path += '/' }
  if ($path -eq '') { $path = '/' }
  return $path
}

# Write-Muse: F134 - install or update the skillator plugin for Muse Code CLI when muse is available
function Write-Muse {
  # Windows PowerShell surfaces native stderr as ErrorRecords; diagnostics must
  # not bypass exit-code handling (especially the failed-install rollback).
  $ErrorActionPreference = 'Continue'
  $muse = ''
  if (Test-Path Env:SKILLATOR_MUSE) {
    if ($env:SKILLATOR_MUSE -and (Test-Path -LiteralPath $env:SKILLATOR_MUSE -PathType Leaf)) { $muse = $env:SKILLATOR_MUSE }
  } else {
    $c = Get-Command muse -CommandType Application, ExternalScript -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { $muse = $c.Source }
  }
  if (-not $muse) {
    if ($TargetHost -eq 'muse') { Write-Host 'Muse: not installed/skipped' }
    return
  }

  $pluginPath = $PSScriptRoot
  if (-not (Test-Path (Join-Path $pluginPath '.muse-plugin\plugin.json'))) {
    if (Test-Path (Join-Path $pluginPath 'plugin\.muse-plugin\plugin.json')) {
      $pluginPath = Join-Path $pluginPath 'plugin'
    } else {
      throw 'Muse: selected source has no .muse-plugin/plugin.json'
    }
  }

  Write-Host "Muse ($muse):"
  if ($DryRun) {
    Write-Host "        would install or update Muse plugin skillator from $pluginPath"
    return
  }

  $prevNoAuto = $env:MUSE_NO_AUTO_UPDATE
  $env:MUSE_NO_AUTO_UPDATE = '1'
  # Windows PowerShell decodes native stdout with the OEM code page; Muse prints UTF-8,
  # so a non-ASCII source path would never compare equal to $PSScriptRoot
  $prevOutEnc = [Console]::OutputEncoding
  try { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch { }   # no console attached: leave it
  try {
    function Read-MuseRecord {
      $json = & $muse plugins list --json | Out-String
      if ($LASTEXITCODE -ne 0) { throw 'Muse: plugins list failed; no reliable installed state' }
      $list = ConvertFrom-Json $json -ErrorAction Stop
      if ($null -eq $list -or $list.plugins -isnot [Array]) { throw 'Muse: invalid plugins list JSON' }
      $matches = @($list.plugins | Where-Object { $_.record.id -ceq 'skillator' })
      if ($matches.Count -gt 1) { throw 'Muse: ambiguous Skillator records; inspect muse plugins list --json manually' }
      if ($matches.Count -eq 0) { return $null }
      $entry = $matches[0]
      $record = $entry.record
      # The CLI global registry omits record.scope and reports installed-plugin.
      if (-not $record.scope -and $entry.active_scope -ceq 'installed-plugin') {
        $record | Add-Member -NotePropertyName scope -NotePropertyValue user -Force
      }
      return $record
    }
    $manifest = Get-Content -LiteralPath (Join-Path $pluginPath '.muse-plugin/plugin.json') -Raw | ConvertFrom-Json -ErrorAction Stop
    if ($manifest.name -cne 'skillator' -or $manifest.version -isnot [string] -or -not $manifest.version.Trim()) { throw 'Muse: invalid selected Skillator manifest' }
    $before = Read-MuseRecord
    $scope = 'user'
    $local = $true
    if ($before) {
      if ($before.enabled -isnot [bool] -or $before.enabled -ne $true -or $before.scope -cne 'user') { throw 'Muse: disabled or unsupported scope; preserve this installation manually (CLI remove/update has no scope selector)' }
      $scope = $before.scope
      $local = $before.source.provenance -ceq 'native-local'
      if (-not $local -and $before.source.provenance -cne 'marketplace-user-added') { throw 'Muse: unsupported provenance; inspect installation manually' }
      if ($local -and ($before.source.path -isnot [string] -or -not $before.source.path)) { throw 'Muse: missing native-local source path' }
    }
    if ($before -and $local -and (Normalize-MusePath $before.source.path) -cne (Normalize-MusePath $pluginPath)) {
      $o = & $muse plugins remove skillator --json 2>&1 | Out-String
      if ($LASTEXITCODE -ne 0) { throw "Muse: remove failed (data retained): $o" }
      $o = & $muse plugins install $pluginPath --scope $scope --json 2>&1 | Out-String
      if ($LASTEXITCODE -ne 0) {
        $rollback = & $muse plugins install $before.source.path --scope $scope --json 2>&1 | Out-String
        $rollbackCode = $LASTEXITCODE
        throw "Muse: selected-source install failed: $o Rollback exit ${rollbackCode}: $rollback"
      }
    } elseif ($before) {
      $o = & $muse plugins update skillator --json 2>&1 | Out-String
      if ($LASTEXITCODE -ne 0) { throw "Muse: update failed: $o" }
    } else {
      $o = & $muse plugins install $pluginPath --scope $scope --json 2>&1 | Out-String
      if ($LASTEXITCODE -ne 0) { throw "Muse: install failed: $o" }
    }
    $after = Read-MuseRecord
    if (-not $after -or $after.version -cne $manifest.version -or $after.enabled -isnot [bool] -or $after.enabled -ne $true -or $after.scope -cne $scope) {
      throw "Muse: verification failed; expected version $($manifest.version), enabled, scope $scope; got version $($after.version). Inspect muse plugins list --json manually."
    }
    if (($local -and ($after.source.provenance -cne 'native-local' -or (Normalize-MusePath $after.source.path) -cne (Normalize-MusePath $pluginPath))) -or
        (-not $local -and ($after.source.provenance -cne $before.source.provenance -or $after.source.path -cne $before.source.path))) {
      throw 'Muse: source verification failed; inspect muse plugins list --json manually'
    }
    Write-Host "        * Muse plugin skillator verified $($after.version) ($($after.source.path))"
    Write-Host '        If runtime capabilities await approval, review: muse plugins approve skillator'
  } catch {
    throw "Muse update failed: $($_.Exception.Message)"
  } finally {
    $env:MUSE_NO_AUTO_UPDATE = $prevNoAuto
    try { [Console]::OutputEncoding = $prevOutEnc } catch { }
  }
}

# Write-AgyExt <skills-dir>: F57 - the ops board in the Antigravity IDE (command "skillator:
# Ops board"). The IDE (1.107.0, probed 2026-10-22) ignores a folder dropped beside its
# extensions.json, so ops-board\antigravity\pack.mjs writes a VSIX whose extension.cjs
# requires the dest's ops-board/antigravity/extension.cjs, and the IDE's own CLI installs
# it (--install-extension --force). Every run. A failed install is a warning, never the
# installer's exit code. Same as install.sh put_agy_ext.
function Write-AgyExt([string]$skillsDir) {
  $ErrorActionPreference = 'Continue'     # the IDE's CLI writes notes to stderr
  $ide = Get-AgyIde
  if (-not $ide) { Write-Host "        skip  the Antigravity IDE ops board (no antigravity-ide CLI found)"; return }
  $vsix = [IO.Path]::Combine($skillsDir, 'ops-board', 'antigravity', 'skillator-ops.vsix')
  if ($DryRun) { Write-Host "        would install the ops board extension $vsix with $ide"; return }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host "        skip  the Antigravity IDE ops board (needs node 22.18 or newer to pack it)"; return }
  $o = & node ([IO.Path]::Combine($skillsDir, 'ops-board', 'antigravity', 'pack.mjs')) $vsix 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0) { Write-Host "warn  the Antigravity IDE ops board was not packed: $o" -ForegroundColor Yellow; return }
  $o = & $ide --install-extension $vsix --force 2>&1 | Out-String
  if ($LASTEXITCODE -eq 0) { Write-Host "        * Antigravity IDE extension skillator.skillator-ops ($vsix)" }
  else { Write-Host "warn  the Antigravity IDE did not install the ops board: $o" -ForegroundColor Yellow }
}

# Write-Commands <cli> <dest>: F54 - /skillator-pending, /list-ticket-zordon, /engage-picard, /archive-zordon, /sync-zordon, /skillator-update, /team-messages and /pending-sentinel as the host's own command
# file, user level, rewritten every run. Called per dest; per-CLI files are written for
# the dest the host reads its skills from. Antigravity's are skills (/<name> in agy),
# written into each antigravity dest with no .skillator-owned marker and kept out of
# .skillator-installed, so Remove-Unshipped never touches them. Claude Code: nothing (the
# ops-board mod has its own /pending, /list-tickets; /engage-picard, /archive-zordon, /sync-zordon, /skillator-update, /team-messages and /pending-sentinel are the plugin's commands/*.md).
# Same as install.sh write_commands.
#
# A218: F171 retired the plain names (the unique ones are the only names) and F90 the
# Codex prompts. $retired is what older runs wrote everywhere; upstream-sync (pre-F166
# alias) and ops were also written, skillator-update and team-messages as Codex prompts.
# Ownership is the body: it names a skillator skill, script or phrase (every committed
# version of every retired template matches $retiredBody). Nothing goes through a link.
# Same as install.sh retire_file / retire_dir.
$retired = 'pending', 'list-tickets', 'engage', 'archive-tickets', 'sync-tickets', 'pending-subagent', 'verify-subagent', 'marathon-plan', 'marathon-run'
$retiredBody = 'tickets-zordon|relay-morpheus|code-vader|skillator-sync|tasks-sentinels|teams-uhura|skillator:|\.skillator-source|ops-board/ops/ops|Engaged prompt'
# Resolve-Real <path>: the full path with every junction or symlink on it followed (PS 5.1 has
# no ResolveLinkTarget): the first linked ancestor is replaced by its target, until none is left.
function Resolve-Real([string]$path) {
  $full = [IO.Path]::GetFullPath($path).TrimEnd('\')
  for ($hop = 0; $hop -lt 40; $hop++) {
    $linked = $null
    for ($q = $full; $q; $q = Split-Path -Parent $q) {
      $i = Get-Item -LiteralPath $q -Force -ErrorAction SilentlyContinue
      if ($i -and ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and @($i.Target)[0]) { $linked = $i; break }
    }
    if (-not $linked) { break }
    $t = "$(@($linked.Target)[0])"
    if ($t.StartsWith('\??\')) { $t = $t.Substring(4) }
    if (-not [IO.Path]::IsPathRooted($t)) { $t = Join-Path (Split-Path -Parent $q) $t }
    $full = [IO.Path]::GetFullPath($t.TrimEnd('\') + $full.Substring($q.Length)).TrimEnd('\')
  }
  return $full
}
# Test-UnderLink <path>: the path, or a dir between it and $HOME, is a link - a dir with the
# ReparsePoint attribute (as Get-RelFiles), a file only by LinkType (OneDrive file
# placeholders carry ReparsePoint). A dir above the path that cannot be read counts as one.
function Test-UnderLink([string]$path) {
  for ($q = $path; $q -and $q -ne $HOME.TrimEnd('\'); $q = Split-Path -Parent $q) {
    $i = Get-Item -LiteralPath $q -Force -ErrorAction SilentlyContinue
    if (-not $i) { if ($q -ne $path) { return $true } }
    elseif ($i.PSIsContainer) { if ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $true } }
    elseif ($i.LinkType -and $i.LinkType -ne 'HardLink') { return $true }
  }
  return $false
}
# Read-Retired <item>: its text; unreadable (a dir, locked, no access) reads as '' - kept,
# as install.sh's grep keeps it
function Read-Retired($item) {
  if (-not $item -or $item.PSIsContainer) { return '' }
  try { return [IO.File]::ReadAllText($item.FullName) } catch { return '' }
}
# Rename-Retired <file>: rename a loose command file skillator wrote to <file>.skillator-retired
# - the hosts list only .md / .toml, so it leaves the picker and stays recoverable
function Rename-Retired([string]$file) {
  $fi = Get-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
  if (-not $fi) { return }
  if (Test-UnderLink $file) { Write-Host "        kept ${file}: a link or under one"; return }
  if ((Read-Retired $fi) -cnotmatch $retiredBody) { Write-Host "        kept ${file}: not written by skillator"; return }
  $to = "$file.skillator-retired"
  if (Get-Item -LiteralPath $to -Force -ErrorAction SilentlyContinue) { Write-Host "        kept ${file}: $to exists"; return }
  if ($DryRun) { Write-Host "        would retire $file -> $to"; return }
  $bytes = try { [IO.File]::ReadAllBytes($file) } catch { $null }
  if ($null -eq $bytes) { Write-Host "warn  $file not retired (kept)"; return }
  try { Move-Item -LiteralPath $file -Destination $to } catch { Write-Host "warn  $file not retired: $($_.Exception.Message)"; return }
  # as install.sh: the source must be gone and the target hold its bytes
  if (Test-Path -LiteralPath $file) { Write-Host "warn  $file not retired (kept)"; return }
  $toSame = if (Test-Path -LiteralPath $to -PathType Leaf) {
    try { [Convert]::ToBase64String([IO.File]::ReadAllBytes($to)) -ceq [Convert]::ToBase64String($bytes) } catch { $false }
  } else { $false }
  if (-not $toSame) { Write-Host "warn  $to mismatched"; return }
  Write-Host "        retired $file -> $to (delete it if unused)"
}
# Remove-RetiredDir <dir>: a skill-command dir holding only SKILL.md (and its marker).
# Decided before anything is touched: an intact .skillator-owned marker (Test-OwnedIntact)
# removes the dir; without one - what pre-F171 runs left, they stripped the marker -
# SKILL.md is retired by rename as a loose file is; any other file, or a link, keeps it all.
function Remove-RetiredDir([string]$dir) {
  $skill = Join-Path $dir 'SKILL.md'
  $di = Get-Item -LiteralPath $dir -Force -ErrorAction SilentlyContinue
  $si = Get-Item -LiteralPath $skill -Force -ErrorAction SilentlyContinue
  if (-not $si -and -not ($di -and $di.LinkType)) { return }
  if (Test-UnderLink $skill) { Write-Host "        kept ${dir}: a link or under one"; return }
  if ((Read-Retired $si) -cnotmatch $retiredBody) { Write-Host "        kept ${dir}: not written by skillator"; return }
  $other = try { @(Get-ChildItem -LiteralPath $dir -Force | Where-Object { $_.Name -cne 'SKILL.md' -and $_.Name -cne $owned }).Count } catch { 1 }
  if ($other) {
    Write-Host "        kept ${dir}: holds files skillator did not write"; return
  }
  if ((Test-Path -LiteralPath (Join-Path $dir $owned) -PathType Leaf) -and (Test-OwnedIntact $dir)) {
    if ($DryRun) { Write-Host "        would remove dir $dir"; return }
    try { Remove-Item -LiteralPath $dir -Recurse -Force } catch { Write-Host "warn  $dir not removed: $($_.Exception.Message)"; return }
    Write-Host "        removed dir $dir"
  } else { Rename-Retired $skill }
}
# Update-CmdDir <template> <dest> <name>: rewrite <dest>\<name>\SKILL.md from the template only
# when it is a command dir skillator wrote - by Remove-RetiredDir's rules: no link, a body
# that names skillator ($retiredBody), nothing in it but SKILL.md and its marker - and never
# a skill this installer tracks in the manifest. Anything else is kept as it is. Same as
# install.sh refresh_cmd_dir.
function Update-CmdDir([string]$tpl, [string]$dest, [string]$n) {
  $dir = Join-Path $dest $n
  $skill = Join-Path $dir 'SKILL.md'
  $si = Get-Item -LiteralPath $skill -Force -ErrorAction SilentlyContinue
  if (-not $si) { return }
  if (Test-UnderLink $skill) { Write-Host "        kept ${dir}: a link or under one"; return }
  $mf = Join-Path $dest $manifest
  if ((Test-Path -LiteralPath $mf -PathType Leaf) -and (@([IO.File]::ReadAllLines($mf)) -ccontains $n)) { Write-Host "        kept ${dir}: a skill, not a command"; return }
  if ((Read-Retired $si) -cnotmatch $retiredBody) { Write-Host "        kept ${dir}: not written by skillator"; return }
  $other = try { @(Get-ChildItem -LiteralPath $dir -Force | Where-Object { $_.Name -cne 'SKILL.md' -and $_.Name -cne $owned }).Count } catch { 1 }
  if ($other) { Write-Host "        kept ${dir}: holds files skillator did not write"; return }
  Write-Cmd $tpl $dest $skill
  # not a manifest skill: an older run's marker goes, as the antigravity writer drops it
  if (-not $DryRun) { Remove-Item -LiteralPath (Join-Path $dir $owned) -Force -ErrorAction SilentlyContinue }
}
# Test-CmdWrapper <SKILL.md> <name>: the file is the command wrapper an older run wrote over the
# shipped skill <name> - it loads that skill rather than being it (host-commands\antigravity\<name>).
# Same as install.sh is_cmd_wrapper.
function Test-CmdWrapper([string]$file, [string]$name) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
  $text = try { [IO.File]::ReadAllText($file) } catch { return $false }
  return $text -cmatch ('(?m)^Load the `' + [regex]::Escape($name) + '` skill \(.*/' + [regex]::Escape($name) + '/SKILL\.md\)')
}
function Write-Commands([string]$cli, [string]$dest) {
  $c = Join-Path $PSScriptRoot 'host-commands'
  $names = 'skillator-pending', 'assign-zordon', 'list-ticket-zordon', 'engage-picard', 'archive-zordon', 'sync-zordon', 'skillator-update', 'skillator-update-all', 'team-messages', 'pending-sentinel', 'verify-shifu', 'analyse-shifu', 'gauntlet-plan', 'gauntlet-run', 'team',
           'code-vader', 'skillator-sync', 'message-uhura', 'decision-matrix', 'peers',
           'tube-transcript', 'tube-search', 'tube-trends', 'tube-script', 'tube-title', 'tube-description', 'tube-reply', 'tube-plan', 'tube-cuts', 'tube-chapters', 'tube-shorts', 'tube-retention', 'tube-audit',
           'insta-stats', 'insta-setup', 'insta-caption', 'insta-reel-script', 'insta-carousel-text', 'insta-reply', 'insta-plan', 'insta-clips', 'insta-image', 'insta-carousel-images', 'auto-optimus'
  $opsNames = @('skillator-ops')
  $fileNames = $names + 'queue-jarvis'
  switch ($cli) {
    # F90: skills (Codex runs them now), from Antigravity's skill-commands; the custom
    # prompts pre-F90 runs wrote are retired (A218), nothing else in prompts\
    'codex' {
      # F105: $skillator-ops - skill hosts only; pi and Claude Code have their own /ops
      # a shipped skill of the same name (code-vader, skillator-sync) is never overwritten by its wrapper
      foreach ($n in $names + $opsNames) { if ($shipped -cnotcontains $n) { Write-Cmd ([IO.Path]::Combine($c, 'antigravity', $n, 'SKILL.md')) $dest ([IO.Path]::Combine($dest, $n, 'SKILL.md')) } }
      foreach ($n in $retired + @('upstream-sync', 'ops')) { Remove-RetiredDir (Join-Path $dest $n) }
      foreach ($n in $retired + @('skillator-update', 'team-messages')) { Rename-Retired ([IO.Path]::Combine($codexHome, 'prompts', "$n.md")) }
    }
    'cursor' {
      foreach ($n in $fileNames) { Write-Cmd ([IO.Path]::Combine($c, 'cursor', "$n.md")) $dest ([IO.Path]::Combine($cursorConfig, 'commands', "$n.md")) }
      foreach ($n in $retired + @('upstream-sync')) { Rename-Retired ([IO.Path]::Combine($cursorConfig, 'commands', "$n.md")) }
    }
    'pi' {
      if ($dest -ne (Join-Path $piAgent 'skills')) { return }
      foreach ($n in $fileNames) { Write-Cmd ([IO.Path]::Combine($c, 'pi', "$n.md")) $dest ([IO.Path]::Combine($piAgent, 'prompts', "$n.md")) }
      foreach ($n in $retired + @('upstream-sync')) { Rename-Retired ([IO.Path]::Combine($piAgent, 'prompts', "$n.md")) }
      Write-PiExt $dest
    }
    # F67: markdown, frontmatter description, $ARGUMENTS - /<n> in opencode; F159: /skillator-ops
    'opencode' {
      foreach ($n in $fileNames + $opsNames) { Write-Cmd ([IO.Path]::Combine($c, 'opencode', "$n.md")) $dest ([IO.Path]::Combine($ocConfig, 'commands', "$n.md")) }
      foreach ($n in $retired + @('upstream-sync', 'ops')) { Rename-Retired ([IO.Path]::Combine($ocConfig, 'commands', "$n.md")) }
    }
    'gemini' {
      foreach ($n in $fileNames) { Write-Cmd ([IO.Path]::Combine($c, 'gemini', "$n.toml")) $dest ([IO.Path]::Combine($geminiConfig, 'commands', "$n.toml")) }
      foreach ($n in $retired + @('upstream-sync')) { Rename-Retired ([IO.Path]::Combine($geminiConfig, 'commands', "$n.toml")) }
      # a full install also leaves the Antigravity command skills in Gemini's skills dir, and
      # Gemini loads them: a Gemini-only update refreshes the ones skillator wrote (never creates one)
      if ($TargetHost -eq 'gemini') { foreach ($n in $names + $opsNames) { Update-CmdDir ([IO.Path]::Combine($c, 'antigravity', $n, 'SKILL.md')) $dest $n } }
    }
    { $_ -in 'antigravity','agy' } {
      foreach ($n in $names + $opsNames) {
        if ($shipped -ccontains $n) { continue }   # as codex: the shipped skill stays
        Write-Cmd ([IO.Path]::Combine($c, 'antigravity', $n, 'SKILL.md')) $dest ([IO.Path]::Combine($dest, $n, 'SKILL.md'))
        # an older run may have marked it owned - it is not a manifest skill
        $markerPath = [IO.Path]::Combine($dest, $n, $owned)
        $probe = $markerPath
        while ($probe -and -not (Get-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue)) { $probe = Split-Path -Parent $probe }
        if ($probe -and (Test-UnderLink $probe)) { Write-Host "        kept ${markerPath}: a link or under one" }
        elseif (-not $DryRun) { Remove-Item -LiteralPath $markerPath -Force -ErrorAction SilentlyContinue }
      }
      foreach ($n in $retired + @('upstream-sync', 'ops')) { Remove-RetiredDir (Join-Path $dest $n) }
      # F57: the Antigravity IDE's extension, from Antigravity's own dest - or the IDE's
      # selected profile when /skillator-update runs in the IDE (target host antigravity). The
      # IDE CLI installs into the IDE's default extensions, so only its default profile gets it.
      if (-not $TargetHost) { if ($dest -eq [IO.Path]::Combine($HOME, '.gemini', 'config', 'skills')) { Write-AgyExt $dest } }
      elseif ($TargetHost -eq 'antigravity') {
        if ([string]::Equals((Resolve-Real $dest), (Resolve-Real (Join-Path (Join-Path (Join-Path $HOME '.gemini') 'config') 'skills')), [StringComparison]::OrdinalIgnoreCase)) { Write-AgyExt $dest }
        else { Write-Host "        skip  the Antigravity IDE ops board: $(Split-Path -Parent $dest) is not the Antigravity IDE's default profile (~/.gemini/config)" }
      }
      # Gemini CLI shares the ~/.gemini marker and reads ~/.gemini/skills
      if (-not $TargetHost -and $dest -eq (Join-Path $geminiConfig 'skills')) { Write-Commands 'gemini' $dest }
    }
  }
}

# -SelfTest: install into a temp HOME / USERPROFILE / CODEX_HOME holding the four marker
# dirs and a temp -Profile, then check the command files (F54), the ops-board copy and
# the profile function (F55), pi's /ops extension (F56), the Antigravity IDE extension
# through a fake IDE CLI (F57), opencode's skills and commands (F67). Never touches the real HOME, profile or IDE. Costs one full
# install per host dest on disk until it returns. Returns '' or the failure.
function Invoke-SelfTest([string]$T) {
  # A166: cleanup is confined to the isolated fixture root.
  $fixture = Join-Path $T 'ownership'
  $source = Join-Path $fixture 'source'
  $dest = Join-Path $fixture 'dest'
  New-Item -ItemType Directory -Force $source, $dest | Out-Null
  [IO.File]::WriteAllText((Join-Path $source 'SKILL.md'), "skill`r`n")
  [IO.File]::WriteAllText((Join-Path $source 'helper file'), "helper`n")
  $names = @('edited', 'extra', 'missing', 'old', 'malformed', 'nul-marker', 'renamed', 'duplicate', 'traversal', 'untouched')
  foreach ($name in $names) {
    $copy = Join-Path $dest $name
    if (-not ([IO.Path]::GetFullPath($copy).StartsWith($T + '\', [StringComparison]::OrdinalIgnoreCase))) { return 'unsafe A166 target' }
    Copy-Item $source $copy -Recurse
    Write-Owned $copy $source
    if (-not (Test-SameContents $copy $source)) { return 'A166 identical copy mismatch' }
    $marker = Join-Path $copy $owned
    switch ($name) {
      edited { [IO.File]::WriteAllText((Join-Path $copy 'helper file'), "edited`n") }
      extra { [IO.File]::WriteAllText((Join-Path $copy 'user file'), '') }
      missing { Remove-Item -LiteralPath (Join-Path $copy 'helper file') }
      old { [IO.File]::WriteAllText($marker, "sha256 $(Get-SkillHash (Join-Path $copy 'SKILL.md'))`nfile SKILL.md`nfile helper file`n") }
      malformed { [IO.File]::WriteAllText($marker, "skillator-owned 2`ninvalid`n") }
      'nul-marker' { [IO.File]::WriteAllText($marker, [IO.File]::ReadAllText($marker).Replace('skillator-owned', ('skillator-owned' + [char]0)), (New-Object Text.UTF8Encoding $false)) }
      renamed { Rename-Item -LiteralPath (Join-Path $copy 'helper file') -NewName ('hel' + [char]0xad + 'per file') }
      untouched { [IO.File]::WriteAllText($marker, [IO.File]::ReadAllText($marker).Replace("`n", "`r`n"), (New-Object Text.UTF8Encoding $false)) }
      duplicate { [IO.File]::AppendAllText($marker, ([IO.File]::ReadAllLines($marker)[-1] + "`n")) }
      traversal { [IO.File]::AppendAllText($marker, ('file ' + ('0' * 64) + " ../outside`n")) }
    }
  }
  if (Test-SameContents (Join-Path $dest 'edited') $source) { return 'A166 adopted edited helper' }
  if (Test-SameContents (Join-Path $dest 'extra') $source) { return 'A166 adopted extra file' }
  if (Test-SameContents (Join-Path $dest 'renamed') $source) { return 'A166 adopted renamed helper' }
  [IO.File]::WriteAllText((Join-Path $dest $manifest), (($names -join "`n") + "`n"))
  $shipped = @(); $DryRun = $true
  $output = Remove-Unshipped $dest 6>&1 | Out-String
  if ($output -notmatch 'would remove untouched ' -or ([regex]::Matches($output, 'would remove')).Count -ne 1) { return 'A166 dry-run ownership cleanup' }
  foreach ($name in $names | Where-Object { $_ -ne 'untouched' }) {
    if (-not (Test-Path -LiteralPath (Join-Path $dest $name)) -or -not $output.Contains("kept $name (modified or unverifiable")) { return "A166 dry-run retention for $name" }
  }
  $DryRun = $false
  $output = Remove-Unshipped $dest 6>&1 | Out-String
  if (Test-Path -LiteralPath (Join-Path $dest 'untouched')) { return 'A166 untouched copy kept' }
  foreach ($name in $names | Where-Object { $_ -ne 'untouched' }) {
    if (-not (Test-Path -LiteralPath (Join-Path $dest $name))) { return "A166 removed $name" }
    if (-not $output.Contains("kept $name (modified or unverifiable")) { return "A166 missing explanation for $name" }
  }
  $legacy = @('legacy'); $dest = Join-Path $fixture 'legacy'
  New-Item -ItemType Directory -Force $dest | Out-Null
  Copy-Item $source (Join-Path $dest 'legacy') -Recurse
  [IO.File]::WriteAllText((Join-Path $dest 'PLATFORMS.md'), '')
  foreach ($DryRun in @($true, $false)) {
    $output = Remove-Unshipped $dest 6>&1 | Out-String
    if (-not $output.Contains('kept legacy')) { return 'A166 legacy explanation' }
    if (-not (Test-Path -LiteralPath (Join-Path $dest 'legacy'))) { return 'A166 legacy removed' }
  }
  Remove-Item -LiteralPath $fixture -Recurse -Force
  # A231: Muse may record the link-resolved, \\?\-prefixed spelling of the installer's source
  $real = Join-Path $T 'a231/real'; $lnk = Join-Path $T 'a231/lnk'
  New-Item -ItemType Directory -Force (Join-Path $real 'src') | Out-Null
  try {
    $windowsLink = [Environment]::OSVersion.Platform -eq 'Win32NT'
    $linkType = if ($windowsLink) { 'Junction' } else { 'SymbolicLink' }
    try { New-Item -ItemType $linkType -Path $lnk -Target $real -ErrorAction Stop | Out-Null } catch { Write-Host "skip  Muse link case ($($_.Exception.Message))" }
    $expected = if ($windowsLink) { '\\?\' + $real.ToUpperInvariant() + '\src' } else { Join-Path $real 'src' }
    if ((Test-Path -LiteralPath $lnk) -and (Normalize-MusePath $expected) -cne (Normalize-MusePath (Join-Path $lnk 'src'))) { return 'A231/A238 Muse source through a link compared unequal' }
  } finally {
    # the link alone, never recursive, then its target; cleanup never fails the selftest
    try { if (Test-Path -LiteralPath $lnk) { [IO.Directory]::Delete($lnk) } } catch {}
    try { Remove-Item -LiteralPath (Join-Path $T 'a231') -Recurse -Force -ErrorAction Stop } catch {}
  }
  $prof = Join-Path $T 'profile.ps1'
  foreach ($m in '.codex','.cursor','.gemini','.pi','.config\opencode') { New-Item -ItemType Directory -Force (Join-Path $T $m) | Out-Null }
  $env:HOME = $T; $env:USERPROFILE = $T; $env:CODEX_HOME = Join-Path $T '.codex'
  # F67: opencode's config dir is $env:XDG_CONFIG_HOME\opencode when that is set - never let
  # the selftest follow it out of the temp USERPROFILE
  Remove-Item Env:XDG_CONFIG_HOME -ErrorAction SilentlyContinue
  # F57: a fake Antigravity IDE CLI that logs its arguments - every run below inherits it,
  # so the selftest never installs into the real IDE
  $calls = Join-Path $T 'ide-calls'
  [IO.File]::WriteAllText((Join-Path $T 'fake-ide.ps1'), "Add-Content -LiteralPath '$calls' -Value (`$args -join ' ')`nexit 0`n")
  $env:SKILLATOR_AGY_IDE = Join-Path $T 'fake-ide.ps1'
  $env:SKILLATOR_MUSE = Join-Path $T 'none-muse.ps1'
  # F89: the Windows Terminal fragment goes under a temp LOCALAPPDATA, never the real one
  $env:LOCALAPPDATA = Join-Path $T 'lad'
  $frag = Join-Path $T 'lad\Microsoft\Windows Terminal\Fragments\skillator\ops.json'
  # B9: a run without -Profile would write this file, never the real profile
  $defProf = Join-Path $T 'default-profile.ps1'
  $env:SKILLATOR_DEFAULT_PROFILE = $defProf
  $ideCalls = { if (Test-Path -LiteralPath $calls) { @([IO.File]::ReadAllLines($calls)) } else { @() } }
  $run = { param([string[]]$more)
    $o = & powershell -NoProfile -ExecutionPolicy Bypass -File $selfPath -Profile $prof @more | Out-String
    $script:selfCode = $LASTEXITCODE
    $o
  }
  $read = { param([string]$rel) [IO.File]::ReadAllText((Join-Path $T $rel)) }
  $has = { param([string]$rel, [string]$s) (& $read $rel).Contains($s) }

  # B12: an unknown flag is an error - exit 2, the usage line, nothing written
  $out = & { $ErrorActionPreference = 'Continue'; & powershell -NoProfile -ExecutionPolicy Bypass -File $selfPath -Profile $prof -Nope 2>&1 | Out-String }
  if ($LASTEXITCODE -ne 2) { return "unknown flag exited $LASTEXITCODE" }
  if (-not $out.Contains('usage: install.ps1')) { return 'unknown flag usage line' }
  if (@(Get-ChildItem -LiteralPath $T -Recurse -File | Where-Object { $_.Name -ne 'fake-ide.ps1' }).Count -ne 0) { return 'unknown flag wrote files' }

  # dry run first: says what it would write, writes nothing (the profile included)
  $out = & $run @('-DryRun')
  if ($script:selfCode -ne 0) { return "dry run exited $script:selfCode" }
  if (-not $out.Contains("would write function ops in $prof")) { return 'dry-run ops line' }
  if (-not $out.Contains("would write $T\.pi\agent\prompts\list-ticket-zordon.md")) { return 'dry-run command line' }
  if (-not $out.Contains("would write $T\.pi\agent\extensions\skillator-ops.ts")) { return 'dry-run pi extension line' }
  if (-not $out.Contains("would install the ops board extension $T\.gemini\config\skills\ops-board\antigravity\skillator-ops.vsix with $env:SKILLATOR_AGY_IDE")) { return 'dry-run antigravity extension line' }
  if (@(& $ideCalls).Count -ne 0) { return 'dry run called the Antigravity IDE' }
  if (-not $out.Contains("would write $T\.gemini\config\skills\skillator-pending\SKILL.md")) { return 'dry-run skill-command line' }
  if (-not $out.Contains("would write $T\.gemini\antigravity-cli\skills\skillator-pending\SKILL.md")) { return 'dry-run agy-cli skill-command line' }
  if (-not $out.Contains("would write $T\.config\opencode\commands\team-messages.md")) { return 'dry-run opencode command line' }
  if (-not $out.Contains("would write $frag")) { return 'dry-run fragment line' }
  if (Test-Path -LiteralPath $frag) { return 'dry run wrote the fragment' }
  if (-not $out.Contains("ops   sh $($T.Replace('\', '/'))/.config/opencode/skills/ops-board/ops/ops.sh <repo>")) { return 'opencode ops launch line' }
  # F67: XDG_CONFIG_HOME moves opencode's dir, as it does for opencode itself
  New-Item -ItemType Directory -Force (Join-Path $T 'xdg\opencode') | Out-Null
  $env:XDG_CONFIG_HOME = Join-Path $T 'xdg'
  $out = & $run @('-DryRun')
  Remove-Item Env:XDG_CONFIG_HOME
  if ($script:selfCode -ne 0) { return "XDG dry run exited $script:selfCode" }
  if (-not $out.Contains("would write $T\xdg\opencode\commands\skillator-pending.md")) { return 'opencode under XDG_CONFIG_HOME' }
  if (Test-Path -LiteralPath $prof) { return 'dry run wrote the profile' }
  if (Test-Path -LiteralPath (Join-Path $T '.codex\skills\skillator-pending')) { return 'dry run wrote a command file' }

  $scoped = Join-Path $T 'isolated gemini profile'
  New-Item -ItemType Directory -Path $scoped | Out-Null
  # F204: a full install's old command skill dir in Gemini's skills - skillator's, so refreshed
  New-Item -ItemType Directory -Path "$scoped\skills\skillator-update" | Out-Null
  [IO.File]::WriteAllText("$scoped\skills\skillator-update\SKILL.md", "---`nname: skillator-update`n---`nold {{SKILLS}}/.skillator-source`n")
  $null = & powershell -NoProfile -ExecutionPolicy Bypass -File $selfPath -Force -TargetHost gemini -TargetProfile $scoped
  if ($LASTEXITCODE -ne 0) { return "scoped update exited $LASTEXITCODE" }
  foreach ($name in 'skillator-update','skillator-update-all') {
    if (-not (Test-Path -LiteralPath "$scoped\commands\$name.toml" -PathType Leaf)) { return "scoped update missing $name" }
  }
  if ([IO.File]::ReadAllText("$scoped\skills\skillator-update\SKILL.md") -notmatch 'profile running this command') { return 'scoped Gemini update left an old command skill dir stale' }
  if (Test-Path -LiteralPath "$scoped\skills\skillator-update-all") { return 'scoped Gemini update wrote a new Antigravity command' }
  # F204: a profile given with a trailing separator is the same profile - pi's prompts and extension
  # follow it (/ here: PowerShell 5.1 hands a quoted trailing \ to a native command as an escaped quote)
  $scopedPi = Join-Path $T 'isolated pi profile'
  New-Item -ItemType Directory -Path $scopedPi | Out-Null
  $null = & powershell -NoProfile -ExecutionPolicy Bypass -File $selfPath -Force -TargetHost pi -TargetProfile "$scopedPi/"
  if ($LASTEXITCODE -ne 0) { return "scoped pi update exited $LASTEXITCODE" }
  foreach ($f in 'prompts\skillator-update.md', 'extensions\skillator-ops.ts') { if (-not (Test-Path -LiteralPath "$scopedPi\$f" -PathType Leaf)) { return "scoped pi update with a trailing separator missing $f" } }
  if ([IO.File]::ReadAllText("$scopedPi\skills\.skillator-version") -cne "$pluginVersion`n") { return 'scoped update did not record the installed version' }
  if ((Test-Path -LiteralPath $frag) -or (Test-Path -LiteralPath $defProf) -or (Test-Path -LiteralPath "$T\.codex\skills") -or (Test-Path -LiteralPath "$T\.gemini\skills") -or @(& $ideCalls).Count) { return 'scoped update wrote outside the selected profile' }

  $out = & $run @()
  if ($script:selfCode -ne 0) { return "install exited $script:selfCode" }
  if (-not $out.Contains('Codex: $skillator-ops opens the board')) { return 'install summary has no Codex $skillator-ops line (F105)' }
  # F268: trust-hooks summary (live grant may soft-fail without hooks; the line must still appear)
  if (-not ($out.Contains('hooks Codex:') -or $out.Contains('codex-trust-hooks:'))) { return 'install summary has no Codex hooks trust line (F268)' }
  # F89: the ops tab's Windows Terminal profile, the shipped fragment byte for byte, and how to remove it
  if (-not (Test-Path -LiteralPath $frag -PathType Leaf)) { return 'Windows Terminal fragment not written' }
  if ([IO.File]::ReadAllText($frag) -cne [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'mods\ops-board\ops\wt-fragment.json'))) { return 'Windows Terminal fragment differs from the shipped one' }
  if (-not ([IO.File]::ReadAllText($frag).Contains('"name": "skillator ops"'))) { return 'fragment profile name' }
  if (-not $out.Contains("remove: Remove-Item -Recurse '$(Split-Path -Parent $frag)'")) { return 'fragment remove line' }
  # F102: the font size the user picks, written and kept across runs; 11 = the shipped bytes
  # (the IDE calls these runs make are dropped, so the ide-calls check below still sees one install)
  $callsBefore = [IO.File]::ReadAllText($calls)
  $out = & $run @('-OpsFontSize', '9'); if ($script:selfCode -ne 0) { return "font run exited $script:selfCode" }
  if (-not ([IO.File]::ReadAllText($frag).Contains('"size": 9'))) { return 'font size 9 not written' }
  $out = & $run @(); if (-not ([IO.File]::ReadAllText($frag).Contains('"size": 9'))) { return 'font size reset by a plain run' }
  $out = & { $ErrorActionPreference = 'Continue'; & powershell -NoProfile -ExecutionPolicy Bypass -File $selfPath -Profile $prof -OpsFontSize 3 2>&1 | Out-String }
  if ($LASTEXITCODE -ne 2 -or -not $out.Contains('usage: install.ps1') -or -not ([IO.File]::ReadAllText($frag).Contains('"size": 9'))) { return 'font size 3 accepted' }
  $out = & $run @('-OpsFontSize', '11')
  if ([IO.File]::ReadAllText($frag) -cne [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'mods\ops-board\ops\wt-fragment.json'))) { return 'font size 11 is not the shipped fragment' }
  [IO.File]::WriteAllText($calls, $callsBefore)
  # B6: every frontmatter in commands\ and host-commands\ must be valid YAML or pi never registers
  # the command. No YAML parser in the installer, so a narrow check: an unquoted plain value
  # holding ": " (the one slip that bit /archive-zordon). Quote such a value.
  foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'commands'), (Join-Path $PSScriptRoot 'host-commands') -Recurse -Filter '*.md' -File)) {
    $ls = [IO.File]::ReadAllLines($f.FullName)
    if ($ls.Count -eq 0 -or $ls[0].TrimEnd() -ne '---') { continue }
    for ($i = 1; $i -lt $ls.Count -and $ls[$i].TrimEnd() -ne '---'; $i++) {
      if ($ls[$i] -match '^[A-Za-z_-]+:\s+([^"''\[{|>&*!#%\s].*)$' -and $Matches[1].Contains(': ')) { return "frontmatter has an unquoted ': ' (invalid YAML, pi will not register the command): $($f.FullName): $($ls[$i])" }
    }
  }
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'commands\verify-shifu.md') -PathType Leaf)) { return 'B6 scan misses commands\verify-shifu.md' }
  # F71: /pending-sentinel ships on Claude Code (commands\) and every host, and the scan reaches it
  foreach ($f in 'commands\pending-sentinel.md', 'host-commands\cursor\pending-sentinel.md',
                 'host-commands\pi\pending-sentinel.md', 'host-commands\opencode\pending-sentinel.md',
                 'host-commands\antigravity\pending-sentinel\SKILL.md', 'host-commands\gemini\pending-sentinel.toml') {
    if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $f) -PathType Leaf)) { return "missing source $f" }
  }
  if (@(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'commands'), (Join-Path $PSScriptRoot 'host-commands') -Recurse -Filter '*.md' -File | Where-Object { $_.FullName -match 'pending-sentinel' }).Count -ne 5) { return 'B6 scan misses a pending-sentinel file' }
  # F73: /gauntlet-plan and /gauntlet-run - Claude Code runs them with the Workflow tool, every
  # other host with its delegate (F101); descriptions quoted (B6)
  foreach ($n in 'gauntlet-plan', 'gauntlet-run') {
    foreach ($f in "commands\$n.md", "host-commands\cursor\$n.md", "host-commands\pi\$n.md",
                   "host-commands\opencode\$n.md", "host-commands\antigravity\$n\SKILL.md", "host-commands\gemini\$n.toml") {
      if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $f) -PathType Leaf)) { return "missing source $f" }
    }
    if (@(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'commands'), (Join-Path $PSScriptRoot 'host-commands') -Recurse -Filter '*.md' -File | Where-Object { $_.FullName -match $n }).Count -ne 5) { return "B6 scan misses a $n file" }
    $ct = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "commands\$n.md"))
    if ($ct -cnotmatch '(?m)^description: "') { return "commands\$n.md description not quoted" }
    if (-not $ct.Contains('Workflow')) { return "commands\$n.md does not name the Workflow tool" }
    if (-not $ct.Contains('skillator:relay-morpheus')) { return "commands\$n.md does not load relay-morpheus" }
  }
  if (-not ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'commands\gauntlet-plan.md'))).Contains('workflow-authoring')) { return 'commands\gauntlet-plan.md does not load workflow-authoring' }
  # A155: with grayskull-power on, every implementer prompt opens with the code-yoda line - the
  # line carried verbatim, in the commands only beside the grayskull.md gate
  $yoda = 'Load skillator:code-yoda first (restraint, full): the smallest diff that meets the ticket - no speculative abstraction, no new dependency, no refactor outside the ticket, no ceremony; run its review lens on your diff before /code-review and cut what it flags.'
  $gated = { param([string]$text) @($text -split "`n" | Where-Object { $_.Contains($yoda) -and $_.Contains('.skillator/grayskull.md') }).Count -gt 0 }
  foreach ($f in 'skills\relay-morpheus\references\chain.md', 'skills\relay-morpheus\references\marathon.md',
                 'skills\tasks-sentinels\SKILL.md', 'skills\relay-morpheus\templates\marathon-workflow.js') {
    if (-not ([IO.File]::ReadAllText((Join-Path $PSScriptRoot $f))).Contains($yoda)) { return "$f does not carry the code-yoda line (A155)" }
  }
  if (-not ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'skills\grayskull-power\references\arming.md'))).Contains('skillator:code-yoda first')) { return 'arming.md does not say code-yoda carries to implementers (A155)' }
  foreach ($n in 'pending-sentinel', 'gauntlet-plan', 'gauntlet-run') {
    foreach ($f in "commands\$n.md", "host-commands\cursor\$n.md", "host-commands\pi\$n.md",
                   "host-commands\opencode\$n.md", "host-commands\antigravity\$n\SKILL.md", "host-commands\gemini\$n.toml") {
      if (-not (& $gated ([IO.File]::ReadAllText((Join-Path $PSScriptRoot $f))))) { return "$f has no grayskull-gated code-yoda line (A155)" }
    }
  }
  # F88: every /pending-sentinel copy maps no argument / sequential / parallel / a count to RELAY_CHAIN_PARALLEL
  foreach ($f in 'commands\pending-sentinel.md', 'host-commands\cursor\pending-sentinel.md',
                 'host-commands\pi\pending-sentinel.md', 'host-commands\opencode\pending-sentinel.md',
                 'host-commands\antigravity\pending-sentinel\SKILL.md', 'host-commands\gemini\pending-sentinel.toml') {
    $ct = [IO.File]::ReadAllText((Join-Path $PSScriptRoot $f))
    foreach ($r in '| nothing, `sequential`, `1` | sequential | unset', '| `parallel`, `max`, `parallel max` | parallel | the number of ticket stages', '| `parallel 2`, `2` | parallel, capped | 2 |') {
      if (-not $ct.Contains($r)) { return "$f has no mode row '$r' (F88)" }
    }
  }
  # F112: one marathon command - the mode is a plan shape (template PLAN.mode + check; marathon.md mode table)
  $mw = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'skills\relay-morpheus\templates\marathon-workflow.js'))
  if (-not $mw.Contains("mode: 'sequential',")) { return 'marathon-workflow.js PLAN has no mode line (F112)' }
  if (-not $mw.Contains("PLAN.mode must be 'sequential', 'parallel' or 'parallel <N>'")) { return 'marathon-workflow.js does not check PLAN.mode (F112)' }
  if (Get-Command node -ErrorAction SilentlyContinue) {
    $mwt = Join-Path $T 'mw.mjs'
    # the Workflow tool runs the script as an async function body (nested returns are legal) - wrap it the same way
    [IO.File]::WriteAllText($mwt, "await (async () => {`n" + (($mw -replace '(?m)^export ', '') -replace "(?m)^(      \{ stage: 0, code: 'XXXX', ticket: 'F0'.*)$", "`$1`n      { stage: 1, code: 'YYYY', ticket: 'F1', files: ['b'], done: 'd', prompt: 'p' },") + "`n})()")
    $o = & { $ErrorActionPreference = 'Continue'; & node --input-type=module -e "import {pathToFileURL} from 'node:url'; globalThis.args={phase:1}; await import(pathToFileURL(process.argv[1]).href)" -- $mwt 2>&1 | Out-String }
    if ($o -notmatch [regex]::Escape('PLAN.mode sequential needs one ticket per phase - phase 1 holds 2')) { return "marathon-workflow.js runs a two-ticket phase under mode sequential (F112): $o" }
  }
  $mm = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'skills\relay-morpheus\references\marathon.md'))
  foreach ($r in '| nothing, `sequential`, `1` | sequential | one ticket | unset |', '| `parallel`, `max`, `parallel max` | parallel | every file-disjoint ticket that fits | the number of stages in the phase |', '| `parallel 2`, `2` | parallel, capped | at most 2 file-disjoint tickets | 2 |') {
    if (-not $mm.Contains($r)) { return "marathon.md has no mode row '$r' (F112)" }
  }
  if (-not $mm.Contains('### Mode - sequential or parallel (F112)')) { return 'marathon.md has no Mode section (F112)' }
  foreach ($r in '| Explicit own legacy; pending and landed only | regenerate in place |', '| Modern PLAN.mode present | skip; keep saved plan |', '| Any active worker or in-flight stage | refuse; wait for completion |', '| Implicit, ambiguous or mixed target | refuse; print explicit target command |', '| Failed stage needing retry | refuse; existing retry flow first |', '| Parked or unresolved replacement stage | refuse; resolve existing hold first |') {
    if (-not $mm.Contains($r)) { return "marathon.md has no recovery decision '$r' (A162)" }
  }
  foreach ($n in 'gauntlet-plan', 'gauntlet-run') {
    foreach ($f in "commands\$n.md", "host-commands\cursor\$n.md", "host-commands\pi\$n.md", "host-commands\opencode\$n.md", "host-commands\antigravity\$n\SKILL.md", "host-commands\gemini\$n.toml") {
      $ct = [IO.File]::ReadAllText((Join-Path $PSScriptRoot $f))
      foreach ($r in '| nothing, `sequential`, `1` | sequential | one ticket | unset |', '| `parallel`, `max`, `parallel max` | parallel | every file-disjoint ticket that fits | the number of stages in the phase |', '| `parallel 2`, `2` | parallel, capped | at most 2 file-disjoint tickets | 2 |') {
        if (-not $ct.Contains($r)) { return "$f has no mode row '$r' (F112)" }
      }
      # A162: every host routes a legacy refusal to the guarded in-place recovery.
      foreach ($r in 'Legacy recovery (A162)', '/gauntlet-plan <mode> <IDs>', 'PLAN.mode', 'planned in RUN-<id>') {
        if (-not $ct.Contains($r)) { return "$f has no legacy recovery pin '$r' (A162)" }
      }
      if (-not $ct.Contains('say it is not an option and stop')) { return "$f has no bad-first-word refusal (F112)" }
      if (($f -like 'commands\*' -or $f -like 'host-commands\pi\*') -and $ct -cnotmatch '(?m)^argument-hint: "\[sequential\|parallel\] \[N\|max\]') { return "$f argument-hint has no mode (F112)" }
    }
  }
  $ct = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'commands\gauntlet-run.md'))
  if (-not $ct.Contains('plans the marathon')) { return 'commands\gauntlet-run.md does not plan and run in one go (F112)' }
  if (-not $ct.Contains('the saved plan fixes its shape')) { return 'commands\gauntlet-run.md has no RUN-id mode refusal (F112)' }
  $cmds = @('.codex\skills\skillator-pending\SKILL.md', '.codex\skills\list-ticket-zordon\SKILL.md',
            '.gemini\commands\skillator-pending.toml', '.gemini\commands\list-ticket-zordon.toml',
            '.cursor\commands\skillator-pending.md', '.cursor\commands\list-ticket-zordon.md',
            '.pi\agent\prompts\skillator-pending.md', '.pi\agent\prompts\list-ticket-zordon.md',
            '.gemini\config\skills\skillator-pending\SKILL.md', '.gemini\config\skills\list-ticket-zordon\SKILL.md',
            '.gemini\skills\skillator-pending\SKILL.md', '.gemini\skills\list-ticket-zordon\SKILL.md',
            '.codex\skills\engage-picard\SKILL.md', '.gemini\commands\engage-picard.toml', '.cursor\commands\engage-picard.md',
            '.pi\agent\prompts\engage-picard.md', '.gemini\config\skills\engage-picard\SKILL.md', '.gemini\skills\engage-picard\SKILL.md',
            '.codex\skills\archive-zordon\SKILL.md', '.gemini\commands\archive-zordon.toml', '.cursor\commands\archive-zordon.md',
            '.pi\agent\prompts\archive-zordon.md', '.gemini\config\skills\archive-zordon\SKILL.md', '.gemini\skills\archive-zordon\SKILL.md',
            '.codex\skills\sync-zordon\SKILL.md', '.gemini\commands\sync-zordon.toml', '.cursor\commands\sync-zordon.md',
            '.pi\agent\prompts\sync-zordon.md', '.gemini\config\skills\sync-zordon\SKILL.md', '.gemini\skills\sync-zordon\SKILL.md',
            '.gemini\antigravity-cli\skills\skillator-pending\SKILL.md', '.gemini\antigravity-cli\skills\list-ticket-zordon\SKILL.md',
            '.gemini\antigravity-cli\skills\engage-picard\SKILL.md', '.gemini\antigravity-cli\skills\archive-zordon\SKILL.md',
            '.gemini\antigravity-cli\skills\sync-zordon\SKILL.md',
            '.codex\skills\skillator-update\SKILL.md', '.gemini\commands\skillator-update.toml', '.cursor\commands\skillator-update.md',
            '.pi\agent\prompts\skillator-update.md', '.gemini\config\skills\skillator-update\SKILL.md', '.gemini\skills\skillator-update\SKILL.md',
            '.gemini\antigravity-cli\skills\skillator-update\SKILL.md',
            '.codex\skills\team-messages\SKILL.md', '.gemini\commands\team-messages.toml', '.cursor\commands\team-messages.md',
            '.pi\agent\prompts\team-messages.md', '.gemini\config\skills\team-messages\SKILL.md', '.gemini\skills\team-messages\SKILL.md',
            '.gemini\antigravity-cli\skills\team-messages\SKILL.md', '.codex\skills\teams-uhura\scripts\team.mjs',
            '.config\opencode\commands\skillator-pending.md', '.config\opencode\commands\list-ticket-zordon.md', '.config\opencode\commands\engage-picard.md',
            '.config\opencode\commands\archive-zordon.md', '.config\opencode\commands\sync-zordon.md',
            '.config\opencode\commands\skillator-update.md', '.config\opencode\commands\team-messages.md',
            '.config\opencode\commands\skillator-ops.md',
            '.codex\skills\pending-sentinel\SKILL.md', '.gemini\commands\pending-sentinel.toml', '.cursor\commands\pending-sentinel.md',
            '.pi\agent\prompts\pending-sentinel.md', '.gemini\config\skills\pending-sentinel\SKILL.md', '.gemini\skills\pending-sentinel\SKILL.md',
            '.gemini\antigravity-cli\skills\pending-sentinel\SKILL.md', '.config\opencode\commands\pending-sentinel.md',
            '.codex\skills\verify-shifu\SKILL.md', '.gemini\commands\verify-shifu.toml', '.cursor\commands\verify-shifu.md', '.pi\agent\prompts\verify-shifu.md',
            '.gemini\config\skills\verify-shifu\SKILL.md', '.gemini\skills\verify-shifu\SKILL.md', '.gemini\antigravity-cli\skills\verify-shifu\SKILL.md',
            '.config\opencode\commands\verify-shifu.md',
            '.codex\skills\gauntlet-plan\SKILL.md', '.gemini\commands\gauntlet-plan.toml', '.cursor\commands\gauntlet-plan.md', '.pi\agent\prompts\gauntlet-plan.md',
            '.gemini\config\skills\gauntlet-plan\SKILL.md', '.gemini\skills\gauntlet-plan\SKILL.md', '.gemini\antigravity-cli\skills\gauntlet-plan\SKILL.md',
            '.config\opencode\commands\gauntlet-plan.md',
            '.codex\skills\gauntlet-run\SKILL.md', '.gemini\commands\gauntlet-run.toml', '.cursor\commands\gauntlet-run.md', '.pi\agent\prompts\gauntlet-run.md',
            '.gemini\config\skills\gauntlet-run\SKILL.md', '.gemini\skills\gauntlet-run\SKILL.md', '.gemini\antigravity-cli\skills\gauntlet-run\SKILL.md',
            '.config\opencode\commands\gauntlet-run.md',
            '.codex\skills\code-vader\SKILL.md', '.gemini\commands\code-vader.toml', '.cursor\commands\code-vader.md', '.pi\agent\prompts\code-vader.md',
            '.config\opencode\commands\code-vader.md', '.gemini\config\skills\code-vader\SKILL.md',
            '.codex\skills\skillator-sync\SKILL.md', '.gemini\commands\skillator-sync.toml', '.cursor\commands\skillator-sync.md', '.pi\agent\prompts\skillator-sync.md',
            '.config\opencode\commands\skillator-sync.md', '.gemini\config\skills\skillator-sync\SKILL.md',
            '.codex\skills\message-uhura\SKILL.md', '.gemini\commands\message-uhura.toml', '.cursor\commands\message-uhura.md', '.pi\agent\prompts\message-uhura.md',
            '.config\opencode\commands\message-uhura.md', '.gemini\config\skills\message-uhura\SKILL.md',
            '.codex\skills\skillator-ops\SKILL.md', '.gemini\config\skills\skillator-ops\SKILL.md', '.gemini\skills\skillator-ops\SKILL.md', '.gemini\antigravity-cli\skills\skillator-ops\SKILL.md',
            '.codex\skills\peers\SKILL.md', '.gemini\antigravity-cli\skills\peers\SKILL.md', '.gemini\config\skills\peers\SKILL.md', '.gemini\skills\peers\SKILL.md',
            '.cursor\commands\peers.md', '.pi\agent\prompts\peers.md', '.config\opencode\commands\peers.md', '.gemini\commands\peers.toml')
  foreach ($f in $cmds + @('.gemini\antigravity-cli\skills\tickets-zordon\SKILL.md', '.codex\skills\ops-board\ops\app.ts', '.codex\skills\ops-board\commands\skillator-ops.txt', '.pi\agent\skills\ops-board\hooks\lib\board.ts',
                           '.pi\agent\skills\ops-board\ops\package.json', '.pi\agent\skills\ops-board\hooks\lib\package.json',
                           '.pi\agent\skills\ops-board\pi\index.ts', '.pi\agent\skills\ops-board\pi\ops.ts', '.pi\agent\skills\ops-board\ops\engine.ts',
                           '.pi\agent\extensions\skillator-ops.ts', '.pi\agent\extensions\skillator-shifu.ts', '.config\opencode\skills\tickets-zordon\SKILL.md',
                           '.config\opencode\skills\teams-uhura\scripts\team.mjs', '.config\opencode\skills\ops-board\ops\ops.ps1',
                           '.codex\skills\clone-odo\scripts\odo.ps1', '.codex\skills\clone-odo\scripts\parity.py',
                           '.config\opencode\skills\clone-odo\templates\features.csv',
                           '.codex\skills\skill-prometheus\SKILL.md', '.codex\skills\skill-prometheus\references\testing.md', '.codex\skills\skill-smith\SKILL.md')) {
    if (-not (Test-Path -LiteralPath (Join-Path $T $f) -PathType Leaf)) { return "missing $f" }
  }
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'skills\clone-odo\scripts\odo.ps1') selftest *> $null; if ($LASTEXITCODE -ne 0) { return 'clone-odo tools selftest failed (skills\clone-odo\scripts\odo.ps1 selftest)' }
  # F67: opencode - the skills in its global skills dir, the seven commands in its commands\
  # dir, each substituted with that dest, arguments by $ARGUMENTS (BOM, CR, placeholder: the $cmds loop)
  $oc = '.config\opencode'
  foreach ($n in 'skillator-pending', 'list-ticket-zordon', 'engage-picard', 'archive-zordon', 'sync-zordon', 'skillator-update', 'skillator-update-all', 'team-messages', 'pending-sentinel', 'verify-shifu', 'analyse-shifu', 'gauntlet-plan', 'gauntlet-run') {
    $ot = & $read "$oc\commands\$n.md"
    if (-not $ot.StartsWith("---`n")) { return "opencode $n has no frontmatter" }
    if ($ot -cnotmatch '(?m)^description: ') { return "opencode $n description" }
    if ($ot -cmatch '(?m)^argument-hint: ') { return "opencode $n kept pi's argument-hint" }
    if ($n -notin 'engage-picard','skillator-update' -and -not $ot.Contains("$T\$oc\skills/")) { return "opencode $n not substituted with its own dest" }
    if ($n -ne 'skillator-pending' -and -not $ot.Contains('$ARGUMENTS')) { return "opencode $n args" }
  }
  if (-not (& $has "$oc\commands\skillator-pending.md" "sh $T\$oc\skills/tickets-zordon/scripts/pending.sh")) { return 'opencode pending not substituted' }
  if (-not (& $has "$oc\commands\skillator-update-all.md" "$T\$oc\skills/.skillator-source")) { return 'opencode skillator-update-all not substituted' }
  if (-not (& $has "$oc\commands\team-messages.md" "$T\$oc\skills/teams-uhura/scripts/team.mjs inbox --unread --mark-read")) { return 'opencode team-messages not substituted' }
  if (-not (& $has "$oc\commands\team-messages.md" "$T\$oc\skills/teams-uhura/scripts/team.mjs say --file <that path>")) { return 'opencode team-messages reply not by say --file' }
  foreach ($bad in @("<<'EOF'", "@'", 'say "')) { if (& $has "$oc\commands\team-messages.md" $bad) { return 'opencode team-messages puts reply text in shell source' } }
  if ([IO.File]::ReadAllText((Join-Path $T "$oc\skills\.skillator-source")) -cne "$PSScriptRoot`n") { return "source pointer in $oc\skills" }
  if (-not (Test-Path -LiteralPath (Join-Path $T "$oc\skills\tickets-zordon\.skillator-owned") -PathType Leaf)) { return 'opencode skill has no ownership marker' }
  $mf = @([IO.File]::ReadAllLines((Join-Path $T "$oc\skills\.skillator-installed")))
  foreach ($n in 'skillator-pending', 'list-ticket-zordon', 'engage-picard', 'archive-zordon', 'sync-zordon', 'skillator-update', 'team-messages', 'pending-sentinel', 'verify-shifu', 'analyse-shifu', 'gauntlet-plan', 'gauntlet-run', 'skillator-ops') { if ($mf -ccontains $n) { return 'command in opencode manifest' } }
  # /skillator-update-all names opencode among the hosts it refreshes, on every host.
  foreach ($f in '.codex\skills\skillator-update\SKILL.md', '.cursor\commands\skillator-update.md', '.pi\agent\prompts\skillator-update.md',
                 '.gemini\commands\skillator-update.toml', '.gemini\skills\skillator-update\SKILL.md',
                 '.gemini\config\skills\skillator-update\SKILL.md', '.gemini\antigravity-cli\skills\skillator-update\SKILL.md', "$oc\commands\skillator-update.md") {
    if (-not (& $has $f '-TargetProfile')) { return "scoped update missing target profile in $f" }
    $f = $f.Replace('skillator-update', 'skillator-update-all')
    if (-not (& $has $f 'opencode')) { return "skillator-update-all does not name opencode in $f" }
    foreach ($guard in 'rev-parse --show-toplevel', 'git -C <checkout-root> pull --ff-only', 'Re-check both installers', 'never merge, reset, stash or force', 'nongit cache') {
      if (-not (& $has $f $guard)) { return "skillator-update-all missing $guard in $f" }
    }
  }
  if (-not (& $has '.codex\skills\skillator-pending\SKILL.md' "sh $T\.codex\skills/tickets-zordon/scripts/pending.sh")) { return 'codex skill not substituted' }
  if (-not (& $has '.codex\skills\peers\SKILL.md' "node $T\.codex\skills/peers-uhura/scripts/peers.mjs inbox")) { return 'codex peers skill not substituted' }
  if (-not (& $has '.gemini\config\skills\skillator-pending\SKILL.md' "$T\.gemini\config\skills/tickets-zordon/SKILL.md")) { return 'agy skill not substituted with its own dest' }
  if (-not (& $has '.gemini\skills\list-ticket-zordon\SKILL.md' "$T\.gemini\skills/tickets-zordon/SKILL.md")) { return 'agy skill not substituted with its own dest' }
  # B8: agy 1.4.5 reads ~/.gemini/antigravity-cli/skills - its commands point at that dest
  if (-not (& $has '.gemini\antigravity-cli\skills\skillator-pending\SKILL.md' "$T\.gemini\antigravity-cli\skills/tickets-zordon/SKILL.md")) { return 'agy-cli skill not substituted with its own dest' }
  # F276 P3: /peers in every Antigravity dest (agy's antigravity-cli, the IDE's config, Gemini's
  # skills), each pointing at its own peers.mjs; and the checkpoint rule reaches agy:
  # GEMINI.md -> .skillator/grayskull.md -> /grayskull-power -> PEERS_RULE, in the installed copy
  foreach ($d in '.gemini\antigravity-cli\skills', '.gemini\config\skills', '.gemini\skills') {
    if (-not (& $has "$d\peers\SKILL.md" "node $T\$d/peers-uhura/scripts/peers.mjs inbox")) { return "agy peers skill not substituted in $d" }
    if (-not (Test-Path -LiteralPath (Join-Path $T "$d\peers-uhura\scripts\peers.mjs") -PathType Leaf)) { return "missing $d\peers-uhura\scripts\peers.mjs" }
    if (-not (& $has "$d\grayskull-power\SKILL.md" '**Peers (F276, F285).**')) { return "no peers rule in $d\grayskull-power\SKILL.md" }
    if (-not (& $has "$d\grayskull-power\SKILL.md" '../peers-uhura/scripts/peers.mjs" inbox')) { return "peers rule in $d\grayskull-power\SKILL.md does not run peers.mjs inbox" }
  }
  # F276 P4: /peers on the file hosts, each pointing at its own dest's peers.mjs
  foreach ($p in @(@('.cursor\commands\peers.md', '.cursor\skills'), @('.pi\agent\prompts\peers.md', '.pi\agent\skills'),
                   @('.config\opencode\commands\peers.md', '.config\opencode\skills'), @('.gemini\commands\peers.toml', '.gemini\skills'))) {
    if (-not (& $has $p[0] "node $T\$($p[1])/peers-uhura/scripts/peers.mjs inbox")) { return "peers not substituted in $($p[0])" }
    if (-not (Test-Path -LiteralPath (Join-Path $T "$($p[1])\peers-uhura\scripts\peers.mjs") -PathType Leaf)) { return "missing $($p[1])\peers-uhura\scripts\peers.mjs" }
    if (& $has $p[0] '{{SKILLS}}') { return "placeholder left in $($p[0])" }
  }
  $arm = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'skills\grayskull-power\references\arming.md'))
  if (-not $arm.Contains('| `GEMINI.md` | Antigravity | `@.skillator/grayskull.md` |')) { return 'arming.md has no GEMINI.md pointer for Antigravity' }
  if (-not $arm.Contains('Antigravity: `/grayskull-power`')) { return 'grayskull.md template does not route Antigravity to /grayskull-power' }
  $gp = '.gemini\commands\skillator-pending.toml'
  if ((& $read $gp) -notmatch '(?m)^!\{powershell ') { return "gemini shell injection in $gp" }
  if (-not (& $has $gp "!{powershell -NoProfile -ExecutionPolicy Bypass -File `"$T\.gemini\skills\tickets-zordon\scripts\pending.ps1`"}")) { return "gemini pending path in $gp" }
  if ((& $read $gp) -match '(?m)^!\{sh ') { return "gemini pending kept the sh line in $gp" }
  # F65: /skillator-update reads each dest's source pointer (.skillator-source, one line:
  # the repo root this installer ran from) - the command finds its source by it
  foreach ($d in '.codex\skills', '.cursor\skills', '.pi\agent\skills', '.gemini\config\skills', '.gemini\skills', '.gemini\antigravity-cli\skills') {
    $sp = Join-Path $T "$d\.skillator-source"
    if (-not (Test-Path -LiteralPath $sp -PathType Leaf)) { return "source pointer missing in $d" }
    $sb = [IO.File]::ReadAllBytes($sp)
    if ($sb -contains 13 -or ($sb.Length -ge 3 -and $sb[0] -eq 0xEF)) { return "source pointer has a BOM or CR in $d" }
    if ([IO.File]::ReadAllText($sp) -cne "$PSScriptRoot`n") { return "source pointer in $d is not $PSScriptRoot" }
  }
  foreach ($p in @(@('.codex\skills\skillator-update\SKILL.md', '.codex\skills'), @('.cursor\commands\skillator-update.md', '.cursor\skills'),
                   @('.pi\agent\prompts\skillator-update.md', '.pi\agent\skills'), @('.gemini\commands\skillator-update.toml', '.gemini\skills'),
                   @('.gemini\config\skills\skillator-update\SKILL.md', '.gemini\config\skills'), @('.gemini\skills\skillator-update\SKILL.md', '.gemini\skills'),
                   @('.gemini\antigravity-cli\skills\skillator-update\SKILL.md', '.gemini\antigravity-cli\skills'))) {
    $file = $p[0].Replace('skillator-update', 'skillator-update-all')
    if (-not (& $has $file "$T\$($p[1])/.skillator-source")) { return "all-host updater not substituted in $file" }
  }
  if ((& $read '.gemini\antigravity-cli\skills\skillator-update\SKILL.md') -cnotmatch '(?m)^name: skillator-update$') { return 'agy skill name skillator-update' }
  # F66: /team-messages points at the installed teams-uhura script, substituted per dest
  foreach ($p in @(@('.codex\skills\team-messages\SKILL.md', '.codex\skills'), @('.cursor\commands\team-messages.md', '.cursor\skills'),
                   @('.pi\agent\prompts\team-messages.md', '.pi\agent\skills'), @('.gemini\commands\team-messages.toml', '.gemini\skills'),
                   @('.gemini\config\skills\team-messages\SKILL.md', '.gemini\config\skills'), @('.gemini\skills\team-messages\SKILL.md', '.gemini\skills'),
                   @('.gemini\antigravity-cli\skills\team-messages\SKILL.md', '.gemini\antigravity-cli\skills'))) {
    if (-not (& $has $p[0] "$T\$($p[1])/teams-uhura/scripts/team.mjs inbox --unread --mark-read")) { return "team-messages not substituted in $($p[0])" }
    # the reply goes in a file the agent writes with its own tool - never into shell source
    if (-not (& $has $p[0] "$T\$($p[1])/teams-uhura/scripts/team.mjs say --file <that path>")) { return "team-messages reply not by say --file in $($p[0])" }
    foreach ($bad in @("<<'EOF'", "@'", 'say "')) { if (& $has $p[0] $bad) { return "team-messages puts reply text in shell source in $($p[0])" } }
    if (& $has $p[0] '{{SKILLS}}') { return "placeholder left in $($p[0])" }
  }
  if ((& $read '.gemini\antigravity-cli\skills\team-messages\SKILL.md') -cnotmatch '(?m)^name: team-messages$') { return 'agy skill name team-messages' }
  # F71: /pending-sentinel loads relay-morpheus from the host's own dest and takes the agent count
  foreach ($p in @(@('.codex\skills\pending-sentinel\SKILL.md', '.codex\skills'), @('.cursor\commands\pending-sentinel.md', '.cursor\skills'),
                   @('.pi\agent\prompts\pending-sentinel.md', '.pi\agent\skills'), @('.gemini\commands\pending-sentinel.toml', '.gemini\skills'),
                   @('.gemini\config\skills\pending-sentinel\SKILL.md', '.gemini\config\skills'), @('.gemini\skills\pending-sentinel\SKILL.md', '.gemini\skills'),
                   @('.gemini\antigravity-cli\skills\pending-sentinel\SKILL.md', '.gemini\antigravity-cli\skills'),
                   @('.config\opencode\commands\pending-sentinel.md', '.config\opencode\skills'))) {
    if (-not (& $has $p[0] "$T\$($p[1])/relay-morpheus/SKILL.md")) { return "pending-sentinel not substituted in $($p[0])" }
    if (-not ((& $has $p[0] 'chain merge') -and (& $has $p[0] 'max'))) { return "pending-sentinel has no agent count in $($p[0])" }
    if (-not (& $gated (& $read $p[0]))) { return "pending-sentinel has no grayskull-gated code-yoda line in $($p[0])" }
  }
  if ((& $read '.gemini\antigravity-cli\skills\pending-sentinel\SKILL.md') -cnotmatch '(?m)^name: pending-sentinel$') { return 'agy skill name pending-sentinel' }
  if ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'commands\pending-sentinel.md')) -cnotmatch '(?m)^argument-hint: .*max') { return 'commands\pending-sentinel.md argument-hint has no count' }
  # F73/F101: off Claude Code /gauntlet-plan and /gauntlet-run load relay-morpheus from the
  # host's own dest and run the saved plan with the host's delegate or in-session
  foreach ($n in 'gauntlet-plan', 'gauntlet-run') {
    foreach ($p in @(@(".codex\skills\$n\SKILL.md", '.codex\skills'), @(".cursor\commands\$n.md", '.cursor\skills'),
                     @(".pi\agent\prompts\$n.md", '.pi\agent\skills'), @(".gemini\commands\$n.toml", '.gemini\skills'),
                     @(".gemini\config\skills\$n\SKILL.md", '.gemini\config\skills'), @(".gemini\skills\$n\SKILL.md", '.gemini\skills'),
                     @(".gemini\antigravity-cli\skills\$n\SKILL.md", '.gemini\antigravity-cli\skills'),
                     @(".config\opencode\commands\$n.md", '.config\opencode\skills'))) {
      if (-not (& $has $p[0] '| `parallel 2`, `2` | parallel, capped | at most 2 file-disjoint tickets | 2 |')) { return "$n has no mode table in $($p[0]) (F112)" }
      if (-not (& $has $p[0] "$T\$($p[1])/relay-morpheus/SKILL.md")) { return "$n not substituted in $($p[0])" }
      if (-not ((& $has $p[0] 'chain dispatch') -and (& $has $p[0] '.workflow.js') -and (& $has $p[0] 'Run without the Workflow tool'))) { return "$n does not run the plan with this host's delegate in $($p[0])" }
      if (& $has $p[0] 'pending-sentinel') { return "$n still points at /pending-sentinel in $($p[0])" }
      $o = switch -Wildcard ($p[0]) { '.cursor\*' { 'task' } '.pi\*' { 'subagent', 'session' } '.gemini\skills\*' { 'subagent', 'session' } '.gemini\commands\*' { 'session' } '.config\*' { 'session' } default { 'subagent' } }
      if ($n -eq 'gauntlet-run') { foreach ($w in $o) { if (-not (& $has $p[0] "--owner $w")) { return "$n has no --owner $w in $($p[0])" } }
        if (-not (& $has $p[0] 'RELAY_CHAIN_PARALLEL=')) { return "$n has no RELAY_CHAIN_PARALLEL= in $($p[0])" } }
      if (-not (& $gated (& $read $p[0]))) { return "$n has no grayskull-gated code-yoda line in $($p[0])" }
    }
    if ((& $read ".gemini\antigravity-cli\skills\$n\SKILL.md") -cnotmatch "(?m)^name: $n`$") { return "agy skill name $n" }
  }
  if (-not (& $has '.gemini\commands\list-ticket-zordon.toml' '{{args}}')) { return 'gemini args' }
  if (-not (& $has '.pi\agent\prompts\list-ticket-zordon.md' '$ARGUMENTS')) { return 'pi args' }
  if ((& $read '.pi\agent\prompts\list-ticket-zordon.md') -notmatch '(?m)^argument-hint: ') { return 'pi argument-hint' }
  if ((& $read '.cursor\commands\skillator-pending.md') -notmatch '(?m)^description: ') { return 'cursor description' }
  # F56: pi's extension re-exports the board from the pi dest's ops-board/pi (forward slashes, no BOM, no CR)
  $piExt = "export { default } from `"$($T.Replace('\', '/'))/.pi/agent/skills/ops-board/pi/index.ts`";"
  if (@((& $read '.pi\agent\extensions\skillator-ops.ts').Split("`n")) -cnotcontains $piExt) { return 'pi extension target' }
  $pb = [IO.File]::ReadAllBytes((Join-Path $T '.pi\agent\extensions\skillator-ops.ts'))
  if ($pb[0] -ne 0x2F -or $pb -contains 13) { return 'pi extension has a BOM or CR' }
  $shifuPiExt = $piExt.Replace('/ops-board/pi/index.ts', '/tickets-zordon/scripts/shifu-pi.mjs')
  if (@((& $read '.pi\agent\extensions\skillator-shifu.ts').Split("`n")) -cnotcontains $shifuPiExt) { return 'pi Shifu extension target' }
  if (@(Get-ChildItem -LiteralPath (Join-Path $T '.pi\agent\extensions')).Count -ne 2) { return 'pi extensions dir has an unexpected file' }
  # A145: pi's skills dirs list the three docs in .ignore (pi skips them as skills); the
  # docs are still there at ..\ from every skill, and no other host gets a .ignore
  foreach ($d in '.pi\agent\skills', '.pi\skills') {
    $igl = @([IO.File]::ReadAllLines((Join-Path $T "$d\.ignore")))
    foreach ($f in 'PLATFORMS.md', 'PRACTICE.md', 'WORKFLOW.md') {
      if (-not (Test-Path -LiteralPath (Join-Path $T "$d\$f") -PathType Leaf)) { return "missing $d\$f" }
      if ($igl -cnotcontains "/$f") { return "$d\.ignore does not list /$f" }
    }
  }
  if (Test-Path -LiteralPath (Join-Path $T '.codex\skills\.ignore')) { return 'a non-pi dest got a .ignore' }
  # F57: the Antigravity IDE got one install of the VSIX packed in Antigravity's own dest,
  # and the VSIX's entry requires that dest's ops-board/antigravity/extension.cjs
  $agy = Join-Path $T '.gemini\config\skills\ops-board\antigravity'
  foreach ($f in 'ops.ts', 'extension.cjs', 'pack.mjs', 'package.json') { if (-not (Test-Path -LiteralPath (Join-Path $agy $f) -PathType Leaf)) { return "missing antigravity\$f" } }
  $ic = @(& $ideCalls)
  if ($ic.Count -ne 1 -or $ic[0] -cne "--install-extension $agy\skillator-ops.vsix --force") { return "antigravity ide install call: $($ic -join ' | ')" }
  $vb = [IO.File]::ReadAllBytes((Join-Path $agy 'skillator-ops.vsix'))
  if ($vb[0] -ne 0x50 -or $vb[1] -ne 0x4B) { return 'antigravity vsix is not a zip' }
  if (-not [Text.Encoding]::UTF8.GetString($vb).Contains("require(`"$($agy.Replace('\', '/'))/extension.cjs`")")) { return 'antigravity vsix entry target' }
  # B8: the VSIX is packed and installed from ~/.gemini/config/skills only
  foreach ($d in '.gemini\skills', '.gemini\antigravity-cli\skills') {
    if (Test-Path -LiteralPath (Join-Path $T "$d\ops-board\antigravity\skillator-ops.vsix")) { return "antigravity vsix packed in $d" }
  }
  # F90: codex runs the commands as skills - <codex home>\skills\<n>\SKILL.md with name and
  # description (no placeholder, BOM or CR: the $cmds loop), and no custom prompt written
  foreach ($n in 'skillator-pending', 'list-ticket-zordon', 'engage-picard', 'archive-zordon', 'sync-zordon', 'skillator-update', 'skillator-update-all', 'team-messages', 'pending-sentinel', 'verify-shifu', 'analyse-shifu', 'gauntlet-plan', 'gauntlet-run') {
    $ct = & $read ".codex\skills\$n\SKILL.md"
    if (-not $ct.StartsWith("---`n") -or $ct -cnotmatch "(?m)^name: $n`$" -or $ct -cnotmatch '(?m)^description: ') { return "codex skill $n frontmatter" }
    if (Test-Path -LiteralPath (Join-Path $T ".codex\prompts\$n.md")) { return "codex prompt $n.md written" }
  }
  # F105/F171: $skillator-ops - a skill on the skill-command hosts only (codex, agy), the board by its own
  # dest's script, always -Open / --open; no ops command where pi and Claude Code have /ops
  foreach ($d in '.codex\skills', '.gemini\config\skills', '.gemini\skills', '.gemini\antigravity-cli\skills') {
    $ct = & $read "$d\skillator-ops\SKILL.md"
    if ($ct -cnotmatch '(?m)^name: skillator-ops$' -or $ct -cnotmatch '(?m)^description: ') { return "skillator-ops skill frontmatter in $d" }
    if (-not ($ct.Contains("`"$T\$d/ops-board/ops/ops.ps1`" -Repo <repo root> -Open") -and $ct.Contains("`"$T\$d/ops-board/ops/ops.sh`" <repo root> --open") -and $ct.Contains('ops --open'))) { return "skillator-ops skill not substituted or not --open in $d" }
  }
  foreach ($f in '.cursor\commands\ops.md', '.gemini\commands\ops.toml', '.pi\agent\prompts\ops.md',
                 '.cursor\commands\skillator-ops.md', '.gemini\commands\skillator-ops.toml', '.pi\agent\prompts\skillator-ops.md') {
    if (Test-Path -LiteralPath (Join-Path $T $f)) { return "ops command written to $f" }
  }
  # F171: the unique names are the only names - no plain twin is written to any host
  foreach ($n in 'verify-subagent', 'marathon-plan', 'marathon-run', 'engage', 'archive-tickets', 'list-tickets', 'sync-tickets', 'pending-subagent', 'pending', 'upstream-sync', 'ops') {
    foreach ($f in ".codex\skills\$n", ".gemini\config\skills\$n", ".gemini\skills\$n", ".gemini\antigravity-cli\skills\$n",
                   ".cursor\commands\$n.md", ".pi\agent\prompts\$n.md", ".gemini\commands\$n.toml", "$oc\commands\$n.md") {
      if (Test-Path -LiteralPath (Join-Path $T $f)) { return "plain command $n written to $f" }
    }
  }
  # F159/F171: opencode /skillator-ops command written with --once and -Open
  $ocOps = Join-Path $T "$oc\commands\skillator-ops.md"
  if (-not (Test-Path -LiteralPath $ocOps -PathType Leaf)) { return 'missing opencode skillator-ops.md' }
  if (-not (& $has "$oc\commands\skillator-ops.md" "$T\$oc\skills/ops-board/ops/ops.ps1")) { return 'opencode ops not substituted' }
  if (-not (& $has "$oc\commands\skillator-ops.md" '--once')) { return 'opencode ops has no --once' }
  if (-not (& $has "$oc\commands\skillator-ops.md" '-Open')) { return 'opencode ops has no -Open' }
  if ((& $read '.gemini\config\skills\skillator-pending\SKILL.md') -cnotmatch '(?m)^name: skillator-pending$') { return 'agy skill name' }
  if ((& $read '.gemini\skills\list-ticket-zordon\SKILL.md') -cnotmatch '(?m)^name: list-ticket-zordon$') { return 'agy skill name' }
  if ([IO.File]::ReadAllBytes((Join-Path $T '.pi\agent\prompts\skillator-pending.md'))[0] -ne 0x2D) { return 'pi prompt does not start with - (BOM?)' }
  foreach ($f in $cmds) {
    $b = [IO.File]::ReadAllBytes((Join-Path $T $f))
    if ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF) { return "BOM in $f" }
    if ($b -contains 13) { return "CR in $f" }
    if ((& $read $f).Contains('{{SKILLS}}')) { return "placeholder left in $f" }
  }
  foreach ($d in '.codex\skills', '.gemini\config\skills', '.gemini\skills', '.gemini\antigravity-cli\skills') {
    $mf =@([IO.File]::ReadAllLines((Join-Path $T "$d\.skillator-installed")))
    if ($mf -ccontains 'skillator-pending' -or $mf -ccontains 'list-ticket-zordon' -or $mf -ccontains 'engage-picard' -or $mf -ccontains 'archive-zordon' -or $mf -ccontains 'sync-zordon' -or $mf -ccontains 'skillator-update' -or $mf -ccontains 'team-messages' -or $mf -ccontains 'pending-sentinel' -or $mf -ccontains 'verify-shifu' -or $mf -ccontains 'analyse-shifu' -or $mf -ccontains 'gauntlet-plan' -or $mf -ccontains 'gauntlet-run' -or $mf -ccontains 'skillator-ops') { return "command skill in manifest $d" }
    if (Test-Path -LiteralPath (Join-Path $T "$d\skillator-pending\.skillator-owned")) { return "command skill carries an ownership marker in $d" }
  }
  $opsLine = "-File '$T\.cursor\skills\ops-board\ops\ops.ps1' @args"
  $count = { @(Select-String -LiteralPath $prof -SimpleMatch -Pattern '# >>> skillator ops >>>').Count }
  if ((& $count) -ne 1) { return 'profile does not hold one ops block' }
  if (-not ([IO.File]::ReadAllText($prof).Contains($opsLine))) { return 'ops function target (first dest: cursor, since claude-code has no plugin here)' }

  # second run: command files are rewritten, installed skills are not, the
  # skill-commands survive the prune and lose a stale marker an older run left
  [IO.File]::AppendAllText((Join-Path $T '.codex\skills\skillator-pending\SKILL.md'), "stale`n")
  [IO.File]::AppendAllText((Join-Path $T '.pi\agent\extensions\skillator-ops.ts'), "stale`n")
  [IO.File]::AppendAllText((Join-Path $T '.gemini\skills\skillator-pending\SKILL.md'), "stale`n")
  [IO.File]::WriteAllText((Join-Path $T '.gemini\skills\list-ticket-zordon\.skillator-owned'), '')
  [IO.File]::WriteAllText((Join-Path $T '.pi\agent\skills\tickets-zordon\.selftest-sentinel'), '')
  [IO.File]::AppendAllText((Join-Path $T '.pi\agent\skills\.ignore'), 'my-own-line')
  # A218/F90: what older runs wrote under a retired name is retired - a loose file renamed
  # to .skillator-retired (recoverable), a skill dir removed only with an intact marker and
  # nothing else in it - only when the body is skillator's, never through a link, and the
  # dry run names exactly the actions the real run takes
  $body = { param([string]$n)
    switch ($n) {
      'engage' { 'Show it once, under `**Engaged prompt:**`' }
      'ops' { 'sh "/x/ops-board/ops/ops.sh" <repo root> --open' }
      'skillator-update' { 'cat /x/.skillator-source' }
      'team-messages' { 'node /x/teams-uhura/scripts/team.mjs inbox' }
      default { 'Load /x/tickets-zordon/SKILL.md' }
    }
  }
  $seed = { param([string]$f, [string]$n)
    New-Item -ItemType Directory -Force (Split-Path -Parent (Join-Path $T $f)) | Out-Null
    [IO.File]::WriteAllText((Join-Path $T $f), "$(& $body $n)`n")
  }
  $wants = New-Object 'Collections.Generic.List[string]'
  $ret = { param([string]$f) $wants.Add("        retired $T\$f -> $T\$f.skillator-retired (delete it if unused)") }
  # pi's prompts dir behind a junction: nothing in it is touched
  Move-Item -LiteralPath (Join-Path $T '.pi\agent\prompts') -Destination (Join-Path $T 'pi-prompts')
  New-Item -ItemType Junction -Path (Join-Path $T '.pi\agent\prompts') -Target (Join-Path $T 'pi-prompts') | Out-Null
  New-Item -ItemType Directory -Force (Join-Path $T '.codex\prompts') | Out-Null
  [IO.File]::WriteAllText((Join-Path $T '.codex\prompts\my-own.md'), "mine`n")
  [IO.File]::WriteAllText((Join-Path $T '.cursor\commands\my-cmd.md'), "mine`n")
  foreach ($n in $retired + @('skillator-update', 'team-messages')) { & $seed ".codex\prompts\$n.md" $n; & $ret ".codex\prompts\$n.md" }
  foreach ($n in $retired + @('upstream-sync', 'ops')) {
    foreach ($d in '.codex\skills', '.gemini\config\skills', '.gemini\skills', '.gemini\antigravity-cli\skills') {
      & $seed "$d\$n\SKILL.md" $n
      if ("$d\$n" -eq '.gemini\config\skills\sync-tickets') {
        Write-Owned (Join-Path $T "$d\$n") (Join-Path $T "$d\$n"); $wants.Add("        removed dir $T\$d\$n")
      } elseif ("$d\$n" -eq '.codex\skills\engage') {
        [IO.File]::WriteAllText((Join-Path $T "$d\$n\notes.txt"), "mine`n"); $wants.Add("        kept $T\$d\${n}: holds files skillator did not write")
      } else { & $ret "$d\$n\SKILL.md" }
    }
    & $seed "$oc\commands\$n.md" $n
    if ($n -eq 'marathon-plan') {
      [IO.File]::WriteAllText((Join-Path $T "$oc\commands\$n.md.skillator-retired"), "older`n")
      $wants.Add("        kept $T\$oc\commands\${n}.md: $T\$oc\commands\${n}.md.skillator-retired exists")
    } else { & $ret "$oc\commands\$n.md" }
    if ($n -eq 'ops') { continue }
    & $seed ".cursor\commands\$n.md" $n; & $ret ".cursor\commands\$n.md"
    if ($n -eq 'list-tickets') {
      [IO.File]::WriteAllText((Join-Path $T ".gemini\commands\$n.toml"), "my own list`n")
      $wants.Add("        kept $T\.gemini\commands\${n}.toml: not written by skillator")
    } else { & $seed ".gemini\commands\$n.toml" $n; & $ret ".gemini\commands\$n.toml" }
    & $seed ".pi\agent\prompts\$n.md" $n; $wants.Add("        kept $T\.pi\agent\prompts\${n}.md: a link or under one")
  }
  # a user's own file under a retired name: with a skillator mention it is renamed, not lost
  [IO.File]::WriteAllText((Join-Path $T '.cursor\commands\pending.md'), "my notes: run skillator:tickets-zordon, then deploy`n")
  $acts = { param([string]$o)
    @($o -split "`r?`n" | Where-Object { $_ -cmatch '^        (would retire|retired|would remove dir|removed dir|kept [A-Za-z]:\\)' } |
      ForEach-Object { $_ -creplace '^        would retire ', '        retired ' -creplace '^        would remove dir ', '        removed dir ' -creplace ' \(delete it if unused\)$', '' }) -join "`n"
  }
  $out = & $run @('-DryRun')
  if ($script:selfCode -ne 0) { return "retired dry run exited $script:selfCode" }
  $dry = & $acts $out
  if (-not (Test-Path -LiteralPath (Join-Path $T '.cursor\commands\engage.md')) -or (Test-Path -LiteralPath (Join-Path $T '.cursor\commands\engage.md.skillator-retired')) -or
      -not (Test-Path -LiteralPath (Join-Path $T '.gemini\config\skills\sync-tickets'))) { return 'dry run touched a retired command' }
  $out = & $run @()
  if ($script:selfCode -ne 0) { return "second install exited $script:selfCode" }
  if (-not $dry -or (& $acts $out) -cne $dry) { return 'dry run actions differ from the real run' }
  $lines = $out -split "`r?`n"
  foreach ($w in $wants) {
    if ($lines -cnotcontains $w) { return "not done: $w" }
    if ($w -cmatch '^        retired (.+?) -> ') {
      $a = $Matches[1]
      if ((Test-Path -LiteralPath $a) -or -not (Test-Path -LiteralPath "$a.skillator-retired" -PathType Leaf)) { return "$a not retired" }
    }
  }
  if ((& $read '.cursor\commands\pending.md.skillator-retired') -cne "my notes: run skillator:tickets-zordon, then deploy`n") { return "a user's renamed pending.md not recoverable" }
  if ((& $read '.gemini\commands\list-tickets.toml') -cne "my own list`n") { return "a user's own list-tickets.toml touched" }
  if (-not (Test-Path -LiteralPath (Join-Path $T '.codex\skills\engage\SKILL.md')) -or -not (Test-Path -LiteralPath (Join-Path $T '.codex\skills\engage\notes.txt'))) { return 'a skill dir with a user file touched' }
  if (Test-Path -LiteralPath (Join-Path $T '.gemini\config\skills\sync-tickets')) { return 'an intact owned skill dir kept' }
  if (-not (Test-Path -LiteralPath (Join-Path $T "$oc\commands\marathon-plan.md")) -or (& $read "$oc\commands\marathon-plan.md.skillator-retired") -cne "older`n") { return 'an existing .skillator-retired overwritten' }
  foreach ($n in $retired + @('upstream-sync')) { if (-not (Test-Path -LiteralPath (Join-Path $T "pi-prompts\$n.md"))) { return "$n.md under a linked dir touched" } }
  if (-not (Test-Path -LiteralPath (Join-Path $T '.cursor\commands\my-cmd.md')) -or -not (Test-Path -LiteralPath (Join-Path $T '.codex\prompts\my-own.md'))) { return 'a user command of another name touched' }
  # a dir above the file that Get-Item cannot return is never taken for a plain dir
  # (the stub passes -Force -ErrorAction on: a missing file is no error, as in Test-UnderLink)
  $unr = Join-Path $T 'unreadable'
  New-Item -ItemType Directory -Force $unr | Out-Null
  $unrFile = Join-Path $unr 'x.md'
  $underLink = & {
    function Get-Item { param($LiteralPath) if ($LiteralPath -ceq $unr) { return $null }; Microsoft.PowerShell.Management\Get-Item @PSBoundParameters @args }
    Test-UnderLink $unrFile
  }
  if (-not $underLink) { return 'an unreadable dir above a retired file not kept' }
  # A225: Rename-Retired covers a refused move, a moved-but-mismatched target, and a failing read
  $refused = Join-Path $T 'mv-refused.md'
  [IO.File]::WriteAllText($refused, "Load /x/tickets-zordon/SKILL.md`n")
  $outRefused = & {
    function Move-Item { param($LiteralPath, $Destination) }
    (Rename-Retired $refused 6>&1 | Out-String).Trim()
  }
  if ($outRefused -cne "warn  $refused not retired (kept)" -or -not (Test-Path -LiteralPath $refused)) {
    return "a refused move not kept: $outRefused"
  }
  $mismatch = Join-Path $T 'mv-mismatch.md'
  [IO.File]::WriteAllText($mismatch, "Load /x/tickets-zordon/SKILL.md`n")
  $outMismatch = & {
    function Move-Item { param($LiteralPath, $Destination)
      Remove-Item -LiteralPath $LiteralPath -Force
      [IO.File]::WriteAllText($Destination, "corrupted`n")
    }
    (Rename-Retired $mismatch 6>&1 | Out-String).Trim()
  }
  $mismatchTo = "$mismatch.skillator-retired"
  if ($outMismatch -cne "warn  $mismatchTo mismatched" -or (Test-Path -LiteralPath $mismatch) -or -not (Test-Path -LiteralPath $mismatchTo)) {
    return "a moved-but-mismatched target not warned: $outMismatch"
  }
  $locked = Join-Path $T 'read-fail.md'
  [IO.File]::WriteAllText($locked, "Load /x/tickets-zordon/SKILL.md`n")
  $outLocked = & {
    function Read-Retired { param($item)
      $script:testLock = [IO.File]::Open($item.FullName, 'Open', 'ReadWrite', 'None')
      return 'Load /x/tickets-zordon/SKILL.md'
    }
    try { (Rename-Retired $locked 6>&1 | Out-String).Trim() }
    finally { if ($script:testLock) { $script:testLock.Close(); $script:testLock = $null } }
  }
  if ($outLocked -cne "warn  $locked not retired (kept)" -or -not (Test-Path -LiteralPath $locked)) {
    return "a failing read did not keep file: $outLocked"
  }
  $igl = @([IO.File]::ReadAllLines((Join-Path $T '.pi\agent\skills\.ignore')))
  if ($igl -cnotcontains 'my-own-line') { return 'pi .ignore lost a user line' }
  if (@($igl | Where-Object { $_ -ceq '/PLATFORMS.md' }).Count -ne 1) { return 'pi .ignore lines duplicated on the second run' }
  if (& $has '.codex\skills\skillator-pending\SKILL.md' 'stale') { return 'codex skill-command not rewritten' }
  if (& $has '.pi\agent\extensions\skillator-ops.ts' 'stale') { return 'pi extension not rewritten' }
  if (@(& $ideCalls).Count -ne 2) { return 'antigravity extension not reinstalled on the second run' }
  if (-not (Test-Path -LiteralPath (Join-Path $T '.gemini\skills\skillator-pending\SKILL.md'))) { return 'agy skill-command pruned' }
  if (& $has '.gemini\skills\skillator-pending\SKILL.md' 'stale') { return 'agy skill-command not rewritten' }
  if (Test-Path -LiteralPath (Join-Path $T '.gemini\skills\list-ticket-zordon\.skillator-owned')) { return 'stale marker kept on a skill-command' }
  if (-not (Test-Path -LiteralPath (Join-Path $T '.pi\agent\skills\tickets-zordon\.selftest-sentinel'))) { return 'installed skill was rewritten' }
  # A224: a current command file behind a link, and an antigravity skill dir behind a
  # link holding its marker: the run writes neither file and deletes no marker through
  # the link, and says kept for each. The commands dir is junctioned (A218's seeding):
  # a file symlink needs a privilege this user may not hold.
  $outside = Join-Path $T 'link-outside'
  New-Item -ItemType Directory -Force (Join-Path $outside 'skill') | Out-Null
  [IO.File]::WriteAllText((Join-Path $outside 'skill\SKILL.md'), "user skill bytes`n")
  [IO.File]::WriteAllText((Join-Path $outside 'skill\.skillator-owned'), "skillator-owned 2`n")
  Move-Item -LiteralPath (Join-Path $T '.cursor\commands') -Destination (Join-Path $outside 'commands')
  [IO.File]::WriteAllText((Join-Path $outside 'commands\skillator-update.md'), "user command bytes`n")
  New-Item -ItemType Junction -Path (Join-Path $T '.cursor\commands') -Target (Join-Path $outside 'commands') | Out-Null
  Remove-Item -LiteralPath (Join-Path $T '.gemini\skills\skillator-update') -Recurse -Force
  New-Item -ItemType Junction -Path (Join-Path $T '.gemini\skills\skillator-update') -Target (Join-Path $outside 'skill') | Out-Null
  $out = & $run @()
  if ($script:selfCode -ne 0) { return "linked install exited $script:selfCode" }
  if (([IO.File]::ReadAllText((Join-Path $outside 'commands\skillator-update.md'))) -cne "user command bytes`n") { return 'a linked command file was overwritten' }
  if (([IO.File]::ReadAllText((Join-Path $outside 'skill\SKILL.md'))) -cne "user skill bytes`n") { return 'a linked skill was overwritten' }
  if (-not (Test-Path -LiteralPath (Join-Path $outside 'skill\.skillator-owned') -PathType Leaf)) { return 'a marker was deleted through a linked skill dir' }
  $lines = $out -split "`r?`n"
  foreach ($k in '.cursor\commands\skillator-update.md', '.gemini\skills\skillator-update\SKILL.md', '.gemini\skills\skillator-update\.skillator-owned') {
    if ($lines -cnotcontains "        kept $T\${k}: a link or under one") { return "no kept line for $k" }
  }
  if ((& $count) -ne 1) { return 'second run: profile does not hold one ops block' }

  # a damaged profile - two blocks around a user line - ends with one block, user line kept
  $blk = "# >>> skillator ops >>>`nfunction ops { 'old' }`n# <<< skillator ops <<<`n"
  [IO.File]::WriteAllText($prof, "Set-Alias ll ls`n$blk`n$blk")
  $out = & $run @()
  if ($script:selfCode -ne 0) { return "third install exited $script:selfCode" }
  if ((& $count) -ne 1) { return 'duplicate ops blocks not collapsed' }
  $pt = [IO.File]::ReadAllText($prof)
  if (-not $pt.Contains('Set-Alias ll ls')) { return 'user line lost from the profile' }
  if (-not $pt.Contains($opsLine)) { return 'ops function target after the repair' }
  if (-not $out.Contains('removed 1 duplicate')) { return 'duplicate removal not reported' }

  # a UTF-16 LE profile (BOM) with a non-ASCII line is written back as UTF-16 LE, line kept
  $uline = '# caf' + [char]0xE9 + ' ' + [char]0x00FC + 'ber'
  $u16 = New-Object Text.UnicodeEncoding $false, $true
  [IO.File]::WriteAllBytes($prof, [byte[]]($u16.GetPreamble() + $u16.GetBytes("$uline`r`n")))
  $null = & $run @()
  if ($script:selfCode -ne 0) { return "fourth install exited $script:selfCode" }
  $ub = [IO.File]::ReadAllBytes($prof)
  if ($ub.Length -lt 2 -or $ub[0] -ne 0xFF -or $ub[1] -ne 0xFE) { return 'UTF-16 LE profile lost its BOM' }
  $ut = $u16.GetString($ub, 2, $ub.Length - 2)
  if (-not $ut.Contains($uline)) { return 'non-ASCII line lost from a UTF-16 LE profile' }
  if (-not $ut.Contains($opsLine)) { return 'ops function target in a UTF-16 LE profile' }

  # B13: a profile that cannot be read (held open with no sharing - ReadAllBytes throws, as
  # it does on a OneDrive placeholder with the app stopped): one warning, the rest still runs, exit 0
  Remove-Item -LiteralPath $frag -Force
  $lock = [IO.File]::Open($prof, 'Open', 'ReadWrite', 'None')
  try { $out = & $run @() } finally { $lock.Close() }
  if ($script:selfCode -ne 0) { return "unreadable profile install exited $script:selfCode" }
  if (-not $out.Contains("warn  function ops not written: cannot update $prof")) { return 'unreadable profile warning line' }
  if (-not $out.Contains('pass -Profile <path> to choose another')) { return 'unreadable profile -Profile way out' }
  if (-not (Test-Path -LiteralPath $frag)) { return 'Windows Terminal fragment not written after an unreadable profile' }

  # the plugin installed: the function still runs the first dest written (refreshed every
  # run), never the versioned plugin cache a plugin update can remove
  $P = Join-Path $T 'p'
  foreach ($m in '.cursor', '.claude\plugins\cache\skillator', 'pc\mods\ops-board\ops') { New-Item -ItemType Directory -Force (Join-Path $P $m) | Out-Null }
  [IO.File]::WriteAllText((Join-Path $P 'pc\mods\ops-board\ops\ops.ps1'), '')
  [IO.File]::WriteAllText((Join-Path $P '.claude\plugins\installed_plugins.json'),
    ('{"plugins":{"skillator@skillator":[{"installPath":"' + (Join-Path $P 'pc').Replace('\', '\\') + '"}]}}'))
  $prof2 = Join-Path $P 'profile.ps1'
  $env:HOME = $P; $env:USERPROFILE = $P; $env:CODEX_HOME = Join-Path $P '.codex'
  $null = & powershell -NoProfile -ExecutionPolicy Bypass -File $selfPath -Profile $prof2 | Out-String
  if ($LASTEXITCODE -ne 0) { return "plugin install exited $LASTEXITCODE" }
  # no IDE CLI: the antigravity dest says so and installs nothing
  $env:HOME = $T; $env:USERPROFILE = $T; $env:CODEX_HOME = Join-Path $T '.codex'
  $env:SKILLATOR_AGY_IDE = Join-Path $T 'none.ps1'
  $out = & $run @('-DryRun')
  if (-not $out.Contains('skip  the Antigravity IDE ops board (no antigravity-ide CLI found)')) { return 'no-IDE skip line' }
  # B9: no -Profile and a USERPROFILE / HOME that is not the real user profile dir (the
  # temp one): the profile step is skipped with a note, the default profile left unwritten
  $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $selfPath | Out-String
  if ($LASTEXITCODE -ne 0) { return "no -Profile install exited $LASTEXITCODE" }
  if (-not $out.Contains('note  function ops not written: USERPROFILE is not your user profile dir')) { return 'no-Profile note line (scratch USERPROFILE)' }
  if (Test-Path -LiteralPath $defProf) { return 'default profile written with a scratch USERPROFILE and no -Profile' }
  if (-not ([IO.File]::ReadAllText($prof2).Contains("-File '$P\.cursor\skills\ops-board\ops\ops.ps1' @args"))) { return 'ops function target with the plugin installed (first dest written, not the plugin cache)' }
  return ''
}

if ($SelfTest) {
  $saved = @{ HOME = $env:HOME; USERPROFILE = $env:USERPROFILE; CODEX_HOME = $env:CODEX_HOME; SKILLATOR_AGY_IDE = $env:SKILLATOR_AGY_IDE; SKILLATOR_DEFAULT_PROFILE = $env:SKILLATOR_DEFAULT_PROFILE; XDG_CONFIG_HOME = $env:XDG_CONFIG_HOME; LOCALAPPDATA = $env:LOCALAPPDATA }
  $T = Join-Path ([IO.Path]::GetTempPath()) ("skillator-selftest-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Force $T | Out-Null
  $T = (Get-Item -LiteralPath $T).FullName.TrimEnd('\')
  try { $why = Invoke-SelfTest $T }
  catch { $why = "selftest threw: $($_.Exception.Message)" }
  finally {
    foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process') }
    Remove-Item -LiteralPath $T -Recurse -Force -ErrorAction SilentlyContinue
  }
  if ($why) { Write-Output "FAIL: $why"; exit 1 }
  Write-Output 'ok'; exit 0
}

$writtenDests = @()
if ($TargetHost) {
  if (Test-UnderLink $TargetProfile) { Stop-Target 'TargetProfile must not be a reparse point or under one' }
  if ($TargetHost -eq 'muse') {
    $env:MUSE_CONFIG_DIR = $TargetProfile
    Write-Muse
    exit 0
  }

  $dest = Join-Path $TargetProfile 'skills'
  # both sides links resolved: an installer reached through a junction still sees its own source
  $srcReal = Resolve-Real $src
  $sep = [IO.Path]::DirectorySeparatorChar   # A254: '/' under pwsh on Linux/macOS
  $scopedDests = @($dest)
  # F204: a full install also fills ~\.pi\skills (the pi row in $targets), so pi's default
  # profile refreshes it too; any other pi profile has no such sibling and leaves it alone
  if ($TargetHost -ceq 'pi') {
    $piHome = Join-Path $HOME '.pi'
    if ([string]::Equals((Resolve-Real $TargetProfile), (Resolve-Real (Join-Path $piHome 'agent')), [StringComparison]::OrdinalIgnoreCase)) {
      $scopedDests += Join-Path $piHome 'skills'
    } else {
      Write-Host "note  ~/.pi/skills left alone: $TargetProfile is not pi's default profile (~/.pi/agent)"
    }
  }
  $scopedPaths = @()
  foreach ($sd in $scopedDests) {
    # B38: either way round, every dest - a source under a dest would be removed from under itself mid-install
    $destReal = Resolve-Real $sd
    if ($destReal -eq $srcReal -or $destReal.StartsWith($srcReal + $sep, [StringComparison]::OrdinalIgnoreCase) -or
        $srcReal.StartsWith($destReal + $sep, [StringComparison]::OrdinalIgnoreCase)) {
      Stop-Target 'The selected skills directory overlaps the installer source'
    }
    $scopedPaths += $sd
    if (-not (Test-Path -LiteralPath $sd -PathType Container)) { continue }
    $scopedPaths += @($manifest,'.skillator-source','.skillator-version','.ignore','PLATFORMS.md','PRACTICE.md','WORKFLOW.md','practice','references','ops-board' | ForEach-Object { Join-Path $sd $_ })
  }
  $piExt = Join-Path $TargetProfile 'extensions'
  if ($TargetHost -eq 'pi' -and (Test-Path -LiteralPath $piExt)) {
    $scopedPaths += (Join-Path $piExt 'skillator-ops.ts'), (Join-Path $piExt 'skillator-shifu.ts')
  }
  foreach ($path in $scopedPaths) { if (Test-UnderLink $path) { Stop-Target "Selected profile contains a shared link: $path" } }
  switch ($TargetHost) {
    'claude-code' {
      $pluginDirs = @(Get-ChildItem -LiteralPath (Join-Path $TargetProfile 'plugins') -Recurse -Depth 3 -Directory -Filter 'skillator' -ErrorAction SilentlyContinue)
      if ($pluginDirs.Count -gt 0) { Stop-Target 'Claude Code Skillator uses the native marketplace updater' }
    }
    'codex' { $codexHome = $TargetProfile }
    'cursor' { $cursorConfig = $TargetProfile }
    'gemini' { $geminiConfig = $TargetProfile }
    'pi' { $piAgent = $TargetProfile }
    'opencode' { $ocConfig = $TargetProfile }
  }
  $targets = [ordered]@{}
  $targets[$TargetHost] = @{ Marker = $TargetProfile; Dests = $scopedDests }
}

foreach ($cli in $targets.Keys) {
  $marker = $targets[$cli].Marker
  if (-not (Test-Path -LiteralPath $marker) -and -not (Get-Command $cli -ErrorAction SilentlyContinue)) {
    Write-Host "skip  $cli (not installed)" -ForegroundColor DarkGray
    continue
  }

  # Claude Code's plugin install already provides every skill - leave it alone.
  if ($cli -eq 'claude-code' -and $pluginDirs.Count -gt 0) {
    Write-Host "ok    claude-code (installed via plugin: $($pluginDirs[0].FullName))" -ForegroundColor DarkGray
    continue
  }

  foreach ($dest in $targets[$cli].Dests) {
    Remove-Unshipped $dest
    # a skill linked (symlink or junction) to its own dir in this repo is live - never replace it with a stale copy
    $linked = @(Get-ChildItem -LiteralPath $dest -Directory -ErrorAction SilentlyContinue |
                Where-Object { $_.LinkType -in 'SymbolicLink', 'Junction' -and
                  [string]::Equals((Resolve-Real $_.FullName), (Resolve-Real (Join-Path $src $_.Name)), [StringComparison]::OrdinalIgnoreCase) } |
                ForEach-Object { $_.Name })
    # B37, as install.sh: any other live link is left alone (never replaced or followed), a dangling one reinstalled
    $kept = @($skills | Where-Object {
      $p = Join-Path $dest $_.Name
      $i = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue
      # live: its resolved target exists (Test-Path -PathType Container is true for a dangling one;
      # a target that only cannot be listed - access denied, an offline share - is still live)
      $_.Name -notin $linked -and $i -and $i.LinkType -in 'SymbolicLink', 'Junction' -and
        [IO.Directory]::Exists((Resolve-Real $p))
    } | ForEach-Object { $_.Name })
    foreach ($k in $kept) { Write-Host "        kept $(Join-Path $dest $k): a link to another copy" -ForegroundColor DarkGray }
    $linked += $kept
    # F204: an older run's command wrapper in a shipped skill's place is reinstalled, -Force or not
    $missing = @($skills | Where-Object {
      $md = [IO.Path]::Combine($dest, $_.Name, 'SKILL.md')
      $_.Name -notin $linked -and
      ($Force -or -not (Test-Path -LiteralPath $md) -or (Test-CmdWrapper $md $_.Name))
    })
    # F204: true while every shipped skill here is written, refreshed, the same as this source or a
    # live link to it - only then does .skillator-version claim this source's version
    $current = $kept.Count -eq 0
    # A254: a dest already recorded at this version skips the hashing below (an unmarked copy is still compared)
    $record = Join-Path $dest '.skillator-version'
    $fresh = $pluginVersion -and $(try { [IO.File]::ReadAllText($record).Trim() -ceq $pluginVersion } catch { $false })
    foreach ($s in $(if ($DryRun) { @() } else { $skills })) {
      $t = Join-Path $dest $s.Name
      if ($s.Name -in $linked -or $missing -contains $s) { continue }
      $unmarked = -not (Test-Path -LiteralPath (Join-Path $t $owned))
      # compared while the record still holds, and always for an unmarked copy (adoption)
      if ((-not $current -or $fresh) -and -not $unmarked) { continue }
      if (Test-SameContents $t $s.FullName) {
        # adopt an unmarked copy that is exactly this repo's current skill
        if ($unmarked -and (Test-Path -LiteralPath (Join-Path $t 'SKILL.md') -PathType Leaf)) { Write-Owned $t $s.FullName }
      } else { $current = $false }
    }

    if ($missing.Count -eq 0) {
      $how = if ($linked.Count - $kept.Count -eq $skills.Count) { "symlinked to this repo" } else { "already installed" }
      Write-Host "ok    $cli (all $($skills.Count) skills $how) -> $dest" -ForegroundColor DarkGray
    } else {
      Write-Host "$cli -> $dest" -ForegroundColor Cyan
      foreach ($s in $missing) {
        if ($DryRun) { Write-Host "        would install $($s.Name)"; continue }
        New-Item -ItemType Directory -Force $dest | Out-Null
        $t = Join-Path $dest $s.Name
        $ti = Get-Item -LiteralPath $t -Force -ErrorAction SilentlyContinue
        # B37: a (dangling) link goes by itself - PS 5.1's Remove-Item -Recurse can follow it into its target;
        # any other reparse point (OneDrive Files On-Demand, dedup) is a real folder, removed recursively
        if ($ti -and $ti.LinkType -in 'SymbolicLink', 'Junction') { $ti.Delete() }
        elseif ($ti) { Remove-Item -LiteralPath $t -Recurse -Force }
        if ($Link) {
          try {
            New-Item -ItemType SymbolicLink -Path $t -Target $s.FullName -ErrorAction Stop | Out-Null
            Write-Host "        > $($s.Name) (link)" -ForegroundColor Green
            continue
          } catch {
            Write-Host "        ! symlink denied, copying (enable Developer Mode or run elevated)" -ForegroundColor Yellow
          }
        }
        Copy-Item $s.FullName $t -Recurse -Force
        Write-Owned $t $s.FullName
        Write-Host "        + $($s.Name)" -ForegroundColor Green
      }
    }

    # skills reference PLATFORMS.md / PRACTICE.md / WORKFLOW.md, practice/ and references/ beside the
    # installed skills - refresh them every run, even when no skill needed installing,
    # so the plain `git pull; .\install.ps1` update path picks up doc changes.
    # F55: ops-board\ is the ops terminal app (hooks\lib, types, ops) - same refresh.
    $writtenDests += $dest
    if ($DryRun) {
      Write-Host "        would refresh PLATFORMS.md PRACTICE.md WORKFLOW.md practice\ references\ ops-board\ .skillator-source in $dest"
      if ($cli -eq 'pi') { Write-Host "        would list the three docs in $dest\.ignore (pi skips them as skills)" }
    } else {
      New-Item -ItemType Directory -Force $dest | Out-Null
      foreach ($doc in 'PLATFORMS.md','PRACTICE.md','WORKFLOW.md') {
        Copy-Item (Join-Path $PSScriptRoot $doc) $dest -Force
      }
      $practice = Join-Path $dest 'practice'
      if (Test-Path -LiteralPath $practice) { Remove-Item -LiteralPath $practice -Recurse -Force }
      Copy-Item (Join-Path $PSScriptRoot 'practice') $dest -Recurse -Force
      $references = Join-Path $dest 'references'
      if (Test-Path -LiteralPath $references) { Remove-Item -LiteralPath $references -Recurse -Force }
      Copy-Item (Join-Path $PSScriptRoot 'references') $dest -Recurse -Force
      $board = Join-Path $dest 'ops-board'
      if (Test-Path -LiteralPath $board) { Remove-Item -LiteralPath $board -Recurse -Force }
      New-Item -ItemType Directory -Force (Join-Path $board 'hooks') | Out-Null
      $mod = [IO.Path]::Combine($PSScriptRoot, 'mods', 'ops-board')
      Copy-Item ([IO.Path]::Combine($mod, 'hooks', 'lib')) (Join-Path $board 'hooks') -Recurse -Force
      Copy-Item (Join-Path $mod 'types') $board -Recurse -Force
      Copy-Item (Join-Path $mod 'ops') $board -Recurse -Force
      # F56: pi\, the same board as a pi extension (Write-Commands points pi at it)
      Copy-Item (Join-Path $mod 'pi') $board -Recurse -Force
      # F57: antigravity\, the same board as an Antigravity IDE extension (Write-AgyExt)
      Copy-Item (Join-Path $mod 'antigravity') $board -Recurse -Force
      # A222: commands\, the plugin's own command docs, which the Help tab reads beside ops\
      $boardCmds = New-Item -ItemType Directory -Force (Join-Path $board 'commands')
      Copy-Item ([IO.Path]::Combine($PSScriptRoot, 'commands', '*')) $boardCmds -Include '*.md', '*.txt' -Force
      # LF, no BOM - the same bytes install.sh writes, so either twin reads the other's
      [IO.File]::WriteAllText((Join-Path $dest $manifest), (($shipped -join "`n") + "`n"))
      # F65: the source pointer - one line, the repo root this ran from, so /skillator-update
      # can find a source on a host with no plugin cache (LF, no BOM)
      # F204: never a scoped update's private checkout (<profile>\.skillator-update-source) - the old pointer stays
      if ("$($PSScriptRoot -replace '\\', '/')/" -notmatch '/\.skillator-update-source/') {
        [IO.File]::WriteAllText((Join-Path $dest '.skillator-source'), "$PSScriptRoot`n")
      }
      # F204: the version installed here, which /skillator-update reads before it pulls (LF, no BOM)
      # only a dest this run fully refreshed records it; otherwise a stale record goes
      $record = Join-Path $dest '.skillator-version'
      if ($pluginVersion -and $current) { [IO.File]::WriteAllText($record, "$pluginVersion`n") }
      else { Remove-Item -LiteralPath $record -Force -ErrorAction SilentlyContinue }
      if ($cli -eq 'pi') { Write-PiIgnore $dest }
    }
    Write-Commands $cli $dest
  }
}

# F268 / A268: grant Codex trust for skillator hooks (Codex hashes only) on every
# Codex profile (.codex, .codex-*, ~/.skillator/profiles). Always post-install —
# not only when the default skills dest was written (marketplace plugin hooks can
# change under .codex-bodish while install used a different CODEX_HOME).
function Invoke-CodexHookTrust {
  param([switch]$Would)
  $trustScript = Join-Path $PSScriptRoot 'practice/scripts/codex-trust-hooks.mjs'
  if (-not (Test-Path -LiteralPath $trustScript -PathType Leaf)) { return }
  if ($Would) {
    Write-Host 'hooks Codex: would run practice/scripts/codex-trust-hooks.mjs --all-homes (skillator hooks only)'
    return
  }
  Write-Host 'hooks Codex: trusting skillator hooks via app-server on all Codex homes (F268/A268)'
  try {
    $trustOut = & node $trustScript --all-homes 2>&1 | Out-String
    foreach ($line in ($trustOut -split "`r?`n")) {
      if ($line.Trim().Length -gt 0) { Write-Host "      $line" }
    }
  } catch {
    Write-Host "warn  Codex hook trust skipped: $($_.Exception.Message); approve via /hooks" -ForegroundColor Yellow
  }
}

# Scoped updates keep the profile's board copy current without changing shared launchers.
# A268: always re-trust Codex hooks after any host update — plugin cache changes need it.
if ($TargetHost) {
  Invoke-CodexHookTrust -Would:$DryRun
  exit 0
}

# F134: Muse Code CLI plugin install/update
Write-Muse

# A62a: codex builds before 0.155.0 read only ~\.agents\skills, not $codexHome\skills
# (this installer's codex row). On such a build a fresh install here is silently
# unreachable, so warn and give the one-line fix (or: upgrade codex).
if (Get-Command codex -ErrorAction SilentlyContinue) {
  $cxRaw = ""
  try { $cxRaw = (& codex --version 2>&1 | Out-String).Trim() } catch { $cxRaw = "" }
  $cxOld = $false
  $cxMatch = [regex]::Match($cxRaw, '[0-9]+\.[0-9]+\.[0-9]+')
  if (-not $cxMatch.Success) {
    $cxOld = $true
  } else {
    $cxParts = $cxMatch.Value.Split('.')
    if ([int]$cxParts[0] -eq 0 -and [int]$cxParts[1] -lt 155) { $cxOld = $true }
  }
  if ($cxOld) {
    Write-Host ""
    if (-not $cxMatch.Success) {
      Write-Host "warn  codex --version did not report a version this script can parse: `"$cxRaw`"" -ForegroundColor Yellow
    } else {
      Write-Host "warn  codex $($cxMatch.Value) is older than 0.155.0" -ForegroundColor Yellow
    }
    Write-Host "      that build reads only $HOME\.agents\skills for skills, not $codexHome\skills,"
    Write-Host "      so a fresh install here is invisible to it. Copy the installed skills there:"
    Write-Host "        Copy-Item '$codexHome\skills\*' '$HOME\.agents\skills\' -Recurse -Force"
    Write-Host "      or upgrade codex."
  }
}

# A73: skillator skills left in the shared dir by an older install. Reported, never
# removed - the dir is shared with other tools and deleting from it is the user's call.
$old = @($skills | Where-Object { Test-Path (Join-Path "$HOME\.agents\skills" "$($_.Name)\SKILL.md") } |
        ForEach-Object { $_.Name })
if ($old.Count -gt 0) {
  Write-Host "`nnote  $HOME\.agents\skills still holds skillator skills from an older install:" -ForegroundColor Yellow
  Write-Host "       $($old -join ' ')"
  Write-Host "      codex lists each of these twice, and Gemini CLI prefers them over the fresh"
  Write-Host "      copy in ~\.gemini\skills. This installer no longer writes that dir; remove"
  Write-Host "      those skill folders by hand (and PLATFORMS.md, PRACTICE.md, WORKFLOW.md,"
  Write-Host "      practice\, references\ beside them if nothing else uses them)."
}

Write-Host "`nPrime Agent: no markdown-skill loader - point its AGENTS.md at $src\<skill>\SKILL.md."

# F55: the ops board - one launch line per dest, and `function ops` in the PowerShell
# profile. It runs the first dest this run wrote (its ops-board\ is refreshed every
# run); the Claude Code plugin's copy only when no dest was written - its versioned
# cache dir goes away on a plugin update. Rewritten every run (the dest can change).
# Same as install.sh.
$shimSrc = ''
if ($writtenDests.Count -gt 0) { $shimSrc = Join-Path $writtenDests[0] 'ops-board\ops' }
if (-not $shimSrc) { $shimSrc = Get-PluginOps }
if ($shimSrc) { Write-Host "" }
foreach ($d in $writtenDests) {
  Write-Host "ops   sh $($d.Replace('\', '/'))/ops-board/ops/ops.sh <repo>   (Windows: powershell -NoProfile -ExecutionPolicy Bypass -File $d\ops-board\ops\ops.ps1 -Repo <repo>)"
}
if ($writtenDests -contains "$codexHome\skills") {
  Write-Host 'ops   Codex: $skillator-ops opens the board'
}
# A268: always post-install — every Codex profile, even if this run skipped writing skills
Invoke-CodexHookTrust -Would:$DryRun
# B9: the default profile follows the Documents folder, not HOME - with no -Profile and a
# USERPROFILE that is not the real user profile dir (a scratch install) it is skipped. Only
# USERPROFILE: every dest is under $HOME, which PowerShell takes from it - a HOME of the
# user's own (D:\home, MSYS) moves nothing
$realHome = [IO.Path]::GetFullPath([Environment]::GetFolderPath('UserProfile')).TrimEnd('\')
$scratch = @($env:USERPROFILE | Where-Object { $_ -and [IO.Path]::GetFullPath($_).TrimEnd('\') -ne $realHome })
if ($shimSrc -and -not $PSBoundParameters.ContainsKey('Profile') -and $scratch.Count -gt 0) {
  Write-Host "note  function ops not written: USERPROFILE is not your user profile dir ($realHome) and $Profile is that user's; pass -Profile <path> to write it" -ForegroundColor Yellow
} elseif ($shimSrc) {
  if ($DryRun) {
    Write-Host "        would write function ops in $Profile -> $shimSrc\ops.ps1"
  } else {
    # B13: a profile that cannot be read or written (a OneDrive placeholder with the app
    # stopped) skips this step only - the rest of the install still runs
    try { $dups = Write-OpsFunction $shimSrc $Profile }
    catch {
      Write-Host "warn  function ops not written: cannot update $Profile ($($_.Exception.Message)); pass -Profile <path> to choose another" -ForegroundColor Yellow
      $dups = $null
    }
    if ($null -ne $dups) {
      Write-Host "ops   function ops in $Profile -> $shimSrc\ops.ps1 (new shells; or . `$PROFILE now)"
      if ($writtenDests.Count -eq 0) { Write-Host "      the plugin's copy (no skills dir written) - run this again after a plugin update" }
      Write-Host "      remove: delete the '# >>> skillator ops >>>' block from that file"
      if ($dups -gt 0) { Write-Host "      removed $dups duplicate ops block(s) from $Profile" -ForegroundColor Yellow }
    }
  }
}
# F89: the Windows Terminal profile the ops tab opens in (`ops -Open`): a fragment, read
# when Windows Terminal starts. Rewritten every run. Same as install.sh.
if ($shimSrc -and $env:LOCALAPPDATA) {
  $wtDir = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows Terminal\Fragments\skillator'
  if ($DryRun) {
    Write-Host "        would write $wtDir\ops.json"
  } else {
    New-Item -ItemType Directory -Force $wtDir | Out-Null
    # F102: -OpsFontSize, else the size an earlier run wrote, else the shipped 11
    $size = 11
    $dest = Join-Path $wtDir 'ops.json'
    if ($OpsFontSize) { $size = $OpsFontSize }
    elseif ((Test-Path -LiteralPath $dest) -and ([IO.File]::ReadAllText($dest) -match '"size": (\d+)')) { $size = [int]$Matches[1] }
    $text = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'mods\ops-board\ops\wt-fragment.json')) -replace '"size": \d+', "`"size`": $size"
    [IO.File]::WriteAllText($dest, $text, (New-Object Text.UTF8Encoding $false))
    Write-Host "ops   Windows Terminal profile 'skillator ops' -> $dest$(if ($size -ne 11) { " (font $size)" })"
    Write-Host "      remove: Remove-Item -Recurse '$wtDir'"
  }
}
