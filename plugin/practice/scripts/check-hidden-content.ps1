# F289 twin — wraps check-hidden-content.mjs
param([Parameter(ValueFromRemainingArguments = $true)][string[]] $Args)
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'check-hidden-content.mjs') @Args
exit $LASTEXITCODE