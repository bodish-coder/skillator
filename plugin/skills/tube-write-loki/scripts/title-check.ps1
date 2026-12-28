# Title and thumbnail check launcher (tube-write-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File title-check.ps1 pairs.json

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
# Windows PowerShell re-encodes piped output with the console code page, which damages accents.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'title-check.mjs') @args
exit $LASTEXITCODE
