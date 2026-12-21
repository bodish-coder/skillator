# Claim-support checker launcher (research-palantir)
#   powershell -NoProfile -ExecutionPolicy Bypass -File claim-support-check.ps1 --selftest
#   powershell -NoProfile -ExecutionPolicy Bypass -File claim-support-check.ps1 ..\tests\fixtures\sample-evidence.json ..\tests\fixtures\sample-claims.json

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Error 'node not found on PATH'
}
& node (Join-Path $here 'claim-support-check.mjs') @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }