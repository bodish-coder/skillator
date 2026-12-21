# F305 twin — with-server.mjs (webapp-testing with_server port). PS 5.1 safe.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
& node (Join-Path $here 'with-server.mjs') @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
exit 0