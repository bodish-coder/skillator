#!/bin/sh
# snap.sh - snap-thanos: find removable disk bloat in a git repo, remove only what was approved.
#   sh snap.sh scan [--days N] [--json]   read-only report; writes .skillator/snap-last.tsv
#   sh snap.sh apply <id|safe|category>... re-checks each item, then removes it
#   sh snap.sh selftest                     fixture repo, asserts ratings and apply guards
# Twin: snap.ps1 (same args, byte-identical scan output).
set -u
TAB=$(printf '\t')

die() { echo "snap: $1" >&2; exit 2; }

BUILD_NAMES=' dist build out .next target __pycache__ .pytest_cache coverage node_modules '

# The main worktree is the first entry of `git worktree list`, wherever this runs from.
find_root() {
  git rev-parse --show-toplevel >/dev/null 2>&1 || die "not inside a git work tree"
  root=$(git worktree list --porcelain | awk 'NR == 1 { sub(/^worktree /, ""); print; exit }')
  [ -n "$root" ] || die "no main worktree"
  now=$(date +%s)
}

default_branch() {
  d=$(git -C "$root" symbolic-ref -q refs/remotes/origin/HEAD 2>/dev/null); d=${d#refs/remotes/origin/}
  for c in "$d" main master; do
    [ -n "$c" ] && git -C "$root" show-ref --verify --quiet "refs/heads/$c" && { echo "$c"; return; }
  done
  git -C "$root" symbolic-ref -q --short HEAD 2>/dev/null
}

# stat_kind: GNU stat (-c) or BSD stat (-f), decided once
stat_kind() {
  [ -n "${stk:-}" ] && return
  if stat -c %Y / >/dev/null 2>&1; then stk=gnu; else stk=bsd; fi
}

# probe <abs path> -> "<bytes> <age days> <inner 0|1>": regular files only (symlinks not
# followed), age from the newest file (or the path itself when it holds none); inner=1 when a
# .env*, .git or ticket board sits anywhere below it outside node_modules. POSIX find + stat
# (GNU or BSD); always prints three numbers.
probe() {
  stat_kind
  if [ "$stk" = gnu ]; then own=$(stat -c %Y "$1" 2>/dev/null); else own=$(stat -f %m "$1" 2>/dev/null); fi
  {
    if [ "$stk" = gnu ]; then find "$1" -type f -exec stat -c 'f %s %Y' {} + 2>/dev/null
    else find "$1" -type f -exec stat -f 'f %z %m' {} + 2>/dev/null; fi
    case "${1##*/}" in node_modules) ;; *)
      find "$1" -name node_modules -prune -o \( -name '.env*' -o -name .git -o -name TICKETS.md -o -name TICKETS-archive.md \) -print 2>/dev/null |
        awk -v s="$1" '$0 != s { print "i"; exit }' ;;
    esac
  } | awk -v now="$now" -v own="${own:-$now}" '
    $1 == "f" { s += $2; n++; if ($3 > nw) nw = $3 }
    $1 == "i" { inner = 1 }
    END {
      if (!n) nw = own; a = int((now - nw) / 86400); if (a < 0) a = 0
      printf "%d %d %d\n", s, a, inner + 0 }'
}

# protected_name <rel path>: the hard-coded never-list, by path alone.
protected_name() {
  p=${1%/}
  case "$p" in
    ''|.git|.git/*|.skillator|docs|.claude|.claude/*) return 0 ;;
    .skillator/run*.md|.skillator/team.md|.skillator/sessions|.skillator/sessions/*) return 0 ;;
    .skillator/grayskull.md|.skillator/tiers.local.md|.skillator/priority-rules.md) return 0 ;;
    .skillator/snap-last.tsv|.skillator/snap-*.md) return 0 ;;
    docs/handoffs|docs/handoffs/*|docs/sessions|docs/sessions/*) return 0 ;;
  esac
  case "${p##*/}" in TICKETS.md|TICKETS-archive.md|.env*) return 0 ;; esac
  return 1
}

# is_protected <rel path> <abs path>: by name, or by what a directory holds.
is_protected() {
  protected_name "$1" && return 0
  [ -d "$2" ] || return 1
  set -- $(probe "$2") 0 0 0
  [ "$3" = 1 ]
}

# Untracked + ignored paths of the main worktree, directories collapsed; a collapsed
# .skillator/ or docs/ is opened one level so its children can be rated.
entries() {
  { git -C "$root" -c core.quotepath=off ls-files --others --exclude-standard --directory
    git -C "$root" -c core.quotepath=off ls-files --others --ignored --exclude-standard --directory
  } | grep -v '^"' | while IFS= read -r e; do
    case "$e" in
      .skillator/|docs/)
        ls -A "$root/$e" 2>/dev/null | while IFS= read -r c; do
          if [ -d "$root/$e$c" ] && [ ! -L "$root/$e$c" ]; then echo "$e$c/"; else echo "$e$c"; fi
        done ;;
      *) echo "$e" ;;
    esac
  done | LC_ALL=C sort -u | awk 'pd != "" && index($0, pd) == 1 { next } { print } /\/$/ { pd = $0 }'
}

# scratch_pattern <rel path>: sets pat to the matching pattern, or fails.
scratch_pattern() {
  case "$1" in
    .skillator/*test*.txt) pat='.skillator/*test*.txt' ;;
    .skillator/*-test/) pat='.skillator/*-test/' ;;
    .skillator/*-npm-cache/) pat='.skillator/*-npm-cache/' ;;
    .skillator/*-baseline*/) pat='.skillator/*-baseline*/' ;;
    .skillator/baselines/) pat='.skillator/baselines/' ;;
    *.tmp) pat='*.tmp' ;;
    *.log) pat='*.log' ;;
    *.orig) pat='*.orig' ;;
    *.rej) pat='*.rej' ;;
    *~) pat='*~' ;;
    *) return 1 ;;
  esac
}

# ref_by <key>...: "an open ticket" or "a run file" when an open TICKETS.md row or a run file
# names a key as a whole token (a key ending in / may be followed by anything)
ref_by() {
  printf '%s\n' "$@" > "$w/keys"
  LC_ALL=C awk -v kf="$w/keys" -v of="$w/open" '
    function tok(s, key,   o, p, l, r) {
      o = 0
      while ((p = index(substr(s, o + 1), key)) > 0) {
        p += o; l = (p > 1) ? substr(s, p - 1, 1) : ""; r = substr(s, p + length(key), 1)
        if (l !~ /[A-Za-z0-9_.\/-]/ && (key ~ /\/$/ || r !~ /[A-Za-z0-9_-]/)) return 1
        o = p
      }
      return 0
    }
    FILENAME == kf { if ($0 != "") k[++n] = $0; next }
    { for (i = 1; i <= n; i++) if (tok($0, k[i])) { print (FILENAME == of ? "an open ticket" : "a run file"); exit } }' "$w/keys" "$w/open" "$w/runs"
}

# rel_of <abs path>: the path relative to the main worktree, or empty when outside it
rel_of() { case "$1" in "$root"/*) printf '%s' "${1#"$root"/}" ;; esac; }

# is_ignored <rel path>: git ignores it, or a directory above it
is_ignored() { awk -v e="$1" '$0 == e || (/\/$/ && index(e, $0) == 1) { f = 1; exit } END { exit !f }' "$w/ign"; }

# collect <work dir> <days>: one file per category, lines path<TAB>rating<TAB>size<TAB>age<TAB>reason
collect() {
  w=$1; days=$2
  : > "$w/w"; : > "$w/b"; : > "$w/s"; : > "$w/d"; : > "$w/g"; : > "$w/listedwt"; : > "$w/out"
  def=$(default_branch)
  # open-ticket rows and run files: whatever they name is keep, in every category
  if [ -f "$root/TICKETS.md" ]; then awk '/^- \[[^x-]\]/' "$root/TICKETS.md" > "$w/open"; else : > "$w/open"; fi
  : > "$w/runs"; for rf in "$root"/.skillator/run*.md; do [ -f "$rf" ] && { cat "$rf"; echo; } >> "$w/runs"; done
  git -C "$root" worktree list --porcelain | awk '
    function flush() { if (p != "") printf "%s\t%s\t%s\t%s\n", p, h, (b == "" ? "-" : b), (f == "" ? "-" : f); p = h = b = f = "" }
    /^worktree / { flush(); p = substr($0, 10); next }
    /^HEAD / { h = substr($0, 6); next }
    /^branch / { b = substr($0, 8); sub(/^refs\/heads\//, "", b); next }
    /^(prunable|locked|detached|bare)/ { f = f $1 "," }
    END { flush() }' > "$w/wt"
  # worktrees (the first line is the main worktree: never listed)
  checked=" "
  n=0
  while IFS="$TAB" read -r p h b f; do
    n=$((n + 1))
    [ "$b" != "-" ] && checked="$checked$b "
    [ "$n" = 1 ] && continue
    case "$f" in *bare*) continue ;; esac
    ct=$(git -C "$root" log -1 --format=%ct "$h" 2>/dev/null || echo "$now")
    age=$(( (now - ct) / 86400 )); [ "$age" -lt 0 ] && age=0
    locked=; case "$f" in *locked*) locked=1 ;; esac
    # a detached HEAD no branch contains: removing the worktree orphans its commits
    orphan=; [ "$b" = "-" ] && [ -z "$(git -C "$root" for-each-ref --contains "$h" --format=x refs/heads 2>/dev/null | head -n 1)" ] && orphan=1
    wkeys() { ref_by "$p" "$(rel_of "$p")" "$([ "$b" != "-" ] && echo "$b")"; }
    case "$f" in *prunable*)
      r=safe; why=prunable
      if [ -n "$orphan" ]; then why="$why; detached with unmerged commits"; r=review; fi
      if [ -n "$locked" ]; then why="$why; locked"; r=keep; fi
      ref=$(wkeys); if [ -n "$ref" ]; then why="$why; referenced by $ref"; r=keep; fi
      printf '%s\t%s\t0\t%s\t%s\n' "$p" "$r" "$age" "$why" >> "$w/w"; echo "$p" >> "$w/listedwt"; continue ;;
    esac
    why=
    if [ "$b" != "-" ]; then
      if ! git -C "$root" show-ref --verify --quiet "refs/heads/$b"; then why="branch deleted"
      elif [ -n "$def" ] && [ "$b" != "$def" ] && git -C "$root" merge-base --is-ancestor "refs/heads/$b" "refs/heads/$def" 2>/dev/null; then why="merged into $def"
      fi
    elif [ -n "$def" ] && git -C "$root" merge-base --is-ancestor "$h" "refs/heads/$def" 2>/dev/null; then why="merged into $def"
    fi
    if [ "$age" -ge "$days" ]; then why="${why:+$why; }no commit in ${age}d"; fi
    [ -n "$why" ] || continue
    r=safe
    if [ -n "$orphan" ]; then why="$why; detached with unmerged commits"; r=review; fi
    set -- $(probe "$p") 0 0 0
    if [ -n "$(git -C "$p" status --porcelain 2>/dev/null | head -n 1)" ]; then why="$why; dirty"; r=review; fi
    # git worktree remove deletes ignored files without asking: an ignored .env* goes to the owner
    if [ -n "$(git -C "$p" ls-files --others --ignored --exclude-standard -- ':(glob)**/.env*' 2>/dev/null | grep -Ev '(^|/)node_modules/' | head -n 1)" ]; then
      why="$why; ignored .env files"; r=review
    fi
    if [ "$2" -lt 1 ]; then why="$why; changed in the last day"; r=review; fi
    if [ -n "$locked" ]; then why="$why; locked"; r=keep; fi
    ref=$(wkeys); if [ -n "$ref" ]; then why="$why; referenced by $ref"; r=keep; fi
    printf '%s\t%s\t%s\t%s\t%s\n' "$p" "$r" "$1" "$age" "$why" >> "$w/w"; echo "$p" >> "$w/listedwt"
  done < "$w/wt"
  # branches: merged into the default branch, checked out nowhere
  if [ -n "$def" ]; then
    git -C "$root" for-each-ref --format='%(refname:short)' refs/heads | while IFS= read -r b; do
      [ "$b" = "$def" ] && continue
      case "$checked" in *" $b "*) continue ;; esac
      git -C "$root" merge-base --is-ancestor "refs/heads/$b" "refs/heads/$def" 2>/dev/null || continue
      ct=$(git -C "$root" log -1 --format=%ct "refs/heads/$b" 2>/dev/null); [ -n "$ct" ] || ct=$now
      age=$(( (now - ct) / 86400 )); [ "$age" -lt 0 ] && age=0
      r=safe; why="merged into $def"
      ref=$(ref_by "$b"); if [ -n "$ref" ]; then why="$why; referenced by $ref"; r=keep; fi
      printf '%s\t%s\t0\t%s\t%s\n' "$b" "$r" "$age" "$why" >> "$w/b"
    done
  fi
  # main worktree: scratch, builds, big
  entries > "$w/entries"
  git -C "$root" -c core.quotepath=off ls-files --others --ignored --exclude-standard --directory > "$w/ign"
  while IFS= read -r e; do
    abs="$root/${e%/}"
    protected_name "$e" && continue
    set -- $(probe "$abs") 0 0 0; size=$1; age=$2
    [ "$3" = 1 ] && [ -d "$abs" ] && continue
    key=${e%/}; base=${key##*/}
    if scratch_pattern "$e"; then
      r=safe; why="scratch $pat"
      ref=$(ref_by "$key" "$base")
      if [ -n "$ref" ]; then r=keep; why="$why; referenced by $ref"
      elif [ "$age" -lt 1 ]; then r=review; why="$why; younger than 1 day"
      fi
      printf '%s\t%s\t%s\t%s\t%s\n' "$e" "$r" "$size" "$age" "$why" >> "$w/s"; continue
    fi
    case "$e" in */) case "$BUILD_NAMES" in *" $base "*)
      if [ "$base" = node_modules ]; then r=review; why="node_modules in the main worktree"
      elif is_ignored "$e"; then r=safe; why="build output (regenerable)"
      else r=review; why="untracked, not ignored - may be hand-written"
      fi
      ref=$(ref_by "$e"); if [ -n "$ref" ]; then why="$why; referenced by $ref"; r=keep; fi
      printf '%s\t%s\t%s\t%s\t%s\n' "$e" "$r" "$size" "$age" "$why" >> "$w/d"
      continue ;; esac ;; esac
    if [ "$size" -gt 0 ]; then
      r=review; why="large untracked or ignored path"
      ref=$(ref_by "$e"); if [ -n "$ref" ]; then why="$why; referenced by $ref"; r=keep; fi
      printf '%s\t%s\t%s\t%s\t%s\n' "$e" "$r" "$size" "$age" "$why" >> "$w/out"
    fi
  done < "$w/entries"
  # builds inside linked worktrees not already listed as a whole
  sed 1d "$w/wt" | while IFS="$TAB" read -r p h b f; do
    [ -d "$p" ] || continue
    grep -qxF -- "$p" "$w/listedwt" && continue
    git -C "$p" -c core.quotepath=off ls-files --others --ignored --exclude-standard --directory 2>/dev/null | grep -v '^"' | while IFS= read -r e; do
      case "$e" in */) ;; *) continue ;; esac
      base=${e%/}; base=${base##*/}
      case "$BUILD_NAMES" in *" $base "*) ;; *) continue ;; esac
      set -- $(probe "$p/${e%/}") 0 0 0
      [ "$3" = 1 ] && continue
      r=safe; why="build output in a linked worktree (regenerable)"
      rl=$(rel_of "$p/$e")
      ref=$(ref_by "$p/$e" "$rl"); if [ -n "$ref" ]; then why="$why; referenced by $ref"; r=keep; fi
      printf '%s\t%s\t%s\t%s\t%s\n' "$p/$e" "$r" "$1" "$2" "$why" >> "$w/d"
    done
  done
  LC_ALL=C sort -t "$TAB" -k3,3nr -k1,1 "$w/out" | head -n 10 > "$w/g"
}

# emit <work dir> -> item lines (ID category rating size age path reason) + TOTAL lines
emit() {
  for c in w:worktrees b:branches s:scratch d:builds g:big; do
    k=${c%%:*}; name=${c#*:}
    if [ "$k" = g ]; then cat "$w/g"; else LC_ALL=C sort "$w/$k"; fi | awk -F"$TAB" -v k="$k" -v c="$name" -v OFS="$TAB" \
      '{ print k NR, c, $2, $3, $4, $1, $5 }'
  done
}

totals() {
  awk -F"$TAB" -v OFS="$TAB" '{ n[$3]++; s[$3] += $4 }
    END { split("safe review keep", r, " "); for (i = 1; i <= 3; i++) printf "TOTAL\t%s\t%d\t%d\n", r[i], n[r[i]], s[r[i]] }'
}

json_str() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

scan() {
  days=14; json=
  while [ $# -gt 0 ]; do
    case "$1" in
      --days) [ $# -ge 2 ] || die "--days needs a number"; days=$2; shift 2 ;;
      --json) json=1; shift ;;
      *) die "scan: unknown argument $1" ;;
    esac
  done
  case "$days" in ''|*[!0-9]*) die "--days needs a number" ;; esac
  find_root
  w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
  collect "$w" "$days"
  emit "$w" > "$w/items"
  mkdir -p "$root/.skillator"
  { printf '# snap-thanos scan\t%s\t%s\n' "$root" "$days"; cat "$w/items"; } > "$root/.skillator/snap-last.tsv"
  if [ -n "$json" ]; then
    printf '{"root": "%s", "days": %s, "items": [' "$(json_str "$root")" "$days"
    sep=
    while IFS="$TAB" read -r id c r s a p why; do
      printf '%s\n  {"id": "%s", "category": "%s", "rating": "%s", "size": %s, "age": %s, "path": "%s", "reason": "%s"}' \
        "$sep" "$id" "$c" "$r" "$s" "$a" "$(json_str "$p")" "$(json_str "$why")"
      sep=,
    done < "$w/items"
    printf '\n], "totals": {'
    totals < "$w/items" | awk -F"$TAB" '{ printf "%s\"%s\": {\"count\": %s, \"bytes\": %s}", (NR > 1 ? ", " : ""), $2, $3, $4 }'
    printf '}}\n'
  else
    cat "$w/items"
    totals < "$w/items"
  fi
}

# apply: resolve targets against snap-last.tsv, re-scan, act only on items that still match.
apply() {
  [ $# -gt 0 ] || die "apply needs ids, 'safe' or a category (worktrees branches scratch builds big)"
  find_root
  last="$root/.skillator/snap-last.tsv"
  [ -f "$last" ] || die "no scan on record - run: snap.sh scan"
  IFS="$TAB" read -r _ lroot ldays < "$last"
  [ "$lroot" = "$root" ] || die "the last scan was of $lroot - run scan here first"
  w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
  sed 1d "$last" > "$w/last"
  : > "$w/sel"
  for a in "$@"; do
    case "$a" in
      safe) awk -F"$TAB" '$3 == "safe"' "$w/last" >> "$w/sel" ;;
      worktrees|branches|scratch|builds|big) awk -F"$TAB" -v c="$a" '$2 == c && $3 == "safe"' "$w/last" >> "$w/sel" ;;
      *) line=$(awk -F"$TAB" -v i="$a" '$1 == i' "$w/last")
         [ -n "$line" ] || die "unknown id $a - not in the last scan"
         printf '%s\n' "$line" >> "$w/sel" ;;
    esac
  done
  LC_ALL=C sort -u "$w/sel" -o "$w/sel"
  # fresh scan to re-check every item (same --days as the recorded scan)
  collect "$w" "${ldays:-14}"
  emit "$w" > "$w/now"
  freed=0; failed=0
  for k in w b s d g; do
    awk -F"$TAB" -v k="$k" 'substr($1, 1, 1) == k' "$w/sel" | while IFS="$TAB" read -r id c r s a p why; do
      cur=$(awk -F"$TAB" -v c="$c" -v p="$p" -v OFS="$TAB" '$2 == c && $6 == p { print $3, $4; exit }' "$w/now")
      if [ "$r" = keep ]; then echo "refused${TAB}$id${TAB}$p${TAB}rated keep"; echo x >> "$w/fail"; continue; fi
      if [ "$cur" != "$r$TAB$s" ]; then echo "refused${TAB}$id${TAB}$p${TAB}changed since scan - rescan"; echo x >> "$w/fail"; continue; fi
      case "$c" in
        worktrees)
          if [ -d "$p" ]; then
            git -C "$root" worktree remove "$p" >/dev/null 2>"$w/err" || { echo "failed${TAB}$id${TAB}$p${TAB}$(head -n 1 "$w/err")"; echo x >> "$w/fail"; continue; }
          fi
          git -C "$root" worktree prune ;;
        branches)
          git -C "$root" branch -d "$p" >/dev/null 2>"$w/err" || { echo "failed${TAB}$id${TAB}$p${TAB}$(head -n 1 "$w/err")"; echo x >> "$w/fail"; continue; } ;;
        *)
          case "$p" in /*|[A-Za-z]:/*) abs=${p%/} ;; *) abs="$root/${p%/}" ;; esac
          case "/$p/" in */../*) echo "refused${TAB}$id${TAB}$p${TAB}path escapes the repo"; echo x >> "$w/fail"; continue ;; esac
          is_protected "$p" "$abs" && { echo "refused${TAB}$id${TAB}$p${TAB}protected"; echo x >> "$w/fail"; continue; }
          rm -rf -- "$abs" 2>/dev/null
          if [ -e "$abs" ] || [ -L "$abs" ]; then echo "failed${TAB}$id${TAB}$p${TAB}could not remove"; echo x >> "$w/fail"; continue; fi ;;
      esac
      echo "snapped${TAB}$id${TAB}$p${TAB}$s"
      echo "$s" >> "$w/freed"
    done
  done
  freed=$(awk '{ s += $1 } END { printf "%d", s }' "$w/freed" 2>/dev/null || echo 0)
  echo "FREED${TAB}${freed:-0}"
  [ ! -s "$w/fail" ]
}

# ---------------------------------------------------------------- selftest
selftest() {
  self=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/$(basename -- "$0")
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  pass=0; fail=0
  ok()  { pass=$((pass + 1)); echo "PASS $1"; }
  bad() { fail=$((fail + 1)); echo "FAIL $1"; }
  ago3=$(( $(date +%s) - 3 * 86400 ))
  ts=$(date -d "@$ago3" +%Y%m%d%H%M 2>/dev/null || date -r "$ago3" +%Y%m%d%H%M)
  old() { touch -t "$ts" "$@"; }
  repo=$tmp/repo; wts=$tmp/wts
  mkdir -p "$repo" "$wts"
  cd "$repo" || exit 2
  git init -q -b main . && git config user.email t@t && git config user.name t && git config commit.gpgsign false
  printf 'node_modules/\ndist/\nbuild/\n.env*\n*.log\n.skillator/snap-last.tsv\n' > .gitignore
  printf '# Tickets\n- [ ] F1 - keep .skillator/kept-test.txt\n- [x] F2 - done .skillator/old-test.txt\n- [ ] F3 - wip on tkt-br and .worktrees/tkt\n- [ ] F4 - check build/ by hand\n- [ ] F5 - see base-test.txt\n' > TICKETS.md
  echo hi > README.md
  git add -A && git commit -q -m init
  git branch merged-br
  git worktree add -q -b wt-merged .worktrees/clean
  git worktree add -q -b wt-dirty-br "$wts/dirty"; echo x > "$wts/dirty/untracked.txt"
  git worktree add -q -b wt-gone-br "$wts/gone"; rm -rf "$wts/gone"
  git worktree add -q -b wt-fresh-br "$wts/fresh"
  (cd "$wts/fresh" && echo f > f.txt && git add f.txt && git commit -q -m fresh)
  mkdir -p "$wts/fresh/node_modules/pkg"; echo nm > "$wts/fresh/node_modules/pkg/i.js"
  git worktree add -q -b wt-stale-br "$wts/stale"
  then=$(( $(date +%s) - 20 * 86400 ))
  (cd "$wts/stale" && echo s > s.txt && git add s.txt && GIT_AUTHOR_DATE="$then +0000" GIT_COMMITTER_DATE="$then +0000" git commit -q -m stale)
  git worktree add -q -b wt-tkt .worktrees/tkt; git branch tkt-br
  git worktree add -q --detach "$wts/detached"
  (cd "$wts/detached" && echo dt > dt.txt && git add dt.txt && GIT_AUTHOR_DATE="$then +0000" GIT_COMMITTER_DATE="$then +0000" git commit -q -m detached)
  git worktree add -q -b wt-locked-br "$wts/locked"; git worktree lock "$wts/locked"
  git worktree add -q -b wt-active-br "$wts/active"
  git worktree add -q -b wt-env-br "$wts/envwt"; echo e > "$wts/envwt/.env.local"
  mkdir -p "$wts/fresh/build"; echo p > "$wts/fresh/build/.env.production"
  find .worktrees/clean .worktrees/tkt "$wts/stale" "$wts/envwt" "$wts/detached" -exec touch -t "$ts" {} +
  git checkout -q -b live-br && echo l > l.txt && git add l.txt && git commit -q -m live && git checkout -q main
  mkdir -p .skillator/x-npm-cache .skillator/sessions docs/handoffs dist node_modules/a secretdir
  mkdir -p .skillator/y-test/sub/dist; echo y > .skillator/y-test/sub/dist/o.js
  printf 'dist/\n' > .skillator/y-test/.gitignore
  old .skillator/y-test/sub/dist/o.js .skillator/y-test/.gitignore
  echo old > .skillator/old-test.txt; echo kept > .skillator/kept-test.txt; echo fresh > .skillator/fresh-test.txt
  echo c > .skillator/x-npm-cache/c.bin; echo n > notes.tmp
  echo r > .skillator/run-9-x.md; echo s > .skillator/sessions/s.md; echo h > docs/handoffs/h.md
  echo e > .env.local; echo a > TICKETS-archive.md; echo s > secretdir/.env
  echo d > dist/app.js; echo m > node_modules/a/i.js
  head -c 100000 /dev/zero > blob.bin
  mkdir -p build out; echo b > build/x.js; echo o > out/o.js; echo b > .skillator/base-test.txt
  old build/x.js out/o.js .skillator/base-test.txt
  old .skillator/old-test.txt .skillator/kept-test.txt .skillator/x-npm-cache/c.bin notes.tmp dist/app.js

  # has <category> <rating> <path-suffix> [reason-part]; gone <path-suffix> (no line at all)
  has() { printf '%s\n' "$out" | awk -F"$TAB" -v c="$1" -v r="$2" -v p="$3" -v w="${4:-}" '
    $2 == c && $3 == r && length($6) >= length(p) && substr($6, length($6) - length(p) + 1) == p && (w == "" || index($7, w)) { f = 1 } END { exit !f }'; }
  # nosnap: the last apply output ($res) printed no snapped line and freed nothing
  nosnap() { ! printf '%s\n' "$res" | grep -q '^snapped' && printf '%s\n' "$res" | grep -qx "FREED${TAB}0"; }
  gone() { printf '%s\n' "$out" | awk -F"$TAB" -v p="$1" '
    length($6) >= length(p) && substr($6, length($6) - length(p) + 1) == p { f = 1 } END { exit f }'; }
  t() { d=$1; shift; if "$@"; then ok "$d"; else bad "$d"; fi; }
  idof() { printf '%s\n' "$out" | awk -F"$TAB" -v p="$1" 'length($6) >= length(p) && substr($6, length($6) - length(p) + 1) == p { print $1; exit }'; }

  before=$(git status --porcelain; find . -path ./.git -prune -o -print | LC_ALL=C sort | grep -v 'snap-last.tsv')
  out=$(sh "$self" scan); rc=$?
  after=$(git status --porcelain; find . -path ./.git -prune -o -print | LC_ALL=C sort | grep -v 'snap-last.tsv')
  t "scan exits 0" [ "$rc" = 0 ]
  t "scan is read-only" [ "$before" = "$after" ]
  t "scan writes snap-last.tsv" [ -f .skillator/snap-last.tsv ]
  t "worktree merged+clean -> safe" has worktrees safe /.worktrees/clean
  t "worktree dirty -> review" has worktrees review /wts/dirty
  t "worktree prunable -> safe" has worktrees safe /wts/gone
  t "worktree stale 20d -> safe" has worktrees safe /wts/stale
  t "worktree locked -> keep" has worktrees keep /wts/locked
  t "worktree merged but changed today -> review" has worktrees review /wts/active
  t "worktree with ignored .env -> review" has worktrees review /wts/envwt "ignored .env files"
  t "linked worktree build holding .env not listed" gone /wts/fresh/build/
  t "scratch dir listed once" has scratch safe .skillator/y-test/
  t "nothing nested inside a listed dir" gone .skillator/y-test/sub/dist/
  t "worktree fresh unmerged -> not listed" sh -c "printf '%s\n' \"\$1\" | awk -F'$TAB' '\$2==\"worktrees\" && \$6 ~ /wts\\/fresh\$/ {f=1} END {exit f}'" _ "$out"
  t "main worktree never listed" gone "$(basename "$repo")"
  t "merged branch -> safe" has branches safe merged-br
  t "unmerged branch not listed" gone live-br
  t "checked-out branch not listed" gone wt-merged
  t "scratch old -> safe" has scratch safe .skillator/old-test.txt
  t "scratch in open ticket -> keep" has scratch keep .skillator/kept-test.txt
  t "scratch < 1 day -> review" has scratch review .skillator/fresh-test.txt
  t "scratch npm-cache dir -> safe" has scratch safe .skillator/x-npm-cache/
  t "scratch *.tmp -> safe" has scratch safe notes.tmp
  t "build dist -> safe" has builds safe dist/
  t "main node_modules -> review" has builds review node_modules/
  t "worktree node_modules -> safe" has builds safe /wts/fresh/node_modules/
  t "big untracked -> review" has big review blob.bin
  t "branch named in an open ticket -> keep" has branches keep tkt-br "referenced by an open ticket"
  t "worktree named in an open ticket -> keep" has worktrees keep /.worktrees/tkt "referenced by an open ticket"
  t "build dir named in an open ticket -> keep" has builds keep build/ "referenced by an open ticket"
  t "scratch named by basename in an open ticket -> keep" has scratch keep .skillator/base-test.txt "referenced by an open ticket"
  t "detached worktree with unmerged commits -> review" has worktrees review /wts/detached "detached with unmerged commits"
  t "untracked non-ignored build dir -> review" has builds review out/ "untracked, not ignored - may be hand-written"
  # probe must not lean on GNU find/stat: shims reject -printf and stat -c, and play BSD stat -f
  shim=$tmp/shim; mkdir -p "$shim"; rfind=$(command -v find); rstat=$(command -v stat)
  printf '#!/bin/sh\nfor a in "$@"; do case "$a" in -printf|-mindepth|-maxdepth) echo "find: $a: unknown primary" >&2; exit 1 ;; esac; done\nexec "%s" "$@"\n' "$rfind" > "$shim/find"
  printf '#!/bin/sh\ncase "$1" in -c) echo "stat: illegal option -- c" >&2; exit 1 ;; -f) f=$(printf %%s "$2" | sed "s/%%z/%%s/g; s/%%m/%%Y/g"); shift 2; exec "%s" -c "$f" "$@" ;; esac\nexec "%s" "$@"\n' "$rstat" "$rstat" > "$shim/stat"
  chmod +x "$shim/find" "$shim/stat"
  bsd=$(PATH="$shim:$PATH" sh "$self" scan 2>&1); rc=$?
  t "scan with BSD-only find/stat exits 0" [ "$rc" = 0 ]
  t "scan with BSD-only find/stat gives the same report" [ "$bsd" = "$out" ]
  for p in .env.local .skillator/run-9-x.md .skillator/sessions/ docs/handoffs/ docs/ TICKETS-archive.md TICKETS.md \
           secretdir/ .worktrees/ .skillator/snap-last.tsv .skillator/ README.md .gitignore; do
    t "protected never listed: $p" gone "$p"
  done
  t "ids are category-prefixed" sh -c "printf '%s\n' \"\$1\" | awk -F'$TAB' '\$1 != \"TOTAL\" && \$1 !~ /^[wbsdg][0-9]+\$/ {f=1} END {exit f}'" _ "$out"
  t "totals per rating" sh -c "printf '%s\n' \"\$1\" | grep -c '^TOTAL' | grep -qx 3" _ "$out"
  out=$(sh "$self" scan --days 30)
  t "--days 30 drops the 20d worktree" gone /wts/stale
  t "--json emits items" sh -c "sh '$self' scan --json | grep -q '\"category\": *\"scratch\"'"

  # twin parity: same fixture, same scan bytes
  if command -v powershell.exe >/dev/null 2>&1 && [ -f "${self%.sh}.ps1" ]; then
    a=$(sh "$self" scan)
    b=$(powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "${self%.sh}.ps1" 2>/dev/null || echo "${self%.sh}.ps1")" scan | tr -d '\r')
    t "ps1 twin scan output identical" [ "$a" = "$b" ]
    [ "$a" = "$b" ] || { printf '%s\n' "$a" > "$tmp/a"; printf '%s\n' "$b" > "$tmp/b"; diff "$tmp/a" "$tmp/b" | head -20; }
  else
    echo "SKIP ps1 twin parity (no powershell.exe)"
  fi

  # apply guards
  out=$(sh "$self" scan)
  sh "$self" apply "$(idof .skillator/kept-test.txt)" >/dev/null 2>&1; rc=$?
  t "apply refuses a keep item" [ "$rc" != 0 ] && [ -f .skillator/kept-test.txt ]
  t "keep file still there" [ -f .skillator/kept-test.txt ]
  res=$(sh "$self" apply "$(idof /wts/dirty)" 2>&1); rc=$?
  t "dirty worktree survives apply by id (no --force)" [ -f "$wts/dirty/untracked.txt" ]
  t "dirty worktree apply reports failure" [ "$rc" != 0 ]
  t "failed worktree not reported snapped, FREED 0" nosnap
  out=$(sh "$self" scan)
  echo more >> dist/app.js
  sh "$self" apply "$(idof dist/)" >/dev/null 2>&1; rc=$?
  t "apply refuses an item changed since scan" [ "$rc" != 0 ]
  t "changed item untouched" [ -f dist/app.js ]
  t "apply needs a target" sh -c "! sh '$self' apply >/dev/null 2>&1"
  t "apply rejects an unknown id" sh -c "! sh '$self' apply s99 >/dev/null 2>&1"
  out=$(sh "$self" scan)
  sh "$self" apply scratch >/dev/null 2>&1
  t "apply scratch removes safe scratch" [ ! -e .skillator/old-test.txt ] && [ ! -e .skillator/x-npm-cache ] && [ ! -e notes.tmp ]
  t "apply scratch leaves review scratch" [ -f .skillator/fresh-test.txt ]
  t "apply scratch leaves other categories" [ -f dist/app.js ] && git show-ref --verify --quiet refs/heads/merged-br
  out=$(sh "$self" scan)
  res=$(sh "$self" apply safe 2>&1)
  t "apply safe removes merged worktree" [ ! -e .worktrees/clean ]
  t "worktree branch kept after remove" git show-ref --verify --quiet refs/heads/wt-merged
  t "apply safe prunes missing worktree" sh -c "! git worktree list --porcelain | grep -q '/wts/gone'"
  t "apply safe removes stale worktree" [ ! -e "$wts/stale" ]
  t "apply safe deletes merged branch" sh -c "! git show-ref --verify --quiet refs/heads/merged-br"
  t "unmerged branch kept" git show-ref --verify --quiet refs/heads/live-br
  t "apply safe removes dist and worktree node_modules" [ ! -e dist ] && [ ! -e "$wts/fresh/node_modules" ]
  t "apply safe reports FREED" sh -c "printf '%s\n' \"\$1\" | grep -q '^FREED'" _ "$res"
  t "locked worktree kept" [ -d "$wts/locked" ]
  t "dirty worktree kept" [ -f "$wts/dirty/untracked.txt" ]
  t "main node_modules kept (review)" [ -f node_modules/a/i.js ]
  t "big file kept (review)" [ -f blob.bin ]
  t "worktree with ignored .env kept" [ -f "$wts/envwt/.env.local" ]
  t "linked worktree build/.env.production survives apply safe" [ -f "$wts/fresh/build/.env.production" ]
  t "ticket-named branch, worktree and build survive apply safe" sh -c 'git show-ref --verify --quiet refs/heads/tkt-br && [ -d .worktrees/tkt ] && [ -f build/x.js ]'
  t "detached worktree with unmerged commits survives apply safe" [ -f "$wts/detached/dt.txt" ]
  t "untracked non-ignored build dir survives apply safe" [ -f out/o.js ]
  out=$(sh "$self" scan)
  sh "$self" apply "$(idof .skillator/fresh-test.txt)" >/dev/null 2>&1
  t "review item removed when named by id" [ ! -e .skillator/fresh-test.txt ]
  # a removal that fails must say so: hold a file the apply cannot delete
  mkdir -p .skillator/lock-test; echo l > .skillator/lock-test/held.txt; old .skillator/lock-test/held.txt
  out=$(sh "$self" scan); lid=$(idof .skillator/lock-test/)
  held=
  if command -v powershell.exe >/dev/null 2>&1 && command -v cygpath >/dev/null 2>&1; then
    powershell.exe -NoProfile -Command "\$f = [IO.File]::Open('$(cygpath -w "$repo/.skillator/lock-test/held.txt")', 'Open', 'Read', 'None'); [IO.File]::WriteAllText('$(cygpath -w "$tmp/locked")', '1'); \$n = 0; while (-not (Test-Path '$(cygpath -w "$tmp/release")') -and \$n -lt 600) { Start-Sleep -Milliseconds 100; \$n++ }; \$f.Close()" >/dev/null 2>&1 &
    lockpid=$!; n=0
    while [ ! -f "$tmp/locked" ] && [ "$n" -lt 300 ]; do sleep 0.1; n=$((n + 1)); done
    [ -f "$tmp/locked" ] && held=ps
  else
    chmod a-w .skillator/lock-test
    if ( : > .skillator/lock-test/.probe ) 2>/dev/null; then rm -f .skillator/lock-test/.probe; chmod u+w .skillator/lock-test; else held=chmod; fi
  fi
  if [ -n "$held" ]; then
    res=$(sh "$self" apply "$lid" 2>&1); rc=$?
    if [ "$held" = ps ]; then : > "$tmp/release"; wait "$lockpid" 2>/dev/null; else chmod u+w .skillator/lock-test; fi
    t "undeletable item -> failed could not remove" sh -c "printf '%s\n' \"\$1\" | grep -q '^failed${TAB}$lid${TAB}.*could not remove'" _ "$res"
    t "undeletable item not reported snapped, FREED 0" nosnap
    t "undeletable item apply exits non-zero" [ "$rc" != 0 ]
  else
    echo "SKIP undeletable-item apply (could not hold a file)"
  fi
  for f in .env.local .skillator/run-9-x.md .skillator/sessions/s.md docs/handoffs/h.md TICKETS-archive.md TICKETS.md secretdir/.env README.md; do
    t "protected survives: $f" [ -f "$f" ]
  done
  echo "selftest: $pass passed, $fail failed"
  [ "$fail" = 0 ]
}

mode=${1:-scan}
[ $# -gt 0 ] && shift
case "$mode" in
  scan) scan "$@" ;;
  apply) apply "$@" ;;
  selftest) selftest ;;
  *) die "usage: snap.sh scan [--days N] [--json] | apply <id|safe|category>... | selftest" ;;
esac
