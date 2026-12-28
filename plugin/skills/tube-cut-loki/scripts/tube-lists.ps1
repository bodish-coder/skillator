# Video cut list, chapters and retention launcher (tube-cut-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File tube-lists.ps1 cuts talk.srt

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'tube-lists.mjs') @args
exit $LASTEXITCODE
