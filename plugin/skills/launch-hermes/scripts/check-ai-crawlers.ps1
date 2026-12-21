# F303 twin — check-ai-crawlers.mjs
param([Parameter(ValueFromRemainingArguments = $true)][string[]] $Args)
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'check-ai-crawlers.mjs') @Args
exit $LASTEXITCODE