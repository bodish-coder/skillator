# tune-reactor regression verdict — Windows launcher
#   powershell -NoProfile -ExecutionPolicy Bypass -File regression-verdict.ps1 --selftest
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'node not found on PATH' }
& $node.Source (Join-Path $here 'regression-verdict.mjs') @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }