# SB7 one-liner scorer launcher (copy-hermes)
#   powershell -NoProfile -ExecutionPolicy Bypass -File sb7-one-liner-score.ps1 --selftest
#   powershell -NoProfile -ExecutionPolicy Bypass -File sb7-one-liner-score.ps1 ..\tests\fixtures\sample-one-liner.json

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Error 'node not found on PATH'
}
& node (Join-Path $here 'sb7-one-liner-score.mjs') @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }