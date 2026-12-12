# peers-uhura (F276) launcher: node peers.mjs with the arguments as given. Same as peers.sh.
#   powershell -NoProfile -ExecutionPolicy Bypass -File peers.ps1 <who|inbox|send|lease|unlease|check|beat|end|trust|post|whoami> ...
#   powershell -NoProfile -ExecutionPolicy Bypass -File peers.ps1 selftest     node --test peers.test.mjs, then the launcher checks; prints ok
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$here = $PSScriptRoot
$first = $(if ($args.Count -ge 1) { [string]$args[0] } else { '' })
if ($env:SKILLATOR_PEERS -eq 'off' -and $first -ne 'selftest') { [Console]::Out.Write("peers: off`n"); exit 0 }
# the repo top: the nearest directory up from $start holding a .git entry (dir or file), else
# $start. A filesystem walk, not git: a git found by an unfiltered PATH lookup could be repo-planted.
function Get-RepoTop([string]$start) {
  $d = $start
  while ($d) {
    if (Test-Path -LiteralPath (Join-Path $d '.git')) { return $d }
    $d = [IO.Path]::GetDirectoryName($d)
  }
  return $start
}
$top = Get-RepoTop (Get-Location).ProviderPath
$top = [IO.Path]::GetFullPath($top).TrimEnd('\', '/') + '\'
# A151: the first node.exe in an absolute PATH entry outside the repo - a '.' or relative
# entry, or one inside the repo (a node_modules\.bin), could start a node the repo supplies.
$node = $null
foreach ($p in ($env:Path -split ';')) {
  if ($p -notmatch '^([A-Za-z]:[\\/]|\\\\)') { continue }
  try { $d = [IO.Path]::GetFullPath($p).TrimEnd('\', '/') + '\' } catch { continue }
  if ($d.StartsWith($top, [StringComparison]::OrdinalIgnoreCase)) { continue }
  $c = Join-Path $d 'node.exe'
  if (Test-Path -LiteralPath $c -PathType Leaf) { $node = $c; break }
}
if (-not $node) { [Console]::Error.WriteLine('peers: node (>= 20) is not on PATH'); exit 2 }
$mjs = Join-Path $here 'peers.mjs'
# $name set to $value around one call, then put back as it was
function Invoke-WithEnv([string]$name, [string]$value, [scriptblock]$call) {
  $old = [Environment]::GetEnvironmentVariable($name, 'Process')
  [Environment]::SetEnvironmentVariable($name, $value, 'Process')
  try { & $call } finally { [Environment]::SetEnvironmentVariable($name, $old, 'Process') }
}
function Fail([string]$s) { [Console]::Error.WriteLine("FAIL: $s"); exit 1 }
if ($first -eq 'selftest') {
  & $node --test (Join-Path $here 'peers.test.mjs') 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail 'peers.test.mjs' }
  $w = (Invoke-WithEnv 'SKILLATOR_SESSION' '@cx-test1' { & $node $mjs whoami --cwd $here }) -join "`n"
  if ($w -cne '@cx-test1 codex env') { Fail "whoami through the launcher: $w" }
  $w = (Invoke-WithEnv 'SKILLATOR_PEERS' 'off' { & (Join-Path $PSHOME 'powershell.exe') -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath who }) -join "`n"
  if ($w -cne 'peers: off') { Fail "off: $w" }
  Invoke-WithEnv 'SKILLATOR_SESSION' 'nodash' { & $node $mjs whoami --cwd $here 2>$null | Out-Null }
  $c = $LASTEXITCODE
  if ($c -ne 2) { Fail "exit code not passed through: $c" }
  # A151: a node in a PATH entry inside the repo is never chosen
  $t = Join-Path (Get-RepoTop $here) ".peers-selftest-$PID"
  New-Item -ItemType Directory -Force -Path $t | Out-Null
  [IO.File]::WriteAllText((Join-Path $t 'node.exe'), 'planted')
  Push-Location -LiteralPath $here
  try {
    $w = (Invoke-WithEnv 'Path' "$t;$env:Path" { Invoke-WithEnv 'SKILLATOR_SESSION' '@cx-test1' {
      & (Join-Path $PSHOME 'powershell.exe') -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath whoami --cwd $here 2>&1 } }) -join "`n"
  } finally { Pop-Location; Remove-Item -LiteralPath $t -Recurse -Force }
  if ($w -cne '@cx-test1 codex env') { Fail "repo-planted node chosen: $w" }
  [Console]::Out.Write("ok`n"); exit 0
}
& $node $mjs @args
exit $LASTEXITCODE
