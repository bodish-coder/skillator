# Instagram reply launcher (reply-studio-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File insta-reply.ps1 run --dry-run

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'insta-reply.mjs') @args
exit $LASTEXITCODE
