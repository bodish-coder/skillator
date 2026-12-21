param(
  [switch]$Selftest
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$mjs = Join-Path $here 'render-loop-selftest.mjs'
& node $mjs --selftest
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
exit 0