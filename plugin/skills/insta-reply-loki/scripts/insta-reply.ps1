# Instagram reply launcher (insta-reply-loki)
#   powershell -NoProfile -ExecutionPolicy Bypass -File insta-reply.ps1 run --dry-run

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error 'node not found on PATH' }
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
# A317: before 7.3, PowerShell does not escape a double quote, or a last backslash, for the program that it starts
$pass = @($args)
if ($PSVersionTable.PSVersion -lt [version]'7.3') {
  $pass = @($args | ForEach-Object {
    $a = "$_" -replace '(\\*)"', '$1$1\"'
    if ($a -match '\s') { $a = $a -replace '(\\+)$', '$1$1' }
    $a
  })
}
& node (Join-Path $here 'insta-reply.mjs') @pass
exit $LASTEXITCODE
