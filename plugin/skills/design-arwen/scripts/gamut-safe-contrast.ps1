# gamut-safe-contrast (F293): run node gamut-safe-contrast.mjs with the same arguments.
#   powershell -NoProfile -ExecutionPolicy Bypass -File gamut-safe-contrast.ps1 <fg> <bg> [--json|--large]
#   powershell -NoProfile -ExecutionPolicy Bypass -File gamut-safe-contrast.ps1 selftest
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$here = $PSScriptRoot
$node = Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
if (-not $node) { [Console]::Error.WriteLine('gamut-safe-contrast: node is not on PATH'); exit 2 }
$mjs = Join-Path $here 'gamut-safe-contrast.mjs'
& $node $mjs @args
exit $LASTEXITCODE