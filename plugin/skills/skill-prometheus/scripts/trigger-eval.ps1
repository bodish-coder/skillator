# trigger-eval (F288): run node trigger-eval.mjs with the same arguments.
#   powershell -NoProfile -ExecutionPolicy Bypass -File trigger-eval.ps1 <skill-dir> [--json|--live]
#   powershell -NoProfile -ExecutionPolicy Bypass -File trigger-eval.ps1 selftest
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$here = $PSScriptRoot
$node = Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
if (-not $node) { [Console]::Error.WriteLine('trigger-eval: node is not on PATH'); exit 2 }
$mjs = Join-Path $here 'trigger-eval.mjs'
& $node $mjs @args
exit $LASTEXITCODE