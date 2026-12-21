# F289 twin — wraps check-skill-layout.mjs
param([Parameter(ValueFromRemainingArguments = $true)][string[]] $Args)
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'check-skill-layout.mjs') @Args
exit $LASTEXITCODE