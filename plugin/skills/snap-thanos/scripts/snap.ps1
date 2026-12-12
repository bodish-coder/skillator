# snap.ps1 - snap-thanos twin of snap.sh (Windows PowerShell 5.1+). Same arguments, same output.
#   snap.ps1 scan [--days N] [--json]
#   snap.ps1 apply <id|safe|category>...
#   snap.ps1 selftest
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
$TAB = "`t"
$Utf8 = New-Object System.Text.UTF8Encoding $false
$BuildNames = @('dist', 'build', 'out', '.next', 'target', '__pycache__', '.pytest_cache', 'coverage', 'node_modules')
$Epoch = New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)

function Stop-Snap([string]$m) { [Console]::Error.WriteLine("snap: $m"); exit 2 }
function Write-Out([string]$s) { [Console]::Out.Write($s + "`n") }
function Invoke-Git { $o = & git @args 2>$null; $script:GitRc = $LASTEXITCODE; return @($o | ForEach-Object { [string]$_ }) }
function Test-Git { & git @args *> $null; return ($LASTEXITCODE -eq 0) }
function Sort-Ordinal([string[]]$a) { $c = [string[]]@($a); [Array]::Sort($c, [StringComparer]::Ordinal); return , $c }

function Find-Root {
  if (-not (Test-Git rev-parse --show-toplevel)) { Stop-Snap 'not inside a git work tree' }
  $first = @(Invoke-Git worktree list --porcelain) | Select-Object -First 1
  if (-not $first) { Stop-Snap 'no main worktree' }
  $script:Root = $first.Substring(9)
  $script:Now = [long][Math]::Floor(([DateTime]::UtcNow - $Epoch).TotalSeconds)
}

function Get-DefaultBranch {
  $d = @(Invoke-Git -C $Root symbolic-ref -q refs/remotes/origin/HEAD) | Select-Object -First 1
  if ($d) { $d = $d -replace '^refs/remotes/origin/', '' }
  foreach ($c in @($d, 'main', 'master')) {
    if ($c -and (Test-Git -C $Root show-ref --verify --quiet "refs/heads/$c")) { return $c }
  }
  return (@(Invoke-Git -C $Root symbolic-ref -q --short HEAD) | Select-Object -First 1)
}

function Get-Unix([DateTime]$t) { return [long][Math]::Floor(($t.ToUniversalTime() - $Epoch).TotalSeconds) }

# Measure-Path -> @(bytes, age days): regular files only, symlinks/junctions not followed.
function Measure-Path([string]$p) {
  $size = [long]0; $n = 0; $newest = [long]0; $own = [long]0
  if ([IO.File]::Exists($p)) {
    $fi = New-Object IO.FileInfo $p
    $own = Get-Unix $fi.LastWriteTimeUtc
    if (-not ($fi.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $size = $fi.Length; $n = 1; $newest = $own }
  } elseif ([IO.Directory]::Exists($p)) {
    $di = New-Object IO.DirectoryInfo $p
    $own = Get-Unix $di.LastWriteTimeUtc
    if (-not ($di.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      $stack = New-Object System.Collections.Stack
      $stack.Push($di)
      while ($stack.Count -gt 0) {
        $d = $stack.Pop()
        try { $kids = $d.GetFileSystemInfos() } catch { continue }
        foreach ($k in $kids) {
          if ($k.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
          if ($k -is [IO.DirectoryInfo]) { $stack.Push($k) }
          else { $size += $k.Length; $n++; $t = Get-Unix $k.LastWriteTimeUtc; if ($t -gt $newest) { $newest = $t } }
        }
      }
    }
  }
  if ($n -eq 0) { $newest = $own }
  $age = [long][Math]::Truncate(($Now - $newest) / 86400)
  if ($age -lt 0) { $age = 0 }
  return @($size, $age)
}

$ProtectRx = @('^$', '^\.git$', '^\.git/', '^\.skillator$', '^docs$', '^\.claude$', '^\.claude/',
  '^\.skillator/run.*\.md$', '^\.skillator/team\.md$', '^\.skillator/sessions$', '^\.skillator/sessions/',
  '^\.skillator/grayskull\.md$', '^\.skillator/tiers\.local\.md$', '^\.skillator/priority-rules\.md$',
  '^\.skillator/snap-last\.tsv$', '^\.skillator/snap-.*\.md$',
  '^docs/handoffs$', '^docs/handoffs/', '^docs/sessions$', '^docs/sessions/')

function Test-InnerProtected([string]$abs) {
  $start = New-Object IO.DirectoryInfo $abs
  if ($start.Name -ceq 'node_modules') { return $false }
  $stack = New-Object System.Collections.Stack
  $stack.Push($start)
  while ($stack.Count -gt 0) {
    $d = $stack.Pop()
    try { $kids = $d.GetFileSystemInfos() } catch { continue }
    foreach ($k in $kids) {
      if ($k.Name -ceq 'node_modules') { continue }
      if ($k.Name -cmatch '^\.env' -or $k.Name -ceq '.git' -or $k.Name -ceq 'TICKETS.md' -or $k.Name -ceq 'TICKETS-archive.md') { return $true }
      if (($k -is [IO.DirectoryInfo]) -and -not ($k.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $stack.Push($k) }
    }
  }
  return $false
}

function Test-Protected([string]$rel, [string]$abs) {
  $p = $rel.TrimEnd('/')
  foreach ($rx in $ProtectRx) { if ($p -cmatch $rx) { return $true } }
  $b = $p.Substring($p.LastIndexOf('/') + 1)
  if ($b -ceq 'TICKETS.md' -or $b -ceq 'TICKETS-archive.md' -or $b -cmatch '^\.env') { return $true }
  if ([IO.Directory]::Exists($abs) -and (Test-InnerProtected $abs)) { return $true }
  return $false
}

function Get-Entries {
  $raw = @(Invoke-Git -C $Root -c core.quotepath=off ls-files --others --exclude-standard --directory) +
         @(Invoke-Git -C $Root -c core.quotepath=off ls-files --others --ignored --exclude-standard --directory)
  $set = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
  foreach ($e in $raw) {
    if (-not $e -or $e.StartsWith('"')) { continue }
    if ($e -ceq '.skillator/' -or $e -ceq 'docs/') {
      foreach ($c in [IO.Directory]::GetFileSystemEntries("$Root/$e")) {
        $name = [IO.Path]::GetFileName($c)
        $attr = [IO.File]::GetAttributes($c)
        if (($attr -band [IO.FileAttributes]::Directory) -and -not ($attr -band [IO.FileAttributes]::ReparsePoint)) { [void]$set.Add("$e$name/") }
        else { [void]$set.Add("$e$name") }
      }
    } else { [void]$set.Add($e) }
  }
  $arr = New-Object string[] $set.Count; $set.CopyTo($arr)
  $out = New-Object System.Collections.ArrayList
  $pd = ''
  foreach ($e in (Sort-Ordinal $arr)) {
    if ($pd -and $e.StartsWith($pd, [StringComparison]::Ordinal)) { continue }
    [void]$out.Add($e)
    if ($e.EndsWith('/')) { $pd = $e }
  }
  return , ([string[]]$out.ToArray())
}

$ScratchRx = @(
  @('^\.skillator/.*test.*\.txt$', '.skillator/*test*.txt'),
  @('^\.skillator/.*-test/$', '.skillator/*-test/'),
  @('^\.skillator/.*-npm-cache/$', '.skillator/*-npm-cache/'),
  @('^\.skillator/.*-baseline.*/$', '.skillator/*-baseline*/'),
  @('^\.skillator/baselines/$', '.skillator/baselines/'),
  @('\.tmp$', '*.tmp'), @('\.log$', '*.log'), @('\.orig$', '*.orig'), @('\.rej$', '*.rej'), @('~$', '*~'))

function Get-ScratchPattern([string]$e) {
  foreach ($s in $ScratchRx) { if ($e -cmatch $s[0]) { return $s[1] } }
  return $null
}

# Test-Token: $key appears in $line as a whole token (a key ending in / may be followed by anything)
function Test-Token([string]$line, [string]$key) {
  $rx = '(?<![A-Za-z0-9_./-])' + [Regex]::Escape($key)
  if (-not $key.EndsWith('/')) { $rx += '(?![A-Za-z0-9_-])' }
  return [Regex]::IsMatch($line, $rx)
}

# Get-RefBy: 'an open ticket' or 'a run file' when an open TICKETS.md row or a run file names a key
function Get-RefBy([string[]]$keys) {
  $keys = @($keys | Where-Object { $_ })
  foreach ($l in $script:OpenRows) { foreach ($k in $keys) { if (Test-Token $l $k) { return 'an open ticket' } } }
  foreach ($l in $script:RunRows) { foreach ($k in $keys) { if (Test-Token $l $k) { return 'a run file' } } }
  return ''
}

function Get-RelOf([string]$p) { if ($p.StartsWith("$Root/", [StringComparison]::Ordinal)) { return $p.Substring($Root.Length + 1) }; return '' }
function Get-Base([string]$p) { $p = $p.TrimEnd('/'); return $p.Substring($p.LastIndexOf('/') + 1) }

function New-Item5($path, $rating, $size, $age, $reason) {
  return [pscustomobject]@{ Path = [string]$path; Rating = $rating; Size = [long]$size; Age = [long]$age; Reason = $reason }
}

# Get-Collected -> hashtable of category key -> item list (unsorted)
function Get-Collected([int]$days) {
  $c = @{ w = New-Object System.Collections.ArrayList; b = New-Object System.Collections.ArrayList;
          s = New-Object System.Collections.ArrayList; d = New-Object System.Collections.ArrayList;
          g = New-Object System.Collections.ArrayList }
  $big = New-Object System.Collections.ArrayList
  $def = Get-DefaultBranch
  # open-ticket rows and run files: whatever they name is keep, in every category
  $script:OpenRows = @()
  if ([IO.File]::Exists("$Root/TICKETS.md")) { $script:OpenRows = @([IO.File]::ReadAllLines("$Root/TICKETS.md", $Utf8) | Where-Object { $_ -cmatch '^- \[[^x\-]\]' }) }
  $script:RunRows = @()
  if ([IO.Directory]::Exists("$Root/.skillator")) {
    foreach ($rf in @([IO.Directory]::GetFiles("$Root/.skillator") | Where-Object { [IO.Path]::GetFileName($_) -cmatch '^run.*\.md$' } | Sort-Object)) {
      $script:RunRows += @([IO.File]::ReadAllLines($rf, $Utf8))
    }
  }
  $wts = New-Object System.Collections.ArrayList
  $cur = $null
  foreach ($l in @(Invoke-Git -C $Root worktree list --porcelain)) {
    if ($l.StartsWith('worktree ')) { $cur = @{ P = $l.Substring(9); H = ''; B = ''; F = '' }; [void]$wts.Add($cur) }
    elseif (-not $cur) { continue }
    elseif ($l.StartsWith('HEAD ')) { $cur.H = $l.Substring(5) }
    elseif ($l.StartsWith('branch ')) { $cur.B = $l.Substring(7) -replace '^refs/heads/', '' }
    elseif ($l -match '^(prunable|locked|detached|bare)') { $cur.F += $Matches[1] + ',' }
  }
  $checked = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
  $listedWt = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
  for ($i = 0; $i -lt $wts.Count; $i++) {
    $t = $wts[$i]
    if ($t.B) { [void]$checked.Add($t.B) }
    if ($i -eq 0) { continue }
    if ($t.F -like '*bare*') { continue }
    $ct = @(Invoke-Git -C $Root log -1 --format=%ct $t.H) | Select-Object -First 1
    if ($GitRc -ne 0 -or -not $ct) { $ct = $Now }
    $age = [long][Math]::Truncate(($Now - [long]$ct) / 86400); if ($age -lt 0) { $age = 0 }
    $locked = $t.F -like '*locked*'
    # a detached HEAD no branch contains: removing the worktree orphans its commits
    $orphan = (-not $t.B) -and (@(Invoke-Git -C $Root for-each-ref --contains $t.H --format=x refs/heads | Where-Object { $_ }).Count -eq 0)
    $wkeys = @($t.P, (Get-RelOf $t.P), $t.B)
    if ($t.F -like '*prunable*') {
      $r = 'safe'; $why = 'prunable'
      if ($orphan) { $why += '; detached with unmerged commits'; $r = 'review' }
      if ($locked) { $why += '; locked'; $r = 'keep' }
      $ref = Get-RefBy $wkeys; if ($ref) { $why += "; referenced by $ref"; $r = 'keep' }
      [void]$c.w.Add((New-Item5 $t.P $r 0 $age $why))
      [void]$listedWt.Add($t.P); continue
    }
    $why = ''
    if ($t.B) {
      if (-not (Test-Git -C $Root show-ref --verify --quiet "refs/heads/$($t.B)")) { $why = 'branch deleted' }
      elseif ($def -and $t.B -cne $def -and (Test-Git -C $Root merge-base --is-ancestor "refs/heads/$($t.B)" "refs/heads/$def")) { $why = "merged into $def" }
    } elseif ($def -and (Test-Git -C $Root merge-base --is-ancestor $t.H "refs/heads/$def")) { $why = "merged into $def" }
    if ($age -ge $days) { if ($why) { $why += '; ' }; $why += "no commit in ${age}d" }
    if (-not $why) { continue }
    $r = 'safe'
    if ($orphan) { $why += '; detached with unmerged commits'; $r = 'review' }
    $m = Measure-Path $t.P
    if (@(Invoke-Git -C $t.P status --porcelain | Where-Object { $_ }).Count -gt 0) { $why += '; dirty'; $r = 'review' }
    # git worktree remove deletes ignored files without asking: an ignored .env* goes to the owner
    if (@(Invoke-Git -C $t.P ls-files --others --ignored --exclude-standard -- ':(glob)**/.env*' | Where-Object { $_ -and $_ -notmatch '(^|/)node_modules/' }).Count -gt 0) {
      $why += '; ignored .env files'; $r = 'review'
    }
    if ($m[1] -lt 1) { $why += '; changed in the last day'; $r = 'review' }
    if ($locked) { $why += '; locked'; $r = 'keep' }
    $ref = Get-RefBy $wkeys; if ($ref) { $why += "; referenced by $ref"; $r = 'keep' }
    [void]$c.w.Add((New-Item5 $t.P $r $m[0] $age $why)); [void]$listedWt.Add($t.P)
  }
  if ($def) {
    foreach ($b in @(Invoke-Git -C $Root for-each-ref '--format=%(refname:short)' refs/heads)) {
      if (-not $b -or $b -ceq $def -or $checked.Contains($b)) { continue }
      if (-not (Test-Git -C $Root merge-base --is-ancestor "refs/heads/$b" "refs/heads/$def")) { continue }
      $ct = @(Invoke-Git -C $Root log -1 --format=%ct "refs/heads/$b") | Select-Object -First 1
      if (-not $ct) { $ct = $Now }
      $age = [long][Math]::Truncate(($Now - [long]$ct) / 86400); if ($age -lt 0) { $age = 0 }
      $r = 'safe'; $why = "merged into $def"
      $ref = Get-RefBy @($b); if ($ref) { $why += "; referenced by $ref"; $r = 'keep' }
      [void]$c.b.Add((New-Item5 $b $r 0 $age $why))
    }
  }
  $ign = @(Invoke-Git -C $Root -c core.quotepath=off ls-files --others --ignored --exclude-standard --directory | Where-Object { $_ })
  foreach ($e in (Get-Entries)) {
    $abs = "$Root/" + $e.TrimEnd('/')
    if (Test-Protected $e $abs) { continue }
    $m = Measure-Path $abs; $size = $m[0]; $age = $m[1]
    $key = $e.TrimEnd('/'); $base = Get-Base $e
    $pat = Get-ScratchPattern $e
    if ($pat) {
      $r = 'safe'; $why = "scratch $pat"
      $ref = Get-RefBy @($key, $base)
      if ($ref) { $r = 'keep'; $why += "; referenced by $ref" }
      elseif ($age -lt 1) { $r = 'review'; $why += '; younger than 1 day' }
      [void]$c.s.Add((New-Item5 $e $r $size $age $why)); continue
    }
    if ($e.EndsWith('/') -and ($BuildNames -ccontains $base)) {
      $ignored = @($ign | Where-Object { $_ -ceq $e -or ($_.EndsWith('/') -and $e.StartsWith($_, [StringComparison]::Ordinal)) }).Count -gt 0
      if ($base -ceq 'node_modules') { $r = 'review'; $why = 'node_modules in the main worktree' }
      elseif ($ignored) { $r = 'safe'; $why = 'build output (regenerable)' }
      else { $r = 'review'; $why = 'untracked, not ignored - may be hand-written' }
      $ref = Get-RefBy @($e); if ($ref) { $why += "; referenced by $ref"; $r = 'keep' }
      [void]$c.d.Add((New-Item5 $e $r $size $age $why))
      continue
    }
    if ($size -gt 0) {
      $r = 'review'; $why = 'large untracked or ignored path'
      $ref = Get-RefBy @($e); if ($ref) { $why += "; referenced by $ref"; $r = 'keep' }
      [void]$big.Add((New-Item5 $e $r $size $age $why))
    }
  }
  for ($i = 1; $i -lt $wts.Count; $i++) {
    $p = $wts[$i].P
    if (-not [IO.Directory]::Exists($p) -or $listedWt.Contains($p)) { continue }
    foreach ($e in @(Invoke-Git -C $p -c core.quotepath=off ls-files --others --ignored --exclude-standard --directory)) {
      if (-not $e -or $e.StartsWith('"') -or -not $e.EndsWith('/')) { continue }
      $base = $e.TrimEnd('/'); $base = $base.Substring($base.LastIndexOf('/') + 1)
      if (-not ($BuildNames -ccontains $base)) { continue }
      $bp = "$p/" + $e.TrimEnd('/')
      if (Test-InnerProtected $bp) { continue }
      $m = Measure-Path $bp
      $r = 'safe'; $why = 'build output in a linked worktree (regenerable)'
      $ref = Get-RefBy @("$p/$e", (Get-RelOf "$p/$e")); if ($ref) { $why += "; referenced by $ref"; $r = 'keep' }
      [void]$c.d.Add((New-Item5 "$p/$e" $r $m[0] $m[1] $why))
    }
  }
  $bigArr = [object[]]$big.ToArray()
  $cmp = [Comparison[object]] { param($x, $y)
    if ($x.Size -ne $y.Size) { return $y.Size.CompareTo($x.Size) }
    return [string]::CompareOrdinal($x.Path, $y.Path) }
  [Array]::Sort($bigArr, $cmp)
  foreach ($x in ($bigArr | Select-Object -First 10)) { [void]$c.g.Add($x) }
  return $c
}

$Cats = @(@('w', 'worktrees'), @('b', 'branches'), @('s', 'scratch'), @('d', 'builds'), @('g', 'big'))

# Get-Items -> ordered rows: Id, Category, Rating, Size, Age, Path, Reason
function Get-Items($c) {
  $rows = New-Object System.Collections.ArrayList
  foreach ($cat in $Cats) {
    $k = $cat[0]
    $list = [object[]]$c[$k].ToArray()
    if ($k -ne 'g') {
      $cmp = [Comparison[object]] { param($x, $y) return [string]::CompareOrdinal($x.Path, $y.Path) }
      [Array]::Sort($list, $cmp)
    }
    $n = 0
    foreach ($x in $list) {
      $n++
      [void]$rows.Add([pscustomobject]@{ Id = "$k$n"; Category = $cat[1]; Rating = $x.Rating; Size = $x.Size; Age = $x.Age; Path = $x.Path; Reason = $x.Reason })
    }
  }
  return , $rows
}

function Format-Row($r) { return ($r.Id, $r.Category, $r.Rating, $r.Size, $r.Age, $r.Path, $r.Reason) -join $TAB }

function Get-Totals($rows) {
  foreach ($rt in @('safe', 'review', 'keep')) {
    $m = @($rows | Where-Object { $_.Rating -ceq $rt })
    $s = [long]0; foreach ($x in $m) { $s += $x.Size }
    , @($rt, $m.Count, $s)
  }
}

function ConvertTo-JsonStr([string]$s) { return $s.Replace('\', '\\').Replace('"', '\"') }

function Invoke-Scan([string[]]$a) {
  $days = '14'; $json = $false
  for ($i = 0; $i -lt $a.Count; $i++) {
    switch -casesensitive ($a[$i]) {
      { $_ -eq '--days' -or $_ -eq '-Days' } { if ($i + 1 -ge $a.Count) { Stop-Snap '--days needs a number' }; $i++; $days = $a[$i]; continue }
      { $_ -eq '--json' -or $_ -eq '-Json' } { $json = $true; continue }
      default { Stop-Snap "scan: unknown argument $($a[$i])" }
    }
  }
  if ($days -notmatch '^[0-9]+$') { Stop-Snap '--days needs a number' }
  Find-Root
  $rows = Get-Items (Get-Collected ([int]$days))
  [void][IO.Directory]::CreateDirectory("$Root/.skillator")
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("# snap-thanos scan$TAB$Root$TAB$days`n")
  foreach ($r in $rows) { [void]$sb.Append((Format-Row $r) + "`n") }
  [IO.File]::WriteAllText("$Root/.skillator/snap-last.tsv", $sb.ToString(), $Utf8)
  if ($json) {
    $o = New-Object System.Text.StringBuilder
    [void]$o.Append('{"root": "' + (ConvertTo-JsonStr $Root) + '", "days": ' + $days + ', "items": [')
    $sep = ''
    foreach ($r in $rows) {
      [void]$o.Append("$sep`n  {""id"": ""$($r.Id)"", ""category"": ""$($r.Category)"", ""rating"": ""$($r.Rating)"", ""size"": $($r.Size), ""age"": $($r.Age), ""path"": """ + (ConvertTo-JsonStr $r.Path) + '", "reason": "' + (ConvertTo-JsonStr $r.Reason) + '"}')
      $sep = ','
    }
    [void]$o.Append("`n], ""totals"": {")
    $first = $true
    foreach ($t in (Get-Totals $rows)) {
      if (-not $first) { [void]$o.Append(', ') }; $first = $false
      [void]$o.Append("""$($t[0])"": {""count"": $($t[1]), ""bytes"": $($t[2])}")
    }
    [void]$o.Append('}}')
    Write-Out $o.ToString()
  } else {
    foreach ($r in $rows) { Write-Out (Format-Row $r) }
    foreach ($t in (Get-Totals $rows)) { Write-Out ("TOTAL$TAB" + ($t -join $TAB)) }
  }
}

function Invoke-Apply([string[]]$a) {
  if ($a.Count -eq 0) { Stop-Snap "apply needs ids, 'safe' or a category (worktrees branches scratch builds big)" }
  Find-Root
  $last = "$Root/.skillator/snap-last.tsv"
  if (-not [IO.File]::Exists($last)) { Stop-Snap 'no scan on record - run: snap.ps1 scan' }
  $lines = @([IO.File]::ReadAllLines($last, $Utf8))
  $hdr = $lines[0].Split("`t")
  if ($hdr[1] -cne $Root) { Stop-Snap "the last scan was of $($hdr[1]) - run scan here first" }
  $ldays = 14; if ($hdr.Count -ge 3 -and $hdr[2] -match '^[0-9]+$') { $ldays = [int]$hdr[2] }
  $recs = @($lines | Select-Object -Skip 1 | Where-Object { $_ } | ForEach-Object {
      $f = $_.Split("`t"); [pscustomobject]@{ Id = $f[0]; Category = $f[1]; Rating = $f[2]; Size = $f[3]; Age = $f[4]; Path = $f[5]; Reason = $f[6]; Line = $_ } })
  $sel = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
  foreach ($x in $a) {
    if ($x -ceq 'safe') { $recs | Where-Object { $_.Rating -ceq 'safe' } | ForEach-Object { [void]$sel.Add($_.Id) } }
    elseif (@('worktrees', 'branches', 'scratch', 'builds', 'big') -ccontains $x) {
      $recs | Where-Object { $_.Category -ceq $x -and $_.Rating -ceq 'safe' } | ForEach-Object { [void]$sel.Add($_.Id) }
    } else {
      $hit = @($recs | Where-Object { $_.Id -ceq $x })
      if ($hit.Count -eq 0) { Stop-Snap "unknown id $x - not in the last scan" }
      [void]$sel.Add($x)
    }
  }
  $now = Get-Items (Get-Collected $ldays)
  $freed = [long]0; $failed = $false
  # labeled: a bare continue inside the switch below would only leave the switch
  :item foreach ($r in $recs) {
    if (-not $sel.Contains($r.Id)) { continue }
    $id = $r.Id; $p = $r.Path
    $cur = @($now | Where-Object { $_.Category -ceq $r.Category -and $_.Path -ceq $p }) | Select-Object -First 1
    if ($r.Rating -ceq 'keep') { Write-Out "refused$TAB$id$TAB$p${TAB}rated keep"; $failed = $true; continue }
    if (-not $cur -or $cur.Rating -cne $r.Rating -or [string]$cur.Size -cne $r.Size) { Write-Out "refused$TAB$id$TAB$p${TAB}changed since scan - rescan"; $failed = $true; continue }
    switch ($r.Category) {
      'worktrees' {
        if ([IO.Directory]::Exists($p)) {
          $err = & git -C $Root worktree remove $p 2>&1
          if ($LASTEXITCODE -ne 0) { Write-Out "failed$TAB$id$TAB$p$TAB$(@($err)[0])"; $failed = $true; continue item }
        }
        & git -C $Root worktree prune 2>$null
      }
      'branches' {
        $err = & git -C $Root branch -d $p 2>&1
        if ($LASTEXITCODE -ne 0) { Write-Out "failed$TAB$id$TAB$p$TAB$(@($err)[0])"; $failed = $true; continue item }
      }
      default {
        if ($p -match '^(/|[A-Za-z]:/)') { $abs = $p.TrimEnd('/') } else { $abs = "$Root/" + $p.TrimEnd('/') }
        if ("/$p/" -like '*/../*') { Write-Out "refused$TAB$id$TAB$p${TAB}path escapes the repo"; $failed = $true; continue item }
        if (Test-Protected $p $abs) { Write-Out "refused$TAB$id$TAB$p${TAB}protected"; $failed = $true; continue item }
        Remove-Item -LiteralPath $abs -Recurse -Force -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $abs) { Write-Out "failed$TAB$id$TAB$p${TAB}could not remove"; $failed = $true; continue item }
      }
    }
    Write-Out "snapped$TAB$id$TAB$p$TAB$($r.Size)"
    $freed += [long]$r.Size
  }
  Write-Out "FREED$TAB$freed"
  if ($failed) { exit 1 }
}

# ---------------------------------------------------------------- selftest
function Invoke-Selftest {
  $self = $PSCommandPath
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('snap-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  $repo = "$tmp/repo"; $wts = "$tmp/wts"
  [void][IO.Directory]::CreateDirectory($repo); [void][IO.Directory]::CreateDirectory($wts)
  $script:pass = 0; $script:fail = 0
  function T([string]$d, [bool]$c) { if ($c) { $script:pass++; Write-Out "PASS $d" } else { $script:fail++; Write-Out "FAIL $d" } }
  function Snap { $o = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $self @args; $script:rc = $LASTEXITCODE; return @($o) }
  function Old([string[]]$ps) { foreach ($x in $ps) { [IO.File]::SetLastWriteTime("$repo/$x", (Get-Date).AddDays(-3)) } }
  function Put([string]$p, [string]$s) { [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($p)); [IO.File]::WriteAllText($p, "$s`n") }
  function Parse($out) { @($out | Where-Object { $_ -and -not $_.StartsWith('TOTAL') } | ForEach-Object { $f = $_.Split("`t"); [pscustomobject]@{ Id = $f[0]; Cat = $f[1]; Rating = $f[2]; Path = $f[5]; Reason = $f[6] } }) }
  function Has($rows, $cat, $rating, $suffix, $why = '') { return @($rows | Where-Object { $_.Cat -ceq $cat -and $_.Rating -ceq $rating -and $_.Path.EndsWith($suffix) -and ([string]$_.Reason).Contains($why) }).Count -gt 0 }
  function NoSnap($res) { return (@($res | Where-Object { $_ -and $_.StartsWith('snapped') }).Count -eq 0) -and (@($res | Where-Object { $_ -ceq "FREED`t0" }).Count -eq 1) }
  function Gone($rows, $suffix) { return @($rows | Where-Object { $_.Path.EndsWith($suffix) }).Count -eq 0 }
  function IdOf($rows, $suffix) { return (@($rows | Where-Object { $_.Path.EndsWith($suffix) }) | Select-Object -First 1).Id }
  $home0 = Get-Location
  try {
    Set-Location $repo
    & git init -q -b main . *> $null; & git config user.email t@t; & git config user.name t; & git config commit.gpgsign false
    [IO.File]::WriteAllText("$repo/.gitignore", "node_modules/`ndist/`nbuild/`n.env*`n*.log`n.skillator/snap-last.tsv`n")
    [IO.File]::WriteAllText("$repo/TICKETS.md", "# Tickets`n- [ ] F1 - keep .skillator/kept-test.txt`n- [x] F2 - done .skillator/old-test.txt`n- [ ] F3 - wip on tkt-br and .worktrees/tkt`n- [ ] F4 - check build/ by hand`n- [ ] F5 - see base-test.txt`n")
    Put "$repo/README.md" 'hi'
    & git add -A; & git commit -q -m init *> $null
    & git branch merged-br
    & git worktree add -q -b wt-merged .worktrees/clean *> $null
    & git worktree add -q -b wt-dirty-br "$wts/dirty" *> $null; Put "$wts/dirty/untracked.txt" 'x'
    & git worktree add -q -b wt-gone-br "$wts/gone" *> $null; Remove-Item -LiteralPath "$wts/gone" -Recurse -Force
    & git worktree add -q -b wt-fresh-br "$wts/fresh" *> $null
    Put "$wts/fresh/f.txt" 'f'; & git -C "$wts/fresh" add f.txt; & git -C "$wts/fresh" commit -q -m fresh *> $null
    Put "$wts/fresh/node_modules/pkg/i.js" 'nm'
    & git worktree add -q -b wt-stale-br "$wts/stale" *> $null
    $then = [long][Math]::Floor(([DateTime]::UtcNow - $Epoch).TotalSeconds) - 20 * 86400
    Put "$wts/stale/s.txt" 's'; & git -C "$wts/stale" add s.txt
    $env:GIT_AUTHOR_DATE = "$then +0000"; $env:GIT_COMMITTER_DATE = "$then +0000"
    & git -C "$wts/stale" commit -q -m stale *> $null
    Remove-Item Env:GIT_AUTHOR_DATE, Env:GIT_COMMITTER_DATE
    & git worktree add -q -b wt-tkt .worktrees/tkt *> $null; & git branch tkt-br
    & git worktree add -q --detach "$wts/detached" *> $null
    Put "$wts/detached/dt.txt" 'dt'; & git -C "$wts/detached" add dt.txt
    $env:GIT_AUTHOR_DATE = "$then +0000"; $env:GIT_COMMITTER_DATE = "$then +0000"
    & git -C "$wts/detached" commit -q -m detached *> $null
    Remove-Item Env:GIT_AUTHOR_DATE, Env:GIT_COMMITTER_DATE
    & git worktree add -q -b wt-locked-br "$wts/locked" *> $null; & git worktree lock "$wts/locked"
    & git worktree add -q -b wt-active-br "$wts/active" *> $null
    & git worktree add -q -b wt-env-br "$wts/envwt" *> $null; Put "$wts/envwt/.env.local" 'e'
    Put "$wts/fresh/build/.env.production" 'p'
    foreach ($d in @("$repo/.worktrees/clean", "$repo/.worktrees/tkt", "$wts/stale", "$wts/envwt", "$wts/detached")) {
      Get-ChildItem -LiteralPath $d -Recurse -Force -File | ForEach-Object { $_.LastWriteTime = (Get-Date).AddDays(-3) }
    }
    & git checkout -q -b live-br *> $null; Put "$repo/l.txt" 'l'; & git add l.txt; & git commit -q -m live *> $null; & git checkout -q main *> $null
    [void][IO.Directory]::CreateDirectory("$repo/node_modules/a")
    Put "$repo/.skillator/old-test.txt" 'old'; Put "$repo/.skillator/kept-test.txt" 'kept'; Put "$repo/.skillator/fresh-test.txt" 'fresh'
    Put "$repo/.skillator/x-npm-cache/c.bin" 'c'; Put "$repo/notes.tmp" 'n'
    Put "$repo/.skillator/run-9-x.md" 'r'; Put "$repo/.skillator/sessions/s.md" 's'; Put "$repo/docs/handoffs/h.md" 'h'
    Put "$repo/.env.local" 'e'; Put "$repo/TICKETS-archive.md" 'a'; Put "$repo/secretdir/.env" 's'
    Put "$repo/dist/app.js" 'd'; Put "$repo/node_modules/a/i.js" 'm'
    [IO.File]::WriteAllBytes("$repo/blob.bin", (New-Object byte[] 100000))
    Put "$repo/.skillator/y-test/sub/dist/o.js" 'y'; [IO.File]::WriteAllText("$repo/.skillator/y-test/.gitignore", "dist/`n")
    Put "$repo/build/x.js" 'b'; Put "$repo/out/o.js" 'o'; Put "$repo/.skillator/base-test.txt" 'b'
    Old @('build/x.js', 'out/o.js', '.skillator/base-test.txt')
    Old @('.skillator/old-test.txt', '.skillator/kept-test.txt', '.skillator/x-npm-cache/c.bin', 'notes.tmp', 'dist/app.js', '.skillator/y-test/sub/dist/o.js', '.skillator/y-test/.gitignore')

    $snapshot = { (@(& git status --porcelain) + @(Get-ChildItem -LiteralPath $repo -Recurse -Force -Name | Where-Object { $_ -notmatch '^\.git([\\/]|$)' -and $_ -notmatch 'snap-last\.tsv' } | Sort-Object)) -join "`n" }
    $before = & $snapshot
    $out = Snap scan; $rc0 = $rc
    $after = & $snapshot
    $rows = Parse $out
    T 'scan exits 0' ($rc0 -eq 0)
    T 'scan is read-only' ($before -ceq $after)
    T 'scan writes snap-last.tsv' ([IO.File]::Exists("$repo/.skillator/snap-last.tsv"))
    T 'worktree merged+clean -> safe' (Has $rows worktrees safe '/.worktrees/clean')
    T 'worktree dirty -> review' (Has $rows worktrees review '/wts/dirty')
    T 'worktree prunable -> safe' (Has $rows worktrees safe '/wts/gone')
    T 'worktree stale 20d -> safe' (Has $rows worktrees safe '/wts/stale')
    T 'worktree locked -> keep' (Has $rows worktrees keep '/wts/locked')
    T 'worktree merged but changed today -> review' (Has $rows worktrees review '/wts/active')
    T 'worktree with ignored .env -> review' (Has $rows worktrees review '/wts/envwt' 'ignored .env files')
    T 'linked worktree build holding .env not listed' (Gone $rows '/wts/fresh/build/')
    T 'scratch dir listed once' (Has $rows scratch safe '.skillator/y-test/')
    T 'nothing nested inside a listed dir' (Gone $rows '.skillator/y-test/sub/dist/')
    T 'worktree fresh unmerged -> not listed' (@($rows | Where-Object { $_.Cat -eq 'worktrees' -and $_.Path.EndsWith('/wts/fresh') }).Count -eq 0)
    T 'merged branch -> safe' (Has $rows branches safe 'merged-br')
    T 'unmerged branch not listed' (Gone $rows 'live-br')
    T 'checked-out branch not listed' (Gone $rows 'wt-merged')
    T 'scratch old -> safe' (Has $rows scratch safe '.skillator/old-test.txt')
    T 'scratch in open ticket -> keep' (Has $rows scratch keep '.skillator/kept-test.txt')
    T 'scratch < 1 day -> review' (Has $rows scratch review '.skillator/fresh-test.txt')
    T 'scratch npm-cache dir -> safe' (Has $rows scratch safe '.skillator/x-npm-cache/')
    T 'scratch *.tmp -> safe' (Has $rows scratch safe 'notes.tmp')
    T 'build dist -> safe' (Has $rows builds safe 'dist/')
    T 'main node_modules -> review' (Has $rows builds review 'node_modules/')
    T 'worktree node_modules -> safe' (Has $rows builds safe '/wts/fresh/node_modules/')
    T 'big untracked -> review' (Has $rows big review 'blob.bin')
    T 'branch named in an open ticket -> keep' (Has $rows branches keep 'tkt-br' 'referenced by an open ticket')
    T 'worktree named in an open ticket -> keep' (Has $rows worktrees keep '/.worktrees/tkt' 'referenced by an open ticket')
    T 'build dir named in an open ticket -> keep' (Has $rows builds keep 'build/' 'referenced by an open ticket')
    T 'scratch named by basename in an open ticket -> keep' (Has $rows scratch keep '.skillator/base-test.txt' 'referenced by an open ticket')
    T 'detached worktree with unmerged commits -> review' (Has $rows worktrees review '/wts/detached' 'detached with unmerged commits')
    T 'untracked non-ignored build dir -> review' (Has $rows builds review 'out/' 'untracked, not ignored - may be hand-written')
    foreach ($p in @('.env.local', '.skillator/run-9-x.md', '.skillator/sessions/', 'docs/handoffs/', 'docs/', 'TICKETS-archive.md', 'TICKETS.md',
                     'secretdir/', '.worktrees/', '.skillator/snap-last.tsv', '.skillator/', 'README.md', '.gitignore')) {
      T "protected never listed: $p" (Gone $rows $p)
    }
    T 'ids are category-prefixed' (@($rows | Where-Object { $_.Id -notmatch '^[wbsdg][0-9]+$' }).Count -eq 0)
    T 'totals per rating' (@($out | Where-Object { $_ -and $_.StartsWith('TOTAL') }).Count -eq 3)
    T '--days 30 drops the 20d worktree' (Gone (Parse (Snap scan --days 30)) '/wts/stale')
    T '--json emits items' ((@(Snap scan --json) -join "`n") -match '"category": *"scratch"')

    $rows = Parse (Snap scan)
    [void](Snap apply (IdOf $rows '.skillator/kept-test.txt'))
    T 'apply refuses a keep item' ($rc -ne 0 -and [IO.File]::Exists("$repo/.skillator/kept-test.txt"))
    $res = Snap apply (IdOf $rows '/wts/dirty')
    T 'dirty worktree survives apply by id (no --force)' ([IO.File]::Exists("$wts/dirty/untracked.txt"))
    T 'dirty worktree apply reports failure' ($rc -ne 0)
    T 'failed worktree not reported snapped, FREED 0' (NoSnap $res)
    $rows = Parse (Snap scan)
    [IO.File]::AppendAllText("$repo/dist/app.js", "more`n")
    [void](Snap apply (IdOf $rows 'dist/'))
    T 'apply refuses an item changed since scan' ($rc -ne 0)
    T 'changed item untouched' ([IO.File]::Exists("$repo/dist/app.js"))
    [void](Snap apply); T 'apply needs a target' ($rc -ne 0)
    [void](Snap apply s99); T 'apply rejects an unknown id' ($rc -ne 0)
    $rows = Parse (Snap scan)
    [void](Snap apply scratch)
    T 'apply scratch removes safe scratch' (-not (Test-Path "$repo/.skillator/old-test.txt") -and -not (Test-Path "$repo/.skillator/x-npm-cache") -and -not (Test-Path "$repo/notes.tmp"))
    T 'apply scratch leaves review scratch' ([IO.File]::Exists("$repo/.skillator/fresh-test.txt"))
    T 'apply scratch leaves other categories' ([IO.File]::Exists("$repo/dist/app.js") -and (Test-Git show-ref --verify --quiet refs/heads/merged-br))
    $rows = Parse (Snap scan)
    $res = Snap apply safe
    T 'apply safe removes merged worktree' (-not (Test-Path "$repo/.worktrees/clean"))
    T 'worktree branch kept after remove' (Test-Git show-ref --verify --quiet refs/heads/wt-merged)
    T 'apply safe prunes missing worktree' (-not ((@(& git worktree list --porcelain) -join "`n") -match '/wts/gone'))
    T 'apply safe removes stale worktree' (-not (Test-Path "$wts/stale"))
    T 'apply safe deletes merged branch' (-not (Test-Git show-ref --verify --quiet refs/heads/merged-br))
    T 'unmerged branch kept' (Test-Git show-ref --verify --quiet refs/heads/live-br)
    T 'apply safe removes dist and worktree node_modules' (-not (Test-Path "$repo/dist") -and -not (Test-Path "$wts/fresh/node_modules"))
    T 'apply safe reports FREED' (@($res | Where-Object { $_ -and $_.StartsWith('FREED') }).Count -eq 1)
    T 'locked worktree kept' ([IO.Directory]::Exists("$wts/locked"))
    T 'dirty worktree kept' ([IO.File]::Exists("$wts/dirty/untracked.txt"))
    T 'main node_modules kept (review)' ([IO.File]::Exists("$repo/node_modules/a/i.js"))
    T 'big file kept (review)' ([IO.File]::Exists("$repo/blob.bin"))
    T 'worktree with ignored .env kept' ([IO.File]::Exists("$wts/envwt/.env.local"))
    T 'linked worktree build/.env.production survives apply safe' ([IO.File]::Exists("$wts/fresh/build/.env.production"))
    T 'ticket-named branch, worktree and build survive apply safe' ((Test-Git show-ref --verify --quiet refs/heads/tkt-br) -and [IO.Directory]::Exists("$repo/.worktrees/tkt") -and [IO.File]::Exists("$repo/build/x.js"))
    T 'detached worktree with unmerged commits survives apply safe' ([IO.File]::Exists("$wts/detached/dt.txt"))
    T 'untracked non-ignored build dir survives apply safe' ([IO.File]::Exists("$repo/out/o.js"))
    $rows = Parse (Snap scan)
    [void](Snap apply (IdOf $rows '.skillator/fresh-test.txt'))
    T 'review item removed when named by id' (-not (Test-Path "$repo/.skillator/fresh-test.txt"))
    # a removal that fails must say so: hold a file the apply cannot delete
    Put "$repo/.skillator/lock-test/held.txt" 'l'; Old @('.skillator/lock-test/held.txt')
    $rows = Parse (Snap scan); $lid = IdOf $rows '.skillator/lock-test/'
    $fh = [IO.File]::Open("$repo/.skillator/lock-test/held.txt", 'Open', 'Read', 'None')
    try { $res = Snap apply $lid } finally { $fh.Close() }
    T 'undeletable item -> failed could not remove' (@($res | Where-Object { $_ -and $_.StartsWith("failed`t$lid`t") -and $_.Contains('could not remove') }).Count -eq 1)
    T 'undeletable item not reported snapped, FREED 0' (NoSnap $res)
    T 'undeletable item apply exits non-zero' ($rc -ne 0)
    foreach ($f in @('.env.local', '.skillator/run-9-x.md', '.skillator/sessions/s.md', 'docs/handoffs/h.md', 'TICKETS-archive.md', 'TICKETS.md', 'secretdir/.env', 'README.md')) {
      T "protected survives: $f" ([IO.File]::Exists("$repo/$f"))
    }
  } finally {
    Set-Location $home0
    & git -C $repo worktree unlock "$wts/locked" *> $null
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Out "selftest: $($script:pass) passed, $($script:fail) failed"
  if ($script:fail -ne 0) { exit 1 }
  exit 0
}

$argv = [string[]]@($args)
if ($argv.Count -ge 1 -and $argv[0] -ceq '-Mode') { $argv = [string[]]@($argv | Select-Object -Skip 1) }
$mode = 'scan'; $rest = [string[]]@()
if ($argv.Count -ge 1) { $mode = $argv[0]; $rest = [string[]]@($argv | Select-Object -Skip 1) }
switch -casesensitive ($mode) {
  'scan' { Invoke-Scan $rest; exit 0 }
  'apply' { Invoke-Apply $rest; exit 0 }
  'selftest' { Invoke-Selftest }
  default { Stop-Snap 'usage: snap.ps1 scan [--days N] [--json] | apply <id|safe|category>... | selftest' }
}
