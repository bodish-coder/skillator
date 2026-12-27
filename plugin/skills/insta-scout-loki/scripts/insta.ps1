# Instagram reader launcher (insta-scout-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File insta.ps1 stats --limit 30

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'insta.mjs') @args
exit $LASTEXITCODE
