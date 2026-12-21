# F289 twin — wraps check-skill-size.mjs
param([Parameter(ValueFromRemainingArguments = $true)][string[]] $Args)
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'check-skill-size.mjs') @Args
exit $LASTEXITCODE