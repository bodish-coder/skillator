# peers-uhura (F276) launcher: node peers.mjs with the arguments as given. Same as peers.sh.
#   powershell -NoProfile -ExecutionPolicy Bypass -File peers.ps1 <join|who|inbox|send|lease|unlease|check|beat|end|trust|post|whoami> ...
#   powershell -NoProfile -ExecutionPolicy Bypass -File peers.ps1 inbox --if-due 60   (F278) silent unless 60 s since this session's last check and unread exist
#   powershell -NoProfile -ExecutionPolicy Bypass -File peers.ps1 selftest     node --test peers.test.mjs, then the launcher checks; prints ok
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$here = $PSScriptRoot
$first = $(if ($args.Count -ge 1) { [string]$args[0] } else { '' })
if ($env:SKILLATOR_PEERS -eq 'off' -and $first -ne 'selftest') { [Console]::Out.Write("peers: off`n"); exit 0 }
# the repo top: the OUTERMOST directory up from $start holding a .git entry (dir or file), else
# $null - so a planted nested .git cannot shrink the tree. From inside the user profile the
# walk stops below it: a profile .git (dotfiles) is no boundary - who can write it owns the
# account anyway. A filesystem walk, not git: a git found by an unfiltered PATH lookup could
# be repo-planted.
function Get-Prefix([string]$d) { [IO.Path]::GetFullPath($d).TrimEnd('\', '/') + '\' }
function Get-RepoTop([string]$start) {
  $h = $env:USERPROFILE
  if (-not $h) { $h = [Environment]::GetFolderPath('UserProfile') }
  if ($h) { $h = Get-Prefix $h }
  if ($h -and ($h -ieq (Get-Prefix ([IO.Path]::GetPathRoot($h))) -or
      -not (Get-Prefix $start).StartsWith($h, [StringComparison]::OrdinalIgnoreCase))) { $h = $null }
  $r = $null; $d = $start
  while ($d) {
    if ($h -and (Get-Prefix $d) -ieq $h) { break }
    if (Test-Path -LiteralPath (Join-Path $d '.git')) { $r = $d }
    $d = [IO.Path]::GetDirectoryName($d)
  }
  return $r
}
$cwd = (Get-Location).ProviderPath
$top = Get-RepoTop $cwd
if (-not $top) { $top = $cwd }
$tops = @(Get-Prefix $top)
$own = Get-RepoTop $here   # the launcher's own repo, if any
if ($own) { $tops += Get-Prefix $own }
# A151: the first node.exe in an absolute PATH entry outside both trees - a '.' or relative
# entry, or one inside a repo (a node_modules\.bin), could start a node the repo supplies.
$node = $null
foreach ($p in ($env:Path -split ';')) {
  if ($p -notmatch '^([A-Za-z]:[\\/]|\\\\)') { continue }
  if ($p -match '(^|[\\/])\.{1,2}([\\/]|$)') { continue }   # a `.`/`..` segment: untrusted, like a relative entry
  try { $d = [IO.Path]::GetFullPath($p).TrimEnd('\', '/') + '\' } catch { continue }
  if (@($tops | Where-Object { $d.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) }).Count) { continue }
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
  Invoke-WithEnv 'SKILLATOR_SESSION' '@cx-test1' { & $node $mjs inbox --if-due x --cwd $here 2>$null | Out-Null }
  if ($LASTEXITCODE -ne 2) { Fail "--if-due not passed through: $LASTEXITCODE" }
  # A151: a node in a PATH entry inside the repo is never chosen
  # - even when run from a subfolder holding a planted nested .git (an empty file)
  $t = Join-Path (Get-RepoTop $here) ".peers-selftest-$PID"
  $s = Join-Path (Get-RepoTop $here) ".peers-selftest-nest-$PID"
  # ... nor through a `..` / `.` segment entry that resolves into the repo
  $tt = Get-RepoTop $here; $pp = Split-Path $tt -Parent
  $dots = "$pp\..\$(Split-Path $pp -Leaf)\$(Split-Path $tt -Leaf)\$(Split-Path $t -Leaf);$tt\.\$(Split-Path $t -Leaf)"
  $run = { Invoke-WithEnv 'Path' "$dots;$t;$env:Path" { Invoke-WithEnv 'SKILLATOR_SESSION' '@cx-test1' {
    & (Join-Path $PSHOME 'powershell.exe') -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath whoami --cwd $here 2>&1 } } }
  try {
    New-Item -ItemType Directory -Force -Path $t, $s | Out-Null
    [IO.File]::WriteAllText((Join-Path $t 'node.exe'), 'planted')
    [IO.File]::WriteAllText((Join-Path $s '.git'), '')
    Push-Location -LiteralPath $here
    try { $w = (& $run) -join "`n" } finally { Pop-Location }
    Push-Location -LiteralPath $s
    try { $v = (& $run) -join "`n" } finally { Pop-Location }
  } finally { Remove-Item -LiteralPath $t, $s -Recurse -Force -ErrorAction SilentlyContinue }
  if ($w -cne '@cx-test1 codex env') { Fail "repo-planted node chosen: $w" }
  if ($v -cne '@cx-test1 codex env') { Fail "repo-planted node chosen below a nested .git: $v" }
  # a .git in the user profile (dotfiles) is no boundary: from a repo under it, the top is that repo
  $f = Join-Path (Get-RepoTop $here) ".peers-selftest-home-$PID"
  try {
    New-Item -ItemType Directory -Force -Path (Join-Path $f 'inner\sub') | Out-Null
    [IO.File]::WriteAllText((Join-Path $f '.git'), '')
    [IO.File]::WriteAllText((Join-Path $f 'inner\.git'), '')
    $v = Invoke-WithEnv 'USERPROFILE' $f { Get-RepoTop (Join-Path $f 'inner\sub') }
  } finally { Remove-Item -LiteralPath $f -Recurse -Force -ErrorAction SilentlyContinue }
  if ($v -cne (Join-Path $f 'inner')) { Fail "home .git taken as the repo top: $v" }
  $e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile((Join-Path $here 'keepalive.ps1'), [ref]$null, [ref]$e); if ($e.Count) { Fail 'keepalive.ps1 syntax' }
  [Console]::Out.Write("ok`n"); exit 0
}
& $node $mjs @args
exit $LASTEXITCODE
