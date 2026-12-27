# Instagram picture renderer launcher (insta-draw-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File insta-draw.ps1 --out <folder> <page.html>...

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
# Windows PowerShell re-encodes piped output with the console code page, which damages accents.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'insta-draw.mjs') @args
exit $LASTEXITCODE
