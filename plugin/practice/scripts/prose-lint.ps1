# prose-lint — scan prose against the shared floor in references/plain-prose.md.
# Offline, read-only: reads text files, prints tells, changes nothing. Twin of prose-lint.mjs.
# The rules live in plain-prose.md (one source of truth); this parses and applies them.
[CmdletBinding()]
param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]] $Args
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$defaultRules = Join-Path $PSScriptRoot '..\..\references\plain-prose.md'
$rulesPath = $defaultRules
$max = 0
$json = $false
$paths = @()
for ($i = 0; $i -lt $Args.Count; $i++) {
  switch ($Args[$i]) {
    '--rules' { $i++; $rulesPath = $Args[$i] }
    '--max'   { $i++; $max = [int]$Args[$i] }
    '--json'  { $json = $true }
    { $_ -eq '-h' -or $_ -eq '--help' } { Write-Output 'usage: prose-lint <file>... [--max N] [--rules path] [--json]'; exit 0 }
    default   { $paths += $Args[$i] }
  }
}
if ($paths.Count -eq 0) {
  Write-Output "prose-lint: no files given`nusage: prose-lint <file>... [--max N] [--rules path] [--json]"
  exit 2
}

function Fail([string]$message) { Write-Output "prose-lint: $message"; exit 2 }

if (-not (Test-Path -LiteralPath $rulesPath)) { Fail "cannot read floor document: $rulesPath" }
$markdown = Get-Content -LiteralPath $rulesPath -Raw -Encoding UTF8
$fence = [regex]::Match($markdown, '(?s)```json\s+prose-lint-rules\s*\n(.*?)\n```')
if (-not $fence.Success) { Fail 'no ```json prose-lint-rules block found in the floor document' }
try { $rules = $fence.Groups[1].Value | ConvertFrom-Json } catch { Fail "prose-lint-rules block is not valid JSON: $($_.Exception.Message)" }
$patterns = @($rules.patterns)
$density = @($rules.density)
if ($patterns.Count -eq 0 -and $density.Count -eq 0) { Fail 'prose-lint-rules block has no rules' }
foreach ($rule in $patterns) {
  if (-not $rule.id -or -not $rule.re) { Fail 'a pattern rule is missing id or re' }
  try { $null = [regex]::new($rule.re) } catch { Fail "pattern rule $($rule.id) has an invalid regex: $($_.Exception.Message)" }
}

$files = @()
$total = 0
foreach ($path in $paths) {
  if (-not (Test-Path -LiteralPath $path)) { Fail "cannot read $path" }
  $text = Get-Content -LiteralPath $path -Raw -Encoding UTF8
  if ($null -eq $text) { $text = '' }
  $lines = $text -split "`r?`n"
  $findings = @()
  foreach ($rule in $patterns) {
    $rx = [regex]::new($rule.re, [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
    for ($n = 0; $n -lt $lines.Count; $n++) {
      foreach ($m in $rx.Matches($lines[$n])) {
        $findings += [pscustomobject]@{ id = $rule.id; line = $n + 1; col = $m.Index + 1; text = $m.Value; msg = [string]$rule.msg }
      }
    }
  }
  foreach ($rule in $density) {
    $ch = [string]$rule.char
    $count = 0
    if ($ch.Length -gt 0) { $count = ($text.Length - ($text -replace [regex]::Escape($ch), '').Length) / $ch.Length }
    $per = if ($rule.per) { [int]$rule.per } else { 1000 }
    $maxd = if ($rule.max) { [int]$rule.max } else { 0 }
    $allowed = [Math]::Max($maxd, [Math]::Floor(($text.Length / $per) * $maxd))
    if ($count -gt $allowed) {
      $findings += [pscustomobject]@{ id = $rule.id; line = 0; col = 0; text = ('{0}x "{1}"' -f $count, $ch); msg = ('{0} ({1} in {2} chars; {3} allowed)' -f $rule.msg, $count, $text.Length, $allowed) }
    }
  }
  $findings = $findings | Sort-Object line, col
  $files += [pscustomobject]@{ path = $path; findings = @($findings) }
  $total += @($findings).Count
}

if ($json) {
  [Console]::Out.Write((([pscustomobject]@{ files = $files; tells = $total }) | ConvertTo-Json -Depth 6) + "`n")
} else {
  $out = @()
  foreach ($file in $files) {
    foreach ($f in $file.findings) {
      $where = if ($f.line) { '{0}:{1}:{2}' -f $file.path, $f.line, $f.col } else { $file.path }
      $out += ('{0}: [{1}] {2} - "{3}"' -f $where, $f.id, $f.msg, $f.text)
    }
  }
  $fileWord = if ($files.Count -eq 1) { 'file' } else { 'files' }
  $out += ('prose-lint: {0} tells in {1} {2}' -f $total, $files.Count, $fileWord)
  [Console]::Out.Write(($out -join "`n") + "`n")
}
if ($total -gt $max) { exit 1 } else { exit 0 }
