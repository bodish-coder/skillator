# Mom Test scorer launcher (discover-palantir)
#   powershell -NoProfile -ExecutionPolicy Bypass -File mom-test-score.ps1 --selftest
#   powershell -NoProfile -ExecutionPolicy Bypass -File mom-test-score.ps1 ..\tests\fixtures\sample-interview.json

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Error 'node not found on PATH'
}
& node (Join-Path $here 'mom-test-score.mjs') @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }