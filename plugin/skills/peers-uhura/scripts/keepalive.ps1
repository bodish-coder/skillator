# peers-uhura F278 keepalive, the Windows fallback when Git's sh is not found. Same contract as
# keepalive.sh: beat while the host process (pid + start time) lives, then keepalive-exit once.
#   keepalive.ps1 <ka> <beat> <nonce> <hostPid> <start|0> <interval> <node> <mjs> <code> <top>
# <start> 0 = unknown (a bare - would be read by powershell -File as a parameter name).
# No file text is ever run: <ka> line 1 is only compared with the nonce. Never reads the watchdog hold.
param([string]$Ka, [string]$Beat, [string]$Nonce, [string]$HostPid, [string]$Start, [string]$Interval, [string]$Node, [string]$Mjs, [string]$Code, [string]$Top)
if ($Nonce -cnotmatch '^[0-9a-f]{16}$' -or $HostPid -notmatch '^\d{1,10}$' -or $Interval -notmatch '^\d{1,4}$' -or $Code -cnotmatch '^[a-z0-9_-]+$' -or $Start -notmatch '^(0|\d{8}T\d{6}Z)$') { exit 2 }
foreach ($p in $Ka, $Beat, $Node, $Mjs, $Top) { if (-not $p -or $p -match '^[\\/]{2}' -or $p -notmatch '^[A-Za-z]:[\\/]') { exit 2 } }
function Test-HostUp {
  try { $p = Get-Process -Id ([int]$HostPid) -ErrorAction Stop } catch { return $false }
  if ($Start -eq '0') { return $true }
  try { return $p.StartTime.ToUniversalTime().ToString('yyyyMMddTHHmmssZ') -eq $Start } catch { return $true }
}
while ($true) {
  Start-Sleep -Seconds ([int]$Interval)
  $l = $null; try { $l = [IO.File]::ReadAllLines($Ka)[0] } catch { exit 0 }
  if ($l -cne $Nonce) { exit 0 }
  if (Test-HostUp) { try { [IO.File]::WriteAllText($Beat, "$Nonce`n") } catch { }; continue }
  & $Node $Mjs keepalive-exit $Code $Nonce --cwd $Top *> $null
  exit 0
}
