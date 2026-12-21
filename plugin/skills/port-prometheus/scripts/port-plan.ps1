# port-plan (F292): run node port-plan.mjs with the same arguments.
#   powershell -NoProfile -ExecutionPolicy Bypass -File port-plan.ps1 --dry-run <fixture.json>
#   powershell -NoProfile -ExecutionPolicy Bypass -File port-plan.ps1 --selftest
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$here = $PSScriptRoot
$node = Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
if (-not $node) { [Console]::Error.WriteLine('port-plan: node is not on PATH'); exit 2 }
$mjs = Join-Path $here 'port-plan.mjs'
& $node $mjs @args
exit $LASTEXITCODE