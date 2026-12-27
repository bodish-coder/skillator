# Video transcript launcher (research-palantir)
#   powershell -NoProfile -ExecutionPolicy Bypass -File transcript.ps1 talk.vtt --find "words said"

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
& node (Join-Path $here 'transcript.mjs') @args
exit $LASTEXITCODE
