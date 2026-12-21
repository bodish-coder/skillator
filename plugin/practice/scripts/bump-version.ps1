# F303 twin — bump-version.mjs
param([Parameter(ValueFromRemainingArguments = $true)][string[]] $Args)
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'bump-version.mjs') @Args
exit $LASTEXITCODE