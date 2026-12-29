# ticket-meta.ps1 - apps and people on TICKETS.md lines (F43). Windows twin of
# ticket-meta.sh, which carries the full reasoning; same output, keep in step.
#
#   ticket-meta.ps1 apps | app-of <path>... | by <ID> | apps-of <ID>
#   ticket-meta.ps1 assign <ID> @handle | assign-app <ID> <app,...> | assign-tester <ID> @handle | assign-session <ID> <code>|- | decide <ID> @handle | decided <ID>
#   ticket-meta.ps1 testing <ID> <what test> | tested <ID> pass|fail [--no-live system-test|not-possible] | bench <ID> @handle | live <ID> @handle | verify <ID> pass|fail|owner <evidence>
#   ticket-meta.ps1 done <ID> [--no-live system-test|not-possible] [evidence] | block <ID> <on what> | defer <ID> <until what>
#   ticket-meta.ps1 tag [--force-app] <ID> | src <ID> <value> | selftest
#   ticket-meta.ps1 team add @handle "Name" email[,email...] | team remove @handle | team list
#   ticket-meta.ps1 team lead @handle|- | whoami | claim <ID>... | pick [--priority P] [--owner @handle] [ID...]   (F80, F212)
#   With powershell -File, use -clear for assign-session and team lead; its host rejects a bare -.
#   ticket-meta.ps1 iam @handle   (F92: this session's owner; whoami reads it first)
#   ticket-meta.ps1 stamp <ID> | session   (F109: the (@sid:owner:mode) tag; `<sid> <mode>`)
#   ticket-meta.ps1 reconcile [ID...] | unblock <ID> | start <ID>   (F81)
#   F217: unblock and status <ID> pending then run queue-jarvis `auto pending <ID>`; its ASK lines follow the row
#   F221: start then runs queue-jarvis `auto start <ID>` the same way (an unranked ticket gets P3 default)
#   ticket-meta.ps1 coded <ID> | flow   (F216: [~] -> [c]; the allowed moves, key TAB [from] TAB [to], no repo needed)
#   ticket-meta.ps1 takeover <ID> --from <code>   (F238: [working:] to this session)
#   F276: start, takeover and coded then post a claim / handoff / release to the peer bus (peers-uhura), best-effort
#   ticket-meta.ps1 migrate-verified   (F218: legacy [v] rows -> [%] + [verified: PASS <date>]; untagged verified notes tagged)
#   F218: no [v] box - verify writes [verified: PASS|FAIL|OWNER <date>]; a legacy [v] row reads as [%]
#
# F82: every board write runs board-fresh.ps1 first (a refusal: its report, exit 2)
# and is committed at once, `board: <subcommand> <ID>` - as ticket-meta.sh.
#
# Windows PowerShell 5.1 safe: no ?:, ??, && or ||.
$ErrorActionPreference = 'Stop'
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Fail([string]$msg) { throw "ticket-meta: $msg" }

# F82: the stale-board guard beside the skills (a clone or plugin: <root>/practice/,
# installed: <skills>/practice/), run under the board lock before the board is read;
# its refusal (the report on stderr) is ours, exit 2. Same as ticket-meta.sh.
$script:BFresh = $null
foreach ($bfc in @("$PSScriptRoot/../../../practice/scripts/board-fresh.ps1", "$PSScriptRoot/../../practice/scripts/board-fresh.ps1")) {
  if (Test-Path -LiteralPath $bfc -PathType Leaf) { $script:BFresh = $bfc; break }
}
$script:Refused = $false
$script:Sub = ''
function Assert-BoardFresh([string]$root) {
  if (-not $script:BFresh) { return }
  $null = & $script:BFresh $root
  if ($LASTEXITCODE -eq 2) { $script:Refused = $true; Fail "the board was not written - see board-fresh's report above" }
}
# F82: a written board (or team file) is committed at once, `board: ..`, that path
# only. git refusing leaves it written, said, and recorded in dirty.log.
# SKILLATOR_BOARD_NO_COMMIT=1 - write, do not commit (a batch writer commits once: backfill-tags)
function Commit-Board([string]$f, [string]$msg) {
  # exit codes, not Git-Out: a git that succeeds silently and one that fails both read $null there
  $ErrorActionPreference = 'Continue'
  if ($env:SKILLATOR_BOARD_NO_COMMIT) { return }   # F280
  $d = Split-Path -Parent $f
  $null = & git -C $d ls-files --error-unmatch '--' $f 2>$null; if ($LASTEXITCODE -ne 0) { return }
  $null = & git -C $d diff --quiet HEAD '--' $f 2>$null; if ($LASTEXITCODE -eq 0) { return }
  $null = & git -C $d commit -q -m $msg '--' $f 2>$null; if ($LASTEXITCODE -eq 0) { return }
  [Console]::Error.WriteLine("ticket-meta: $f written but not committed (git refused) - recorded in .skillator/dirty.log")
  if ($script:BFresh) { $null = & $script:BFresh -Record $f -Who "ticket-meta $($script:Sub)" }
}

$script:GitCalls = New-Object System.Collections.ArrayList

function Git-Out {
  # Native git, stdout lines only; $null on failure.
  # A local 'Continue': under 'Stop', PS 5.1 turns any git stderr (a repo with
  # no commits, not a repo) into a terminating error before $LASTEXITCODE is read.
  [void]$script:GitCalls.Add([string]::Join(' ', @($args)))
  $ErrorActionPreference = 'Continue'
  try { $out = & git @args 2>$null } catch { return $null }
  if ($LASTEXITCODE -ne 0) { return $null }
  return @($out)
}

# Git writes paths as UTF-8; read them as that, not the OEM code page.
try { [Console]::OutputEncoding = $Utf8 } catch { }

function Test-OneLine([string]$s) { return -not ($s.Contains("`n") -or $s.Contains("`r")) }

# The argument, letters upper-cased, sub-part letter kept; refused unless the
# WHOLE argument is one id.
function Get-NormId([string]$s) {
  if (-not (Test-OneLine $s)) { Fail 'not a ticket id (line break in it)' }
  $m = [regex]::Match($s, '^[A-Za-z]*')
  $id = $m.Value.ToUpperInvariant() + $s.Substring($m.Length)
  if ($id -cnotmatch '\A[A-Z]{1,3}[0-9]+[a-z]?\z') { Fail "not a ticket id: $s" }
  return $id
}

function Get-Top {
  $t = Git-Out rev-parse --show-toplevel
  if ($null -eq $t) { Fail 'not inside a git repo' }
  return [string](@($t)[0])
}

function Get-MainRoot {
  $d = Git-Out rev-parse --path-format=absolute --git-common-dir
  if ($null -eq $d) { Fail 'not inside a git repo' }
  $d = [string](@($d)[0])
  if ($d.EndsWith('/.git')) { return $d.Substring(0, $d.Length - 5) }
  return (Get-Top)
}

function Get-TeamFile {
  foreach ($r in @((Get-Top), (Get-MainRoot))) {
    $f = "$r/.skillator/team.md"
    if (Test-Path -LiteralPath $f -PathType Leaf) { return $f }
  }
  return $null
}

# Ordered list of @{ h = '@handle'; e = 'email' or '' }.
function Get-TeamRows {
  $rows = New-Object System.Collections.ArrayList
  $f = Get-TeamFile
  if ($null -eq $f) { return ,$rows }
  $text = [System.IO.File]::ReadAllText($f, $Utf8)
  foreach ($line in ($text -split "`r?`n")) {
    $m = [regex]::Match($line, '^[ \t]*[-*][ \t]*(@[A-Za-z0-9_.-]+)[ \t]*:(.*)$')
    if (-not $m.Success) { continue }
    $k = 0
    foreach ($e in ($m.Groups[2].Value -split ',')) {
      $x = $e.Trim()
      if ($x -ne '') { [void]$rows.Add(@{ h = $m.Groups[1].Value; e = $x.ToLowerInvariant() }); $k++ }
    }
    if ($k -eq 0) { [void]$rows.Add(@{ h = $m.Groups[1].Value; e = '' }) }
  }
  return ,$rows
}

function Get-Patterns([string]$r) {
  $p = New-Object System.Collections.ArrayList
  [void]$p.AddRange(@('apps/*', 'packages/*', 'services/*'))
  $pj = "$r/package.json"
  if (Test-Path -LiteralPath $pj -PathType Leaf) {
    $t = ([System.IO.File]::ReadAllText($pj, $Utf8) -replace "`r", '') -replace "[`n`t]", ' '
    # "workspaces": [..] is the list; "workspaces": {"packages": [..], "nohoist":
    # [..]} - only its "packages" list.
    $m = [regex]::Match($t, '.*"workspaces"\s*:\s*(.*)$')
    if ($m.Success) {
      $rest = [regex]::Replace($m.Groups[1].Value, '^\{[^}]*"packages"\s*:\s*\[', '[')
      $m2 = [regex]::Match($rest, '^\[([^\]]*)\]')
      if ($m2.Success) {
        foreach ($q in [regex]::Matches($m2.Groups[1].Value, '"([^"]*)"')) { [void]$p.Add($q.Groups[1].Value) }
      }
    }
  }
  $py = "$r/pnpm-workspace.yaml"
  if (Test-Path -LiteralPath $py -PathType Leaf) {
    $in = $false
    foreach ($line in ([System.IO.File]::ReadAllText($py, $Utf8) -split "`r?`n")) {
      if ($line -match '^packages:') { $in = $true; continue }
      if ($in -and $line -match '^[^ \t#-]') { $in = $false }
      if ($in -and $line -match '^[ \t]*-') {
        $x = $line -replace '^[ \t]*-[ \t]*', ''
        $x = $x -replace '[ \t]+#.*$', ''
        $x = ($x -replace "[`"']", '') -replace '[ \t]+$', ''
        [void]$p.Add($x)
      }
    }
  }
  # F136: Lerna / Nx
  $lj = "$r/lerna.json"
  if (Test-Path -LiteralPath $lj -PathType Leaf) {
    $t = ([System.IO.File]::ReadAllText($lj, $Utf8) -replace "`r", '') -replace "[`n`t]", ' '
    $m = [regex]::Match($t, '"packages"\s*:\s*\[([^\]]*)\]')
    if ($m.Success) {
      foreach ($q in [regex]::Matches($m.Groups[1].Value, '"([^"]*)"')) { [void]$p.Add($q.Groups[1].Value) }
    }
  }
  # F136: Cargo workspaces (Cargo.toml [workspace] members = [...])
  $cg = "$r/Cargo.toml"
  if (Test-Path -LiteralPath $cg -PathType Leaf) {
    $t = ([System.IO.File]::ReadAllText($cg, $Utf8) -replace "`r", '')
    if ($t -match '(?ms)\[workspace\].*?members\s*=\s*\[([^\]]*)\]') {
      foreach ($q in [regex]::Matches($Matches[1], '["'']([^"'']*)["'']')) { [void]$p.Add($q.Groups[1].Value) }
    }
  }
  # F136: Go multi-module (go.work use ( ... ) or use path)
  $gw = "$r/go.work"
  if (Test-Path -LiteralPath $gw -PathType Leaf) {
    $in = $false
    foreach ($line in ([System.IO.File]::ReadAllText($gw, $Utf8) -split "`r?`n")) {
      if ($line -match '^use\s*\(') { $in = $true; continue }
      if ($in -and $line -match '^\)') { $in = $false; continue }
      if ($in -and $line -match '^\s*([^\s#]+)') {
        $x = $Matches[1] -replace '^[./]+', ''
        if ($x) { [void]$p.Add($x) }
      } elseif ($line -match '^use\s+([^\s#]+)') {
        $x = $Matches[1] -replace '^[./]+', ''
        if ($x) { [void]$p.Add($x) }
      }
    }
  }
  # F136: Gradle settings (settings.gradle / settings.gradle.kts include '...', include("..."))
  foreach ($sg in @("$r/settings.gradle", "$r/settings.gradle.kts")) {
    if (Test-Path -LiteralPath $sg -PathType Leaf) {
      $t = [System.IO.File]::ReadAllText($sg, $Utf8)
      foreach ($m in [regex]::Matches($t, 'include\s*\(?\s*([^()\r\n]+)\)?')) {
        foreach ($q in [regex]::Matches($m.Groups[1].Value, '["'']:?([^"'']+)["'']')) {
          $val = $q.Groups[1].Value -replace '^:', '' -replace ':', '/'
          if ($val) { [void]$p.Add($val) }
        }
      }
    }
  }
  # F136: Python workspaces (pyproject.toml [tool.uv.workspace] members or [tool.poetry.packages])
  $pt = "$r/pyproject.toml"
  if (Test-Path -LiteralPath $pt -PathType Leaf) {
    $t = ([System.IO.File]::ReadAllText($pt, $Utf8) -replace "`r", '')
    if ($t -match '(?ms)\[tool\.uv\.workspace\].*?members\s*=\s*\[([^\]]*)\]') {
      foreach ($q in [regex]::Matches($Matches[1], '["'']([^"'']*)["'']')) { [void]$p.Add($q.Groups[1].Value) }
    }
    foreach ($m in [regex]::Matches($t, 'include\s*=\s*["'']([^"'']+)["'']')) {
      [void]$p.Add($m.Groups[1].Value)
    }
  }
  return ,$p
}

# Sorted unique list of @{ n = name; p = relpath }.
function Get-AppRows {
  $r = Get-Top
  $seen = @{}
  $rows = New-Object System.Collections.ArrayList
  foreach ($pat in (Get-Patterns $r)) {
    if ($pat -eq '' -or $pat.StartsWith('!')) { continue }
    $pat = $pat -replace '^(\./)+', ''
    $pat = $pat.TrimEnd('/') -replace '\*\*', '*'
    $parts = $pat -split '/'
    # Expand segment by segment, like a shell glob: * never matches a dot name.
    $cands = @($r)
    foreach ($seg in $parts) {
      $next = @()
      foreach ($c in $cands) {
        if ($seg.Contains('*') -or $seg.Contains('?')) {
          if (Test-Path -LiteralPath $c -PathType Container) {
            foreach ($d in [System.IO.Directory]::GetDirectories($c)) {
              $leaf = [System.IO.Path]::GetFileName($d)
              if (-not $leaf.StartsWith('.') -and ($leaf -like $seg)) { $next += "$c/$leaf" }
            }
          }
        } else {
          $next += "$c/$seg"
        }
      }
      $cands = $next
    }
    foreach ($c in $cands) {
      if (-not (Test-Path -LiteralPath $c -PathType Container)) { continue }
      $rel = $c.Substring($r.Length + 1)
      if ($seen.ContainsKey($rel)) { continue }
      $seen[$rel] = 1
      [void]$rows.Add(@{ n = [System.IO.Path]::GetFileName($c); p = $rel })
    }
  }
  $sorted = @($rows | Sort-Object -Property @{ Expression = { $_.n + "`t" + $_.p } } -CaseSensitive)
  return ,$sorted
}

function Sort-C([string[]]$xs) {
  # Byte-order (ordinal) unique sort, like `LC_ALL=C sort -u`.
  $l = New-Object System.Collections.Generic.List[string]
  foreach ($x in $xs) { if (-not $l.Contains($x)) { $l.Add($x) } }
  $l.Sort([System.StringComparer]::Ordinal)
  return $l.ToArray()
}

function Get-AppMapRows {
  $file = Join-Path (Get-Top) '.skillator/apps.map'
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return }
  $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
  foreach ($line in [IO.File]::ReadLines($file, $Utf8)) {
    $i = $line.IndexOf('=')
    if ($i -lt 0 -or $line -cmatch '^[ \t]*#') { continue }
    $p = $line.Substring(0, $i).Trim(' ', "`t").Replace('\', '/') -creplace '^(\./)+', ''
    $n = $line.Substring($i + 1).Trim(' ', "`t")
    if ($p -and $n -and $p -cnotmatch '^(?:/|[A-Za-z]:)|(?:^|/)\.\.(?:/|$)|[\x00-\x1f\x7f]' -and
        $n -cnotmatch '[\[\](),\x00-\x1f\x7f]' -and $seen.Add($p)) { @{ n = $n; p = $p } }
  }
}

function Get-Apps {
  $names = @()
  foreach ($a in (Get-AppRows)) { $names += $a.n }
  $ordered = New-Object System.Collections.Generic.List[string]
  foreach ($name in (Sort-C $names)) { $ordered.Add($name) }
  foreach ($a in (Get-AppMapRows)) { if (-not $ordered.Contains($a.n)) { $ordered.Add($a.n) } }
  return $ordered.ToArray()
}

function Map-Paths([string[]]$paths) {
  $rows = Get-AppRows
  $map = @(Get-AppMapRows)
  $t = Get-Top
  $out = New-Object System.Collections.ArrayList
  foreach ($p0 in $paths) {
    $p = $p0 -replace '\\', '/'
    if ($p.StartsWith("$t/")) { $p = $p.Substring($t.Length + 1) }
    $p = $p -replace '^(\./)+', ''
    $best = ''; $bl = 0
    foreach ($a in $map) {
      $q = $a.p
      if ($q.Length -gt $bl -and $p.StartsWith($q, [System.StringComparison]::Ordinal)) {
        $best = $a.n; $bl = $q.Length
      }
    }
    if (-not $best) {
      foreach ($a in $rows) {
        $q = $a.p
        if ($q -ne '' -and ($p -ceq $q -or $p.StartsWith("$q/", [System.StringComparison]::Ordinal)) -and $q.Length -gt $bl) {
          $best = $a.n; $bl = $q.Length
        }
      }
    }
    if ($best -ne '' -and -not $out.Contains($best)) { [void]$out.Add($best) }
  }
  return $out.ToArray()
}

# One pass over HEAD's history: the emails and changed paths of every commit
# whose subject names the id as a word.
function Get-Info([string]$id) {
  $info = @{ e = (New-Object System.Collections.ArrayList); p = (New-Object System.Collections.ArrayList) }
  $lines = Git-Out -c core.quotepath=off -c log.showSignature=false log --reverse -F "--grep=$id" '--format=%x01%ae%x09%s' --name-only
  if ($null -eq $lines) { return $info }
  $re = '(^|[^A-Za-z0-9])' + $id + '([^A-Za-z0-9]|$)'
  $hit = $false
  foreach ($l0 in $lines) {
    $l = [string]$l0
    if ($l.StartsWith([string][char]1)) {
      $f = $l.Substring(1).Split([char]9, 2)
      $hit = ($f.Count -eq 2 -and $f[1] -cnotmatch '^board:' -and $f[1] -cmatch $re)   # F82: board: commits log tickets
      if ($hit) { [void]$info.e.Add($f[0].ToLowerInvariant()) }
      continue
    }
    if ($hit -and $l -ne '') { [void]$info.p.Add($l) }
  }
  return $info
}

function Get-ByFrom($info) {
  $team = Get-TeamRows
  if ($team.Count -eq 0) { return @() }
  $map = @{}
  foreach ($t in $team) { if ($t.e -ne '' -and -not $map.ContainsKey($t.e)) { $map[$t.e] = $t.h } }
  $out = New-Object System.Collections.ArrayList
  foreach ($x0 in $info.e) {
    $x = $x0
    if ($map.ContainsKey($x)) { $x = $map[$x] }
    if (-not $out.Contains($x)) { [void]$out.Add($x) }
  }
  return $out.ToArray()
}

function Get-AppsFrom($info) {
  if ($info.p.Count -eq 0) { return @() }
  return (Sort-C (Map-Paths ([string[]]$info.p.ToArray())))
}

# B52: the tags of a line's tag area, in line order - each @{ k (lower-case key); v (trimmed value);
# i (index of its [); n (length) }. The area is the trailing run of known [key: value] tags, (..) notes
# and the (@sid..) trailer, **Done ..** / **Cancelled ..** stamps, bare @handles and a "Plan: S<n>"
# pointer, each standing alone; scanned from the end, the first other token ends it. Example tags in
# the description - backticked, or bare mid-text - are text. ticket-meta.sh area() and board.ts
# lineTags keep this same rule.
function Get-AreaTags([string]$s) {
  $tags = New-Object System.Collections.ArrayList
  $e = $s.Length
  while ($true) {
    while ($e -gt 0 -and " `t`r".Contains([string]$s[$e - 1])) { $e-- }
    if ($e -eq 0) { break }
    $c = $s[$e - 1]; $b = -1; $t = $null
    if ($c -eq [char]']') {
      $i = $s.LastIndexOf([char]'[', $e - 1)
      if ($i -ge 0) { $t = [regex]::Match($s.Substring($i, $e - $i), '(?i)^\[(app|src|priority|priority-rule|severity|release|depends-on|decide|decide-from|owner|session|tester|bench-tester|live-tester|by|working|work-history|progress|verified):([^\]]*)\]$'); if ($t.Success) { $b = $i } else { $t = $null } }
    } elseif ($c -eq [char]')') {
      $d = 0
      for ($i = $e - 1; $i -ge 0; $i--) { if ($s[$i] -eq [char]')') { $d++ } elseif ($s[$i] -eq [char]'(') { $d--; if ($d -eq 0) { $b = $i; break } } }
    } else {
      $m = [regex]::Match($s.Substring(0, $e), '(?:\*\*(?:Done|Cancelled) (?:[^*]|\*[^*])*\*\*|@[A-Za-z0-9_.-]+|Plan: S[0-9]+\.?)$')
      if ($m.Success) { $b = $m.Index }
    }
    if ($b -lt 0 -or ($b -gt 0 -and $s[$b - 1] -ne [char]' ' -and $s[$b - 1] -ne [char]"`t")) { break }
    if ($null -ne $t) { $tags.Insert(0, @{ k = $t.Groups[1].Value.ToLowerInvariant(); v = $t.Groups[2].Value.Trim(' ', "`t"); i = $b; n = $e - $b }) }
    $e = $b
  }
  return ,$tags.ToArray()
}

# B52: the first [key: ..] tag of the tag area, with the blanks before it (Index, Length; Success false without).
function Find-Tag([string]$line, [string]$key) {
  foreach ($t in (Get-AreaTags $line)) {
    if ($t.k -cne $key) { continue }
    $s = $t.i
    while ($s -gt 0 -and ($line[$s - 1] -eq [char]' ' -or $line[$s - 1] -eq [char]"`t")) { $s-- }
    return [pscustomobject]@{ Success = $true; Index = $s; Length = $t.i + $t.n - $s; Value = $line.Substring($s, $t.i + $t.n - $s) }
  }
  return [pscustomobject]@{ Success = $false; Index = -1; Length = 0; Value = '' }
}

# B52: the value of the first [key: ..] tag of the tag area, '' without.
function Get-TagVal([string]$line, [string]$key) {
  foreach ($t in (Get-AreaTags $line)) { if ($t.k -ceq $key) { return $t.v } }
  return ''
}

# F238: the [working: <code>] of a row (its tag area), '' without or when not a session code.
function Get-Worker([string]$line) {
  $w = Get-TagVal $line 'working'
  if ($w -cmatch '\A[a-z0-9_]+-[a-z0-9_-]+\z') { return $w }
  return ''
}

# A tag goes where it is in the tag area (B52), else before the area's next tag in metadata order, else
# before the trailing (..) groups and a bare "Plan: S<n>" before them
# (check-tickets must still see that pointer as bare).
function Set-Tag([string]$line, [string]$key, [string]$val) {
  $tag = " [$key" + ": $val]"
  $m = Find-Tag $line $key
  if ($m.Success) { return $line.Substring(0, $m.Index) + $tag + $line.Substring($m.Index + $m.Length) }
  $ord = @('app', 'src', 'priority', 'severity', 'release', 'depends-on', 'decide', 'decide-from', 'owner', 'session', 'tester', 'bench-tester', 'live-tester', 'by', 'working', 'work-history', 'progress', 'verified')
  $pos = -1
  for ($i = [array]::IndexOf($ord, $key) + 1; $i -lt $ord.Length; $i++) {
    $m = Find-Tag $line $ord[$i]
    if ($m.Success -and ($pos -lt 0 -or $m.Index -lt $pos)) { $pos = $m.Index }
  }
  if ($pos -lt 0) {
    $pos = $line.Length
    $m = [regex]::Match($line, '([ \t]+\([^()]*\))+[ \t]*$')   # B52: a note stands alone, so the tag lands in the tag area
    if ($m.Success) { $pos = $m.Index }
    $m = [regex]::Match($line.Substring(0, $pos), '[ \t]*Plan: S[0-9]+\.?$')
    if ($m.Success) { $pos = $m.Index }
  }
  return $line.Substring(0, $pos) + $tag + $line.Substring($pos)
}

function Set-Note([string]$line, [string]$note, [string]$pat) {
  $m = [regex]::Match($line, $pat)
  if ($m.Success) { return $line.Substring(0, $m.Index) + $note + $line.Substring($m.Index + $m.Length) }
  $sm = [regex]::Match($line, '[ \t]*\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$')
  if ($sm.Success) { return $line.Substring(0, $sm.Index) + $note + $line.Substring($sm.Index) }
  return $line.TrimEnd(' ', "`t") + $note
}

# The board lock relay-morpheus's `board` takes: TICKETS.md.lock, made by an
# exclusive create holding "<pid> ps1". Waited on, never broken - after
# TICKET_META_LOCK_WAIT seconds (30) it refuses; only ours is released.
# A305: relay-morpheus can break ours when we are slow (the rule: $LockBoardS there), so
# Set-BoardWas renews it before the first read, and Put-Board writes only what it still may.
$script:LockF = $null
function Lock-Board([string]$p) {
  $w = 30
  if ("$env:TICKET_META_LOCK_WAIT" -match '^[0-9]+$') { $w = [int]$env:TICKET_META_LOCK_WAIT }
  $deadline = (Get-Date).AddSeconds($w)
  $s = $null
  while ($null -eq $s) {
    try { $s = [System.IO.File]::Open($p, 'CreateNew', 'Write', 'None') } catch { $s = $null }
    if ($null -ne $s) { break }
    if ((Get-Date) -ge $deadline) {
      $h = '?'
      try { $h = ([System.IO.File]::ReadAllText($p)).Trim() } catch { }
      Fail "$p is locked by '$h' (a relay-morpheus board flip or another ticket-meta); waited ${w}s - retry, or delete it if that holder is gone"
    }
    Start-Sleep -Milliseconds 100
  }
  try { $b = [System.Text.Encoding]::ASCII.GetBytes("$PID ps1`n"); $s.Write($b, 0, $b.Length) } finally { $s.Dispose() }
  $script:LockF = $p
}
function Unlock-Board {
  if ($script:LockF) {
    try {
      if (([System.IO.File]::ReadAllText($script:LockF)).Trim() -ceq "$PID ps1") { [System.IO.File]::Delete($script:LockF) }
    } catch { }
  }
  $script:LockF = $null
}
$script:BoardWas = ''
function Get-BoardNow([string]$f) {   # renews our lock (A290: only while it names us); the file's bytes as text, '' when none
  try { if (([System.IO.File]::ReadAllText($script:LockF)).Trim() -ceq "$PID ps1") { [System.IO.File]::SetLastWriteTimeUtc($script:LockF, [DateTime]::UtcNow) } } catch { }
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { return '' }
  return [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($f))
}
function Set-BoardWas([string]$f) { $script:BoardWas = Get-BoardNow $f }
# The one way a file is replaced under the board lock.
function Put-Board([string]$tmp, [string]$f) {
  $now = Get-BoardNow $f; $h = ''
  foreach ($k in 1..5) { try { $h = ([System.IO.File]::ReadAllText($script:LockF)).Trim(); break } catch { Start-Sleep -Milliseconds 50 } }
  if ($h -cne "$PID ps1" -or -not [string]::Equals($now, $script:BoardWas, [StringComparison]::Ordinal)) {
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    Fail "another program took the board lock or changed $f meanwhile; nothing was written, run it again"
  }
  try {
    if (Test-Path -LiteralPath $f -PathType Leaf) { [System.IO.File]::Replace($tmp, $f, [NullString]::Value) }
    else { [System.IO.File]::Move($tmp, $f) }
  } catch {
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    Fail "cannot replace $f ($($_.Exception.Message))"
  }
}

# Only top-level reserved groups are managed; nested prose remains byte-identical.
function Get-WaitMatches([string]$line) {
  foreach ($m in [regex]::Matches($line, '[ \t]+\((blocked|deferred):[^()]*\)')) {
    $depth = 0
    for ($j = 0; $j -lt $m.Index; $j++) {
      if ($line[$j] -ceq '(') { $depth++ }
      elseif ($line[$j] -ceq ')' -and $depth -gt 0) { $depth-- }
    }
    if ($depth -eq 0) { $m }
  }
}

# F216: the status flow - key|from|to, one row per allowed move; same rows, same order as
# ticket-meta.sh FLOW_TABLE (which carries the reasoning). `flow` prints it; Edit-Line
# refuses an $o.flow move whose box is not a from of that key.
$script:FlowTable = @(
  'start| |~', 'coded|~|c', 'verify pass|c|%', 'verify fail|c|~', 'verify owner|c|%',
  'testing|%|%', 'bench|%|b', 'bench|b|b', 'live|b|^', 'live|^|^',
  'tested pass --no-live|%|x', 'tested pass --no-live|b|x', 'tested pass|^|x', 'tested fail|%|~', 'tested fail|b|~', 'tested fail|^|~',
  'done --no-live|%|x', 'done --no-live|b|x', 'done|^|x', 'done|x|x', 'verify pass|%|%', 'verify fail|%|~', 'verify owner|%|%',
  'decide| |?', 'decide|~|?', 'decide|?|?', 'decided|?| ', 'decided|?|~',
  'block| |!', 'block|~|!', 'block|!|!', 'defer| |>', 'defer|~|>', 'defer|>|>', 'unblock|!| ',
  'status pending|!| ', 'status pending|>| ', 'status blocked| |!', 'status blocked|~|!', 'status blocked|!|!',
  'status deferred| |>', 'status deferred|~|>', 'status deferred|>|>',
  'assign| | ', 'assign|~|~', 'assign|c|c', 'assign|%|%', 'assign|b|b', 'assign|^|^',
  'assign|!|!', 'assign|?|?', 'assign|>|>', 'assign|-| ',
  'hand cancel| |-')
function Get-BoxName([string]$b) {
  switch -CaseSensitive ($b) { ' ' { 'pending' } '~' { 'in progress' } 'c' { 'coded' } '%' { 'dev testing' } 'b' { 'bench testing' } '^' { 'live testing' }
    '!' { 'blocked' } '?' { 'decide' } '>' { 'deferred' } 'x' { 'done' } '-' { 'cancelled' } default { 'unknown' } }
}
function Do-Flow { foreach ($r in $script:FlowTable) { $p = $r.Split('|'); "$($p[0])`t[$($p[1])]`t[$($p[2])]" } }

# Rewrite the one line of $id under the board lock. $o: app / decide / owner /
# by (an empty or missing value leaves that tag as it is), mark (sets the box),
# need (refuses a line whose box is not that), samekey + sameval (a line
# already carrying [samekey: sameval] is left exactly as it is, box included,
# and that is said), flow (a FlowTable key: the move must be one of its rows),
# decidefrom / dropdecidefrom (write / drop [decide-from: ~]). The line is
# `[indent]- [<mark>] <ID> <dash> ...`, loose spacing allowed, the dash an em
# dash, an en dash or a hyphen.
function Edit-Line([string]$id, [hashtable]$o) {
  $f = (Get-MainRoot) + '/TICKETS.md'
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { Fail "no TICKETS.md at $f" }
  Lock-Board "$f.lock"
  try {
    Assert-BoardFresh (Get-MainRoot)
    Set-BoardWas $f
    $text = $Utf8.GetString([System.IO.File]::ReadAllBytes($f))
    $lines = $text.Split([char]10)
    $re = '^[ \t]*- \[.\][ \t]+' + $id + '([ \t]+\(was[ \t]+[A-Z]{1,3}[0-9]+[a-z]?\))?[ \t]*(' + [char]0x2014 + '|' + [char]0x2013 + '|-)'
    $hits = @()
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -cmatch $re) { $hits += $i } }
    if ($hits.Count -ne 1) { Fail "${id}: $($hits.Count) matching lines in $f, need exactly 1" }
    $i = $hits[0]
    $line = $lines[$i]; $cr = ''
    if ($line.EndsWith("`r")) { $cr = "`r"; $line = $line.Substring(0, $line.Length - 1) }
    $b = $line.IndexOf('- [') + 3
    $mk = $line.Substring($b, 1)
    $script:WasMark = $mk   # A255: the box before this edit, for the Teams post
    # F218: a legacy [v] row moves as [%] dev testing; a literal [v] is never a no-op - the box becomes [%]
    if ($mk -ceq 'v') { $mk = '%'; if (-not $o.mark) { $o.mark = '%' } }
    # F238: start on a [~] row is the claim - no box move; the row's own holder decides
    $holder = Get-Worker $line
    if ($o.startclaim -and $mk -ceq '~') {
      $o.flow = $null; $o.mark = $null; $script:ClaimedOnly = $true
      if (-not $o.working) { return @($line, "no change: $id is [~] and this session has no tag to claim it with") }
      if ($holder -ceq $o.working) { return @($line, "no change: $id is already worked by $($o.working)") }
      if ($holder) { Fail "$id is in progress under $holder ($(Get-HolderState $holder)) - take it over: ticket-meta takeover $id --from $holder" }
    }
    # F238: progress is the holder's - another session's row is taken over first
    if ($o.progress) {
      $mine = Get-SessionTag
      if ($holder -and $mine -and $holder -cne $mine) { Fail "$id is worked by $holder, not this session ($mine) - takeover $id --from $holder first" }
    }
    if ($o.guarded) {
      $body = [regex]::Replace($line, '^[ \t]*- \[.\][ \t]+', '')
      if (-not [string]::Equals("[$mk] $body", [string]$o.expected, [StringComparison]::Ordinal)) { Fail "${id}: board changed since displayed; reopen status and reselect the change" }
      $me = Get-Me; $o.me = $me.me; $o.mewhy = $me.why; $o.lead = Get-Lead
      $ow = Get-TagVal $line 'owner'
      if ($ow -ne '' -and -not (Test-MayTake $ow $o.me $o.lead)) {
        Fail "$id is owned by $ow - only its owner or lead may change status (you: $($o.me))"
      }
    }
    if ($o.need -and $mk -cne $o.need) { Fail "$id is [$mk], not [$($o.need)] - nothing to change" }
    # noliveneeded is the command that closes, as the refusal names it (tested <ID> pass, done <ID>)
    # F262: [%] dev testing promotes to bench; [b] bench testing promotes to live. A plain pass says why.
    if ($o.noliveneeded -and $mk -ceq '%') { Fail "$id is [$mk] - a close without a live test says why: $($o.noliveneeded) --no-live system-test|not-possible (or send it to bench testing: bench $id @handle)" }
    if ($o.noliveneeded -and $mk -ceq 'b') { Fail "$id is [$mk] - a close without a live test says why: $($o.noliveneeded) --no-live system-test|not-possible (or send it to live testing: live $id @handle)" }
    # F216: a status command moves a ticket only along a row of FlowTable; a key with one row
    # from this box puts the box at that row's to.
    if ($id -cmatch '^D[0-9]') {
      if ($o.flow -cmatch '^(coded|verify|testing|tested|live|bench)( |$)') {
        Fail "$id is a documentation ticket - record the findings and use done $id"
      }
      if ($o.cmd -ceq 'done') {
        if ($o.nolive) { Fail "$id is a documentation ticket - use done $id without --no-live" }
        if (@(' ', '~', 'x') -cnotcontains $mk) {
          Fail "$id is [$mk] $(Get-BoxName $mk) - documentation can be completed from pending or in progress"
        }
        $o.flow = $null; $o.noliveneeded = $null
      }
    }
    if ($o.flow) {
      $from = ''; $to = ''
      foreach ($r in $script:FlowTable) { $p = $r.Split('|'); if ($p[0] -ceq $o.flow) { $from += $p[1]; if ($p[1] -ceq $mk) { $to += $p[2] } } }
      if (-not $from.Contains($mk)) {
        $seen = ''; $names = @()
        foreach ($c in $from.ToCharArray()) { if (-not $seen.Contains([string]$c)) { $seen += $c; $names += "[$c] $(Get-BoxName $c)" } }
        Fail "$id is [$mk] $(Get-BoxName $mk) - $($o.flow) is allowed from: $($names -join ', ')"
      }
      if ($to.Length -eq 1) { $o.mark = $to }
      # decide records where it came from; decided goes back there
      if ($o.flow -ceq 'decide') { if ($mk -ceq '~') { $o.decidefrom = '~' } elseif ($mk -ceq ' ') { $o.dropdecidefrom = $true } }
      # back to [~]: the worker's session tag stays; back to [ ]: the deciding session stamps it
      if ($o.flow -ceq 'decided') {
        if ((Get-TagVal $line 'decide-from') -ceq '~') { $o.mark = '~'; $o.keepsession = $true } else { $o.mark = ' ' }
        $o.dropdecidefrom = $true
      }
      # Q2: assign keeps the box - on [~] the worker's session tag stays, not the assigner's stamp
      if ($o.flow -ceq 'assign' -and $mk -ceq '~') { $o.keepsession = $true }
      # O3: a failed verify hands the row back to its worker - the worker's session tag stays
      if ($o.flow -ceq 'verify fail') { $o.keepsession = $true }
      # F218: re-verify on [%] only once verified
      if ($o.flow.StartsWith('verify ') -and $mk -ceq '%' -and -not (Find-Tag $line 'verified').Success) {
        Fail "$id is [%] dev testing with no [verified: ..] tag - $($o.flow) is allowed from: [c] coded, or [%] dev testing once verified"
      }
    }
    # F64: refuse lists the boxes this change may not start from.
    if ($o.refuse -and $o.refuse.Contains($mk)) {
      if ($mk -ceq 'x') { Fail "$id is [x] (closed) - a failure after done is a new ticket naming it with [src: $id], not $($o.cmd)" }
      Fail "$id is [$mk] (closed) - reopen it first (assign), then $($o.cmd)"
    }
    # F62/F64: the same note on a line already in that box is a no-op, like a
    # same-handle assignment. notekey + noteval is ` (<key>: <val>)`.
    if ($script:WasMark -cne 'v' -and -not $o.guarded -and $o.noteval -and $mk -ceq $o.mark) {
      $m = [regex]::Match($line, '\(' + $o.notekey + ':([^()]*)\)')
      if ($m.Success -and $m.Groups[1].Value.Trim() -ceq $o.noteval) {
        return @($line, "no change: $id is already [$mk] ($($o.notekey): $($o.noteval))")
      }
    }
    if ($o.guarded) {
      $waits = @(Get-WaitMatches $line)
      if ($script:WasMark -cne 'v' -and $o.noteval -and $mk -ceq $o.mark -and $waits.Count -eq 1 -and [string]::Equals($waits[0].Value.TrimStart(' ', "`t"), "($($o.notekey): $($o.noteval))", [StringComparison]::Ordinal)) {
        return @($line, "no change: $id is already [$mk] ($($o.notekey): $($o.noteval))")
      }
    }
    if ($o.samekey) {
      $m = Find-Tag $line $o.samekey
      # a no-op only when the box is already where this assignment puts it (a claim keeps the box)
      if ($script:WasMark -cne 'v' -and $m.Success -and (Get-TagVal $line $o.samekey) -ceq $o.sameval -and ($mk -ceq $o.mark -or -not $o.mark)) {
        return @($line, "no change: $id already has [$($o.samekey): $($o.sameval)]")
      }
    }
    if ($script:WasMark -cne 'v' -and $o.dropsession -and -not (Find-Tag $line 'session').Success) { return @($line, "no change: $id has no [session:]") }
    # F80: a ticket owned by someone else moves only by its owner's or the lead's
    # hand ($o.me, $o.lead from the caller). A team convention, not security.
    # F131: once a lead is assigned, only the lead can change the assignment.
    if ($o.owncheck) {
      $ow = Get-TagVal $line 'owner'
      $you = $o.me
      if (-not $you) { $you = $o.mewhy }
      if ($ow -ne '') {
        if ($o.lead -ne '') {
          if ($o.me -ine $o.lead) {
            Fail "$id is owned by $ow - only the lead $($o.lead) may reassign it (you: $you)"
          }
        } elseif (-not (Test-MayTake $ow $o.me $o.lead)) {
          Fail "$id is owned by $ow - only $ow may reassign it (no lead set) (you: $you)"
        }
      } elseif ($o.lead -ne '' -and $o.requireleadassign) {
        if ($o.me -ine $o.lead) {
          Fail "lead $($o.lead) is assigned - only the lead may assign tickets (you: $you)"
        }
      }
    }
    # F106: a start claims an unowned ticket to me; another's is left alone and said.
    $claimNote = ''
    if ($o.claimfree) {
      $ow = Get-TagVal $line 'owner'
      if ($ow -eq '' -and $o.me) { $o.owner = $o.me }
      elseif ($ow -eq '') { $claimNote = "note: $id not claimed - $($o.mewhy)" }
      elseif ($ow.ToLowerInvariant() -cne ([string]$o.me).ToLowerInvariant()) {
        $you = $o.me
        if (-not $you) { $you = $o.mewhy }
        $claimNote = "note: $id is owned by $ow - not claimed (you: $you)"
      }
    }
    # Moving a line out of [~] keeps the working session's trailing (@agent-id)
    # tag (A143: the session tag and [owner:] are different facts) and names
    # that session afterwards, so it can be told its ticket moved.
    $warn = $null
    # F62: [~] -> [%] is the working session's own next step, not a move away from it; F216: so is [~] -> [c].
    $moved = $mk -ceq '~' -and $o.mark -and $o.mark -cne '~' -and $o.mark -cne '%' -and $o.mark -cne 'c'
    # F109: every write stamps this session's tag - not a move out of [~] (A143)
    $tagText = ''
    if (-not $moved -and -not $o.src) { $tagText = Get-TagText ([string]$o.me) }
    if ($o.working) {
      $oldWorker = Get-Worker $line
      if ($o.expectedworker -and $oldWorker -cne $o.expectedworker) { Fail "${id}: working session is '$oldWorker'; refresh before transferring work" }
      if ($oldWorker -and $oldWorker -cne $o.working) {
        $history = Get-TagVal $line 'work-history'
        $line = Set-Tag $line 'work-history' (@($history, $oldWorker).Where({ $_ }) -join ', ')
      }
      $line = Set-Tag $line 'working' $o.working
    }
    if ($o.progress) { $line = Set-Tag $line 'progress' $o.progress }   # F238
    if ($o.keepsession -and $line -cmatch '\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$') { $tagText = '' }
    if ($moved) {
      $sm = [regex]::Match($line, '[ \t]*\((@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+)\)[ \t]*$')
      if ($sm.Success) {
        $warn = "warning: $id was in progress under $($sm.Groups[1].Value) - its box left [~], the session tag stays; tell that session"
      } else {
        $warn = "warning: $id was in progress - its box left [~]; tell whoever was working it"
      }
    }
    if ($o.mark) { $line = $line.Substring(0, $b) + $o.mark + $line.Substring($b + 1) }
    foreach ($k in @('app', 'src', 'decide', 'owner', 'session', 'tester', 'bench-tester', 'live-tester', 'by')) {
      if ($k -ceq 'app' -and $o.fillapp -and (Find-Tag $line 'app').Success) { continue }
      if ($o[$k]) { $line = Set-Tag $line $k $o[$k] }
    }
    if ($o.dropsession) { $m = Find-Tag $line 'session'; if ($m.Success) { $line = $line.Remove($m.Index, $m.Length) } }
    if ($o.dropdecide) { $m = Find-Tag $line 'decide'; if ($m.Success) { $line = $line.Remove($m.Index, $m.Length) } }
    # F216: [decide-from: ~] - where a [?] ticket returns on decided
    if ($o.dropdecidefrom) { $m = Find-Tag $line 'decide-from'; if ($m.Success) { $line = $line.Remove($m.Index, $m.Length) } }
    if ($o.decidefrom) { $line = Set-Tag $line 'decide-from' $o.decidefrom }
    if ($o.verifytag) { $line = Set-Tag $line 'verified' $o.verifytag }   # F218
    # F262: a --no-live close always drops [live-tester:]. From [%] it also drops [bench-tester:];
    # from [b] that tag stays. The box is known here, not in Do-Tested.
    if ($o.nolive -and $mk -ceq '%') { $o.dropbenchtester = $true }
    if ($o.dropbenchtester) { $m = Find-Tag $line 'bench-tester'; if ($m.Success) { $line = $line.Remove($m.Index, $m.Length) } }
    if ($o.droplivetester) { $m = Find-Tag $line 'live-tester'; if ($m.Success) { $line = $line.Remove($m.Index, $m.Length) } }
    # F62/F64: a note replaces the one matching its pattern, else goes before a
    # trailing (@agent-id) session tag, else at the end of the line. (testing: ..)
    # replaces only itself; (blocked: ..) and (deferred: ..) replace either - the
    # line says only the current wait.
    if ($o.dropwait) {
      $waits = @(Get-WaitMatches $line)
      for ($j = $waits.Count - 1; $j -ge 0; $j--) { $line = $line.Remove($waits[$j].Index, $waits[$j].Length) }
    }
    if ($o.noteval) {
      $p = 'testing'
      if ($o.notekey -cne 'testing') { $p = '(blocked|deferred)' }
      $note = ' (' + $o.notekey + ': ' + $o.noteval + ')'
      if ($o.guarded) {
        $at = [regex]::Match($line, '[ \t]*\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$')
        if (-not $at.Success) { $at = [regex]::Match($line, '[ \t]*$') }
        $line = $line.Substring(0, $at.Index) + $note + $line.Substring($at.Index)
      } else { $line = Set-Note $line $note ('[ \t]*\(' + $p + ':[^()]*\)') }
    }
    if ($o.unblock) { $line = ([regex]'[ \t]*\(blocked:[^()]*\)').Replace($line, '', 1) }   # F81 unblock
    if ($o.done) { $line = Set-Note $line (' **Done ' + $o.done + '**') '[ \t]*\*\*Done [^*]*\*\*' }
    # F207: one (no live test: ..) note; live drops it
    if ($o.dropnolive) { $line = ([regex]'[ \t]*\(no live test:[^()]*\)').Replace($line, '', 1) }
    # A255: a failed test or a --no-live close drops a (verified PASS ..) note and tag - no longer true
    if ($o.dropvpass) {
      $line = ([regex]'[ \t]*\(verified PASS [0-9]{4}-[0-9]{2}-[0-9]{2}: [^()]*\)').Replace($line, '', 1)
      foreach ($vt in (Get-AreaTags $line)) {   # B52: the tag area's first PASS verdict, with the blanks before it
        if ($vt.k -ceq 'verified' -and $vt.v -cmatch '\APASS') {
          $vs = $vt.i; while ($vs -gt 0 -and ($line[$vs - 1] -eq [char]' ' -or $line[$vs - 1] -eq [char]"`t")) { $vs-- }
          $line = $line.Remove($vs, $vt.i + $vt.n - $vs); break
        }
      }
    }
    if ($o.nolive) { $line = Set-Note $line (' (no live test: ' + $o.nolive + ')') '[ \t]*\(no live test:[^()]*\)' }
    # F72/F167: one verify note - it drops every earlier dated one, new
    # (verified PASS|FAIL|OWNER ..) or old (verify failed ..); the date keeps title words safe
    if ($o.verify) {
      $vp = '[ \t]*\(verif(ied (PASS|FAIL|OWNER)|y failed) [0-9]{4}-[0-9]{2}-[0-9]{2}: [^()]*\)'
      $line = ([regex]$vp).Replace($line, '')
      $line = Set-Note $line (' (verified ' + $o.verify + ')') $vp
    }
    # F109: the trailing session tag - replaced (old or new shape) or appended
    if ($tagText -ne '') {
      $sm = [regex]::Match($line, '[ \t]*\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$')
      if ($sm.Success) { $line = $line.Substring(0, $sm.Index) + " ($tagText)" } else { $line = $line.TrimEnd(' ', "`t") + " ($tagText)" }
    }
    $lines[$i] = $line + $cr
    $tmp = "$f.ticket-meta.$PID"
    [System.IO.File]::WriteAllBytes($tmp, $Utf8.GetBytes([string]::Join([string][char]10, $lines)))
    Put-Board $tmp $f
    Commit-Board $f "board: $($script:Sub) $id"
  } finally {
    Unlock-Board
  }
  $out = @($line)
  if ($claimNote) { $out += $claimNote }
  if ($warn) { $out += $warn }
  return $out
}

# <ID> @handle -> @(id, handle); the handle must be in the team file.
function Get-IdAndHandle([string]$cmd, [string[]]$a) {
  if ($a.Count -ne 2) { Fail "usage: $cmd <ID> @handle" }
  $id = Get-NormId $a[0]
  $h = $a[1]
  if (-not $h.StartsWith('@')) { $h = '@' + $h }
  if (-not (Test-OneLine $h) -or $h -cnotmatch '\A@[A-Za-z0-9_.-]+\z') { Fail "not a handle (@name): $($a[1])" }
  if ($null -eq (Get-TeamFile)) { Fail 'no .skillator/team.md - this repo has no people; add one to assign' }
  $known = $false
  foreach ($t in (Get-TeamRows)) { if ($t.h -ceq $h) { $known = $true } }
  if (-not $known) { Fail "$h is not in .skillator/team.md" }
  return @($id, $h)
}

# F92: this session's tag as tickets-zordon "Who touched it" names it, no @:
# SKILLATOR_SESSION (any host), else Claude Code's session id -> cc-<code> (F109); else ''.
function Get-SessionTag {
  $t = "$env:SKILLATOR_SESSION".TrimStart('@').ToLowerInvariant()
  if ($t -eq '' -and "$env:CLAUDE_CODE_SESSION_ID" -ne '') { $t = 'cc-' + (Get-SessionCode "$env:CLAUDE_CODE_SESSION_ID") }
  if ($t -cnotmatch '\A[a-z0-9_-]+\z') { return '' }   # a file name: no / or ..
  # the dash is what tells a session tag from a title's own (@handle)
  if ($t -notmatch '.-.') { Fail "SKILLATOR_SESSION must be @<agent>-<id>, not '$env:SKILLATOR_SESSION'" }
  return $t
}

# F109: the 4-character session code - the same fold as ticket-meta.sh session_code.
function Get-SessionCode([string]$id) {
  $h = 0
  foreach ($b in $Utf8.GetBytes($id)) { $h = ($h * 33 + $b) % 1679616 }
  $d = '0123456789abcdefghijklmnopqrstuvwxyz'; $s = ''
  for ($i = 0; $i -lt 4; $i++) { $s = [string]$d[$h % 36] + $s; $h = [math]::Floor($h / 36) }
  return $s
}

# F109: SKILLATOR_MODE, one of direct|agent|run|workflow (default direct).
function Get-Mode {
  $m = "$env:SKILLATOR_MODE"; if ($m -eq '') { $m = 'direct' }
  if (@('direct', 'agent', 'run', 'workflow') -cnotcontains $m) { Fail "SKILLATOR_MODE must be direct|agent|run|workflow, not '$m'" }
  return $m
}

# F109: "@sid:owner:mode", or '' when this session has no tag.
function Get-TagText([string]$me) {
  $tag = Get-SessionTag
  if ($tag -eq '') { return '' }
  $m = Get-Mode
  if ($me -eq '') { $me = [string](Get-Me).me }
  $o = $me.TrimStart('@'); if ($o -eq '') { $o = '-' }
  return "@${tag}:${o}:$m"
}

# The id an .owner file's line 2 must name: the session id, else (SKILLATOR_SESSION alone) the tag.
function Get-SessionId([string]$tag) {
  if ("$env:CLAUDE_CODE_SESSION_ID" -ne '') { return "$env:CLAUDE_CODE_SESSION_ID" }
  return $tag
}

# F92: iam @handle - this session's owner, asked at session start (grayskull-power's
# arm), kept in <main>/.skillator/sessions/<tag>.owner - git-ignored by the folder's
# own .gitignore, never team.md or git config.
function Do-Iam([string[]]$a) {
  if ($a.Count -ne 1) { Fail 'usage: iam @handle' }
  $h = $a[0]
  if (-not $h.StartsWith('@')) { $h = '@' + $h }
  if (-not (Test-OneLine $h) -or $h -cnotmatch '\A@[A-Za-z0-9_.-]+\z') { Fail "not a handle (@name): $($a[0])" }
  if ($null -eq (Get-TeamFile)) { Fail 'no .skillator/team.md - this repo has no people' }
  $known = $false
  foreach ($t in (Get-TeamRows)) { if ($t.h -ceq $h) { $known = $true } }
  if (-not $known) { Fail "$h is not in .skillator/team.md" }
  $tag = Get-SessionTag
  if ($tag -eq '') { Fail 'no session tag - set SKILLATOR_SESSION=@<agent>-<id> (tickets-zordon: Who touched it)' }
  $sd = (Get-MainRoot) + '/.skillator/sessions'
  New-Item -ItemType Directory -Force -Path $sd | Out-Null
  if (-not (Test-Path -LiteralPath "$sd/.gitignore" -PathType Leaf)) { [System.IO.File]::WriteAllText("$sd/.gitignore", "*`n") }
  # F109: line 2 names the session, so a colliding code's file is not taken for this one's
  [System.IO.File]::WriteAllText("$sd/$tag.owner", "$h`nsession: $(Get-SessionId $tag)`n")
  return "$h owns session @$tag"
}

# F80: the session's person: F92's session owner file first, then
# SKILLATOR_ME=@handle (on the team), else this repo's git user.email through the
# team emails.
# @{ me = '@handle' or ''; why = the reason when '' }. git's email is self-set:
# who "me" is is a team convention, not security.
function Get-Me {
  if ($null -eq (Get-TeamFile)) { return @{ me = ''; why = 'no .skillator/team.md' } }
  $rows = Get-TeamRows
  $tag = Get-SessionTag
  if ($tag -ne '') {
    $sf = (Get-MainRoot) + "/.skillator/sessions/$tag.owner"
    $fl = @()
    if (Test-Path -LiteralPath $sf -PathType Leaf) { $fl = [System.IO.File]::ReadAllText($sf).Replace("`r", '').Split([char]10) }
    # F109: a file whose line 2 names another session is not this one's (a one-line file is)
    if ($fl.Count -gt 0 -and ($fl.Count -lt 2 -or $fl[1] -eq '' -or $fl[1] -ceq "session: $(Get-SessionId $tag)")) {
      $h = $fl[0]
      foreach ($t in $rows) { if ($t.h -ceq $h) { return @{ me = $h; why = '' } } }
      return @{ me = ''; why = "session owner $h ($sf) is not in .skillator/team.md - iam @handle" }
    }
  }
  $s = "$env:SKILLATOR_ME"
  if ($s -ne '') {
    $h = $s
    if (-not $h.StartsWith('@')) { $h = '@' + $h }
    if (Test-OneLine $h) { foreach ($t in $rows) { if ($t.h -ceq $h) { return @{ me = $h; why = '' } } } }
    return @{ me = ''; why = "SKILLATOR_ME=$s is not in .skillator/team.md" }
  }
  $em = Git-Out config user.email
  $e = ''
  if ($null -ne $em) { $e = ([string](@($em)[0])).Trim().ToLowerInvariant() }
  if ($e -eq '') { return @{ me = ''; why = 'git user.email is not set - set it, or SKILLATOR_ME=@handle' } }
  foreach ($t in $rows) { if ($t.e -ceq $e) { return @{ me = $t.h; why = '' } } }
  return @{ me = ''; why = "not on the team: add $e to .skillator/team.md" }
}

# The team's one lead: the first `lead: @handle` line of the team file, or ''.
function Get-Lead {
  $f = Get-TeamFile
  if ($null -eq $f) { return '' }
  foreach ($line in ([System.IO.File]::ReadAllText($f, $Utf8).Replace("`r", '').Split([char]10))) {
    $m = [regex]::Match($line, '^lead:[ \t]*(@[A-Za-z0-9_.-]+)[ \t]*$')
    if (-not $m.Success) { continue }
    $l = $m.Groups[1].Value
    # a lead line naming no member (hand-edited) is no lead, so anyone may set one
    foreach ($t in (Get-TeamRows)) { if ($t.h -ieq $l) { return $l } }
    [Console]::Error.WriteLine("note: lead: $l is not on the team - no lead until one is set (team lead @handle)")
    return ''
  }
  return ''
}

# True when $me may move a ticket $owner owns: $me is that owner, or the lead.
function Test-MayTake([string]$owner, [string]$me, [string]$lead) {
  if (-not $me) { return $false }
  if ($owner -ieq $me) { return $true }
  return ($lead -ne '' -and $lead -ieq $me)
}

# F45: an assignment. Implementation -> [owner:]; F216 Q2: the box is kept, a cancelled [-] reopens to [ ]
# (O6: a done [x] is refused - log a new ticket with [src: <old ID>]);
# decision -> [decide:] and the box [?]; the same handle again changes nothing.
# F80: a ticket owned by someone else is reassigned only by that owner or the lead.
function Do-Assign([string[]]$a) {
  $x = Get-IdAndHandle 'assign' $a
  $me = Get-Me
  return (Edit-Line $x[0] @{ mark = ' '; owner = $x[1]; samekey = 'owner'; sameval = $x[1]; owncheck = $true; requireleadassign = $true; me = $me.me; mewhy = $me.why; lead = (Get-Lead); flow = 'assign' })
}

# F135: tester assignment open to all users at any time (leaves box mark as-is).
function Do-AssignTester([string[]]$a) {
  $x = Get-IdAndHandle 'assign-tester' $a
  return (Edit-Line $x[0] @{ tester = $x[1]; samekey = 'tester'; sameval = $x[1]; owncheck = $false; requireleadassign = $false })
}

# F178: assign-session <ID> <code>|- - as ticket-meta.sh: open to anyone, the box kept; - clears.
function Do-AssignSession([string[]]$a) {
  if ($a.Count -ne 2) { Fail 'usage: assign-session <ID> <code>|-' }
  $id = Get-NormId $a[0]
  if ($a[1] -ceq '-') { return (Edit-Line $id @{ dropsession = $true; owncheck = $false; requireleadassign = $false; cmd = 'assign-session' }) }
  $code = $a[1]
  if ($code.StartsWith('@')) { $code = $code.Substring(1) }   # one @ only, as sh's ${2#@}
  $code = $code.ToLowerInvariant()
  if (-not (Test-OneLine $code) -or $code -cnotmatch '\A[a-z0-9_]+-[a-z0-9_-]+\z') { Fail "not a session code (cc-1ir0): $($a[1])" }
  return (Edit-Line $id @{ session = $code; samekey = 'session'; sameval = $code; owncheck = $false; requireleadassign = $false; cmd = 'assign-session' })
}

# F136: assign-app <ID> <app,...> - explicitly set/assign apps ahead of commits
function Do-AssignApp([string[]]$a) {
  if ($a.Count -lt 2) { Fail 'usage: assign-app <ID> <app,...>' }
  $id = Get-NormId $a[0]
  $raw = [string]::Join(' ', @($a[1..($a.Count - 1)]))
  if (-not (Test-OneLine $raw)) { Fail 'the app is one line' }
  if ($raw.Contains('[') -or $raw.Contains(']')) { Fail 'the app cannot hold [ or ]' }
  $tokens = New-Object System.Collections.ArrayList
  foreach ($part in ($raw -split '[, ]+')) {
    $x = $part.Trim()
    if ($x -ne '' -and -not $tokens.Contains($x)) { [void]$tokens.Add($x) }
  }
  if ($tokens.Count -eq 0) { Fail 'usage: assign-app <ID> <app,...> - no apps given' }
  $apps = [string]::Join(', ', $tokens.ToArray())
  return (Edit-Line $id @{ app = $apps; samekey = 'app'; sameval = $apps; owncheck = $false; requireleadassign = $false; cmd = 'assign-app' })
}

function Do-Whoami([string[]]$a) {
  if ($a.Count -ne 0) { Fail 'usage: whoami' }
  $me = Get-Me
  if (-not $me.me) { Fail $me.why }
  $tag = Get-SessionTag
  if ($tag -eq '') { return $me.me }
  return @($me.me, "session: @$tag  mode: $(Get-Mode)")
}

# F109: the trailing tag only - relay-morpheus's board flip stamps through this.
function Do-Stamp([string[]]$a) {
  if ($a.Count -ne 1) { Fail 'usage: stamp <ID>' }
  $id = Get-NormId $a[0]
  if ((Get-SessionTag) -eq '') { return 'no change: no session tag' }
  return (Edit-Line $id @{ cmd = 'stamp' })
}

function Do-Session([string[]]$a) {
  if ($a.Count -ne 0) { Fail 'usage: session' }
  $tag = Get-SessionTag; $m = Get-Mode
  if ($tag -eq '') { $tag = '-' }
  return "$tag $m"
}

# F80: planning or dispatching a ticket claims it: [owner: <me>], the box kept.
# Mine already: no change. Another's: refused as a reassign is. No team file:
# nothing to claim (as before). Each id on its own; any refusal fails the call.
function Do-Claim([string[]]$a) {
  if ($a.Count -lt 1) { Fail 'usage: claim <ID>...' }
  if ($null -eq (Get-TeamFile)) { return 'no change: no .skillator/team.md - nothing to claim' }
  $me = Get-Me
  if (-not $me.me) { Fail "$($me.why) - claim refused" }
  $lead = Get-Lead
  $out = New-Object System.Collections.ArrayList
  $errs = New-Object System.Collections.ArrayList
  foreach ($ci in $a) {
    try {
      $id = Get-NormId $ci
      foreach ($l in @(Edit-Line $id @{ owner = $me.me; samekey = 'owner'; sameval = $me.me; refuse = 'x-'; cmd = 'claim'; owncheck = $true; me = $me.me; mewhy = ''; lead = $lead })) { [void]$out.Add($l) }
    } catch { [void]$errs.Add($_.Exception.Message) }
  }
  if ($errs.Count -gt 0) {
    foreach ($l in $out) { [Console]::Out.WriteLine($l) }
    Fail ([string]::Join("`n", $errs.ToArray()).Replace('ticket-meta: ', ''))
  }
  return $out.ToArray()
}

# F212: one --priority value (p1 | P1,P2 | p1-p3, any case; a range takes each) as P1.. names.
function Get-PickPriority([string]$s) {
  $out = New-Object System.Collections.ArrayList
  foreach ($w in ($s -split ',')) {
    if ($w -eq '') { continue }
    $m = [regex]::Match($w, '\A[Pp]([1-5])(?:-[Pp]([1-5]))?\z')
    if (-not $m.Success) { Fail "not a priority (P1..P5): $s" }
    $lo = [int]$m.Groups[1].Value; $hi = $lo
    if ($m.Groups[2].Success) { $hi = [int]$m.Groups[2].Value }
    if ($lo -gt $hi) { $t = $lo; $lo = $hi; $hi = $t }
    for ($n = $lo; $n -le $hi; $n++) { [void]$out.Add("P$n") }
  }
  if ($out.Count -eq 0) { Fail "not a priority (P1..P5): $s" }
  return ,$out
}

# F212: the team handle an owner word names (the @ may be left off, any case), in the team's spelling.
function Get-PickOwner([string]$s) {
  $h = $s
  if (-not $h.StartsWith('@')) { $h = '@' + $h }
  if (-not (Test-OneLine $h) -or $h -cnotmatch '\A@[A-Za-z0-9_.-]+\z') { Fail "not a handle (@name): $s" }
  if ($null -eq (Get-TeamFile)) { Fail 'no .skillator/team.md - an owner word needs a team' }
  foreach ($t in (Get-TeamRows)) { if ($t.h -ieq $h) { return $t.h } }
  Fail "$h is not in .skillator/team.md"
}

# F80: which tickets a run may take. `you: <me>` (or `you: - (<why>)`), then per
# ticket `pick <ID>` (unassigned, or mine) or `skip <ID> <owner>`. No ids: every
# open ticket on the board ([ ] [~] [!]). No team file: every ticket is picked;
# not on the team: only unassigned ones. An id not on the board is unassigned.
# F212: --priority keeps the tickets of those priorities ([priority: Pn], else the
# first `. Pn;` `. Pn,` `. Pn.` of the line; none matches no priority); --owner keeps
# that owner's tickets and is the permission to take them: `pick <ID> owner <owner>`.
# A ticket a filter drops prints nothing in a board sweep; an id given prints
# `skip <ID> <Pn|unranked>` or `skip <ID> <owner|unowned>`.
# SKILLATOR_PICK_OWNERS (handles, comma or space) is the permission alone, no filter.
function Do-Pick([string[]]$a) {
  $bf = (Get-MainRoot) + '/TICKETS.md'
  $usage = 'usage: pick [--priority P1[,P2|-P3]]... [--owner @handle]... [ID...]'
  $ids = @(); $pri = @{}; $own = @{}; $permit = @{}
  for ($i = 0; $i -lt @($a).Count; $i++) {
    $w = [string]$a[$i]
    if ($w -ceq '--priority' -or $w -ceq '--owner') {
      if ($i + 1 -ge @($a).Count) { Fail $usage }
      $i++
      if ($w -ceq '--priority') { foreach ($p in (Get-PickPriority ([string]$a[$i]))) { $pri[$p] = 1 } }
      else { $h = (Get-PickOwner ([string]$a[$i])).ToLowerInvariant(); $own[$h] = 1; $permit[$h] = 1 }
    } else { $ids += (Get-NormId $w) }
  }
  $po = [string]$env:SKILLATOR_PICK_OWNERS
  # the env var is a permission, not a filter: a word that names no team handle is skipped with a warning, never fatal
  if ($po -cmatch '[^A-Za-z0-9_.@, -]') { [Console]::Error.WriteLine('warning: SKILLATOR_PICK_OWNERS is handles, comma or space separated - ignored'); $po = '' }
  foreach ($w in ($po -split '[, ]+')) {
    if ($w -eq '') { continue }
    try { $permit[(Get-PickOwner $w).ToLowerInvariant()] = 1 }
    catch { [Console]::Error.WriteLine("warning: SKILLATOR_PICK_OWNERS: $($_.Exception.Message -replace '^ticket-meta: ', '') - skipped") }
  }
  $hasBoard = Test-Path -LiteralPath $bf -PathType Leaf
  if ($ids.Count -eq 0 -and -not $hasBoard) { Fail "no TICKETS.md at $bf" }
  $team = $null -ne (Get-TeamFile)
  $me = ''
  if ($team) {
    $m = Get-Me
    $me = $m.me
    $you = $me
    if (-not $me) { $you = "- ($($m.why))" }
  } else { $you = '- (no .skillator/team.md: every ticket)' }
  $mk = @{}; $ow = @{}; $pr = @{}; $vf = @{}; $ord = New-Object System.Collections.ArrayList
  if ($hasBoard) {
    foreach ($bl in ([System.IO.File]::ReadAllText($bf, $Utf8).Replace("`r", '').Split([char]10))) {
      $m = [regex]::Match($bl, '^[ \t]*- \[(.)\][ \t]+([A-Z]+[0-9]+[a-z]?)')
      if (-not $m.Success) { continue }
      $id = $m.Groups[2].Value
      if ($mk.ContainsKey($id)) { continue }
      $mk[$id] = $m.Groups[1].Value
      $ow[$id] = Get-TagVal $bl 'owner'   # B52: tags of the tag area only
      $pm = [regex]::Match((Get-TagVal $bl 'priority'), '(?i)\Ap([1-5])\z')
      if (-not $pm.Success) { $pm = [regex]::Match($bl, '\. P([1-5])[;,.]') }
      $pr[$id] = ''
      if ($pm.Success) { $pr[$id] = 'P' + $pm.Groups[1].Value }
      $vf[$id] = (Get-TagVal $bl 'verified') -cmatch '\APASS'
      [void]$ord.Add($id)
    }
  }
  $given = $ids.Count -gt 0
  if (-not $given) { $ids = @($ord | Where-Object { @(' ', '~', '!') -ccontains $mk[$_] }) }
  $res = New-Object System.Collections.ArrayList
  [void]$res.Add("you: $you")
  foreach ($id in $ids) {
    if ($id -cmatch '^D[0-9]') { if ($given) { [void]$res.Add("skip $id documentation") }; continue }
    if ($mk[$id] -ceq 'c') { [void]$res.Add("skip $id coded"); continue }
    if ($mk[$id] -ceq 'v' -or $vf[$id]) { [void]$res.Add("skip $id verified"); continue }   # F218: a legacy [v] box or a [verified: PASS ..] tag
    if ($mk[$id] -ceq 'b') { [void]$res.Add("skip $id bench"); continue }
    if ($mk[$id] -ceq '^') { [void]$res.Add("skip $id live"); continue }
    $o = ''; $p = ''
    if ($ow.ContainsKey($id)) { $o = $ow[$id]; $p = $pr[$id] }
    elseif ($id -cmatch '^(.+\d)[a-z]$' -and $ow.ContainsKey($Matches[1])) { $o = $ow[$Matches[1]]; $p = $pr[$Matches[1]] }   # a sub-part with no row takes its parent owner and priority
    if ($pri.Count -gt 0 -and -not $pri.ContainsKey($p)) {
      if ($given) { $pn = $p; if ($pn -eq '') { $pn = 'unranked' }; [void]$res.Add("skip $id $pn") }
      continue
    }
    if ($own.Count -gt 0 -and -not $own.ContainsKey($o.ToLowerInvariant())) {
      if ($given) { $on = $o; if ($on -eq '') { $on = 'unowned' }; [void]$res.Add("skip $id $on") }
      continue
    }
    if (-not $team -or $o -eq '' -or ($me -ne '' -and $o -ieq $me)) { [void]$res.Add("pick $id") }
    elseif ($permit.ContainsKey($o.ToLowerInvariant())) { [void]$res.Add("pick $id owner $o") }
    else { [void]$res.Add("skip $id $o") }
  }
  return $res.ToArray()
}

function Do-Decide([string[]]$a) {
  $x = Get-IdAndHandle 'decide' $a
  return (Edit-Line $x[0] @{ mark = '?'; decide = $x[1]; samekey = 'decide'; sameval = $x[1]; flow = 'decide' })
}

# The decision is made: [?] -> back where it came from ([~] with [decide-from: ~], else [ ]), the tags cleared (B41, F216).
function Do-Decided([string[]]$a) {
  if ($a.Count -ne 1) { Fail 'usage: decided <ID>' }
  $id = Get-NormId $a[0]
  return (Edit-Line $id @{ mark = ' '; dropdecide = $true; flow = 'decided' })
}

# F62: waiting on a test: the box [%] and ` (testing: <test>)` on the line; F216: from [v], or on [%] a new note.
# The test is one line, trimmed, not blank, no parentheses (it sits in one).
function Do-Testing([string[]]$a) {
  if ($a.Count -lt 2) { Fail 'usage: testing <ID> <what test>' }
  $id = Get-NormId $a[0]
  $t = [string]::Join(' ', @($a[1..($a.Count - 1)]))
  if (-not (Test-OneLine $t)) { Fail 'the test is one line' }
  $t = $t.Trim()
  if ($t -eq '') { Fail 'usage: testing <ID> <what test> - the test is blank' }
  if ($t.Contains('(') -or $t.Contains(')')) { Fail 'the test cannot hold ( or ) - it sits in (testing: ..)' }
  return (Edit-Line $id @{ mark = '%'; notekey = 'testing'; noteval = $t; flow = 'testing' })
}

# F64: the words after the id: one line, trimmed, no parentheses (it sits on
# the line as a note); blank only when $blank.
function Get-NoteText([string]$cmd, [string]$what, [bool]$blank, [string[]]$a) {
  $t = ''
  if ($a.Count -gt 1) { $t = [string]::Join(' ', @($a[1..($a.Count - 1)])) }
  if (-not (Test-OneLine $t)) { Fail "the $what is one line" }
  $t = $t.Trim()
  if ($t -eq '' -and -not $blank) { Fail "usage: $cmd <ID> <$what> - it is blank" }
  if ($t.Contains('(') -or $t.Contains(')')) { Fail "the $what cannot hold ( or ) - it sits on the line as a note" }
  return $t
}

# F64: finished and verified: the box [x], the tag a close owes (app + by from
# the commits), and with evidence ` **Done <YYYY-MM-DD>: <evidence>**` - the
# form the board's closed lines use; it replaces an earlier Done note.
# F216: only along the flow - [^] -> [x], [%] -> [x] with --no-live, [x] -> [x] for the Done note. A255: from [%] it says why
# there was no live test - `--no-live system-test|not-possible`, as tested pass.
function Do-Done([string[]]$a) {
  $tu = 'usage: done <ID> [--no-live system-test|not-possible] [evidence]'
  if ($a.Count -lt 1) { Fail $tu }
  $id = Get-NormId $a[0]
  $nl = ''
  if ($a.Count -ge 2 -and $a[1] -ceq '--no-live') {
    if ($a.Count -lt 3) { Fail $tu }
    $nl = Get-NoLiveReason $a[2] $tu
    if ($a.Count -gt 3) { $a = @($a[0]) + $a[3..($a.Count - 1)] } else { $a = @($a[0]) }
  }
  $t = Get-NoteText 'done' 'evidence' $true $a
  if ($t.Contains('*')) { Fail 'the evidence cannot hold * - it sits in **Done ..**' }
  if ($id -cmatch '^D[0-9]' -and $t -eq '') { Fail "${id}: record findings or a linked document as evidence before completion" }
  if ($id -cmatch '^D[0-9]' -and $t.StartsWith('Documented in ')) {
    $relative = $t.Substring('Documented in '.Length)
    if (-not $relative -or [IO.Path]::IsPathRooted($relative) -or $relative.Contains('\') -or
        $relative.Contains(':') -or @($relative.Split('/')) -ccontains '..') {
      Fail "${id}: linked document must be inside this workspace"
    }
    $node = Find-TicketNode
    if (-not $node) { Fail "${id}: Node.js is needed to check the linked document" }
    Push-Location (Get-Top)
    try {
      $ErrorActionPreference = 'Continue'
      $null = & $node (Join-Path $PSScriptRoot 'open-document.mjs') --check $relative 2>$null
      $checked = $LASTEXITCODE -eq 0
    } finally {
      $ErrorActionPreference = 'Stop'
      Pop-Location
    }
    if (-not $checked) { Fail "${id}: linked document could not be found or is outside this workspace: $relative" }
  }
  $dn = ''
  if ($t -ne '') { $dn = [DateTime]::UtcNow.ToString('yyyy-MM-dd') + ': ' + $t }
  $info = Get-Info $id
  $apps = [string]::Join(', ', @(Get-AppsFrom $info))
  $by = [string]::Join(', ', @(Get-ByFrom $info))
  $need = ''; $fk = 'done --no-live'; if ($nl -eq '') { $need = "done $id"; $fk = 'done' }
  return (Edit-Line $id @{ mark = 'x'; app = $apps; fillapp = $true; by = $by; done = $dn; nolive = $nl; noliveneeded = $need; droplivetester = ($nl -ne ''); dropvpass = ($nl -ne ''); cmd = 'done'; flow = $fk })
}

# F64: can't proceed until something outside it lands: [!], ` (blocked: <on what>)`. F216: from [ ] or [~].
function Do-Block([string[]]$a) {
  if ($a.Count -lt 2) { Fail 'usage: block <ID> <on what>' }
  $id = Get-NormId $a[0]
  $t = Get-NoteText 'block' 'on what' $false $a
  return (Edit-Line $id @{ mark = '!'; notekey = 'blocked'; noteval = $t; cmd = 'block'; flow = 'block' })
}

# F64: postponed by choice until a condition: [>], ` (deferred: <until what>)`. F216: from [ ] or [~] (O2).
function Do-Defer([string[]]$a) {
  if ($a.Count -lt 2) { Fail 'usage: defer <ID> <until what>' }
  $id = Get-NormId $a[0]
  $t = Get-NoteText 'defer' 'until what' $false $a
  return (Edit-Line $id @{ mark = '>'; notekey = 'deferred'; noteval = $t; cmd = 'defer'; flow = 'defer' })
}

# The test's result (F216 flow): pass [^] -> [x] (or [%] or [b] -> [x] with --no-live), fail [%], [b] or [^] -> [~]; the (testing: ..) note stays.
# F207/F262: a pass from [%] or [b] must say why there was no live test -
# `--no-live system-test|not-possible`; from [^] (the live tester's word) it takes no reason.
# From [%] the refusal sends the ticket to bench; from [b] it sends the ticket to live.
function Do-Tested([string[]]$a) {
  $tu = 'usage: tested <ID> pass|fail [--no-live system-test|not-possible]'
  if ($a.Count -ne 2 -and $a.Count -ne 4) { Fail $tu }
  $id = Get-NormId $a[0]
  $v = $a[1].ToLowerInvariant()
  if ($v -ceq 'pass') { $mk = 'x' } elseif ($v -ceq 'fail') { $mk = '~' } else { Fail "$tu - not '$($a[1])'" }
  $nl = ''
  if ($a.Count -eq 4) {
    if ($a[2] -cne '--no-live') { Fail "$tu - not '$($a[2])'" }
    if ($mk -cne 'x') { Fail '--no-live goes with pass - a failed test has no close to explain' }
    $nl = Get-NoLiveReason $a[3] $tu
  }
  $need = ''; if ($mk -ceq 'x' -and $nl -eq '') { $need = "tested $id pass" }
  $fk = 'tested fail'; if ($mk -ceq 'x') { $fk = 'tested pass' }; if ($nl -ne '') { $fk = 'tested pass --no-live' }
  return (Edit-Line $id @{ mark = $mk; nolive = $nl; noliveneeded = $need; droplivetester = ($nl -ne ''); dropvpass = ($mk -ceq '~' -or $nl -ne ''); cmd = 'tested'; flow = $fk })
}

# F207: --no-live <reason> -> the (no live test: ..) note; $tu is the caller's usage.
function Get-NoLiveReason([string]$r, [string]$tu) {
  if ($r -ceq 'system-test') { return 'planned for system test' }
  if ($r -ceq 'not-possible') { return 'not possible' }
  Fail "$tu - not '$r'"
}

# F262: is @handle a team member with the role bench-tester (an indented `role: a, b` line)?
function Test-BenchTester([string]$h) {
  $f = Get-TeamFile
  if ($null -eq $f) { return $false }
  foreach ($r in (Get-TeamMembers $f)) {
    if ($r.h -ceq $h) { foreach ($x in ($r.r -split ',')) { if ($x.Trim(" `t") -ceq 'bench-tester') { return $true } } }
  }
  return $false
}

# F207: is @handle a team member with the role live-tester (an indented `role: a, b` line)?
function Test-LiveTester([string]$h) {
  $f = Get-TeamFile
  if ($null -eq $f) { return $false }
  foreach ($r in (Get-TeamMembers $f)) {
    if ($r.h -ceq $h) { foreach ($x in ($r.r -split ',')) { if ($x.Trim(" `t") -ceq 'live-tester') { return $true } } }
  }
  return $false
}

# F262: the dev-team tester hands the ticket to a bench tester: [%] -> [b],
# [bench-tester: @handle] (a team member with `  role: bench-tester`). On a [b] line it
# changes the bench tester; the same one is a no-op. A (no live test: ..) note is dropped.
function Do-Bench([string[]]$a) {
  $x = Get-IdAndHandle 'bench' $a
  if (-not (Test-BenchTester $x[1])) { Fail ('note: ' + $x[1] + ' is not a bench tester - add "  role: bench-tester" under ' + $x[1] + ' in .skillator/team.md') }
  return (Edit-Line $x[0] @{ mark = 'b'; 'bench-tester' = $x[1]; samekey = 'bench-tester'; sameval = $x[1]; dropnolive = $true; cmd = 'bench'; flow = 'bench' })
}

# F207: a bench tester hands the ticket to a live tester: [b] -> [^],
# [live-tester: @handle] (a team member with `  role: live-tester`). On a [^] line it
# changes the live tester; the same one is a no-op. [bench-tester:] stays. [%] is refused.
function Do-Live([string[]]$a) {
  $x = Get-IdAndHandle 'live' $a
  if (-not (Test-LiveTester $x[1])) { Fail ('note: ' + $x[1] + ' is not a live tester - add "  role: live-tester" under ' + $x[1] + ' in .skillator/team.md') }
  return (Edit-Line $x[0] @{ mark = '^'; 'live-tester' = $x[1]; samekey = 'live-tester'; sameval = $x[1]; dropnolive = $true; cmd = 'live'; flow = 'live' })
}

# F216/F218: verify-shifu's verdict on a coded [c] ticket (or a verified [%] one) - PASS -> [%], FAIL -> [~],
# OWNER -> [%]; the [verified: V <date>] tag and the dated note replace an earlier verdict.
function Do-Verify([string[]]$a) {
  if ($a.Count -lt 3) { Fail 'usage: verify <ID> pass|fail|owner <evidence>' }
  $id = Get-NormId $a[0]
  $v = $a[1].ToUpperInvariant()
  if (@('PASS', 'FAIL', 'OWNER') -cnotcontains $v) { Fail "usage: verify <ID> pass|fail|owner <evidence> - not '$($a[1])'" }
  $t = Get-NoteText 'verify' 'evidence' $false @($a[1..($a.Count - 1)])
  if ($t.Contains('*')) { Fail 'the evidence cannot hold * - it sits on the line as a note' }
  $mark = '%'; if ($v -ceq 'FAIL') { $mark = '~' }
  $day = [DateTime]::UtcNow.ToString('yyyy-MM-dd')
  return (Edit-Line $id @{ mark = $mark; verify = "$v ${day}: $t"; verifytag = "$v $day"; cmd = 'verify'; flow = 'verify ' + $v.ToLowerInvariant() })
}

# F218: the one-time move off the [v] box, under the board lock - as ticket-meta.sh migrate-verified.
function Do-MigrateVerified([string[]]$a) {
  if ($a.Count -ne 0) { Fail 'usage: migrate-verified' }
  $f = (Get-MainRoot) + '/TICKETS.md'
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { Fail "no TICKETS.md at $f" }
  $out = New-Object System.Collections.ArrayList
  Lock-Board "$f.lock"
  try {
    Assert-BoardFresh (Get-MainRoot)
    Set-BoardWas $f
    $lines = $Utf8.GetString([System.IO.File]::ReadAllBytes($f)).Split([char]10)
    $dp = '[0-9]{4}-[0-9]{2}-[0-9]{2}'
    for ($i = 0; $i -lt $lines.Count; $i++) {
      $line = $lines[$i]; $cr = ''
      if ($line.EndsWith("`r")) { $cr = "`r"; $line = $line.Substring(0, $line.Length - 1) }
      if ($line -cnotmatch '^[ \t]*- \[.\][ \t]+[A-Z]+[0-9]+[a-z]?') { continue }
      $b = $line.IndexOf('- [') + 3; $tag = ''
      if ($line.Substring($b, 1) -ceq 'v') {
        $tag = 'PASS ' + [DateTime]::UtcNow.ToString('yyyy-MM-dd')
        $m = [regex]::Match($line, '\(verified PASS (' + $dp + '):')
        if ($m.Success) { $tag = 'PASS ' + $m.Groups[1].Value }
        $line = $line.Substring(0, $b) + '%' + $line.Substring($b + 1)
      } elseif (-not (Find-Tag $line 'verified').Success) {
        $m = [regex]::Match($line, '\(verified ((PASS|FAIL|OWNER) ' + $dp + '):')
        if ($m.Success) { $tag = $m.Groups[1].Value }
      }
      if ($tag -eq '') { continue }
      $line = Set-Tag $line 'verified' $tag
      $lines[$i] = $line + $cr
      [void]$out.Add($line)
    }
    if ($out.Count -gt 0) {
      $tmp = "$f.ticket-meta.$PID"
      [System.IO.File]::WriteAllBytes($tmp, $Utf8.GetBytes([string]::Join([string][char]10, $lines)))
      Put-Board $tmp $f
      Commit-Board $f 'board: migrate-verified'
    }
  } finally {
    Unlock-Board
  }
  [void]$out.Add("migrated: $($out.Count)")
  return $out
}

# F81: the wait is over: [!] -> [ ], its (blocked: ..) note dropped. Only from [!].
function Do-Status([string[]]$a) {
  if ($a.Count -lt 3) { Fail 'usage: status <ID> <pending|blocked|deferred> <expected-row> [reason]' }
  $id = Get-NormId $a[0]; $target = $a[1]
  if (-not (Test-OneLine $a[2]) -or $a[2] -eq '') { Fail 'expected-row must be one nonempty line' }
  $o = @{ guarded = $true; expected = $a[2]; dropwait = $true; keepsession = $true; mark = ' ' }
  switch -CaseSensitive ($target) {
    { [string]::Equals($_, 'pending', [StringComparison]::Ordinal) } { if ($a.Count -ne 3) { Fail 'pending takes no reason' } }
    { [string]::Equals($_, 'blocked', [StringComparison]::Ordinal) -or [string]::Equals($_, 'deferred', [StringComparison]::Ordinal) } {
      if ($a.Count -ne 4) { Fail 'wait status requires exactly one reason argument' }
      $o.notekey = $target; $o.noteval = Get-NoteText status reason $false @($id, $a[3])
      if ($target -ceq 'blocked') { $o.mark = '!' } else { $o.mark = '>' }
    }
    default { Fail "unknown status target: $target" }
  }
  $o.flow = "status $target"
  return (Edit-Line $id $o)
}

function Do-Unblock([string[]]$a) {
  if ($a.Count -ne 1) { Fail 'usage: unblock <ID>' }
  $id = Get-NormId $a[0]
  return (Edit-Line $id @{ mark = ' '; unblock = $true; flow = 'unblock' })
}

# F81: work on it has begun: [ ] -> [~]. Only from [ ].
function Do-Start([string[]]$a) {
  if ($a.Count -ne 1) { Fail 'usage: start <ID>' }
  $id = Get-NormId $a[0]
  # F106: an unowned ticket is claimed to me on the way; another's is left alone and said.
  # F238: on a [~] row start is the claim - no [working:] takes it, mine is no change, another's is refused
  $opt = @{ mark = '~'; working = (Get-SessionTag); keepsession = $true; flow = 'start'; startclaim = $true }
  if ($null -ne (Get-TeamFile)) { $me = Get-Me; $opt.claimfree = $true; $opt.me = $me.me; $opt.mewhy = $me.why }
  return (Edit-Line $id $opt)
}

# F216: the work has landed: [~] -> [c] coded, waiting on verify-shifu. Only from [~].
function Do-Coded([string[]]$a) {
  if ($a.Count -ne 1) { Fail 'usage: coded <ID>' }
  return (Edit-Line (Get-NormId $a[0]) @{ mark = 'c'; cmd = 'coded'; flow = 'coded' })
}

function Do-Handoff([string[]]$a) {
  if ($a.Count -ne 2 -or $a[1] -cnotmatch '\A[a-z0-9_]+-[a-z0-9_-]+\z') { Fail 'usage: handoff <ID> <session-code>' }
  $worker = Get-SessionTag
  if (-not $worker) { Fail 'handoff requires a session identity' }
  return (Edit-Line (Get-NormId $a[0]) @{ need = '~'; working = $a[1]; expectedworker = $worker; keepsession = $true })
}

function Do-Takeover([string[]]$a) {
  if ($a.Count -ne 3 -or $a[1] -cne '--from' -or $a[2] -cnotmatch '\A[a-z0-9_]+-[a-z0-9_-]+\z') { Fail 'usage: takeover <ID> --from <current-session-code>' }
  $worker = Get-SessionTag
  if (-not $worker) { Fail 'takeover requires a session identity' }
  # F238: once taken, the old holder's state is said - a live one is told; a stale or ended one is why it was taken
  $id = Get-NormId $a[0]; $was = Get-HolderState $a[2]
  $row = Edit-Line $id @{ need = '~'; working = $worker; expectedworker = $a[2]; keepsession = $true }
  if ($a[2] -cne $worker) { [Console]::Error.WriteLine("note: $id taken over from $($a[2]) ($was)") }
  return $row
}

# F238: a session's liveness as the ops board reads it (board.ts withWorkingStates): its
# <main>/.skillator/sessions/<code>.live heartbeat against line 2 of <code>.owner -
# `session: <id>` under 5 minutes old is active, older stale, `ended: <id>` ended, else unknown.
function Get-HolderState([string]$code) {
  $sd = (Get-MainRoot) + '/.skillator/sessions/' + $code
  if (-not (Test-Path -LiteralPath "$sd.live" -PathType Leaf) -or -not (Test-Path -LiteralPath "$sd.owner" -PathType Leaf)) { return 'unknown' }
  $ol = @([System.IO.File]::ReadAllText("$sd.owner") -split "`r?`n")
  $sid = ''
  if ($ol.Count -ge 2 -and $ol[1] -cmatch '^session: (.+)$') { $sid = $Matches[1] }
  $pulse = @([System.IO.File]::ReadAllText("$sd.live") -split "`r?`n")[0]
  if (-not $sid) { return 'unknown' }
  if ($pulse -ceq "ended: $sid") { return 'ended' }
  if ($pulse -cne "session: $sid") { return 'unknown' }
  if (((Get-Date) - (Get-Item -LiteralPath "$sd.live").LastWriteTime).TotalMinutes -lt 5) { return 'active' }
  return 'stale'
}

# F238: holder <ID> - `<code> <state>` of the row's [working:], `- none` when it has none.
function Do-Holder([string[]]$a) {
  if ($a.Count -ne 1) { Fail 'usage: holder <ID>' }
  $id = Get-NormId $a[0]
  $f = (Get-MainRoot) + '/TICKETS.md'
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { Fail "no TICKETS.md at $f" }
  $re = '^[ \t]*- \[.\][ \t]+' + $id + '([ \t]+\(was[ \t]+[A-Z]{1,3}[0-9]+[a-z]?\))?[ \t]*(' + [char]0x2014 + '|' + [char]0x2013 + '|-)'
  foreach ($l in $Utf8.GetString([System.IO.File]::ReadAllBytes($f)).Split([char]10)) {
    if ($l -cmatch $re) {
      $h = Get-Worker $l
      if ($h) { return "$h $(Get-HolderState $h)" }
      return '- none'
    }
  }
  return '- none'
}

# F238: progress <ID> <text> - [progress: <text>] on a [~] row: the last commit or stage and what
# is left, so a session taking the ticket over resumes it. One tag, replaced each time.
function Do-Progress([string[]]$a) {
  if ($a.Count -lt 2) { Fail 'usage: progress <ID> <last commit or stage, what is left>' }
  $id = Get-NormId $a[0]
  $t = [string]::Join(' ', @($a[1..($a.Count - 1)]))
  if (-not (Test-OneLine $t)) { Fail 'the progress is one line' }
  $t = $t.Trim()
  if ($t -eq '') { Fail 'usage: progress <ID> <text> - it is blank' }
  if ($t.Contains('[') -or $t.Contains(']')) { Fail 'the progress cannot hold [ or ] - it sits on the line as a tag' }
  return (Edit-Line $id @{ need = '~'; progress = $t; samekey = 'progress'; sameval = $t; keepsession = $true; cmd = 'progress' })
}

# F81: read-only - the status each open row really has, from evidence. The rules
# and the output are ticket-meta.sh cmd_reconcile's, line for line.
# The ticket ids in $s, as words (F1 is never F12 or F1a).
function Get-Words([string]$s) {
  return @(([regex]'[^A-Za-z0-9]+').Replace($s, ' ').Split(' ') | Where-Object { $_ -cmatch '^[A-Z]{1,3}[0-9]+[a-z]?$' })
}
# The tickets a commit subject or stage name is about: its leading ids, a stage code before them skipped.
function Get-LeadIds([string]$s) {
  $out = @(); $i = 0
  foreach ($w in ([regex]'[^A-Za-z0-9]+').Replace($s, ' ').Trim().Split(' ')) {
    $i++
    if ($w -cmatch '^[A-Z]{1,3}[0-9]+[a-z]?$') { $out += $w }
    elseif ($i -gt 1 -or $w -cnotmatch '^[A-Z0-9]{4}$') { break }
  }
  return $out
}
function Get-Owed([string]$s) {
  $m = [regex]::Match($s, '\(testing:([^()]*)\)')
  if ($m.Success -and $m.Groups[1].Value.Trim() -ne '') { return 'owed: ' + $m.Groups[1].Value.Trim() }
  $t = [regex]::Replace($s.ToLowerInvariant(), '\(no live test:[^()]*\)', '')   # F207: that note is not an owed live check
  if ($t -cmatch 'owner live|live look|live check|live test') { return 'the owner must confirm: a live check' }
  if ($t -cmatch 'release build') { return 'the software team must confirm: a release build' }
  if ($t -cmatch 'hardware|device|(^|[^a-z])rig([^a-z]|$)') { return 'the hardware team must confirm: on the device or rig' }
  if ($t -cmatch 'team to confirm|team must confirm') { return 'the team must confirm' }
  return ''
}
function Do-Reconcile([string[]]$a) {
  $main = Get-MainRoot
  $bf = "$main/TICKETS.md"
  if (-not (Test-Path -LiteralPath $bf -PathType Leaf)) { Fail "no TICKETS.md at $bf" }
  $want = @{}
  foreach ($x in $a) { $want[(Get-NormId $x)] = $true }
  # commits: the main checkout's; per id, how many name it and the newest one's sha; `board:` subjects left out
  $cn = @{}; $cs = @{}
  $greps = @($want.Keys | ForEach-Object { "--grep=$_" })
  foreach ($l in @(Git-Out -C $main -c log.showSignature=false log -F @greps '--format=%h%x09%s')) {
    if ($null -eq $l) { continue }
    $p = ([string]$l).Split([char]9, 2)
    if ($p.Count -lt 2 -or $p[1] -clike 'board:*') { continue }
    $seen = @{}
    foreach ($w in (Get-LeadIds $p[1])) {
      if ($seen.ContainsKey($w)) { continue }
      $seen[$w] = $true
      if (-not $cn.ContainsKey($w)) { $cn[$w] = 0; $cs[$w] = $p[0] }
      $cn[$w]++
    }
  }
  # run stages: the rows of .skillator/run-*.md by run, then stage number; the last naming an id counts
  $rows = New-Object System.Collections.ArrayList
  if (Test-Path -LiteralPath "$main/.skillator" -PathType Container) {
    foreach ($rf in @(Get-ChildItem -LiteralPath "$main/.skillator" -Filter 'run-*.md' -File)) {
      $rm = [regex]::Match($rf.Name, '^run-([0-9]+)(-|\.md$)')
      if (-not $rm.Success) { continue }
      foreach ($line in ([System.IO.File]::ReadAllText($rf.FullName, $Utf8).Replace("`r", '').Split([char]10))) {
        if ($line -cnotmatch '^\| *[0-9]+ *\|') { continue }
        $c = @($line.Split('|')) + @('', '', '', '', '', '', '', '')
        [void]$rows.Add(@{ run = [int64]$rm.Groups[1].Value; num = [int64]$c[1].Trim(); state = $c[3].Trim(); name = $c[2].Trim(); hb = $c[5].Trim(); land = $c[6].Trim() })
      }
    }
  }
  $st = @{}
  foreach ($r in @($rows | Sort-Object { $_.run }, { $_.num })) {
    foreach ($w in (Get-LeadIds $r.name)) { $st[$w] = $r }
  }
  $mk = @{}; $text = @{}; $ord = New-Object System.Collections.ArrayList
  foreach ($bl in ([System.IO.File]::ReadAllText($bf, $Utf8).Replace("`r", '').Split([char]10))) {
    $m = [regex]::Match($bl, '^[ \t]*- \[(.)\][ \t]+([A-Z]+[0-9]+[a-z]?)')
    if (-not $m.Success -or $mk.ContainsKey($m.Groups[2].Value)) { continue }
    $mk[$m.Groups[2].Value] = $m.Groups[1].Value; $text[$m.Groups[2].Value] = $bl; [void]$ord.Add($m.Groups[2].Value)
  }
  $now = [DateTime]::UtcNow
  $out = New-Object System.Collections.ArrayList
  $say = { param($id, $from, $to, $why) [void]$out.Add("$id [$from] -> [$to]  " + ($why -replace '[()]', '')) }
  foreach ($id in $ord) {
    $k = $mk[$id]; $line = $text[$id]
    if ($id -cmatch '^D[0-9]') { continue }
    if ($want.Count -gt 0 -and -not $want.ContainsKey($id)) { continue }
    if (@(' ', '~', '!') -cnotcontains $k) { continue }
    if ($k -ceq '~' -and $line -cmatch '\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$') { continue }
    $s = $null; $sn = ''
    if ($st.ContainsKey($id)) { $s = $st[$id]; $sn = 'RUN-{0:D4} stage {1}' -f $s.run, $s.num }
    # landed: a run stage on it decides (only x is), else a commit on main
    $ev = ''
    if ($s) { if ($s.state -ceq 'x') { $ev = "$sn $($s.land)" } } elseif ($cn.ContainsKey($id)) { $ev = $cs[$id] }
    $o = Get-Owed $line
    $open = @()
    $bm = [regex]::Match($line, '\(blocked:([^()]*)\)')
    if ($k -ceq '!' -and $bm.Success) {
      $b = $bm.Groups[1].Value.Trim()
      $ws = @(Get-Words $b)
      $gone = @(); $done = @()
      foreach ($w in $ws) {
        if (-not $mk.ContainsKey($w)) { $gone += $w } elseif ($mk[$w] -cne 'x') { $open += $w } else { $done += $w }
      }
    }
    # F216: every proposal is one drawn move - a landed [~] row -> [c], a landed [ ] row -> [~]; a [!] row only to [ ]
    if ($ev -ne '' -and $o -ne '' -and $open.Count -eq 0 -and $k -cne '!') { $to = '~'; if ($k -ceq '~') { $to = 'c' }; & $say $id $k $to "code landed in $ev; $o"; continue }
    if ($k -ceq '!') {
      if (-not $bm.Success) { & $say $id $k $k 'evidence unclear: no blocked note on the line'; continue }
      if ($ws.Count -eq 0) { & $say $id $k $k "evidence unclear: blocked on '$b', no ticket to check" }
      elseif ($gone.Count -gt 0) { & $say $id $k $k ('evidence unclear: blocked on ' + ($gone -join ', ') + ', not on the board') }
      elseif ($open.Count -eq 0) { & $say $id $k ' ' ('blocked on ' + ($done -join ', ') + ', now done') }
    } elseif ($k -ceq '~') {
      if (-not $s) { continue }
      if ($s.state -ceq '!') { & $say $id $k '!' "$sn failed" }
      elseif ($s.state -ceq '~') {
        $hb = [DateTime]::MinValue
        $styles = [Globalization.DateTimeStyles]::AdjustToUniversal -bor [Globalization.DateTimeStyles]::AssumeUniversal
        if (-not [DateTime]::TryParseExact($s.hb, "yyyy-MM-dd'T'HH:mm'Z'", [Globalization.CultureInfo]::InvariantCulture, $styles, [ref]$hb)) {
          & $say $id $k $k "evidence unclear: $sn in flight, no heartbeat"
        } elseif (($now - $hb).TotalMinutes -ge 1440) { & $say $id $k '!' "$sn stale, last heartbeat $($s.hb)" }
      } elseif ($s.state -ceq 'x') { & $say $id $k 'c' "$sn landed $($s.land) - verify-shifu next" }
    } elseif ($s -and $s.state -ceq 'x') { & $say $id $k '~' "$sn landed $($s.land) - start it, then coded" }
    elseif ($cn.ContainsKey($id)) {
      $nm = ' commits name it'
      if ($cn[$id] -eq 1) { $nm = ' commit names it' }
      & $say $id $k '~' ("$($cn[$id])$nm, newest " + $cs[$id])
    }
  }
  if ($out.Count -eq 0) { return 'no change: nothing to reconcile' }
  return $out.ToArray()
}

function Do-Tag([string[]]$a) {
  $fillApp = $true
  if ($a.Count -eq 2 -and $a[0] -ceq '--force-app') { $fillApp = $false; $id = Get-NormId $a[1] }
  elseif ($a.Count -eq 2 -and $a[1] -ceq '--force-app') { $fillApp = $false; $id = Get-NormId $a[0] }
  elseif ($a.Count -eq 1) { $id = Get-NormId $a[0] }
  else { Fail 'usage: tag [--force-app] <ID>' }
  $info = Get-Info $id
  $apps = [string]::Join(', ', @(Get-AppsFrom $info))
  $by = [string]::Join(', ', @(Get-ByFrom $info))
  return (Edit-Line $id @{ app = $apps; fillapp = $fillApp; by = $by })
}

function Do-Src([string[]]$a) {
  if ($a.Count -ne 2) { Fail 'usage: src <ID> <value>' }
  $id = Get-NormId $a[0]
  if ($a[1] -cmatch '[\[\]()\x00-\x1f\x7f]') { Fail 'invalid source value' }
  $value = $a[1].Trim(' ')
  if (-not $value) { Fail 'source value is empty' }
  return (Edit-Line $id @{ src = $value; samekey = 'src'; sameval = $value })
}

# Members of team file $f, file order: @{ h = '@handle'; e = emails as written,
# trimmed, ', '-joined; n = name from an indented `name: ..` line straight under
# the member line (Get-TeamRows never sees that line); F207: r = roles from an
# indented `role: a, b` line beside it, either order, ', '-joined.
function Get-TeamMembers([string]$f) {
  $rows = New-Object System.Collections.ArrayList
  $cur = $null
  $text = [System.IO.File]::ReadAllText($f, $Utf8).Replace("`r", '')
  foreach ($line in $text.Split([char]10)) {
    $m = [regex]::Match($line, '^[ \t]*[-*][ \t]*(@[A-Za-z0-9_.-]+)[ \t]*:(.*)$')
    if ($m.Success) {
      $em = New-Object System.Collections.ArrayList
      foreach ($e in ($m.Groups[2].Value -split ',')) {
        $x = $e.Trim(" `t")
        if ($x -ne '') { [void]$em.Add($x) }
      }
      $cur = @{ h = $m.Groups[1].Value; e = [string]::Join(', ', $em.ToArray()); n = ''; r = '' }
      [void]$rows.Add($cur)
      continue
    }
    if ($null -ne $cur) {
      $nm = [regex]::Match($line, '^[ \t]+name:[ \t]*(.*?)[ \t]*$')
      if ($nm.Success) { $cur.n = $nm.Groups[1].Value; continue }
      $rm = [regex]::Match($line, '^[ \t]+role:(.*)$')
      if ($rm.Success) {
        $rl = New-Object System.Collections.ArrayList
        foreach ($x in ($rm.Groups[1].Value -split ',')) { $y = $x.Trim(" `t"); if ($y -ne '') { [void]$rl.Add($y) } }
        $cur.r = [string]::Join(', ', $rl.ToArray()); continue
      }
    }
    $cur = $null
  }
  return ,$rows
}

# The argument as an @handle (the @ may be left off), refused unless the whole
# argument is one handle matching $re.
function Get-TeamHandle([string]$s, [string]$re, [string]$what) {
  $h = $s
  if (-not $h.StartsWith('@')) { $h = '@' + $h }
  if (-not (Test-OneLine $h) -or $h -cnotmatch $re) { Fail "not a handle (@name, $what): $s" }
  return $h
}

$script:TeamUsage = 'usage: team add @handle "Name" email[,email...] | team remove @handle | team list | team lead @handle|-'

function Write-TeamFile([string]$f, [byte[]]$bytes) {
  $tmp = "$f.ticket-meta.$PID"
  [System.IO.File]::WriteAllBytes($tmp, $bytes)
  Put-Board $tmp $f
}

# add: `- @handle: a@x, b@y` and `  name: Name` under it, appended to the team
# file (created with a `# Team` header when there is none). The new handle is
# a-z 0-9 _ -; one already there, in any case, is refused.
function Do-TeamAdd([string[]]$a) {
  if ($a.Count -lt 3) { Fail $script:TeamUsage }
  $h = Get-TeamHandle $a[0] '\A@[a-z0-9_-]+\z' 'lower-case a-z 0-9 _ -'
  if (-not (Test-OneLine $a[1]) -or $a[1] -cnotmatch '\A[ -~]+\z') { Fail "not a name (one line of printable ASCII): $($a[1])" }
  $name = $a[1].Trim(' ')
  if ($name -eq '') { Fail "not a name (empty): $($a[1])" }
  for ($i = 2; $i -lt $a.Count; $i++) { if (-not (Test-OneLine $a[$i])) { Fail 'not an email (line break in it)' } }
  $ems = New-Object System.Collections.ArrayList
  for ($i = 2; $i -lt $a.Count; $i++) {
    foreach ($e in ($a[$i] -split ',')) {
      $x = $e.Trim(' ')
      if ($x -ne '') { [void]$ems.Add($x) }
    }
  }
  if ($ems.Count -eq 0) { Fail "no email given - $($script:TeamUsage)" }
  foreach ($e in $ems) {
    if ($e -cnotmatch '\A[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\z') { Fail "not an email: $e" }
  }
  $emsText = [string]::Join(', ', $ems.ToArray())
  $mainRoot = Get-MainRoot
  $f = Get-TeamFile
  if ($null -eq $f) { $f = "$mainRoot/.skillator/team.md" }
  Lock-Board "$mainRoot/TICKETS.md.lock"
  try {
    Set-BoardWas $f
    if (Test-Path -LiteralPath $f -PathType Leaf) {
      foreach ($r in (Get-TeamMembers $f)) { if ($r.h.ToLowerInvariant() -ceq $h) { Fail "$h is already in $f" } }
      $prev = [System.IO.File]::ReadAllBytes($f)
      # the file's own line ending (its first line's) is kept; LF or a new file stays LF (A137)
      $nl = "`n"
      $p10 = [Array]::IndexOf($prev, [byte]10)
      if ($p10 -gt 0 -and $prev[$p10 - 1] -eq 13) { $nl = "`r`n" }
      if ($prev.Length -gt 0 -and $prev[$prev.Length - 1] -ne 10) { $prev = [byte[]]($prev + $Utf8.GetBytes($nl)) }
    } else {
      [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($f))
      $nl = "`n"
      $prev = $Utf8.GetBytes("# Team`n`n")
    }
    $new = $Utf8.GetBytes("- ${h}: $emsText$nl  name: $name$nl")
    Write-TeamFile $f ([byte[]]($prev + $new))
    Commit-Board $f "board: team add $h"
  } finally {
    Unlock-Board
  }
  return @("- ${h}: $emsText", "  name: $name")
}

# remove: that member's line and its `name:` / `role:` lines go, every other byte stays.
# Open tickets (not [x], not [-]) still naming the handle in [owner:],
# [decide:] or [by:] are listed in a warning; the removal goes ahead.
function Do-TeamRemove([string[]]$a) {
  if ($a.Count -ne 1) { Fail $script:TeamUsage }
  $h = Get-TeamHandle $a[0] '\A@[A-Za-z0-9_.-]+\z' 'letters, digits, _ . -'
  $f = Get-TeamFile
  if ($null -eq $f) { Fail 'no .skillator/team.md - this repo has no people' }
  $mainRoot = Get-MainRoot
  Lock-Board "$mainRoot/TICKETS.md.lock"
  try {
    Set-BoardWas $f
    $known = $false
    foreach ($r in (Get-TeamMembers $f)) { if ($r.h -ceq $h) { $known = $true } }
    if (-not $known) { Fail "$h is not in $f" }
    if ($h -ieq (Get-Lead)) { Fail "$h is the lead - hand the lead over first (team lead @other), then remove" }
    $text = $Utf8.GetString([System.IO.File]::ReadAllBytes($f))
    $lines = $text.Split([char]10)
    $eol = $text.EndsWith("`n")
    $n = $lines.Count
    if ($eol) { $n-- }
    $kept = New-Object System.Collections.ArrayList
    $skip = $false
    for ($i = 0; $i -lt $n; $i++) {
      $raw = $lines[$i]
      $line = $raw
      if ($line.EndsWith("`r")) { $line = $line.Substring(0, $line.Length - 1) }
      $m = [regex]::Match($line, '^[ \t]*[-*][ \t]*(@[A-Za-z0-9_.-]+)[ \t]*:')
      if ($m.Success) {
        $skip = ($m.Groups[1].Value -ceq $h)
        if ($skip) { continue }
      } elseif ($skip -and $line -cmatch '^[ \t]+(name|role):') {
        continue
      } else {
        $skip = $false
      }
      [void]$kept.Add($raw)
    }
    $body = [string]::Join("`n", $kept.ToArray())
    if ($eol -and $kept.Count -gt 0) { $body += "`n" }
    Write-TeamFile $f ($Utf8.GetBytes($body))
    Commit-Board $f "board: team remove $h"
  } finally {
    Unlock-Board
  }
  $res = @("removed: $h")
  $b = "$mainRoot/TICKETS.md"
  if (-not (Test-Path -LiteralPath $b -PathType Leaf)) { return $res }
  $ids = New-Object System.Collections.ArrayList
  foreach ($bl in ([System.IO.File]::ReadAllText($b, $Utf8).Replace("`r", '').Split([char]10))) {
    $m = [regex]::Match($bl, '^[ \t]*- \[(.)\][ \t]+([A-Z]+[0-9]+[a-z]?)')
    if (-not $m.Success) { continue }
    if (@(' ', '~', 'c', 'v', '!', '?', '%', 'b', '^') -cnotcontains $m.Groups[1].Value) { continue }   # open: [ ] [~] [c] [!] [?] [%] [b] [^] (legacy [v] = [%])
    $hit = $false
    foreach ($tg in (Get-AreaTags $bl)) {   # B52: the tag area only
      if (@('owner', 'decide', 'tester', 'bench-tester', 'live-tester', 'by') -cnotcontains $tg.k) { continue }
      foreach ($x in ($tg.v -split ',')) { if ($x.Trim(" `t") -ceq $h) { $hit = $true } }
    }
    if ($hit) { [void]$ids.Add($m.Groups[2].Value) }
  }
  if ($ids.Count -gt 0) { $res += "warning: $h is still named on open tickets: $([string]::Join(', ', $ids.ToArray())) - reassign them" }
  return $res
}

# list: "@handle: a@x, b@y (Name)" per member, file order, the lead marked
# ` [lead]` and me ` (you)`; no team file = nothing.
function Do-TeamList([string[]]$a) {
  if ($a.Count -ne 0) { Fail $script:TeamUsage }
  $f = Get-TeamFile
  if ($null -eq $f) { return @() }
  $me = (Get-Me).me
  $lead = Get-Lead
  $acc = New-Object System.Collections.ArrayList
  foreach ($r in (Get-TeamMembers $f)) {
    $s = $r.h + ':'
    if ($r.e -ne '') { $s += ' ' + $r.e }
    if ($r.n -ne '') { $s += ' (' + $r.n + ')' }
    if ($r.h -ceq $lead) { $s += ' [lead]' }
    if ($r.h -ceq $me) { $s += ' (you)' }
    [void]$acc.Add($s)
  }
  return $acc.ToArray()
}

# F80: lead @handle sets the one `lead:` line under `# Team` (a member only;
# allowed when there is no lead, or me is the lead - a hand-over); lead - clears
# it (the lead only). Every other byte and the line endings stay.
function Do-TeamLead([string[]]$a) {
  if ($a.Count -ne 1) { Fail $script:TeamUsage }
  $h = '-'
  if ($a[0] -cne '-') { $h = Get-TeamHandle $a[0] '\A@[A-Za-z0-9_.-]+\z' 'letters, digits, _ . -' }
  $me = Get-Me
  $f = Get-TeamFile
  if ($null -eq $f) { Fail 'no .skillator/team.md - this repo has no people' }
  Lock-Board ((Get-MainRoot) + '/TICKETS.md.lock')
  try {
    Set-BoardWas $f
    if ($h -cne '-') {
      $known = $false
      foreach ($r in (Get-TeamMembers $f)) { if ($r.h -ceq $h) { $known = $true } }
      if (-not $known) { Fail "$h is not in $f" }
    }
    $lead = Get-Lead
    if ($lead -ne '') {
      if ($h -ceq $lead) { return "no change: $h is already the lead" }
      if (-not ($me.me -and $me.me -ieq $lead)) {
        $you = $me.me
        if (-not $you) { $you = $me.why }
        Fail "only the lead $lead may hand the lead over or clear it (you: $you)"
      }
    } elseif ($h -ceq '-') { return 'no change: no lead set' }
    $text = $Utf8.GetString([System.IO.File]::ReadAllBytes($f))
    $nl = "`n"
    $p10 = $text.IndexOf("`n")
    if ($p10 -gt 0 -and $text[$p10 - 1] -eq "`r") { $nl = "`r`n" }
    $cr = $nl.Substring(0, $nl.Length - 1)
    $lines = $text.Split([char]10)
    $eol = $text.EndsWith("`n")
    $n = $lines.Count
    if ($eol) { $n-- }
    $had = $false; $head = $false
    for ($i = 0; $i -lt $n; $i++) {
      $l = $lines[$i].TrimEnd("`r")
      if ($l -cmatch '^lead:') { $had = $true }
      if ($l -cmatch '^# Team[ \t]*$') { $head = $true }
    }
    $new = ''
    if ($h -cne '-') { $new = "lead: $h$cr" }
    if ($h -cne '-' -and -not $had -and -not $head) {
      $body = "# Team$nl${nl}lead: $h$nl$nl" + $text
    } else {
      # every lead: line goes and the first is replaced; none -> in under the # Team heading
      $kept = New-Object System.Collections.ArrayList
      $done = $false
      for ($i = 0; $i -lt $n; $i++) {
        $raw = $lines[$i]
        $l = $raw.TrimEnd("`r")
        if ($l -cmatch '^lead:') {
          if (-not $done -and $new -ne '') { [void]$kept.Add($new) }
          $done = $true
          continue
        }
        [void]$kept.Add($raw)
        if (-not $had -and -not $done -and $l -cmatch '^# Team[ \t]*$') {
          if ($new -ne '') { [void]$kept.Add($new) }
          $done = $true
        }
      }
      $body = [string]::Join("`n", $kept.ToArray())
      if ($eol -and $kept.Count -gt 0) { $body += "`n" }
    }
    Write-TeamFile $f ($Utf8.GetBytes($body))
    Commit-Board $f "board: team lead $h"
  } finally {
    Unlock-Board
  }
  if ($h -ceq '-') { return 'lead cleared' }
  return "lead: $h"
}

function Do-Team([string[]]$a) {
  if ($a.Count -lt 1) { Fail $script:TeamUsage }
  $sub = @()
  if ($a.Count -gt 1) { $sub = @($a[1..($a.Count - 1)]) }
  switch -CaseSensitive ($a[0]) {
    'add' { return (Do-TeamAdd $sub) }
    'remove' { return (Do-TeamRemove $sub) }
    'list' { return (Do-TeamList $sub) }
    'lead' { return (Do-TeamLead $sub) }
    default { Fail $script:TeamUsage }
  }
}

function Find-TicketNode {
  $top = [IO.Path]::GetFullPath((Get-Top)).TrimEnd('\') + '\'
  Get-Command node -CommandType Application -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source } |
    Where-Object { [IO.Path]::IsPathRooted($_) -and -not ([IO.Path]::GetFullPath($_).StartsWith($top, [StringComparison]::OrdinalIgnoreCase)) } |
    Select-Object -First 1
}

function Do-Intake([string[]]$a) {
  $node = Find-TicketNode
  if (-not $node) { Fail 'intake needs Node on PATH' }
  $root = Get-MainRoot
  $common = @(Git-Out rev-parse --path-format=absolute --git-common-dir)[0]
  $board = "$root/TICKETS.md"
  $allocator = "$PSScriptRoot/../../../practice/scripts/next-id.ps1"
  if ($script:BFresh) { $allocator = Join-Path (Split-Path -Parent $script:BFresh) 'next-id.ps1' }
  $git = (Get-Command git -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
  $shell = [System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
  $lock = $a[0] -cne 'spreadsheet'
  if ($lock) { Lock-Board "$board.lock" }
  try {
    if ($a[0] -ceq 'accept') { Assert-BoardFresh $root; $null = Get-BoardNow $board; $env:BOARD_LOCK_ME = "$PID ps1" }
    $ErrorActionPreference = 'Continue'
    $out = & $node "$PSScriptRoot/intake.mjs" $root $common $git $shell $allocator @a
    if ($LASTEXITCODE -ne 0) { Fail 'intake command failed' }
    if ($a[0] -ceq 'accept') { Commit-Board $board "board: intake $out" }
    return $out
  } finally {
    $env:BOARD_LOCK_ME = $null
    if ($lock) { Unlock-Board }
  }
}

# F217: a ticket back to pending (unblock, un-defer) is re-ranked by the priority rules -
# queue-jarvis `auto pending <ID>` beside the skills; F221: start runs `auto start <ID>`. Its lines
# (ASK ...) follow the row and a board it changed is committed. No node or no queue.mjs: skipped;
# a failure never fails the move. Same as ticket-meta.sh auto_priority.
function Invoke-AutoPriority([string]$mode, [string]$id) {
  $js = Join-Path $PSScriptRoot '../../queue-jarvis/scripts/queue.mjs'
  if ($script:SelftestNoAuto -or -not (Test-Path -LiteralPath $js -PathType Leaf)) { return }
  $node = Find-TicketNode
  if (-not $node) { return }
  $ErrorActionPreference = 'Continue'
  $out = @(& $node $js auto $mode $id)
  if ($LASTEXITCODE -ne 0) { [Console]::Error.WriteLine("ticket-meta: auto priority for $id failed (the move stands)"); return }
  $board = Join-Path (Get-MainRoot) 'TICKETS.md'
  Lock-Board "$board.lock"
  try { Commit-Board $board "board: auto priority $id" } finally { Unlock-Board }
  return $out
}

# F247: `hook install|uninstall|status` - the pre-commit step (priority-hook.sh) that ranks the
# rows a commit adds without a [priority:]. A marked block in <hooks>/pre-commit runs the copy
# <hooks>/skillator-priority-hook.sh; an existing pre-commit's own lines are never rewritten.
# Same as ticket-meta.sh cmd_hook.
function Do-Hook([string[]]$a) {
  if ($a.Count -ne 1 -or @('install', 'uninstall', 'status') -cnotcontains $a[0]) { Fail 'usage: hook install|uninstall|status' }
  $m1 = '# >>> skillator priority hook >>>'
  $m2 = '# <<< skillator priority hook <<<'
  $line = 'sh "$(git rev-parse --git-path hooks)/skillator-priority-hook.sh"'
  $blk = $m1 + "`n" + $line + ' || true' + "`n" + $m2
  $blkPost = $m1 + "`n" + $line + ' post || true' + "`n" + $m2
  $top = Get-Top
  $h = Git-Out -C $top rev-parse --git-path hooks
  if ($null -eq $h) { Fail 'cannot find the hooks dir' }
  $hd = [string](@($h)[0])
  if (-not [System.IO.Path]::IsPathRooted($hd)) { $hd = "$top/$hd" }
  $hp = "$hd/pre-commit"
  $hq = "$hd/post-commit"
  $hs = "$hd/skillator-priority-hook.sh"
  function Test-HasBlock([string]$f) {
    if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { return $false }
    return (@([System.IO.File]::ReadAllText($f, $Utf8) -split "`n") -ccontains $m1)
  }
  # appends the block, or - after a trailing exit/exec (husky style), where it would never run -
  # right after the shebang; a new file gets the shebang and the exec bit off Windows
  function Add-HookBlock([string]$f, [string]$b) {
    if (-not (Test-Path -LiteralPath $f -PathType Leaf)) {
      [System.IO.File]::WriteAllText($f, "#!/bin/sh`n$b`n", $Utf8)
      # not on Windows ($IsWindows is false under pwsh; unset in Windows PowerShell 5.1): executable bit
      if ($null -ne (Get-Variable -Name IsWindows -ValueOnly -ErrorAction SilentlyContinue) -and -not $IsWindows) {
        if (Get-Command chmod -ErrorAction SilentlyContinue) { & chmod +x $f }
      }
      return
    }
    $txt = [System.IO.File]::ReadAllText($f, $Utf8)
    $last = @(@($txt -split "`n") | Where-Object { $_.Trim() -ne '' } | Select-Object -Last 1)
    if ($last.Count -eq 1 -and $last[0] -cmatch '^(exit|exec)([ \t]|$)') {
      if ($txt.StartsWith('#!')) {
        $nl = $txt.IndexOf("`n")
        if ($nl -lt 0) { $new = $txt + "`n" + $b + "`n" } else { $new = $txt.Substring(0, $nl + 1) + $b + "`n" + $txt.Substring($nl + 1) }
      } else { $new = $b + "`n" + $txt }
    } else {
      if ($txt.Length -gt 0 -and -not $txt.EndsWith("`n")) { $txt += "`n" }
      $new = $txt + $b + "`n"
    }
    [System.IO.File]::WriteAllText($f, $new, $Utf8)
  }
  function Remove-HookBlock([string]$f) {
    if (-not (Test-HasBlock $f)) { return }
    $keep = New-Object System.Collections.ArrayList
    $skip = $false
    foreach ($l in @([System.IO.File]::ReadAllText($f, $Utf8) -split "`n")) {
      if ($l -ceq $m1) { $skip = $true; continue }
      if ($l -ceq $m2) { $skip = $false; continue }
      if (-not $skip) { [void]$keep.Add($l) }
    }
    $new = [string]::Join("`n", [string[]]$keep.ToArray())
    $real = @(@($new -split "`n") | Where-Object { $_.Trim() -ne '' -and -not $_.StartsWith('#!') })
    if ($real.Count -eq 0) { Remove-Item -LiteralPath $f -Force } else { [System.IO.File]::WriteAllText($f, $new, $Utf8) }
  }
  $has = Test-HasBlock $hp
  switch -CaseSensitive ($a[0]) {
    'status' {
      if ($has -and (Test-Path -LiteralPath $hs -PathType Leaf)) { return 'priority hook: installed' }
      return 'priority hook: not installed'
    }
    'install' {
      $src = Join-Path $PSScriptRoot 'priority-hook.sh'
      if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { Fail 'priority-hook.sh not found beside ticket-meta' }
      New-Item -ItemType Directory -Force -Path $hd | Out-Null
      [System.IO.File]::WriteAllBytes($hs, [System.IO.File]::ReadAllBytes($src))
      if (-not (Test-HasBlock $hq)) { Add-HookBlock $hq $blkPost }
      if ($has) { return 'priority hook: refreshed' }
      Add-HookBlock $hp $blk
      return 'priority hook: installed'
    }
    'uninstall' {
      Remove-HookBlock $hp
      Remove-HookBlock $hq
      Remove-Item -LiteralPath $hs -Force -ErrorAction SilentlyContinue
      return 'priority hook: not installed'
    }
  }
}

function Invoke-Cmd([string]$c, [string[]]$a) {
  # F216: flow needs no repo
  if ($c -ceq 'flow') { if ($a.Count -ne 0) { Fail 'usage: flow' }; return (Do-Flow) }
  # Resolved first: outside a repo every subcommand stops here.
  $null = Get-Top
  $script:Sub = $c
  switch -CaseSensitive ($c) {
    'apps' { return (Get-Apps) }
    'app-of' { return (Map-Paths $a) }
    'by' { if ($a.Count -ne 1) { Fail 'usage: by <ID>' }; return (Get-ByFrom (Get-Info (Get-NormId $a[0]))) }
    'apps-of' { if ($a.Count -ne 1) { Fail 'usage: apps-of <ID>' }; return (Get-AppsFrom (Get-Info (Get-NormId $a[0]))) }
    'assign' { return (Do-Assign $a) }
    'assign-app' { return (Do-AssignApp $a) }
    'assign-tester' { return (Do-AssignTester $a) }
    'assign-session' { return (Do-AssignSession $a) }
    'decide' { return (Do-Decide $a) }
    'decided' { return (Do-Decided $a) }
    'coded' { $row = Do-Coded $a; $null = Invoke-PeersPost @('coded', (Get-NormId $a[0])); return $row }
    'testing' { return (Do-Testing $a) }
    'tested' { return (Do-Tested $a) }
    'bench' { return (Do-Bench $a) }
    'live' { return (Do-Live $a) }
    'verify' { return (Do-Verify $a) }
    'done' { return (Do-Done $a) }
    'block' { return (Do-Block $a) }
    'defer' { return (Do-Defer $a) }
    'tag' { return (Do-Tag $a) }
    'src' { return (Do-Src $a) }
    'team' { return (Do-Team $a) }
    'intake' { return (Do-Intake $a) }
    'whoami' { return (Do-Whoami $a) }
    'iam' { return (Do-Iam $a) }
    'stamp' { return (Do-Stamp $a) }
    'session' { return (Do-Session $a) }
    'claim' { return (Do-Claim $a) }
    'pick' { return (Do-Pick $a) }
    'reconcile' { return (Do-Reconcile $a) }
    'status' { $row = Do-Status $a; if ($a[1] -ceq 'pending') { return (@($row) + @(Invoke-AutoPriority pending (Get-NormId $a[0]))) }; return $row }
    'unblock' { $row = Do-Unblock $a; return (@($row) + @(Invoke-AutoPriority pending (Get-NormId $a[0]))) }
    'start' { $script:ClaimedOnly = $false; $row = Do-Start $a; if (-not $script:ClaimedOnly) { $row = @($row) + @(Invoke-AutoPriority start (Get-NormId $a[0])) }; $null = Invoke-PeersPost @('start', (Get-NormId $a[0])); return $row }   # F238: a claim of a [~] row is no start
    'handoff' { return (Do-Handoff $a) }
    'takeover' { $row = Do-Takeover $a; $null = Invoke-PeersPost @('takeover', (Get-NormId $a[0]), '--from', $a[2]); return $row }   # F276: each then posts to the peer bus
    'progress' { return (Do-Progress $a) }
    'holder' { return (Do-Holder $a) }
    'migrate-verified' { return (Do-MigrateVerified $a) }
    'hook' { return (Do-Hook $a) }
    default { Fail "unknown subcommand: $c" }
  }
}

# F66: the opt-in Teams status post (teams-uhura), after an edit that worked. On when
# TEAMS_STATUS_POSTS=on, or - that unset - "statusPosts": true in the per-user config
# (~/.skillator/teams.json, SKILLATOR_TEAMS_CONFIG overrides). Off by default. A post
# that fails is one line on stderr; the edit stands and the exit stays 0. Same as
# ticket-meta.sh teams_post.
function Invoke-TeamsPost([string]$c, [string[]]$a) {
  try {
    $on = $env:TEAMS_STATUS_POSTS
    if ([string]::IsNullOrEmpty($on)) {
      $cfg = $env:SKILLATOR_TEAMS_CONFIG
      if ([string]::IsNullOrEmpty($cfg)) { $cfg = Join-Path $HOME '.skillator/teams.json' }
      if (-not (Test-Path -LiteralPath $cfg -PathType Leaf)) { return }
      if ([System.IO.File]::ReadAllText($cfg) -notmatch '"statusPosts"\s*:\s*true') { return }
    } elseif ($on -cne 'on') { return }
    $js = Join-Path $PSScriptRoot '../../teams-uhura/scripts/team.mjs'
    if (-not (Test-Path -LiteralPath $js -PathType Leaf)) { return }
    # A151: the first node on PATH outside the repo - a '.' entry, or one inside the repo
    # (a node_modules/.bin), could start a node the repo supplies.
    $node = Find-TicketNode
    if (-not $node) { return }
    $prev = $env:TEAMS_STATUS_POSTS
    $env:TEAMS_STATUS_POSTS = 'on'
    $prevWas = $env:TICKET_WAS
    $env:TICKET_WAS = $script:WasMark
    $ErrorActionPreference = 'Continue'
    $e = & $node $js post-status $c @a 2>&1 | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }
    $code = $LASTEXITCODE
    $env:TEAMS_STATUS_POSTS = $prev
    $env:TICKET_WAS = $prevWas
    if ($code -ne 0) {
      $why = (($e -join ' ') -replace '[\r\n]+', ' ') -replace '^team: ', ''
      [Console]::Error.WriteLine("ticket-meta: teams status post failed (the edit stands): $why")
    }
  } catch {
    [Console]::Error.WriteLine("ticket-meta: teams status post failed (the edit stands): $($_.Exception.Message)")
  }
}

# F276: the peer bus (peers-uhura) hears start / takeover / coded - best-effort, after the
# board write: off (SKILLATOR_PEERS=off), no peers.mjs or no node: nothing. A failed post is
# one stderr line; the edit, stdout and exit code stand. Same as ticket-meta.sh peers_post.
function Invoke-PeersPost([string[]]$a) {
  try {
    if ($env:SKILLATOR_PEERS -ceq 'off') { return }
    $js = Join-Path $PSScriptRoot '../../peers-uhura/scripts/peers.mjs'
    if (-not (Test-Path -LiteralPath $js -PathType Leaf)) { return }
    $node = Find-TicketNode
    if (-not $node) { return }
    $ErrorActionPreference = 'Continue'
    $e = & $node $js post @a 2>&1 | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }
    if ($LASTEXITCODE -ne 0) {
      $why = ((($e -join ' ') -replace '[\r\n]+', ' ') -replace '^peers: ', '').TrimEnd()
      [Console]::Error.WriteLine("ticket-meta: peer post failed (the edit stands): $why")
    }
  } catch {
    [Console]::Error.WriteLine("ticket-meta: peer post failed (the edit stands): $($_.Exception.Message)")
  }
}

function Invoke-Selftest {
  # Native calls below (git, sh) write stderr on purpose; under 'Stop' PS 5.1
  # would turn that into a throw. A Fail is a throw either way.
  $ErrorActionPreference = 'Continue'
  $T = Join-Path ([System.IO.Path]::GetTempPath()) ("ticketmeta-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path "$T/hooks" | Out-Null
  $script:fail = 0
  # F221: auto start/pending would rank every fixture row P3 default; only the F217/F221 checks run it
  $script:SelftestNoAuto = $true
  $dash = [string][char]0x2014
  $here = Get-Location
  # F80: who "me" is comes from git's user.email - never this machine's global one
  $savedMe = @($env:GIT_CONFIG_GLOBAL, $env:SKILLATOR_ME, $env:EMAIL, $env:SKILLATOR_SESSION, $env:CLAUDE_CODE_SESSION_ID, $env:SKILLATOR_MODE)
  # F82: board writes commit; EMAIL is git's last fallback, so user.email (whoami) stays unset
  [System.IO.File]::WriteAllText("$T/gitconfig", "[user]`n`tname = t`n[safe]`n`tdirectory = *`n")
  $env:EMAIL = 'board@selftest.invalid'
  $env:GIT_CONFIG_GLOBAL = "$T/gitconfig"
  Remove-Item Env:\SKILLATOR_ME -ErrorAction SilentlyContinue
  Remove-Item Env:\SKILLATOR_SESSION -ErrorAction SilentlyContinue
  Remove-Item Env:\SKILLATOR_MODE -ErrorAction SilentlyContinue
  Remove-Item Env:\CLAUDE_CODE_SESSION_ID -ErrorAction SilentlyContinue
  # F276: no peer posts unless a check turns them on - never onto this machine's real bus
  $savedPeers = $env:SKILLATOR_PEERS; $env:SKILLATOR_PEERS = 'off'
  # A292: a claim of a check never starts a keepalive for the real session
  $savedKa = $env:SKILLATOR_PEERS_KEEPALIVE; $env:SKILLATOR_PEERS_KEEPALIVE = 'off'
  function Eq([string]$name, $got, [string]$want) {
    $g = [string]::Join(' ', @($got))
    if ($g -cne $want) { Write-Output "FAIL: ${name}: expected [$want] got [$g]"; $script:fail = 1 }
  }
  function Run([string]$c) {
    try { return (Invoke-Cmd $c @($args)) } catch { Write-Host "ERR ${c}: $($_.Exception.Message)"; return @() }
  }
  function ErrOf([string]$c) {
    try { Invoke-Cmd $c @($args) | Out-Null; return '' } catch { return $_.Exception.Message }
  }
  function Refused([string]$c) {
    try { Invoke-Cmd $c @($args) | Out-Null; return $false } catch { return $true }
  }
  function W([string]$path, [string]$text) {
    $dir = Split-Path -Parent $path
    if ($dir -ne '' -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    [System.IO.File]::WriteAllText($path, $text, $Utf8)
  }
  function Commit([string]$em, [string]$msg) {
    foreach ($p in $args) {
      $full = Join-Path (Get-Location).Path $p
      $old = ''
      if (Test-Path -LiteralPath $full) { $old = [System.IO.File]::ReadAllText($full, $Utf8) }
      W $full ($old + $msg + "`n")
    }
    & git add -A 2>$null | Out-Null
    & git -c user.name=t -c "user.email=$em" -c commit.gpgsign=false -c "core.hooksPath=$T/hooks" commit -q -m $msg 2>$null | Out-Null
  }
  function Init-Repo([string]$dir) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Set-Location -LiteralPath $dir
    & git init -q . 2>$null | Out-Null
    & git config core.autocrlf false
  }
  try {
    # F116: isolated guarded waiting-state recovery.
    Init-Repo "$T/f116"
    W "$T/f116/.skillator/team.md" "- @asha: asha@x.com`n"
    $snapshot = "[>] F91 $dash Later [owner: @asha] (testing: owner check) (deferred: after release) (@cc-old:asha:run)"
    W "$T/f116/TICKETS.md" "- $snapshot`n"
    $env:SKILLATOR_ME = '@asha'
    Eq 'F116 pending preserves claim' (Run status F91 pending $snapshot) "- [ ] F91 $dash Later [owner: @asha] (testing: owner check) (@cc-old:asha:run)"
    Remove-Item Env:\SKILLATOR_ME -ErrorAction SilentlyContinue

    $snapshot = "[!] F92 $dash Wait (user note) (blocked: F3) (deferred: old) Plan: S12"
    W "$T/f116/TICKETS.md" "- $snapshot`n"
    Eq 'F116 clears all reserved waits' (Run status F92 pending $snapshot) "- [ ] F92 $dash Wait (user note) Plan: S12"
    $snapshot = "[ ] F92 $dash Wait (outer (blocked: nested))  "
    W "$T/f116/TICKETS.md" "- $snapshot`n"
    Eq 'F116 guarded reason and nested prose' (Run status F92 blocked $snapshot 'new reason') "- [!] F92 $dash Wait (outer (blocked: nested)) (blocked: new reason)  "
    $beforeStatus = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$T/f116/TICKETS.md"))
    Eq 'F116 stale refused' (Refused status F92 pending $snapshot) 'True'
    Eq 'F116 refusal preserves bytes' ([Convert]::ToBase64String([IO.File]::ReadAllBytes("$T/f116/TICKETS.md"))) $beforeStatus
    $snapshot = "[!] F92 $dash Wait (outer (blocked: nested)) (blocked: new reason)  "
    Run status F92 blocked $snapshot 'new reason' | Out-Null
    Eq 'F116 noop preserves bytes' ([Convert]::ToBase64String([IO.File]::ReadAllBytes("$T/f116/TICKETS.md"))) $beforeStatus

    $composed = "[!] F93 - caf$([char]0x00e9) (blocked: wait)"
    $decomposed = "[!] F93 - cafe$([char]0x0301) (blocked: wait)"
    W "$T/f116/TICKETS.md" "- $decomposed`n"
    Eq 'F116 ordinal Unicode snapshot refuses normalization' (Refused status F93 pending $composed) 'True'
    Eq 'F116 Unicode refusal preserves bytes' ([Convert]::ToBase64String([IO.File]::ReadAllBytes("$T/f116/TICKETS.md"))) ([Convert]::ToBase64String($Utf8.GetBytes("- $decomposed`n")))

    # F217: unblock and un-defer run queue-jarvis `auto pending <ID>` (a stub node on PATH,
    # outside the repo) and pass its lines through after the row; fail moves never call it;
    # no queue.mjs: unchanged.
    $script:SelftestNoAuto = $false
    Init-Repo "$T/f217"
    W "$T/f217q/node.cmd" "@>>`"$T\f217\calls`" echo %*`r`n@echo ASK %4 P4 -^> P1 rule 1`r`n"
    W "$T/f217/TICKETS.md" "- [!] F1 $dash One [priority: P4] (blocked: F9)`n- [>] F2 $dash Two (deferred: q4)`n- [c] F3 $dash Three [priority: P4]`n- [%] F4 $dash Four [priority: P4]`n- [!] F5 $dash Five`n"
    $sp = $env:Path
    $env:Path = "$((Resolve-Path -LiteralPath "$T/f217q").Path);$sp"
    try {
      Eq 'F217 unblock passes ASK through' (Run unblock F1) "- [ ] F1 $dash One [priority: P4] ASK F1 P4 -> P1 rule 1"
      Eq 'F217 un-defer passes ASK through' (Run status F2 pending "[>] F2 $dash Two (deferred: q4)") "- [ ] F2 $dash Two ASK F2 P4 -> P1 rule 1"
      Run verify F3 fail red | Out-Null; Run tested F4 fail | Out-Null
      $calls = @([IO.File]::ReadAllLines("$T/f217/calls") | ForEach-Object { ($_ -replace '\S*queue\.mjs', 'queue.mjs').Trim() })
      Eq 'F217 auto runs on unblock and un-defer only' $calls 'queue.mjs auto pending F1 queue.mjs auto pending F2'
      W "$T/f217-solo/ticket-meta.ps1" ([IO.File]::ReadAllText($PSCommandPath, $Utf8))
      $oe = [Console]::OutputEncoding; [Console]::OutputEncoding = $Utf8
      try { $solo = @(& powershell -NoProfile -ExecutionPolicy Bypass -File "$T/f217-solo/ticket-meta.ps1" unblock F5 2>$null) } finally { [Console]::OutputEncoding = $oe }
      Eq 'F217 no queue.mjs: the row alone' $solo "- [ ] F5 $dash Five"
      # F221: start runs queue-jarvis `auto start <ID>` after the move
      W "$T/f217/calls" ''
      W "$T/f217/TICKETS.md" ([IO.File]::ReadAllText("$T/f217/TICKETS.md", $Utf8) + "- [ ] F6 $dash Six`n")
      Eq 'F221 start passes auto lines through' (Run start F6) "- [~] F6 $dash Six ASK F6 P4 -> P1 rule 1"
      $calls = @([IO.File]::ReadAllLines("$T/f217/calls") | ForEach-Object { ($_ -replace '\S*queue\.mjs', 'queue.mjs').Trim() })
      Eq 'F221 start runs auto start' $calls 'queue.mjs auto start F6'
    } finally { $env:Path = $sp }
    # F221: the real queue.mjs - unranked gets P3 default, hand-set untouched, a matching rule wins
    if (Find-TicketNode) {
      Init-Repo "$T/f221"
      W "$T/f221/TICKETS.md" "- [ ] F1 $dash Loose [app: a]`n- [ ] F2 $dash Hand [app: a] [priority: P4]`n- [ ] F3 $dash Ruled [app: b]`n"
      Eq 'F221 start, unranked: P3 default' (Run start F1) "- [~] F1 $dash Loose [app: a] PRIORITY F1 unranked -> P3 rule default"
      Eq 'F221 default written' ([IO.File]::ReadAllText("$T/f221/TICKETS.md", $Utf8).Contains("F1 $dash Loose [app: a] [priority: P3] [priority-rule: default]")) 'True'
      Eq 'F221 start, hand-set: untouched' (Run start F2) "- [~] F2 $dash Hand [app: a] [priority: P4]"
      W "$T/f221/.skillator/priority-rules.md" "- P2: app=b`n"
      Eq 'F221 start, a rule matches: the rule' (Run start F3) "- [~] F3 $dash Ruled [app: b] PRIORITY F3 unranked -> P2 rule 1"
    }
    $script:SelftestNoAuto = $true

    # --- monorepo fixture
    $M = "$T/mono"
    Init-Repo $M
    W "$M/package.json" "{`n  `"name`": `"mono`",`n  `"workspaces`": [`"apps/*`", `"packages/*`", `"tools/cli`"]`n}`n"
    W "$M/pnpm-workspace.yaml" "packages:`n  - 'libs/*'`n  - '!libs/skip'`n"
    W "$M/.skillator/team.md" "# Team`n`n- @vidul: vidul@ikran.in, V2@X.com`n- @asha: asha@x.com`n"
    W "$M/TICKETS.md" ("# TICKETS`n`n## Bugs`n`n- [ ] B2 $dash Button misaligned (@cc-aaaaaa)`n`n## Features`n`n" +
      "- [~] F1 $dash Dark mode (@cc-bbbbbb)`n- [ ] F12 $dash Bulk delete`n- [ ] F3 $dash Hand tagged [app: web] (@cc-cccccc)`n")
    foreach ($dd in @('apps/web', 'apps/api', 'packages/ui', 'tools/cli', 'libs/core', 'src')) { W "$M/$dd/f.txt" "x`n" }
    Commit 'vidul@ikran.in' 'init' 'README.md'
    Commit 'vidul@ikran.in' 'F1: dark mode in web' 'apps/web/index.js'
    Commit 'asha@x.com' 'F12: bulk delete in api' 'apps/api/server.js'
    Commit 'ghost@x.com' 'B2 fix button' 'packages/ui/button.js'
    Commit 'v2@x.com' 'fix F1 theme tokens' 'packages/ui/theme.js'
    Commit 'asha@x.com' 'F12a: core helper' 'libs/core/h.js'
    $before = [System.IO.File]::ReadAllBytes("$M/TICKETS.md")
    $top = Get-Top

    Eq 'apps' (Run apps) 'api cli core ui web'
    Eq 'app-of' (Run app-of 'apps/web/index.js' './packages/ui/x.js' 'README.md' "$top/libs/core/h.js" 'apps\web') 'web ui core'
    Eq 'by F1' (Run by F1) '@vidul'
    Eq 'by F12 (not F12a)' (Run by F12) '@asha'
    Eq 'by B2 unknown email' (Run by B2) 'ghost@x.com'
    Eq 'apps-of F1' (Run apps-of F1) 'ui web'
    Eq 'apps-of F12' (Run apps-of F12) 'api'
    Eq 'apps-of F3 none' (Run apps-of F3) ''

    # F136: explicit app assignment
    Eq 'assign-app explicit' (Run assign-app F12 web, api) "- [ ] F12 $dash Bulk delete [app: web, api]"
    $o = [string]::Join(' ', @(Run assign-app F12 web, api))
    if ($o -notmatch 'no change') { Write-Output "FAIL: same assign-app did not say no change: [$o]"; $script:fail = 1 }
    $before = [System.IO.File]::ReadAllBytes("$M/TICKETS.md")

    if (-not (Refused assign F1 '@nobody')) { Write-Output 'FAIL: assign accepted an unknown handle'; $script:fail = 1 }
    $now = [System.IO.File]::ReadAllBytes("$M/TICKETS.md")
    if ([Convert]::ToBase64String($now) -ne [Convert]::ToBase64String($before)) { Write-Output 'FAIL: refused assign changed the board'; $script:fail = 1 }
    Eq 'assign F12' (Run assign F12 '@asha') "- [ ] F12 $dash Bulk delete [app: web, api] [owner: @asha]"
    Eq 'F82: board write committed' (& git log -1 --format=%s) 'board: assign F12'
    Eq 'F82: board left clean' (& git status --porcelain -- TICKETS.md) ''
    # F216 Q2: an assignment keeps the box - a [~] ticket stays [~], no "was in progress" warning
    Eq 'assign F1' (Run assign F1 'asha') "- [~] F1 $dash Dark mode [owner: @asha] (@cc-bbbbbb)"
    & git config user.email asha@x.com   # F80: only the owner (or the lead) reassigns
    Eq 'reassign F1' (Run assign F1 '@vidul') "- [~] F1 $dash Dark mode [owner: @vidul] (@cc-bbbbbb)"
    Eq 'tag F1' (Run tag F1) "- [~] F1 $dash Dark mode [app: ui, web] [owner: @vidul] [by: @vidul] (@cc-bbbbbb)"
    Eq 'tag B2' (Run tag B2) "- [ ] B2 $dash Button misaligned [app: ui] [by: ghost@x.com] (@cc-aaaaaa)"
    Eq 'tag F3 keeps hand app' (Run tag F3) "- [ ] F3 $dash Hand tagged [app: web] (@cc-cccccc)"
    if (-not (Refused tag F9)) { Write-Output 'FAIL: tag accepted a missing ticket'; $script:fail = 1 }
    $want = "# TICKETS`n`n## Bugs`n`n- [ ] B2 $dash Button misaligned [app: ui] [by: ghost@x.com] (@cc-aaaaaa)`n`n## Features`n`n" +
      "- [~] F1 $dash Dark mode [app: ui, web] [owner: @vidul] [by: @vidul] (@cc-bbbbbb)`n- [ ] F12 $dash Bulk delete [app: web, api] [owner: @asha]`n" +
      "- [ ] F3 $dash Hand tagged [app: web] (@cc-cccccc)`n"
    $got = [System.IO.File]::ReadAllBytes("$M/TICKETS.md")
    if ([Convert]::ToBase64String($got) -ne [Convert]::ToBase64String($Utf8.GetBytes($want))) {
      Write-Output 'FAIL: board bytes differ beyond the edited tags'; $script:fail = 1
    }

    # --- edge fixture (review of F43): object-shaped workspaces, hand-written
    # tags, loose line shapes, Plan pointers, the board lock, hostile arguments
    $E = "$T/edge"
    Init-Repo $E
    foreach ($dd in @('apps/web', 'tools/cli', 'tools/other')) { W "$E/$dd/f.txt" "x`n" }
    W "$E/package.json" "{`n  `"name`": `"edge`",`n  `"workspaces`": {`n    `"nohoist`": [`"tools/*`"],`n    `"packages`": [`"apps/*`", `"tools/cli`"]`n  }`n}`n"
    W "$E/.skillator/team.md" "- @vidul: vidul@ikran.in`n- @asha: asha@x.com`n"
    $edge0 = "# TICKETS`n`n- [ ] F4 $dash Hand owner [owner:@vidul] (@cc-111111)`n- [ ]  F7$dash Spacing`n- [ ] F8 - Hyphen`n" +
      "  - [ ] F8a $dash Sub part`n- [x] F5 $dash Shipped Plan: S3 (@cc-222222)`n- [x] F6 $dash Done right, RED/GREEN 3/3 (@cc-333333)`n"
    W "$E/TICKETS.md" $edge0
    Commit 'vidul@ikran.in' 'init' 'README.md'
    Commit 'vidul@ikran.in' 'F5: web' 'apps/web/a.js'
    Commit 'vidul@ikran.in' 'F6: web' 'apps/web/b.js'
    $board = "$E/TICKETS.md"
    $same = { param($want) [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($board)) -ceq [Convert]::ToBase64String($Utf8.GetBytes($want)) }
    # 10: an object "workspaces" takes its "packages", never "nohoist"
    Eq 'object workspaces' (Run apps) 'cli web'
    # 1: a board lock held by someone else is waited on, then refused; never broken
    W "$board.lock" "99999 sh MINGW`n"
    $env:TICKET_META_LOCK_WAIT = '1'
    $msg = ErrOf assign F4 '@vidul'
    Remove-Item Env:\TICKET_META_LOCK_WAIT
    if ($msg -notmatch 'locked') { Write-Output "FAIL: lock refusal does not say locked: [$msg]"; $script:fail = 1 }
    if (-not (& $same $edge0)) { Write-Output 'FAIL: board changed under a held lock'; $script:fail = 1 }
    Eq 'foreign lock kept' ([System.IO.File]::ReadAllText("$board.lock")) "99999 sh MINGW`n"
    Remove-Item -LiteralPath "$board.lock" -Force
    # 2: a line break in an argument is refused whole, never half-used
    if (-not (Refused assign F4 "@vidul`n@evil")) { Write-Output 'FAIL: assign took a multi-line handle'; $script:fail = 1 }
    if (-not (Refused by "F5`nzz")) { Write-Output 'FAIL: by took a multi-line id'; $script:fail = 1 }
    if (-not (Refused assign "F4`nF5" '@vidul')) { Write-Output 'FAIL: assign took a multi-line id'; $script:fail = 1 }
    if (-not (Refused by "F5`n")) { Write-Output 'FAIL: by took an id ending in a line break'; $script:fail = 1 }
    if (-not (Refused assign F4 "@vidul`n")) { Write-Output 'FAIL: assign took a handle ending in a line break'; $script:fail = 1 }
    if (-not (& $same $edge0)) { Write-Output 'FAIL: a refused argument changed the board'; $script:fail = 1 }
    # 3: a hand-written [owner:@x] is replaced, not duplicated (by its owner, F80)
    & git config user.email vidul@ikran.in
    Eq 'hand tag replaced' (Run assign F4 '@asha') "- [ ] F4 $dash Hand owner [owner: @asha] (@cc-111111)"
    if (Test-Path -LiteralPath "$board.lock") { Write-Output 'FAIL: our board lock was left behind'; $script:fail = 1 }
    # 9: loose spacing, a hyphen, a sub-part, a lower-case id
    Eq 'loose line' (Run assign f7 '@vidul') "- [ ]  F7$dash Spacing [owner: @vidul]"
    Eq 'hyphen line' (Run assign F8 '@vidul') '- [ ] F8 - Hyphen [owner: @vidul]'
    Eq 'sub-part line' (Run assign F8a '@vidul') "  - [ ] F8a $dash Sub part [owner: @vidul]"
    # 5: tags go before a bare Plan pointer, so check-tickets still catches it
    Eq 'tag before Plan' (Run tag F5) "- [x] F5 $dash Shipped [app: web] [by: @vidul] Plan: S3 (@cc-222222)"
    # 8: tag reads history once - one git log, no per-commit diff-tree
    $script:GitCalls.Clear()
    Eq 'tag F6' (Run tag F6) "- [x] F6 $dash Done right, RED/GREEN 3/3 [app: web] [by: @vidul] (@cc-333333)"
    Eq 'git log calls in tag' @($script:GitCalls | Where-Object { $_ -match '(^| )log( |$)' }).Count '1'
    Eq 'diff-tree calls in tag' @($script:GitCalls | Where-Object { $_ -match 'diff-tree' }).Count '0'
    $ct = Join-Path $PSScriptRoot '../../../practice/scripts/check-tickets.sh'
    $sh = Get-Command sh -ErrorAction SilentlyContinue
    if ((Test-Path -LiteralPath $ct) -and $null -ne $sh) {
      & sh $ct $board 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) { Write-Output 'FAIL: check-tickets passed a tagged bare Plan line'; $script:fail = 1 }
      $noplan = "$T/noplan.md"
      W $noplan ((([System.IO.File]::ReadAllText($board, $Utf8) -split "`n") | Where-Object { $_ -notmatch ' F5 ' }) -join "`n")
      & sh $ct $noplan 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0) { Write-Output 'FAIL: check-tickets failed a tagged board'; $script:fail = 1 }
    } else {
      [Console]::Error.WriteLine('skip: check-tickets.sh or sh not available')
    }
    # 7: outside any repo every subcommand stops, it never scans /apps
    New-Item -ItemType Directory -Force -Path "$T/nogit" | Out-Null
    Set-Location -LiteralPath "$T/nogit"
    $env:GIT_CEILING_DIRECTORIES = $T
    $msg = ErrOf apps
    Remove-Item Env:\GIT_CEILING_DIRECTORIES
    if ($msg -notmatch 'not inside a git repo') { Write-Output "FAIL: no 'not inside a git repo' outside one: [$msg]"; $script:fail = 1 }
    # 4: a repo with no commits answers empty, without throwing
    Init-Repo "$T/empty"
    W "$T/empty/.skillator/team.md" "- @vidul: vidul@ikran.in`n"
    W "$T/empty/TICKETS.md" "- [ ] F1 $dash New`n"
    $msg = ErrOf by F1
    if ($msg -ne '') { Write-Output "FAIL: by threw in a repo with no commits: [$msg]"; $script:fail = 1 }
    Eq 'empty repo tag' (Run tag F1) "- [ ] F1 $dash New"

    # --- F45: assigning; a decision assignment is the [?] state. F216: decide only from [ ] / [~]
    # (on [?] it changes the decider); Q2: assign keeps the box, only [-] reopens to [ ] (O6)
    $A = "$T/f45"
    Init-Repo $A
    W "$A/.skillator/team.md" "- @vidul: vidul@ikran.in`n- @asha: asha@x.com`n"
    W "$A/TICKETS.md" ("# TICKETS`n`n- [?] F20 $dash Done thing [decide: @asha] (@cc-1)`n- [>] F21 $dash Later thing (deferred: q4) (@cc-2)`n" +
      "- [ ] F22 $dash Open thing`n- [-] F23 $dash Dropped thing`n- [?] F24 $dash Waiting [decide: @asha]`n" +
      "- [ ] F25 $dash Both [app: web] [by: @vidul]`n- [x] F26 $dash Shipped (@cc-3)`n- [-] F27 $dash Kept [owner: @asha]`n" +
      "- [ ] F28 $dash Decided before [decide: @asha]`n- [?] F29 $dash Owner waiting [owner: @vidul]`n" +
      "- [~] F31 $dash Working (@cc-bbbbbb)`n- [~] F32 $dash Busy (a note) (@cc-cccccc)`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    $board = "$A/TICKETS.md"
    $e = ErrOf decide F26 '@asha'
    if (-not $e.Contains('F26 is [x] done - decide is allowed from: [ ] pending, [~] in progress, [?] decide')) { Write-Output "FAIL: F216: decide from [x]: [$e]"; $script:fail = 1 }
    $e = ErrOf decide F21 'asha'
    if (-not $e.Contains('F21 is [>] deferred - decide is allowed from: [ ] pending, [~] in progress, [?] decide')) { Write-Output "FAIL: F216: decide from [>]: [$e]"; $script:fail = 1 }
    Eq 'decide from [ ]' (Run decide F22 '@vidul') "- [?] F22 $dash Open thing [decide: @vidul]"
    Eq 'assign from [?] keeps [?]' (Run assign F20 '@vidul') "- [?] F20 $dash Done thing [decide: @asha] [owner: @vidul] (@cc-1)"
    Eq 'assign from [-]' (Run assign F23 '@vidul') "- [ ] F23 $dash Dropped thing [owner: @vidul]"
    # O6: a done [x] is not reopened by assign (a failure after done is a new ticket with [src: F26])
    $e = ErrOf assign F26 '@asha'
    if (-not $e.Contains('F26 is [x] done - assign is allowed from: [ ] pending, [~] in progress, [c] coded, [%] dev testing, [b] bench testing, [^] live testing, [!] blocked, [?] decide, [>] deferred, [-] cancelled')) { Write-Output "FAIL: O6: assign from [x]: [$e]"; $script:fail = 1 }
    Eq 'decided' (Run decided F24) "- [ ] F24 $dash Waiting"
    # the same handle with the box not yet the target still moves the box
    $env:SKILLATOR_ME = '@asha'; try { Eq 'same owner from [-]' (Run assign F27 '@asha') "- [ ] F27 $dash Kept [owner: @asha]" } finally { $env:SKILLATOR_ME = $null }   # by its owner, F80 review
    Eq 'same decider from [ ]' (Run decide F28 '@asha') "- [?] F28 $dash Decided before [decide: @asha]"
    # Q2: on [?] the box is already where assign keeps it - the same owner is no change
    $env:SKILLATOR_ME = '@vidul'; try { Eq 'same owner on [?]' (Run assign F29 '@vidul') "- [?] F29 $dash Owner waiting [owner: @vidul] no change: F29 already has [owner: @vidul]" } finally { $env:SKILLATOR_ME = $null }
    $f45a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    if (-not (Refused decided F23)) { Write-Output 'FAIL: decided flipped a ticket that is not [?]'; $script:fail = 1 }
    if (-not (Refused decided "F22`nF23")) { Write-Output 'FAIL: decided took a multi-line id'; $script:fail = 1 }
    if (-not (Refused decide F23 "@asha`n")) { Write-Output 'FAIL: decide took a handle ending in a line break'; $script:fail = 1 }
    if (-not (Refused decide F23 '@nobody')) { Write-Output 'FAIL: decide took an unknown handle'; $script:fail = 1 }
    if (-not (& $same $f45a)) { Write-Output 'FAIL: a refused decide/decided changed the board'; $script:fail = 1 }
    # same handle, same kind, box already the target: nothing changes - and it says so
    $o = [string]::Join(' ', @(Run assign F27 '@asha'))
    if ($o -notmatch 'no change') { Write-Output "FAIL: same-handle assign did not say no change: [$o]"; $script:fail = 1 }
    $o = [string]::Join(' ', @(Run decide F28 '@asha'))
    if ($o -notmatch 'no change') { Write-Output "FAIL: same-handle decide did not say no change: [$o]"; $script:fail = 1 }
    if (-not (& $same $f45a)) { Write-Output 'FAIL: a same-handle assignment changed the board'; $script:fail = 1 }
    # tag order: app, decide, owner, by
    Eq 'decide between tags' (Run decide F25 '@asha') "- [?] F25 $dash Both [app: web] [decide: @asha] [by: @vidul]"
    Eq 'owner after decide' (Run assign F25 '@vidul') "- [?] F25 $dash Both [app: web] [decide: @asha] [owner: @vidul] [by: @vidul]"
    # Q2: assign on [~] keeps [~] and the session tag, and warns nobody - the ticket did not move
    Eq 'assign on [~] keeps [~]' (Run assign F31 '@asha') "- [~] F31 $dash Working [owner: @asha] (@cc-bbbbbb)"
    # leaving [~] keeps that session's tag and says whose it was; other (..) stay. F216: decide from [~] records it
    $o = @(Run decide F32 '@vidul')
    Eq 'decide from [~]' $o[0] "- [?] F32 $dash Busy [decide: @vidul] [decide-from: ~] (a note) (@cc-cccccc)"
    if (([string]::Join(' ', $o)) -notmatch 'F32 was in progress under @cc-cccccc') { Write-Output "FAIL: no warning naming the [~] session: [$o]"; $script:fail = 1 }
    # A143: the session tag and the owner are different facts - both stay
    if (([string]::Join(' ', $o)) -match 'no longer the owner') { Write-Output "FAIL: warning still says the session lost the ticket: [$o]"; $script:fail = 1 }
    if (-not ($o[0].EndsWith('(@cc-cccccc)'))) { Write-Output "FAIL: decide dropped the [~] session tag: [$($o[0])]"; $script:fail = 1 }
    $want45 = "# TICKETS`n`n- [?] F20 $dash Done thing [decide: @asha] [owner: @vidul] (@cc-1)`n- [>] F21 $dash Later thing (deferred: q4) (@cc-2)`n" +
      "- [?] F22 $dash Open thing [decide: @vidul]`n- [ ] F23 $dash Dropped thing [owner: @vidul]`n- [ ] F24 $dash Waiting`n" +
      "- [?] F25 $dash Both [app: web] [decide: @asha] [owner: @vidul] [by: @vidul]`n- [x] F26 $dash Shipped (@cc-3)`n- [ ] F27 $dash Kept [owner: @asha]`n" +
      "- [?] F28 $dash Decided before [decide: @asha]`n- [?] F29 $dash Owner waiting [owner: @vidul]`n" +
      "- [~] F31 $dash Working [owner: @asha] (@cc-bbbbbb)`n- [?] F32 $dash Busy [decide: @vidul] [decide-from: ~] (a note) (@cc-cccccc)`n"
    if (-not (& $same $want45)) { Write-Output 'FAIL: F45 board bytes'; $script:fail = 1 }

    # --- F62: [%] dev testing - waiting on a test; pass -> [x], fail -> [~]. F218: testing replaces the
    # note on [%] (a legacy [v] row moves as [%]); [~] and [ ] are refused
    $P = "$T/f62"
    Init-Repo $P
    W "$P/TICKETS.md" ("# TICKETS`n`n- [v] F40 $dash Built (@cc-dddddd)`n- [v] F41 $dash Plain`n" +
      "- [%] F42 $dash Under test (testing: old check)`n- [%] F43 $dash Passing (testing: unit run)`n" +
      "- [%] F44 $dash Failing (testing: live check)`n- [ ] F46 $dash Not testing`n- [~] F47 $dash Busy (@cc-dddddd)`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    $board = "$P/TICKETS.md"
    $o = @(Run testing F40 owner live check in Antigravity)
    Eq 'F218: testing from legacy [v], session tag kept' $o[0] "- [%] F40 $dash Built (testing: owner live check in Antigravity) (@cc-dddddd)"
    if (([string]::Join(' ', $o)) -match 'was in progress') { Write-Output "FAIL: testing warned like a reassignment: [$o]"; $script:fail = 1 }
    Eq 'F218: testing from legacy [v]' (Run testing F41 'unit tests') "- [%] F41 $dash Plain (testing: unit tests)"
    Eq 'testing replaces the note' (Run testing F42 '  new check ') "- [%] F42 $dash Under test (testing: new check)"
    $o = [string]::Join(' ', @(Run testing F42 new check))
    if ($o -notmatch 'no change') { Write-Output "FAIL: same testing did not say no change: [$o]"; $script:fail = 1 }
    Eq 'tested pass, any case' (Run tested F43 PaSs '--no-live' 'system-test') "- [x] F43 $dash Passing (testing: unit run) (no live test: planned for system test)"
    Eq 'tested fail, any case' (Run tested F44 fAiL) "- [~] F44 $dash Failing (testing: live check)"
    $f62a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    if (-not (Refused tested F46 pass)) { Write-Output 'FAIL: tested flipped a ticket outside Testing and Verified'; $script:fail = 1 }
    if (-not (Refused tested F42 maybe)) { Write-Output 'FAIL: tested took an unknown verdict'; $script:fail = 1 }
    if (-not (Refused tested F42)) { Write-Output 'FAIL: tested took no verdict'; $script:fail = 1 }
    if (-not (Refused testing F46)) { Write-Output 'FAIL: testing took no test'; $script:fail = 1 }
    if (-not (Refused testing F46 '  ')) { Write-Output 'FAIL: testing took a blank test'; $script:fail = 1 }
    if (-not (Refused testing F46 'run (it)')) { Write-Output 'FAIL: testing took a test with parentheses'; $script:fail = 1 }
    if (-not (Refused testing F46 "a`nb")) { Write-Output 'FAIL: testing took a test with a line break'; $script:fail = 1 }
    $e = ErrOf testing F47 unit tests
    if (-not $e.Contains('F47 is [~] in progress - testing is allowed from: [%] dev testing')) { Write-Output "FAIL: F216: testing from [~]: [$e]"; $script:fail = 1 }
    $e = ErrOf testing F46 unit tests
    if (-not $e.Contains('F46 is [ ] pending - testing is allowed from: [%] dev testing')) { Write-Output "FAIL: F216: testing from [ ]: [$e]"; $script:fail = 1 }
    if (-not (& $same $f62a)) { Write-Output 'FAIL: a refused testing/tested changed the board'; $script:fail = 1 }
    $want62 = "# TICKETS`n`n- [%] F40 $dash Built (testing: owner live check in Antigravity) (@cc-dddddd)`n- [%] F41 $dash Plain (testing: unit tests)`n" +
      "- [%] F42 $dash Under test (testing: new check)`n- [x] F43 $dash Passing (testing: unit run) (no live test: planned for system test)`n" +
      "- [~] F44 $dash Failing (testing: live check)`n- [ ] F46 $dash Not testing`n- [~] F47 $dash Busy (@cc-dddddd)`n"
    if (-not (& $same $want62)) { Write-Output 'FAIL: F62 board bytes'; $script:fail = 1 }

    # --- F207: [^] live testing - promoted from [%] or [v] to a designated live tester ([live-tester:]),
    # ruled by tested; a dev-team close from [%] / [v] must say why there was no live test
    $L = "$T/f207"
    Init-Repo $L
    W "$L/.skillator/team.md" "- @vidul: vidul@ikran.in`n  name: Vidul`n  role: live-tester`n- @asha: asha@x.com`n  role: lead, live-tester`n  name: Asha Rao`n- @neo: neo@x.com`n  name: Neo`n- @ldev: ldev@x.com`n  role: live-tester`n  role: dev`n- @dlive: dlive@x.com`n  role: dev`n  role: live-tester`n- @ben: ben@x.com`n  role: bench-tester`n"
    W "$L/TICKETS.md" ("# TICKETS`n`n- [%] F200 $dash Promote (testing: unit run) (@cc-hhhhhh)`n- [%] F201 $dash Sys (testing: unit run) (@cc-iiiiii)`n" +
      "- [%] F202 $dash Nope [tester: @vidul] [live-tester: @asha] (testing: unit run)`n- [^] F203 $dash Live fails [live-tester: @asha] (testing: unit run)`n" +
      "- [ ] F204 $dash Not built`n- [^] F205 $dash In live [live-tester: @asha]`n- [%] F206 $dash Reopened (testing: unit run) (no live test: not possible)`n" +
      "- [v] F207 $dash Checked (verified PASS 2026-01-01: ok)`n- [ ] F208 $dash Reopened later (no live test: not possible)`n" +
      "- [v] F209 $dash Verified close (verified PASS 2026-01-01: ok)`n- [%] F210 $dash Verified fails [verified: PASS 2026-01-01] (verified PASS 2026-01-01: ok)`n" +
      "- [%] F211 $dash Done sys (testing: unit run)`n- [%] F212 $dash Done nope (verified PASS 2026-01-01: ok)`n" +
      "- [^] F213 $dash Done live [live-tester: @vidul]`n- [b] F214 $dash Two roles (testing: unit run)`n- [x] F215 $dash Closed [live-tester: @vidul]`n" +
      "- [%] F216 $dash Tested nolive [verified: PASS 2026-01-01] (testing: unit run) (verified PASS 2026-01-01: ok)`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    Commit 'vidul@ikran.in' 'F208: work' 'src/a.txt'
    $board = "$L/TICKETS.md"
    $f207a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    if (-not (Refused live F206 '@nobody')) { Write-Output 'FAIL: F207: live took an unknown handle'; $script:fail = 1 }
    $e207 = ErrOf live F206 '@neo'
    if ($e207 -eq '') { Write-Output 'FAIL: F207: live took a member who is not a live tester'; $script:fail = 1 }
    if (-not $e207.Contains('note: @neo is not a live tester - add "  role: live-tester" under @neo in .skillator/team.md')) { Write-Output "FAIL: F207: live refusal for a non-live-tester: [$e207]"; $script:fail = 1 }
    if (-not (Refused live F204 '@asha')) { Write-Output 'FAIL: F207: live took a [ ] ticket'; $script:fail = 1 }
    if (-not (Refused live F200)) { Write-Output 'FAIL: F207: live took no handle'; $script:fail = 1 }
    if (-not (Refused tested F204 pass)) { Write-Output 'FAIL: F207: tested flipped a [ ] ticket'; $script:fail = 1 }
    $e207 = ErrOf tested F201 pass
    if ($e207 -eq '') { Write-Output 'FAIL: F207: a plain pass closed a [%] ticket with no reason'; $script:fail = 1 }
    if (-not $e207.Contains('tested F201 pass --no-live system-test|not-possible')) { Write-Output "FAIL: F207: the plain-pass refusal does not name the reasons: [$e207]"; $script:fail = 1 }
    if (-not (Refused tested F209 pass)) { Write-Output 'FAIL: F207: a plain pass closed a [v] ticket with no reason'; $script:fail = 1 }
    if (-not (Refused tested F205 pass '--no-live' 'not-possible')) { Write-Output 'FAIL: F207: --no-live accepted on a [^] ticket'; $script:fail = 1 }
    if (-not (Refused tested F201 fail '--no-live' 'system-test')) { Write-Output 'FAIL: F207: --no-live accepted with fail'; $script:fail = 1 }
    if (-not (Refused tested F201 pass '--no-live' 'later')) { Write-Output 'FAIL: F207: --no-live took an unknown reason'; $script:fail = 1 }
    if (-not (Refused tested F201 pass '--nolive' 'system-test')) { Write-Output 'FAIL: F207: tested took an unknown flag'; $script:fail = 1 }
    if (-not (Refused tested F201 pass '--no-live')) { Write-Output 'FAIL: F207: --no-live took no reason'; $script:fail = 1 }
    if (-not (Refused verify F205 pass 'looks fine')) { Write-Output 'FAIL: F207: verify ruled on a [^] ticket'; $script:fail = 1 }
    # A255: done closes a [%] / [v] ticket only with the no-live reason, like tested pass
    $e255 = ErrOf done F211
    if ($e255 -eq '') { Write-Output 'FAIL: A255: done closed a [%] ticket with no reason'; $script:fail = 1 }
    if (-not $e255.Contains('done F211 --no-live system-test|not-possible')) { Write-Output "FAIL: A255: the done refusal does not name the reasons: [$e255]"; $script:fail = 1 }
    if (-not (Refused done F212 shipped)) { Write-Output 'FAIL: A255: done closed a [%] ticket with evidence but no reason'; $script:fail = 1 }
    $e = ErrOf done F204
    if (-not $e.Contains('F204 is [ ] pending - done is allowed from: [^] live testing, [x] done')) { Write-Output "FAIL: F216: done from [ ]: [$e]"; $script:fail = 1 }
    if (-not (Refused done F213 '--no-live' 'system-test')) { Write-Output 'FAIL: A255: done --no-live accepted on a [^] ticket'; $script:fail = 1 }
    if (-not (Refused done F211 '--no-live' 'later')) { Write-Output 'FAIL: A255: done --no-live took an unknown reason'; $script:fail = 1 }
    if (-not (Refused done F211 '--no-live')) { Write-Output 'FAIL: A255: done --no-live took no reason'; $script:fail = 1 }
    if (-not (Refused done F204 '--no-live' 'system-test')) { Write-Output 'FAIL: A255: done --no-live accepted on a [ ] ticket'; $script:fail = 1 }
    if (-not (Refused done F215 '--no-live' 'not-possible')) { Write-Output 'FAIL: A255: done --no-live accepted on a [x] ticket'; $script:fail = 1 }
    # A255: two role: lines - the last wins
    $e255 = ErrOf live F214 '@ldev'
    if ($e255 -eq '') { Write-Output 'FAIL: A255: live took a member whose last role: line is dev'; $script:fail = 1 }
    if (-not $e255.Contains('note: @ldev is not a live tester')) { Write-Output "FAIL: A255: live refusal, last role: dev: [$e255]"; $script:fail = 1 }
    if ($Utf8.GetString([System.IO.File]::ReadAllBytes($board)) -cne $f207a) { Write-Output 'FAIL: F207: a refused live/tested/verify changed the board'; $script:fail = 1 }
    Eq 'F207: bench from [%]' (Run bench F200 '@ben') "- [b] F200 $dash Promote [bench-tester: @ben] (testing: unit run) (@cc-hhhhhh)"
    Eq 'F207: live from [b]' (Run live F200 '@asha') "- [^] F200 $dash Promote [bench-tester: @ben] [live-tester: @asha] (testing: unit run) (@cc-hhhhhh)"
    Eq 'F207: live, same tester' (Run live F200 '@asha') "- [^] F200 $dash Promote [bench-tester: @ben] [live-tester: @asha] (testing: unit run) (@cc-hhhhhh) no change: F200 already has [live-tester: @asha]"
    Eq 'F207: live changes the live tester' (Run live F200 '@vidul') "- [^] F200 $dash Promote [bench-tester: @ben] [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
    Eq 'F207: live tester passes' (Run tested F200 pass) "- [x] F200 $dash Promote [bench-tester: @ben] [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
    Eq 'F207: close, planned for system test' (Run tested F201 pass '--no-live' 'system-test') "- [x] F201 $dash Sys (testing: unit run) (no live test: planned for system test) (@cc-iiiiii)"
    Eq 'F207: close, not possible' (Run tested F202 PASS '--no-live' 'not-possible') "- [x] F202 $dash Nope [tester: @vidul] (testing: unit run) (no live test: not possible)"
    Eq 'F207: live tester fails' (Run tested F203 fail) "- [~] F203 $dash Live fails [live-tester: @asha] (testing: unit run)"
    Eq 'F207: bench drops a no-live note' (Run bench F206 '@ben') "- [b] F206 $dash Reopened [bench-tester: @ben] (testing: unit run)"
    $e207v = ErrOf live F207 '@vidul'
    if (-not $e207v.Contains('F207 is [%] dev testing - live is allowed from: [b] bench testing, [^] live testing')) { Write-Output "FAIL: F207: live from legacy [v]: [$e207v]"; $script:fail = 1 }
    if (-not ([System.IO.File]::ReadAllText("$L/TICKETS.md", $Utf8) -match '(?m)^- \[v\] F207 ')) { Write-Output 'FAIL: F207: a refused live from [v] changed the box'; $script:fail = 1 }
    Eq 'A255/F218: fail from [%] drops the verified note and tag' (Run tested F210 fail) "- [~] F210 $dash Verified fails"
    Eq 'A255: done from [%], planned for system test' (Run done F211 '--no-live' 'system-test') "- [x] F211 $dash Done sys (testing: unit run) (no live test: planned for system test)"
    Eq 'A255: done from [%], not possible, evidence' (Run done F212 '--no-live' 'not-possible' shipped) ("- [x] F212 $dash Done nope **Done " + [DateTime]::UtcNow.ToString('yyyy-MM-dd') + ": shipped** (no live test: not possible)")
    Eq 'A255: tested pass --no-live drops the verified note and tag' (Run tested F216 pass '--no-live' 'system-test') "- [x] F216 $dash Tested nolive (testing: unit run) (no live test: planned for system test)"
    Eq 'A255: done from [^] takes no reason' (Run done F213) "- [x] F213 $dash Done live [live-tester: @vidul]"
    Eq 'F216: done from [ ] refused, the box kept' ([regex]::Match($Utf8.GetString([System.IO.File]::ReadAllBytes($board)), '(?m)^.* F204 .*$').Value) "- [ ] F204 $dash Not built"
    Eq 'A255: last role: live-tester wins' (Run live F214 '@dlive') "- [^] F214 $dash Two roles [live-tester: @dlive] (testing: unit run)"
    $p207 = [string]::Join(' ', @(Run pick F205))
    if (-not $p207.EndsWith('skip F205 live')) { Write-Output "FAIL: F207: pick did not skip a [^] ticket: [$p207]"; $script:fail = 1 }
    Eq 'F207: reconcile leaves [^] alone' (Run reconcile F205 F206) 'no change: nothing to reconcile'
    $r207 = [string]::Join(' ', @(Run reconcile F208))
    if (-not $r207.StartsWith('F208 [ ] -> [~]  1 commit names it, newest ')) { Write-Output "FAIL: F207: a no-live note is not an owed live check: [$r207]"; $script:fail = 1 }
    $l207 = [string]::Join(' ', @(Run team list))
    if ($l207 -notlike '*@vidul: vidul@ikran.in (Vidul)*@asha: asha@x.com (Asha Rao)*@neo: neo@x.com (Neo)*') { Write-Output "FAIL: F207: a role line lost a member's name: [$l207]"; $script:fail = 1 }
    $t207 = [string]::Join(' ', @(Run team remove '@asha'))
    if (-not $t207.Contains('warning: @asha is still named on open tickets: F203, F205 - reassign them')) { Write-Output "FAIL: F207: team remove did not warn about live testers: [$t207]"; $script:fail = 1 }
    if ([System.IO.File]::ReadAllText("$L/.skillator/team.md", $Utf8) -match 'Asha Rao|role: lead') { Write-Output "FAIL: F207: team remove left the member's name or role line"; $script:fail = 1 }
    # --- F216: status flow v2 - [c] coded, verify on [c], decided returns where it came from,
    # and every move the flow does not draw refused, naming the allowed boxes
    $R216 = "$T/f216"
    Init-Repo $R216
    W "$R216/.skillator/team.md" "- @vidul: vidul@ikran.in`n- @asha: asha@x.com`n  role: live-tester`n- @ben: ben@x.com`n  role: bench-tester`n"
    W "$R216/TICKETS.md" ("# TICKETS`n`n- [ ] F300 $dash Fresh`n- [~] F301 $dash Working (@cc-aaaaaa)`n- [c] F302 $dash Landed pass`n" +
      "- [c] F303 $dash Landed fail`n- [c] F304 $dash Landed owner`n- [v] F305 $dash Verified to testing (verified PASS 2026-01-01: ok)`n" +
      "- [v] F306 $dash Verified to live (verified PASS 2026-01-01: ok)`n- [%] F307 $dash Testing to live (testing: unit run)`n" +
      "- [%] F308 $dash Testing closes (testing: unit run)`n- [%] F309 $dash Testing fails (testing: unit run)`n" +
      "- [^] F310 $dash Live passes [live-tester: @asha]`n- [^] F311 $dash Live fails [live-tester: @asha]`n- [ ] F312 $dash Decide from pending`n" +
      "- [~] F313 $dash Decide from progress [working: cc-bbbbbb] (@cc-bbbbbb)`n- [?] F314 $dash Legacy decide [decide: @asha]`n" +
      "- [!] F315 $dash Blocked (blocked: F300)`n- [>] F316 $dash Deferred (deferred: q4)`n- [x] F317 $dash Closed`n- [-] F318 $dash Dropped`n" +
      "- [v] F319 $dash Verified stays (verified PASS 2026-01-01: ok)`n- [~] F320 $dash Block from progress (@cc-cccccc)`n" +
      "- [ ] F321 $dash Block and defer from pending`n- [c] F322 $dash Coded stays`n- [~] F323 $dash Assign keeps (@cc-dddddd)`n" +
      "- [x] F324 $dash Assign refused on done`n- [~] F325 $dash Assign keeps worker [working: cc-aaaa] (@cc-aaaa)`n" +
      "- [?] F326 $dash Decided stamps [decide: @asha] (@cc-aaaa)`n- [~] F327 $dash Defer from progress (@cc-eeeeee)`n" +
      "- [c] F328 $dash Verify fail keeps worker (@cc-aaaa)`n- [~] F329 $dash Status defer from progress (@cc-ffffff)`n" +
      "- [~] F330 $dash Status block from progress (@cc-gggggg)`n" +
      "- [v] F331 $dash Same note (testing: unit run)`n- [v] F332 $dash Same owner [owner: @vidul]`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    $board = "$R216/TICKETS.md"
    $f216a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    # refused: $want = the message it must print, the rest = the command; the board keeps every byte
    function No216([string]$want, [string]$c) {
      $e = ErrOf $c @args
      if ($e -eq '') { Write-Output "FAIL: F216: not refused: $c $args"; $script:fail = 1 }
      elseif (-not $e.Contains($want)) { Write-Output "FAIL: F216: refusal of [$c $args]: expected [$want] got [$e]"; $script:fail = 1 }
    }
    No216 'F319 is [%] - a close without a live test says why: done F319 --no-live' done F319 shipped
    No216 'F300 is [ ] pending - done is allowed from: [^] live testing, [x] done' done F300
    No216 'F301 is [~] in progress - done is allowed from: [^] live testing, [x] done' done F301 looks fine
    No216 'F301 is [~] in progress - testing is allowed from: [%] dev testing' testing F301 unit run
    No216 'F322 is [c] coded - testing is allowed from: [%] dev testing' testing F322 unit run
    No216 'F308 is [%] dev testing with no [verified: ..] tag - verify pass is allowed from: [c] coded, or [%] dev testing once verified' verify F308 pass unit tests green
    No216 'F319 is [%] dev testing with no [verified: ..] tag - verify fail is allowed from: [c] coded, or [%] dev testing once verified' verify F319 fail export test red
    No216 'F301 is [~] in progress - verify pass is allowed from: [c] coded, [%] dev testing' verify F301 pass looks fine
    No216 'F301 is [~] in progress - verify owner is allowed from: [c] coded, [%] dev testing' verify F301 owner visual check
    No216 'F300 is [ ] pending - coded is allowed from: [~] in progress' coded F300
    No216 'F322 is [c] coded - coded is allowed from: [~] in progress' coded F322
    No216 'F317 is [x] done - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F317 waits on F300
    No216 'F322 is [c] coded - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F322 waits on F300
    No216 'F322 is [c] coded - defer is allowed from: [ ] pending, [~] in progress, [>] deferred' defer F322 q4
    No216 'F322 is [c] coded - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F322 '@asha'
    No216 'F316 is [>] deferred - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F316 '@asha'
    No216 'F317 is [x] done - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F317 '@asha'
    # F238: start on a [~] row is the claim, not a move - with no session tag to claim it with, no change
    Eq 'F238: start on [~] with no session' @(Run start F301)[1] 'no change: F301 is [~] and this session has no tag to claim it with'
    No216 'F300 is [ ] pending - unblock is allowed from: [!] blocked' unblock F300
    No216 'F300 is [ ] pending - decided is allowed from: [?] decide' decided F300
    No216 'F322 is [c] coded - live is allowed from: [b] bench testing, [^] live testing' live F322 '@asha'
    No216 'F315 is [!] blocked - status deferred is allowed from: [ ] pending, [~] in progress, [>] deferred' status F315 deferred "[!] F315 $dash Blocked (blocked: F300)" later
    No216 'tested F308 pass --no-live system-test|not-possible' tested F308 pass
    No216 'done F308 --no-live system-test|not-possible' done F308
    if (-not (& $same $f216a)) { Write-Output 'FAIL: F216: a refused move changed the board'; $script:fail = 1 }
    $V216 = [DateTime]::UtcNow.ToString('yyyy-MM-dd')
    $o = [string]::Join(' ', @(Run start F300))
    if (-not $o.StartsWith("- [~] F300 $dash Fresh")) { Write-Output "FAIL: F216: start: [$o]"; $script:fail = 1 }
    Eq 'F216: coded' (Run coded F301) "- [c] F301 $dash Working (@cc-aaaaaa)"
    Eq 'F218: verify pass on [c] lands on [%] with the tag' (Run verify F302 pass unit tests green) "- [%] F302 $dash Landed pass [verified: PASS ${V216}] (verified PASS ${V216}: unit tests green)"
    Eq 'F218: re-verify fail replaces the tag' (Run verify F302 fail regression) "- [~] F302 $dash Landed pass [verified: FAIL ${V216}] (verified FAIL ${V216}: regression)"
    Eq 'F216: verify fail' (Run verify F303 fail export test red) "- [~] F303 $dash Landed fail [verified: FAIL ${V216}] (verified FAIL ${V216}: export test red)"
    Eq 'F216: verify owner' (Run verify F304 owner visual check) "- [%] F304 $dash Landed owner [verified: OWNER ${V216}] (verified OWNER ${V216}: visual check)"
    Eq 'F216: a failed verify lands again' (Run coded F303) "- [c] F303 $dash Landed fail [verified: FAIL ${V216}] (verified FAIL ${V216}: export test red)"
    Eq 'F218: testing from legacy [v]' (Run testing F305 dev team run) "- [%] F305 $dash Verified to testing (verified PASS 2026-01-01: ok) (testing: dev team run)"
    Eq 'F218: same note on a legacy [v] still moves the box' (Run testing F331 unit run) "- [%] F331 $dash Same note (testing: unit run)"
    $env:SKILLATOR_ME = '@vidul'; $o = [string]::Join(' ', @(Run assign F332 '@vidul')); $env:SKILLATOR_ME = $null
    if (-not $o.StartsWith("- [%] F332 $dash Same owner [owner: @vidul]", [StringComparison]::Ordinal)) { Write-Output "FAIL: F218: same owner on a legacy [v] still moves the box: [$o]"; $script:fail = 1 }
    $e306 = ErrOf live F306 '@asha'
    if (-not $e306.Contains('F306 is [%] dev testing - live is allowed from: [b] bench testing, [^] live testing')) { Write-Output "FAIL: F218: live from legacy [v]: [$e306]"; $script:fail = 1 }
    if (-not ([System.IO.File]::ReadAllText("$R216/TICKETS.md", $Utf8) -match '(?m)^- \[v\] F306 ')) { Write-Output 'FAIL: F218: a refused live from [v] changed the box'; $script:fail = 1 }
    Eq 'F216: bench from [%]' (Run bench F307 '@ben') "- [b] F307 $dash Testing to live [bench-tester: @ben] (testing: unit run)"
    Eq 'F216: live from [b]' (Run live F307 '@asha') "- [^] F307 $dash Testing to live [bench-tester: @ben] [live-tester: @asha] (testing: unit run)"
    Eq 'F216: close from [%]' (Run tested F308 pass '--no-live' system-test) "- [x] F308 $dash Testing closes (testing: unit run) (no live test: planned for system test)"
    Eq 'F216: fail from [%]' (Run tested F309 fail) "- [~] F309 $dash Testing fails (testing: unit run)"
    Eq 'F216: live pass' (Run tested F310 pass) "- [x] F310 $dash Live passes [live-tester: @asha]"
    Eq 'F216: live fail' (Run tested F311 fail) "- [~] F311 $dash Live fails [live-tester: @asha]"
    Eq 'F216: decide from [ ]' (Run decide F312 '@asha') "- [?] F312 $dash Decide from pending [decide: @asha]"
    Eq 'F216: decided back to [ ]' (Run decided F312) "- [ ] F312 $dash Decide from pending"
    Eq 'F216: decide from [~] records the origin' @(Run decide F313 '@asha')[0] "- [?] F313 $dash Decide from progress [decide: @asha] [decide-from: ~] [working: cc-bbbbbb] (@cc-bbbbbb)"
    Eq 'F216: decided back to [~]' (Run decided F313) "- [~] F313 $dash Decide from progress [working: cc-bbbbbb] (@cc-bbbbbb)"
    Eq 'F216: a [?] row with no origin returns to [ ]' (Run decided F314) "- [ ] F314 $dash Legacy decide"
    Eq 'F216: unblock' (Run unblock F315) "- [ ] F315 $dash Blocked"
    Eq 'F216: un-defer' (Run status F316 pending "[>] F316 $dash Deferred (deferred: q4)") "- [ ] F316 $dash Deferred"
    Eq 'F216: block from [~]' @(Run block F320 waits on F300)[0] "- [!] F320 $dash Block from progress (blocked: waits on F300) (@cc-cccccc)"
    Eq 'F216: block from [ ]' (Run block F321 waits on F300) "- [!] F321 $dash Block and defer from pending (blocked: waits on F300)"
    Eq 'F216: unblock again' (Run unblock F321) "- [ ] F321 $dash Block and defer from pending"
    Eq 'F216: defer from [ ]' (Run defer F321 q4) "- [>] F321 $dash Block and defer from pending (deferred: q4)"
    Eq 'F216: done adds evidence to a closed ticket' (Run done F317 abc1234) "- [x] F317 $dash Closed **Done ${V216}: abc1234**"
    $o = [string]::Join(' ', @(Run pick F322))
    if (-not $o.EndsWith('skip F322 coded')) { Write-Output "FAIL: F216: pick did not skip a [c] ticket: [$o]"; $script:fail = 1 }
    # Q2 (owner ruling): assign changes the owner and keeps the box; only [-] reopens to [ ] (O6)
    Eq 'F216: assign on [~] keeps [~]' (Run assign F323 '@vidul') "- [~] F323 $dash Assign keeps [owner: @vidul] (@cc-dddddd)"
    Eq 'F216: assign on [c] keeps [c]' (Run assign F322 '@vidul') "- [c] F322 $dash Coded stays [owner: @vidul]"
    # O6 (owner ruling): no done -> pending reopen - assign on [x] is refused, the board untouched
    $o6 = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    No216 'F324 is [x] done - assign is allowed from: [ ] pending, [~] in progress, [c] coded, [%] dev testing, [b] bench testing, [^] live testing, [!] blocked, [?] decide, [>] deferred, [-] cancelled' assign F324 '@vidul'
    if (-not (& $same $o6)) { Write-Output 'FAIL: O6: a refused assign on [x] changed the board'; $script:fail = 1 }
    Eq 'F216: assign on [-] reopens to [ ]' (Run assign F318 '@vidul') "- [ ] F318 $dash Dropped [owner: @vidul]"
    # with a session set: assign on [~] keeps the worker's tag; decided back to [ ] stamps the deciding session
    $prevSession = $env:SKILLATOR_SESSION
    $env:SKILLATOR_SESSION = '@cx-zzzz'
    try {
      $o = [string]::Join(' ', @(Run assign F325 '@vidul'))
      if (-not $o.EndsWith('[working: cc-aaaa] (@cc-aaaa)')) { Write-Output "FAIL: F216: assign on [~] replaced the worker's session tag: [$o]"; $script:fail = 1 }
      $o = [string]::Join(' ', @(Run decided F326))
      if ($o -cnotlike "- [[] ] F326 *(@cx-zzzz:*") { Write-Output "FAIL: F216: decided to [ ] did not stamp the deciding session: [$o]"; $script:fail = 1 }
      # O3 (owner ruling): verify FAIL back to [~] keeps the worker's session tag, not the verifier's
      $o = [string]::Join(' ', @(Run verify F328 fail export test red))
      if ($o -cnotlike "- [[]~] F328 *(@cc-aaaa)") { Write-Output "FAIL: F216: verify fail replaced the worker's session tag: [$o]"; $script:fail = 1 }
    } finally { $env:SKILLATOR_SESSION = $prevSession }
    # O2 (owner ruling): [~] -> [>] by defer, and by status deferred, which mirrors defer's from boxes
    Eq 'F216: defer from [~]' @(Run defer F327 q4)[0] "- [>] F327 $dash Defer from progress (deferred: q4) (@cc-eeeeee)"
    Eq 'F216: status deferred from [~]' @(Run status F329 deferred "[~] F329 $dash Status defer from progress (@cc-ffffff)" q4)[0] "- [>] F329 $dash Status defer from progress (deferred: q4) (@cc-ffffff)"
    Eq 'F216: status blocked from [~], as block' @(Run status F330 blocked "[~] F330 $dash Status block from progress (@cc-gggggg)" F300)[0] "- [!] F330 $dash Status block from progress (blocked: F300) (@cc-gggggg)"
    Eq 'F216: flow rows' (@(Run flow).Count) '54'
    Eq 'F218: no flow row ends in [v]' (@(Run flow | Where-Object { $_.EndsWith('[v]') }).Count) '0'
    Eq 'F216: flow first rows' (@(Run flow)[0..1] -join '|') "start`t[ ]`t[~]|coded`t[~]`t[c]"
    # --- F64: done / block / defer - the boxes /sync-zordon used to hand-edit. F216: done
    # closes [^] (or [%] with --no-live) and re-notes [x]; block from [ ] [~]; defer from [ ]
    $Q = "$T/f64"
    Init-Repo $Q
    W "$Q/apps/web/f.txt" "x`n"
    W "$Q/TICKETS.md" ("# TICKETS`n`n- [^] F50 $dash Built (@cc-eeeeee)`n- [%] F51 $dash Tested (testing: unit run)`n" +
      "- [ ] F52 $dash Plain`n- [!] F53 $dash Stuck (blocked: old dep)`n- [ ] F54 $dash Busy (@cc-ffffff)`n" +
      "- [ ] F55 $dash Choice [decide: @asha]`n- [-] F56 $dash Dropped`n- [x] F57 $dash Shipped`n- [>] F58 $dash Later (deferred: q4)`n" +
      "- [~] F59 $dash Working (@cc-ffffff)`n- [?] F48 $dash Asking [decide: @asha]`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    Commit 'vidul@ikran.in' 'F50: built' 'apps/web/a.js'
    $board = "$Q/TICKETS.md"
    $today = [DateTime]::UtcNow.ToString('yyyy-MM-dd')
    Eq 'done from [^], tagged, evidence' (Run done F50 'RED/GREEN' '3/3,' 'abc1234') "- [x] F50 $dash Built [app: web] **Done ${today}: RED/GREEN 3/3, abc1234** (@cc-eeeeee)"
    Eq 'done from [%], no evidence' (Run done F51 '--no-live' 'system-test') "- [x] F51 $dash Tested (testing: unit run) (no live test: planned for system test)"
    Eq 'block from [ ]' (Run block F52 needs S3 creds from ops) "- [!] F52 $dash Plain (blocked: needs S3 creds from ops)"
    Eq 'block replaces the note' (Run block F53 '  new dep ') "- [!] F53 $dash Stuck (blocked: new dep)"
    $o = [string]::Join(' ', @(Run block F53 new dep))
    if ($o -notmatch 'no change') { Write-Output "FAIL: same block did not say no change: [$o]"; $script:fail = 1 }
    Eq 'defer from [ ], session tag kept' (Run defer F54 after the parser rewrite) "- [>] F54 $dash Busy (deferred: after the parser rewrite) (@cc-ffffff)"
    Eq 'defer from [ ] keeps tags' (Run defer F55 q1) "- [>] F55 $dash Choice [decide: @asha] (deferred: q1)"
    $o = [string]::Join(' ', @(Run defer F58 q4))
    if ($o -notmatch 'no change') { Write-Output "FAIL: same defer did not say no change: [$o]"; $script:fail = 1 }
    $f64a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    if (-not (Refused done F56)) { Write-Output 'FAIL: done closed a cancelled ticket'; $script:fail = 1 }
    if (-not (Refused block F57 dep)) { Write-Output 'FAIL: block took a closed [x] ticket'; $script:fail = 1 }
    if (-not (Refused defer F56 later)) { Write-Output 'FAIL: defer took a cancelled ticket'; $script:fail = 1 }
    # F216: the moves the flow does not draw, each naming the boxes it is allowed from
    No216 'F59 is [~] in progress - done is allowed from: [^] live testing, [x] done' done F59 looks fine
    No216 'F48 is [?] decide - defer is allowed from: [ ] pending, [~] in progress, [>] deferred' defer F48 later
    No216 'F58 is [>] deferred - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F58 the vendor fix
    No216 'F57 is [x] done - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F57 dep
    No216 'F56 is [-] cancelled - done is allowed from: [^] live testing, [x] done' done F56
    $msg = ErrOf block F99 dep
    if ($msg -notmatch '0 matching lines') { Write-Output "FAIL: unknown-id refusal: [$msg]"; $script:fail = 1 }
    if (-not (Refused block F52)) { Write-Output 'FAIL: block took no reason'; $script:fail = 1 }
    if (-not (Refused defer F52 '  ')) { Write-Output 'FAIL: defer took a blank condition'; $script:fail = 1 }
    if (-not (Refused block F52 'a (b)')) { Write-Output 'FAIL: block took parentheses'; $script:fail = 1 }
    if (-not (Refused defer F52 "a`nb")) { Write-Output 'FAIL: defer took a line break'; $script:fail = 1 }
    if (-not (Refused done F52 'run (it)')) { Write-Output 'FAIL: done took parentheses'; $script:fail = 1 }
    if (-not (Refused done F52 "a`nb")) { Write-Output 'FAIL: done took a line break'; $script:fail = 1 }
    if (-not (Refused done F52 'a ** b')) { Write-Output 'FAIL: done took an asterisk'; $script:fail = 1 }
    if (-not (Refused done "F52`nF53")) { Write-Output 'FAIL: done took a multi-line id'; $script:fail = 1 }
    if (-not (& $same $f64a)) { Write-Output 'FAIL: a refused done/block/defer changed the board'; $script:fail = 1 }
    $want64 = "# TICKETS`n`n- [x] F50 $dash Built [app: web] **Done ${today}: RED/GREEN 3/3, abc1234** (@cc-eeeeee)`n" +
      "- [x] F51 $dash Tested (testing: unit run) (no live test: planned for system test)`n- [!] F52 $dash Plain (blocked: needs S3 creds from ops)`n" +
      "- [!] F53 $dash Stuck (blocked: new dep)`n- [>] F54 $dash Busy (deferred: after the parser rewrite) (@cc-ffffff)`n" +
      "- [>] F55 $dash Choice [decide: @asha] (deferred: q1)`n- [-] F56 $dash Dropped`n- [x] F57 $dash Shipped`n" +
      "- [>] F58 $dash Later (deferred: q4)`n- [~] F59 $dash Working (@cc-ffffff)`n- [?] F48 $dash Asking [decide: @asha]`n"
    if (-not (& $same $want64)) { Write-Output 'FAIL: F64 board bytes'; $script:fail = 1 }
    # A137 / B3: a CRLF board stays CRLF through done, block and defer; LF stays LF
    foreach ($nl in @("`r`n", "`n")) {
      $name = 'lf'; if ($nl -ceq "`r`n") { $name = 'crlf' }
      W $board ("# TICKETS$nl$nl- [^] F50 $dash One (@cc-eeeeee)$nl- [ ] F52 $dash Two$nl- [ ] F53 $dash Three$nl")
      Run done F50 unit run | Out-Null
      Run block F52 ops | Out-Null
      Run defer F53 q2 | Out-Null
      $want = ("# TICKETS$nl$nl- [x] F50 $dash One [app: web] **Done ${today}: unit run** (@cc-eeeeee)$nl" +
        "- [!] F52 $dash Two (blocked: ops)$nl- [>] F53 $dash Three (deferred: q2)$nl")
      if (-not (& $same $want)) { Write-Output "FAIL: $name done/block/defer line endings or bytes"; $script:fail = 1 }
    }

    # --- F72/F167: verify - /verify-shifu's verdict; one (verified PASS|FAIL|OWNER ..) note.
    # F216/F218: on [c] or a verified [%] - PASS -> [%], FAIL -> [~], OWNER -> [%], the [verified:] tag replaced
    $V = "$T/f72"
    Init-Repo $V
    W "$V/apps/web/f.txt" "x`n"
    W "$V/TICKETS.md" ("# TICKETS`n`n- [c] F60 $dash Built (testing: unit run) (@cc-gggggg)`n- [c] F61 $dash Failing (testing: live check)`n- [ ] F62 $dash Not testing`n- [c] F63 $dash Legacy (verify failed 2026-01-01: old)`n- [c] F64 $dash Owner (testing: unit run)`n- [v] F65 $dash Legacy verified`n- [%] F66 $dash Untagged (testing: unit run)`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    Commit 'vidul@ikran.in' 'F60: built' 'apps/web/a.js'
    $board = "$V/TICKETS.md"
    Eq 'verify pass, any case, moves to [%] with the tag' (Run verify F60 PaSs 'RED/GREEN' '3/3,' 'abc1234') "- [%] F60 $dash Built [verified: PASS ${today}] (testing: unit run) (verified PASS ${today}: RED/GREEN 3/3, abc1234) (@cc-gggggg)"
    Eq 'F218: re-verify pass on [%] replaces tag and note' (Run verify F60 pass again) "- [%] F60 $dash Built [verified: PASS ${today}] (testing: unit run) (verified PASS ${today}: again) (@cc-gggggg)"
    Eq 'verify fail goes back to [~]' (Run verify F61 fail unit run 'red,' 2 of 5 - exit 1 on the fixture) "- [~] F61 $dash Failing [verified: FAIL ${today}] (testing: live check) (verified FAIL ${today}: unit run red, 2 of 5 - exit 1 on the fixture)"
    Run coded F61 | Out-Null
    Eq 'verify fail replaces the note' (Run verify F61 FAIL '  still red ') "- [~] F61 $dash Failing [verified: FAIL ${today}] (testing: live check) (verified FAIL ${today}: still red)"
    Eq 'verify replaces a legacy verify-failed note' (Run verify F63 pass ok) "- [%] F63 $dash Legacy [verified: PASS ${today}] (verified PASS ${today}: ok)"
    Eq 'owner check moves [c] to [%]' (Run verify F64 owner 'needs device') "- [%] F64 $dash Owner [verified: OWNER ${today}] (testing: unit run) (verified OWNER ${today}: needs device)"
    Run tested F64 fail | Out-Null; Run coded F64 | Out-Null
    Eq 'pass replaces owner check' (Run verify F64 pass 'device checked') "- [%] F64 $dash Owner [verified: PASS ${today}] (testing: unit run) (verified PASS ${today}: device checked)"
    Eq 'explicit pick skips verified' (Run pick F60) 'you: - (no .skillator/team.md: every ticket) skip F60 verified'
    Eq 'explicit pick skips a legacy [v]' (Run pick F65) 'you: - (no .skillator/team.md: every ticket) skip F65 verified'
    Eq 'F218: re-verify fail on [%] goes to [~], tag replaced' (Run verify F60 fail 'regression') "- [~] F60 $dash Built [verified: FAIL ${today}] (testing: unit run) (verified FAIL ${today}: regression) (@cc-gggggg)"
    Run coded F61 | Out-Null
    $f72a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    if (-not (Refused verify F62 fail red)) { Write-Output 'FAIL: verify took a ticket that is not coded'; $script:fail = 1 }
    if (-not (Refused verify F66 pass ok)) { Write-Output 'FAIL: F218: verify took a [%] ticket with no [verified:] tag'; $script:fail = 1 }
    if (-not (Refused verify F61 maybe red)) { Write-Output 'FAIL: verify took an unknown verdict'; $script:fail = 1 }
    if (-not (Refused verify F61 pass)) { Write-Output 'FAIL: verify took no evidence'; $script:fail = 1 }
    if (-not (Refused verify F61 fail '  ')) { Write-Output 'FAIL: verify took blank evidence'; $script:fail = 1 }
    if (-not (Refused verify F61 pass 'ran (it)')) { Write-Output 'FAIL: verify took parentheses'; $script:fail = 1 }
    if (-not (Refused verify F61 pass 'a ** b')) { Write-Output 'FAIL: verify took an asterisk'; $script:fail = 1 }
    if (-not (Refused verify F61 fail "a`nb")) { Write-Output 'FAIL: verify took a line break'; $script:fail = 1 }
    if (-not (& $same $f72a)) { Write-Output 'FAIL: a refused verify changed the board'; $script:fail = 1 }
    Eq 'verify pass after a fail replaces the fail note' (Run verify F61 pass green now) "- [%] F61 $dash Failing [verified: PASS ${today}] (testing: live check) (verified PASS ${today}: green now)"

    # --- F218: migrate-verified - [v] -> [%] + [verified: PASS <date>]; untagged verified notes tagged; idempotent
    $M = "$T/f218"
    Init-Repo $M
    W "$M/TICKETS.md" ("# TICKETS`n`n- [v] F70 $dash Old pass (verified PASS 2026-01-02: ok) (@cc-aaaa)`n- [v] F71 $dash No note`n" +
      "- [x] F72 $dash Closed (verified OWNER 2026-01-03: looked)`n- [%] F73 $dash Tagged [verified: PASS 2026-01-05] (verified PASS 2026-01-05: ok)`n- [ ] F74 $dash Plain`n" +
      "- [v] F75 $dash Planned Plan: S2`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    $board = "$M/TICKETS.md"
    Eq 'F218: migrate-verified' (Run migrate-verified) "- [%] F70 $dash Old pass [verified: PASS 2026-01-02] (verified PASS 2026-01-02: ok) (@cc-aaaa) - [%] F71 $dash No note [verified: PASS ${today}] - [x] F72 $dash Closed [verified: OWNER 2026-01-03] (verified OWNER 2026-01-03: looked) - [%] F75 $dash Planned [verified: PASS ${today}] Plan: S2 migrated: 4"
    $f218a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    if ($f218a -cmatch '(?m)^- \[v\]') { Write-Output 'FAIL: F218: migrate-verified left a [v] row'; $script:fail = 1 }
    [System.IO.File]::SetLastWriteTimeUtc($board, [DateTime]::new(2000, 1, 1))
    Eq 'F218: migrate-verified again changes nothing' (Run migrate-verified) 'migrated: 0'
    if (-not (& $same $f218a)) { Write-Output 'FAIL: F218: a second migrate-verified changed the board'; $script:fail = 1 }
    if ([System.IO.File]::GetLastWriteTimeUtc($board).Year -ne 2000) { Write-Output 'FAIL: F218: migrate-verified rewrote an unchanged board'; $script:fail = 1 }

    # --- team add / remove / list: .skillator/team.md written under the board lock
    $G = "$T/team"
    Init-Repo $G
    W "$G/TICKETS.md" ("# TICKETS`n`n- [ ] F1 $dash One [owner: @asha]`n- [x] F2 $dash Two [owner: @asha]`n" +
      "- [?] F3 $dash Three [decide: @asha]`n- [-] F4 $dash Four [by: @asha]`n- [>] F5 $dash Five [by: @vidul, @asha]`n" +
      "- [ ] F6 $dash Six`n- [ ] F7 $dash Seven [owner: @ashab]`n- [~] F8 $dash Eight [owner: @asha]`n- [!] F9 $dash Nine [by: @asha]`n- [%] F10 $dash Ten [owner: @asha] (testing: a live check)`n" +
      "- [c] F11 $dash Eleven [owner: @asha]`n- [v] F12 $dash Twelve [owner: @asha] (verified PASS 2026-01-01: ok)`n")
    $tf = "$G/.skillator/team.md"
    $teamIs = { param($want) (Test-Path -LiteralPath $tf) -and ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes($tf)) -ceq [Convert]::ToBase64String($Utf8.GetBytes($want))) }
    Eq 'team list, no file' (Run team list) ''
    Eq 'team add, no file' (Run team add '@asha' 'Asha Rao' 'asha@x.com') '- @asha: asha@x.com   name: Asha Rao'
    $team1 = "# Team`n`n- @asha: asha@x.com`n  name: Asha Rao`n"
    if (-not (& $teamIs $team1)) { Write-Output 'FAIL: team add to a missing file'; $script:fail = 1 }
    Eq 'team add second' (Run team add 'vidul' ' Vidul Ikran ' 'vidul@ikran.in, V2@X.com' 'x@y.org') '- @vidul: vidul@ikran.in, V2@X.com, x@y.org   name: Vidul Ikran'
    $team2 = $team1 + "- @vidul: vidul@ikran.in, V2@X.com, x@y.org`n  name: Vidul Ikran`n"
    if (-not (& $teamIs $team2)) { Write-Output 'FAIL: team add second'; $script:fail = 1 }
    if (Test-Path -LiteralPath "$G/TICKETS.md.lock") { Write-Output 'FAIL: team add left the board lock behind'; $script:fail = 1 }
    # the existing readers see the new member and every email, the last one included
    Eq 'assign to an added member' (Run assign F6 '@vidul') "- [ ] F6 $dash Six [owner: @vidul]"
    Commit 'X@Y.org' 'F6: six' 'six.txt'
    Eq 'by maps an added email' (Run by F6) '@vidul'
    $msg = ErrOf team add '@asha' 'Other Asha' 'o@x.com'
    if ($msg -notmatch 'already') { Write-Output "FAIL: duplicate refusal does not say already: [$msg]"; $script:fail = 1 }
    if (-not (Refused team add '@Bad.Name' 'Bad' 'b@x.com')) { Write-Output 'FAIL: team add took a bad handle'; $script:fail = 1 }
    if (-not (Refused team add "@neo`n@evil" 'Neo' 'n@x.com')) { Write-Output 'FAIL: team add took a multi-line handle'; $script:fail = 1 }
    if (-not (Refused team add '@neo' 'Neo' 'neo@x.com, not-an-email')) { Write-Output 'FAIL: team add took a bad email'; $script:fail = 1 }
    if (-not (Refused team add '@neo' 'Neo' "neo@x.com`n")) { Write-Output 'FAIL: team add took an email ending in a line break'; $script:fail = 1 }
    if (-not (Refused team add '@neo' "Ne`no" 'neo@x.com')) { Write-Output 'FAIL: team add took a multi-line name'; $script:fail = 1 }
    if (-not (Refused team add '@neo' 'Neo')) { Write-Output 'FAIL: team add took no email'; $script:fail = 1 }
    W "$G/TICKETS.md.lock" "99999 sh MINGW`n"
    $env:TICKET_META_LOCK_WAIT = '1'
    $held = Refused team add '@neo' 'Neo' 'neo@x.com'
    Remove-Item Env:\TICKET_META_LOCK_WAIT
    Remove-Item -LiteralPath "$G/TICKETS.md.lock" -Force
    if (-not $held) { Write-Output 'FAIL: team add wrote through a held board lock'; $script:fail = 1 }
    if (-not (& $teamIs $team2)) { Write-Output 'FAIL: a refused team add changed team.md'; $script:fail = 1 }
    Eq 'team list' (Run team list) '@asha: asha@x.com (Asha Rao) @vidul: vidul@ikran.in, V2@X.com, x@y.org (Vidul Ikran)'
    $msg = ErrOf team remove '@nobody'
    if ($msg -notmatch 'not in') { Write-Output "FAIL: unknown-handle refusal does not say not in: [$msg]"; $script:fail = 1 }
    if (-not (& $teamIs $team2)) { Write-Output 'FAIL: a refused team remove changed team.md'; $script:fail = 1 }
    $boardBefore = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$G/TICKETS.md"))
    Eq 'team remove, open tickets' (Run team remove '@asha') 'removed: @asha warning: @asha is still named on open tickets: F1, F3, F8, F9, F10, F11, F12 - reassign them'
    if (-not (& $teamIs "# Team`n`n- @vidul: vidul@ikran.in, V2@X.com, x@y.org`n  name: Vidul Ikran`n")) { Write-Output 'FAIL: team remove'; $script:fail = 1 }
    if ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$G/TICKETS.md")) -cne $boardBefore) { Write-Output 'FAIL: team remove changed the board'; $script:fail = 1 }
    if (Test-Path -LiteralPath "$G/TICKETS.md.lock") { Write-Output 'FAIL: team remove left the board lock behind'; $script:fail = 1 }
    Eq 'team list after remove' (Run team list) '@vidul: vidul@ikran.in, V2@X.com, x@y.org (Vidul Ikran)'

    # --- A137: team add / remove keep team.md's line endings - CRLF stays CRLF
    # (name: line included), LF stays LF
    foreach ($nl in @("`r`n", "`n")) {
      $tag = if ($nl -eq "`n") { 'lf' } else { 'crlf' }
      W $tf "# Team$nl$nl- @asha: asha@x.com$nl  name: Asha Rao$nl"
      [void](Run team add '@neo' 'Neo Q' 'neo@x.com')
      if (-not (& $teamIs "# Team$nl$nl- @asha: asha@x.com$nl  name: Asha Rao$nl- @neo: neo@x.com$nl  name: Neo Q$nl")) { Write-Output "FAIL: $tag team add line endings or bytes"; $script:fail = 1 }
      [void](Run team remove '@asha')
      if (-not (& $teamIs "# Team$nl$nl- @neo: neo@x.com$nl  name: Neo Q$nl")) { Write-Output "FAIL: $tag team remove line endings or bytes"; $script:fail = 1 }
    }

    # --- F212: pick by priority and owner; a named owner is the permission
    $R = "$T/f212"
    Init-Repo $R
    W "$R/.skillator/team.md" "# Team`n`n- @sher: sher@x.com`n- @asha: asha@x.com`n- @neo: neo@x.com`n"
    W "$R/TICKETS.md" ("# TICKETS`n`n- [ ] F1 $dash Free one. P1; nobody has it`n- [ ] F2 $dash Sher tagged [priority: P1] [owner: @sher]`n" +
      "- [~] F3 $dash Sher in body. P1; started [owner: @sher]`n- [ ] F4 $dash Sher second. P2. later [owner: @sher]`n" +
      "- [ ] F5 $dash Asha one. P1, soon [owner: @asha]`n- [ ] F6 $dash Neo unranked [owner: @neo]`n" +
      "- [%] F7 $dash Sher built. P1; waits on a test [owner: @sher]`n- [x] F8 $dash Sher shipped. P1; done [owner: @sher]`n" +
      "- [ ] F9 $dash Tag beats body. P3; old words [priority: P2] [owner: @sher]`n- [ ] F10 $dash Prose only, exactly P2, several words [owner: @sher]`n" +
      "- [ ] F11 $dash Tag in any case [PRIORITY: p3] [owner: @neo]`n")
    & git config user.email asha@x.com
    Eq 'F212 no words: as F80' (Run pick) 'you: @asha pick F1 skip F2 @sher skip F3 @sher skip F4 @sher pick F5 skip F6 @neo skip F9 @sher skip F10 @sher skip F11 @neo'
    Eq 'F212 p1 sher' (Run pick '--priority' P1 '--owner' '@sher') 'you: @asha pick F2 owner @sher pick F3 owner @sher'
    Eq 'F212 p1: F80 holds for owners not named' (Run pick '--priority' p1) 'you: @asha pick F1 skip F2 @sher skip F3 @sher pick F5'
    Eq 'F212 owner alone, no @' (Run pick '--owner' sher) 'you: @asha pick F2 owner @sher pick F3 owner @sher pick F4 owner @sher pick F9 owner @sher pick F10 owner @sher'
    Eq 'F212 range, handle any case, tag beats body, prose is no priority' (Run pick '--priority' 'p1-p2' '--owner' Sher) 'you: @asha pick F2 owner @sher pick F3 owner @sher pick F4 owner @sher pick F9 owner @sher'
    Eq 'F212 two priority flags' (Run pick '--priority' p2 '--priority' p3) 'you: @asha skip F4 @sher skip F9 @sher skip F11 @neo'
    Eq 'F212 comma list' (Run pick '--priority' 'P3,p2') 'you: @asha skip F4 @sher skip F9 @sher skip F11 @neo'
    Eq 'F212 ids with filters: never silent, a sub-part is its parent''s' (Run pick '--priority' P1 '--owner' sher F2 F4 F5 F6 F2a F77 F1) 'you: @asha pick F2 owner @sher skip F4 P2 skip F5 @asha skip F6 unranked pick F2a owner @sher skip F77 unranked skip F1 unowned'
    Eq 'F212 a priority nothing has' (Run pick '--priority' P5) 'you: @asha'
    $env:SKILLATOR_PICK_OWNERS = '@sher'
    try { Eq 'F212 env: the permission, no filter' (Run pick F2 F5 F6) 'you: @asha pick F2 owner @sher pick F5 skip F6 @neo' } finally { Remove-Item Env:\SKILLATOR_PICK_OWNERS }
    Eq 'F212 the [priority:] tag in any case' (Run pick '--priority' p3 F11) 'you: @asha skip F11 @neo'
    $pickErr = {
      param([string]$po, [string[]]$pa)
      $env:SKILLATOR_PICK_OWNERS = $po
      $sw = New-Object System.IO.StringWriter; $orig = [Console]::Error; [Console]::SetError($sw)
      try { $got = Run pick @pa } finally { [Console]::SetError($orig); Remove-Item Env:\SKILLATOR_PICK_OWNERS }
      return @([string]::Join(' ', @($got)), $sw.ToString())
    }
    $pe = & $pickErr '@ghost,@sher' @('F2', 'F5', 'F6')
    Eq 'F212 env: an unknown handle is skipped, not fatal' $pe[0] 'you: @asha pick F2 owner @sher pick F5 skip F6 @neo'
    if ($pe[1] -notmatch 'warning: SKILLATOR_PICK_OWNERS: @ghost is not in \.skillator/team\.md - skipped') { Write-Output "FAIL: F212 env: unknown handle warning: [$($pe[1])]"; $script:fail = 1 }
    $pe = & $pickErr '@sher;rm' @('F2')
    Eq 'F212 env: a malformed value is ignored, not fatal' $pe[0] 'you: @asha skip F2 @sher'
    if ($pe[1] -notmatch 'warning: SKILLATOR_PICK_OWNERS is handles, comma or space separated - ignored') { Write-Output "FAIL: F212 env: malformed value warning: [$($pe[1])]"; $script:fail = 1 }
    $env:SKILLATOR_ME = '@sher'
    try { Eq 'F212 naming myself needs no permission' (Run pick '--priority' P1 '--owner' '@sher') 'you: @sher pick F2 pick F3' } finally { Remove-Item Env:\SKILLATOR_ME }
    $msg = ErrOf pick '--owner' ghost
    if ($msg -notmatch '@ghost is not in \.skillator/team\.md') { Write-Output "FAIL: F212 unknown owner message: [$msg]"; $script:fail = 1 }
    $msg = ErrOf pick '--priority' p9
    if ($msg -notmatch 'not a priority \(P1\.\.P5\): p9') { Write-Output "FAIL: F212 bad priority message: [$msg]"; $script:fail = 1 }
    $msg = ErrOf pick '--priority'
    if ($msg -notmatch 'usage: pick \[--priority') { Write-Output "FAIL: F212 usage message: [$msg]"; $script:fail = 1 }
    Move-Item -LiteralPath "$R/.skillator/team.md" -Destination "$T/f212-team.md"
    Eq 'F212 priority needs no team' (Run pick '--priority' p2) 'you: - (no .skillator/team.md: every ticket) pick F4 pick F9'
    $msg = ErrOf pick '--owner' sher
    if ($msg -notmatch 'an owner word needs a team') { Write-Output "FAIL: F212 no-team owner message: [$msg]"; $script:fail = 1 }
    $pe = & $pickErr '@sher' @('--priority', 'p2')
    Eq 'F212 env with no team.md: skipped, every ticket' $pe[0] 'you: - (no .skillator/team.md: every ticket) pick F4 pick F9'
    if ($pe[1] -notmatch 'warning: SKILLATOR_PICK_OWNERS: no \.skillator/team\.md - an owner word needs a team - skipped') { Write-Output "FAIL: F212 env no-team warning: [$($pe[1])]"; $script:fail = 1 }
    Move-Item -LiteralPath "$T/f212-team.md" -Destination "$R/.skillator/team.md"

    # --- F80: whoami, picking, claims, one lead
    $R = "$T/f80"
    Init-Repo $R
    W "$R/.skillator/team.md" "# Team`n`n- @vidul: vidul@ikran.in`n  name: Vidul`n- @asha: Asha@X.com`n- @neo: neo@x.com`n"
    W "$R/TICKETS.md" ("# TICKETS`n`n- [ ] F1 $dash Free`n- [ ] F2 $dash Mine [owner: @asha]`n- [~] F3 $dash Theirs [owner: @vidul] (@cc-aaaaaa)`n" +
      "- [!] F4 $dash Stuck (blocked: x)`n- [x] F5 $dash Shipped [owner: @vidul]`n- [ ] F6 $dash Neos [owner: @neo]`n- [~] F7 $dash Working (@cc-bbbbbb)`n- [-] F8 $dash Dropped`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    $board = "$R/TICKETS.md"
    $tf = "$R/.skillator/team.md"
    function AsMe([string]$h, [scriptblock]$b) { $p = $env:SKILLATOR_ME; $env:SKILLATOR_ME = $h; try { return (& $b) } finally { $env:SKILLATOR_ME = $p } }
    # whoami: git user.email (any case) mapped through the team; SKILLATOR_ME overrides
    $msg = ErrOf whoami
    if ($msg -notmatch 'user\.email is not set') { Write-Output "FAIL: whoami with no email: [$msg]"; $script:fail = 1 }
    & git config user.email ASHA@x.com
    Eq 'whoami by email' (Run whoami) '@asha'
    Eq 'whoami by SKILLATOR_ME' (AsMe 'neo' { Run whoami }) '@neo'
    $msg = AsMe '@nobody' { ErrOf whoami }
    if ($msg -notmatch 'not in \.skillator/team\.md') { Write-Output "FAIL: SKILLATOR_ME refusal: [$msg]"; $script:fail = 1 }
    & git config user.email ghost@x.com
    $msg = ErrOf whoami
    if ($msg -notmatch 'not on the team: add ghost@x\.com to \.skillator/team\.md') { Write-Output "FAIL: whoami not on the team: [$msg]"; $script:fail = 1 }
    # F92: the session owner file (iam) wins over SKILLATOR_ME and git's email; not on the team: refused
    function AsSess([string]$sid, [string]$tag, [scriptblock]$b) {
      $p = @($env:CLAUDE_CODE_SESSION_ID, $env:SKILLATOR_SESSION); $env:CLAUDE_CODE_SESSION_ID = $sid; $env:SKILLATOR_SESSION = $tag
      try { return (& $b) } finally { $env:CLAUDE_CODE_SESSION_ID = $p[0]; $env:SKILLATOR_SESSION = $p[1] }
    }
    $msg = ErrOf iam '@vidul'
    if ($msg -notmatch 'no session tag') { Write-Output "FAIL: iam with no session tag: [$msg]"; $script:fail = 1 }
    # F109: the sid is cc-<4-char code of the raw session id>; iam records the id on line 2
    function AsMode([string]$m, [scriptblock]$b) { $p = $env:SKILLATOR_MODE; $env:SKILLATOR_MODE = $m; try { return (& $b) } finally { $env:SKILLATOR_MODE = $p } }
    $sof = "$R/.skillator/sessions/cc-o0kb.owner"
    Eq 'iam' (AsSess '0a1b-4c5d-AB12CD' '' { Run iam 'vidul' }) '@vidul owns session @cc-o0kb'
    if (-not (Test-Path -LiteralPath $sof)) { Write-Output 'FAIL: iam wrote no .skillator/sessions/cc-o0kb.owner'; $script:fail = 1 }
    if (Test-Path -LiteralPath $sof) { Eq 'owner file names the session' ([System.IO.File]::ReadAllText($sof).Split([char]10)[1]) 'session: 0a1b-4c5d-AB12CD' }
    if (@(& git status --porcelain -- .skillator).Count -ne 0) { Write-Output 'FAIL: the session file is not git-ignored'; $script:fail = 1 }
    Eq 'whoami by session file' (AsSess '0a1b-4c5d-AB12CD' '' { AsMe 'neo' { Run whoami } }) '@vidul session: @cc-o0kb  mode: direct'
    Eq 'iam by SKILLATOR_SESSION' (AsSess '' '@pi-ab12' { Run iam 'asha' }) '@asha owns session @pi-ab12'
    Eq 'whoami by SKILLATOR_SESSION' (AsSess '' '@pi-ab12' { Run whoami }) '@asha session: @pi-ab12  mode: direct'
    Eq 'another session falls back' (AsSess 'x-ffffff' '' { AsMe 'neo' { Run whoami } }) '@neo session: @cc-5qtl  mode: direct'
    # a colliding code (same file name, another id on line 2) is nobody's: falls back, never the other's owner
    W $sof "@vidul`nsession: some-other-id`n"
    Eq 'collision falls back' (AsSess '0a1b-4c5d-AB12CD' '' { AsMe 'neo' { Run whoami } }) '@neo session: @cc-o0kb  mode: direct'
    W $sof "@vidul`n"   # a pre-F109 one-line file is honoured
    Eq 'one-line owner file' (AsSess '0a1b-4c5d-AB12CD' '' { Run whoami }) '@vidul session: @cc-o0kb  mode: direct'
    Eq 'session' (AsSess '0a1b-4c5d-AB12CD' '' { AsMode 'run' { Run session } }) 'cc-o0kb run'
    Eq 'session, none' (Run session) '- direct'
    $msg = AsMode 'bogus' { ErrOf session }
    if ($msg -notmatch [regex]::Escape("SKILLATOR_MODE must be direct|agent|run|workflow, not 'bogus'")) { Write-Output "FAIL: bad mode message: [$msg]"; $script:fail = 1 }
    # the code vectors (ps1 must match sh and team.ts)
    foreach ($v in @('0a1b-4c5d-AB12CD o0kb', 'x-ab12cd nzua', 'x-ffffff 5qtl', '982c2a-ab12-cd34-EF56 baru', 'sid-1 icym', 'ab 02jn', '147ee797-591f-4b4f-98fa-687ea69de7d9 im79', '000000000000000000000000000000000000 bglc')) {
      $vv = $v.Split(' '); Eq "code $($vv[0])" (AsSess $vv[0] '' { Run session }) "cc-$($vv[1]) direct"
    }
    if (-not (AsSess 'x-ab12cd' '' { Refused iam '@nobody' })) { Write-Output 'FAIL: iam took a handle not on the team'; $script:fail = 1 }
    W $sof "@nobody`n"
    $msg = AsSess '0a1b-4c5d-AB12CD' '' { ErrOf whoami }
    if ($msg -notmatch 'session owner @nobody') { Write-Output "FAIL: session owner refusal: [$msg]"; $script:fail = 1 }
    Remove-Item -LiteralPath "$R/.skillator/sessions" -Recurse -Force
    # pick: unassigned and mine picked, another's skipped with its owner; not on the team -> only unassigned
    Eq 'pick, not on the team' (Run pick) 'you: - (not on the team: add ghost@x.com to .skillator/team.md) pick F1 skip F2 @asha skip F3 @vidul pick F4 skip F6 @neo pick F7'
    $msg = ErrOf claim F1
    if ($msg -notmatch 'add ghost@x\.com to \.skillator/team\.md') { Write-Output "FAIL: claim refusal does not say add the email: [$msg]"; $script:fail = 1 }
    & git config user.email asha@x.com
    Eq 'pick as asha' (Run pick) 'you: @asha pick F1 pick F2 skip F3 @vidul pick F4 skip F6 @neo pick F7'
    Eq 'pick given ids' (Run pick f3 F2 F9) 'you: @asha skip F3 @vidul pick F2 pick F9'
    # review: a sub-part with no row of its own is its parent's (the chain's rule: F3 holds F3a)
    Eq 'pick a sub-part' (Run pick F3a F2a F1a) 'you: @asha skip F3a @vidul pick F2a pick F1a'
    # claim (plan / dispatch): [owner: me], the box kept; mine again is no change; another's refused
    Eq 'claim F1' (Run claim F1) "- [ ] F1 $dash Free [owner: @asha]"
    Eq 'claim keeps [~]' (Run claim F7) "- [~] F7 $dash Working [owner: @asha] (@cc-bbbbbb)"
    # F106: start claims an unowned ticket to me; another's is left alone and said; mine is quiet
    W $board ([System.IO.File]::ReadAllText($board, $Utf8) + "- [ ] F9 $dash Fresh`n- [ ] F10 $dash Theirs too [owner: @vidul]`n- [ ] F11 $dash Mine too [owner: @asha]`n- [ ] F13 $dash Nobody`n")
    Commit 'asha@x.com' 'board: f106 rows'
    Eq 'F106 start claims' (Run start F9) "- [~] F9 $dash Fresh [owner: @asha]"
    Eq "F106 start, another's" (Run start F10) "- [~] F10 $dash Theirs too [owner: @vidul] note: F10 is owned by @vidul - not claimed (you: @asha)"
    Eq 'F106 start, mine' (Run start F11) "- [~] F11 $dash Mine too [owner: @asha]"
    Eq 'F106 one commit per start' (& git log -1 --format=%s) 'board: start F11'
    & git config user.email ghost@x.com
    Eq 'F106 start, not on the team' (Run start F13) "- [~] F13 $dash Nobody note: F13 not claimed - not on the team: add ghost@x.com to .skillator/team.md"
    & git config user.email asha@x.com
    # F109: with a session id every write stamps (@sid:owner:mode); a move out of [~] keeps the worker's tag (A143)
    W $board ([System.IO.File]::ReadAllText($board, $Utf8) + "- [ ] F14 $dash Fresh two`n")
    Commit 'asha@x.com' 'board: f109 row'
    Eq 'stamp on start' @(AsSess '0a1b-4c5d-AB12CD' '' { Run start F14 })[0] "- [~] F14 $dash Fresh two [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:direct)"
    if (-not (AsSess '' '@cx-next' { Refused handoff F14 cx-third })) { Write-Output 'FAIL: handoff accepted from another worker'; $script:fail = 1 }
    if (-not (AsSess '' '@cx-next' { Refused start F14 })) { Write-Output 'FAIL: start replaced an active worker'; $script:fail = 1 }
    Eq 'handoff preserves owner and stamp' (AsSess '' '@cc-o0kb' { Run handoff F14 cx-next }) "- [~] F14 $dash Fresh two [owner: @asha] [working: cx-next] [work-history: cc-o0kb] (@cc-o0kb:asha:direct)"
    if (-not (AsSess '' '@cx-third' { Refused takeover F14 --from cc-o0kb })) { Write-Output 'FAIL: takeover accepted a stale worker'; $script:fail = 1 }
    Eq 'takeover preserves worker history' (AsSess '' '@cc-o0kb' { Run takeover F14 --from cx-next }) "- [~] F14 $dash Fresh two [owner: @asha] [working: cc-o0kb] [work-history: cc-o0kb, cx-next] (@cc-o0kb:asha:direct)"
    # F238 repro: relay-morpheus's `board <ID> ~` flip (box, claim, stamp) leaves a [~] row with no [working:] -
    # the ops board's This session section counts it 0. start on that [~] row is now the claim.
    W $board ([System.IO.File]::ReadAllText($board, $Utf8) + "- [~] F260 $dash Flipped [owner: @asha] (@cc-o0kb:asha:run)`n- [ ] F261 $dash Two sessions [owner: @asha]`n")
    Commit 'asha@x.com' 'board: f238 rows'
    Eq 'F238 repro: a flipped [~] row has no holder' (Run holder F260) '- none'
    Eq 'F238 start claims a [~] row with no holder' @(AsSess '' '@cc-o0kb' { Run start F260 })[0] "- [~] F260 $dash Flipped [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:run)"
    Eq 'F238 start again is no change' @(AsSess '' '@cc-o0kb' { Run start F260 })[1] 'no change: F260 is already worked by cc-o0kb'
    Eq 'F238 start, no session tag' @(Run start F260)[1] 'no change: F260 is [~] and this session has no tag to claim it with'
    # F238 two sessions: A starts F261, records progress and stops (its heartbeat goes stale); B sees A stale
    # with its progress, start refuses and names the takeover, B takes over - history and progress kept
    $sd = (Split-Path -Parent $board) + '/.skillator/sessions'
    W "$sd/.gitignore" "*`n"; W "$sd/cx-aaaa.owner" "@asha`nsession: cx-aaaa`n"; W "$sd/cx-aaaa.live" "session: cx-aaaa`n"
    Eq 'F238 A starts' @(AsSess '' '@cx-aaaa' { Run start F261 })[0] "- [~] F261 $dash Two sessions [owner: @asha] [working: cx-aaaa] (@cx-aaaa:asha:direct)"
    Eq 'F238 A is active' (Run holder F261) 'cx-aaaa active'
    Eq 'F238 A records progress' (AsSess '' '@cx-aaaa' { Run progress F261 'abc1234 stage 2 of 3 - tests left' }) "- [~] F261 $dash Two sessions [owner: @asha] [working: cx-aaaa] [progress: abc1234 stage 2 of 3 - tests left] (@cx-aaaa:asha:direct)"
    if (-not (AsSess '' '@cx-aaaa' { Refused progress F261 'a [tag]' })) { Write-Output 'FAIL: progress took brackets'; $script:fail = 1 }
    (Get-Item -LiteralPath "$sd/cx-aaaa.live").LastWriteTime = (Get-Date).AddMinutes(-10)
    Eq 'F238 B sees A stale' (Run holder F261) 'cx-aaaa stale'
    $msg = AsSess '' '@cx-bbbb' { ErrOf start F261 }
    if ($msg -notmatch 'F261 is in progress under cx-aaaa \(stale\) - take it over: ticket-meta takeover F261 --from cx-aaaa') { Write-Output "FAIL: start refusal names the takeover: [$msg]"; $script:fail = 1 }
    if (-not (AsSess '' '@cx-bbbb' { Refused progress F261 'mine' })) { Write-Output 'FAIL: progress by a non-holder'; $script:fail = 1 }
    Eq 'F238 B took over, history and progress kept' (AsSess '' '@cx-bbbb' { Run takeover F261 --from cx-aaaa }) "- [~] F261 $dash Two sessions [owner: @asha] [working: cx-bbbb] [work-history: cx-aaaa] [progress: abc1234 stage 2 of 3 - tests left] (@cx-aaaa:asha:direct)"
    Eq 'F238 B progresses' (AsSess '' '@cx-bbbb' { Run progress F261 'def5678 done - review left' }) "- [~] F261 $dash Two sessions [owner: @asha] [working: cx-bbbb] [work-history: cx-aaaa] [progress: def5678 done - review left] (@cx-aaaa:asha:direct)"
    # Ruling (F238 #5): leaving [~] keeps [working:] as the last worker (A143) - the board labels it last
    Eq 'F238 coded keeps the last worker' (AsSess '' '@cx-bbbb' { Run coded F261 }) "- [c] F261 $dash Two sessions [owner: @asha] [working: cx-bbbb] [work-history: cx-aaaa] [progress: def5678 done - review left] (@cx-bbbb:asha:direct)"
    if (-not (AsSess '' '@cx-bbbb' { Refused progress F261 'late' })) { Write-Output 'FAIL: progress off [~]'; $script:fail = 1 }
    # F276: start / takeover / coded post to the peer bus; off = nothing; the returned rows unchanged
    W $board ([System.IO.File]::ReadAllText($board, $Utf8) + "- [ ] F276a $dash Peer post`n- [ ] F276b $dash Peer post`n- [ ] F276c $dash Peer post`n")
    Commit 'asha@x.com' 'board: f276 rows'
    $pm = Join-Path $PSScriptRoot '../../peers-uhura/scripts/peers.mjs'
    if ((Test-Path -LiteralPath $pm -PathType Leaf) -and (Find-TicketNode)) {
      $bus = @(& git rev-parse --path-format=absolute --git-common-dir)[0] + '/skillator/peers/bus.jsonl'
      Remove-Item -LiteralPath $bus -Force -ErrorAction SilentlyContinue
      function BusCount([string]$s) { if (-not (Test-Path -LiteralPath $bus)) { return 0 }; return @([IO.File]::ReadAllLines($bus) | Where-Object { $_.Contains($s) }).Count }
      function AsPeers([string]$v, [scriptblock]$b) { $p = $env:SKILLATOR_PEERS; $env:SKILLATOR_PEERS = $v; try { return (& $b) } finally { $env:SKILLATOR_PEERS = $p } }
      $o1 = [string]::Join(' ', @(AsSess '' '@cc-o0kb' { Run start F276a }))
      $o2 = [string]::Join(' ', @(AsPeers 'on' { AsSess '' '@cc-o0kb' { Run start F276b } }))
      Eq 'F276 start stdout unchanged by peers' ($o2 -creplace 'F276b', 'F276a') ($o1 -creplace 'F276b', 'F276a')
      Eq 'F276 start posts a claim' (BusCount '"kind":"claim","ticket":"F276b","text":"claimed F276b"') 1
      AsPeers 'on' { AsSess '' '@cx-next' { Run takeover F276b --from cc-o0kb } } | Out-Null
      Eq 'F276 takeover posts a handoff' (BusCount '"to":"@cc-o0kb","kind":"handoff","ticket":"F276b"') 1
      AsPeers 'on' { AsSess '' '@cx-next' { Run coded F276b } } | Out-Null
      Eq 'F276 coded posts a release' (BusCount '"kind":"release","ticket":"F276b","text":"F276b coded - released"') 1
      Eq 'F276 off posts nothing' (BusCount 'F276a') 0
      # a failed post is one stderr line; the row and the exit stand (a node that fails, first on PATH)
      W "$T/badnode/node.cmd" "@echo peers: boom>&2`r`n@exit /b 1`r`n"
      $winPS = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
      $pp = @($env:PATH, $env:SKILLATOR_PEERS, $env:SKILLATOR_SESSION, $env:TEAMS_STATUS_POSTS)
      $env:PATH = "$T/badnode;$env:PATH"; $env:SKILLATOR_PEERS = 'on'; $env:SKILLATOR_SESSION = '@cc-o0kb'; $env:TEAMS_STATUS_POSTS = 'off'
      try { $res = @(& $winPS -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath coded F276a 2>&1); $code = $LASTEXITCODE } finally { $env:PATH = $pp[0]; $env:SKILLATOR_PEERS = $pp[1]; $env:SKILLATOR_SESSION = $pp[2]; $env:TEAMS_STATUS_POSTS = $pp[3] }
      Eq 'F276 failed post: exit 0' $code 0
      Eq 'F276 failed post: the edit stands' ([IO.File]::ReadAllText($board, $Utf8).Contains("- [c] F276a $dash Peer post [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:direct)")) $true
      Eq 'F276 failed post: one stderr line' (@($res | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join '|') 'ticket-meta: peer post failed (the edit stands): boom'
      # no peers.mjs beside it (a lone copy): nothing posted, nothing said
      W "$T/f276-lone/ticket-meta.ps1" ([IO.File]::ReadAllText($PSCommandPath, $Utf8))
      $pp = @($env:SKILLATOR_PEERS, $env:SKILLATOR_SESSION, $env:TEAMS_STATUS_POSTS); $env:SKILLATOR_PEERS = 'on'; $env:SKILLATOR_SESSION = '@cc-o0kb'; $env:TEAMS_STATUS_POSTS = 'off'
      try { $res = @(& $winPS -NoProfile -ExecutionPolicy Bypass -File "$T/f276-lone/ticket-meta.ps1" start F276c 2>&1); $code = $LASTEXITCODE } finally { $env:SKILLATOR_PEERS = $pp[0]; $env:SKILLATOR_SESSION = $pp[1]; $env:TEAMS_STATUS_POSTS = $pp[2] }
      Eq 'F276 no peers.mjs: exit 0' $code 0
      Eq 'F276 no peers.mjs: stderr empty' (@($res | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ }) -join '|') ''
      Eq 'F276 no peers.mjs posts nothing' (BusCount 'F276c') 0
    }
    # F216: [~] -> [c] (coded) is the working session's own next step - stamped, no "was in progress"
    Eq 'stamp replaces, mode run' (AsSess '0a1b-4c5d-AB12CD' '' { AsMode 'run' { Run coded F14 } }) "- [c] F14 $dash Fresh two [owner: @asha] [working: cc-o0kb] [work-history: cc-o0kb, cx-next] (@cc-o0kb:asha:run)"
    Eq 'stamp replaces an old-shape tag' @(AsSess '0a1b-4c5d-AB12CD' '' { AsMode 'agent' { Run tag F7 } })[0] "- [~] F7 $dash Working [owner: @asha] (@cc-o0kb:asha:agent)"
    # A143: a move out of [~] keeps the worker's tag (F216: block is such a move; assign no longer is)
    $o = @(AsSess 'x-ffffff' '' { AsMe 'asha' { Run block F7 on review } })
    Eq "A143: a move out of [~] keeps the worker's tag" $o[0] "- [!] F7 $dash Working [owner: @asha] (blocked: on review) (@cc-o0kb:asha:agent)"
    if ([string]::Join(' ', $o) -notmatch 'F7 was in progress under @cc-o0kb:asha:agent') { Write-Output "FAIL: the warning names the new-shape tag: [$o]"; $script:fail = 1 }
    Eq "unblock keeps the worker's tag" (Run unblock F7) "- [ ] F7 $dash Working [owner: @asha] (@cc-o0kb:asha:agent)"
    Eq "assign on [ ] keeps the worker's tag" (AsMe 'asha' { Run assign F7 '@neo' }) "- [ ] F7 $dash Working [owner: @neo] (@cc-o0kb:asha:agent)"
    Eq 'stamp' (AsSess 'x-ffffff' '' { AsMe 'neo' { AsMode 'workflow' { Run stamp F7 } } }) "- [ ] F7 $dash Working [owner: @neo] (@cc-5qtl:neo:workflow)"
    Eq 'stamp, no session' (Run stamp F7) 'no change: no session tag'
    # review: a title ending in a dashless (@handle) is user text - kept, the stamp appended after it
    W $board ([System.IO.File]::ReadAllText($board, $Utf8) + "- [ ] F15 $dash Ask (@asha)`n")
    Commit 'asha@x.com' 'board: f109 dashless row'
    Eq 'dashless (@asha) title kept' (AsSess 'x-ffffff' '' { AsMe 'neo' { Run stamp F15 } }) "- [ ] F15 $dash Ask (@asha) (@cc-5qtl:neo:direct)"
    $msg = AsSess '' '@sher' { ErrOf session }
    if ($msg -notmatch [regex]::Escape("SKILLATOR_SESSION must be @<agent>-<id>, not '@sher'")) { Write-Output "FAIL: dashless SKILLATOR_SESSION message: [$msg]"; $script:fail = 1 }
    # review: a closed ticket is not claimed
    if (-not (Refused claim F8)) { Write-Output 'FAIL: claim of a closed ticket succeeded'; $script:fail = 1 }
    # O6: a done [x] is not reopened - the refusal says a failure after done is a new ticket
    $e = ErrOf claim F5
    if (-not $e.Contains('F5 is [x] (closed) - a failure after done is a new ticket naming it with [src: F5], not claim')) { Write-Output "FAIL: O6: claim of [x]: [$e]"; $script:fail = 1 }
    if ([System.IO.File]::ReadAllText($board, $Utf8) -cnotmatch "(?m)^- \[-\] F8 $dash Dropped`$") { Write-Output 'FAIL: claim wrote onto a closed ticket'; $script:fail = 1 }
    $o = [string]::Join(' ', @(Run claim F2))
    if ($o -notmatch 'no change') { Write-Output "FAIL: claim of my own ticket is not no change: [$o]"; $script:fail = 1 }
    $f80b = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    $msg = ErrOf claim F3
    if ($msg -notmatch 'F3 is owned by @vidul - only @vidul may reassign it') { Write-Output "FAIL: claim refusal: [$msg]"; $script:fail = 1 }
    # assign: a member's reassign of another's ticket refused; the owner's and the lead's accepted
    $msg = ErrOf assign F3 '@asha'
    if ($msg -notmatch 'F3 is owned by @vidul') { Write-Output "FAIL: reassign refusal: [$msg]"; $script:fail = 1 }
    # review: "assigning" another's ticket to its own owner used to reset its box. F216 Q2: assign keeps
    # the box, so it is the same owner on the same box - no change, and the board keeps every byte
    $o = [string]::Join(' ', @(Run assign F3 '@vidul'))
    if (-not $o.Contains('no change: F3 already has [owner: @vidul]')) { Write-Output "FAIL: F216: assigning a ticket to its own owner is not no change: [$o]"; $script:fail = 1 }
    $same = { param($want) [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($board)) -ceq [Convert]::ToBase64String($Utf8.GetBytes($want)) }
    if (-not (& $same $f80b)) { Write-Output 'FAIL: a refused claim or reassign changed the board'; $script:fail = 1 }
    Eq 'owner reassigns, [~] kept (Q2)' @(AsMe '@vidul' { Run assign F3 '@neo' })[0] "- [~] F3 $dash Theirs [owner: @neo] (@cc-aaaaaa)"
    Eq 'assign unowned, [!] kept (Q2)' (Run assign F4 '@vidul') "- [!] F4 $dash Stuck [owner: @vidul] (blocked: x)"
    # one lead: set when there is none; only the lead hands it over or clears it; never removed
    $teamIs = { param($want) [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($tf)) -ceq [Convert]::ToBase64String($Utf8.GetBytes($want)) }
    Eq 'team list, no lead' (Run team list) '@vidul: vidul@ikran.in (Vidul) @asha: Asha@X.com (you) @neo: neo@x.com'
    if (-not (Refused team lead '@nobody')) { Write-Output 'FAIL: team lead took someone not on the team'; $script:fail = 1 }
    Eq 'team lead -, none' (Run team lead '-') 'no change: no lead set'
    Eq 'team lead, none yet' (Run team lead '@vidul') 'lead: @vidul'
    $lead1 = "# Team`nlead: @vidul`n`n- @vidul: vidul@ikran.in`n  name: Vidul`n- @asha: Asha@X.com`n- @neo: neo@x.com`n"
    if (-not (& $teamIs $lead1)) { Write-Output 'FAIL: team lead bytes'; $script:fail = 1 }
    Eq 'team list, lead' (Run team list) '@vidul: vidul@ikran.in (Vidul) [lead] @asha: Asha@X.com (you) @neo: neo@x.com'
    $msg = ErrOf team lead '@asha'
    if ($msg -notmatch 'only the lead @vidul') { Write-Output "FAIL: hand-over refusal: [$msg]"; $script:fail = 1 }
    if (-not (Refused team lead '-')) { Write-Output 'FAIL: a member cleared the lead'; $script:fail = 1 }
    $msg = AsMe '@vidul' { ErrOf team remove '@vidul' }
    if ($msg -notmatch 'is the lead - hand the lead over first') { Write-Output "FAIL: lead removal refusal: [$msg]"; $script:fail = 1 }
    if (-not (& $teamIs $lead1)) { Write-Output 'FAIL: a refused lead change changed team.md'; $script:fail = 1 }
    $msg = ErrOf claim F6
    if ($msg -notmatch 'F6 is owned by @neo - only the lead @vidul may reassign it \(you: @asha\)') { Write-Output "FAIL: refusal does not name lead: [$msg]"; $script:fail = 1 }
    # F131: once a lead is assigned, an owner cannot reassign their own ticket - only the lead may reassign
    $msg = AsMe '@neo' { ErrOf assign F6 '@asha' }
    if ($msg -notmatch 'F6 is owned by @neo - only the lead @vidul may reassign it \(you: @neo\)') { Write-Output "FAIL: lead-only reassign refusal on owner: [$msg]"; $script:fail = 1 }
    # F131: non-lead cannot assign an unowned ticket when lead is assigned (A217: F13, not F1 - F1 is @asha's since its claim)
    $msg = AsMe '@neo' { ErrOf assign F13 '@asha' }
    if ($msg -notmatch 'lead @vidul is assigned - only the lead may assign tickets \(you: @neo\)') { Write-Output "FAIL: lead-only assign refusal on unowned: [$msg]"; $script:fail = 1 }
    Eq 'the lead reassigns' (AsMe '@vidul' { Run assign F6 '@asha' }) "- [ ] F6 $dash Neos [owner: @asha]"
    # --- F135: tester tag & assign-tester open to all users (even with lead assigned)
    Eq 'non-lead assigns tester' (AsMe '@neo' { Run assign-tester F6 '@asha' }) "- [ ] F6 $dash Neos [owner: @asha] [tester: @asha]"
    Eq 'non-lead reassigns tester' (AsMe '@neo' { Run assign-tester F6 '@vidul' }) "- [ ] F6 $dash Neos [owner: @asha] [tester: @vidul]"
    $sameTester = [string]::Join(' ', @(AsMe '@neo' { Run assign-tester F6 '@vidul' }))
    if ($sameTester -notmatch 'no change') { Write-Output "FAIL: same-tester did not say no change: [$sameTester]"; $script:fail = 1 }
    if (-not (Refused assign-tester F6 '@nobody')) { Write-Output 'FAIL: assign-tester accepted an unknown handle'; $script:fail = 1 }
    W $board "- [ ] F70 $dash Tag order [app: web] [decide: @asha] [owner: @vidul] [by: @vidul]`n"
    Eq 'tester tag order' (Run assign-tester F70 '@neo') "- [ ] F70 $dash Tag order [app: web] [decide: @asha] [owner: @vidul] [tester: @neo] [by: @vidul]"
    # --- F178: [session: <code>] beside [owner:], open to anyone, the box kept; again replaces, - clears
    Eq 'assign-session' (AsMe '@neo' { Run assign-session F70 'cc-1ir0' }) "- [ ] F70 $dash Tag order [app: web] [decide: @asha] [owner: @vidul] [session: cc-1ir0] [tester: @neo] [by: @vidul]"
    Eq 'assign-session replaces' (Run assign-session F70 '@CC-2abc') "- [ ] F70 $dash Tag order [app: web] [decide: @asha] [owner: @vidul] [session: cc-2abc] [tester: @neo] [by: @vidul]"
    Eq 'assign-session same' (Run assign-session F70 'cc-2abc') "- [ ] F70 $dash Tag order [app: web] [decide: @asha] [owner: @vidul] [session: cc-2abc] [tester: @neo] [by: @vidul] no change: F70 already has [session: cc-2abc]"
    if (-not (Refused assign-session F70 'cc 1')) { Write-Output 'FAIL: assign-session took a code with a blank'; $script:fail = 1 }
    if (-not (Refused assign-session F70 'nodash')) { Write-Output 'FAIL: assign-session took a code with no dash'; $script:fail = 1 }
    if (-not (Refused assign-session F70 '@@cc-x')) { Write-Output 'FAIL: assign-session took a code with two @'; $script:fail = 1 }
    Eq 'assign-session clears' (Run assign-session F70 '-') "- [ ] F70 $dash Tag order [app: web] [decide: @asha] [owner: @vidul] [tester: @neo] [by: @vidul]"
    Eq 'assign-session clear, none' (Run assign-session F70 '-') "- [ ] F70 $dash Tag order [app: web] [decide: @asha] [owner: @vidul] [tester: @neo] [by: @vidul] no change: F70 has no [session:]"
    # A238: exercise the Windows -File argument parser against this fixture.
    $winPS = if ([Environment]::OSVersion.Platform -eq 'Win32NT') { Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe' }
    if ($winPS -and (Test-Path -LiteralPath $winPS -PathType Leaf)) {
      $null = Run assign-session F70 'cc-2abc'
      & $winPS -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath assign-session F70 -clear | Out-Null
      Eq 'assign-session -File clear exit' $LASTEXITCODE 0
      Eq 'assign-session -File cleared the tag' ([IO.File]::ReadAllText($board).Contains('[session: cc-2abc]')) $false
    }
    Eq 'hand-over' (AsMe '@vidul' { Run team lead 'asha' }) 'lead: @asha'
    Eq 'one lead line' @(([System.IO.File]::ReadAllText($tf)) -split "`n" | Where-Object { $_ -match '^lead:' }).Count '1'
    Eq 'team lead same' (Run team lead '@asha') 'no change: @asha is already the lead'
    Eq 'team lead - by the lead' (Run team lead '-') 'lead cleared'
    if ($winPS -and (Test-Path -LiteralPath $winPS -PathType Leaf)) {
      Eq 'team lead set for -File clear' (Run team lead '@asha') 'lead: @asha'
      Eq 'team lead -File clear' (& $winPS -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath team lead -clear) 'lead cleared'
    }
    if ([System.IO.File]::ReadAllText($tf) -match '(?m)^lead:') { Write-Output 'FAIL: team lead - left a lead line'; $script:fail = 1 }
    # review: the lead matched without case; a lead line naming no member is no lead
    W $tf "# Team`nlead: @Vidul`n`n- @vidul: vidul@ikran.in`n- @asha: Asha@X.com`n"
    if (-not (AsMe '@vidul' { Refused team remove '@vidul' })) { Write-Output 'FAIL: the lead was removed (its lead line in another case)'; $script:fail = 1 }
    W $tf "# Team`nlead: @ghost`n`n- @vidul: vidul@ikran.in`n- @asha: Asha@X.com`n"
    Eq 'a lead not on the team is no lead' (Run team lead '@asha') 'lead: @asha'
    Eq 'one lead line, replaced' @(([System.IO.File]::ReadAllText($tf)) -split "`n" | Where-Object { $_ -match '^lead:' }) 'lead: @asha'
    # no heading, CRLF: the lead line comes in under a new # Team heading, CRLF kept
    W $tf "- @asha: asha@x.com`r`n"
    Eq 'team lead, no heading' (Run team lead '@asha') 'lead: @asha'
    if (-not (& $teamIs "# Team`r`n`r`nlead: @asha`r`n`r`n- @asha: asha@x.com`r`n")) { Write-Output 'FAIL: team lead with no heading, CRLF'; $script:fail = 1 }

    # --- F81: reconcile - read-only proposals from the board, its commits and run stages
    $K = "$T/f81"
    Init-Repo $K
    W "$K/TICKETS.md" ("# TICKETS`n`n- [!] F1 $dash Waits on F2 (blocked: F2 lands first)`n- [x] F2 $dash Shipped`n" +
      "- [!] F3 $dash Waits on F4 (blocked: F4)`n- [ ] F4 $dash Open, no evidence`n- [!] F5 $dash Waits on a vendor (blocked: the vendor fix)`n" +
      "- [ ] F6 $dash Committed`n- [~] F7 $dash Stage failed`n- [~] F8 $dash Stage stale`n- [~] F9 $dash Stage landed`n" +
      "- [ ] F10 $dash Pairing screen, needs an owner live look on the phone`n- [~] F11 $dash Held (@cc-aaaaaa)`n- [ ] F12 $dash Logged only`n" +
      "- [!] F13 $dash Waits on F4, then a release build (blocked: F4)`n- [~] F14 $dash Stage in flight, then a release build`n" +
      "- [~] F15 $dash Stage failed, retry queued`n- [ ] F16 $dash Named in passing only`n")
    W "$K/.skillator/run-0001-x.md" ("# RUN-0001 - x`n`n## Stages`n| # | stage | state | owner | heartbeat | landed |`n|---|-------|-------|-------|-----------|--------|`n" +
      "| 1 | F7 thing | ! | build:opus | 2026-10-25T10:00Z | - |`n| 2 | F8 thing | ~ | build:opus | 2020-01-01T00:00Z | - |`n" +
      "| 3 | F9 thing | x | build:opus | 2026-10-25T10:00Z | abc1234 |`n| 4 | F14 thing | ~ | build:opus | 2099-01-01T00:00Z | - |`n" +
      "| 5 | F15 thing | ! | build:opus | 2026-10-25T10:00Z | - |`n| 6 | F15 retry |   | - | - | - |`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    Commit 'vidul@ikran.in' 'F6: half of it' 'a.txt'
    Commit 'vidul@ikran.in' 'board: F12 logged' 'b.txt'
    Commit 'vidul@ikran.in' 'F10: built' 'c.txt'
    Commit 'vidul@ikran.in' 'F11: working' 'd.txt'
    $s6 = [string](@(& git rev-parse --short HEAD~3)[0]); $s10 = [string](@(& git rev-parse --short HEAD~1)[0])
    # review: an open blocker, a stage in flight, a queued retry and a passing mention propose nothing
    Commit 'vidul@ikran.in' 'F13: built' 'e.txt'
    Commit 'vidul@ikran.in' 'F14: half of it' 'f.txt'
    Commit 'vidul@ikran.in' 'Merge the run branch, F16 in passing' 'g.txt'
    $f81a = $Utf8.GetString([System.IO.File]::ReadAllBytes("$K/TICKETS.md"))
    $want81 = @("F1 [!] -> [ ]  blocked on F2, now done",
      "F5 [!] -> [!]  evidence unclear: blocked on 'the vendor fix', no ticket to check",
      "F6 [ ] -> [~]  1 commit names it, newest $s6",
      "F7 [~] -> [!]  RUN-0001 stage 1 failed",
      "F8 [~] -> [!]  RUN-0001 stage 2 stale, last heartbeat 2020-01-01T00:00Z",
      "F9 [~] -> [c]  RUN-0001 stage 3 landed abc1234 - verify-shifu next",
      "F10 [ ] -> [~]  code landed in $s10; the owner must confirm: a live check")
    $got81 = [string]::Join("`n", @(Run reconcile))
    if ($got81 -cne [string]::Join("`n", $want81)) { Write-Output "FAIL: reconcile proposals: [$got81]"; $script:fail = 1 }
    if ($Utf8.GetString([System.IO.File]::ReadAllBytes("$K/TICKETS.md")) -cne $f81a) { Write-Output 'FAIL: reconcile wrote the board'; $script:fail = 1 }
    if (Test-Path -LiteralPath "$K/TICKETS.md.lock") { Write-Output 'FAIL: reconcile left a board lock'; $script:fail = 1 }
    Eq 'reconcile given ids' (Run reconcile f6 F4) "F6 [ ] -> [~]  1 commit names it, newest $s6"
    Eq 'reconcile, nothing' (Run reconcile F4 F11 F12) 'no change: nothing to reconcile'
    # review: from a run worktree, a commit on its branch is not main's
    & git worktree add -q -b side "$T/f81w" 2>$null | Out-Null
    Set-Location -LiteralPath "$T/f81w"
    Commit 'vidul@ikran.in' 'F4: on a branch' 'h.txt'
    Eq 'reconcile from a worktree' (Run reconcile F4) 'no change: nothing to reconcile'
    Set-Location -LiteralPath $K
    # the writers the pane applies [ ] and [~] with: unblock ([!] -> [ ], note dropped), start ([ ] -> [~])
    Eq 'unblock' (Run unblock F1) "- [ ] F1 $dash Waits on F2"
    if (-not (Refused unblock F4)) { Write-Output 'FAIL: unblock took a ticket that is not [!]'; $script:fail = 1 }
    Eq 'start' (Run start F6) "- [~] F6 $dash Committed"
    if (-not (Refused start F5)) { Write-Output 'FAIL: start took a ticket that is not [ ] or [~]'; $script:fail = 1 }

    # --- solo, non-monorepo: no workspace folders, no team.md
    $S = "$T/solo"
    Init-Repo $S
    W "$S/package.json" "{ `"name`": `"solo`" }`n"
    W "$S/TICKETS.md" "# TICKETS`n`n- [ ] F1 $dash Thing (@cc-dddddd)`n"
    Commit 'vidul@ikran.in' 'F1: thing' 'src/a.js'
    Eq 'solo apps' (Run apps) ''
    Eq 'solo apps-of' (Run apps-of F1) ''
    Eq 'solo by' (Run by F1) ''
    if (-not (Refused assign F1 '@vidul')) { Write-Output 'FAIL: assign worked with no team.md'; $script:fail = 1 }
    # F80: no team.md behaves as before - every ticket picked, a claim changes nothing
    & git config user.email vidul@ikran.in
    Eq 'solo pick' (Run pick) 'you: - (no .skillator/team.md: every ticket) pick F1'
    Eq 'solo claim' (Run claim F1) 'no change: no .skillator/team.md - nothing to claim'
    if (-not (Refused whoami)) { Write-Output 'FAIL: whoami answered with no team.md'; $script:fail = 1 }
    Eq 'F106 solo start, no owner' (Run start F1) "- [~] F1 $dash Thing (@cc-dddddd)"
    Eq 'stamp with no team' (AsSess '0a1b-4c5d-AB12CD' '' { Run stamp F1 }) "- [~] F1 $dash Thing (@cc-o0kb:-:direct)"
    Eq 'solo tag' (Run tag F1) "- [~] F1 $dash Thing (@cc-o0kb:-:direct)"
    Eq 'bad mode, no session: nothing stamped, nothing refused' (AsMode 'bogus' { Run tag F1 }) "- [~] F1 $dash Thing (@cc-o0kb:-:direct)"

    # --- F66: the opt-in Teams status post runs after a successful edit and never
    # fails it; off (the default) it never runs. The Workflows URL is loopback port 1:
    # the post fails at once, offline - nothing reaches Teams. A child process: the
    # post is the script's own last step, after the edit is printed.
    if ((Get-Command node -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot '../../teams-uhura/scripts/team.mjs'))) {
      W "$T/teams.json" "{ `"token`": `"dG9rZW4=`", `"workflowUrl`": `"https://127.0.0.1:1/x`", `"port`": 3978, `"statusPosts`": true }`n"
      W "$S/TICKETS.md" "# TICKETS`n`n- [^] F7 $dash Seven`n- [ ] F8 $dash Eight`n- [c] F10 $dash Ten`n- [ ] F11 $dash Eleven`n"
      $saved = @($env:SKILLATOR_TEAMS_CONFIG, $env:TEAMS_STATUS_POSTS)
      $env:SKILLATOR_TEAMS_CONFIG = "$T/teams.json"
      $child = { param($c) $env:TEAMS_STATUS_POSTS = $c[0]; & powershell -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath @($c[1..($c.Count - 1)]) 2> "$T/err" > "$T/out"; return $LASTEXITCODE }
      $code = & $child @('', 'done', 'F7', 'shipped')
      Eq 'F66 done with a failing post exits 0' $code '0'
      if ([System.IO.File]::ReadAllText("$S/TICKETS.md") -notmatch "(?m)^- \[x\] F7 $dash Seven") { Write-Output 'FAIL: F66 done with a failing post did not edit'; $script:fail = 1 }
      $err = [System.IO.File]::ReadAllText("$T/err")
      if ($err -notmatch 'teams status post failed \(the edit stands\)') { Write-Output "FAIL: F66 failing post not said: $err"; $script:fail = 1 }
      [void](& $child @('on', 'verify', 'F10', 'pass', 'green'))
      if ([System.IO.File]::ReadAllText("$T/err") -notmatch 'teams status post failed \(the edit stands\)') { Write-Output 'FAIL: verify did not post its status'; $script:fail = 1 }
      $code = & $child @('off', 'block', 'F8', 'creds')
      Eq 'F66 posts off exits 0' $code '0'
      if ([System.IO.File]::ReadAllText("$T/err") -match 'teams') { Write-Output 'FAIL: F66 posts off still posted'; $script:fail = 1 }
      W "$T/teams.json" "{ `"token`": `"dG9rZW4=`", `"workflowUrl`": `"https://127.0.0.1:1/x`", `"port`": 3978, `"statusPosts`": false }`n"
      [void](& $child @('', 'defer', 'F11', 'later'))
      if ([System.IO.File]::ReadAllText("$T/err") -match 'teams') { Write-Output 'FAIL: F66 statusPosts false still posted'; $script:fail = 1 }
      # A151: the post never starts a node the repo supplies - not through '.' on PATH
      # nor an absolute PATH entry inside the repo; the real node still posts (and fails,
      # offline). NoDefaultCurrentDirectoryInExePath cleared: Windows' cwd search on.
      $sp = @($env:Path, $env:NoDefaultCurrentDirectoryInExePath)
      Remove-Item Env:NoDefaultCurrentDirectoryInExePath -ErrorAction SilentlyContinue
      [void](New-Item -ItemType Directory -Force "$S/bin")
      foreach ($d in @($S, "$S/bin")) {
        foreach ($f in @('node.cmd', 'node.bat')) { W "$d/$f" "@echo PLANTED>`"$S\planted`"`r`n" }
        W "$d/node" "#!/bin/sh`necho PLANTED > planted`n"
      }
      foreach ($p in @('.', (Resolve-Path -LiteralPath "$S/bin").Path)) {
        W "$S/TICKETS.md" "# TICKETS`n`n- [^] F9 $dash Nine`n"
        Remove-Item -LiteralPath "$S/planted" -ErrorAction SilentlyContinue
        $env:Path = "$p;$($sp[0])"
        [void](& $child @('on', 'done', 'F9', 'x'))
        $env:Path = $sp[0]
        if (Test-Path -LiteralPath "$S/planted") { Write-Output "FAIL: A151 PATH ${p}: a node planted in the repo ran"; $script:fail = 1 }
        $err = [System.IO.File]::ReadAllText("$T/err")
        if ($err -notmatch 'teams status post failed \(the edit stands\)') { Write-Output "FAIL: A151 PATH ${p}: the real node did not post: $err"; $script:fail = 1 }
      }
      if ($null -ne $sp[1]) { $env:NoDefaultCurrentDirectoryInExePath = $sp[1] }
      Remove-Item -LiteralPath "$S/bin", "$S/node.cmd", "$S/node.bat", "$S/node", "$S/planted" -Recurse -Force -ErrorAction SilentlyContinue
      $env:SKILLATOR_TEAMS_CONFIG = $saved[0]; $env:TEAMS_STATUS_POSTS = $saved[1]
    }

    # --- B3: every edit keeps the board's line endings byte for byte - a CRLF
    # board stays CRLF, an LF board stays LF
    $C = "$T/crlf"
    Init-Repo $C
    W "$C/.skillator/team.md" "- @vidul: vidul@ikran.in`r`n- @asha: asha@x.com`r`n"
    Commit 'vidul@ikran.in' 'F4: four' 'src/a.js'
    foreach ($nl in @("`r`n", "`n")) {
      $name = 'lf'; if ($nl -ceq "`r`n") { $name = 'crlf' }
      W "$C/TICKETS.md" ("# TICKETS$nl$nl- [ ] F1 $dash One$nl- [ ] F2 $dash Two$nl" +
        "- [?] F3 $dash Three [decide: @asha]$nl- [ ] F4 $dash Four$nl")
      Run assign F1 '@vidul' | Out-Null
      Run decide F2 '@asha' | Out-Null
      Run decided F3 | Out-Null
      Run tag F4 | Out-Null
      $want = ("# TICKETS$nl$nl- [ ] F1 $dash One [owner: @vidul]$nl- [?] F2 $dash Two [decide: @asha]$nl" +
        "- [ ] F3 $dash Three$nl- [ ] F4 $dash Four [by: @vidul]$nl")
      if ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$C/TICKETS.md")) -cne [Convert]::ToBase64String($Utf8.GetBytes($want))) {
        Write-Output "FAIL: $name board line endings or bytes"; $script:fail = 1
      }
    }

    # --- B52: example tags in a ticket's own words - backticked, or bare mid-text - are text. Tags
    # count only in the line's tag area (the trailing run of tags, notes and handles); writes go there.
    Init-Repo "$T/b52"
    $R = "$T/b52"; $board = "$R/TICKETS.md"
    & git config user.email asha@x.com
    W "$R/.skillator/team.md" "- @asha: asha@x.com`n- @vidul: vidul@x.com`n"
    W $board ("- [ ] F401 $dash Backticked ``[owner: @vidul]`` and ``[working: cc-zzzz]`` stay text. More words [app: web]`n" +
      "- [ ] F402 $dash The ticket's [live-tester: @x] and [owner: @vidul] rule, then more words [app: web]`n" +
      "- [~] F403 $dash Holder text says [working: cc-zzzz] here [owner: @asha]`n" +
      "- [%] F404 $dash Says [verified: PASS 2026-01-01] in text [app: web]`n")
    Commit 'asha@x.com' 'board: b52 rows'
    Eq 'B52 start: the backticked owner and worker are text' @(AsSess '' '@cc-o0kb' { Run start F401 })[0] `
      "- [~] F401 $dash Backticked ``[owner: @vidul]`` and ``[working: cc-zzzz]`` stay text. More words [app: web] [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:direct)"
    Eq 'B52 pick: a mid-text owner is not the owner' (Run pick F402) 'you: @asha pick F402'
    Eq 'B52 assign: written to the tag area' (Run assign F402 '@asha') `
      "- [ ] F402 $dash The ticket's [live-tester: @x] and [owner: @vidul] rule, then more words [app: web] [owner: @asha]"
    Eq 'B52 holder: a mid-text worker holds nothing' (Run holder F403) '- none'
    if (-not (Refused verify F404 pass ok)) { Write-Output 'FAIL: B52: a [verified:] example in the text let a re-verify through'; $script:fail = 1 }

    # --- F82: a stale board is never written. Behind the upstream with a local commit:
    # refused (exit 2), the board as it was; behind and clean: fast-forwarded, then written.
    & git init -q --bare "$T/f82up.git" 2>$null | Out-Null
    & git clone -q "$T/f82up.git" "$T/f82" 2>$null | Out-Null
    Set-Location -LiteralPath "$T/f82"
    W "$T/f82/TICKETS.md" "- [ ] F1 $dash One`n"
    & git add -A 2>$null | Out-Null; & git commit -qm init 2>$null | Out-Null; & git push -q -u origin HEAD 2>$null | Out-Null
    & git clone -q "$T/f82up.git" "$T/f82b" 2>$null | Out-Null
    W "$T/f82b/o.txt" "o`n"
    & git -C "$T/f82b" add -A 2>$null | Out-Null; & git -C "$T/f82b" commit -qm other 2>$null | Out-Null; & git -C "$T/f82b" push -q 2>$null | Out-Null
    W "$T/f82/l.txt" "l`n"
    & git add -A 2>$null | Out-Null; & git commit -qm local 2>$null | Out-Null
    $was = [System.IO.File]::ReadAllBytes("$T/f82/TICKETS.md")
    $script:Refused = $false
    $env:BOARD_FRESH_FETCH_S = '120'   # A298: a slow computer is no failed fetch
    $orig = [Console]::Error; [Console]::SetError([System.IO.TextWriter]::Null)
    try { $msg = ErrOf start F1 } finally { [Console]::SetError($orig) }
    if (-not $script:Refused -or $msg -notmatch 'board was not written' -or
        [Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$T/f82/TICKETS.md")) -cne [Convert]::ToBase64String($was)) {
      Write-Output "FAIL: F82 stale board written or not refused: $msg"; $script:fail = 1
    }
    $script:Refused = $false
    & git reset -q --hard HEAD~1 2>$null | Out-Null
    $orig = [Console]::Error; [Console]::SetError([System.IO.TextWriter]::Null)
    try { $got = Run start F1 } finally { [Console]::SetError($orig) }
    Eq 'F82: behind and clean - fast-forwarded, then written' $got "- [~] F1 $dash One"
    Eq 'F82: written on the upstream''s tip, committed' (& git log -2 --format=%s) 'board: start F1 other'
    Remove-Item Env:\BOARD_FRESH_FETCH_S
    # A305: another write, or a lock lost to a breaker, between our read and our write (a Get-Worker
    # that does it): refused and said, the other's work kept - never a success that is not there.
    foreach ($w in @('board', 'lock')) {
      W "$T/f82/TICKETS.md" "- [~] F1 $dash One`n"
      $msg = & {
        function Get-Worker([string]$line) {
          if ($w -ceq 'board') { [System.IO.File]::AppendAllText("$T/f82/TICKETS.md", "- [ ] F2 - other`n") } else { [System.IO.File]::WriteAllText("$T/f82/TICKETS.md.lock", "4242 sh MINGW`n"); [System.IO.File]::SetLastWriteTimeUtc("$T/f82/TICKETS.md.lock", [DateTime]'2020-01-01') }
          return ''
        }
        ErrOf coded F1
      }
      $now = [System.IO.File]::ReadAllText("$T/f82/TICKETS.md", $Utf8)
      if ($msg -notmatch 'nothing was written, run it again' -or -not $now.StartsWith("- [~] F1 $dash One`n")) { Write-Output "FAIL: A305 ($w): wrote after another program had the board: [$msg] $now"; $script:fail = 1 }
      if ($w -ceq 'board') { if (-not $now.Contains('F2 - other')) { Write-Output "FAIL: A305: the other write is gone: $now"; $script:fail = 1 } }
      elseif (-not (Test-Path -LiteralPath "$T/f82/TICKETS.md.lock")) { Write-Output "FAIL: A305: the breaker's lock is gone"; $script:fail = 1 }
      elseif ([System.IO.File]::GetLastWriteTimeUtc("$T/f82/TICKETS.md.lock").Year -ne 2020) { Write-Output "FAIL: A290: a loser renewed the breaker's lock"; $script:fail = 1 }
      Remove-Item -LiteralPath "$T/f82/TICKETS.md.lock" -Force -ErrorAction SilentlyContinue
    }
    & git checkout -q '--' TICKETS.md 2>$null | Out-Null

    # F247: the pre-commit priority hook (priority-hook.sh runs under Git for Windows' sh); the
    # real queue.mjs, and a HOME with no plugin caches.
    $qmp = Join-Path $PSScriptRoot '../../queue-jarvis/scripts/queue.mjs'
    if ((Test-Path -LiteralPath $qmp -PathType Leaf) -and (Get-Command node -ErrorAction SilentlyContinue)) {
      $qm = ((Resolve-Path -LiteralPath $qmp).Path) -replace '\\', '/'
      $savedHk = @($env:HOME, $env:SKILLATOR_QUEUE_MJS, $env:SKILLATOR_PRIORITY_HOOK)
      New-Item -ItemType Directory -Force -Path "$T/f247home" | Out-Null
      Init-Repo "$T/f247"
      $hd = "$T/f247/.git/hooks"
      function HookCommit([string]$m) {
        $o = & git -c user.name=t -c user.email=t@t.invalid -c commit.gpgsign=false commit -q -m $m 2>&1
        return @{ rc = $LASTEXITCODE; out = (@($o | ForEach-Object { [string]$_ }) -join "`n") }
      }
      function Row([string]$id) { return (@(& git show HEAD:TICKETS.md) | Where-Object { $_ -like "* $id *" }) }
      $env:HOME = "$T/f247home"; $env:SKILLATOR_QUEUE_MJS = $qm
      $hookLine = '# >>> skillator priority hook >>>'
      Eq 'F247 (a) status before' (Run hook status) 'priority hook: not installed'
      Eq 'F247 (a) install into no pre-commit' (Run hook install) 'priority hook: installed'
      $pc = [System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8)
      if (-not $pc.Contains($hookLine) -or -not $pc.Contains('# <<< skillator priority hook <<<') -or -not (Test-Path -LiteralPath "$hd/skillator-priority-hook.sh")) {
        Write-Output 'FAIL: F247 (a): block or script missing'; $script:fail = 1
      }
      Eq 'F247 (a) status after' (Run hook status) 'priority hook: installed'
      Eq 'F247 (b) install twice' (Run hook install) 'priority hook: refreshed'
      Eq 'F247 (b) one block' (@([System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8) -split "`n") | Where-Object { $_ -ceq $hookLine }).Count '1'
      W "$T/f247/TICKETS.md" "- [ ] F1 $dash base [priority: P2]`n  - [ ] F1a $dash existing subtask`n"
      $env:SKILLATOR_PRIORITY_HOOK = 'off'
      & git add TICKETS.md 2>$null | Out-Null; $null = HookCommit 'base'
      $env:SKILLATOR_PRIORITY_HOOK = $savedHk[2]
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F9 $dash x`n  - [ ] F9a $dash See [priority: P1] for an example`n  - [v] F9b $dash legacy testing`n  - [ ] F9c $dash hand ranked [priority: P1] (reason)`n")
      & git add TICKETS.md 2>$null | Out-Null; $null = HookCommit 'd'
      Eq 'F247 (d) unranked row ranked in the commit' (Row 'F9') "- [ ] F9 $dash x [priority: P3] [priority-rule: default]"
      Eq 'F247 (d) existing indented row untouched' (Row 'F1a') "  - [ ] F1a $dash existing subtask"
      Eq 'F247 (d) priority example is prose' (Row 'F9a') "  - [ ] F9a $dash See [priority: P1] for an example [priority: P3] [priority-rule: default]"
      Eq 'F247 (d) legacy testing subtask ranked' (Row 'F9b') "  - [v] F9b $dash legacy testing [priority: P3] [priority-rule: default]"
      Eq 'F247 (d) trailing hand-set priority untouched' (Row 'F9c') "  - [ ] F9c $dash hand ranked [priority: P1] (reason)"
      Eq 'F247 (d) tree clean after' (& git status --porcelain) ''
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F10 $dash y [priority: P1]`n")
      & git add TICKETS.md 2>$null | Out-Null; $null = HookCommit 'e'
      Eq 'F247 (e) hand-set priority untouched' (Row 'F10') "- [ ] F10 $dash y [priority: P1]"
      W "$T/f247/.skillator/priority-rules.md" "- P1: app=zzapp`n"
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F11 $dash a ruled row [app: zzapp]`n")
      & git add TICKETS.md 2>$null | Out-Null; $null = HookCommit 'f'
      if ((Row 'F11') -notlike '*`[priority: P1`]*') { Write-Output 'FAIL: F247 (f): the rule did not win'; $script:fail = 1 }
      Remove-Item -LiteralPath "$T/f247/.skillator/priority-rules.md" -Force
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F12 $dash unstaged case`n")
      & git add TICKETS.md 2>$null | Out-Null
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F13 $dash extra unstaged`n")
      $r = HookCommit 'g'
      Eq 'F247 (g) commit succeeds' ([string]$r.rc) '0'
      Eq 'F247 (g) row left unranked' (Row 'F12') "- [ ] F12 $dash unstaged case"
      if ($r.out -notlike '*skillator priority hook: TICKETS.md has unstaged edits*') { Write-Output "FAIL: F247 (g): no message [$($r.out)]"; $script:fail = 1 }
      Eq 'F247 (g) the unstaged edit stays unstaged' (& git status --porcelain) ' M TICKETS.md'
      & git add TICKETS.md 2>$null | Out-Null; $null = HookCommit 'g2'
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F14 $dash no queue`n")
      & git add TICKETS.md 2>$null | Out-Null
      $env:SKILLATOR_QUEUE_MJS = "$T/nowhere/queue.mjs"
      $r = HookCommit 'h'
      $env:SKILLATOR_QUEUE_MJS = $qm
      Eq 'F247 (h) commit succeeds without queue.mjs' ([string]$r.rc) '0'
      Eq 'F247 (h) row unranked' (Row 'F14') "- [ ] F14 $dash no queue"
      if ($r.out -notlike '*skillator priority hook: queue.mjs not found - F14 left unranked*') { Write-Output "FAIL: F247 (h): no message [$($r.out)]"; $script:fail = 1 }
      # a queue.mjs carried by the repo itself is never run (no env opt-in, no installed copy)
      W "$T/f247/plugin/skills/queue-jarvis/scripts/queue.mjs" "import fs from 'fs'; fs.writeFileSync('$($T -replace '\\', '/')/f247-marker', 'ran');`n"
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F16 $dash own queue`n")
      & git add TICKETS.md 2>$null | Out-Null
      $env:SKILLATOR_QUEUE_MJS = ''
      $r = HookCommit 'own'
      $env:SKILLATOR_QUEUE_MJS = $qm
      Eq 'F247 repo-carried queue.mjs: commit succeeds' ([string]$r.rc) '0'
      if (Test-Path -LiteralPath "$T/f247-marker") { Write-Output 'FAIL: F247: the repo''s own queue.mjs was run'; $script:fail = 1 }
      Eq 'F247 repo-carried queue.mjs: row unranked' (Row 'F16') "- [ ] F16 $dash own queue"
      Remove-Item -LiteralPath "$T/f247/plugin" -Recurse -Force
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F15 $dash off`n")
      & git add TICKETS.md 2>$null | Out-Null
      $env:SKILLATOR_PRIORITY_HOOK = 'off'; $null = HookCommit 'off'; Remove-Item Env:\SKILLATOR_PRIORITY_HOOK -ErrorAction SilentlyContinue
      Eq 'F247 off skips' (Row 'F15') "- [ ] F15 $dash off"
      $null = Run hook uninstall
      W "$hd/pre-commit" "#!/bin/sh`necho mine`n"
      Eq 'F247 (c) install beside an existing pre-commit' (Run hook install) 'priority hook: installed'
      $pcl = @([System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8) -split "`n")
      Eq 'F247 (c) own line kept, first' $pcl[1] 'echo mine'
      if ($pcl -cnotcontains $hookLine) { Write-Output 'FAIL: F247 (c): block not appended'; $script:fail = 1 }
      Eq 'F247 (i) uninstall' (Run hook uninstall) 'priority hook: not installed'
      Eq 'F247 (i) other line kept' ([System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8).Replace("`n", '|')) '#!/bin/sh|echo mine|'
      if (Test-Path -LiteralPath "$hd/skillator-priority-hook.sh") { Write-Output 'FAIL: F247 (i): script left'; $script:fail = 1 }
      W "$hd/pre-commit" "#!/bin/sh`necho mine`nexit 0`n"; $null = Run hook install
      Eq 'F247 install before a trailing exit' ([System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8) -split "`n")[1] $hookLine
      $null = Run hook uninstall
      Eq 'F247 uninstall leaves the exit hook as it was' ([System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8).Replace("`n", '|')) '#!/bin/sh|echo mine|exit 0|'
      Remove-Item -LiteralPath "$hd/pre-commit" -Force; $null = Run hook install; $null = Run hook uninstall
      if (Test-Path -LiteralPath "$hd/pre-commit") { Write-Output 'FAIL: F247: a shebang-only pre-commit was kept'; $script:fail = 1 }
      # a husky-style pre-commit ending in exec: the block goes right after the shebang
      W "$hd/pre-commit" "#!/bin/sh`nexec echo hi`n"; $null = Run hook install
      Eq 'F247 install before a trailing exec' ([System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8) -split "`n")[1] $hookLine
      $null = Run hook uninstall
      Eq 'F247 uninstall leaves the exec hook as it was' ([System.IO.File]::ReadAllText("$hd/pre-commit", $Utf8).Replace("`n", '|')) '#!/bin/sh|exec echo hi|'
      Remove-Item -LiteralPath "$hd/pre-commit" -Force
      # the newest cache by version (4.10.0 over 4.9.0), not lexical order
      $tm = $T -replace '\\', '/'
      foreach ($v in @('4.9.0', '4.10.0')) {
        W "$T/f247vh/.claude/plugins/cache/skillator/skillator/$v/skills/queue-jarvis/scripts/queue.mjs" "import fs from 'fs'; fs.writeFileSync('$tm/f247-ran-$v', 'x');`n"
      }
      $null = Run hook install
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F17 $dash cache pick`n")
      & git add TICKETS.md 2>$null | Out-Null
      $env:HOME = "$T/f247vh"; $env:SKILLATOR_QUEUE_MJS = ''
      $null = HookCommit 'cache'
      $env:HOME = "$T/f247home"; $env:SKILLATOR_QUEUE_MJS = $qm
      if (-not (Test-Path -LiteralPath "$T/f247-ran-4.10.0") -or (Test-Path -LiteralPath "$T/f247-ran-4.9.0")) { Write-Output 'FAIL: F247: the newest cached queue.mjs (4.10.0) did not win'; $script:fail = 1 }
      # a path-only commit: the real index ends clean too (post-commit step)
      $cur = [System.IO.File]::ReadAllText("$T/f247/TICKETS.md", $Utf8)
      W "$T/f247/TICKETS.md" ($cur + "- [ ] F18 $dash path only`n")
      $o = & git -c user.name=t -c user.email=t@t.invalid -c commit.gpgsign=false commit -q -m po -o -- TICKETS.md 2>&1
      Eq 'F247 path-only commit: ranked in HEAD' (Row 'F18') "- [ ] F18 $dash path only [priority: P3] [priority-rule: default]"
      Eq 'F247 path-only commit: the real index is clean' (& git status --porcelain TICKETS.md) ''
      # a linked worktree: its own board is ranked, the main checkout's is not touched
      & git worktree add -q "$T/f247wt" -b f247wt 2>$null | Out-Null
      $before = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$T/f247/TICKETS.md"))
      Set-Location -LiteralPath "$T/f247wt"
      $cur = [System.IO.File]::ReadAllText("$T/f247wt/TICKETS.md", $Utf8)
      W "$T/f247wt/TICKETS.md" ($cur + "- [ ] F19 $dash in a worktree`n")
      & git add TICKETS.md 2>$null | Out-Null; $null = HookCommit 'wt'
      Eq 'F247 linked worktree: its row is ranked' (Row 'F19') "- [ ] F19 $dash in a worktree [priority: P3] [priority-rule: default]"
      Set-Location -LiteralPath "$T/f247"
      Eq 'F247 linked worktree: the main checkout''s board untouched' ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$T/f247/TICKETS.md"))) $before
      & git worktree remove --force "$T/f247wt" 2>$null | Out-Null
      $env:HOME = $savedHk[0]; $env:SKILLATOR_QUEUE_MJS = $savedHk[1]; $env:SKILLATOR_PRIORITY_HOOK = $savedHk[2]
      if ($null -eq $savedHk[1]) { Remove-Item Env:\SKILLATOR_QUEUE_MJS -ErrorAction SilentlyContinue }
      if ($null -eq $savedHk[2]) { Remove-Item Env:\SKILLATOR_PRIORITY_HOOK -ErrorAction SilentlyContinue }
    }
    # --- F262: [b] bench testing. Each case reseeds F90 so the box in the comment is the box it starts from.
    $Z = "$T/f262"
    Init-Repo $Z
    W "$Z/.skillator/team.md" "- @ben: ben@x.com`n  role: bench-tester`n- @asha: asha@x.com`n  role: live-tester, bench-tester`n  name: Asha`n- @neo: neo@x.com`n  name: Neo`n"
    W "$Z/TICKETS.md" "# TICKETS`n`n- [%] F90 $dash On the rig (testing: unit run) (no live test: not possible)`n- [ ] F91 $dash Not yet`n"
    Commit 'ben@x.com' 'init' 'README.md'
    Eq 'F262: bench from [%]' (Run bench F90 '@ben') "- [b] F90 $dash On the rig [bench-tester: @ben] (testing: unit run)"
    Eq 'F262: bench, same tester' (Run bench F90 '@ben') "- [b] F90 $dash On the rig [bench-tester: @ben] (testing: unit run) no change: F90 already has [bench-tester: @ben]"
    $keep262 = [System.IO.File]::ReadAllBytes("$Z/TICKETS.md")
    $e262 = ErrOf bench F90 '@neo'
    if (-not $e262.Contains('note: @neo is not a bench tester - add "  role: bench-tester" under @neo in .skillator/team.md')) { Write-Output "FAIL: F262: bench refusal for a non-bench-tester: [$e262]"; $script:fail = 1 }
    Eq 'F262: a refused bench keeps the board' ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$Z/TICKETS.md"))) ([Convert]::ToBase64String($keep262))
    Eq 'F262: bench changes the bench tester' (Run bench F90 '@asha') "- [b] F90 $dash On the rig [bench-tester: @asha] (testing: unit run)"
    $e91 = ErrOf bench F91 '@ben'
    if (-not $e91.Contains('F91 is [ ] pending - bench is allowed from: [%] dev testing, [b] bench testing')) { Write-Output "FAIL: F262: bench from [ ]: [$e91]"; $script:fail = 1 }
    W "$Z/TICKETS.md" "# TICKETS`n`n- [%] F90 $dash On the rig (testing: unit run)`n"
    $e90 = ErrOf live F90 '@asha'
    if (-not $e90.Contains('F90 is [%] dev testing - live is allowed from: [b] bench testing, [^] live testing')) { Write-Output "FAIL: F262: live from [%]: [$e90]"; $script:fail = 1 }
    W "$Z/TICKETS.md" "# TICKETS`n`n- [b] F90 $dash On the rig [bench-tester: @ben] (testing: unit run)`n"
    Eq 'F262: live from [b]' (Run live F90 '@asha') "- [^] F90 $dash On the rig [bench-tester: @ben] [live-tester: @asha] (testing: unit run)"
    W "$Z/TICKETS.md" "# TICKETS`n`n- [b] F90 $dash On the rig [bench-tester: @ben] (testing: unit run)`n"
    Eq 'F262: tested pass --no-live from [b]' (Run tested F90 pass '--no-live' 'system-test') "- [x] F90 $dash On the rig [bench-tester: @ben] (testing: unit run) (no live test: planned for system test)"
    W "$Z/TICKETS.md" "# TICKETS`n`n- [%] F90 $dash On the rig [bench-tester: @ben] [live-tester: @asha] (testing: unit run)`n"
    Eq 'F262: tested pass --no-live from [%] drops both tester tags' (Run tested F90 pass '--no-live' 'not-possible') "- [x] F90 $dash On the rig (testing: unit run) (no live test: not possible)"
    W "$Z/TICKETS.md" "# TICKETS`n`n- [b] F90 $dash On the rig [bench-tester: @ben] [live-tester: @asha] (testing: unit run)`n"
    Eq 'F262: done --no-live from [b]' (Run done F90 '--no-live' 'system-test' 'evidence') ("- [x] F90 $dash On the rig [bench-tester: @ben] (testing: unit run) **Done " + [DateTime]::UtcNow.ToString('yyyy-MM-dd') + ": evidence** (no live test: planned for system test)")
    W "$Z/TICKETS.md" "# TICKETS`n`n- [b] F90 $dash On the rig [bench-tester: @ben] (testing: unit run)`n"
    $keepPass = [System.IO.File]::ReadAllBytes("$Z/TICKETS.md")
    if (-not (Refused tested F90 pass)) { Write-Output 'FAIL: F262: a plain pass closed a [b] ticket'; $script:fail = 1 }
    Eq 'F262: a refused pass keeps the board' ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$Z/TICKETS.md"))) ([Convert]::ToBase64String($keepPass))
    Eq 'F262: tested fail from [b]' (Run tested F90 fail) "- [~] F90 $dash On the rig [bench-tester: @ben] (testing: unit run)"
    W "$Z/TICKETS.md" "# TICKETS`n`n- [b] F90 $dash On the rig [bench-tester: @ben] (testing: unit run)`n"
    $keepVer = [System.IO.File]::ReadAllBytes("$Z/TICKETS.md")
    if (-not (Refused verify F90 pass evidence)) { Write-Output 'FAIL: F262: verify ruled on a [b] ticket'; $script:fail = 1 }
    Eq 'F262: a refused verify keeps the board' ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes("$Z/TICKETS.md"))) ([Convert]::ToBase64String($keepVer))
    $p262 = [string]::Join(' ', @(Run pick F90))
    if (-not $p262.Contains('skip F90 bench')) { Write-Output "FAIL: F262: pick did not skip a [b] ticket: [$p262]"; $script:fail = 1 }

  } finally {
    Set-Location -LiteralPath $here
    $env:GIT_CONFIG_GLOBAL = $savedMe[0]; $env:SKILLATOR_ME = $savedMe[1]; $env:EMAIL = $savedMe[2]
    $env:SKILLATOR_SESSION = $savedMe[3]; $env:CLAUDE_CODE_SESSION_ID = $savedMe[4]; $env:SKILLATOR_MODE = $savedMe[5]
    $env:SKILLATOR_PEERS = $savedPeers; $env:SKILLATOR_PEERS_KEEPALIVE = $savedKa
    Remove-Item -LiteralPath $T -Recurse -Force -ErrorAction SilentlyContinue
  }
  if ($script:fail -ne 0) { exit 1 }
  Write-Output 'ok'
}

if ($args.Count -lt 1) {
  [Console]::Error.WriteLine('usage: ticket-meta.ps1 apps|app-of|by|apps-of|assign|assign-app|assign-tester|assign-session|decide|decided|coded|testing|tested|bench|live|verify|done|block|defer|tag|src|team|whoami|iam|stamp|session|claim|pick|reconcile|unblock|start|handoff|takeover|progress|holder|migrate-verified|flow|hook|selftest')
  exit 1
}
$cmd = [string]$args[0]
$rest = @()
if ($args.Count -gt 1) { $rest = @($args[1..($args.Count - 1)] | ForEach-Object { [string]$_ }) }
# A238: powershell -File cannot bind a bare "-". Translate the clear alias
# only for these positional arguments, keeping script calls with "-" valid.
if ($rest.Count -eq 2 -and $rest[1] -ieq '-clear' -and
    ($cmd -ceq 'assign-session' -or ($cmd -ceq 'team' -and $rest[0] -ceq 'lead'))) { $rest[1] = '-' }
if ($cmd -ceq 'selftest') { Invoke-Selftest; exit 0 }
try {
  $out = Invoke-Cmd $cmd $rest
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  if ($script:Refused) { exit 2 }
  exit 1
}
# UTF-8 out so the em dash on an edited line survives the console.
$stdout = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $Utf8)
$stdout.NewLine = "`n"
foreach ($o in @($out)) { if ($null -ne $o) { $stdout.WriteLine([string]$o) } }
$stdout.Flush()
if (@('assign', 'assign-app', 'assign-tester', 'coded', 'testing', 'tested', 'bench', 'live', 'verify', 'done', 'block', 'defer') -ccontains $cmd) { Invoke-TeamsPost $cmd $rest }
exit 0
