# YouTube reader launcher (tube-scout-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File tube.ps1 search "harbour cranes" --limit 5

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'tube.mjs') @args
exit $LASTEXITCODE
