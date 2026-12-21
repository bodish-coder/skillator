# upgrade-reactor plan launcher
#   powershell -NoProfile -ExecutionPolicy Bypass -File upgrade-plan.ps1 --selftest

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Error 'node not found on PATH'
}
& node (Join-Path $here 'upgrade-plan.mjs') @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }