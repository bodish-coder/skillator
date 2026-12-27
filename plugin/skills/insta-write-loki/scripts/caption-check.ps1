# Instagram caption check launcher (insta-write-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File caption-check.ps1 caption.txt [--slides N]

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
# Windows PowerShell re-encodes piped output with the console code page, which damages accents.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'caption-check.mjs') @args
exit $LASTEXITCODE
