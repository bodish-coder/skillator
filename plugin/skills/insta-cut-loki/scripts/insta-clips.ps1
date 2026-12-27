# Reel span check launcher (insta-cut-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File insta-clips.ps1 talk.srt 0:42-1:15

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'insta-clips.mjs') @args
exit $LASTEXITCODE
