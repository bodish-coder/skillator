# F268: grant Codex hook trust for skillator-owned hooks (wraps codex-trust-hooks.mjs).
param([switch]$SelfTest)
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'codex-trust-hooks.mjs'
$args = @($script)
if ($SelfTest) { $args += '--selftest' }
& node @args
exit $LASTEXITCODE
