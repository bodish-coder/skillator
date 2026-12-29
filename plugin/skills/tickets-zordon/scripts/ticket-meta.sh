#!/bin/sh
# ticket-meta.sh - apps and people on TICKETS.md lines (F43). Windows twin:
# ticket-meta.ps1, same output; keep the two in step.
#
#   ticket-meta.sh apps                 detected app names, one per line
#   ticket-meta.sh app-of <path>...     the app(s) those paths belong to
#   ticket-meta.sh by <ID>              @handles (or emails) of the ticket's committers
#   ticket-meta.sh apps-of <ID>         apps the ticket's commits touched
#   ticket-meta.sh assign <ID> @handle  [owner: @handle] (implements it), box kept; F216 Q2: a cancelled [-] reopens to [ ] (O6: a done [x] does not)
#   ticket-meta.sh assign-app <ID> <app,...> [app: <app,...>], box kept
#   ticket-meta.sh assign-tester <ID> @handle [tester: @handle], box kept
#   ticket-meta.sh assign-session <ID> <code>|-  F178: [session: <code>] (a F109 session code), box kept; - clears
#   ticket-meta.sh decide <ID> @handle  [decide: @handle] (must decide), [ ] or [~] -> [?] (from [~] it writes
#                                       [decide-from: ~]); on [?] it changes the decider
#   ticket-meta.sh decided <ID>         [?] -> back where it came from ([~] with [decide-from: ~], else [ ]);
#                                       the [decide:] and [decide-from:] tags are cleared
#   ticket-meta.sh testing <ID> <test>  on [%] dev testing, the line says ` (testing: <test>)`; it replaces the note
#   ticket-meta.sh tested <ID> pass|fail [--no-live system-test|not-possible]
#                                       pass: [^] -> [x], or [%] or [b] -> [x] with --no-live, which writes
#                                       ` (no live test: planned for system test|not possible)`;
#                                       fail: [%], [b] or [^] -> [~]; fail and a --no-live close drop a
#                                       (verified PASS ..) note and tag (A255); the (testing: ..) note stays
#   ticket-meta.sh bench <ID> @handle   F262: [%] -> [b] bench testing, [bench-tester: @handle] (a team
#                                       member with `  role: bench-tester`); on [b] it changes the bench tester
#   ticket-meta.sh live <ID> @handle    F207: [b] -> [^] live testing, [live-tester: @handle] (a team member
#                                       with `  role: live-tester`); on [^] it changes the live tester.
#                                       [bench-tester:] stays. [%] is refused
#   ticket-meta.sh verify <ID> pass|fail|owner <evidence>  F216/F218: on [c], or a [%] row with a [verified:] tag -
#                                       PASS -> [%], FAIL -> [~], OWNER -> [%]; tag [verified: PASS|FAIL|OWNER <date>]
#                                       and a dated (verified ..) note, each replacing the earlier one
#   ticket-meta.sh migrate-verified     F218: every legacy [v] row -> [%] + [verified: PASS <date>]; a row with a dated
#                                       (verified ..) note and no tag gets its tag; one line per row, a count; idempotent
#   ticket-meta.sh done <ID> [--no-live system-test|not-possible] [evidence]
#                                       [^] -> [x], or [%] or [b] -> [x] with --no-live (as tested pass), tagged,
#                                       ` **Done <date>: <evidence>**`; on [x] it adds or replaces the Done note
#   ticket-meta.sh block <ID> <on what> [ ] or [~] -> [!], the line says ` (blocked: <on what>)`; on [!] replaces it
#   ticket-meta.sh defer <ID> <until>   [ ] or [~] -> [>] (O2), the line says ` (deferred: <until>)`; on [>] replaces it
#   ticket-meta.sh coded <ID>           F216: [~] -> [c] coded - the work has landed, verify-shifu next;
#                                       F276: then a release on the peer bus (peers-uhura), best-effort
#   ticket-meta.sh flow                 F216: the allowed moves, key TAB [from] TAB [to] (no repo needed)
#                                       - every status command above moves only along these rows
#   ticket-meta.sh tag [--force-app] <ID>  fill [app: ..] and refresh [by: ..]
#   ticket-meta.sh src <ID> <value>        set [src: ..]
#   ticket-meta.sh team add @handle "Name" email[,email...]
#                                       a member into .skillator/team.md
#   ticket-meta.sh team remove @handle  that member out (warns on open tickets)
#   ticket-meta.sh team list            "@handle: emails (Name)" per member, [lead] and (you) marked
#   ticket-meta.sh team lead @handle|-  F80: set / hand over the one lead (no lead, or me is it); - clears
#   ticket-meta.sh whoami               F80: my @handle (F92 session owner, SKILLATOR_ME, else git user.email via the team);
#                                       F109: + `session: @<sid>  mode: <mode>` when there is a session
#   ticket-meta.sh iam @handle          F92: this session's owner (.skillator/sessions/<tag>.owner)
#   ticket-meta.sh stamp <ID>           F109: the trailing (@sid:owner:mode) tag only
#   ticket-meta.sh session              F109: `<sid> <mode>` (`- <mode>` with no session)
#   ticket-meta.sh claim <ID>...        F80: [owner: <me>], the box kept (plan / dispatch)
#   ticket-meta.sh pick [--priority P1[,P2|-P3]]... [--owner @handle]... [ID...]   F80/F212: `you: ..`, then `pick <ID>` / `pick <ID> owner <owner>` / `skip <ID> <why>`
#   ticket-meta.sh reconcile [ID...]    F81: read-only, `ID [now] -> [proposed]  reason` per open row
#   ticket-meta.sh unblock <ID>         F81: [!] -> [ ], the (blocked: ..) note dropped; F217: then queue-jarvis
#                                       `auto pending <ID>` (as `status <ID> pending` does), its ASK lines after the row
#   ticket-meta.sh start <ID>           F81: [ ] -> [~]; F221: then queue-jarvis `auto start <ID>`, its lines after the row;
#                                       F238: on a [~] row with no [working:], claims it for this session (another holder: refused, takeover)
#                                       F276: then a claim on the peer bus (peers-uhura), best-effort
#   ticket-meta.sh takeover <ID> --from <code>   [working:] to this session, the old one into [work-history:];
#                                       F276: then a handoff to @<code> on the peer bus (peers-uhura), best-effort
#   ticket-meta.sh progress <ID> <text>  F238: [progress: <text>] on a [~] row - last commit or stage, what is left
#   ticket-meta.sh holder <ID>          F238: `<code> <active|stale|ended|unknown>` of its [working:], `- none` without
#   ticket-meta.sh hook install|uninstall|status   F247: the pre-commit priority hook (priority-hook.sh) - ranks rows a commit adds without [priority:]
#   ticket-meta.sh selftest             fixture repo, every subcommand, prints ok
#
# F80 claims: a ticket owned by someone else is reassigned (assign, claim) only by
# that owner or the lead. A team convention, not security - git's email is self-set.
#
# F82: every board write runs practice/scripts/board-fresh.sh first, under the
# board lock (a stale board it cannot fast-forward safely: its report, exit 2,
# nothing written), and is committed at once - `board: <subcommand> <ID>`, that
# file only (team writes too: `board: team ..`); `board:` commits are not a ticket's work.
# SKILLATOR_BOARD_NO_COMMIT=1 - write, do not commit (a batch writer commits once: backfill-tags)
#
# Apps: folders under apps/*, packages/*, services/*, plus package.json
# "workspaces" and pnpm-workspace.yaml globs; the folder name is the app.
# Optional .skillator/apps.map prefixes take precedence. People: .skillator/team.md, lines `- @handle: a@x, b@y`,
# each optionally followed by indented `  name: Full Name` and (F207) `  role: live-tester[, ..]`
# lines in either order, and at most one
# `lead: @handle` line under the `# Team` heading (F80; none = no lead). No team
# file = no people (by prints nothing, assign refuses). `team add` creates it.
# A ticket's commits are the commits on HEAD whose subject names its ID as a
# word (F1 never matches F12 or F1a). The board edited is the main checkout's
# TICKETS.md; only the one ticket line changes, every other byte is kept.
#
# F109: with a session (SKILLATOR_SESSION, else CLAUDE_CODE_SESSION_ID -> cc-<4-char
# code>) every write stamps the line's trailing tag `(@<sid>:<owner or ->:<mode>)`, mode
# from SKILLATOR_MODE (direct|agent|run|workflow, default direct); the old one-field
# `(@cc-xxxxxx)` stays valid and is replaced. A move out of [~] keeps the tag (A143).
# The src command also keeps the stamp, since it edits source metadata only.
set -u
LC_ALL=C
export LC_ALL

NL='
'
CR=$(printf '\r')
EMD=$(printf '\342\200\224')
ENDASH=$(printf '\342\200\223')
SOH=$(printf '\001')
TOP=''
MAIN=''
LOCKF=''
LOCK_ME=''
BOARD_WAS=''
# Guarded options never come from the inherited environment.
GUARDED_STATUS='' EXPECT_ROW='' DROP_WAIT='' KEEP_SESSION='' SET_SESSION='' DROP_SESSION='' DROP_DECIDE=''
FILL_APP='' SET_SRC=''
SET_TESTER='' NOLIVE_NOTE='' NOLIVE_NEEDED='' SET_BENCH_TESTER='' DROP_BENCH_TESTER='' SET_LIVE_TESTER='' DROP_LIVE_TESTER='' DROP_NOLIVE='' DROP_VPASS=''
FLOW_KEY='' SET_DECIDE_FROM='' DROP_DECIDE_FROM='' VERIFY_TAG=''
START_CLAIM='' SET_PROGRESS='' CLAIMED_ONLY=''   # F238

die() { board_unlock; echo "ticket-meta: $*" >&2; exit 1; }

# F82: the stale-board guard, beside the skills (a clone or plugin:
# <root>/practice/, installed: <skills>/practice/). Run under the board lock,
# before the board is read; its refusal (the report on stderr) is ours, exit 2.
BFRESH=''
for _c in "$(dirname -- "$0")/../../../practice/scripts/board-fresh.sh" "$(dirname -- "$0")/../../practice/scripts/board-fresh.sh"; do
  [ -f "$_c" ] && { BFRESH=$_c; break; }
done
board_fresh() {
  [ -n "$BFRESH" ] || return 0
  sh "$BFRESH" "$MAIN" && return 0
  board_unlock
  echo "ticket-meta: the board was not written - see board-fresh's report above" >&2
  exit 2
}
# F82: a written board (or team file) is committed at once, `board: ..`, that
# path only, so it never sits dirty and unowned. git refusing (no identity, a
# hook, a merge in progress) leaves it written, said, and recorded in dirty.log.
board_commit() {
  [ -n "${SKILLATOR_BOARD_NO_COMMIT:-}" ] && return 0   # F280: a batch writer commits once
  _d=$(dirname -- "$1")
  git -C "$_d" ls-files --error-unmatch -- "$1" > /dev/null 2>&1 || return 0
  git -C "$_d" diff --quiet HEAD -- "$1" 2> /dev/null && return 0
  git -C "$_d" commit -q -m "$2" -- "$1" > /dev/null 2>&1 && return 0
  echo "ticket-meta: $1 written but not committed (git refused) - recorded in .skillator/dirty.log" >&2
  [ -z "$BFRESH" ] || sh "$BFRESH" --record "$1" "ticket-meta $SUB"
}

# Resolved once, in the main shell: a die inside $(...) only ends the subshell,
# and an empty top would turn `apps/*` into a scan of /apps.
need_git() {
  TOP=$(git rev-parse --show-toplevel 2>/dev/null) || TOP=''
  [ -n "$TOP" ] || die "not inside a git repo"
  d=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || d=''
  case $d in
    */.git) MAIN=${d%/.git} ;;
    *) MAIN=$TOP ;;
  esac
}

# 0 when the whole argument is one line.
one_line() { case $1 in *"$NL"*|*"$CR"*) return 1 ;; esac; return 0; }

# ID <- the argument, letters upper-cased, sub-part letter lower; refused unless
# the WHOLE argument is one id.
norm_id() {
  one_line "$1" || die "not a ticket id (line break in it)"
  ID=$(printf '%s' "$1" | awk '{ match($0, /^[A-Za-z]*/); print toupper(substr($0, 1, RLENGTH)) substr($0, RLENGTH + 1) }')
  printf '%s' "$ID" | grep -Eqx '[A-Z]{1,3}[0-9]+[a-z]?' || die "not a ticket id: $1"
}

team_file() {
  for r in "$TOP" "$MAIN"; do
    if [ -f "$r/.skillator/team.md" ]; then printf '%s\n' "$r/.skillator/team.md"; return 0; fi
  done
  return 1
}

# One row per known email: "@handle email" (email lowercased); a handle with no
# email gets one row "@handle".
team_rows() {
  f=$(team_file) || return 0
  tr -d '\r' < "$f" | awk '
    /^[ \t]*[-*][ \t]*@[A-Za-z0-9_.-]+[ \t]*:/ {
      line = $0; sub(/^[ \t]*[-*][ \t]*/, "", line)
      h = line; sub(/[ \t]*:.*/, "", h)
      rest = line; sub(/^[^:]*:/, "", rest)
      n = split(rest, e, ","); k = 0
      for (i = 1; i <= n; i++) {
        x = e[i]; gsub(/^[ \t]+|[ \t]+$/, "", x)
        if (x != "") { print h, tolower(x); k++ }
      }
      if (k == 0) print h
    }'
}

# Workspace patterns, one per line, relative to the repo top.
patterns() {
  r=$1
  printf '%s\n' 'apps/*' 'packages/*' 'services/*'
  if [ -f "$r/package.json" ]; then
    # "workspaces": [..] is the list; "workspaces": {"packages": [..], "nohoist":
    # [..]} - only its "packages" list.
    tr -d '\r' < "$r/package.json" | tr '\n\t' '  ' |
      sed -n 's/.*"workspaces"[[:space:]]*:[[:space:]]*//p' |
      sed 's/^{[^}]*"packages"[[:space:]]*:[[:space:]]*\[/[/' |
      sed -n 's/^\[\([^]]*\)\].*/\1/p' |
      grep -o '"[^"]*"' | tr -d '"'
  fi
  if [ -f "$r/pnpm-workspace.yaml" ]; then
    tr -d '\r' < "$r/pnpm-workspace.yaml" | awk '
      /^packages:/ { f = 1; next }
      f && /^[^ \t#-]/ { f = 0 }
      f && /^[ \t]*-/ { x = $0; sub(/^[ \t]*-[ \t]*/, "", x); sub(/[ \t]+#.*/, "", x)
                        gsub(/["\047]/, "", x); sub(/[ \t]+$/, "", x); print x }'
  fi
  # F136: Lerna / Nx
  if [ -f "$r/lerna.json" ]; then
    tr -d '\r' < "$r/lerna.json" | tr '\n\t' '  ' |
      sed -n 's/.*"packages"[[:space:]]*:[[:space:]]*\[\([^]]*\)\].*/\1/p' |
      grep -o '"[^"]*"' | tr -d '"'
  fi
  # F136: Cargo workspace
  if [ -f "$r/Cargo.toml" ]; then
    tr -d '\r' < "$r/Cargo.toml" | awk '
      /^\[workspace\]/ { w = 1; next }
      w && /^\[/ { w = 0 }
      w && /members[ \t]*=[ \t]*\[/ { m = 1 }
      m {
        s = $0
        while (match(s, /["\047][^"\047]+["\047]/)) {
          val = substr(s, RSTART + 1, RLENGTH - 2)
          print val
          s = substr(s, RSTART + RLENGTH)
        }
        if ($0 ~ /\]/) m = 0
      }'
  fi
  # F136: Go multi-module
  if [ -f "$r/go.work" ]; then
    tr -d '\r' < "$r/go.work" | awk '
      /^use[ \t]*\(/ { u = 1; next }
      u && /^\)/ { u = 0; next }
      u && /^[ \t]*[^ \t#]/ {
        x = $1; sub(/^\.\//, "", x); print x
      }
      !u && /^use[ \t]+[^ \t#]/ {
        x = $2; sub(/^\.\//, "", x); print x
      }'
  fi
  # F136: Gradle settings
  for sg in "$r/settings.gradle" "$r/settings.gradle.kts"; do
    if [ -f "$sg" ]; then
      tr -d '\r' < "$sg" | awk '
        /include/ {
          s = $0
          while (match(s, /["\047]:?([^"\047]+)["\047]/)) {
            val = substr(s, RSTART + 1, RLENGTH - 2)
            sub(/^:/, "", val); gsub(/:/, "/", val)
            print val
            s = substr(s, RSTART + RLENGTH)
          }
        }'
    fi
  done
  # F136: Python pyproject.toml
  if [ -f "$r/pyproject.toml" ]; then
    tr -d '\r' < "$r/pyproject.toml" | awk '
      /\[tool\.uv\.workspace\]/ { w = 1; next }
      w && /^\[/ { w = 0 }
      w && /members[ \t]*=[ \t]*\[/ { m = 1 }
      m {
        s = $0
        while (match(s, /["\047][^"\047]+["\047]/)) {
          print substr(s, RSTART + 1, RLENGTH - 2)
          s = substr(s, RSTART + RLENGTH)
        }
        if ($0 ~ /\]/) m = 0
      }
      /include[ \t]*=[ \t]*["\047][^"\047]+["\047]/ {
        match($0, /include[ \t]*=[ \t]*["\047][^"\047]+["\047]/)
        val = substr($0, RSTART, RLENGTH)
        sub(/^include[ \t]*=[ \t]*["\047]/, "", val)
        sub(/["\047]$/, "", val)
        print val
      }'
  fi
}

# "name<TAB>relpath" per app folder, unique by path.
app_rows() {
  r=$TOP
  patterns "$r" | while IFS= read -r p; do
    case $p in ''|'!'*) continue ;; esac
    p=${p#./}; p=${p%/}
    p=$(printf '%s' "$p" | sed 's#\*\*#*#g')
    for d in "$r"/$p; do
      [ -d "$d" ] || continue
      printf '%s\t%s\n' "${d##*/}" "${d#"$r"/}"
    done
  done | sort -u
}

app_map_rows() {
  [ -f "$TOP/.skillator/apps.map" ] || return 0
  awk '
    function trim(s) { sub(/^[ \t]+/, "", s); sub(/[ \t]+$/, "", s); return s }
    { if (NR == 1) sub(/^\357\273\277/, "")
      sub(/\r$/, ""); i = index($0, "=")
      if (!i || $0 ~ /^[ \t]*#/) next
      p = trim(substr($0, 1, i - 1)); n = trim(substr($0, i + 1))
      gsub(/\\/, "/", p); sub(/^(\.\/)+/, "", p)
      if (p != "" && n != "" && p !~ /^(\/|[A-Za-z]:)/ && p !~ /(^|\/)\.\.(\/|$)/ &&
          p !~ /[[:cntrl:]]/ && n !~ /[][(),[:cntrl:]]/ && !seen[p]++) print n "\t" p }' "$TOP/.skillator/apps.map"
}

# Paths on stdin -> app names, first-seen order. Mapped prefixes take precedence over folders.
map_paths() {
  ROWS=$(app_rows) MAP=$(app_map_rows) awk '
    BEGIN { n = split(ENVIRON["ROWS"], R, "\n")
            for (i = 1; i <= n; i++) { split(R[i], f, "\t"); nm[i] = f[1]; pa[i] = f[2] }
            m = split(ENVIRON["MAP"], R, "\n")
            for (i = 1; i <= m; i++) { split(R[i], f, "\t"); mn[i] = f[1]; mp[i] = f[2] }
            t = ENVIRON["TOP"] }
    { p = $0; gsub(/\\/, "/", p)
      if (index(p, t "/") == 1) p = substr(p, length(t) + 2)
      sub(/^(\.\/)+/, "", p)
      best = ""; bl = 0
      for (i = 1; i <= m; i++) {
        q = mp[i]
        if (q != "" && index(p, q) == 1 && length(q) > bl) { best = mn[i]; bl = length(q) }
      }
      if (best == "") for (i = 1; i <= n; i++) {
        q = pa[i]
        if (q != "" && (p == q || index(p, q "/") == 1) && length(q) > bl) { best = nm[i]; bl = length(q) }
      }
      if (best != "" && !(best in seen)) { seen[best] = 1; print best } }'
}

# One pass over HEAD's history: for every commit whose subject names the id as
# a word, "E<TAB>email" then "P<TAB>path" per file it changed.
commits_info() {
  # --grep (fixed string, whole message) only narrows git's side; the subject
  # word match below is the rule.
  git -c core.quotepath=off -c log.showSignature=false log --reverse -F --grep="$1" \
      --format="${SOH}%ae%x09%s" --name-only 2>/dev/null | ID=$1 awk '
    index($0, ENVIRON["SOH"]) == 1 {
      s = substr($0, 2); e = s; sub(/\t.*/, "", e); sub(/^[^\t]*\t/, "", s)
      hit = s !~ /^board:/ && match(s, "(^|[^A-Za-z0-9])" ENVIRON["ID"] "([^A-Za-z0-9]|$)")   # F82: board: commits log tickets
      if (hit) print "E\t" tolower(e)
      next }
    hit && $0 != "" { print "P\t" $0 }'
}

# commits_info on stdin -> handles (emails when unknown), first-seen order.
by_from() {
  team=$(team_rows)
  [ -n "$team" ] || { cat > /dev/null; return 0; }
  TEAM=$team awk -F'\t' '
    BEGIN { n = split(ENVIRON["TEAM"], T, "\n")
            for (i = 1; i <= n; i++) { split(T[i], f, " "); if (f[2] != "") h[f[2]] = f[1] } }
    $1 == "E" { x = ($2 in h) ? h[$2] : $2; if (!(x in seen)) { seen[x] = 1; print x } }'
}

# commits_info on stdin -> apps those files sit in, sorted.
apps_from() { awk -F'\t' '$1 == "P" { print substr($0, 3) }' | map_paths | sort -u; }

join_list() { awk 'NR > 1 { printf ", " } { printf "%s", $0 } END { if (NR) printf "\n" }'; }

# The board lock relay-morpheus's `board` takes: TICKETS.md.lock, made by an
# exclusive create holding "<pid> sh <uname tag>". Waited on, never broken -
# after TICKET_META_LOCK_WAIT seconds (30) it refuses; only ours is released.
# A305: relay-morpheus can break ours when we are slow (the rule: LOCK_BOARD_S there), so
# board_was renews it before the first read, and board_put writes only what it still may.
board_lock() {
  LOCK_ME="$$ sh $(uname -s 2>/dev/null | cut -c1-5)"
  w=${TICKET_META_LOCK_WAIT:-30}
  case $w in ''|*[!0-9]*) w=30 ;; esac
  deadline=$(( $(date +%s) + w ))
  until ( set -C; echo "$LOCK_ME" > "$1" ) 2>/dev/null; do
    if [ "$(date +%s)" -ge "$deadline" ]; then
      h=$(cat "$1" 2>/dev/null) || h=''
      die "$1 is locked by '${h:-?}' (a relay-morpheus board flip or another ticket-meta); waited ${w}s - retry, or delete it if that holder is gone"
    fi
    sleep 0.1 2>/dev/null || sleep 1
  done
  LOCKF=$1
  trap 'board_unlock; exit 1' HUP INT TERM
}
board_unlock() {
  [ -n "$LOCKF" ] || return 0
  [ "$(cat "$LOCKF" 2>/dev/null)" = "$LOCK_ME" ] && rm -f "$LOCKF"
  LOCKF=''
  trap - HUP INT TERM
}
# lock_ours: renew the lock file, only while it names us (A290: never make the next holder's look younger).
# A read that fails is tried again; a renewal that fails is no lost lock.
lock_ours() {
  for _lk in 1 2 3 4 5; do
    if _lc=$(cat "$LOCKF" 2>/dev/null); then
      [ "$_lc" = "$LOCK_ME" ] || return 1
      touch -c "$LOCKF" 2>/dev/null || :
      return 0
    fi
    sleep 0.05 2>/dev/null || sleep 1
  done
  return 1
}
# board_was <file>: renew our lock and keep the sum of the file about to be read ('' when none).
board_was() { lock_ours; BOARD_WAS=$(cksum 2>/dev/null < "$1") || BOARD_WAS=''; }
# board_held <file>: renew our lock; 0 while it is ours and the file is what board_was saw.
board_held() {
  lock_ours || return 1
  _bh=$(cksum 2>/dev/null < "$1") || _bh=''
  [ "$_bh" = "$BOARD_WAS" ] && lock_ours
}
# board_put <temp> <file>: the one way a file is replaced under the board lock.
board_put() {
  board_held "$2" || { rm -f "$1"; die "another program took the board lock or changed $2 meanwhile; nothing was written, run it again"; }
  mv -f "$1" "$2" || { rm -f "$1"; die "cannot replace $2"; }
}

# Reserved waits only at the top parenthesis level; nested prose is data.
managed_wait_notes() {
  printf '%s\n' "$1" | awk '{
    depth=0
    for (i=1; i<=length($0); i++) {
      rest=substr($0,i)
      if (depth==0 && match(rest, /^[ \t]+\((blocked|deferred):[^()]*\)/)) {
        note=substr(rest,1,RLENGTH); sub(/^[ \t]+/, "", note); print note; i+=RLENGTH-1
      } else { c=substr($0,i,1); if(c=="(") depth++; else if(c==")" && depth>0) depth-- }
    }
  }'
}

# F218: no [v] verified box - a verdict is the [verified: ..] tag; a legacy [v] row reads as [%].
# F216: the status flow - key|from|to, one row per allowed move (from = to: the box stays, the
# line changes). `flow` prints it; edit_line refuses a FLOW_KEY move whose box is not a from of
# that key, and a key with one row from that box sets the box to its to. docs/status-flow.json
# is the drawing; flow.test.mjs holds the two equal. The assign rows are the owner's Q2 ruling:
# assign keeps the box, a cancelled [-] ticket reopens to [ ]; O6: a done [x] is not reopened (a failure after
# done is a new ticket naming it with [src: <old ID>]). ticket-meta.ps1 holds the same rows.
# An empty to (`decided|?|`) is the pending box [ ] - a trailing space would not survive an editor.
FLOW_TABLE='start| |~
coded|~|c
verify pass|c|%
verify fail|c|~
verify owner|c|%
testing|%|%
bench|%|b
bench|b|b
live|b|^
live|^|^
tested pass --no-live|%|x
tested pass --no-live|b|x
tested pass|^|x
tested fail|%|~
tested fail|b|~
tested fail|^|~
done --no-live|%|x
done --no-live|b|x
done|^|x
done|x|x
verify pass|%|%
verify fail|%|~
verify owner|%|%
decide| |?
decide|~|?
decide|?|?
decided|?|
decided|?|~
block| |!
block|~|!
block|!|!
defer| |>
defer|~|>
defer|>|>
unblock|!|
status pending|!|
status pending|>|
status blocked| |!
status blocked|~|!
status blocked|!|!
status deferred| |>
status deferred|~|>
status deferred|>|>
assign| |
assign|~|~
assign|c|c
assign|%|%
assign|b|b
assign|^|^
assign|!|!
assign|?|?
assign|>|>
assign|-|
hand cancel| |-'
cmd_flow() { printf '%s\n' "$FLOW_TABLE" | awk -F'|' '{ printf "%s\t[%s]\t[%s]\n", $1, $2, ($3 == "" ? " " : $3) }'; }
# the from boxes of key $1, as one string of box characters
flow_from() { printf '%s\n' "$FLOW_TABLE" | K=$1 awk -F'|' '$1 == ENVIRON["K"] { printf "%s", $2 }'; }
# the to boxes of key $1 from box $2, as one string of box characters
flow_to() { printf '%s\n' "$FLOW_TABLE" | K=$1 B=$2 awk -F'|' '$1 == ENVIRON["K"] && $2 == ENVIRON["B"] { printf "%s", ($3 == "" ? " " : $3) }'; }
box_name() {
  case $1 in ' ') echo pending ;; '~') echo 'in progress' ;; c) echo coded ;; '%') echo 'dev testing' ;;
    b) echo 'bench testing' ;; '^') echo 'live testing' ;; '!') echo blocked ;; '?') echo decide ;; '>') echo deferred ;; x) echo done ;; -) echo cancelled ;; *) echo unknown ;; esac
}
# "[b] name, [b] name" - the from boxes of key $1, table order, each once, named by box_name
flow_allowed() {
  fa_rest=$(flow_from "$1") fa_out='' fa_seen=''
  while [ -n "$fa_rest" ]; do
    fa_b=${fa_rest%"${fa_rest#?}"}; fa_rest=${fa_rest#?}
    case $fa_seen in *"$fa_b"*) continue ;; esac
    fa_seen=$fa_seen$fa_b; fa_out="${fa_out:+$fa_out, }[$fa_b] $(box_name "$fa_b")"
  done
  printf '%s\n' "$fa_out"
}

# B52: the tag area of a line - the trailing run of known [key: value] tags, (..) notes and the
# (@sid..) trailer, **Done ..** / **Cancelled ..** stamps, bare @handles and a "Plan: S<n>" pointer,
# each standing alone (blank or line start before it). Scanned from the end, the first other token
# ends it, so example tags in the description - backticked, or bare mid-text - are text. Every tag
# read and write goes through it. ticket-meta.ps1 Get-AreaTags and the ops board lineTags (board.ts)
# keep this same rule.
# area(line): NT tags, TS/TE (first and last char of each) and TK (key, lower case), in line order.
# tagval(line, key): the value of the first tag of that key, "" without.
AREA_AWK='
    function area(line,    e, b, i, d, c, t, k, n) {
      n = 0; e = length(line)
      while (1) {
        while (e > 0 && substr(line, e, 1) ~ /[ \t\r]/) e--
        if (e == 0) break
        c = substr(line, e, 1); b = 0; k = ""
        if (c == "]") {
          for (i = e - 1; i > 0 && substr(line, i, 1) != "["; i--) ;
          if (i > 0) { t = tolower(substr(line, i, e - i + 1)); if (t ~ /^\[(app|src|priority|priority-rule|severity|release|depends-on|decide|decide-from|owner|session|tester|bench-tester|live-tester|by|working|work-history|progress|verified):[^]]*\]$/) { b = i; k = substr(t, 2, index(t, ":") - 2) } }
        } else if (c == ")") {
          d = 0
          for (i = e; i > 0; i--) { c = substr(line, i, 1); if (c == ")") d++; else if (c == "(" && --d == 0) break }
          b = i
        } else if (match(substr(line, 1, e), /(\*\*(Done|Cancelled) ([^*]|\*[^*])*\*\*|@[A-Za-z0-9_.-]+|Plan: S[0-9]+\.?)$/)) b = RSTART
        if (b == 0 || (b > 1 && substr(line, b - 1, 1) !~ /[ \t]/)) break
        if (k != "") { n++; AS[n] = b; AE[n] = e; AK[n] = k }
        e = b - 1
      }
      for (i = 1; i <= n; i++) { TS[i] = AS[n + 1 - i]; TE[i] = AE[n + 1 - i]; TK[i] = AK[n + 1 - i] }
      NT = n
      return e + 1
    }
    function tagval(line, key,    i, v) {
      area(line)
      for (i = 1; i <= NT; i++) if (TK[i] == key) {
        v = substr(line, TS[i], TE[i] - TS[i] + 1); v = substr(v, index(v, ":") + 1); sub(/\]$/, "", v)
        gsub(/^[ \t]+|[ \t]+$/, "", v); return v
      }
      return ""
    }
'
# B52: the value of the first [<key>: ..] tag in the tag area of line $1, empty without.
line_tag() { printf '%s\n' "$1" | K=$2 awk "$AREA_AWK"'{ print tagval($0, ENVIRON["K"]) }'; }

# settag - awk shared by edit_line and migrate-verified (F218).
SETTAG_AWK="$AREA_AWK"'
    # B52: the first [key: ..] tag of the tag area, with the blanks before it (RSTART, RLENGTH); 0 without.
    function find(line, key,    i, s) {
      area(line)
      for (i = 1; i <= NT; i++) if (TK[i] == key) {
        s = TS[i]; while (s > 1 && substr(line, s - 1, 1) ~ /[ \t]/) s--
        RSTART = s; RLENGTH = TE[i] - s + 1; return s
      }
      RSTART = 0; RLENGTH = -1; return 0
    }
    # A255/B52: the line without its tag area first [verified: PASS ..] (and the blanks before it).
    function droppass(line,    i, s) {
      area(line)
      for (i = 1; i <= NT; i++) if (TK[i] == "verified" && substr(line, TS[i], TE[i] - TS[i] + 1) ~ /:[ \t]*PASS/) {
        s = TS[i]; while (s > 1 && substr(line, s - 1, 1) ~ /[ \t]/) s--
        return substr(line, 1, s - 1) substr(line, TE[i] + 1)
      }
      return line
    }
    # A tag goes where it is in the tag area, else before the area next tag in ORD,
    # else before the trailing (..) groups and a bare "Plan: S<n>" before them
    # (check-tickets must still see that pointer as bare).
    function settag(line, key, val,    i, pos, head) {
      if (find(line, key))
        return substr(line, 1, RSTART - 1) " [" key ": " val "]" substr(line, RSTART + RLENGTH)
      pos = 0
      for (i = 1; i <= ord_count; i++) if (ORD[i] == key) break
      for (i = i + 1; i <= ord_count; i++)
        if (find(line, ORD[i]) && (pos == 0 || RSTART < pos)) pos = RSTART
      if (pos == 0) {
        pos = length(line) + 1
        if (match(line, /([ \t]+\([^()]*\))+[ \t]*$/)) pos = RSTART   # B52: a note stands alone, so the tag lands in the tag area
        head = substr(line, 1, pos - 1)
        if (match(head, /[ \t]*Plan: S[0-9]+\.?$/)) pos = RSTART
      }
      return substr(line, 1, pos - 1) " [" key ": " val "]" substr(line, pos)
    }
'

# Rewrite the one line of $ID in the board, under the board lock. SET_APP /
# SET_DECIDE / SET_OWNER / SET_BY from the environment; an empty one leaves that
# tag as is. SET_MARK sets the box; NEED_MARK refuses a line whose box is not
# that; SAME_KEY + SAME_VAL: a line already carrying [SAME_KEY: SAME_VAL] is
# left exactly as it is (box included), and that is said.
# The line is `[indent]- [<mark>] <ID> <dash> ...`, loose spacing allowed, the
# dash an em dash, an en dash or a hyphen - the shapes the viewers accept. A renumbered
# row's `<ID> (was <old ID>) -` matches too (B61: board.ts TICKET allows the same alias).
edit_line() {
  f="$MAIN/TICKETS.md"
  [ -f "$f" ] || die "no TICKETS.md at $f"
  board_lock "$f.lock"
  board_fresh
  board_was "$f"
  re="^[ \t]*- \\[.\\][ \t]+$ID([ \t]+\\(was[ \t]+[A-Z][A-Z]?[A-Z]?[0-9]+[a-z]?\\))?[ \t]*($EMD|$ENDASH|-)"
  n=$(RE=$re awk '$0 ~ ENVIRON["RE"] { c++ } END { print c + 0 }' "$f")
  [ "$n" = 1 ] || die "$ID: $n matching lines in $f, need exactly 1"
  cur=$(RE=$re awk '$0 ~ ENVIRON["RE"]' "$f" | tr -d '\r')
  mk=$(printf '%s\n' "$cur" | awk '{ match($0, /- \[/); print substr($0, RSTART + 3, 1) }')
  WAS_MARK=$mk   # A255: the box before this edit, for the Teams post
  # F218: a legacy [v] row moves as [%] dev testing; a literal [v] is never a no-op - the box becomes [%]
  if [ "$mk" = v ]; then mk='%'; [ -n "${SET_MARK:-}" ] || { SET_MARK='%'; export SET_MARK; }; fi
  # F238: start on a [~] row is the claim - no box move; the row's own holder decides
  if [ -n "${START_CLAIM:-}" ] && [ "$mk" = '~' ]; then
    FLOW_KEY='' SET_MARK='' CLAIMED_ONLY=1
    old_worker=$(worker_of "$cur")
    if [ -z "$WORKING" ]; then board_unlock; printf '%s\n' "$cur"; echo "no change: $ID is [~] and this session has no tag to claim it with"; return 0; fi
    if [ "$old_worker" = "$WORKING" ]; then board_unlock; printf '%s\n' "$cur"; echo "no change: $ID is already worked by $WORKING"; return 0; fi
    [ -z "$old_worker" ] || die "$ID is in progress under $old_worker ($(holder_state "$old_worker")) - take it over: ticket-meta takeover $ID --from $old_worker"
  fi
  # F238: progress is the holder's - another session's row is taken over first
  if [ -n "${SET_PROGRESS:-}" ]; then
    old_worker=$(worker_of "$cur")
    if [ -n "$old_worker" ] && [ -n "$STAG" ] && [ "$old_worker" != "$STAG" ]; then
      die "$ID is worked by $old_worker, not this session ($STAG) - takeover $ID --from $old_worker first"
    fi
  fi
  if [ -n "${WORKING:-}" ]; then
    old_worker=$(worker_of "$cur")
    if [ -n "${EXPECTED_WORKER:-}" ] && [ "$old_worker" != "$EXPECTED_WORKER" ]; then
      die "$ID: working session is '$old_worker'; refresh before transferring work"
    fi
    WORK_HISTORY=''
    if [ -n "$old_worker" ] && [ "$old_worker" != "$WORKING" ]; then
      WORK_HISTORY=$(line_tag "$cur" work-history)
      WORK_HISTORY="${WORK_HISTORY:+$WORK_HISTORY, }$old_worker"
    fi
    export WORKING WORK_HISTORY
  fi
  if [ -n "$GUARDED_STATUS" ]; then
    # Match parseBoard's token: only indentation and separator spaces are removed.
    body=$(printf '%s\n' "$cur" | sed 's/^[ \t]*- \[.\][ \t]*//')
    [ "[$mk] $body" = "$EXPECT_ROW" ] || die "$ID: board changed since displayed; reopen status and reselect the change"
    me_of || :; lead_of
    ow=$(line_tag "$cur" owner)
    [ -z "$ow" ] || may_take "$ow" || die "$ID is owned by $ow - only its owner or lead may change status (you: ${ME:-$ME_WHY})"
  fi
  if [ -n "${NEED_MARK:-}" ] && [ "$mk" != "$NEED_MARK" ]; then
    die "$ID is [$mk], not [$NEED_MARK] - nothing to change"
  fi
  case $ID in D[0-9]*)
    case $SUB in
      coded|verify|testing|tested|live|bench) die "$ID is a documentation ticket - record the findings and use done $ID" ;;
      done)
        [ -z "${NOLIVE_NOTE:-}" ] || die "$ID is a documentation ticket - use done $ID without --no-live"
        case $mk in ' '|'~'|x) FLOW_KEY=''; NOLIVE_NEEDED='' ;;
          *) die "$ID is [$mk] $(box_name "$mk") - documentation can be completed from pending or in progress" ;;
        esac ;;
    esac ;;
  esac
  # NOLIVE_NEEDED is the command that closes, as the refusal names it (tested <ID> pass, done <ID>)
  # F262: [%] dev testing promotes to bench; [b] bench testing promotes to live. A plain pass says why.
  if [ -n "${NOLIVE_NEEDED:-}" ] && [ "$mk" = '%' ]; then
    die "$ID is [$mk] - a close without a live test says why: $NOLIVE_NEEDED --no-live system-test|not-possible (or send it to bench testing: bench $ID @handle)"
  fi
  if [ -n "${NOLIVE_NEEDED:-}" ] && [ "$mk" = b ]; then
    die "$ID is [$mk] - a close without a live test says why: $NOLIVE_NEEDED --no-live system-test|not-possible (or send it to live testing: live $ID @handle)"
  fi
  # F216: a status command moves a ticket only along a row of FLOW_TABLE; a key with one row
  # from this box puts the box at that row's to.
  if [ -n "${FLOW_KEY:-}" ]; then
    case $(flow_from "$FLOW_KEY") in *"$mk"*) ;;
      *) die "$ID is [$mk] $(box_name "$mk") - $FLOW_KEY is allowed from: $(flow_allowed "$FLOW_KEY")" ;;
    esac
    fto=$(flow_to "$FLOW_KEY" "$mk")
    [ "${#fto}" != 1 ] || SET_MARK=$fto
    # decide records where it came from; decided goes back there
    case $FLOW_KEY in
      decide) case $mk in '~') SET_DECIDE_FROM='~' ;; ' ') DROP_DECIDE_FROM=1 ;; esac ;;
      # back to [~]: the worker's session tag stays; back to [ ]: the deciding session stamps it
      decided)
        if [ "$(line_tag "$cur" decide-from)" = '~' ]; then SET_MARK='~'; KEEP_SESSION=1; else SET_MARK=' '; fi
        DROP_DECIDE_FROM=1 ;;
      # Q2: assign keeps the box - on [~] the worker's session tag stays, not the assigner's stamp
      assign) [ "$mk" != '~' ] || KEEP_SESSION=1 ;;
      # O3: a failed verify hands the row back to its worker - the worker's session tag stays
      'verify fail') KEEP_SESSION=1 ;;
    esac
    # F218: re-verify on [%] only once verified
    case $FLOW_KEY in 'verify '*) [ "$mk" != '%' ] || printf '%s\n' "$cur" | awk "$SETTAG_AWK"'{ exit !find($0, "verified") }' ||
      die "$ID is [%] dev testing with no [verified: ..] tag - $FLOW_KEY is allowed from: [c] coded, or [%] dev testing once verified" ;; esac
    export SET_MARK SET_DECIDE_FROM DROP_DECIDE_FROM
  fi
  # F64: REFUSE_MARKS lists the boxes this change may not start from.
  case ${REFUSE_MARKS:-} in *"$mk"*)
    [ "$mk" = x ] && die "$ID is [x] (closed) - a failure after done is a new ticket naming it with [src: $ID], not $CMD"
    die "$ID is [$mk] (closed) - reopen it first (assign), then $CMD" ;;
  esac
  # F62/F64: the same note on a line already in that box is a no-op, like a
  # same-handle assignment. NOTE_KEY + NOTE_VAL is ` (<key>: <val>)`.
  if [ "$WAS_MARK" != v ] && [ -z "$GUARDED_STATUS" ] && [ -n "${NOTE_VAL:-}" ] && [ "$mk" = "${SET_MARK:-}" ]; then
    v=$(printf '%s\n' "$cur" | K=$NOTE_KEY awk '{ k = ENVIRON["K"]; if (match($0, "\\(" k ":[^()]*\\)")) {
          v = substr($0, RSTART + length(k) + 2, RLENGTH - length(k) - 3); gsub(/^[ \t]+|[ \t]+$/, "", v); print v } }')
    if [ "$v" = "$NOTE_VAL" ]; then
      board_unlock
      printf '%s\n' "$cur"
      echo "no change: $ID is already [$mk] ($NOTE_KEY: $v)"
      return 0
    fi
  fi
  if [ "$WAS_MARK" != v ] && [ -n "$GUARDED_STATUS" ] && [ -n "${NOTE_VAL:-}" ] && [ "$mk" = "$SET_MARK" ] && [ "$(managed_wait_notes "$cur")" = "($NOTE_KEY: $NOTE_VAL)" ]; then
    board_unlock; printf '%s\n' "$cur"; echo "no change: $ID is already [$mk] ($NOTE_KEY: $NOTE_VAL)"; return 0
  fi
  if [ -n "${SAME_KEY:-}" ]; then
    v=$(line_tag "$cur" "$SAME_KEY")
    # a no-op only when the box is already where this assignment puts it (a claim keeps the box)
    if [ "$WAS_MARK" != v ] && [ "$v" = "$SAME_VAL" ] && { [ "$mk" = "${SET_MARK:-}" ] || [ -z "${SET_MARK:-}" ]; }; then
      board_unlock
      printf '%s\n' "$cur"
      if [ -n "$SAME_VAL" ]; then echo "no change: $ID already has [$SAME_KEY: $SAME_VAL]"; else echo "no change: $ID has no [$SAME_KEY:]"; fi
      return 0
    fi
  fi
  # F80: a ticket owned by someone else moves only by its owner's or the lead's
  # hand (ME, LEAD from the caller). A team convention, not security.
  # F131: once a lead is assigned, only the lead can change the assignment.
  if [ -n "${OWN_CHECK:-}" ]; then
    ow=$(line_tag "$cur" owner)
    if [ -n "$ow" ]; then
      if [ -n "$LEAD" ]; then
        if [ "$(lc "$LEAD")" != "$(lc "$ME")" ]; then
          die "$ID is owned by $ow - only the lead $LEAD may reassign it (you: ${ME:-$ME_WHY})"
        fi
      elif [ "$(lc "$ow")" != "$(lc "$ME")" ]; then
        die "$ID is owned by $ow - only $ow may reassign it (no lead set) (you: ${ME:-$ME_WHY})"
      fi
    elif [ -n "$LEAD" ] && [ -n "${REQUIRE_LEAD_ASSIGN:-}" ]; then
      if [ "$(lc "$LEAD")" != "$(lc "$ME")" ]; then
        die "lead $LEAD is assigned - only the lead may assign tickets (you: ${ME:-$ME_WHY})"
      fi
    fi
  fi
  # F106: a start claims an unowned ticket to me; another's is left alone and said.
  CLAIM_NOTE=''
  if [ -n "${CLAIM_FREE:-}" ]; then
    ow=$(line_tag "$cur" owner)
    if [ -z "$ow" ] && [ -n "$ME" ]; then SET_OWNER=$ME
    elif [ -z "$ow" ]; then CLAIM_NOTE="note: $ID not claimed - $ME_WHY"
    elif [ "$(lc "$ow")" != "$(lc "$ME")" ]; then CLAIM_NOTE="note: $ID is owned by $ow - not claimed (you: ${ME:-$ME_WHY})"
    fi
    export SET_OWNER
  fi
  # Moving a line out of [~] keeps the working session's trailing (@agent-id)
  # tag (A143: the session tag and [owner:] are different facts) and names
  # that session afterwards, so it can be told its ticket moved.
  moved=0 sess=''
  # F62: [~] -> [%] is the working session's own next step, not a move away from it; F216: so is [~] -> [c].
  if [ "$mk" = '~' ] && [ -n "${SET_MARK:-}" ] && [ "$SET_MARK" != '~' ] && [ "$SET_MARK" != '%' ] && [ "$SET_MARK" != 'c' ]; then
    moved=1
    sess=$(printf '%s\n' "$cur" | awk '{ if (match($0, /\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$/)) {
          s = substr($0, RSTART + 1); sub(/\).*/, "", s); print s } }')
  fi
  if [ "$SUB" = src ]; then SET_TAG=''; else tag_text; fi
  [ "$moved" = 0 ] || SET_TAG=''
  if [ -n "$KEEP_SESSION" ] && printf '%s\n' "$cur" | grep -Eq '\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$'; then SET_TAG=''; fi
  export SET_TAG
  # F262: a --no-live close always drops [live-tester:] (set by the command). From [%] it also
  # drops [bench-tester:]; from [b] that tag stays. The box is known here, not in cmd_tested.
  DROP_BENCH_TESTER=''
  if [ -n "${NOLIVE_NOTE:-}" ] && [ "$mk" = '%' ]; then DROP_BENCH_TESTER=1; fi
  export DROP_BENCH_TESTER SET_BENCH_TESTER
  eol=0
  [ "$(tail -c 1 "$f" | od -An -tx1 | tr -d ' \n')" = 0a ] && eol=1
  tmp="$f.ticket-meta.$$"
  # BINMODE=3: Windows gawk would otherwise drop each line's \r on the way in
  # (B3); elsewhere it is ignored and the \r arrives in $0 as is.
  RE=$re EOL=$eol awk -v BINMODE=3 "$SETTAG_AWK"'
    function dropwait(line,    i,depth,rest,c,out) {
      depth=0; out=""
      for(i=1;i<=length(line);i++) {
        rest=substr(line,i)
        if(depth==0 && match(rest, /^[ \t]+\((blocked|deferred):[^()]*\)/)) i+=RLENGTH-1
        else { c=substr(line,i,1); out=out c; if(c=="(") depth++; else if(c==")" && depth>0) depth-- }
      }
      return out
    }
    # F62/F64: a note replaces the one matching pat, else goes before a trailing
    # (@agent-id) session tag, else at the end of the line.
    function setnote(line, note, pat) {
      if (ENVIRON["GUARDED_STATUS"] == "" && match(line, pat))
        return substr(line, 1, RSTART - 1) note substr(line, RSTART + RLENGTH)
      if (match(line, /[ \t]*\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$/))
        return substr(line, 1, RSTART - 1) note substr(line, RSTART)
      if (ENVIRON["GUARDED_STATUS"] != "") {
        match(line, /[ \t]*$/); return substr(line, 1, RSTART - 1) note substr(line, RSTART)
      }
      sub(/[ \t]+$/, "", line)
      return line note
    }
    BEGIN { ord_count = split("app src priority severity release depends-on decide decide-from owner session tester bench-tester live-tester by working work-history progress verified", ORD); re = ENVIRON["RE"] }
    { line = $0; cr = ""
      if (sub(/\r$/, "", line)) cr = "\r"
      if (line ~ re) {
        if (ENVIRON["SET_MARK"] != "") {
          match(line, /- \[/); line = substr(line, 1, RSTART + 2) ENVIRON["SET_MARK"] substr(line, RSTART + 4)
        }
        if (ENVIRON["SET_APP"] != "" && (ENVIRON["FILL_APP"] == "" || !find(line, "app"))) line = settag(line, "app", ENVIRON["SET_APP"])
        if (ENVIRON["SET_SRC"] != "") line = settag(line, "src", ENVIRON["SET_SRC"])
        if (ENVIRON["SET_DECIDE"] != "") line = settag(line, "decide", ENVIRON["SET_DECIDE"])
        if (ENVIRON["SET_OWNER"] != "") line = settag(line, "owner", ENVIRON["SET_OWNER"])
        if (ENVIRON["SET_SESSION"] != "") line = settag(line, "session", ENVIRON["SET_SESSION"])
        if (ENVIRON["DROP_SESSION"] != "" && find(line, "session")) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
        if (ENVIRON["DROP_DECIDE"] != "" && find(line, "decide")) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
        # F216: [decide-from: ~] - where a [?] ticket returns on decided
        if (ENVIRON["DROP_DECIDE_FROM"] != "" && find(line, "decide-from")) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
        if (ENVIRON["SET_DECIDE_FROM"] != "") line = settag(line, "decide-from", ENVIRON["SET_DECIDE_FROM"])
        if (ENVIRON["WORK_HISTORY"] != "") line = settag(line, "work-history", ENVIRON["WORK_HISTORY"])
        if (ENVIRON["WORKING"] != "") line = settag(line, "working", ENVIRON["WORKING"])
        if (ENVIRON["SET_PROGRESS"] != "") line = settag(line, "progress", ENVIRON["SET_PROGRESS"])   # F238
        if (ENVIRON["SET_TESTER"] != "") line = settag(line, "tester", ENVIRON["SET_TESTER"])
        if (ENVIRON["SET_BENCH_TESTER"] != "") line = settag(line, "bench-tester", ENVIRON["SET_BENCH_TESTER"])
        if (ENVIRON["SET_LIVE_TESTER"] != "") line = settag(line, "live-tester", ENVIRON["SET_LIVE_TESTER"])
        if (ENVIRON["DROP_BENCH_TESTER"] != "" && find(line, "bench-tester")) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
        if (ENVIRON["DROP_LIVE_TESTER"] != "" && find(line, "live-tester")) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
        if (ENVIRON["SET_BY"] != "") line = settag(line, "by", ENVIRON["SET_BY"])
        if (ENVIRON["VERIFY_TAG"] != "") line = settag(line, "verified", ENVIRON["VERIFY_TAG"])   # F218
        # (testing: ..) replaces only itself; (blocked: ..) and (deferred: ..)
        # replace either - the line says only the current wait (F64).
        if (ENVIRON["DROP_WAIT"] != "") line = dropwait(line)
        if (ENVIRON["NOTE_VAL"] != "") {
          k = ENVIRON["NOTE_KEY"]; p = (k == "testing") ? "testing" : "(blocked|deferred)"
          line = setnote(line, " (" k ": " ENVIRON["NOTE_VAL"] ")", "[ \t]*\\(" p ":[^()]*\\)")
        }
        if (ENVIRON["DROP_BLOCKED"] != "") sub(/[ \t]*\(blocked:[^()]*\)/, "", line)   # F81 unblock
        if (ENVIRON["DONE_NOTE"] != "")
          line = setnote(line, " **Done " ENVIRON["DONE_NOTE"] "**", "[ \t]*\\*\\*Done [^*]*\\*\\*")
        # F207: one (no live test: ..) note; live drops it
        if (ENVIRON["DROP_NOLIVE"] != "") sub(/[ \t]*\(no live test:[^()]*\)/, "", line)
        # A255: a failed test or a --no-live close drops a (verified PASS ..) note and tag - no longer true
        if (ENVIRON["DROP_VPASS"] != "") {
          sub(/[ \t]*\(verified PASS [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]: [^()]*\)/, "", line)
          line = droppass(line)   # B52: the tag area first [verified: PASS ..]
        }
        if (ENVIRON["NOLIVE_NOTE"] != "")
          line = setnote(line, " (no live test: " ENVIRON["NOLIVE_NOTE"] ")", "[ \t]*\\(no live test:[^()]*\\)")
        # F72/F167: one verify note - it drops every earlier dated one, new
        # (verified PASS|FAIL|OWNER ..) or old (verify failed ..); the date keeps title words safe
        if (ENVIRON["VERIFY_NOTE"] != "") {
          vp = "[ \t]*\\(verif(ied (PASS|FAIL|OWNER)|y failed) [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]: [^()]*\\)"
          while (match(line, vp)) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
          line = setnote(line, " (verified " ENVIRON["VERIFY_NOTE"] ")", vp)
        }
        # F109: the trailing session tag - replaced (old or new shape) or appended
        if (ENVIRON["SET_TAG"] != "") {
          if (match(line, /[ \t]*\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$/)) line = substr(line, 1, RSTART - 1) " (" ENVIRON["SET_TAG"] ")"
          else { sub(/[ \t]+$/, "", line); line = line " (" ENVIRON["SET_TAG"] ")" }
        }
      }
      if (NR > 1) printf "\n"
      printf "%s%s", line, cr }
    END { if (NR && ENVIRON["EOL"] == "1") printf "\n" }' "$f" > "$tmp" || { rm -f "$tmp"; die "write failed"; }
  board_put "$tmp" "$f"
  board_commit "$f" "board: $SUB $ID"
  board_unlock
  RE=$re awk '$0 ~ ENVIRON["RE"]' "$f"
  [ -z "$CLAIM_NOTE" ] || echo "$CLAIM_NOTE"
  if [ "$moved" = 1 ]; then
    if [ -n "$sess" ]; then
      echo "warning: $ID was in progress under $sess - its box left [~], the session tag stays; tell that session"
    else
      echo "warning: $ID was in progress - its box left [~]; tell whoever was working it"
    fi
  fi
}

# <ID> @handle -> ID, HANDLE; the handle must be in the team file.
id_and_handle() {
  [ $# -eq 2 ] || die "usage: $CMD <ID> @handle"
  norm_id "$1"
  HANDLE=$2
  case $HANDLE in @*) ;; *) HANDLE="@$HANDLE" ;; esac
  one_line "$HANDLE" && printf '%s' "$HANDLE" | grep -Eqx '@[A-Za-z0-9_.-]+' || die "not a handle (@name): $2"
  team_file > /dev/null || die "no .skillator/team.md - this repo has no people; add one to assign"
  team_rows | awk '{ print $1 }' | grep -qxF -- "$HANDLE" || die "$HANDLE is not in .skillator/team.md"
}

lc() { printf '%s' "$1" | tr 'A-Z' 'a-z'; }

# F109: the 4-character session code - h = (h*33 + byte) mod 36^4 over the raw id's
# bytes, base36. The same fold in ticket-meta.ps1 and ops-board's team.ts; vectors in the selftest.
session_code() {
  printf '%s' "$1" | od -An -v -tu1 | awk '{ for (i = 1; i <= NF; i++) h = (h * 33 + $i) % 1679616 }
    END { d = "0123456789abcdefghijklmnopqrstuvwxyz"; s = ""
      for (i = 0; i < 4; i++) { s = substr(d, h % 36 + 1, 1) s; h = int(h / 36) }
      print s }'
}

# F92: STAG <- this session's tag as tickets-zordon "Who touched it" names it, no @:
# SKILLATOR_SESSION (any host), else Claude Code's session id -> cc-<code> (F109); else ''.
session_tag() {
  STAG=${SKILLATOR_SESSION:-}
  STAG=$(printf '%s' "${STAG#@}" | tr 'A-Z' 'a-z')
  if [ -z "$STAG" ] && [ -n "${CLAUDE_CODE_SESSION_ID:-}" ]; then STAG=cc-$(session_code "$CLAUDE_CODE_SESSION_ID"); fi
  printf '%s' "$STAG" | grep -Eqx '[a-z0-9_-]+' || STAG=''   # a file name: no / or ..
  # the dash is what tells a session tag from a title's own (@handle)
  case $STAG in ''|*?-?*) ;; *) die "SKILLATOR_SESSION must be @<agent>-<id>, not '$SKILLATOR_SESSION'" ;; esac
}

# F109: MODE <- SKILLATOR_MODE, one of direct|agent|run|workflow (default direct).
mode_of() {
  MODE=${SKILLATOR_MODE:-direct}
  case $MODE in direct|agent|run|workflow) ;; *) die "SKILLATOR_MODE must be direct|agent|run|workflow, not '$MODE'" ;; esac
}

# F109: SET_TAG <- "@sid:owner:mode", or '' when this session has no tag.
tag_text() {
  SET_TAG=''
  session_tag
  [ -n "$STAG" ] || return 0
  mode_of
  [ -n "${ME:-}" ] || me_of || :
  o=${ME#@}; SET_TAG="@$STAG:${o:--}:$MODE"
}

# F92: iam @handle - this session's owner, asked at session start (grayskull-power's
# arm), kept in <main>/.skillator/sessions/<tag>.owner - git-ignored by the folder's
# own .gitignore, never team.md or git config.
cmd_iam() {
  [ $# -eq 1 ] || die "usage: iam @handle"
  h=$1; case $h in @*) ;; *) h="@$h" ;; esac
  one_line "$h" && printf '%s' "$h" | grep -Eqx '@[A-Za-z0-9_.-]+' || die "not a handle (@name): $1"
  team_file > /dev/null || die "no .skillator/team.md - this repo has no people"
  team_rows | awk '{ print $1 }' | grep -qxF -- "$h" || die "$h is not in .skillator/team.md"
  session_tag
  [ -n "$STAG" ] || die "no session tag - set SKILLATOR_SESSION=@<agent>-<id> (tickets-zordon: Who touched it)"
  sd="$MAIN/.skillator/sessions"
  mkdir -p "$sd" || die "cannot create $sd"
  [ -f "$sd/.gitignore" ] || printf '*\n' > "$sd/.gitignore" || die "cannot write $sd/.gitignore"
  # F109: line 2 names the session, so a colliding code's file is not taken for this one's
  printf '%s\nsession: %s\n' "$h" "${CLAUDE_CODE_SESSION_ID:-$STAG}" > "$sd/$STAG.owner" || die "cannot write $sd/$STAG.owner"
  echo "$h owns session @$STAG"
}

# F80: ME <- the session's person: F92's session owner file
# first, then SKILLATOR_ME=@handle (on the team), else this repo's git user.email
# through the team emails.
# Fails with ME empty and ME_WHY saying why. git's email is self-set: who "me" is
# is a team convention, not security.
me_of() {
  ME='' ME_WHY=''
  team_file > /dev/null || { ME_WHY='no .skillator/team.md'; return 1; }
  session_tag
  sf="$MAIN/.skillator/sessions/$STAG.owner"
  mh='' l2=''
  if [ -n "$STAG" ] && [ -f "$sf" ]; then { IFS= read -r mh; IFS= read -r l2; } < "$sf" || :; mh=${mh%"$CR"} l2=${l2%"$CR"}; fi
  # F109: a file whose line 2 names another session is not this one's (a one-line file is)
  if [ -n "$STAG" ] && [ -f "$sf" ] && { [ -z "$l2" ] || [ "$l2" = "session: ${CLAUDE_CODE_SESSION_ID:-$STAG}" ]; }; then
    if one_line "$mh" && team_rows | awk '{ print $1 }' | grep -qxF -- "$mh"; then ME=$mh; return 0; fi
    ME_WHY="session owner $mh ($sf) is not in .skillator/team.md - iam @handle"; return 1
  fi
  if [ -n "${SKILLATOR_ME:-}" ]; then
    mh=$SKILLATOR_ME; case $mh in @*) ;; *) mh="@$mh" ;; esac
    if one_line "$mh" && team_rows | awk '{ print $1 }' | grep -qxF -- "$mh"; then ME=$mh; return 0; fi
    ME_WHY="SKILLATOR_ME=$SKILLATOR_ME is not in .skillator/team.md"; return 1
  fi
  em=$(git config user.email 2>/dev/null | tr 'A-Z' 'a-z')
  [ -n "$em" ] || { ME_WHY='git user.email is not set - set it, or SKILLATOR_ME=@handle'; return 1; }
  ME=$(team_rows | E=$em awk '$2 == ENVIRON["E"] { print $1; exit }')
  [ -n "$ME" ] && return 0
  ME_WHY="not on the team: add $em to .skillator/team.md"; return 1
}

# LEAD <- the team's one lead: the first `lead: @handle` line of the team file.
lead_of() {
  LEAD=''
  lf=$(team_file) || return 0
  LEAD=$(tr -d '\r' < "$lf" | awk '/^lead:[ \t]*@[A-Za-z0-9_.-]+[ \t]*$/ { sub(/^lead:[ \t]*/, ""); sub(/[ \t]+$/, ""); print; exit }')
  # a lead line naming no member (hand-edited) is no lead, so anyone may set one
  if [ -n "$LEAD" ] && ! team_rows | awk '{ print tolower($1) }' | grep -qxF -- "$(lc "$LEAD")"; then
    echo "note: lead: $LEAD is not on the team - no lead until one is set (team lead @handle)" >&2; LEAD=''
  fi
}

# 0 when ME may move a ticket the handle $1 owns: ME is that owner, or the lead.
may_take() {
  [ -n "$ME" ] || return 1
  [ "$(lc "$1")" = "$(lc "$ME")" ] && return 0
  [ -n "$LEAD" ] && [ "$(lc "$LEAD")" = "$(lc "$ME")" ]
}

# F45: an assignment. Implementation -> [owner:]; F216 Q2: the box is kept, a cancelled [-] reopens to [ ]
# (O6: a done [x] is refused - log a new ticket with [src: <old ID>]);
# decision -> [decide:] and the box [?]; the same handle again changes nothing.
# F80: a ticket owned by someone else is reassigned only by that owner or the lead.
cmd_assign() {
  CMD=assign; id_and_handle "$@"
  me_of || :; lead_of
  SET_MARK=' ' SET_APP='' SET_DECIDE='' SET_OWNER=$HANDLE SET_BY='' SAME_KEY=owner SAME_VAL=$HANDLE NEED_MARK='' OWN_CHECK=1 REQUIRE_LEAD_ASSIGN=1 FLOW_KEY=assign edit_line
}

# F135: tester assignment open to all users at any time (leaves box mark as-is).
cmd_assign_tester() {
  CMD=assign-tester; id_and_handle "$@"
  SET_MARK='' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_TESTER=$HANDLE SET_BY='' SAME_KEY=tester SAME_VAL=$HANDLE NEED_MARK='' edit_line
}

# F178: assign-session <ID> <code>|- - the session a ticket is for, beside its owner; open
# to anyone like a tester, the box kept. A code is a F109 session tag (cc-1ir0); - clears it.
cmd_assign_session() {
  CMD=assign-session
  [ $# -eq 2 ] || die "usage: assign-session <ID> <code>|-"
  norm_id "$1"
  if [ "$2" = - ]; then
    SET_MARK='' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_TESTER='' SET_BY='' SET_SESSION='' DROP_SESSION=1 SAME_KEY=session SAME_VAL='' NEED_MARK='' edit_line
    return
  fi
  code=$(lc "${2#@}")
  one_line "$code" && printf '%s' "$code" | grep -Eqx '[a-z0-9_]+-[a-z0-9_-]+' || die "not a session code (cc-1ir0): $2"
  SET_MARK='' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_TESTER='' SET_BY='' SET_SESSION=$code DROP_SESSION='' SAME_KEY=session SAME_VAL=$code NEED_MARK='' edit_line
}

# F136: assign-app <ID> <app,...> - explicitly set/assign apps ahead of commits
cmd_assign_app() {
  CMD=assign-app
  [ $# -ge 2 ] || die "usage: assign-app <ID> <app,...>"
  norm_id "$1"; shift
  raw="$*"
  case "$raw" in *"$NL"*|*\[*|*\]*) die "the app cannot hold brackets or line breaks" ;; esac
  apps=$(printf '%s' "$raw" | tr ',' ' ' | awk '{
    for (i = 1; i <= NF; i++) {
      if ($i != "" && !seen[$i]++) {
        if (out != "") out = out ", " $i
        else out = $i
      }
    }
    print out
  }')
  [ -n "$apps" ] || die "usage: assign-app <ID> <app,...> - no apps given"
  SET_MARK='' SET_APP=$apps SET_DECIDE='' SET_OWNER='' SET_TESTER='' SET_BY='' SAME_KEY=app SAME_VAL=$apps NEED_MARK='' edit_line
}

cmd_whoami() {
  [ $# -eq 0 ] || die "usage: whoami"
  me_of || die "$ME_WHY"
  echo "$ME"
  session_tag
  [ -z "$STAG" ] || { mode_of; echo "session: @$STAG  mode: $MODE"; }
}

# F109: the trailing tag only - relay-morpheus's board flip stamps through this.
cmd_stamp() {
  [ $# -eq 1 ] || die "usage: stamp <ID>"
  norm_id "$1"
  session_tag
  [ -n "$STAG" ] || { echo "no change: no session tag"; return 0; }
  SET_MARK='' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' edit_line
}

cmd_session() { [ $# -eq 0 ] || die "usage: session"; session_tag; mode_of; echo "${STAG:--} $MODE"; }

# F80: planning or dispatching a ticket claims it: [owner: <me>], the box kept.
# Mine already: no change. Another's: refused as a reassign is. No team file:
# nothing to claim (as before). Each id on its own; any refusal exits 1.
cmd_claim() {
  CMD=claim
  [ $# -ge 1 ] || die "usage: claim <ID>..."
  team_file > /dev/null || { echo "no change: no .skillator/team.md - nothing to claim"; return 0; }
  me_of || die "$ME_WHY - claim refused"
  lead_of
  crc=0
  for ci in "$@"; do
    ( norm_id "$ci"
      SET_MARK='' SET_APP='' SET_DECIDE='' SET_OWNER=$ME SET_BY='' SAME_KEY=owner SAME_VAL=$ME NEED_MARK='' REFUSE_MARKS='x-' OWN_CHECK=1 edit_line ) || crc=1
  done
  return $crc
}

# F212: one --priority value (p1 | P1,P2 | p1-p3, any case; a range takes each) added to PRI as "P1 P2".
pick_priority() {
  case $1 in ''|*[!A-Za-z0-9,-]*) die "not a priority (P1..P5): $1" ;; esac
  pp0=$PRI
  for pw in $(printf '%s' "$1" | tr ',a-z' ' A-Z'); do
    case $pw in
      P[1-5]) PRI="$PRI $pw" ;;
      P[1-5]-P[1-5]) pa=${pw#P}; pa=${pa%-*}; pb=${pw##*P}
        [ "$pa" -le "$pb" ] || { pt=$pa; pa=$pb; pb=$pt; }
        while [ "$pa" -le "$pb" ]; do PRI="$PRI P$pa"; pa=$((pa + 1)); done ;;
      *) die "not a priority (P1..P5): $1" ;;
    esac
  done
  [ "$PRI" != "$pp0" ] || die "not a priority (P1..P5): $1"
}

# F212: TH <- the team handle an owner word names (the @ may be left off, any case), in the team's spelling.
# pick_owner_try returns 1 with POW (why) instead; pick_owner (the --owner flag) dies on it.
pick_owner_try() {
  TH=$1 POW=''
  case $TH in @*) ;; *) TH="@$TH" ;; esac
  if ! { one_line "$TH" && printf '%s' "$TH" | grep -Eqx '@[A-Za-z0-9_.-]+'; }; then POW="not a handle (@name): $1"; return 1; fi
  team_file > /dev/null || { POW="no .skillator/team.md - an owner word needs a team"; return 1; }
  ph=$(team_rows | H=$(lc "$TH") awk 'tolower($1) == ENVIRON["H"] { print $1; exit }')
  [ -n "$ph" ] || { POW="$TH is not in .skillator/team.md"; return 1; }
  TH=$ph
}
pick_owner() { pick_owner_try "$1" || die "$POW"; }

PICK_USAGE='usage: pick [--priority P1[,P2|-P3]]... [--owner @handle]... [ID...]'

# F80: which tickets a run may take. `you: <me>` (or `you: - (<why>)`), then per
# ticket `pick <ID>` (unassigned, or mine) or `skip <ID> <owner>`. No ids: every
# open ticket on the board ([ ] [~] [!]). No team file: every ticket is picked;
# not on the team: only unassigned ones. An id not on the board is unassigned.
# F212: --priority keeps the tickets of those priorities ([priority: Pn], else the
# first `. Pn;` `. Pn,` `. Pn.` of the line; none matches no priority); --owner keeps
# that owner's tickets and is the permission to take them: `pick <ID> owner <owner>`.
# A ticket a filter drops prints nothing in a board sweep; an id given prints
# `skip <ID> <Pn|unranked>` or `skip <ID> <owner|unowned>`.
# SKILLATOR_PICK_OWNERS (handles, comma or space) is the permission alone, no filter -
# how relay-morpheus's chain keeps a named owner's stage startable.
cmd_pick() {
  bf="$MAIN/TICKETS.md"
  ids='' PRI='' OWN=''
  while [ $# -gt 0 ]; do
    case $1 in
      --priority) [ $# -ge 2 ] || die "$PICK_USAGE"; pick_priority "$2"; shift 2 ;;
      --owner) [ $# -ge 2 ] || die "$PICK_USAGE"; pick_owner "$2"; OWN="$OWN $TH"; shift 2 ;;
      *) norm_id "$1"; ids="$ids $ID"; shift ;;
    esac
  done
  PERMIT=$OWN
  # the env var is a permission, not a filter: a word that names no team handle is skipped with a warning, never fatal
  po=${SKILLATOR_PICK_OWNERS:-}
  case $po in *[!A-Za-z0-9_.@,\ -]*) echo "warning: SKILLATOR_PICK_OWNERS is handles, comma or space separated - ignored" >&2; po='' ;; esac
  for pw in $(printf '%s' "$po" | tr ',' ' '); do
    if pick_owner_try "$pw"; then PERMIT="$PERMIT $TH"; else echo "warning: SKILLATOR_PICK_OWNERS: $POW - skipped" >&2; fi
  done
  [ -n "$ids" ] || [ -f "$bf" ] || die "no TICKETS.md at $bf"
  team=''
  if team_file > /dev/null; then
    team=1
    if me_of; then you=$ME; else you="- ($ME_WHY)"; fi
  else
    ME=''; you='- (no .skillator/team.md: every ticket)'
  fi
  rows=''
  # B52: owner, priority and verdict from the tag area only
  [ ! -f "$bf" ] || rows=$(tr -d '\r' < "$bf" | awk "$AREA_AWK"'
    match($0, /^[ \t]*- \[.\][ \t]+[A-Z]+[0-9]+[a-z]?/) {
      id = substr($0, RSTART, RLENGTH); sub(/^[ \t]*- \[.\][ \t]+/, "", id)
      mk = substr($0, index($0, "- [") + 3, 1); o = tagval($0, "owner"); p = tolower(tagval($0, "priority"))
      if (p ~ /^p[1-5]$/) p = "P" substr(p, 2, 1)
      else if (match($0, /\. P[1-5][;,.]/)) p = substr($0, RSTART + 2, 2)
      else p = ""
      print id "\t" mk "\t" o "\t" p "\t" (tagval($0, "verified") ~ /^PASS/ ? "v" : "") }')
  echo "you: $you"
  ROWS=$rows IDS=$ids ME=$ME TEAM=$team PRI=$PRI OWN=$OWN PERMIT=$PERMIT awk 'BEGIN {
    n = split(ENVIRON["ROWS"], R, "\n")
    for (i = 1; i <= n; i++) { split(R[i], c, "\t"); if (c[1] != "" && !(c[1] in mk)) { mk[c[1]] = c[2]; ow[c[1]] = c[3]; pr[c[1]] = c[4]; vf[c[1]] = c[5]; ord[++no] = c[1] } }
    me = tolower(ENVIRON["ME"]); m = split(ENVIRON["IDS"], L, " "); given = m
    np = split(ENVIRON["PRI"], w, " "); for (i = 1; i <= np; i++) wantp[w[i]] = 1
    nw = split(tolower(ENVIRON["OWN"]), w, " "); for (i = 1; i <= nw; i++) wanto[w[i]] = 1
    k = split(tolower(ENVIRON["PERMIT"]), w, " "); for (i = 1; i <= k; i++) permit[w[i]] = 1
    if (m == 0) for (i = 1; i <= no; i++) if (mk[ord[i]] ~ /^[ ~!]$/) L[++m] = ord[i]
    for (i = 1; i <= m; i++) { b = L[i]; sub(/[a-z]$/, "", b)
      if (L[i] ~ /^D[0-9]/) { if (given) print "skip " L[i] " documentation"; continue }
      if (!(L[i] in mk) && b != L[i]) { o = ow[b]; p = pr[b] } else { o = ow[L[i]]; p = pr[L[i]] }   # a sub-part with no row takes its parent owner and priority (tested before mk[L[i]] is read: reading creates it)
      if (mk[L[i]] == "c") { print "skip " L[i] " coded"; continue }
      if (mk[L[i]] == "v" || vf[L[i]] == "v") { print "skip " L[i] " verified"; continue }   # F218: a legacy [v] box or a [verified: PASS ..] tag
      if (mk[L[i]] == "b") { print "skip " L[i] " bench"; continue }
      if (mk[L[i]] == "^") { print "skip " L[i] " live"; continue }
      if (np && !(p in wantp)) { if (given) print "skip " L[i] " " (p == "" ? "unranked" : p); continue }
      if (nw && !(tolower(o) in wanto)) { if (given) print "skip " L[i] " " (o == "" ? "unowned" : o); continue }
      if (ENVIRON["TEAM"] == "" || o == "" || tolower(o) == me) print "pick " L[i]
      else if (tolower(o) in permit) print "pick " L[i] " owner " o
      else print "skip " L[i] " " o } }'
}

cmd_decide() {
  CMD=decide; id_and_handle "$@"
  SET_MARK='?' SET_APP='' SET_DECIDE=$HANDLE SET_OWNER='' SET_BY='' SAME_KEY=decide SAME_VAL=$HANDLE NEED_MARK='' FLOW_KEY=decide edit_line
}

# The decision is made: [?] -> back where it came from ([~] with [decide-from: ~], else [ ]), the tags cleared (B41, F216).
cmd_decided() {
  [ $# -eq 1 ] || die "usage: decided <ID>"
  norm_id "$1"
  SET_MARK=' ' SET_APP='' SET_DECIDE='' DROP_DECIDE=1 SET_OWNER='' SET_BY='' SAME_KEY='' NEED_MARK='' FLOW_KEY=decided edit_line
}

# F62: built, waiting on a test: the box [%] and ` (testing: <test>)` on the line; F218: on [%] a new note.
# line. The test is one line, trimmed, not blank, no parentheses (it sits in one).
cmd_testing() {
  [ $# -ge 2 ] || die "usage: testing <ID> <what test>"
  norm_id "$1"; shift
  t=$*
  one_line "$t" || die "the test is one line"
  t=$(printf '%s' "$t" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
  [ -n "$t" ] || die "usage: testing <ID> <what test> - the test is blank"
  case $t in *'('*|*')'*) die "the test cannot hold ( or ) - it sits in (testing: ..)" ;; esac
  SET_MARK='%' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_KEY=testing NOTE_VAL=$t SAME_KEY='' NEED_MARK='' FLOW_KEY=testing edit_line
}

# The test's result (F216 flow): pass [^] -> [x] (or [%] or [b] -> [x] with --no-live), fail [%], [b] or [^] -> [~]; the (testing: ..) note stays.
# F207/F262: a pass from [%] or [b] must say why there was no live test -
# `--no-live system-test|not-possible`; from [^] (the live tester's word) it takes no reason.
# From [%] the refusal sends the ticket to bench; from [b] it sends the ticket to live.
cmd_tested() {
  CMD=tested
  tu="usage: tested <ID> pass|fail [--no-live system-test|not-possible]"
  [ $# -eq 2 ] || [ $# -eq 4 ] || die "$tu"
  norm_id "$1"
  # any case, as ticket-meta.ps1 takes it
  case $(printf '%s' "$2" | tr '[:upper:]' '[:lower:]') in
    pass) mk='x' ;;
    fail) mk='~' ;;
    *) die "$tu - not '$2'" ;;
  esac
  nl=''
  if [ $# -eq 4 ]; then
    [ "$3" = --no-live ] || die "$tu - not '$3'"
    [ "$mk" = x ] || die "--no-live goes with pass - a failed test has no close to explain"
    no_live_reason "$4"
  fi
  need=''
  [ "$mk" = x ] && [ -z "$nl" ] && need="tested $ID pass"
  dv=''
  [ "$mk" = '~' ] && dv=1
  [ -n "$nl" ] && dv=1   # A255: a --no-live close drops a (verified PASS ..) note and tag too
  fk='tested fail'; [ "$mk" = x ] && fk='tested pass'; [ -n "$nl" ] && fk='tested pass --no-live'
  SET_MARK=$mk SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' NOLIVE_NOTE=$nl NOLIVE_NEEDED=$need DROP_LIVE_TESTER=${nl:+1} DROP_VPASS=$dv FLOW_KEY=$fk edit_line
}

# F207: --no-live <reason> -> nl, the (no live test: ..) note; $tu is the caller's usage.
no_live_reason() {
  case $1 in
    system-test) nl='planned for system test' ;;
    not-possible) nl='not possible' ;;
    *) die "$tu - not '$1'" ;;
  esac
}

# F262: the dev-team tester hands the ticket to a bench tester: [%] -> [b],
# [bench-tester: @handle] (a team member with `  role: bench-tester`). On a [b] line it
# changes the bench tester; the same one is a no-op. A (no live test: ..) note is dropped.
cmd_bench() {
  CMD=bench; id_and_handle "$@"
  is_bench_tester "$HANDLE" || die "note: $HANDLE is not a bench tester - add \"  role: bench-tester\" under $HANDLE in .skillator/team.md"
  SET_MARK='b' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' SET_BENCH_TESTER=$HANDLE DROP_NOLIVE=1 NOTE_VAL='' SAME_KEY=bench-tester SAME_VAL=$HANDLE NEED_MARK='' FLOW_KEY=bench edit_line
}

# F207: a bench tester hands the ticket to a live tester: [b] -> [^],
# [live-tester: @handle] (a team member with `  role: live-tester`). On a [^] line it
# changes the live tester; the same one is a no-op. [bench-tester:] stays. [%] is refused.
cmd_live() {
  CMD=live; id_and_handle "$@"
  is_live_tester "$HANDLE" || die "note: $HANDLE is not a live tester - add \"  role: live-tester\" under $HANDLE in .skillator/team.md"
  SET_MARK='^' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' SET_LIVE_TESTER=$HANDLE DROP_NOLIVE=1 NOTE_VAL='' SAME_KEY=live-tester SAME_VAL=$HANDLE NEED_MARK='' FLOW_KEY=live edit_line
}

# F64: NOTE <- the words after the id: one line, trimmed, no parentheses (it
# sits on the line as a note). $1 = what it is, $2 = 1 when it may be blank.
note_text() {
  what=$1 blank=$2; shift 2
  NOTE=$*
  one_line "$NOTE" || die "the $what is one line"
  NOTE=$(printf '%s' "$NOTE" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
  [ -n "$NOTE" ] || [ "$blank" = 1 ] || die "usage: $CMD <ID> <$what> - it is blank"
  case $NOTE in *'('*|*')'*) die "the $what cannot hold ( or ) - it sits on the line as a note" ;; esac
}

# F64: finished and verified: the box [x], the tag a close owes (app + by from
# the commits), and with evidence ` **Done <YYYY-MM-DD>: <evidence>**` - the
# form the board's closed lines use; it replaces an earlier Done note.
# F216: only along the flow - [^] -> [x], [%] or [b] -> [x] with --no-live, [x] -> [x] for the Done note. A255/F262: from [%] or [b] it says why
# there was no live test - `--no-live system-test|not-possible`, as tested pass.
cmd_done() {
  CMD=done
  tu="usage: done <ID> [--no-live system-test|not-possible] [evidence]"
  [ $# -ge 1 ] || die "$tu"
  norm_id "$1"; shift
  nl=''
  if [ "${1:-}" = --no-live ]; then
    [ $# -ge 2 ] || die "$tu"
    no_live_reason "$2"; shift 2
  fi
  note_text evidence 1 "$@"
  case $NOTE in *'*'*) die "the evidence cannot hold * - it sits in **Done ..**" ;; esac
  case $ID in D[0-9]*) [ -n "$NOTE" ] || die "$ID: record findings or a linked document as evidence before completion" ;; esac
  case $ID:$NOTE in D[0-9]*:'Documented in '*)
    rel=${NOTE#Documented in }
    case $rel in ''|/*|*\\*|*:*|..|../*|*/../*|*/..) die "$ID: linked document must be inside this workspace" ;; esac
    find_ticket_node
    [ -n "$_n" ] || die "$ID: Node.js is needed to check the linked document"
    doc_check=$(cd "$(dirname -- "$0")" && pwd)/open-document.mjs
    ( cd "$TOP" && "$_n" "$doc_check" --check "$rel" ) > /dev/null 2>&1 ||
      die "$ID: linked document could not be found or is outside this workspace: $rel"
    ;;
  esac
  dn=''
  [ -z "$NOTE" ] || dn="$(date -u +%Y-%m-%d): $NOTE"
  info=$(commits_info "$ID")
  a=$(printf '%s\n' "$info" | apps_from | join_list)
  b=$(printf '%s\n' "$info" | by_from | join_list)
  need=''
  [ -n "$nl" ] || need="done $ID"
  fk=done; [ -n "$nl" ] && fk='done --no-live'
  SET_MARK='x' SET_APP=$a FILL_APP=1 SET_DECIDE='' SET_OWNER='' SET_BY=$b NOTE_VAL='' DONE_NOTE=$dn SAME_KEY='' NEED_MARK='' NOLIVE_NOTE=$nl NOLIVE_NEEDED=$need DROP_LIVE_TESTER=${nl:+1} DROP_VPASS=${nl:+1} FLOW_KEY=$fk edit_line
}

# F216/F218: verify-shifu's verdict on a coded [c] ticket (or a verified [%] one) - PASS -> [%], FAIL -> [~],
# OWNER -> [%]; the [verified: V <date>] tag and the dated note replace an earlier verdict.
cmd_verify() {
  CMD=verify
  [ $# -ge 3 ] || die "usage: verify <ID> pass|fail|owner <evidence>"
  norm_id "$1"; shift
  vd=$(printf '%s' "$1" | tr '[:lower:]' '[:upper:]')
  case $vd in PASS|OWNER) target='%' ;; FAIL) target='~' ;; *) die "usage: verify <ID> pass|fail|owner <evidence> - not '$1'" ;; esac
  fk="verify $(printf '%s' "$vd" | tr '[:upper:]' '[:lower:]')"
  shift
  note_text evidence 0 "$@"
  case $NOTE in *'*'*) die "the evidence cannot hold * - it sits on the line as a note" ;; esac
  vday=$(date -u +%Y-%m-%d)
  SET_MARK=$target SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' VERIFY_NOTE="$vd $vday: $NOTE" VERIFY_TAG="$vd $vday" SAME_KEY='' FLOW_KEY=$fk edit_line
}

# F64: can't proceed until something outside it lands: [!], ` (blocked: <on what>)`. F216: from [ ] or [~].
cmd_block() {
  CMD=block
  [ $# -ge 2 ] || die "usage: block <ID> <on what>"
  norm_id "$1"; shift
  note_text 'on what' 0 "$@"
  SET_MARK='!' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_KEY=blocked NOTE_VAL=$NOTE SAME_KEY='' NEED_MARK='' FLOW_KEY=block edit_line
}

# F64: postponed by choice until a condition: [>], ` (deferred: <until what>)`. F216: from [ ] or [~] (O2).
cmd_defer() {
  CMD=defer
  [ $# -ge 2 ] || die "usage: defer <ID> <until what>"
  norm_id "$1"; shift
  note_text 'until what' 0 "$@"
  SET_MARK='>' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_KEY=deferred NOTE_VAL=$NOTE SAME_KEY='' NEED_MARK='' FLOW_KEY=defer edit_line
}

# F116: one snapshot-guarded status operation; no notification or ownership claim.
cmd_status() {
  CMD=status
  [ $# -ge 3 ] || die "usage: status <ID> <pending|blocked|deferred> <expected-row> [reason]"
  norm_id "$1"; target=$2; expected=$3
  one_line "$expected" && [ -n "$expected" ] || die "expected-row must be one nonempty line"
  key='' note='' mark=' '
  case $target in
    pending) [ $# -eq 3 ] || die "pending takes no reason" ;;
    blocked|deferred)
      [ $# -eq 4 ] || die "wait status requires exactly one reason argument"
      note_text reason 0 "$4"; note=$NOTE; key=$target
      if [ "$target" = blocked ]; then mark='!'; else mark='>'; fi ;;
    *) die "unknown status target: $target" ;;
  esac
  GUARDED_STATUS=1 EXPECT_ROW=$expected DROP_WAIT=1 KEEP_SESSION=1 OWN_CHECK='' CLAIM_FREE='' DROP_BLOCKED='' DONE_NOTE='' VERIFY_NOTE='' SET_MARK=$mark SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_KEY=$key NOTE_VAL=$note SAME_KEY='' NEED_MARK='' REFUSE_MARKS='' FLOW_KEY="status $target" edit_line
}

# F81: the wait is over: [!] -> [ ], its (blocked: ..) note dropped. Only from [!].
cmd_unblock() {
  [ $# -eq 1 ] || die "usage: unblock <ID>"
  norm_id "$1"
  SET_MARK=' ' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' DROP_BLOCKED=1 SAME_KEY='' NEED_MARK='' FLOW_KEY=unblock edit_line
}

# F81: work on it has begun: [ ] -> [~]. Only from [ ]. F106: an unowned ticket is claimed
# to me on the way (a team file and a known me); another's is left alone and said.
# F238: start is a session's first step on a ticket - on a [~] row it is the claim: no [working:]
# takes it, this session's is no change, another's is refused with its state and the takeover line.
cmd_start() {
  [ $# -eq 1 ] || die "usage: start <ID>"
  norm_id "$1"
  cf=''
  if team_file > /dev/null; then cf=1; me_of || :; fi
  session_tag
  SET_MARK='~' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' CLAIM_FREE=$cf WORKING="$STAG" KEEP_SESSION=1 START_CLAIM=1 FLOW_KEY=start edit_line
}

# F238: a session's liveness as the ops board reads it (board.ts withWorkingStates): its
# <main>/.skillator/sessions/<code>.live heartbeat against line 2 of <code>.owner -
# `session: <id>` under 5 minutes old is active, older stale, `ended: <id>` ended, else unknown.
holder_state() {
  hs_d="$MAIN/.skillator/sessions"
  [ -f "$hs_d/$1.live" ] && [ -f "$hs_d/$1.owner" ] || { echo unknown; return 0; }
  hs_id=$(tr -d '\r' < "$hs_d/$1.owner" | sed -n '2s/^session: //p')
  hs_p=$(tr -d '\r' < "$hs_d/$1.live" | head -n 1)
  if [ -z "$hs_id" ]; then echo unknown
  elif [ "$hs_p" = "ended: $hs_id" ]; then echo ended
  elif [ "$hs_p" != "session: $hs_id" ]; then echo unknown
  elif [ -n "$(find "$hs_d/$1.live" -mmin -5 2>/dev/null)" ]; then echo active
  else echo stale; fi
}

# F238: the [working: <code>] of a row, empty without
worker_of() { line_tag "$1" working | grep -E '^[a-z0-9_]*-[a-z0-9_-]*$' || :; }

# F238: holder <ID> - `<code> <state>` of the row's [working:], `- none` when it has none.
cmd_holder() {
  [ $# -eq 1 ] || die "usage: holder <ID>"
  norm_id "$1"
  bf="$MAIN/TICKETS.md"; [ -f "$bf" ] || die "no TICKETS.md at $bf"
  hl=$(worker_of "$(RE="^[ \t]*- \\[.\\][ \t]+$ID([ \t]+\\(was[ \t]+[A-Z][A-Z]?[A-Z]?[0-9]+[a-z]?\\))?[ \t]*($EMD|$ENDASH|-)" awk '$0 ~ ENVIRON["RE"]' "$bf" | tr -d '\r' | head -n 1)")
  if [ -n "$hl" ]; then echo "$hl $(holder_state "$hl")"; else echo "- none"; fi
}

# F238: progress <ID> <text> - [progress: <text>] on a [~] row: the last commit or stage and what
# is left, so a session taking the ticket over resumes it. One tag, replaced each time.
cmd_progress() {
  CMD=progress
  [ $# -ge 2 ] || die "usage: progress <ID> <last commit or stage, what is left>"
  norm_id "$1"; shift
  pt=$*
  one_line "$pt" || die "the progress is one line"
  pt=$(printf '%s' "$pt" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
  [ -n "$pt" ] || die "usage: progress <ID> <text> - it is blank"
  case $pt in *'['*|*']'*) die "the progress cannot hold [ or ] - it sits on the line as a tag" ;; esac
  session_tag
  SET_MARK='' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SET_PROGRESS=$pt SAME_KEY=progress SAME_VAL=$pt NEED_MARK='~' KEEP_SESSION=1 edit_line
}

# F216: the work has landed: [~] -> [c] coded, waiting on verify-shifu. Only from [~].
cmd_coded() {
  [ $# -eq 1 ] || die "usage: coded <ID>"
  norm_id "$1"
  SET_MARK='c' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' FLOW_KEY=coded edit_line
}

cmd_handoff() {
  [ $# -eq 2 ] || die "usage: handoff <ID> <session-code>"
  norm_id "$1"
  one_line "$2" && printf '%s\n' "$2" | grep -Eq '^[a-z0-9_]+-[a-z0-9_-]+$' || die "invalid session code"
  session_tag
  worker=$STAG
  [ -n "$worker" ] || die "handoff requires a session identity"
  NEED_MARK='~' WORKING="$2" EXPECTED_WORKER="$worker" KEEP_SESSION=1 edit_line
}

cmd_takeover() {
  [ $# -eq 3 ] && [ "$2" = '--from' ] || die "usage: takeover <ID> --from <current-session-code>"
  norm_id "$1"
  one_line "$3" && printf '%s\n' "$3" | grep -Eq '^[a-z0-9_]+-[a-z0-9_-]+$' || die "invalid session code"
  session_tag
  [ -n "$STAG" ] || die "takeover requires a session identity"
  # F238: once taken, the old holder's state is said - a live one is told; a stale or ended one is why it was taken
  to_state=$(holder_state "$3")
  NEED_MARK='~' WORKING="$STAG" EXPECTED_WORKER="$3" KEEP_SESSION=1 edit_line
  [ "$3" = "$STAG" ] || echo "note: $ID taken over from $3 ($to_state)" >&2
}

# F81: read-only - the status each open row really has, from evidence. One line per
# row with something to say: `<ID> [<now>] -> [<proposed>]  <reason>`; a row its
# evidence does not settle keeps its box, the reason opening 'evidence unclear'.
# F216: every proposal is one drawn move of the flow - never [%], never [x]: a [~] row
# whose code landed -> [c] coded (verify-shifu next), a [ ] row whose code landed -> [~].
# Rules, first that holds: a check owed by the owner or a team (a (testing: ..)
# note, a live check, a release build, a device / rig / hardware, a team to
# confirm) with the code landed on a [ ] or [~] row -> [~] or [c]; [!] whose (blocked: ..)
# names tickets, all [x] -> [ ] (a [!] row only ever goes to [ ]); a run stage on a [~] row
# failed, or in flight with no heartbeat for a day -> [!]; landed -> [c] from [~], [~] from [ ];
# [ ] with commits naming it -> [~].
# Landed: the ticket's last run stage is x, or (no stage) a commit names it; a [!]
# still blocked on an open ticket is never owed. Commits: the main checkout's,
# the subject's leading ids, `board:` subjects left out (they log tickets, not
# work). Stages: .skillator/run-*.md rows led by the id (after a stage code); the
# last by run and stage number counts, whatever its state. A [~] row with a session tag is that
# session's - nothing proposed (/sync-zordon' rule). IDs given: only those rows.
cmd_reconcile() {
  bf="$MAIN/TICKETS.md"
  [ -f "$bf" ] || die "no TICKETS.md at $bf"
  ids=''
  for ri in "$@"; do norm_id "$ri"; ids="$ids $ID"; done
  set --
  for ri in $ids; do set -- "$@" --grep="$ri"; done
  {
    echo "${SOH}C"
    git -C "$MAIN" -c log.showSignature=false log -F "$@" --format='%h%x09%s' 2>/dev/null
    echo "${SOH}S"
    # A280: one awk for every run file - a process per file took 50 s for 69 of them on Windows
    set --
    for rf in "$MAIN"/.skillator/run-*.md; do
      [ -f "$rf" ] || continue
      rn=${rf##*/}; rn=${rn#run-}; rn=${rn%%-*}; rn=${rn%.md}
      case $rn in ''|*[!0-9]*) continue ;; esac
      set -- "$@" "$rf"
    done
    [ $# -eq 0 ] || { awk -F'|' '
      FNR == 1 { sub(/^\357\273\277/, ""); rn = FILENAME; sub(/^.*\//, "", rn); sub(/^run-/, "", rn); sub(/[-.].*$/, "", rn) }
      { gsub(/\r/, "") }
      /^\| *[0-9]+ *\|/ {
        for (i = 2; i <= 7; i++) gsub(/^[ \t]+|[ \t]+$/, "", $i)
        print (rn + 0) "\t" ($2 + 0) "\t" $4 "\t" $3 "\t" $6 "\t" $7 }
      ' "$@" || echo unread; } | sort -t "$(printf '\t')" -k1,1n -k2,2n
    echo "${SOH}B"
    tr -d '\r' < "$bf"
  } | IDS=$ids NOW=$(date -u +%Y-%m-%dT%H:%MZ) awk -F'\t' '
    function days(y, m, d,    era, yoe, doy, doe) {
      y -= (m <= 2); era = int((y >= 0 ? y : y - 399) / 400); yoe = y - era * 400
      doy = int((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1
      doe = yoe * 365 + int(yoe / 4) - int(yoe / 100) + doy
      return era * 146097 + doe - 719468 }
    function mins(s,    P) {
      if (s !~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]Z$/) return -1
      split(s, P, /[-TZ:]/); return days(P[1] + 0, P[2] + 0, P[3] + 0) * 1440 + P[4] * 60 + P[5] }
    # the ticket ids in s, as words (F1 is never F12 or F1a), into out[1..n]
    function words(s, out,    n, i, w, k) {
      gsub(/[^A-Za-z0-9]+/, " ", s); n = split(s, w, " "); k = 0
      for (i = 1; i <= n; i++) if (w[i] ~ /^[A-Z][A-Z]?[A-Z]?[0-9]+[a-z]?$/) out[++k] = w[i]
      return k }
    # the tickets a commit subject or stage name is about: its leading ids, a stage code before them skipped
    function lead(s, out,    n, i, w, k) {
      gsub(/[^A-Za-z0-9]+/, " ", s); n = split(s, w, " "); k = 0
      for (i = 1; i <= n; i++) {
        if (w[i] ~ /^[A-Z][A-Z]?[A-Z]?[0-9]+[a-z]?$/) out[++k] = w[i]
        else if (i > 1 || w[i] !~ /^[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]$/) break }
      return k }
    function owed(s,    x, t) {
      if (match(s, /\(testing:[^()]*\)/)) {
        x = substr(s, RSTART + 9, RLENGTH - 10); gsub(/^[ \t]+|[ \t]+$/, "", x)
        if (x != "") return "owed: " x }
      t = tolower(s); gsub(/\(no live test:[^()]*\)/, "", t)   # F207: that note is not an owed live check
      if (t ~ /owner live|live look|live check|live test/) return "the owner must confirm: a live check"
      if (t ~ /release build/) return "the software team must confirm: a release build"
      if (t ~ /hardware|device|(^|[^a-z])rig([^a-z]|$)/) return "the hardware team must confirm: on the device or rig"
      if (t ~ /team to confirm|team must confirm/) return "the team must confirm"
      return "" }
    function join(a, b) { return a == "" ? b : a ", " b }
    function say(id, from, to, why) { gsub(/[()]/, "", why); printf "%s [%s] -> [%s]  %s\n", id, from, to, why; said = 1 }
    function stage(id) { return srun[id] " stage " snum[id] }
    BEGIN { m = split(ENVIRON["IDS"], L, " "); for (i = 1; i <= m; i++) want[L[i]] = 1; now = mins(ENVIRON["NOW"]) }
    index($0, ENVIRON["SOH"]) == 1 { sec = substr($0, 2, 1); next }
    sec == "C" {
      s = substr($0, length($1) + 2)
      if (s ~ /^board:/) next
      n = lead(s, W); split("", seen)
      for (j = 1; j <= n; j++) if (!(W[j] in seen)) { seen[W[j]] = 1; if (!(W[j] in cn)) cs[W[j]] = $1; cn[W[j]]++ }
      next }
    sec == "S" && $0 == "unread" { print "ticket-meta: a run file could not be read, so no stage is sure - nothing proposed" > "/dev/stderr"; bad = 1; exit 1 }
    sec == "S" {
      n = lead($4, W)
      for (j = 1; j <= n; j++) { w = W[j]; st[w] = $3; srun[w] = sprintf("RUN-%04d", $1); snum[w] = $2; shb[w] = $5; sland[w] = $6 }
      next }
    sec == "B" && match($0, /^[ \t]*- \[.\][ \t]+[A-Z]+[0-9]+[a-z]?/) {
      id = substr($0, RSTART, RLENGTH); sub(/^[ \t]*- \[.\][ \t]+/, "", id)
      if (id in mk) next
      mk[id] = substr($0, index($0, "- [") + 3, 1); ord[++nb] = id; text[id] = $0 }
    END {
      if (bad) exit 1
      for (i = 1; i <= nb; i++) {
        id = ord[i]; k = mk[id]; line = text[id]
        if (id ~ /^D[0-9]/) continue
        if (m > 0 && !(id in want)) continue
        if (k != " " && k != "~" && k != "!") continue
        if (k == "~" && line ~ /\(@[A-Za-z0-9_.]+-[A-Za-z0-9_.:-]+\)[ \t]*$/) continue
        # landed: a run stage on it decides (only x is), else a commit on main
        ev = (id in st) ? (st[id] == "x" ? stage(id) " " sland[id] : "") : (id in cn) ? cs[id] : ""
        o = owed(line); open = ""
        hb = k == "!" && match(line, /\(blocked:[^()]*\)/)
        if (hb) {
          b = substr(line, RSTART + 9, RLENGTH - 10); gsub(/^[ \t]+|[ \t]+$/, "", b)
          n = words(b, W); gone = ""; done = ""
          for (j = 1; j <= n; j++) {
            if (!(W[j] in mk)) gone = join(gone, W[j])
            else if (mk[W[j]] != "x") open = join(open, W[j])
            else done = join(done, W[j]) } }
        if (ev != "" && o != "" && open == "" && k != "!") { say(id, k, k == "~" ? "c" : "~", "code landed in " ev "; " o); continue }
        if (k == "!") {
          if (!hb) { say(id, k, k, "evidence unclear: no blocked note on the line"); continue }
          if (n == 0) say(id, k, k, "evidence unclear: blocked on \047" b "\047, no ticket to check")
          else if (gone != "") say(id, k, k, "evidence unclear: blocked on " gone ", not on the board")
          else if (open == "") say(id, k, " ", "blocked on " done ", now done")
        } else if (k == "~") {
          if (st[id] == "!") say(id, k, "!", stage(id) " failed")
          else if (st[id] == "~") {
            a = mins(shb[id])
            if (a < 0) say(id, k, k, "evidence unclear: " stage(id) " in flight, no heartbeat")
            else if (now - a >= 1440) say(id, k, "!", stage(id) " stale, last heartbeat " shb[id])
          } else if (st[id] == "x") say(id, k, "c", stage(id) " landed " sland[id] " - verify-shifu next")
        } else if (st[id] == "x") say(id, k, "~", stage(id) " landed " sland[id] " - start it, then coded")
        else if (id in cn) say(id, k, "~", cn[id] (cn[id] == 1 ? " commit names it" : " commits name it") ", newest " cs[id])
      }
      if (!said) print "no change: nothing to reconcile" }'
}

cmd_tag() {
  fill=1
  case $#:${1:-}:${2:-} in
    1:*) norm_id "$1" ;;
    2:--force-app:*) fill=''; norm_id "$2" ;;
    2:*:--force-app) fill=''; norm_id "$1" ;;
    *) die "usage: tag [--force-app] <ID>" ;;
  esac
  info=$(commits_info "$ID")
  a=$(printf '%s\n' "$info" | apps_from | join_list)
  b=$(printf '%s\n' "$info" | by_from | join_list)
  SET_MARK='' SET_APP=$a FILL_APP=$fill SET_DECIDE='' SET_OWNER='' SET_BY=$b SAME_KEY='' NEED_MARK='' edit_line
}

cmd_src() {
  [ $# -eq 2 ] || die "usage: src <ID> <value>"
  norm_id "$1"
  case $2 in *[[:cntrl:]]*|*'['*|*']'*|*'('*|*')'*) die 'invalid source value' ;; esac
  source_value=$(printf '%s' "$2" | sed 's/^ *//; s/ *$//')
  [ -n "$source_value" ] || die 'source value is empty'
  SET_SRC=$source_value SAME_KEY=src SAME_VAL=$source_value NEED_MARK='' edit_line
}

# Members of team file $1, one row each: "@handle<TAB>emails<TAB>name<TAB>roles" - the
# emails as written, trimmed, ", "-joined; the name from an indented `name: ..`
# line straight under the member line (the readers above never see that line);
# F207: the roles from an indented `role: a, b` line beside it, either order.
team_members() {
  tr -d '\r' < "$1" | awk '
    function flush() { if (h != "") print h "\t" em "\t" nm "\t" rl; h = "" }
    /^[ \t]*[-*][ \t]*@[A-Za-z0-9_.-]+[ \t]*:/ {
      flush()
      line = $0; sub(/^[ \t]*[-*][ \t]*/, "", line)
      h = line; sub(/[ \t]*:.*/, "", h)
      rest = line; sub(/^[^:]*:/, "", rest)
      n = split(rest, e, ","); em = ""; nm = ""; rl = ""
      for (i = 1; i <= n; i++) {
        x = e[i]; gsub(/^[ \t]+|[ \t]+$/, "", x)
        if (x != "") em = (em == "") ? x : em ", " x
      }
      next }
    h != "" && /^[ \t]+name:/ { x = $0; sub(/^[ \t]+name:[ \t]*/, "", x); sub(/[ \t]+$/, "", x); nm = x; next }
    h != "" && /^[ \t]+role:/ {
      x = $0; sub(/^[ \t]+role:[ \t]*/, "", x); n = split(x, e, ","); rl = ""   # the last role: line wins, as name: and the ps1/ops/teams parsers do
      for (i = 1; i <= n; i++) { y = e[i]; gsub(/^[ \t]+|[ \t]+$/, "", y); if (y != "") rl = (rl == "") ? y : rl ", " y }
      next }
    { flush() }
    END { flush() }'
}

# TH <- the argument as an @handle (the @ may be left off), refused unless the
# whole argument is one handle matching $2.
team_handle() {
  TH=$1
  case $TH in @*) ;; *) TH="@$TH" ;; esac
  one_line "$TH" && printf '%s' "$TH" | grep -Eqx -- "$2" || die "not a handle (@name, $3): $1"
}

# F262: 0 when @handle $1 is a team member with the role bench-tester.
is_bench_tester() {
  f=$(team_file) || return 1
  team_members "$f" | H=$1 awk -F'\t' '$1 == ENVIRON["H"] { n = split($4, r, ", "); for (i = 1; i <= n; i++) if (r[i] == "bench-tester") ok = 1 }
    END { exit ok ? 0 : 1 }'
}

# F207: 0 when @handle $1 is a team member with the role live-tester.
is_live_tester() {
  f=$(team_file) || return 1
  team_members "$f" | H=$1 awk -F'\t' '$1 == ENVIRON["H"] { n = split($4, r, ", "); for (i = 1; i <= n; i++) if (r[i] == "live-tester") ok = 1 }
    END { exit ok ? 0 : 1 }'
}

TEAM_USAGE='usage: team add @handle "Name" email[,email...] | team remove @handle | team list | team lead @handle|-'

# add: `- @handle: a@x, b@y` and `  name: Name` under it, appended to the team
# file (created with a `# Team` header when there is none). The new handle is
# a-z 0-9 _ -; one already there, in any case, is refused.
team_add() {
  [ $# -ge 3 ] || die "$TEAM_USAGE"
  team_handle "$1" '@[a-z0-9_-]+' 'lower-case a-z 0-9 _ -'
  one_line "$2" && printf '%s' "$2" | grep -Eqx '[ -~]+' || die "not a name (one line of printable ASCII): $2"
  NAME=$(printf '%s' "$2" | sed 's/^ *//; s/ *$//')
  [ -n "$NAME" ] || die "not a name (empty): $2"
  shift 2
  for a in "$@"; do one_line "$a" || die "not an email (line break in it)"; done
  ems=$(printf '%s\n' "$@" | tr ',' '\n' | sed 's/^ *//; s/ *$//' | grep -v '^$')
  [ -n "$ems" ] || die "no email given - $TEAM_USAGE"
  bad=$(printf '%s\n' "$ems" | grep -Evx '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+' | head -n 1)
  [ -z "$bad" ] || die "not an email: $bad"
  EMS=$(printf '%s\n' "$ems" | join_list)
  f=$(team_file) || f="$MAIN/.skillator/team.md"
  board_lock "$MAIN/TICKETS.md.lock"
  board_was "$f"
  cr=''
  tmp="$f.ticket-meta.$$"
  if [ -f "$f" ]; then
    lh=$(printf '%s' "$TH" | tr 'A-Z' 'a-z')
    team_members "$f" | cut -f1 | tr 'A-Z' 'a-z' | grep -qxF -- "$lh" && die "$TH is already in $f"
    cat "$f" > "$tmp" || { rm -f "$tmp"; die "write failed"; }
    # the file's own line ending (its first line's) is kept; LF or a new file stays LF (A137)
    [ "$(head -n 1 "$f" | tail -c 2 | od -An -tx1 | tr -d ' \n')" = 0d0a ] && cr=$(printf '\r')
    if [ -s "$f" ] && [ "$(tail -c 1 "$f" | od -An -tx1 | tr -d ' \n')" != 0a ]; then printf '%s\n' "$cr" >> "$tmp"; fi
  else
    mkdir -p "${f%/*}" || die "cannot create ${f%/*}"
    printf '# Team\n\n' > "$tmp" || { rm -f "$tmp"; die "write failed"; }
  fi
  printf -- '- %s: %s%s\n  name: %s%s\n' "$TH" "$EMS" "$cr" "$NAME" "$cr" >> "$tmp" || { rm -f "$tmp"; die "write failed"; }
  board_put "$tmp" "$f"
  board_commit "$f" "board: team add $TH"
  board_unlock
  printf -- '- %s: %s\n  name: %s\n' "$TH" "$EMS" "$NAME"
}

# remove: that member's line and its `name:` / `role:` lines go, every other byte stays.
# Open tickets (not [x], not [-]) still naming the handle in [owner:],
# [decide:] or [by:] are listed in a warning; the removal goes ahead.
team_remove() {
  [ $# -eq 1 ] || die "$TEAM_USAGE"
  team_handle "$1" '@[A-Za-z0-9_.-]+' 'letters, digits, _ . -'
  f=$(team_file) || die "no .skillator/team.md - this repo has no people"
  board_lock "$MAIN/TICKETS.md.lock"
  board_was "$f"
  team_members "$f" | cut -f1 | grep -qxF -- "$TH" || die "$TH is not in $f"
  lead_of
  [ "$(lc "$TH")" != "$(lc "$LEAD")" ] || die "$TH is the lead - hand the lead over first (team lead @other), then remove"
  eol=0
  [ "$(tail -c 1 "$f" | od -An -tx1 | tr -d ' \n')" = 0a ] && eol=1
  tmp="$f.ticket-meta.$$"
  # BINMODE=3: Windows gawk would otherwise drop each line's \r on the way in.
  H=$TH EOL=$eol awk -v BINMODE=3 '
    { line = $0; sub(/\r$/, "", line)
      if (line ~ /^[ \t]*[-*][ \t]*@[A-Za-z0-9_.-]+[ \t]*:/) {
        h = line; sub(/^[ \t]*[-*][ \t]*/, "", h); sub(/[ \t]*:.*/, "", h)
        skip = (h == ENVIRON["H"]); if (skip) next
      } else if (skip && line ~ /^[ \t]+(name|role):/) next
      else skip = 0
      if (k++) printf "\n"
      printf "%s", $0 }
    END { if (k && ENVIRON["EOL"] == "1") printf "\n" }' "$f" > "$tmp" || { rm -f "$tmp"; die "write failed"; }
  board_put "$tmp" "$f"
  board_commit "$f" "board: team remove $TH"
  board_unlock
  echo "removed: $TH"
  b="$MAIN/TICKETS.md"
  [ -f "$b" ] || return 0
  ids=$(tr -d '\r' < "$b" | H=$TH awk "$AREA_AWK"'
    match($0, /^[ \t]*- \[.\][ \t]+[A-Z]+[0-9]+[a-z]?/) {
      id = substr($0, RSTART, RLENGTH); sub(/^[ \t]*- \[.\][ \t]+/, "", id)
      mk = substr($0, index($0, "- [") + 3, 1)
      if (mk != " " && mk != "~" && mk != "c" && mk != "v" && mk != "!" && mk != "?" && mk != "%" && mk != "b" && mk != "^") next   # open: [ ] [~] [c] [!] [?] [%] [b] [^] (legacy [v] = [%])
      hit = 0; area($0)   # B52: the tag area only
      for (j = 1; j <= NT; j++) {
        if (TK[j] !~ /^(owner|decide|tester|bench-tester|live-tester|by)$/) continue
        t = substr($0, TS[j], TE[j] - TS[j] + 1); sub(/^\[[^:]*:/, "", t); sub(/\]$/, "", t)
        n = split(t, p, ",")
        for (i = 1; i <= n; i++) { x = p[i]; gsub(/^[ \t]+|[ \t]+$/, "", x); if (x == ENVIRON["H"]) hit = 1 }
      }
      if (hit) print id }' | join_list)
  [ -z "$ids" ] || echo "warning: $TH is still named on open tickets: $ids - reassign them"
}

# list: "@handle: a@x, b@y (Name)" per member, file order, the lead marked
# ` [lead]` and me ` (you)`; no team file = nothing.
team_list() {
  [ $# -eq 0 ] || die "$TEAM_USAGE"
  me_of || :; lead_of
  f=$(team_file) || return 0
  team_members "$f" | ME=$ME LEAD=$LEAD awk -F'\t' '{ s = $1 ":"; if ($2 != "") s = s " " $2; if ($3 != "") s = s " (" $3 ")"
    if ($1 == ENVIRON["LEAD"]) s = s " [lead]"; if ($1 == ENVIRON["ME"]) s = s " (you)"; print s }'
}

# F80: lead @handle sets the one `lead:` line under `# Team` (a member only;
# allowed when there is no lead, or me is the lead - a hand-over); lead - clears
# it (the lead only). Every other byte and the line endings stay.
team_lead() {
  [ $# -eq 1 ] || die "$TEAM_USAGE"
  if [ "$1" = - ]; then TH=-; else team_handle "$1" '@[A-Za-z0-9_.-]+' 'letters, digits, _ . -'; fi
  me_of || :
  tl=$(team_file) || die "no .skillator/team.md - this repo has no people"
  board_lock "$MAIN/TICKETS.md.lock"
  board_was "$tl"
  [ "$TH" = - ] || team_members "$tl" | cut -f1 | grep -qxF -- "$TH" || die "$TH is not in $tl"
  lead_of
  if [ -n "$LEAD" ]; then
    if [ "$TH" = "$LEAD" ]; then board_unlock; echo "no change: $TH is already the lead"; return 0; fi
    [ -n "$ME" ] && [ "$(lc "$ME")" = "$(lc "$LEAD")" ] || die "only the lead $LEAD may hand the lead over or clear it (you: ${ME:-$ME_WHY})"
  elif [ "$TH" = - ]; then
    board_unlock; echo "no change: no lead set"; return 0
  fi
  cr=''
  [ "$(head -n 1 "$tl" | tail -c 2 | od -An -tx1 | tr -d ' \n')" = 0d0a ] && cr=$(printf '\r')
  eol=0
  [ "$(tail -c 1 "$tl" | od -An -tx1 | tr -d ' \n')" = 0a ] && eol=1
  tmp="$tl.ticket-meta.$$"
  if [ "$TH" != - ] && ! tr -d '\r' < "$tl" | grep -Eq '^(lead:|# Team[[:blank:]]*$)'; then
    printf '# Team%s\n%s\nlead: %s%s\n%s\n' "$cr" "$cr" "$TH" "$cr" "$cr" > "$tmp" && cat "$tl" >> "$tmp" || { rm -f "$tmp"; die "write failed"; }
  else
    # every lead: line goes and the first is replaced; none -> in under the # Team heading
    V=$TH CR=$cr EOL=$eol awk -v BINMODE=3 '
      function out(s) { if (k++) printf "\n"; printf "%s", s }
      BEGIN { v = ENVIRON["V"]; nl = (v != "-") ? "lead: " v ENVIRON["CR"] : ""; had = 0 }
      FNR == NR { l = $0; sub(/\r$/, "", l); if (l ~ /^lead:/) had = 1; next }
      { l = $0; sub(/\r$/, "", l)
        if (l ~ /^lead:/) { if (!done && nl != "") out(nl); done = 1; next }
        out($0)
        if (!had && !done && l ~ /^# Team[ \t]*$/) { if (nl != "") out(nl); done = 1 } }
      END { if (k && ENVIRON["EOL"] == "1") printf "\n" }' "$tl" "$tl" > "$tmp" || { rm -f "$tmp"; die "write failed"; }
  fi
  board_put "$tmp" "$tl"
  board_commit "$tl" "board: team lead $TH"
  board_unlock
  if [ "$TH" = - ]; then echo "lead cleared"; else echo "lead: $TH"; fi
}

cmd_team() {
  [ $# -ge 1 ] || die "$TEAM_USAGE"
  sub=$1; shift
  case $sub in
    add) team_add "$@" ;;
    remove) team_remove "$@" ;;
    list) team_list "$@" ;;
    lead) team_lead "$@" ;;
    *) die "$TEAM_USAGE" ;;
  esac
}

selftest() {
  self=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/$(basename -- "$0")
  T=$(mktemp -d 2>/dev/null || mktemp -d -t ticketmeta)
  trap 'rm -rf "$T"' EXIT
  # F80: who "me" is comes from git's user.email - never this machine's global one
  : > "$T/gitconfig"; GIT_CONFIG_GLOBAL="$T/gitconfig"; export GIT_CONFIG_GLOBAL; unset SKILLATOR_ME SKILLATOR_SESSION CLAUDE_CODE_SESSION_ID SKILLATOR_MODE
  # F276: no peer posts unless a check turns them on - never onto this machine's real bus
  # A292: a claim of a check never starts a keepalive for the real session
  SKILLATOR_PEERS=off; SKILLATOR_PEERS_KEEPALIVE=off; export SKILLATOR_PEERS SKILLATOR_PEERS_KEEPALIVE
  # F82: board writes commit; EMAIL is git's last fallback, so user.email (whoami) stays unset
  printf '[user]\n\tname = t\n[safe]\n\tdirectory = *\n' > "$T/gitconfig"; EMAIL=board@selftest.invalid; export EMAIL
  fail=0
  D=$(printf '\342\200\224')
  eq() { [ "$2" = "$3" ] || { echo "FAIL: $1: expected [$3] got [$2]"; fail=1; }; }
  run() { sh "$self" "$@" 2>/dev/null | tr -d '\r' | tr '\n' ' ' | sed 's/ $//'; }
  mkdir -p "$T/hooks"
  # F221: auto start/pending would rank every fixture row P3 default - a node first on PATH
  # skips queue.mjs and runs the rest; only the F217/F221 checks reach the real one
  realnode=$(command -v node 2>/dev/null || :)
  if [ -n "$realnode" ]; then
    mkdir -p "$T/noauto"
    printf '#!/bin/sh\ncase $1 in *queue.mjs) exit 0 ;; esac\nexec "%s" "$@"\n' "$realnode" > "$T/noauto/node"; chmod +x "$T/noauto/node"
    PATH="$T/noauto:$PATH"
  fi
  commit() {
    em=$1; msg=$2; shift 2
    for p in "$@"; do mkdir -p "$(dirname -- "$p")"; echo "$msg" >> "$p"; done
    git add -A && git -c user.name=t -c user.email="$em" -c commit.gpgsign=false \
      -c core.hooksPath="$T/hooks" commit -q -m "$msg" > /dev/null
  }

  # F116: guarded waiting-state recovery, isolated from the real board.
  mkdir -p "$T/f116/.skillator" && cd "$T/f116" && git init -q .
  printf -- '- @asha: asha@x.com\n' > .skillator/team.md
  snap="[>] F91 $D Later [owner: @asha] (testing: owner check) (deferred: after release) (@cc-old:asha:run)"
  printf -- '- %s\n' "$snap" > TICKETS.md
  eq "F116 pending preserves claim" "$(SKILLATOR_ME=@asha run status F91 pending "$snap")" "- [ ] F91 $D Later [owner: @asha] (testing: owner check) (@cc-old:asha:run)"

  snap="[!] F92 $D Wait (user note) (blocked: F3) (deferred: old) Plan: S12"
  printf -- '- %s\n' "$snap" > TICKETS.md
  eq "F116 clears all reserved waits" "$(run status F92 pending "$snap")" "- [ ] F92 $D Wait (user note) Plan: S12"
  snap="[ ] F92 $D Wait (outer (blocked: nested))  "
  printf -- '- %s\n' "$snap" > TICKETS.md
  eq "F116 guarded reason and nested prose" "$(run status F92 blocked "$snap" 'new reason')" "- [!] F92 $D Wait (outer (blocked: nested)) (blocked: new reason)  "
  cp TICKETS.md "$T/f116-before"
  sh "$self" status F92 pending "$snap" > /dev/null 2>&1 && { echo "FAIL: F116 stale snapshot accepted"; fail=1; }
  cmp -s TICKETS.md "$T/f116-before" || { echo "FAIL: F116 refusal changed bytes"; fail=1; }
  snap="[!] F92 $D Wait (outer (blocked: nested)) (blocked: new reason)  "
  run status F92 blocked "$snap" 'new reason' > /dev/null
  cmp -s TICKETS.md "$T/f116-before" || { echo "FAIL: F116 noop changed bytes"; fail=1; }

  # F217: unblock and un-defer run queue-jarvis `auto pending <ID>` (a stub node on PATH)
  # and pass its lines through after the row; fail moves never call it; no queue.mjs: unchanged.
  mkdir -p "$T/f217" "$T/f217q" && cd "$T/f217" && git init -q .
  printf '#!/bin/sh\necho "$*" >> "%s/calls"\necho "ASK $4 P4 -> P1 rule 1"\n' "$T/f217" > "$T/f217q/node"; chmod +x "$T/f217q/node"
  printf -- "- [!] F1 %s One [priority: P4] (blocked: F9)\n- [>] F2 %s Two (deferred: q4)\n- [c] F3 %s Three [priority: P4]\n- [%%] F4 %s Four [priority: P4]\n- [!] F5 %s Five\n" "$D" "$D" "$D" "$D" "$D" > TICKETS.md
  eq "F217 unblock passes ASK through" "$(PATH="$T/f217q:$PATH"; run unblock F1)" "- [ ] F1 $D One [priority: P4] ASK F1 P4 -> P1 rule 1"
  eq "F217 un-defer passes ASK through" "$(PATH="$T/f217q:$PATH"; run status F2 pending "[>] F2 $D Two (deferred: q4)")" "- [ ] F2 $D Two ASK F2 P4 -> P1 rule 1"
  (PATH="$T/f217q:$PATH"; run verify F3 fail red; run tested F4 fail) > /dev/null
  eq "F217 auto runs on unblock and un-defer only" "$(tr '\n' ' ' < calls | sed 's/ $//' | sed 's#[^ ]*queue\.mjs#queue.mjs#g')" "queue.mjs auto pending F1 queue.mjs auto pending F2"
  mkdir -p "$T/f217-solo"; cp "$self" "$T/f217-solo/ticket-meta.sh"
  eq "F217 no queue.mjs: the row alone" "$(PATH="$T/f217q:$PATH"; sh "$T/f217-solo/ticket-meta.sh" unblock F5 2>/dev/null | tr -d '\r')" "- [ ] F5 $D Five"
  # F221: start runs queue-jarvis `auto start <ID>` after the move (stub node, then the real one)
  : > calls; printf -- "- [ ] F6 %s Six\n" "$D" >> TICKETS.md
  eq "F221 start passes auto lines through" "$(PATH="$T/f217q:$PATH"; run start F6)" "- [~] F6 $D Six ASK F6 P4 -> P1 rule 1"
  eq "F221 start runs auto start" "$(sed 's#[^ ]*queue\.mjs#queue.mjs#' calls)" "queue.mjs auto start F6"
  if [ -n "$realnode" ]; then
    mkdir -p "$T/f221" && cd "$T/f221" && git init -q .
    printf -- "- [ ] F1 %s Loose [app: a]\n- [ ] F2 %s Hand [app: a] [priority: P4]\n- [ ] F3 %s Ruled [app: b]\n" "$D" "$D" "$D" > TICKETS.md
    rn=$(dirname -- "$realnode")
    eq "F221 start, unranked: P3 default" "$(PATH="$rn:$PATH"; run start F1)" "- [~] F1 $D Loose [app: a] PRIORITY F1 unranked -> P3 rule default"
    grep -q "F1 $D Loose \[app: a\] \[priority: P3\] \[priority-rule: default\]" TICKETS.md || { echo "FAIL: F221 default not written"; fail=1; }
    eq "F221 start, hand-set: untouched" "$(PATH="$rn:$PATH"; run start F2)" "- [~] F2 $D Hand [app: a] [priority: P4]"
    mkdir -p .skillator && printf -- '- P2: app=b\n' > .skillator/priority-rules.md
    eq "F221 start, a rule matches: the rule" "$(PATH="$rn:$PATH"; run start F3)" "- [~] F3 $D Ruled [app: b] PRIORITY F3 unranked -> P2 rule 1"
  fi
  cd "$T"

  # --- monorepo fixture: three app roots, a package.json workspace, a pnpm one
  M="$T/mono"
  mkdir -p "$M" && cd "$M" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  mkdir -p apps/web apps/api packages/ui tools/cli libs/core .skillator src
  printf '{\n  "name": "mono",\n  "workspaces": ["apps/*", "packages/*", "tools/cli"]\n}\n' > package.json
  printf "packages:\n  - 'libs/*'\n  - '!libs/skip'\n" > pnpm-workspace.yaml
  printf '# Team\n\n- @vidul: vidul@ikran.in, V2@X.com\n- @asha: asha@x.com\n' > .skillator/team.md
  printf '# TICKETS\n\n## Bugs\n\n- [ ] B2 %s Button misaligned (@cc-aaaaaa)\n\n## Features\n\n- [~] F1 %s Dark mode (@cc-bbbbbb)\n- [ ] F12 %s Bulk delete\n- [ ] F3 %s Hand tagged [app: web] (@cc-cccccc)\n' \
    "$D" "$D" "$D" "$D" > TICKETS.md
  for d in apps/web apps/api packages/ui tools/cli libs/core src; do echo x > "$d/f.txt"; done
  commit vidul@ikran.in "init" README.md
  commit vidul@ikran.in "F1: dark mode in web" apps/web/index.js
  commit asha@x.com "F12: bulk delete in api" apps/api/server.js
  commit ghost@x.com "B2 fix button" packages/ui/button.js
  commit v2@x.com "fix F1 theme tokens" packages/ui/theme.js
  commit asha@x.com "F12a: core helper" libs/core/h.js
  cp TICKETS.md "$T/before.md"

  eq apps "$(run apps)" "api cli core ui web"
  eq app-of "$(run app-of apps/web/index.js ./packages/ui/x.js README.md "$(git rev-parse --show-toplevel)/libs/core/h.js" apps/web)" "web ui core"
  eq "by F1" "$(run by F1)" "@vidul"
  eq "by F12 (not F12a)" "$(run by F12)" "@asha"
  eq "by B2 unknown email" "$(run by B2)" "ghost@x.com"
  eq "apps-of F1" "$(run apps-of F1)" "ui web"
  eq "apps-of F12" "$(run apps-of F12)" "api"
  eq "apps-of F3 none" "$(run apps-of F3)" ""

  # F136: explicit app assignment
  eq "assign-app explicit" "$(run assign-app F12 web, api)" "- [ ] F12 $D Bulk delete [app: web, api]"
  out=$(run assign-app F12 web, api)
  printf '%s' "$out" | grep -q 'no change' || { echo "FAIL: same assign-app did not say no change: $out"; fail=1; }
  cp TICKETS.md "$T/before.md"

  sh "$self" assign F1 @nobody > /dev/null 2>&1 && { echo "FAIL: assign accepted an unknown handle"; fail=1; }
  cmp -s TICKETS.md "$T/before.md" || { echo "FAIL: refused assign changed the board"; fail=1; }
  eq "assign F12" "$(run assign F12 @asha)" "- [ ] F12 $D Bulk delete [app: web, api] [owner: @asha]"
  eq "F82: board write committed" "$(git log -1 --format=%s)" "board: assign F12"
  eq "F82: board left clean" "$(git status --porcelain -- TICKETS.md)" ""
  # F216 Q2: an assignment keeps the box - a [~] ticket stays [~], no "was in progress" warning
  eq "assign F1" "$(run assign F1 asha)" "- [~] F1 $D Dark mode [owner: @asha] (@cc-bbbbbb)"
  git config user.email asha@x.com   # F80: only the owner (or the lead) reassigns
  eq "reassign F1" "$(run assign F1 @vidul)" "- [~] F1 $D Dark mode [owner: @vidul] (@cc-bbbbbb)"
  eq "tag F1" "$(run tag F1)" "- [~] F1 $D Dark mode [app: ui, web] [owner: @vidul] [by: @vidul] (@cc-bbbbbb)"
  eq "tag B2" "$(run tag B2)" "- [ ] B2 $D Button misaligned [app: ui] [by: ghost@x.com] (@cc-aaaaaa)"
  eq "tag F3 keeps hand app" "$(run tag F3)" "- [ ] F3 $D Hand tagged [app: web] (@cc-cccccc)"
  sh "$self" tag F9 > /dev/null 2>&1 && { echo "FAIL: tag accepted a missing ticket"; fail=1; }
  printf '# TICKETS\n\n## Bugs\n\n- [ ] B2 %s Button misaligned [app: ui] [by: ghost@x.com] (@cc-aaaaaa)\n\n## Features\n\n- [~] F1 %s Dark mode [app: ui, web] [owner: @vidul] [by: @vidul] (@cc-bbbbbb)\n- [ ] F12 %s Bulk delete [app: web, api] [owner: @asha]\n- [ ] F3 %s Hand tagged [app: web] (@cc-cccccc)\n' \
    "$D" "$D" "$D" "$D" > "$T/want.md"
  cmp -s TICKETS.md "$T/want.md" || { echo "FAIL: board bytes differ beyond the edited tags"; diff "$T/want.md" TICKETS.md; fail=1; }

  # --- edge fixture (review of F43): object-shaped workspaces, hand-written
  # tags, loose line shapes, Plan pointers, the board lock, hostile arguments
  E="$T/edge"
  mkdir -p "$E" && cd "$E" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  mkdir -p apps/web tools/cli tools/other .skillator
  for d in apps/web tools/cli tools/other; do echo x > "$d/f.txt"; done
  printf '{\n  "name": "edge",\n  "workspaces": {\n    "nohoist": ["tools/*"],\n    "packages": ["apps/*", "tools/cli"]\n  }\n}\n' > package.json
  printf -- '- @vidul: vidul@ikran.in\n- @asha: asha@x.com\n' > .skillator/team.md
  printf -- '# TICKETS\n\n- [ ] F4 %s Hand owner [owner:@vidul] (@cc-111111)\n- [ ]  F7%s Spacing\n- [ ] F8 - Hyphen\n  - [ ] F8a %s Sub part\n- [x] F5 %s Shipped Plan: S3 (@cc-222222)\n- [x] F6 %s Done right, RED/GREEN 3/3 (@cc-333333)\n' \
    "$D" "$D" "$D" "$D" "$D" > TICKETS.md
  commit vidul@ikran.in "init" README.md
  commit vidul@ikran.in "F5: web" apps/web/a.js
  commit vidul@ikran.in "F6: web" apps/web/b.js
  # 10: an object "workspaces" takes its "packages", never "nohoist"
  eq "object workspaces" "$(run apps)" "cli web"
  # 1: a board lock held by someone else is waited on, then refused; never broken
  printf '99999 ps1\n' > TICKETS.md.lock
  cp TICKETS.md "$T/edge0.md"
  TICKET_META_LOCK_WAIT=1 sh "$self" assign F4 @vidul > /dev/null 2> "$T/err" && { echo "FAIL: wrote through a held board lock"; fail=1; }
  grep -q 'locked' "$T/err" || { echo "FAIL: lock refusal does not say locked: $(cat "$T/err")"; fail=1; }
  cmp -s TICKETS.md "$T/edge0.md" || { echo "FAIL: board changed under a held lock"; fail=1; }
  eq "foreign lock kept" "$(cat TICKETS.md.lock)" "99999 ps1"
  rm -f TICKETS.md.lock
  # 2: a line break in an argument is refused whole, never half-used
  sh "$self" assign F4 "$(printf '@vidul\n@evil')" > /dev/null 2>&1 && { echo "FAIL: assign took a multi-line handle"; fail=1; }
  sh "$self" by "$(printf 'F5\nzz')" > /dev/null 2>&1 && { echo "FAIL: by took a multi-line id"; fail=1; }
  sh "$self" assign "$(printf 'F4\nF5')" @vidul > /dev/null 2>&1 && { echo "FAIL: assign took a multi-line id"; fail=1; }
  sh "$self" by "F5$NL" > /dev/null 2>&1 && { echo "FAIL: by took an id ending in a line break"; fail=1; }
  sh "$self" assign F4 "@vidul$NL" > /dev/null 2>&1 && { echo "FAIL: assign took a handle ending in a line break"; fail=1; }
  cmp -s TICKETS.md "$T/edge0.md" || { echo "FAIL: a refused argument changed the board"; fail=1; }
  # 3: a hand-written [owner:@x] is replaced, not duplicated (by its owner, F80)
  git config user.email vidul@ikran.in
  eq "hand tag replaced" "$(run assign F4 @asha)" "- [ ] F4 $D Hand owner [owner: @asha] (@cc-111111)"
  [ ! -e TICKETS.md.lock ] || { echo "FAIL: our board lock was left behind"; fail=1; }
  # 9: loose spacing, a hyphen, a sub-part, a lower-case id
  eq "loose line" "$(run assign f7 @vidul)" "- [ ]  F7$D Spacing [owner: @vidul]"
  eq "hyphen line" "$(run assign F8 @vidul)" "- [ ] F8 - Hyphen [owner: @vidul]"
  eq "sub-part line" "$(run assign F8a @vidul)" "  - [ ] F8a $D Sub part [owner: @vidul]"
  # 5: tags go before a bare Plan pointer, so check-tickets still catches it
  eq "tag before Plan" "$(run tag F5)" "- [x] F5 $D Shipped [app: web] [by: @vidul] Plan: S3 (@cc-222222)"
  eq "tag F6" "$(run tag F6)" "- [x] F6 $D Done right, RED/GREEN 3/3 [app: web] [by: @vidul] (@cc-333333)"
  ct="$(dirname -- "$self")/../../../practice/scripts/check-tickets.sh"
  if [ -f "$ct" ]; then
    sh "$ct" "$E/TICKETS.md" > /dev/null 2>&1 && { echo "FAIL: check-tickets passed a tagged bare Plan line"; fail=1; }
    grep -v ' F5 ' TICKETS.md > "$T/noplan.md"
    sh "$ct" "$T/noplan.md" > /dev/null 2>&1 || { echo "FAIL: check-tickets failed a tagged board: $(sh "$ct" "$T/noplan.md" 2>&1)"; fail=1; }
  else
    echo "skip: check-tickets.sh not beside this install" >&2
  fi
  # 8: tag reads history once - one git log, no per-commit diff-tree
  mkdir -p "$T/shim"
  realgit=$(command -v git)
  printf '#!/bin/sh\necho "$*" >> "%s"\nexec "%s" "$@"\n' "$T/gitcalls" "$realgit" > "$T/shim/git"
  chmod +x "$T/shim/git"
  : > "$T/gitcalls"
  PATH="$T/shim:$PATH" sh "$self" tag F6 > /dev/null 2>&1
  eq "git log calls in tag" "$(grep -cE '(^| )log( |$)' "$T/gitcalls")" "1"
  eq "diff-tree calls in tag" "$(grep -c 'diff-tree' "$T/gitcalls")" "0"
  # 7: outside any repo every subcommand stops, it never scans /apps
  mkdir -p "$T/nogit" && cd "$T/nogit"
  GIT_CEILING_DIRECTORIES=$T sh "$self" apps > "$T/out" 2> "$T/err" && { echo "FAIL: apps ran outside a git repo: $(cat "$T/out")"; fail=1; }
  grep -q 'not inside a git repo' "$T/err" || { echo "FAIL: no 'not inside a git repo' outside one: $(cat "$T/err")"; fail=1; }
  # 4: a repo with no commits answers empty, exit 0
  mkdir -p "$T/empty" && cd "$T/empty" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  mkdir -p .skillator && printf -- '- @vidul: vidul@ikran.in\n' > .skillator/team.md
  printf -- '- [ ] F1 %s New\n' "$D" > TICKETS.md
  sh "$self" by F1 > "$T/out" 2>&1 || { echo "FAIL: by failed in a repo with no commits: $(cat "$T/out")"; fail=1; }
  eq "empty repo tag" "$(run tag F1)" "- [ ] F1 $D New"

  # --- F45: assigning; a decision assignment is the [?] state. F216: decide only from [ ] / [~]
  # (on [?] it changes the decider); Q2: assign keeps the box, only [-] reopens to [ ] (O6)
  A="$T/f45"
  mkdir -p "$A/.skillator" && cd "$A" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '- @vidul: vidul@ikran.in\n- @asha: asha@x.com\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [?] F20 %s Done thing [decide: @asha] (@cc-1)\n' "$D"
    printf -- '- [>] F21 %s Later thing (deferred: q4) (@cc-2)\n' "$D"
    printf -- '- [ ] F22 %s Open thing\n' "$D"
    printf -- '- [-] F23 %s Dropped thing\n' "$D"
    printf -- '- [?] F24 %s Waiting [decide: @asha]\n' "$D"
    printf -- '- [ ] F25 %s Both [app: web] [by: @vidul]\n' "$D"
    printf -- '- [x] F26 %s Shipped (@cc-3)\n' "$D"
    printf -- '- [-] F27 %s Kept [owner: @asha]\n' "$D"
    printf -- '- [ ] F28 %s Decided before [decide: @asha]\n' "$D"
    printf -- '- [?] F29 %s Owner waiting [owner: @vidul]\n' "$D"
    printf -- '- [~] F31 %s Working (@cc-bbbbbb)\n' "$D"
    printf -- '- [~] F32 %s Busy (a note) (@cc-cccccc)\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  sh "$self" decide F26 @asha > "$T/out" 2>&1 && { echo "FAIL: F216: decide took a closed [x] ticket"; fail=1; }
  grep -qF 'F26 is [x] done - decide is allowed from: [ ] pending, [~] in progress, [?] decide' "$T/out" || { echo "FAIL: F216: decide from [x]: $(cat "$T/out")"; fail=1; }
  sh "$self" decide F21 asha > "$T/out" 2>&1 && { echo "FAIL: F216: decide took a deferred [>] ticket"; fail=1; }
  grep -qF 'F21 is [>] deferred - decide is allowed from: [ ] pending, [~] in progress, [?] decide' "$T/out" || { echo "FAIL: F216: decide from [>]: $(cat "$T/out")"; fail=1; }
  eq "decide from [ ]" "$(run decide F22 @vidul)" "- [?] F22 $D Open thing [decide: @vidul]"
  eq "assign from [?] keeps [?]" "$(run assign F20 @vidul)" "- [?] F20 $D Done thing [decide: @asha] [owner: @vidul] (@cc-1)"
  eq "assign from [-]" "$(run assign F23 @vidul)" "- [ ] F23 $D Dropped thing [owner: @vidul]"
  # O6: a done [x] is not reopened by assign (a failure after done is a new ticket with [src: F26])
  sh "$self" assign F26 @asha > "$T/out" 2>&1 && { echo "FAIL: O6: assign reopened a done [x] ticket"; fail=1; }
  grep -qF 'F26 is [x] done - assign is allowed from: [ ] pending, [~] in progress, [c] coded, [%] dev testing, [b] bench testing, [^] live testing, [!] blocked, [?] decide, [>] deferred, [-] cancelled' "$T/out" || { echo "FAIL: O6: assign from [x]: $(cat "$T/out")"; fail=1; }
  eq "decided" "$(run decided F24)" "- [ ] F24 $D Waiting"
  # the same handle with the box not yet the target still moves the box (by its owner, F80 review)
  eq "same owner from [-]" "$(SKILLATOR_ME=@asha sh "$self" assign F27 @asha 2>&1)" "- [ ] F27 $D Kept [owner: @asha]"
  eq "same decider from [ ]" "$(run decide F28 @asha)" "- [?] F28 $D Decided before [decide: @asha]"
  # Q2: on [?] the box is already where assign keeps it - the same owner is no change
  eq "same owner on [?]" "$(SKILLATOR_ME=@vidul sh "$self" assign F29 @vidul 2>&1 | tr -d '\r' | tr '\n' ' ' | sed 's/ $//')" "- [?] F29 $D Owner waiting [owner: @vidul] no change: F29 already has [owner: @vidul]"
  cp TICKETS.md "$T/f45a.md"
  sh "$self" decided F23 > /dev/null 2>&1 && { echo "FAIL: decided flipped a ticket that is not [?]"; fail=1; }
  sh "$self" decided "$(printf 'F22\nF23')" > /dev/null 2>&1 && { echo "FAIL: decided took a multi-line id"; fail=1; }
  sh "$self" decide F23 "@asha$NL" > /dev/null 2>&1 && { echo "FAIL: decide took a handle ending in a line break"; fail=1; }
  sh "$self" decide F23 @nobody > /dev/null 2>&1 && { echo "FAIL: decide took an unknown handle"; fail=1; }
  cmp -s TICKETS.md "$T/f45a.md" || { echo "FAIL: a refused decide/decided changed the board"; fail=1; }
  # same handle, same kind, box already the target: nothing changes - and it says so
  sh "$self" assign F27 @asha > "$T/out" 2>&1 || { echo "FAIL: same-handle assign failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change' "$T/out" || { echo "FAIL: same-handle assign did not say no change: $(cat "$T/out")"; fail=1; }
  sh "$self" decide F28 @asha > "$T/out" 2>&1 || { echo "FAIL: same-handle decide failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change' "$T/out" || { echo "FAIL: same-handle decide did not say no change: $(cat "$T/out")"; fail=1; }
  cmp -s TICKETS.md "$T/f45a.md" || { echo "FAIL: a same-handle assignment changed the board"; fail=1; }
  # tag order: app, decide, owner, by
  eq "decide between tags" "$(run decide F25 @asha)" "- [?] F25 $D Both [app: web] [decide: @asha] [by: @vidul]"
  eq "owner after decide" "$(run assign F25 @vidul)" "- [?] F25 $D Both [app: web] [decide: @asha] [owner: @vidul] [by: @vidul]"
  # Q2: assign on [~] keeps [~] and the session tag, and warns nobody - the ticket did not move
  sh "$self" assign F31 @asha > "$T/out" 2>&1 || { echo "FAIL: assign of a [~] ticket failed: $(cat "$T/out")"; fail=1; }
  eq "assign on [~] keeps [~]" "$(tr -d '\r' < "$T/out")" "- [~] F31 $D Working [owner: @asha] (@cc-bbbbbb)"
  # leaving [~] keeps that session's tag and says whose it was; other (..) stay. F216: decide from [~] records it
  sh "$self" decide F32 @vidul > "$T/out" 2>&1 || { echo "FAIL: decide of a [~] ticket failed: $(cat "$T/out")"; fail=1; }
  eq "decide from [~]" "$(head -n 1 "$T/out" | tr -d '\r')" "- [?] F32 $D Busy [decide: @vidul] [decide-from: ~] (a note) (@cc-cccccc)"
  grep -q 'F32 was in progress under @cc-cccccc' "$T/out" || { echo "FAIL: no warning naming the [~] session: $(cat "$T/out")"; fail=1; }
  # A143: the session tag and the owner are different facts - both stay on the board
  grep -q "^- \[~\] F31 $D Working \[owner: @asha\] (@cc-bbbbbb)\$" TICKETS.md || { echo "FAIL: assign dropped the [~] session tag"; fail=1; }
  grep -q 'no longer the owner' "$T/out" && { echo "FAIL: warning still says the session lost the ticket: $(cat "$T/out")"; fail=1; }
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [?] F20 %s Done thing [decide: @asha] [owner: @vidul] (@cc-1)\n' "$D"
    printf -- '- [>] F21 %s Later thing (deferred: q4) (@cc-2)\n' "$D"
    printf -- '- [?] F22 %s Open thing [decide: @vidul]\n' "$D"
    printf -- '- [ ] F23 %s Dropped thing [owner: @vidul]\n' "$D"
    printf -- '- [ ] F24 %s Waiting\n' "$D"
    printf -- '- [?] F25 %s Both [app: web] [decide: @asha] [owner: @vidul] [by: @vidul]\n' "$D"
    printf -- '- [x] F26 %s Shipped (@cc-3)\n' "$D"
    printf -- '- [ ] F27 %s Kept [owner: @asha]\n' "$D"
    printf -- '- [?] F28 %s Decided before [decide: @asha]\n' "$D"
    printf -- '- [?] F29 %s Owner waiting [owner: @vidul]\n' "$D"
    printf -- '- [~] F31 %s Working [owner: @asha] (@cc-bbbbbb)\n' "$D"
    printf -- '- [?] F32 %s Busy [decide: @vidul] [decide-from: ~] (a note) (@cc-cccccc)\n' "$D"
  } > "$T/want45.md"
  cmp -s TICKETS.md "$T/want45.md" || { echo "FAIL: F45 board bytes"; diff "$T/want45.md" TICKETS.md; fail=1; }

  # --- F62: [%] dev testing - waiting on a test; pass -> [x], fail -> [~]. F218: testing replaces the
  # note on [%] (a legacy [v] row moves as [%]); [~] and [ ] are refused
  P="$T/f62"
  mkdir -p "$P" && cd "$P" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [v] F40 %s Built (@cc-dddddd)\n' "$D"
    printf -- '- [v] F41 %s Plain\n' "$D"
    printf -- '- [%%] F42 %s Under test (testing: old check)\n' "$D"
    printf -- '- [%%] F43 %s Passing (testing: unit run)\n' "$D"
    printf -- '- [%%] F44 %s Failing (testing: live check)\n' "$D"
    printf -- '- [ ] F46 %s Not testing\n' "$D"
    printf -- '- [~] F47 %s Busy (@cc-dddddd)\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  sh "$self" testing F40 owner live check in Antigravity > "$T/out" 2>&1 || { echo "FAIL: testing a legacy [v] ticket failed: $(cat "$T/out")"; fail=1; }
  eq "F218: testing from legacy [v], session tag kept" "$(head -n 1 "$T/out" | tr -d '\r')" "- [%] F40 $D Built (testing: owner live check in Antigravity) (@cc-dddddd)"
  grep -q 'was in progress' "$T/out" && { echo "FAIL: testing warned like a reassignment: $(cat "$T/out")"; fail=1; }
  eq "F218: testing from legacy [v]" "$(run testing F41 'unit tests')" "- [%] F41 $D Plain (testing: unit tests)"
  eq "testing replaces the note" "$(run testing F42 '  new check ')" "- [%] F42 $D Under test (testing: new check)"
  sh "$self" testing F42 new check > "$T/out" 2>&1 || { echo "FAIL: same testing failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change' "$T/out" || { echo "FAIL: same testing did not say no change: $(cat "$T/out")"; fail=1; }
  eq "tested pass, any case" "$(run tested F43 PaSs --no-live system-test)" "- [x] F43 $D Passing (testing: unit run) (no live test: planned for system test)"
  eq "tested fail, any case" "$(run tested F44 fAiL)" "- [~] F44 $D Failing (testing: live check)"
  cp TICKETS.md "$T/f62a.md"
  sh "$self" tested F46 pass > /dev/null 2>&1 && { echo "FAIL: tested flipped a ticket outside Testing and Verified"; fail=1; }
  sh "$self" tested F42 maybe > /dev/null 2>&1 && { echo "FAIL: tested took an unknown verdict"; fail=1; }
  sh "$self" tested F42 > /dev/null 2>&1 && { echo "FAIL: tested took no verdict"; fail=1; }
  sh "$self" testing F46 > /dev/null 2>&1 && { echo "FAIL: testing took no test"; fail=1; }
  sh "$self" testing F46 '  ' > /dev/null 2>&1 && { echo "FAIL: testing took a blank test"; fail=1; }
  sh "$self" testing F46 'run (it)' > /dev/null 2>&1 && { echo "FAIL: testing took a test with parentheses"; fail=1; }
  sh "$self" testing F46 "a${NL}b" > /dev/null 2>&1 && { echo "FAIL: testing took a test with a line break"; fail=1; }
  sh "$self" testing F47 unit tests > "$T/out" 2>&1 && { echo "FAIL: F216: testing took a [~] ticket"; fail=1; }
  grep -qF 'F47 is [~] in progress - testing is allowed from: [%] dev testing' "$T/out" || { echo "FAIL: F216: testing from [~]: $(cat "$T/out")"; fail=1; }
  sh "$self" testing F46 unit tests > "$T/out" 2>&1 && { echo "FAIL: F216: testing took a [ ] ticket"; fail=1; }
  grep -qF 'F46 is [ ] pending - testing is allowed from: [%] dev testing' "$T/out" || { echo "FAIL: F216: testing from [ ]: $(cat "$T/out")"; fail=1; }
  cmp -s TICKETS.md "$T/f62a.md" || { echo "FAIL: a refused testing/tested changed the board"; fail=1; }
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [%%] F40 %s Built (testing: owner live check in Antigravity) (@cc-dddddd)\n' "$D"
    printf -- '- [%%] F41 %s Plain (testing: unit tests)\n' "$D"
    printf -- '- [%%] F42 %s Under test (testing: new check)\n' "$D"
    printf -- '- [x] F43 %s Passing (testing: unit run) (no live test: planned for system test)\n' "$D"
    printf -- '- [~] F44 %s Failing (testing: live check)\n' "$D"
    printf -- '- [ ] F46 %s Not testing\n' "$D"
    printf -- '- [~] F47 %s Busy (@cc-dddddd)\n' "$D"
  } > "$T/want62.md"
  cmp -s TICKETS.md "$T/want62.md" || { echo "FAIL: F62 board bytes"; diff "$T/want62.md" TICKETS.md; fail=1; }

  # --- F207: [^] live testing - promoted from [%] or [v] to a designated live tester ([live-tester:]),
  # ruled by tested; a dev-team close from [%] / [v] must say why there was no live test
  L="$T/f207"
  mkdir -p "$L/.skillator" "$L/src" && cd "$L" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '- @vidul: vidul@ikran.in\n  name: Vidul\n  role: live-tester\n- @asha: asha@x.com\n  role: lead, live-tester\n  name: Asha Rao\n- @neo: neo@x.com\n  name: Neo\n- @ldev: ldev@x.com\n  role: live-tester\n  role: dev\n- @dlive: dlive@x.com\n  role: dev\n  role: live-tester\n- @ben: ben@x.com\n  role: bench-tester\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [%%] F200 %s Promote (testing: unit run) (@cc-hhhhhh)\n' "$D"
    printf -- '- [%%] F201 %s Sys (testing: unit run) (@cc-iiiiii)\n' "$D"
    printf -- '- [%%] F202 %s Nope [tester: @vidul] [live-tester: @asha] (testing: unit run)\n' "$D"
    printf -- '- [^] F203 %s Live fails [live-tester: @asha] (testing: unit run)\n' "$D"
    printf -- '- [ ] F204 %s Not built\n' "$D"
    printf -- '- [^] F205 %s In live [live-tester: @asha]\n' "$D"
    printf -- '- [%%] F206 %s Reopened (testing: unit run) (no live test: not possible)\n' "$D"
    printf -- '- [v] F207 %s Checked (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [ ] F208 %s Reopened later (no live test: not possible)\n' "$D"
    printf -- '- [v] F209 %s Verified close (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [%%] F210 %s Verified fails [verified: PASS 2026-01-01] (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [%%] F211 %s Done sys (testing: unit run)\n' "$D"
    printf -- '- [%%] F212 %s Done nope (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [^] F213 %s Done live [live-tester: @vidul]\n' "$D"
    printf -- '- [b] F214 %s Two roles (testing: unit run)\n' "$D"
    printf -- '- [x] F215 %s Closed [live-tester: @vidul]\n' "$D"
    printf -- '- [%%] F216 %s Tested nolive [verified: PASS 2026-01-01] (testing: unit run) (verified PASS 2026-01-01: ok)\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  commit vidul@ikran.in "F208: work" src/a.txt
  cp TICKETS.md "$T/f207a.md"
  sh "$self" live F206 @nobody > /dev/null 2>&1 && { echo "FAIL: F207: live took an unknown handle"; fail=1; }
  sh "$self" live F206 @neo > "$T/out" 2>&1 && { echo "FAIL: F207: live took a member who is not a live tester"; fail=1; }
  grep -qF 'note: @neo is not a live tester - add "  role: live-tester" under @neo in .skillator/team.md' "$T/out" || { echo "FAIL: F207: live refusal for a non-live-tester: $(cat "$T/out")"; fail=1; }
  sh "$self" live F204 @asha > /dev/null 2>&1 && { echo "FAIL: F207: live took a [ ] ticket"; fail=1; }
  sh "$self" live F200 > /dev/null 2>&1 && { echo "FAIL: F207: live took no handle"; fail=1; }
  sh "$self" tested F204 pass > /dev/null 2>&1 && { echo "FAIL: F207: tested flipped a [ ] ticket"; fail=1; }
  sh "$self" tested F201 pass > "$T/out" 2>&1 && { echo "FAIL: F207: a plain pass closed a [%] ticket with no reason"; fail=1; }
  grep -qF 'tested F201 pass --no-live system-test|not-possible' "$T/out" || { echo "FAIL: F207: the plain-pass refusal does not name the reasons: $(cat "$T/out")"; fail=1; }
  sh "$self" tested F209 pass > /dev/null 2>&1 && { echo "FAIL: F207: a plain pass closed a [v] ticket with no reason"; fail=1; }
  sh "$self" tested F205 pass --no-live not-possible > /dev/null 2>&1 && { echo "FAIL: F207: --no-live accepted on a [^] ticket"; fail=1; }
  sh "$self" tested F201 fail --no-live system-test > /dev/null 2>&1 && { echo "FAIL: F207: --no-live accepted with fail"; fail=1; }
  sh "$self" tested F201 pass --no-live later > /dev/null 2>&1 && { echo "FAIL: F207: --no-live took an unknown reason"; fail=1; }
  sh "$self" tested F201 pass --nolive system-test > /dev/null 2>&1 && { echo "FAIL: F207: tested took an unknown flag"; fail=1; }
  sh "$self" tested F201 pass --no-live > /dev/null 2>&1 && { echo "FAIL: F207: --no-live took no reason"; fail=1; }
  sh "$self" verify F205 pass looks fine > /dev/null 2>&1 && { echo "FAIL: F207: verify ruled on a [^] ticket"; fail=1; }
  # A255: done closes a [%] / [v] ticket only with the no-live reason, like tested pass
  sh "$self" done F211 > "$T/out" 2>&1 && { echo "FAIL: A255: done closed a [%] ticket with no reason"; fail=1; }
  grep -qF 'done F211 --no-live system-test|not-possible' "$T/out" || { echo "FAIL: A255: the done refusal does not name the reasons: $(cat "$T/out")"; fail=1; }
  sh "$self" done F212 shipped > /dev/null 2>&1 && { echo "FAIL: A255: done closed a [%] ticket with evidence but no reason"; fail=1; }
  sh "$self" done F204 > "$T/out" 2>&1 && { echo "FAIL: F216: done closed a [ ] ticket"; fail=1; }
  grep -qF 'F204 is [ ] pending - done is allowed from: [^] live testing, [x] done' "$T/out" || { echo "FAIL: F216: done from [ ]: $(cat "$T/out")"; fail=1; }
  sh "$self" done F213 --no-live system-test > /dev/null 2>&1 && { echo "FAIL: A255: done --no-live accepted on a [^] ticket"; fail=1; }
  sh "$self" done F211 --no-live later > /dev/null 2>&1 && { echo "FAIL: A255: done --no-live took an unknown reason"; fail=1; }
  sh "$self" done F211 --no-live > /dev/null 2>&1 && { echo "FAIL: A255: done --no-live took no reason"; fail=1; }
  sh "$self" done F204 --no-live system-test > /dev/null 2>&1 && { echo "FAIL: A255: done --no-live accepted on a [ ] ticket"; fail=1; }
  sh "$self" done F215 --no-live not-possible > /dev/null 2>&1 && { echo "FAIL: A255: done --no-live accepted on a [x] ticket"; fail=1; }
  # A255: two role: lines - the last wins
  sh "$self" live F214 @ldev > "$T/out" 2>&1 && { echo "FAIL: A255: live took a member whose last role: line is dev"; fail=1; }
  grep -qF 'note: @ldev is not a live tester' "$T/out" || { echo "FAIL: A255: live refusal, last role: dev: $(cat "$T/out")"; fail=1; }
  cmp -s TICKETS.md "$T/f207a.md" || { echo "FAIL: F207: a refused live/tested/verify changed the board"; diff "$T/f207a.md" TICKETS.md; fail=1; }
  eq "F207: bench from [%]" "$(run bench F200 @ben)" "- [b] F200 $D Promote [bench-tester: @ben] (testing: unit run) (@cc-hhhhhh)"
  eq "F207: live from [b]" "$(run live F200 @asha)" "- [^] F200 $D Promote [bench-tester: @ben] [live-tester: @asha] (testing: unit run) (@cc-hhhhhh)"
  eq "F207: live, same tester" "$(run live F200 @asha)" "- [^] F200 $D Promote [bench-tester: @ben] [live-tester: @asha] (testing: unit run) (@cc-hhhhhh) no change: F200 already has [live-tester: @asha]"
  eq "F207: live changes the live tester" "$(run live F200 @vidul)" "- [^] F200 $D Promote [bench-tester: @ben] [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
  eq "F207: live tester passes" "$(run tested F200 pass)" "- [x] F200 $D Promote [bench-tester: @ben] [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
  eq "F207: close, planned for system test" "$(run tested F201 pass --no-live system-test)" "- [x] F201 $D Sys (testing: unit run) (no live test: planned for system test) (@cc-iiiiii)"
  eq "F207: close, not possible" "$(run tested F202 PASS --no-live not-possible)" "- [x] F202 $D Nope [tester: @vidul] (testing: unit run) (no live test: not possible)"
  eq "F207: live tester fails" "$(run tested F203 fail)" "- [~] F203 $D Live fails [live-tester: @asha] (testing: unit run)"
  eq "F207: bench drops a no-live note" "$(run bench F206 @ben)" "- [b] F206 $D Reopened [bench-tester: @ben] (testing: unit run)"
  sh "$self" live F207 @vidul > "$T/out" 2>&1 && { echo "FAIL: F207: live from legacy [v] was accepted"; fail=1; }
  grep -qF 'F207 is [%] dev testing - live is allowed from: [b] bench testing, [^] live testing' "$T/out" || { echo "FAIL: F207: live from legacy [v]: $(cat "$T/out")"; fail=1; }
  grep -q '^- \[v\] F207 ' TICKETS.md || { echo "FAIL: F207: a refused live from [v] changed the box"; fail=1; }
  eq "A255/F218: fail from [%] drops the verified note and tag" "$(run tested F210 fail)" "- [~] F210 $D Verified fails"
  eq "A255: done from [%], planned for system test" "$(run done F211 --no-live system-test)" "- [x] F211 $D Done sys (testing: unit run) (no live test: planned for system test)"
  eq "A255: done from [%], not possible, evidence" "$(run done F212 --no-live not-possible shipped)" "- [x] F212 $D Done nope **Done $(date -u +%Y-%m-%d): shipped** (no live test: not possible)"
  eq "A255: tested pass --no-live drops the verified note and tag" "$(run tested F216 pass --no-live system-test)" "- [x] F216 $D Tested nolive (testing: unit run) (no live test: planned for system test)"
  eq "A255: done from [^] takes no reason" "$(run done F213)" "- [x] F213 $D Done live [live-tester: @vidul]"
  eq "F216: done from [ ] refused, the box kept" "$(grep ' F204 ' TICKETS.md | tr -d '\r')" "- [ ] F204 $D Not built"
  eq "A255: last role: live-tester wins" "$(run live F214 @dlive)" "- [^] F214 $D Two roles [live-tester: @dlive] (testing: unit run)"
  case "$(run pick F205)" in *"skip F205 live") ;; *) echo "FAIL: F207: pick did not skip a [^] ticket: $(run pick F205)"; fail=1 ;; esac
  eq "F207: reconcile leaves [^] alone" "$(run reconcile F205 F206)" "no change: nothing to reconcile"
  case "$(run reconcile F208)" in "F208 [ ] -> [~]  1 commit names it, newest "*) ;; *) echo "FAIL: F207: a no-live note is not an owed live check: $(run reconcile F208)"; fail=1 ;; esac
  tl=$(run team list)
  case "$tl" in *"@vidul: vidul@ikran.in (Vidul)"*"@asha: asha@x.com (Asha Rao)"*"@neo: neo@x.com (Neo)"*) ;; *) echo "FAIL: F207: a role line lost a member's name: $tl"; fail=1 ;; esac
  sh "$self" team remove @asha > "$T/out" 2>&1 || { echo "FAIL: F207: team remove failed: $(cat "$T/out")"; fail=1; }
  grep -q 'warning: @asha is still named on open tickets: F203, F205 - reassign them' "$T/out" || { echo "FAIL: F207: team remove did not warn about live testers: $(cat "$T/out")"; fail=1; }
  grep -Eq 'Asha Rao|role: lead' .skillator/team.md && { echo "FAIL: F207: team remove left the member's name or role line: $(cat .skillator/team.md)"; fail=1; }
  # --- F216: status flow v2 - [c] coded, verify on [c], decided returns where it came from,
  # and every move the flow does not draw refused, naming the allowed boxes
  W="$T/f216"
  mkdir -p "$W/.skillator" && cd "$W" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '- @vidul: vidul@ikran.in\n- @asha: asha@x.com\n  role: live-tester\n- @ben: ben@x.com\n  role: bench-tester\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [ ] F300 %s Fresh\n' "$D"
    printf -- '- [~] F301 %s Working (@cc-aaaaaa)\n' "$D"
    printf -- '- [c] F302 %s Landed pass\n' "$D"
    printf -- '- [c] F303 %s Landed fail\n' "$D"
    printf -- '- [c] F304 %s Landed owner\n' "$D"
    printf -- '- [v] F305 %s Verified to testing (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [v] F306 %s Verified to live (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [%%] F307 %s Testing to live (testing: unit run)\n' "$D"
    printf -- '- [%%] F308 %s Testing closes (testing: unit run)\n' "$D"
    printf -- '- [%%] F309 %s Testing fails (testing: unit run)\n' "$D"
    printf -- '- [^] F310 %s Live passes [live-tester: @asha]\n' "$D"
    printf -- '- [^] F311 %s Live fails [live-tester: @asha]\n' "$D"
    printf -- '- [ ] F312 %s Decide from pending\n' "$D"
    printf -- '- [~] F313 %s Decide from progress [working: cc-bbbbbb] (@cc-bbbbbb)\n' "$D"
    printf -- '- [?] F314 %s Legacy decide [decide: @asha]\n' "$D"
    printf -- '- [!] F315 %s Blocked (blocked: F300)\n' "$D"
    printf -- '- [>] F316 %s Deferred (deferred: q4)\n' "$D"
    printf -- '- [x] F317 %s Closed\n' "$D"
    printf -- '- [-] F318 %s Dropped\n' "$D"
    printf -- '- [v] F319 %s Verified stays (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [~] F320 %s Block from progress (@cc-cccccc)\n' "$D"
    printf -- '- [ ] F321 %s Block and defer from pending\n' "$D"
    printf -- '- [c] F322 %s Coded stays\n' "$D"
    printf -- '- [~] F323 %s Assign keeps (@cc-dddddd)\n' "$D"
    printf -- '- [x] F324 %s Assign refused on done\n' "$D"
    printf -- '- [~] F325 %s Assign keeps worker [working: cc-aaaa] (@cc-aaaa)\n' "$D"
    printf -- '- [?] F326 %s Decided stamps [decide: @asha] (@cc-aaaa)\n' "$D"
    printf -- '- [~] F327 %s Defer from progress (@cc-eeeeee)\n' "$D"
    printf -- '- [c] F328 %s Verify fail keeps worker (@cc-aaaa)\n' "$D"
    printf -- '- [~] F329 %s Status defer from progress (@cc-ffffff)\n' "$D"
    printf -- '- [~] F330 %s Status block from progress (@cc-gggggg)\n' "$D"
    printf -- '- [v] F331 %s Same note (testing: unit run)\n' "$D"
    printf -- '- [v] F332 %s Same owner [owner: @vidul]\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  cp TICKETS.md "$T/f216a.md"
  # refused: $1 = the message it must print, the rest = the command; the board keeps every byte
  no216() {
    want=$1; shift
    sh "$self" "$@" > "$T/out" 2>&1 && { echo "FAIL: F216: not refused: $*"; fail=1; }
    grep -qF -- "$want" "$T/out" || { echo "FAIL: F216: refusal of [$*]: expected [$want] got [$(cat "$T/out")]"; fail=1; }
  }
  no216 'F319 is [%] - a close without a live test says why: done F319 --no-live' done F319 shipped
  no216 'F300 is [ ] pending - done is allowed from: [^] live testing, [x] done' done F300
  no216 'F301 is [~] in progress - done is allowed from: [^] live testing, [x] done' done F301 looks fine
  no216 'F301 is [~] in progress - testing is allowed from: [%] dev testing' testing F301 unit run
  no216 'F322 is [c] coded - testing is allowed from: [%] dev testing' testing F322 unit run
  no216 'F308 is [%] dev testing with no [verified: ..] tag - verify pass is allowed from: [c] coded, or [%] dev testing once verified' verify F308 pass unit tests green
  no216 'F319 is [%] dev testing with no [verified: ..] tag - verify fail is allowed from: [c] coded, or [%] dev testing once verified' verify F319 fail export test red
  no216 'F301 is [~] in progress - verify pass is allowed from: [c] coded, [%] dev testing' verify F301 pass looks fine
  no216 'F301 is [~] in progress - verify owner is allowed from: [c] coded, [%] dev testing' verify F301 owner visual check
  no216 'F300 is [ ] pending - coded is allowed from: [~] in progress' coded F300
  no216 'F322 is [c] coded - coded is allowed from: [~] in progress' coded F322
  no216 'F317 is [x] done - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F317 waits on F300
  no216 'F322 is [c] coded - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F322 waits on F300
  no216 'F322 is [c] coded - defer is allowed from: [ ] pending, [~] in progress, [>] deferred' defer F322 q4
  no216 'F322 is [c] coded - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F322 @asha
  no216 'F316 is [>] deferred - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F316 @asha
  no216 'F317 is [x] done - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F317 @asha
  # F238: start on a [~] row is the claim, not a move - with no session tag to claim it with, no change
  eq 'F238: start on [~] with no session' "$(run start F301 | sed 's/.*no change/no change/')" "no change: F301 is [~] and this session has no tag to claim it with"
  no216 'F300 is [ ] pending - unblock is allowed from: [!] blocked' unblock F300
  no216 'F300 is [ ] pending - decided is allowed from: [?] decide' decided F300
  no216 'F322 is [c] coded - live is allowed from: [b] bench testing, [^] live testing' live F322 @asha
  no216 'F315 is [!] blocked - status deferred is allowed from: [ ] pending, [~] in progress, [>] deferred' status F315 deferred "[!] F315 $D Blocked (blocked: F300)" later
  no216 'tested F308 pass --no-live system-test|not-possible' tested F308 pass
  no216 'done F308 --no-live system-test|not-possible' done F308
  cmp -s TICKETS.md "$T/f216a.md" || { echo "FAIL: F216: a refused move changed the board"; diff "$T/f216a.md" TICKETS.md; fail=1; }
  V=$(date -u +%Y-%m-%d)
  case "$(run start F300)" in "- [~] F300 $D Fresh"*) ;; *) echo "FAIL: F216: start: $(run start F300)"; fail=1 ;; esac
  eq "F216: coded" "$(run coded F301)" "- [c] F301 $D Working (@cc-aaaaaa)"
  eq "F218: verify pass on [c] lands on [%] with the tag" "$(run verify F302 pass unit tests green)" "- [%] F302 $D Landed pass [verified: PASS $V] (verified PASS $V: unit tests green)"
  eq "F218: re-verify fail replaces the tag" "$(run verify F302 fail regression)" "- [~] F302 $D Landed pass [verified: FAIL $V] (verified FAIL $V: regression)"
  eq "F216: verify fail" "$(run verify F303 fail export test red)" "- [~] F303 $D Landed fail [verified: FAIL $V] (verified FAIL $V: export test red)"
  eq "F216: verify owner" "$(run verify F304 owner visual check)" "- [%] F304 $D Landed owner [verified: OWNER $V] (verified OWNER $V: visual check)"
  eq "F216: a failed verify lands again" "$(run coded F303)" "- [c] F303 $D Landed fail [verified: FAIL $V] (verified FAIL $V: export test red)"
  eq "F218: testing from legacy [v]" "$(run testing F305 dev team run)" "- [%] F305 $D Verified to testing (verified PASS 2026-01-01: ok) (testing: dev team run)"
  eq "F218: same note on a legacy [v] still moves the box" "$(run testing F331 unit run)" "- [%] F331 $D Same note (testing: unit run)"
  o=$(SKILLATOR_ME=@vidul run assign F332 @vidul)
  case $o in "- [%] F332 $D Same owner [owner: @vidul]"*) ;; *) echo "FAIL: F218: same owner on a legacy [v] still moves the box: [$o]"; fail=1 ;; esac
  sh "$self" live F306 @asha > "$T/out" 2>&1 && { echo "FAIL: F218: live from legacy [v] was accepted"; fail=1; }
  grep -qF 'F306 is [%] dev testing - live is allowed from: [b] bench testing, [^] live testing' "$T/out" || { echo "FAIL: F218: live from legacy [v]: $(cat "$T/out")"; fail=1; }
  grep -q '^- \[v\] F306 ' TICKETS.md || { echo "FAIL: F218: a refused live from [v] changed the box"; fail=1; }
  eq "F216: bench from [%]" "$(run bench F307 @ben)" "- [b] F307 $D Testing to live [bench-tester: @ben] (testing: unit run)"
  eq "F216: live from [b]" "$(run live F307 @asha)" "- [^] F307 $D Testing to live [bench-tester: @ben] [live-tester: @asha] (testing: unit run)"
  eq "F216: close from [%]" "$(run tested F308 pass --no-live system-test)" "- [x] F308 $D Testing closes (testing: unit run) (no live test: planned for system test)"
  eq "F216: fail from [%]" "$(run tested F309 fail)" "- [~] F309 $D Testing fails (testing: unit run)"
  eq "F216: live pass" "$(run tested F310 pass)" "- [x] F310 $D Live passes [live-tester: @asha]"
  eq "F216: live fail" "$(run tested F311 fail)" "- [~] F311 $D Live fails [live-tester: @asha]"
  eq "F216: decide from [ ]" "$(run decide F312 @asha)" "- [?] F312 $D Decide from pending [decide: @asha]"
  eq "F216: decided back to [ ]" "$(run decided F312)" "- [ ] F312 $D Decide from pending"
  eq "F216: decide from [~] records the origin" "$(sh "$self" decide F313 @asha 2>/dev/null | head -n 1 | tr -d '\r')" "- [?] F313 $D Decide from progress [decide: @asha] [decide-from: ~] [working: cc-bbbbbb] (@cc-bbbbbb)"
  eq "F216: decided back to [~]" "$(run decided F313)" "- [~] F313 $D Decide from progress [working: cc-bbbbbb] (@cc-bbbbbb)"
  eq "F216: a [?] row with no origin returns to [ ]" "$(run decided F314)" "- [ ] F314 $D Legacy decide"
  eq "F216: unblock" "$(run unblock F315)" "- [ ] F315 $D Blocked"
  eq "F216: un-defer" "$(run status F316 pending "[>] F316 $D Deferred (deferred: q4)")" "- [ ] F316 $D Deferred"
  eq "F216: block from [~]" "$(sh "$self" block F320 waits on F300 2>/dev/null | head -n 1 | tr -d '\r')" "- [!] F320 $D Block from progress (blocked: waits on F300) (@cc-cccccc)"
  eq "F216: block from [ ]" "$(run block F321 waits on F300)" "- [!] F321 $D Block and defer from pending (blocked: waits on F300)"
  eq "F216: unblock again" "$(run unblock F321)" "- [ ] F321 $D Block and defer from pending"
  eq "F216: defer from [ ]" "$(run defer F321 q4)" "- [>] F321 $D Block and defer from pending (deferred: q4)"
  eq "F216: done adds evidence to a closed ticket" "$(run done F317 abc1234)" "- [x] F317 $D Closed **Done $V: abc1234**"
  case "$(run pick F322)" in *"skip F322 coded") ;; *) echo "FAIL: F216: pick did not skip a [c] ticket: $(run pick F322)"; fail=1 ;; esac
  # Q2 (owner ruling): assign changes the owner and keeps the box; only [-] reopens to [ ] (O6)
  eq "F216: assign on [~] keeps [~]" "$(run assign F323 @vidul)" "- [~] F323 $D Assign keeps [owner: @vidul] (@cc-dddddd)"
  eq "F216: assign on [c] keeps [c]" "$(run assign F322 @vidul)" "- [c] F322 $D Coded stays [owner: @vidul]"
  # O6 (owner ruling): no done -> pending reopen - assign on [x] is refused, the board untouched
  cp TICKETS.md "$T/o6.md"
  no216 'F324 is [x] done - assign is allowed from: [ ] pending, [~] in progress, [c] coded, [%] dev testing, [b] bench testing, [^] live testing, [!] blocked, [?] decide, [>] deferred, [-] cancelled' assign F324 @vidul
  cmp -s TICKETS.md "$T/o6.md" || { echo "FAIL: O6: a refused assign on [x] changed the board"; fail=1; }
  eq "F216: assign on [-] reopens to [ ]" "$(run assign F318 @vidul)" "- [ ] F318 $D Dropped [owner: @vidul]"
  # with a session set: assign on [~] keeps the worker's tag; decided back to [ ] stamps the deciding session
  case "$(SKILLATOR_SESSION=@cx-zzzz run assign F325 @vidul)" in *"[working: cc-aaaa] (@cc-aaaa)") ;;
    *) echo "FAIL: F216: assign on [~] replaced the worker's session tag: $(grep F325 TICKETS.md)"; fail=1 ;; esac
  case "$(SKILLATOR_SESSION=@cx-zzzz run decided F326)" in "- [ ] F326 "*"(@cx-zzzz:"*) ;;
    *) echo "FAIL: F216: decided to [ ] did not stamp the deciding session: $(grep F326 TICKETS.md)"; fail=1 ;; esac
  # O2 (owner ruling): [~] -> [>] by defer, and by status deferred, which mirrors defer's from boxes
  eq "F216: defer from [~]" "$(sh "$self" defer F327 q4 2>/dev/null | head -n 1 | tr -d '\r')" "- [>] F327 $D Defer from progress (deferred: q4) (@cc-eeeeee)"
  eq "F216: status deferred from [~]" "$(sh "$self" status F329 deferred "[~] F329 $D Status defer from progress (@cc-ffffff)" q4 2>/dev/null | head -n 1 | tr -d '\r')" "- [>] F329 $D Status defer from progress (deferred: q4) (@cc-ffffff)"
  eq "F216: status blocked from [~], as block" "$(sh "$self" status F330 blocked "[~] F330 $D Status block from progress (@cc-gggggg)" F300 2>/dev/null | head -n 1 | tr -d '\r')" "- [!] F330 $D Status block from progress (blocked: F300) (@cc-gggggg)"
  # O3 (owner ruling): verify FAIL back to [~] keeps the worker's session tag, not the verifier's
  case "$(SKILLATOR_SESSION=@cx-zzzz run verify F328 fail export test red)" in "- [~] F328 "*"(@cc-aaaa)") ;;
    *) echo "FAIL: F216: verify fail replaced the worker's session tag: $(grep F328 TICKETS.md)"; fail=1 ;; esac
  eq "F216: flow rows" "$(sh "$self" flow | tr -d '\r' | wc -l | tr -d ' ')" "54"
  eq "F218: no flow row ends in [v]" "$(sh "$self" flow | tr -d '\r' | grep -c '\[v\]$')" "0"
  eq "F216: flow first rows" "$(sh "$self" flow | tr -d '\r' | sed -n '1,2p' | tr '\t\n' '| ' | sed 's/ $//')" "start|[ ]|[~] coded|[~]|[c]"
  # --- F64: done / block / defer - the boxes /sync-zordon used to hand-edit. F216: done
  # closes [^] (or [%] with --no-live) and re-notes [x]; block from [ ] [~]; defer from [ ]
  Q="$T/f64"
  mkdir -p "$Q/apps/web" && cd "$Q" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [^] F50 %s Built (@cc-eeeeee)\n' "$D"
    printf -- '- [%%] F51 %s Tested (testing: unit run)\n' "$D"
    printf -- '- [ ] F52 %s Plain\n' "$D"
    printf -- '- [!] F53 %s Stuck (blocked: old dep)\n' "$D"
    printf -- '- [ ] F54 %s Busy (@cc-ffffff)\n' "$D"
    printf -- '- [ ] F55 %s Choice [decide: @asha]\n' "$D"
    printf -- '- [-] F56 %s Dropped\n' "$D"
    printf -- '- [x] F57 %s Shipped\n' "$D"
    printf -- '- [>] F58 %s Later (deferred: q4)\n' "$D"
    printf -- '- [~] F59 %s Working (@cc-ffffff)\n' "$D"
    printf -- '- [?] F48 %s Asking [decide: @asha]\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  commit vidul@ikran.in "F50: built" apps/web/a.js
  TODAY=$(date -u +%Y-%m-%d)
  sh "$self" done F50 RED/GREEN 3/3, abc1234 > "$T/out" 2>&1 || { echo "FAIL: done of a [^] ticket failed: $(cat "$T/out")"; fail=1; }
  eq "done from [^], tagged, evidence" "$(tr -d '\r' < "$T/out")" "- [x] F50 $D Built [app: web] **Done $TODAY: RED/GREEN 3/3, abc1234** (@cc-eeeeee)"
  eq "done from [%], no evidence" "$(run done F51 --no-live system-test)" "- [x] F51 $D Tested (testing: unit run) (no live test: planned for system test)"
  eq "block from [ ]" "$(run block F52 needs S3 creds from ops)" "- [!] F52 $D Plain (blocked: needs S3 creds from ops)"
  eq "block replaces the note" "$(run block F53 '  new dep ')" "- [!] F53 $D Stuck (blocked: new dep)"
  sh "$self" block F53 new dep > "$T/out" 2>&1 || { echo "FAIL: same block failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change' "$T/out" || { echo "FAIL: same block did not say no change: $(cat "$T/out")"; fail=1; }
  eq "defer from [ ], session tag kept" "$(run defer F54 after the parser rewrite)" "- [>] F54 $D Busy (deferred: after the parser rewrite) (@cc-ffffff)"
  eq "defer from [ ] keeps tags" "$(run defer F55 q1)" "- [>] F55 $D Choice [decide: @asha] (deferred: q1)"
  sh "$self" defer F58 q4 > "$T/out" 2>&1 || { echo "FAIL: same defer failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change' "$T/out" || { echo "FAIL: same defer did not say no change: $(cat "$T/out")"; fail=1; }
  cp TICKETS.md "$T/f64a.md"
  sh "$self" done F56 > /dev/null 2>&1 && { echo "FAIL: done closed a cancelled ticket"; fail=1; }
  sh "$self" block F57 dep > /dev/null 2>&1 && { echo "FAIL: block took a closed [x] ticket"; fail=1; }
  sh "$self" defer F56 later > /dev/null 2>&1 && { echo "FAIL: defer took a cancelled ticket"; fail=1; }
  # F216: the moves the flow does not draw, each naming the boxes it is allowed from
  sh "$self" done F59 looks fine > "$T/out" 2>&1 && { echo "FAIL: F216: done closed a [~] ticket"; fail=1; }
  grep -qF 'F59 is [~] in progress - done is allowed from: [^] live testing, [x] done' "$T/out" || { echo "FAIL: F216: done from [~]: $(cat "$T/out")"; fail=1; }
  sh "$self" defer F48 later > "$T/out" 2>&1 && { echo "FAIL: F216: defer took a [?] ticket"; fail=1; }
  grep -qF 'F48 is [?] decide - defer is allowed from: [ ] pending, [~] in progress, [>] deferred' "$T/out" || { echo "FAIL: F216: defer from [?]: $(cat "$T/out")"; fail=1; }
  sh "$self" block F58 the vendor fix > "$T/out" 2>&1 && { echo "FAIL: F216: block took a [>] ticket"; fail=1; }
  grep -qF 'F58 is [>] deferred - block is allowed from: [ ] pending, [~] in progress, [!] blocked' "$T/out" || { echo "FAIL: F216: block from [>]: $(cat "$T/out")"; fail=1; }
  sh "$self" block F57 dep > "$T/out" 2>&1 && { echo "FAIL: F216: block took a [x] ticket"; fail=1; }
  grep -qF 'F57 is [x] done - block is allowed from: [ ] pending, [~] in progress, [!] blocked' "$T/out" || { echo "FAIL: F216: block from [x]: $(cat "$T/out")"; fail=1; }
  sh "$self" done F56 > "$T/out" 2>&1 && { echo "FAIL: F216: done took a [-] ticket"; fail=1; }
  grep -qF 'F56 is [-] cancelled - done is allowed from: [^] live testing, [x] done' "$T/out" || { echo "FAIL: F216: done from [-]: $(cat "$T/out")"; fail=1; }
  sh "$self" block F99 dep > /dev/null 2> "$T/err" && { echo "FAIL: block took an unknown id"; fail=1; }
  grep -q '0 matching lines' "$T/err" || { echo "FAIL: unknown-id refusal: $(cat "$T/err")"; fail=1; }
  sh "$self" block F52 > /dev/null 2>&1 && { echo "FAIL: block took no reason"; fail=1; }
  sh "$self" defer F52 '  ' > /dev/null 2>&1 && { echo "FAIL: defer took a blank condition"; fail=1; }
  sh "$self" block F52 'a (b)' > /dev/null 2>&1 && { echo "FAIL: block took parentheses"; fail=1; }
  sh "$self" defer F52 "a${NL}b" > /dev/null 2>&1 && { echo "FAIL: defer took a line break"; fail=1; }
  sh "$self" done F52 'run (it)' > /dev/null 2>&1 && { echo "FAIL: done took parentheses"; fail=1; }
  sh "$self" done F52 "a${NL}b" > /dev/null 2>&1 && { echo "FAIL: done took a line break"; fail=1; }
  sh "$self" done F52 'a ** b' > /dev/null 2>&1 && { echo "FAIL: done took an asterisk"; fail=1; }
  sh "$self" done "$(printf 'F52\nF53')" > /dev/null 2>&1 && { echo "FAIL: done took a multi-line id"; fail=1; }
  cmp -s TICKETS.md "$T/f64a.md" || { echo "FAIL: a refused done/block/defer changed the board"; diff "$T/f64a.md" TICKETS.md; fail=1; }
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [x] F50 %s Built [app: web] **Done %s: RED/GREEN 3/3, abc1234** (@cc-eeeeee)\n' "$D" "$TODAY"
    printf -- '- [x] F51 %s Tested (testing: unit run) (no live test: planned for system test)\n' "$D"
    printf -- '- [!] F52 %s Plain (blocked: needs S3 creds from ops)\n' "$D"
    printf -- '- [!] F53 %s Stuck (blocked: new dep)\n' "$D"
    printf -- '- [>] F54 %s Busy (deferred: after the parser rewrite) (@cc-ffffff)\n' "$D"
    printf -- '- [>] F55 %s Choice [decide: @asha] (deferred: q1)\n' "$D"
    printf -- '- [-] F56 %s Dropped\n' "$D"
    printf -- '- [x] F57 %s Shipped\n' "$D"
    printf -- '- [>] F58 %s Later (deferred: q4)\n' "$D"
    printf -- '- [~] F59 %s Working (@cc-ffffff)\n' "$D"
    printf -- '- [?] F48 %s Asking [decide: @asha]\n' "$D"
  } > "$T/want64.md"
  cmp -s TICKETS.md "$T/want64.md" || { echo "FAIL: F64 board bytes"; diff "$T/want64.md" TICKETS.md; fail=1; }
  # A137 / B3: a CRLF board stays CRLF through done, block and defer; LF stays LF
  for nl in crlf lf; do
    r=''; [ "$nl" = crlf ] && r=$(printf '\r')
    printf -- "# TICKETS$r\n$r\n- [^] F50 %s One (@cc-eeeeee)$r\n- [ ] F52 %s Two$r\n- [ ] F53 %s Three$r\n" "$D" "$D" "$D" > TICKETS.md
    sh "$self" done F50 unit run > /dev/null 2>&1 || { echo "FAIL: $nl done failed"; fail=1; }
    sh "$self" block F52 ops > /dev/null 2>&1 || { echo "FAIL: $nl block failed"; fail=1; }
    sh "$self" defer F53 q2 > /dev/null 2>&1 || { echo "FAIL: $nl defer failed"; fail=1; }
    printf -- "# TICKETS$r\n$r\n- [x] F50 %s One [app: web] **Done %s: unit run** (@cc-eeeeee)$r\n- [!] F52 %s Two (blocked: ops)$r\n- [>] F53 %s Three (deferred: q2)$r\n" \
      "$D" "$TODAY" "$D" "$D" > "$T/want64-$nl.md"
    cmp -s TICKETS.md "$T/want64-$nl.md" || { echo "FAIL: $nl done/block/defer line endings or bytes"; od -c TICKETS.md | head -n 6; fail=1; }
  done

  # --- F72/F167: verify - /verify-shifu's verdict; one (verified PASS|FAIL|OWNER ..) note.
  # F216/F218: on [c] or a verified [%] - PASS -> [%], FAIL -> [~], OWNER -> [%], the [verified:] tag replaced
  V="$T/f72"
  mkdir -p "$V/apps/web" && cd "$V" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [c] F60 %s Built (testing: unit run) (@cc-gggggg)\n' "$D"
    printf -- '- [c] F61 %s Failing (testing: live check)\n' "$D"
    printf -- '- [ ] F62 %s Not testing\n' "$D"
    printf -- '- [c] F63 %s Legacy (verify failed 2026-01-01: old)\n' "$D"
    printf -- '- [c] F64 %s Owner (testing: unit run)\n' "$D"
    printf -- '- [v] F65 %s Legacy verified\n' "$D"
    printf -- '- [%%] F66 %s Untagged (testing: unit run)\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  commit vidul@ikran.in "F60: built" apps/web/a.js
  eq "verify pass, any case, moves to [%] with the tag" "$(run verify F60 PaSs RED/GREEN 3/3, abc1234)" "- [%] F60 $D Built [verified: PASS $TODAY] (testing: unit run) (verified PASS $TODAY: RED/GREEN 3/3, abc1234) (@cc-gggggg)"
  eq "F218: re-verify pass on [%] replaces tag and note" "$(run verify F60 pass again)" "- [%] F60 $D Built [verified: PASS $TODAY] (testing: unit run) (verified PASS $TODAY: again) (@cc-gggggg)"
  eq "verify fail goes back to [~]" "$(run verify F61 fail unit run red, 2 of 5 - exit 1 on the fixture)" "- [~] F61 $D Failing [verified: FAIL $TODAY] (testing: live check) (verified FAIL $TODAY: unit run red, 2 of 5 - exit 1 on the fixture)"
  run coded F61 > /dev/null
  eq "verify fail replaces the note" "$(run verify F61 FAIL '  still red ')" "- [~] F61 $D Failing [verified: FAIL $TODAY] (testing: live check) (verified FAIL $TODAY: still red)"
  eq "verify replaces a legacy verify-failed note" "$(run verify F63 pass ok)" "- [%] F63 $D Legacy [verified: PASS $TODAY] (verified PASS $TODAY: ok)"
  eq "owner check moves [c] to [%]" "$(run verify F64 owner needs device)" "- [%] F64 $D Owner [verified: OWNER $TODAY] (testing: unit run) (verified OWNER $TODAY: needs device)"
  run tested F64 fail > /dev/null; run coded F64 > /dev/null
  eq "pass replaces owner check" "$(run verify F64 pass device checked)" "- [%] F64 $D Owner [verified: PASS $TODAY] (testing: unit run) (verified PASS $TODAY: device checked)"
  eq "explicit pick skips verified" "$(run pick F60)" "you: - (no .skillator/team.md: every ticket) skip F60 verified"
  eq "explicit pick skips a legacy [v]" "$(run pick F65)" "you: - (no .skillator/team.md: every ticket) skip F65 verified"
  eq "F218: re-verify fail on [%] goes to [~], tag replaced" "$(run verify F60 fail regression)" "- [~] F60 $D Built [verified: FAIL $TODAY] (testing: unit run) (verified FAIL $TODAY: regression) (@cc-gggggg)"
  run coded F61 > /dev/null
  cp TICKETS.md "$T/f72a.md"
  sh "$self" verify F62 fail red > /dev/null 2>&1 && { echo "FAIL: verify took a ticket that is not coded"; fail=1; }
  sh "$self" verify F66 pass ok > /dev/null 2>&1 && { echo "FAIL: F218: verify took a [%] ticket with no [verified:] tag"; fail=1; }
  sh "$self" verify F61 maybe red > /dev/null 2>&1 && { echo "FAIL: verify took an unknown verdict"; fail=1; }
  sh "$self" verify F61 pass > /dev/null 2>&1 && { echo "FAIL: verify took no evidence"; fail=1; }
  sh "$self" verify F61 fail '  ' > /dev/null 2>&1 && { echo "FAIL: verify took blank evidence"; fail=1; }
  sh "$self" verify F61 pass 'ran (it)' > /dev/null 2>&1 && { echo "FAIL: verify took parentheses"; fail=1; }
  sh "$self" verify F61 pass 'a ** b' > /dev/null 2>&1 && { echo "FAIL: verify took an asterisk"; fail=1; }
  sh "$self" verify F61 fail "a${NL}b" > /dev/null 2>&1 && { echo "FAIL: verify took a line break"; fail=1; }
  cmp -s TICKETS.md "$T/f72a.md" || { echo "FAIL: a refused verify changed the board"; diff "$T/f72a.md" TICKETS.md; fail=1; }
  eq "verify pass after a fail replaces the fail note" "$(run verify F61 pass green now)" "- [%] F61 $D Failing [verified: PASS $TODAY] (testing: live check) (verified PASS $TODAY: green now)"

  # --- F218: migrate-verified - [v] -> [%] + [verified: PASS <date>]; untagged verified notes tagged; idempotent
  M="$T/f218"
  mkdir -p "$M" && cd "$M" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [v] F70 %s Old pass (verified PASS 2026-01-02: ok) (@cc-aaaa)\n' "$D"
    printf -- '- [v] F71 %s No note\n' "$D"
    printf -- '- [x] F72 %s Closed (verified OWNER 2026-01-03: looked)\n' "$D"
    printf -- '- [%%] F73 %s Tagged [verified: PASS 2026-01-05] (verified PASS 2026-01-05: ok)\n' "$D"
    printf -- '- [ ] F74 %s Plain\n' "$D"
    printf -- '- [v] F75 %s Planned Plan: S2\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  eq "F218: migrate-verified" "$(run migrate-verified)" "- [%] F70 $D Old pass [verified: PASS 2026-01-02] (verified PASS 2026-01-02: ok) (@cc-aaaa) - [%] F71 $D No note [verified: PASS $TODAY] - [x] F72 $D Closed [verified: OWNER 2026-01-03] (verified OWNER 2026-01-03: looked) - [%] F75 $D Planned [verified: PASS $TODAY] Plan: S2 migrated: 4"
  grep -q '^- \[v\]' TICKETS.md && { echo "FAIL: F218: migrate-verified left a [v] row"; fail=1; }
  cp TICKETS.md "$T/f218a.md"
  touch -t 200001010000 TICKETS.md; touch -t 200001010001 "$T/f218a.md"
  eq "F218: migrate-verified again changes nothing" "$(run migrate-verified)" "migrated: 0"
  cmp -s TICKETS.md "$T/f218a.md" || { echo "FAIL: F218: a second migrate-verified changed the board"; diff "$T/f218a.md" TICKETS.md; fail=1; }
  [ -z "$(find TICKETS.md -newer "$T/f218a.md")" ] || { echo "FAIL: F218: migrate-verified rewrote an unchanged board"; fail=1; }

  # --- team add / remove / list: .skillator/team.md written under the board lock
  G="$T/team"
  mkdir -p "$G" && cd "$G" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [ ] F1 %s One [owner: @asha]\n' "$D"
    printf -- '- [x] F2 %s Two [owner: @asha]\n' "$D"
    printf -- '- [?] F3 %s Three [decide: @asha]\n' "$D"
    printf -- '- [-] F4 %s Four [by: @asha]\n' "$D"
    printf -- '- [>] F5 %s Five [by: @vidul, @asha]\n' "$D"
    printf -- '- [ ] F6 %s Six\n' "$D"
    printf -- '- [ ] F7 %s Seven [owner: @ashab]\n' "$D"
    printf -- '- [~] F8 %s Eight [owner: @asha]\n' "$D"
    printf -- '- [!] F9 %s Nine [by: @asha]\n' "$D"
    printf -- '- [%%] F10 %s Ten [owner: @asha] (testing: a live check)\n' "$D"
    printf -- '- [c] F11 %s Eleven [owner: @asha]\n' "$D"
    printf -- '- [v] F12 %s Twelve [owner: @asha] (verified PASS 2026-01-01: ok)\n' "$D"
  } > TICKETS.md
  tf="$G/.skillator/team.md"
  eq "team list, no file" "$(run team list)" ""
  eq "team add, no file" "$(run team add @asha "Asha Rao" asha@x.com)" "- @asha: asha@x.com   name: Asha Rao"
  printf -- '# Team\n\n- @asha: asha@x.com\n  name: Asha Rao\n' > "$T/team1.md"
  cmp -s "$tf" "$T/team1.md" || { echo "FAIL: team add to a missing file"; diff "$T/team1.md" "$tf"; fail=1; }
  eq "team add second" "$(run team add vidul " Vidul Ikran " "vidul@ikran.in, V2@X.com" x@y.org)" "- @vidul: vidul@ikran.in, V2@X.com, x@y.org   name: Vidul Ikran"
  printf -- '# Team\n\n- @asha: asha@x.com\n  name: Asha Rao\n- @vidul: vidul@ikran.in, V2@X.com, x@y.org\n  name: Vidul Ikran\n' > "$T/team2.md"
  cmp -s "$tf" "$T/team2.md" || { echo "FAIL: team add second"; diff "$T/team2.md" "$tf"; fail=1; }
  [ ! -e TICKETS.md.lock ] || { echo "FAIL: team add left the board lock behind"; fail=1; }
  # the existing readers see the new member and every email, the last one included
  eq "assign to an added member" "$(run assign F6 @vidul)" "- [ ] F6 $D Six [owner: @vidul]"
  commit X@Y.org "F6: six" six.txt
  eq "by maps an added email" "$(run by F6)" "@vidul"
  sh "$self" team add @asha "Other Asha" o@x.com > /dev/null 2> "$T/err" && { echo "FAIL: team add took a duplicate handle"; fail=1; }
  grep -q 'already' "$T/err" || { echo "FAIL: duplicate refusal does not say already: $(cat "$T/err")"; fail=1; }
  sh "$self" team add @Bad.Name "Bad" b@x.com > /dev/null 2>&1 && { echo "FAIL: team add took a bad handle"; fail=1; }
  sh "$self" team add "@neo$NL@evil" "Neo" n@x.com > /dev/null 2>&1 && { echo "FAIL: team add took a multi-line handle"; fail=1; }
  sh "$self" team add @neo "Neo" "neo@x.com, not-an-email" > /dev/null 2>&1 && { echo "FAIL: team add took a bad email"; fail=1; }
  sh "$self" team add @neo "Neo" "neo@x.com$NL" > /dev/null 2>&1 && { echo "FAIL: team add took an email ending in a line break"; fail=1; }
  sh "$self" team add @neo "Ne${NL}o" neo@x.com > /dev/null 2>&1 && { echo "FAIL: team add took a multi-line name"; fail=1; }
  sh "$self" team add @neo "Neo" > /dev/null 2>&1 && { echo "FAIL: team add took no email"; fail=1; }
  printf '99999 ps1\n' > TICKETS.md.lock
  TICKET_META_LOCK_WAIT=1 sh "$self" team add @neo "Neo" neo@x.com > /dev/null 2>&1 && { echo "FAIL: team add wrote through a held board lock"; fail=1; }
  rm -f TICKETS.md.lock
  cmp -s "$tf" "$T/team2.md" || { echo "FAIL: a refused team add changed team.md"; diff "$T/team2.md" "$tf"; fail=1; }
  sh "$self" team list > "$T/out" 2>&1 || { echo "FAIL: team list failed: $(cat "$T/out")"; fail=1; }
  printf -- '@asha: asha@x.com (Asha Rao)\n@vidul: vidul@ikran.in, V2@X.com, x@y.org (Vidul Ikran)\n' > "$T/want"
  cmp -s "$T/out" "$T/want" || { echo "FAIL: team list output"; diff "$T/want" "$T/out"; fail=1; }
  sh "$self" team remove @nobody > /dev/null 2> "$T/err" && { echo "FAIL: team remove took an unknown handle"; fail=1; }
  grep -q 'not in' "$T/err" || { echo "FAIL: unknown-handle refusal does not say not in: $(cat "$T/err")"; fail=1; }
  cmp -s "$tf" "$T/team2.md" || { echo "FAIL: a refused team remove changed team.md"; fail=1; }
  cp TICKETS.md "$T/board-before.md"
  eq "team remove, open tickets" "$(run team remove @asha)" "removed: @asha warning: @asha is still named on open tickets: F1, F3, F8, F9, F10, F11, F12 - reassign them"
  printf -- '# Team\n\n- @vidul: vidul@ikran.in, V2@X.com, x@y.org\n  name: Vidul Ikran\n' > "$T/team3.md"
  cmp -s "$tf" "$T/team3.md" || { echo "FAIL: team remove"; diff "$T/team3.md" "$tf"; fail=1; }
  cmp -s TICKETS.md "$T/board-before.md" || { echo "FAIL: team remove changed the board"; fail=1; }
  [ ! -e TICKETS.md.lock ] || { echo "FAIL: team remove left the board lock behind"; fail=1; }
  eq "team list after remove" "$(run team list)" "@vidul: vidul@ikran.in, V2@X.com, x@y.org (Vidul Ikran)"

  # --- A137: team add / remove keep team.md's line endings - CRLF stays CRLF
  # (name: line included), LF stays LF
  for nl in crlf lf; do
    r=''; [ "$nl" = crlf ] && r=$(printf '\r')
    printf -- "# Team$r\n$r\n- @asha: asha@x.com$r\n  name: Asha Rao$r\n" > "$tf"
    sh "$self" team add @neo "Neo Q" neo@x.com > /dev/null 2>&1 || { echo "FAIL: $nl team add failed"; fail=1; }
    printf -- "# Team$r\n$r\n- @asha: asha@x.com$r\n  name: Asha Rao$r\n- @neo: neo@x.com$r\n  name: Neo Q$r\n" > "$T/want-team-$nl.md"
    cmp -s "$tf" "$T/want-team-$nl.md" || { echo "FAIL: $nl team add line endings or bytes"; od -c "$tf" | head -n 6; fail=1; }
    sh "$self" team remove @asha > /dev/null 2>&1 || { echo "FAIL: $nl team remove failed"; fail=1; }
    printf -- "# Team$r\n$r\n- @neo: neo@x.com$r\n  name: Neo Q$r\n" > "$T/want-team-$nl.md"
    cmp -s "$tf" "$T/want-team-$nl.md" || { echo "FAIL: $nl team remove line endings or bytes"; od -c "$tf" | head -n 6; fail=1; }
  done
  rm -f TICKETS.md.lock

  # --- F212: pick by priority and owner; a named owner is the permission
  R="$T/f212"
  mkdir -p "$R/.skillator" && cd "$R" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '# Team\n\n- @sher: sher@x.com\n- @asha: asha@x.com\n- @neo: neo@x.com\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [ ] F1 %s Free one. P1; nobody has it\n' "$D"
    printf -- '- [ ] F2 %s Sher tagged [priority: P1] [owner: @sher]\n' "$D"
    printf -- '- [~] F3 %s Sher in body. P1; started [owner: @sher]\n' "$D"
    printf -- '- [ ] F4 %s Sher second. P2. later [owner: @sher]\n' "$D"
    printf -- '- [ ] F5 %s Asha one. P1, soon [owner: @asha]\n' "$D"
    printf -- '- [ ] F6 %s Neo unranked [owner: @neo]\n' "$D"
    printf -- '- [%%] F7 %s Sher built. P1; waits on a test [owner: @sher]\n' "$D"
    printf -- '- [x] F8 %s Sher shipped. P1; done [owner: @sher]\n' "$D"
    printf -- '- [ ] F9 %s Tag beats body. P3; old words [priority: P2] [owner: @sher]\n' "$D"
    printf -- '- [ ] F10 %s Prose only, exactly P2, several words [owner: @sher]\n' "$D"
    printf -- '- [ ] F11 %s Tag in any case [PRIORITY: p3] [owner: @neo]\n' "$D"
  } > TICKETS.md
  git config user.email asha@x.com
  eq "F212 no words: as F80" "$(run pick)" "you: @asha pick F1 skip F2 @sher skip F3 @sher skip F4 @sher pick F5 skip F6 @neo skip F9 @sher skip F10 @sher skip F11 @neo"
  eq "F212 p1 sher" "$(run pick --priority P1 --owner @sher)" "you: @asha pick F2 owner @sher pick F3 owner @sher"
  eq "F212 p1: F80 holds for owners not named" "$(run pick --priority p1)" "you: @asha pick F1 skip F2 @sher skip F3 @sher pick F5"
  eq "F212 owner alone, no @" "$(run pick --owner sher)" "you: @asha pick F2 owner @sher pick F3 owner @sher pick F4 owner @sher pick F9 owner @sher pick F10 owner @sher"
  eq "F212 range, handle any case, tag beats body, prose is no priority" "$(run pick --priority p1-p2 --owner Sher)" "you: @asha pick F2 owner @sher pick F3 owner @sher pick F4 owner @sher pick F9 owner @sher"
  eq "F212 two priority flags" "$(run pick --priority p2 --priority p3)" "you: @asha skip F4 @sher skip F9 @sher skip F11 @neo"
  eq "F212 comma list" "$(run pick --priority P3,p2)" "you: @asha skip F4 @sher skip F9 @sher skip F11 @neo"
  eq "F212 ids with filters: never silent, a sub-part is its parent's" "$(run pick --priority P1 --owner sher F2 F4 F5 F6 F2a F77 F1)" "you: @asha pick F2 owner @sher skip F4 P2 skip F5 @asha skip F6 unranked pick F2a owner @sher skip F77 unranked skip F1 unowned"
  eq "F212 a priority nothing has" "$(run pick --priority P5)" "you: @asha"
  eq "F212 env: the permission, no filter" "$(SKILLATOR_PICK_OWNERS=@sher run pick F2 F5 F6)" "you: @asha pick F2 owner @sher pick F5 skip F6 @neo"
  eq "F212 the [priority:] tag in any case" "$(run pick --priority p3 F11)" "you: @asha skip F11 @neo"
  eq "F212 env: an unknown handle is skipped, not fatal" "$(SKILLATOR_PICK_OWNERS='@ghost,@sher' run pick F2 F5 F6)" "you: @asha pick F2 owner @sher pick F5 skip F6 @neo"
  SKILLATOR_PICK_OWNERS='@ghost,@sher' sh "$self" pick F2 > /dev/null 2> "$T/err" || { echo "FAIL: F212 env: an unknown handle made pick die"; fail=1; }
  grep -q 'warning: SKILLATOR_PICK_OWNERS: @ghost is not in .skillator/team.md - skipped' "$T/err" || { echo "FAIL: F212 env: unknown handle warning: $(cat "$T/err")"; fail=1; }
  SKILLATOR_PICK_OWNERS='@sher;rm' sh "$self" pick F2 > /dev/null 2> "$T/err" || { echo "FAIL: F212 env: a malformed value made pick die"; fail=1; }
  grep -q 'warning: SKILLATOR_PICK_OWNERS is handles, comma or space separated - ignored' "$T/err" || { echo "FAIL: F212 env: malformed value warning: $(cat "$T/err")"; fail=1; }
  eq "F212 naming myself needs no permission" "$(SKILLATOR_ME=@sher run pick --priority P1 --owner @sher)" "you: @sher pick F2 pick F3"
  sh "$self" pick --owner ghost > /dev/null 2> "$T/err" && { echo "FAIL: F212 pick took an owner not on the team"; fail=1; }
  grep -q '@ghost is not in .skillator/team.md' "$T/err" || { echo "FAIL: F212 unknown owner message: $(cat "$T/err")"; fail=1; }
  sh "$self" pick --priority p9 > /dev/null 2> "$T/err" && { echo "FAIL: F212 pick took p9"; fail=1; }
  grep -q 'not a priority (P1..P5): p9' "$T/err" || { echo "FAIL: F212 bad priority message: $(cat "$T/err")"; fail=1; }
  sh "$self" pick --priority > /dev/null 2> "$T/err" && { echo "FAIL: F212 pick took --priority with no value"; fail=1; }
  grep -q 'usage: pick \[--priority' "$T/err" || { echo "FAIL: F212 usage message: $(cat "$T/err")"; fail=1; }
  mv .skillator/team.md "$T/f212-team.md"
  eq "F212 priority needs no team" "$(run pick --priority p2)" "you: - (no .skillator/team.md: every ticket) pick F4 pick F9"
  sh "$self" pick --owner sher > /dev/null 2> "$T/err" && { echo "FAIL: F212 an owner word worked with no team.md"; fail=1; }
  grep -q 'an owner word needs a team' "$T/err" || { echo "FAIL: F212 no-team owner message: $(cat "$T/err")"; fail=1; }
  eq "F212 env with no team.md: skipped, every ticket" "$(SKILLATOR_PICK_OWNERS=@sher run pick --priority p2)" "you: - (no .skillator/team.md: every ticket) pick F4 pick F9"
  SKILLATOR_PICK_OWNERS=@sher sh "$self" pick F2 > /dev/null 2> "$T/err" || { echo "FAIL: F212 env with no team.md made pick die"; fail=1; }
  grep -q 'warning: SKILLATOR_PICK_OWNERS: no .skillator/team.md - an owner word needs a team - skipped' "$T/err" || { echo "FAIL: F212 env no-team warning: $(cat "$T/err")"; fail=1; }
  mv "$T/f212-team.md" .skillator/team.md

  # --- F80: whoami, picking, claims, one lead
  R="$T/f80"
  mkdir -p "$R/.skillator" && cd "$R" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '# Team\n\n- @vidul: vidul@ikran.in\n  name: Vidul\n- @asha: Asha@X.com\n- @neo: neo@x.com\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [ ] F1 %s Free\n' "$D"
    printf -- '- [ ] F2 %s Mine [owner: @asha]\n' "$D"
    printf -- '- [~] F3 %s Theirs [owner: @vidul] (@cc-aaaaaa)\n' "$D"
    printf -- '- [!] F4 %s Stuck (blocked: x)\n' "$D"
    printf -- '- [x] F5 %s Shipped [owner: @vidul]\n' "$D"
    printf -- '- [ ] F6 %s Neos [owner: @neo]\n' "$D"
    printf -- '- [~] F7 %s Working (@cc-bbbbbb)\n' "$D"
    printf -- '- [-] F8 %s Dropped\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  # whoami: git user.email (any case) mapped through the team; SKILLATOR_ME overrides
  sh "$self" whoami > /dev/null 2> "$T/err" && { echo "FAIL: whoami answered with no user.email"; fail=1; }
  grep -q 'user.email is not set' "$T/err" || { echo "FAIL: whoami with no email: $(cat "$T/err")"; fail=1; }
  git config user.email ASHA@x.com
  eq "whoami by email" "$(run whoami)" "@asha"
  eq "whoami by SKILLATOR_ME" "$(SKILLATOR_ME=neo sh "$self" whoami 2>&1)" "@neo"
  SKILLATOR_ME=@nobody sh "$self" whoami > /dev/null 2> "$T/err" && { echo "FAIL: whoami took a SKILLATOR_ME not on the team"; fail=1; }
  grep -q 'not in .skillator/team.md' "$T/err" || { echo "FAIL: SKILLATOR_ME refusal: $(cat "$T/err")"; fail=1; }
  git config user.email ghost@x.com
  sh "$self" whoami > /dev/null 2> "$T/err" && { echo "FAIL: whoami answered for an email not on the team"; fail=1; }
  grep -q 'not on the team: add ghost@x.com to .skillator/team.md' "$T/err" || { echo "FAIL: whoami not on the team: $(cat "$T/err")"; fail=1; }
  # F92: the session owner file (iam) wins over SKILLATOR_ME and git's email; not on the team: refused
  sh "$self" iam @vidul > /dev/null 2> "$T/err" && { echo "FAIL: iam with no session tag"; fail=1; }
  grep -q 'no session tag' "$T/err" || { echo "FAIL: iam with no session tag: $(cat "$T/err")"; fail=1; }
  # F109: the sid is cc-<4-char code of the raw session id>; iam records the id on line 2
  j() { tr -d '\r' | tr '\n' ' ' | sed 's/ $//'; }
  eq "iam" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD sh "$self" iam vidul 2>&1)" "@vidul owns session @cc-o0kb"
  [ -f .skillator/sessions/cc-o0kb.owner ] || { echo "FAIL: iam wrote no .skillator/sessions/cc-o0kb.owner"; fail=1; }
  eq "owner file names the session" "$(sed -n 2p .skillator/sessions/cc-o0kb.owner)" "session: 0a1b-4c5d-AB12CD"
  [ -z "$(git status --porcelain -- .skillator)" ] || { echo "FAIL: the session file is not git-ignored"; fail=1; }
  eq "whoami by session file" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_ME=neo sh "$self" whoami 2>&1 | j)" "@vidul session: @cc-o0kb  mode: direct"
  eq "iam by SKILLATOR_SESSION" "$(SKILLATOR_SESSION=@pi-ab12 sh "$self" iam asha 2>&1)" "@asha owns session @pi-ab12"
  eq "whoami by SKILLATOR_SESSION" "$(SKILLATOR_SESSION=@pi-ab12 sh "$self" whoami 2>&1 | j)" "@asha session: @pi-ab12  mode: direct"
  eq "another session falls back" "$(CLAUDE_CODE_SESSION_ID=x-ffffff SKILLATOR_ME=neo sh "$self" whoami 2>&1 | j)" "@neo session: @cc-5qtl  mode: direct"
  # a colliding code (same file name, another id on line 2) is nobody's: falls back, never the other's owner
  printf '@vidul\nsession: some-other-id\n' > .skillator/sessions/cc-o0kb.owner
  eq "collision falls back" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_ME=neo sh "$self" whoami 2>&1 | j)" "@neo session: @cc-o0kb  mode: direct"
  printf '@vidul\n' > .skillator/sessions/cc-o0kb.owner   # a pre-F109 one-line file is honoured
  eq "one-line owner file" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD sh "$self" whoami 2>&1 | j)" "@vidul session: @cc-o0kb  mode: direct"
  eq "session" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_MODE=run sh "$self" session 2>&1)" "cc-o0kb run"
  eq "session, none" "$(run session)" "- direct"
  SKILLATOR_MODE=bogus sh "$self" session > /dev/null 2> "$T/err" && { echo "FAIL: a bad mode was accepted"; fail=1; }
  grep -q "SKILLATOR_MODE must be direct|agent|run|workflow, not 'bogus'" "$T/err" || { echo "FAIL: bad mode message: $(cat "$T/err")"; fail=1; }
  # the code vectors (sh must match ps1 and team.ts)
  for v in '0a1b-4c5d-AB12CD o0kb' 'x-ab12cd nzua' 'x-ffffff 5qtl' '982c2a-ab12-cd34-EF56 baru' 'sid-1 icym' 'ab 02jn' '147ee797-591f-4b4f-98fa-687ea69de7d9 im79' '000000000000000000000000000000000000 bglc'; do
    set -- $v; eq "code $1" "$(CLAUDE_CODE_SESSION_ID=$1 sh "$self" session)" "cc-$2 direct"
  done
  CLAUDE_CODE_SESSION_ID=x-ab12cd sh "$self" iam @nobody > /dev/null 2>&1 && { echo "FAIL: iam took a handle not on the team"; fail=1; }
  printf '@nobody\n' > .skillator/sessions/cc-o0kb.owner
  CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD sh "$self" whoami > /dev/null 2> "$T/err" && { echo "FAIL: whoami took a session owner not on the team"; fail=1; }
  grep -q 'session owner @nobody' "$T/err" || { echo "FAIL: session owner refusal: $(cat "$T/err")"; fail=1; }
  rm -rf .skillator/sessions
  # pick: unassigned and mine picked, another's skipped with its owner; not on the team -> only unassigned
  eq "pick, not on the team" "$(run pick)" "you: - (not on the team: add ghost@x.com to .skillator/team.md) pick F1 skip F2 @asha skip F3 @vidul pick F4 skip F6 @neo pick F7"
  cp TICKETS.md "$T/f80a.md"
  sh "$self" claim F1 > /dev/null 2> "$T/err" && { echo "FAIL: claim by someone not on the team"; fail=1; }
  grep -q 'add ghost@x.com to .skillator/team.md' "$T/err" || { echo "FAIL: claim refusal does not say add the email: $(cat "$T/err")"; fail=1; }
  git config user.email asha@x.com
  eq "pick as asha" "$(run pick)" "you: @asha pick F1 pick F2 skip F3 @vidul pick F4 skip F6 @neo pick F7"
  eq "pick given ids" "$(run pick f3 F2 F9)" "you: @asha skip F3 @vidul pick F2 pick F9"
  # review: a sub-part with no row of its own is its parent's (the chain's rule: F3 holds F3a)
  eq "pick a sub-part" "$(run pick F3a F2a F1a)" "you: @asha skip F3a @vidul pick F2a pick F1a"
  # claim (plan / dispatch): [owner: me], the box kept; mine again is no change; another's refused
  eq "claim F1" "$(run claim F1)" "- [ ] F1 $D Free [owner: @asha]"
  eq "claim keeps [~]" "$(run claim F7)" "- [~] F7 $D Working [owner: @asha] (@cc-bbbbbb)"
  # F106: start claims an unowned ticket to me; another's is left alone and said; mine is quiet
  printf -- '- [ ] F9 %s Fresh\n- [ ] F10 %s Theirs too [owner: @vidul]\n- [ ] F11 %s Mine too [owner: @asha]\n- [ ] F13 %s Nobody\n' "$D" "$D" "$D" "$D" >> TICKETS.md
  commit asha@x.com "board: f106 rows"
  eq "F106 start claims" "$(run start F9)" "- [~] F9 $D Fresh [owner: @asha]"
  eq "F106 start, another's" "$(run start F10)" "- [~] F10 $D Theirs too [owner: @vidul] note: F10 is owned by @vidul - not claimed (you: @asha)"
  eq "F106 start, mine" "$(run start F11)" "- [~] F11 $D Mine too [owner: @asha]"
  eq "F106 one commit per start" "$(git log -1 --format=%s)" "board: start F11"
  git config user.email ghost@x.com
  eq "F106 start, not on the team" "$(run start F13)" "- [~] F13 $D Nobody note: F13 not claimed - not on the team: add ghost@x.com to .skillator/team.md"
  git config user.email asha@x.com
  # F109: with a session id every write stamps (@sid:owner:mode); a move out of [~] keeps the worker's tag (A143)
  printf -- '- [ ] F14 %s Fresh two\n' "$D" >> TICKETS.md
  commit asha@x.com "board: f109 row"
  eq "stamp on start" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD sh "$self" start F14 2>/dev/null | head -n 1 | tr -d '\r')" "- [~] F14 $D Fresh two [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:direct)"
  SKILLATOR_SESSION=@cx-next sh "$self" handoff F14 cx-third > /dev/null 2>&1 && { echo 'FAIL: handoff accepted from another worker'; fail=1; }
  SKILLATOR_SESSION=@cx-next sh "$self" start F14 > /dev/null 2>&1 && { echo 'FAIL: start replaced an active worker'; fail=1; }
  SKILLATOR_SESSION=@cc-o0kb sh "$self" handoff F14 "cx-next${NL}invalid" > /dev/null 2>&1 && { echo 'FAIL: handoff accepted a multiline session'; fail=1; }
  eq 'handoff preserves owner and stamp' "$(SKILLATOR_SESSION=@cc-o0kb run handoff F14 cx-next)" "- [~] F14 $D Fresh two [owner: @asha] [working: cx-next] [work-history: cc-o0kb] (@cc-o0kb:asha:direct)"
  SKILLATOR_SESSION=@cx-third sh "$self" takeover F14 --from cc-o0kb > /dev/null 2>&1 && { echo 'FAIL: takeover accepted a stale worker'; fail=1; }
  eq 'takeover preserves worker history' "$(SKILLATOR_SESSION=@cc-o0kb run takeover F14 --from cx-next)" "- [~] F14 $D Fresh two [owner: @asha] [working: cc-o0kb] [work-history: cc-o0kb, cx-next] (@cc-o0kb:asha:direct)"
  # F238 repro: relay-morpheus's `board <ID> ~` flip (box, claim, stamp) leaves a [~] row with no [working:] -
  # the ops board's This session section counts it 0. start on that [~] row is now the claim.
  printf -- '- [~] F260 %s Flipped [owner: @asha] (@cc-o0kb:asha:run)\n- [ ] F261 %s Two sessions [owner: @asha]\n' "$D" "$D" >> TICKETS.md
  commit asha@x.com "board: f238 rows"
  eq 'F238 repro: a flipped [~] row has no holder' "$(run holder F260)" "- none"
  eq 'F238 start claims a [~] row with no holder' "$(SKILLATOR_SESSION=@cc-o0kb run start F260)" "- [~] F260 $D Flipped [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:run)"
  eq 'F238 start again is no change' "$(SKILLATOR_SESSION=@cc-o0kb run start F260)" "- [~] F260 $D Flipped [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:run) no change: F260 is already worked by cc-o0kb"
  eq 'F238 start, no session tag' "$(run start F260 | sed 's/.*no change/no change/')" "no change: F260 is [~] and this session has no tag to claim it with"
  # F238 two sessions: A starts F261, records progress and stops (its heartbeat goes stale); B sees A stale
  # with its progress, start refuses and names the takeover, B takes over - history and progress kept
  mkdir -p .skillator/sessions; printf '*\n' > .skillator/sessions/.gitignore
  printf '@asha\nsession: cx-aaaa\n' > .skillator/sessions/cx-aaaa.owner; printf 'session: cx-aaaa\n' > .skillator/sessions/cx-aaaa.live
  eq 'F238 A starts' "$(SKILLATOR_SESSION=@cx-aaaa run start F261)" "- [~] F261 $D Two sessions [owner: @asha] [working: cx-aaaa] (@cx-aaaa:asha:direct)"
  eq 'F238 A is active' "$(run holder F261)" "cx-aaaa active"
  eq 'F238 A records progress' "$(SKILLATOR_SESSION=@cx-aaaa run progress F261 'abc1234 stage 2 of 3 - tests left')" "- [~] F261 $D Two sessions [owner: @asha] [working: cx-aaaa] [progress: abc1234 stage 2 of 3 - tests left] (@cx-aaaa:asha:direct)"
  SKILLATOR_SESSION=@cx-aaaa sh "$self" progress F261 'a [tag]' > /dev/null 2>&1 && { echo 'FAIL: progress took brackets'; fail=1; }
  touch -t 202001010000 .skillator/sessions/cx-aaaa.live
  eq 'F238 B sees A stale' "$(run holder F261)" "cx-aaaa stale"
  SKILLATOR_SESSION=@cx-bbbb sh "$self" start F261 > "$T/out" 2>&1 && { echo 'FAIL: start replaced another holder'; fail=1; }
  grep -q 'F261 is in progress under cx-aaaa (stale) - take it over: ticket-meta takeover F261 --from cx-aaaa' "$T/out" || { echo "FAIL: start refusal names the takeover: $(cat "$T/out")"; fail=1; }
  SKILLATOR_SESSION=@cx-bbbb sh "$self" progress F261 'mine' > /dev/null 2>&1 && { echo 'FAIL: progress by a non-holder'; fail=1; }
  SKILLATOR_SESSION=@cx-bbbb sh "$self" takeover F261 --from cx-aaaa > "$T/out" 2>&1 || { echo "FAIL: takeover from a stale holder: $(cat "$T/out")"; fail=1; }
  eq 'F238 B took over, history and progress kept' "$(head -n 1 "$T/out" | tr -d '\r')" "- [~] F261 $D Two sessions [owner: @asha] [working: cx-bbbb] [work-history: cx-aaaa] [progress: abc1234 stage 2 of 3 - tests left] (@cx-aaaa:asha:direct)"
  grep -q 'note: F261 taken over from cx-aaaa (stale)' "$T/out" || { echo "FAIL: takeover note says the holder was stale: $(cat "$T/out")"; fail=1; }
  eq 'F238 B progresses' "$(SKILLATOR_SESSION=@cx-bbbb run progress F261 'def5678 done - review left')" "- [~] F261 $D Two sessions [owner: @asha] [working: cx-bbbb] [work-history: cx-aaaa] [progress: def5678 done - review left] (@cx-aaaa:asha:direct)"
  # Ruling (F238 #5): leaving [~] keeps [working:] as the last worker (A143) - the board labels it last
  eq 'F238 coded keeps the last worker' "$(SKILLATOR_SESSION=@cx-bbbb run coded F261)" "- [c] F261 $D Two sessions [owner: @asha] [working: cx-bbbb] [work-history: cx-aaaa] [progress: def5678 done - review left] (@cx-bbbb:asha:direct)"
  SKILLATOR_SESSION=@cx-bbbb sh "$self" progress F261 'late' > /dev/null 2>&1 && { echo 'FAIL: progress off [~]'; fail=1; }
  # F276: start / takeover / coded post to the peer bus; off = nothing; stdout unchanged
  printf -- '- [ ] F276a %s Peer post\n- [ ] F276b %s Peer post\n- [ ] F276c %s Peer post\n' "$D" "$D" "$D" >> TICKETS.md
  commit asha@x.com "board: f276 rows"
  pm=$(dirname -- "$self")/../../peers-uhura/scripts/peers.mjs
  if [ -f "$pm" ] && command -v node > /dev/null 2>&1; then
    bus=$(git rev-parse --path-format=absolute --git-common-dir)/skillator/peers/bus.jsonl
    rm -f "$bus"
    o1=$(SKILLATOR_SESSION=@cc-o0kb run start F276a)
    o2=$(SKILLATOR_PEERS=on SKILLATOR_SESSION=@cc-o0kb run start F276b)
    eq 'F276 start stdout unchanged by peers' "$(printf '%s' "$o2" | sed 's/F276b/F276a/')" "$(printf '%s' "$o1" | sed 's/F276b/F276a/')"
    eq 'F276 start posts a claim' "$(grep -c '"kind":"claim","ticket":"F276b","text":"claimed F276b"' "$bus")" 1
    SKILLATOR_PEERS=on SKILLATOR_SESSION=@cx-next run takeover F276b --from cc-o0kb > /dev/null
    eq 'F276 takeover posts a handoff' "$(grep -c '"to":"@cc-o0kb","kind":"handoff","ticket":"F276b"' "$bus")" 1
    TEAMS_STATUS_POSTS=off SKILLATOR_PEERS=on SKILLATOR_SESSION=@cx-next run coded F276b > /dev/null
    eq 'F276 coded posts a release' "$(grep -c '"kind":"release","ticket":"F276b","text":"F276b coded - released"' "$bus")" 1
    eq 'F276 off posts nothing' "$(grep -c F276a "$bus")" 0
    # a failed post is one stderr line; the row and the exit stand
    mkdir -p "$T/badnode"; printf '#!/bin/sh\necho "peers: boom" >&2; exit 1\n' > "$T/badnode/node"; chmod +x "$T/badnode/node"
    PATH="$T/badnode:$PATH" TEAMS_STATUS_POSTS=off SKILLATOR_PEERS=on SKILLATOR_SESSION=@cc-o0kb sh "$self" coded F276a > "$T/out" 2> "$T/err" || { echo 'FAIL: F276 a failed post failed the command'; fail=1; }
    eq 'F276 failed post: stdout is the row' "$(tr -d '\r' < "$T/out")" "- [c] F276a $D Peer post [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:direct)"
    eq 'F276 failed post: one stderr line' "$(tr -d '\r' < "$T/err")" 'ticket-meta: peer post failed (the edit stands): boom'
    # no peers.mjs beside it (a lone copy): nothing posted, nothing said
    mkdir -p "$T/lone"; cp "$self" "$T/lone/ticket-meta.sh"
    SKILLATOR_PEERS=on SKILLATOR_SESSION=@cc-o0kb sh "$T/lone/ticket-meta.sh" start F276c > "$T/out" 2> "$T/err" || { echo 'FAIL: F276 no peers.mjs failed the start'; fail=1; }
    eq 'F276 no peers.mjs: stderr empty' "$(cat "$T/err")" ''
    eq 'F276 no peers.mjs posts nothing' "$(grep -c F276c "$bus")" 0
  fi
  # F216: [~] -> [c] (coded) is the working session's own next step - stamped, no "was in progress"
  eq "stamp replaces, mode run" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_MODE=run sh "$self" coded F14 2>&1 | tr -d '\r')" "- [c] F14 $D Fresh two [owner: @asha] [working: cc-o0kb] [work-history: cc-o0kb, cx-next] (@cc-o0kb:asha:run)"
  eq "stamp replaces an old-shape tag" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_MODE=agent sh "$self" tag F7 2>/dev/null | head -n 1 | tr -d '\r')" "- [~] F7 $D Working [owner: @asha] (@cc-o0kb:asha:agent)"
  # A143: a move out of [~] keeps the worker's tag (F216: block is such a move; assign no longer is)
  CLAUDE_CODE_SESSION_ID=x-ffffff SKILLATOR_ME=asha sh "$self" block F7 on review > "$T/out" 2>&1
  eq "A143: a move out of [~] keeps the worker's tag" "$(head -n 1 "$T/out" | tr -d '\r')" "- [!] F7 $D Working [owner: @asha] (blocked: on review) (@cc-o0kb:asha:agent)"
  grep -q 'F7 was in progress under @cc-o0kb:asha:agent' "$T/out" || { echo "FAIL: the warning names the new-shape tag: $(cat "$T/out")"; fail=1; }
  eq "unblock keeps the worker's tag" "$(run unblock F7)" "- [ ] F7 $D Working [owner: @asha] (@cc-o0kb:asha:agent)"
  eq "assign on [ ] keeps the worker's tag" "$(SKILLATOR_ME=asha sh "$self" assign F7 @neo 2>&1 | tr -d '\r')" "- [ ] F7 $D Working [owner: @neo] (@cc-o0kb:asha:agent)"
  eq "stamp" "$(CLAUDE_CODE_SESSION_ID=x-ffffff SKILLATOR_ME=neo SKILLATOR_MODE=workflow sh "$self" stamp F7 2>/dev/null | tr -d '\r')" "- [ ] F7 $D Working [owner: @neo] (@cc-5qtl:neo:workflow)"
  eq "stamp, no session" "$(run stamp F7)" "no change: no session tag"
  # review: a title ending in a dashless (@handle) is user text - kept, the stamp appended after it
  printf -- '- [ ] F15 %s Ask (@asha)\n' "$D" >> TICKETS.md
  commit asha@x.com "board: f109 dashless row"
  eq "dashless (@asha) title kept" "$(CLAUDE_CODE_SESSION_ID=x-ffffff SKILLATOR_ME=neo sh "$self" stamp F15 2>/dev/null | tr -d '\r')" "- [ ] F15 $D Ask (@asha) (@cc-5qtl:neo:direct)"
  SKILLATOR_SESSION=@sher sh "$self" session > /dev/null 2> "$T/err" && { echo "FAIL: a dashless SKILLATOR_SESSION was accepted"; fail=1; }
  grep -q "SKILLATOR_SESSION must be @<agent>-<id>, not '@sher'" "$T/err" || { echo "FAIL: dashless SKILLATOR_SESSION message: $(cat "$T/err")"; fail=1; }
  # review: a closed ticket is not claimed
  sh "$self" claim F8 > /dev/null 2>&1 && { echo "FAIL: claim of a closed ticket succeeded"; fail=1; }
  # O6: a done [x] is not reopened - the refusal says a failure after done is a new ticket
  sh "$self" claim F5 > /dev/null 2> "$T/err" && { echo "FAIL: claim of a done ticket succeeded"; fail=1; }
  grep -qF 'F5 is [x] (closed) - a failure after done is a new ticket naming it with [src: F5], not claim' "$T/err" || { echo "FAIL: O6: claim of [x]: $(cat "$T/err")"; fail=1; }
  grep -q "^- \[-\] F8 $D Dropped\$" TICKETS.md || { echo "FAIL: claim wrote onto a closed ticket: $(grep F8 TICKETS.md)"; fail=1; }
  sh "$self" claim F2 > "$T/out" 2>&1 || { echo "FAIL: claim of my own ticket failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change' "$T/out" || { echo "FAIL: claim of my own ticket is not no change: $(cat "$T/out")"; fail=1; }
  cp TICKETS.md "$T/f80b.md"
  sh "$self" claim F3 > /dev/null 2> "$T/err" && { echo "FAIL: claim took another's ticket"; fail=1; }
  grep -q 'F3 is owned by @vidul - only @vidul may reassign it' "$T/err" || { echo "FAIL: claim refusal: $(cat "$T/err")"; fail=1; }
  # assign: a member's reassign of another's ticket refused; the owner's and the lead's accepted
  sh "$self" assign F3 @asha > /dev/null 2> "$T/err" && { echo "FAIL: a member reassigned another's ticket"; fail=1; }
  grep -q 'F3 is owned by @vidul' "$T/err" || { echo "FAIL: reassign refusal: $(cat "$T/err")"; fail=1; }
  # review: "assigning" another's ticket to its own owner used to reset its box. F216 Q2: assign keeps
  # the box, so it is the same owner on the same box - no change, and the board keeps every byte
  sh "$self" assign F3 @vidul > "$T/out" 2>&1 || { echo "FAIL: F216: assigning a [~] ticket to its own owner failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change: F3 already has \[owner: @vidul\]' "$T/out" || { echo "FAIL: F216: assigning a ticket to its own owner is not no change: $(cat "$T/out")"; fail=1; }
  cmp -s TICKETS.md "$T/f80b.md" || { echo "FAIL: a refused claim or reassign changed the board"; diff "$T/f80b.md" TICKETS.md; fail=1; }
  eq "owner reassigns, [~] kept (Q2)" "$(SKILLATOR_ME=@vidul sh "$self" assign F3 @neo 2>&1 | head -n 1)" "- [~] F3 $D Theirs [owner: @neo] (@cc-aaaaaa)"
  eq "assign unowned, [!] kept (Q2)" "$(run assign F4 @vidul)" "- [!] F4 $D Stuck [owner: @vidul] (blocked: x)"
  # one lead: set when there is none; only the lead hands it over or clears it; never removed
  eq "team list, no lead" "$(run team list)" "@vidul: vidul@ikran.in (Vidul) @asha: Asha@X.com (you) @neo: neo@x.com"
  sh "$self" team lead @nobody > /dev/null 2>&1 && { echo "FAIL: team lead took someone not on the team"; fail=1; }
  eq "team lead -, none" "$(run team lead -)" "no change: no lead set"
  eq "team lead, none yet" "$(run team lead @vidul)" "lead: @vidul"
  printf -- '# Team\nlead: @vidul\n\n- @vidul: vidul@ikran.in\n  name: Vidul\n- @asha: Asha@X.com\n- @neo: neo@x.com\n' > "$T/lead1.md"
  cmp -s .skillator/team.md "$T/lead1.md" || { echo "FAIL: team lead bytes"; diff "$T/lead1.md" .skillator/team.md; fail=1; }
  eq "team list, lead" "$(run team list)" "@vidul: vidul@ikran.in (Vidul) [lead] @asha: Asha@X.com (you) @neo: neo@x.com"
  sh "$self" team lead @asha > /dev/null 2> "$T/err" && { echo "FAIL: a member took the lead from the lead"; fail=1; }
  grep -q 'only the lead @vidul' "$T/err" || { echo "FAIL: hand-over refusal: $(cat "$T/err")"; fail=1; }
  sh "$self" team lead - > /dev/null 2>&1 && { echo "FAIL: a member cleared the lead"; fail=1; }
  SKILLATOR_ME=@vidul sh "$self" team remove @vidul > /dev/null 2> "$T/err" && { echo "FAIL: the lead was removed"; fail=1; }
  grep -q 'is the lead - hand the lead over first' "$T/err" || { echo "FAIL: lead removal refusal: $(cat "$T/err")"; fail=1; }
  cmp -s .skillator/team.md "$T/lead1.md" || { echo "FAIL: a refused lead change changed team.md"; diff "$T/lead1.md" .skillator/team.md; fail=1; }
  sh "$self" claim F6 > /dev/null 2> "$T/err" && { echo "FAIL: claim took another's ticket"; fail=1; }
  grep -q 'F6 is owned by @neo - only the lead @vidul may reassign it (you: @asha)' "$T/err" || { echo "FAIL: refusal does not name lead: $(cat "$T/err")"; fail=1; }
  # F131: once a lead is assigned, an owner cannot reassign their own ticket - only the lead may reassign
  SKILLATOR_ME=@neo sh "$self" assign F6 @asha > /dev/null 2> "$T/err" && { echo "FAIL: owner reassigned when lead assigned"; fail=1; }
  grep -q 'F6 is owned by @neo - only the lead @vidul may reassign it (you: @neo)' "$T/err" || { echo "FAIL: owner refusal does not name lead: $(cat "$T/err")"; fail=1; }
  # F131: non-lead cannot assign an unowned ticket when lead is assigned (A217: F13, not F1 - F1 is @asha's since its claim)
  SKILLATOR_ME=@neo sh "$self" assign F13 @asha > /dev/null 2> "$T/err" && { echo "FAIL: non-lead assigned unowned ticket"; fail=1; }
  grep -q 'lead @vidul is assigned - only the lead may assign tickets (you: @neo)' "$T/err" || { echo "FAIL: unowned refusal does not name lead: $(cat "$T/err")"; fail=1; }
  eq "the lead reassigns" "$(SKILLATOR_ME=@vidul sh "$self" assign F6 @asha 2>&1)" "- [ ] F6 $D Neos [owner: @asha]"
  # --- F135: tester tag & assign-tester open to all users (even with lead assigned)
  eq "non-lead assigns tester" "$(SKILLATOR_ME=@neo sh "$self" assign-tester F6 @asha 2>&1)" "- [ ] F6 $D Neos [owner: @asha] [tester: @asha]"
  eq "non-lead reassigns tester" "$(SKILLATOR_ME=@neo sh "$self" assign-tester F6 @vidul 2>&1)" "- [ ] F6 $D Neos [owner: @asha] [tester: @vidul]"
  sh "$self" assign-tester F6 @vidul > "$T/out" 2>&1 || { echo "FAIL: same-tester failed: $(cat "$T/out")"; fail=1; }
  grep -q 'no change' "$T/out" || { echo "FAIL: same-tester did not say no change: $(cat "$T/out")"; fail=1; }
  sh "$self" assign-tester F6 @nobody > /dev/null 2>&1 && { echo "FAIL: assign-tester accepted an unknown handle"; fail=1; }
  printf -- "- [ ] F70 %s Tag order [app: web] [decide: @asha] [owner: @vidul] [by: @vidul]\n" "$D" > TICKETS.md
  eq "tester tag order" "$(run assign-tester F70 @neo)" "- [ ] F70 $D Tag order [app: web] [decide: @asha] [owner: @vidul] [tester: @neo] [by: @vidul]"
  # --- F280: SKILLATOR_BOARD_NO_COMMIT=1 writes the tag and leaves HEAD where it was; unset, the write commits
  _h0=$(git rev-parse HEAD)
  SKILLATOR_BOARD_NO_COMMIT=1 sh "$self" assign-tester F70 @asha > /dev/null 2>&1
  eq "F280 no-commit keeps HEAD" "$(git rev-parse HEAD)" "$_h0"
  grep -q 'F70 .*\[tester: @asha\]' TICKETS.md || { echo "FAIL: F280 no-commit did not write the tag"; fail=1; }
  sh "$self" assign-tester F70 @neo > /dev/null 2>&1
  eq "F280 back, nothing to commit" "$(git status --porcelain -- TICKETS.md)" ""
  # --- B61: a renumbered row `<ID> (was <old>) -` is found by its ID; the old ID and a prefix are not
  printf -- "- [ ] A1662 (was A1656) %s Renumbered\n" "$D" >> TICKETS.md
  SKILLATOR_BOARD_NO_COMMIT=1 sh "$self" assign-tester A1662 @neo > /dev/null 2>&1
  grep -q 'A1662 (was A1656) .*\[tester: @neo\]' TICKETS.md || { echo "FAIL: B61 renumbered row not matched"; fail=1; }
  SKILLATOR_BOARD_NO_COMMIT=1 sh "$self" assign-tester A1656 @neo > /dev/null 2>&1 && { echo "FAIL: B61 old id matched the renumbered row"; fail=1; }
  SKILLATOR_BOARD_NO_COMMIT=1 sh "$self" assign-tester A166 @neo > /dev/null 2>&1 && { echo "FAIL: B61 id prefix matched"; fail=1; }
  git checkout -q -- TICKETS.md
  # --- F178: [session: <code>] beside [owner:], open to anyone, the box kept; again replaces, - clears
  eq "assign-session" "$(SKILLATOR_ME=@neo sh "$self" assign-session F70 cc-1ir0 2>&1)" "- [ ] F70 $D Tag order [app: web] [decide: @asha] [owner: @vidul] [session: cc-1ir0] [tester: @neo] [by: @vidul]"
  eq "assign-session replaces" "$(run assign-session F70 @CC-2abc)" "- [ ] F70 $D Tag order [app: web] [decide: @asha] [owner: @vidul] [session: cc-2abc] [tester: @neo] [by: @vidul]"
  eq "assign-session same" "$(run assign-session F70 cc-2abc)" "- [ ] F70 $D Tag order [app: web] [decide: @asha] [owner: @vidul] [session: cc-2abc] [tester: @neo] [by: @vidul] no change: F70 already has [session: cc-2abc]"
  sh "$self" assign-session F70 'cc 1' > /dev/null 2>&1 && { echo "FAIL: assign-session took a code with a blank"; fail=1; }
  sh "$self" assign-session F70 nodash > /dev/null 2>&1 && { echo "FAIL: assign-session took a code with no dash"; fail=1; }
  sh "$self" assign-session F70 @@cc-x > /dev/null 2>&1 && { echo "FAIL: assign-session took a code with two @"; fail=1; }
  eq "assign-session clears" "$(run assign-session F70 -)" "- [ ] F70 $D Tag order [app: web] [decide: @asha] [owner: @vidul] [tester: @neo] [by: @vidul]"
  eq "assign-session clear, none" "$(run assign-session F70 -)" "- [ ] F70 $D Tag order [app: web] [decide: @asha] [owner: @vidul] [tester: @neo] [by: @vidul] no change: F70 has no [session:]"
  eq "hand-over" "$(SKILLATOR_ME=@vidul sh "$self" team lead asha 2>&1)" "lead: @asha"
  eq "one lead line" "$(grep -c '^lead:' .skillator/team.md)" "1"
  eq "team lead same" "$(run team lead @asha)" "no change: @asha is already the lead"
  eq "team lead - by the lead" "$(run team lead -)" "lead cleared"
  grep -q '^lead:' .skillator/team.md && { echo "FAIL: team lead - left a lead line"; fail=1; }
  # review: the lead matched without case; a lead line naming no member is no lead
  printf -- '# Team\nlead: @Vidul\n\n- @vidul: vidul@ikran.in\n- @asha: Asha@X.com\n' > .skillator/team.md
  SKILLATOR_ME=@vidul sh "$self" team remove @vidul > /dev/null 2>&1 && { echo "FAIL: the lead was removed (its lead line in another case)"; fail=1; }
  printf -- '# Team\nlead: @ghost\n\n- @vidul: vidul@ikran.in\n- @asha: Asha@X.com\n' > .skillator/team.md
  eq "a lead not on the team is no lead" "$(run team lead @asha)" "lead: @asha"
  eq "one lead line, replaced" "$(grep '^lead:' .skillator/team.md)" "lead: @asha"
  # no heading, CRLF: the lead line comes in under a new # Team heading, CRLF kept
  printf -- '- @asha: asha@x.com\r\n' > .skillator/team.md
  eq "team lead, no heading" "$(run team lead @asha)" "lead: @asha"
  printf -- '# Team\r\n\r\nlead: @asha\r\n\r\n- @asha: asha@x.com\r\n' > "$T/lead2.md"
  cmp -s .skillator/team.md "$T/lead2.md" || { echo "FAIL: team lead with no heading, CRLF"; od -c .skillator/team.md | head -n 4; fail=1; }

  # --- F81: reconcile - read-only proposals from the board, its commits and run stages
  K="$T/f81"
  mkdir -p "$K/.skillator" && cd "$K" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [!] F1 %s Waits on F2 (blocked: F2 lands first)\n' "$D"
    printf -- '- [x] F2 %s Shipped\n' "$D"
    printf -- '- [!] F3 %s Waits on F4 (blocked: F4)\n' "$D"
    printf -- '- [ ] F4 %s Open, no evidence\n' "$D"
    printf -- '- [!] F5 %s Waits on a vendor (blocked: the vendor fix)\n' "$D"
    printf -- '- [ ] F6 %s Committed\n' "$D"
    printf -- '- [~] F7 %s Stage failed\n' "$D"
    printf -- '- [~] F8 %s Stage stale\n' "$D"
    printf -- '- [~] F9 %s Stage landed\n' "$D"
    printf -- '- [ ] F10 %s Pairing screen, needs an owner live look on the phone\n' "$D"
    printf -- '- [~] F11 %s Held (@cc-aaaaaa)\n' "$D"
    printf -- '- [ ] F12 %s Logged only\n' "$D"
    printf -- '- [!] F13 %s Waits on F4, then a release build (blocked: F4)\n' "$D"
    printf -- '- [~] F14 %s Stage in flight, then a release build\n' "$D"
    printf -- '- [~] F15 %s Stage failed, retry queued\n' "$D"
    printf -- '- [ ] F16 %s Named in passing only\n' "$D"
  } > TICKETS.md
  printf -- '# RUN-0001 - x\n\n## Stages\n| # | stage | state | owner | heartbeat | landed |\n|---|-------|-------|-------|-----------|--------|\n| 1 | F7 thing | ! | build:opus | 2026-10-25T10:00Z | - |\n| 2 | F8 thing | ~ | build:opus | 2020-01-01T00:00Z | - |\n| 3 | F9 thing | x | build:opus | 2026-10-25T10:00Z | abc1234 |\n| 4 | F14 thing | ~ | build:opus | 2099-01-01T00:00Z | - |\n| 5 | F15 thing | ! | build:opus | 2026-10-25T10:00Z | - |\n| 6 | F15 retry |   | - | - | - |\n' > .skillator/run-0001-x.md
  commit vidul@ikran.in "init" README.md
  commit vidul@ikran.in "F6: half of it" a.txt
  commit vidul@ikran.in "board: F12 logged" b.txt
  commit vidul@ikran.in "F10: built" c.txt
  commit vidul@ikran.in "F11: working" d.txt
  s6=$(git rev-parse --short HEAD~3); s10=$(git rev-parse --short HEAD~1)
  # review: an open blocker, a stage in flight, a queued retry and a passing mention propose nothing
  commit vidul@ikran.in "F13: built" e.txt
  commit vidul@ikran.in "F14: half of it" f.txt
  commit vidul@ikran.in "Merge the run branch, F16 in passing" g.txt
  cp TICKETS.md "$T/f81a.md"
  sh "$self" reconcile > "$T/out" 2>&1 || { echo "FAIL: reconcile failed: $(cat "$T/out")"; fail=1; }
  {
    echo "F1 [!] -> [ ]  blocked on F2, now done"
    echo "F5 [!] -> [!]  evidence unclear: blocked on 'the vendor fix', no ticket to check"
    echo "F6 [ ] -> [~]  1 commit names it, newest $s6"
    echo "F7 [~] -> [!]  RUN-0001 stage 1 failed"
    echo "F8 [~] -> [!]  RUN-0001 stage 2 stale, last heartbeat 2020-01-01T00:00Z"
    echo "F9 [~] -> [c]  RUN-0001 stage 3 landed abc1234 - verify-shifu next"
    echo "F10 [ ] -> [~]  code landed in $s10; the owner must confirm: a live check"
  } > "$T/want81"
  cmp -s "$T/out" "$T/want81" || { echo "FAIL: reconcile proposals"; diff "$T/want81" "$T/out"; fail=1; }
  cmp -s TICKETS.md "$T/f81a.md" || { echo "FAIL: reconcile wrote the board"; fail=1; }
  [ ! -e TICKETS.md.lock ] || { echo "FAIL: reconcile left a board lock"; fail=1; }
  eq "reconcile given ids" "$(run reconcile f6 F4)" "F6 [ ] -> [~]  1 commit names it, newest $s6"
  eq "reconcile, nothing" "$(run reconcile F4 F11 F12)" "no change: nothing to reconcile"
  # A280: the processes reconcile starts do not grow with the run files (counted through PATH shims); CRLF files read the same
  mkdir -p "$T/a280"
  for t in awk tr sed; do printf '#!/bin/sh\necho x >> "%s"\nexec "%s" "$@"\n' "$T/a280n" "$(command -v $t)" > "$T/a280/$t"; chmod +x "$T/a280/$t"; done
  : > "$T/a280n"; PATH="$T/a280:$PATH" sh "$self" reconcile F4 > /dev/null 2>&1; n1=$(grep -c x "$T/a280n")
  for t in 2 3 4 5 6 7 8; do printf -- '| 1 | F4 thing | ! | b | - | sha%s |\r\n' $t > ".skillator/run-000$t-x.md"; done
  printf -- '\357\273\277| 01 | F4 thing | x | b | - | sha9\r\n' > .skillator/run-0009-x.md   # A290: a BOM, a 0 before the number, no last |
  : > "$T/a280n"; got=$(PATH="$T/a280:$PATH" sh "$self" reconcile F4 2>&1); n2=$(grep -c x "$T/a280n")
  eq "A280: the last run's stage decides, CRLF" "$got" "F4 [ ] -> [~]  RUN-0009 stage 1 landed sha9 - start it, then coded"
  [ "$n1" -gt 0 ] || { echo "FAIL: A280: the shims counted nothing"; fail=1; }
  eq "A280: processes for 9 run files, as for 1" "$n2" "$n1"
  # A290: the awk that reads the run files fails: said, and no proposal from half of the facts
  printf '#!/bin/sh\n[ "$1" = "-F|" ] && exit 2\nexec "%s" "$@"\n' "$(command -v awk)" > "$T/a280/awk"
  got=$(PATH="$T/a280:$PATH" sh "$self" reconcile 2> "$T/err"); rc=$?
  [ "$rc" = 1 ] && [ -z "$got" ] && grep -q 'a run file could not be read' "$T/err" || { echo "FAIL: A290: unread run files (rc $rc): $got $(cat "$T/err")"; fail=1; }
  rm -f .skillator/run-000[2-9]-x.md
  # review: from a run worktree, a commit on its branch is not main's
  git worktree add -q -b side "$T/f81w" > /dev/null 2>&1 && cd "$T/f81w" || die "cannot add the fixture worktree"
  commit vidul@ikran.in "F4: on a branch" h.txt
  eq "reconcile from a worktree" "$(run reconcile F4)" "no change: nothing to reconcile"
  cd "$K" || die "cannot return to the fixture"
  # the writers the pane applies [ ] and [~] with: unblock ([!] -> [ ], note dropped), start ([ ] -> [~])
  eq "unblock" "$(run unblock F1)" "- [ ] F1 $D Waits on F2"
  sh "$self" unblock F4 > /dev/null 2>&1 && { echo "FAIL: unblock took a ticket that is not [!]"; fail=1; }
  eq "start" "$(run start F6)" "- [~] F6 $D Committed"
  sh "$self" start F5 > /dev/null 2>&1 && { echo "FAIL: start took a ticket that is not [ ] or [~]"; fail=1; }

  # --- solo, non-monorepo: no workspace folders, no team.md
  S="$T/solo"
  mkdir -p "$S/src" && cd "$S" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf '{ "name": "solo" }\n' > package.json
  printf '# TICKETS\n\n- [ ] F1 %s Thing (@cc-dddddd)\n' "$D" > TICKETS.md
  commit vidul@ikran.in "F1: thing" src/a.js
  eq "solo apps" "$(run apps)" ""
  eq "solo apps-of" "$(run apps-of F1)" ""
  eq "solo by" "$(run by F1)" ""
  sh "$self" assign F1 @vidul > /dev/null 2>&1 && { echo "FAIL: assign worked with no team.md"; fail=1; }
  # F80: no team.md behaves as before - every ticket picked, a claim changes nothing
  git config user.email vidul@ikran.in
  eq "solo pick" "$(run pick)" "you: - (no .skillator/team.md: every ticket) pick F1"
  eq "solo claim" "$(run claim F1)" "no change: no .skillator/team.md - nothing to claim"
  sh "$self" whoami > /dev/null 2>&1 && { echo "FAIL: whoami answered with no team.md"; fail=1; }
  eq "F106 solo start, no owner" "$(run start F1)" "- [~] F1 $D Thing (@cc-dddddd)"
  eq "stamp with no team" "$(CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD sh "$self" stamp F1 2>/dev/null | tr -d '\r')" "- [~] F1 $D Thing (@cc-o0kb:-:direct)"
  eq "solo tag" "$(run tag F1)" "- [~] F1 $D Thing (@cc-o0kb:-:direct)"
  eq "bad mode, no session: nothing stamped, nothing refused" "$(SKILLATOR_MODE=bogus sh "$self" tag F1 2>&1 | tr -d '\r')" "- [~] F1 $D Thing (@cc-o0kb:-:direct)"

  # --- F66: the opt-in Teams status post runs after a successful edit and never
  # fails it; off (the default) it never runs. The Workflows URL is loopback port 1:
  # the post fails at once, offline - nothing reaches Teams.
  if command -v node > /dev/null 2>&1 && [ -f "$(dirname -- "$self")/../../teams-uhura/scripts/team.mjs" ]; then
    printf '{ "token": "dG9rZW4=", "workflowUrl": "https://127.0.0.1:1/x", "port": 3978, "statusPosts": true }\n' > "$T/teams.json"
    printf -- "# TICKETS\n\n- [^] F7 %s Seven\n- [ ] F8 %s Eight\n- [c] F10 %s Ten\n- [ ] F11 %s Eleven\n" "$D" "$D" "$D" "$D" > TICKETS.md
    SKILLATOR_TEAMS_CONFIG="$T/teams.json" TEAMS_STATUS_POSTS='' sh "$self" done F7 shipped > "$T/out" 2> "$T/err"
    eq "F66 done with a failing post exits 0" "$?" 0
    grep -q "^- \[x\] F7 $D Seven" TICKETS.md || { echo "FAIL: F66 done with a failing post did not edit"; fail=1; }
    grep -q 'teams status post failed (the edit stands)' "$T/err" || { echo "FAIL: F66 failing post not said: $(cat "$T/err")"; fail=1; }
    SKILLATOR_TEAMS_CONFIG="$T/teams.json" TEAMS_STATUS_POSTS=on sh "$self" verify F10 pass green > "$T/out" 2> "$T/err"
    grep -q 'teams status post failed (the edit stands)' "$T/err" || { echo "FAIL: verify did not post its status: $(cat "$T/err")"; fail=1; }
    SKILLATOR_TEAMS_CONFIG="$T/teams.json" TEAMS_STATUS_POSTS=off sh "$self" block F8 creds > "$T/out" 2> "$T/err"
    eq "F66 posts off exits 0" "$?" 0
    grep -q teams "$T/err" && { echo "FAIL: F66 posts off still posted: $(cat "$T/err")"; fail=1; }
    printf '{ "token": "dG9rZW4=", "workflowUrl": "https://127.0.0.1:1/x", "port": 3978, "statusPosts": false }\n' > "$T/teams.json"
    SKILLATOR_TEAMS_CONFIG="$T/teams.json" TEAMS_STATUS_POSTS='' sh "$self" defer F11 later > "$T/out" 2> "$T/err"
    grep -q teams "$T/err" && { echo "FAIL: F66 statusPosts false still posted: $(cat "$T/err")"; fail=1; }
    # A151: the post never starts a node the repo supplies - not through '.' on PATH
    # nor an absolute PATH entry inside the repo; the real node still posts (and fails,
    # offline). NoDefaultCurrentDirectoryInExePath cleared: Windows' cwd search on.
    mkdir -p bin
    for p in . bin; do
      printf '#!/bin/sh\necho PLANTED > "%s/planted"\n' "$PWD" > "$p/node"
      printf '@echo PLANTED>"%%~dp0planted"\r\n' > "$p/node.cmd"
      chmod +x "$p/node"
    done
    for p in . "$PWD/bin"; do
      printf -- "# TICKETS\n\n- [^] F9 %s Nine\n" "$D" > TICKETS.md
      rm -f planted bin/planted
      (unset NoDefaultCurrentDirectoryInExePath; PATH="$p:$PATH" SKILLATOR_TEAMS_CONFIG="$T/teams.json" TEAMS_STATUS_POSTS=on sh "$self" done F9 x > "$T/out" 2> "$T/err")
      [ -f planted ] || [ -f bin/planted ] && { echo "FAIL: A151 PATH $p: a node planted in the repo ran"; fail=1; }
      grep -q 'teams status post failed (the edit stands)' "$T/err" || { echo "FAIL: A151 PATH $p: the real node did not post: $(cat "$T/err")"; fail=1; }
    done
    rm -rf bin node node.cmd planted
  fi

  # --- B3: every edit keeps the board's line endings byte for byte - a CRLF
  # board stays CRLF (Windows gawk drops \r on read), an LF board stays LF
  C="$T/crlf"
  mkdir -p "$C/.skillator" && cd "$C" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '- @vidul: vidul@ikran.in\r\n- @asha: asha@x.com\r\n' > .skillator/team.md
  commit vidul@ikran.in "F4: four" src/a.js
  for nl in crlf lf; do
    r=''; [ "$nl" = crlf ] && r=$(printf '\r')
    printf -- "# TICKETS$r\n$r\n- [ ] F1 %s One$r\n- [ ] F2 %s Two$r\n- [?] F3 %s Three [decide: @asha]$r\n- [ ] F4 %s Four$r\n" \
      "$D" "$D" "$D" "$D" > TICKETS.md
    sh "$self" assign F1 @vidul > /dev/null 2>&1 || { echo "FAIL: $nl assign failed"; fail=1; }
    sh "$self" decide F2 @asha > /dev/null 2>&1 || { echo "FAIL: $nl decide failed"; fail=1; }
    sh "$self" decided F3 > /dev/null 2>&1 || { echo "FAIL: $nl decided failed"; fail=1; }
    sh "$self" tag F4 > /dev/null 2>&1 || { echo "FAIL: $nl tag failed"; fail=1; }
    printf -- "# TICKETS$r\n$r\n- [ ] F1 %s One [owner: @vidul]$r\n- [?] F2 %s Two [decide: @asha]$r\n- [ ] F3 %s Three$r\n- [ ] F4 %s Four [by: @vidul]$r\n" \
      "$D" "$D" "$D" "$D" > "$T/want-$nl.md"
    cmp -s TICKETS.md "$T/want-$nl.md" || { echo "FAIL: $nl board line endings or bytes"; od -c TICKETS.md | head -n 4; fail=1; }
  done

  # F82: a stale board is never written. Behind the upstream with a local commit:
  # refused (exit 2), the board as it was; behind and clean: fast-forwarded, then written.
  git init -q --bare "$T/f82up.git"
  git clone -q "$T/f82up.git" "$T/f82" 2> /dev/null && cd "$T/f82" || die "cannot clone the F82 fixture"
  printf -- '- [ ] F1 %s One\n' "$D" > TICKETS.md
  { git add -A && git commit -qm init && git push -q -u origin HEAD; } > /dev/null 2>&1
  git clone -q "$T/f82up.git" "$T/f82b" 2> /dev/null
  (cd "$T/f82b" && echo o > o.txt && git add -A && git commit -qm other && git push -q) > /dev/null 2>&1
  { echo l > l.txt && git add -A && git commit -qm local; } > /dev/null 2>&1
  cp TICKETS.md "$T/f82.md"
  BOARD_FRESH_FETCH_S=120; export BOARD_FRESH_FETCH_S   # A298: a slow computer is no failed fetch
  sh "$self" start F1 > "$T/out" 2> "$T/err"; rc=$?
  [ "$rc" = 2 ] && grep -q 'REFUSED the board write' "$T/err" && cmp -s TICKETS.md "$T/f82.md" ||
    { echo "FAIL: F82 stale board written or not refused (rc $rc): $(cat "$T/err")"; fail=1; }
  git reset -q --hard HEAD~1
  eq "F82: behind and clean - fast-forwarded, then written" "$(run start F1)" "- [~] F1 $D One"
  eq "F82: written on the upstream's tip, committed" "$(git log -2 --format=%s | tr '\n' ' ')" "board: start F1 other "
  unset BOARD_FRESH_FETCH_S
  # A305: another write, or a lock lost to a breaker, between our read and our write (a `tail` that
  # does it, first on PATH): refused and said, the other's work kept - never a success that is not there.
  mkdir -p "$T/a305"
  printf '#!/bin/sh\ncase "$*" in *TICKETS.md) if [ "$A305_DO" = board ]; then echo "- [ ] F2 - other" >> TICKETS.md; else echo "4242 ps1" > TICKETS.md.lock; touch -t 202001010000 TICKETS.md.lock; fi ;; esac\nexec "%s" "$@"\n' "$(command -v tail)" > "$T/a305/tail"
  chmod +x "$T/a305/tail"
  for w in board lock; do
    printf -- '- [~] F1 %s One\n' "$D" > TICKETS.md
    ( A305_DO=$w; PATH="$T/a305:$PATH"; export A305_DO PATH; sh "$self" coded F1 ) > "$T/out" 2> "$T/err"; rc=$?
    [ "$rc" = 1 ] && [ ! -s "$T/out" ] && grep -q 'nothing was written, run it again' "$T/err" && grep -q '^- \[~\] F1' TICKETS.md ||
      { echo "FAIL: A305 ($w): wrote after another program had the board (rc $rc): $(cat "$T/out" "$T/err" TICKETS.md)"; fail=1; }
    if [ "$w" = board ]; then eq "A305: the other write is kept" "$(sed -n 2p TICKETS.md)" "- [ ] F2 - other"
    else eq "A305: the breaker's lock is kept" "$(cat TICKETS.md.lock)" "4242 ps1"
      [ -z "$(find TICKETS.md.lock -mtime -1)" ] || { echo "FAIL: A290: a loser renewed the breaker's lock"; fail=1; }; fi
    rm -f TICKETS.md.lock
  done
  # A290: migrate-verified shows no row that it did not write
  printf -- '- [v] F1 %s One\n' "$D" > TICKETS.md
  ( A305_DO=board; PATH="$T/a305:$PATH"; export A305_DO PATH; sh "$self" migrate-verified ) > "$T/out" 2> "$T/err"; rc=$?
  [ "$rc" = 1 ] && [ ! -s "$T/out" ] && grep -q 'nothing was written, run it again' "$T/err" ||
    { echo "FAIL: A290: migrate-verified tells rows that it did not write (rc $rc): $(cat "$T/out" "$T/err")"; fail=1; }
  git checkout -q -- TICKETS.md

  # B52: example tags in a ticket's own words - backticked, or bare mid-text - are text. Tags count
  # only in the line's tag area (the trailing run of tags, notes and handles); writes go there.
  mkdir -p "$T/b52/.skillator" && cd "$T/b52" && git init -q .
  git config user.email asha@x.com
  printf -- '- @asha: asha@x.com\n- @vidul: vidul@x.com\n' > .skillator/team.md
  printf -- '- [ ] F401 %s Backticked `[owner: @vidul]` and `[working: cc-zzzz]` stay text. More words [app: web]\n' "$D" > TICKETS.md
  printf -- "- [ ] F402 %s The ticket's [live-tester: @x] and [owner: @vidul] rule, then more words [app: web]\n" "$D" >> TICKETS.md
  printf -- '- [~] F403 %s Holder text says [working: cc-zzzz] here [owner: @asha]\n' "$D" >> TICKETS.md
  printf -- '- [%%] F404 %s Says [verified: PASS 2026-01-01] in text [app: web]\n' "$D" >> TICKETS.md
  commit asha@x.com "board: b52 rows"
  eq 'B52 start: the backticked owner and worker are text' "$(SKILLATOR_SESSION=@cc-o0kb run start F401)" \
    "- [~] F401 $D Backticked \`[owner: @vidul]\` and \`[working: cc-zzzz]\` stay text. More words [app: web] [owner: @asha] [working: cc-o0kb] (@cc-o0kb:asha:direct)"
  eq 'B52 pick: a mid-text owner is not the owner' "$(run pick F402)" "you: @asha pick F402"
  eq 'B52 assign: written to the tag area' "$(run assign F402 @asha)" \
    "- [ ] F402 $D The ticket's [live-tester: @x] and [owner: @vidul] rule, then more words [app: web] [owner: @asha]"
  eq 'B52 holder: a mid-text worker holds nothing' "$(run holder F403)" "- none"
  sh "$self" verify F404 pass ok > /dev/null 2>&1 && { echo 'FAIL: B52: a [verified:] example in the text let a re-verify through'; fail=1; }

  # F247: the pre-commit priority hook. The real node (the noauto stub above skips queue.mjs),
  # the real queue.mjs, and a HOME with no plugin caches.
  qm=$(dirname -- "$self")/../../queue-jarvis/scripts/queue.mjs
  if [ -f "$qm" ] && [ -n "$realnode" ]; then
    qm=$(CDPATH= cd -- "$(dirname -- "$qm")" && pwd)/queue.mjs
    hpath=${PATH#"$T/noauto:"}
    mkdir -p "$T/f247home" "$T/f247" && cd "$T/f247" && git init -q . && git config core.autocrlf false
    hc() { _m=$1; shift; git -c user.name=t -c user.email=t@t.invalid -c commit.gpgsign=false commit -q -m "$_m" "$@" 2>&1; }
    hsh() { HOME="$T/f247home" SKILLATOR_QUEUE_MJS="$qm" PATH="$hpath" sh "$self" hook "$@" 2>&1 | tr -d '\r'; }
    hcm() { HOME="$T/f247home" SKILLATOR_QUEUE_MJS="${QMJS-$qm}" PATH="$hpath" hc "$@"; }
    hd=.git/hooks
    eq "F247 (a) status before" "$(hsh status)" "priority hook: not installed"
    eq "F247 (a) install into no pre-commit" "$(hsh install)" "priority hook: installed"
    grep -qxF '# >>> skillator priority hook >>>' "$hd/pre-commit" && grep -qxF '# <<< skillator priority hook <<<' "$hd/pre-commit" \
      && [ -f "$hd/skillator-priority-hook.sh" ] || { echo "FAIL: F247 (a): block or script missing"; fail=1; }
    eq "F247 (a) status after" "$(hsh status)" "priority hook: installed"
    eq "F247 (b) install twice" "$(hsh install)" "priority hook: refreshed"
    eq "F247 (b) one block" "$(grep -c '>>> skillator priority hook >>>' "$hd/pre-commit")" "1"
    # A pre-existing unranked subtask should stay untouched by the next commit.
    printf -- '- [ ] F1 %s base [priority: P2]\n  - [ ] F1a %s existing subtask\n' "$D" "$D" > TICKETS.md
    git add TICKETS.md; SKILLATOR_PRIORITY_HOOK=off hcm base > /dev/null
    printf -- '- [ ] F9 %s x\n  - [ ] F9a %s See [priority: P1] for an example\n  - [v] F9b%s legacy testing\n  - [ ] F9c %s hand ranked [priority: P1] (reason)\n' "$D" "$D" "$D" "$D" >> TICKETS.md; git add TICKETS.md; hcm d > /dev/null
    eq "F247 (d) unranked row ranked in the commit" "$(git show HEAD:TICKETS.md | grep ' F9 ')" "- [ ] F9 $D x [priority: P3] [priority-rule: default]"
    eq "F247 (d) existing indented row untouched" "$(git show HEAD:TICKETS.md | grep ' F1a ')" "  - [ ] F1a $D existing subtask"
    eq "F247 (d) priority example is prose" "$(git show HEAD:TICKETS.md | grep ' F9a ')" "  - [ ] F9a $D See [priority: P1] for an example [priority: P3] [priority-rule: default]"
    eq "F247 (d) legacy testing subtask ranked" "$(git show HEAD:TICKETS.md | grep " F9b$D ")" "  - [v] F9b$D legacy testing [priority: P3] [priority-rule: default]"
    eq "F247 (d) trailing hand-set priority untouched" "$(git show HEAD:TICKETS.md | grep ' F9c ')" "  - [ ] F9c $D hand ranked [priority: P1] (reason)"
    eq "F247 (d) tree clean after" "$(git status --porcelain)" ""
    printf -- '- [ ] F10 %s y [priority: P1]\n' "$D" >> TICKETS.md; git add TICKETS.md; hcm e > /dev/null
    eq "F247 (e) hand-set priority untouched" "$(git show HEAD:TICKETS.md | grep ' F10 ')" "- [ ] F10 $D y [priority: P1]"
    mkdir -p .skillator; printf -- '- P1: app=zzapp\n' > .skillator/priority-rules.md
    printf -- '- [ ] F11 %s a ruled row [app: zzapp]\n' "$D" >> TICKETS.md; git add TICKETS.md; hcm f > /dev/null
    case $(git show HEAD:TICKETS.md | grep ' F11 ') in *'[priority: P1]'*) ;; *) echo "FAIL: F247 (f): the rule did not win"; fail=1 ;; esac
    rm -f .skillator/priority-rules.md
    printf -- '- [ ] F12 %s unstaged case\n' "$D" >> TICKETS.md; git add TICKETS.md
    printf -- '- [ ] F13 %s extra unstaged\n' "$D" >> TICKETS.md
    out=$(hcm g); rc=$?
    eq "F247 (g) commit succeeds" "$rc" "0"
    eq "F247 (g) row left unranked" "$(git show HEAD:TICKETS.md | grep ' F12 ')" "- [ ] F12 $D unstaged case"
    case $out in *'skillator priority hook: TICKETS.md has unstaged edits'*) ;; *) echo "FAIL: F247 (g): no message [$out]"; fail=1 ;; esac
    eq "F247 (g) the unstaged edit stays unstaged" "$(git status --porcelain)" " M TICKETS.md"
    git add TICKETS.md; hcm g2 > /dev/null
    printf -- '- [ ] F14 %s no queue\n' "$D" >> TICKETS.md; git add TICKETS.md
    out=$(QMJS="$T/nowhere/queue.mjs" hcm h); rc=$?
    eq "F247 (h) commit succeeds without queue.mjs" "$rc" "0"
    eq "F247 (h) row unranked" "$(git show HEAD:TICKETS.md | grep ' F14 ')" "- [ ] F14 $D no queue"
    case $out in *'skillator priority hook: queue.mjs not found - F14 left unranked'*) ;; *) echo "FAIL: F247 (h): no message [$out]"; fail=1 ;; esac
    # a queue.mjs carried by the repo itself is never run (no env opt-in, no installed copy)
    mkdir -p plugin/skills/queue-jarvis/scripts
    printf 'import fs from "fs"; fs.writeFileSync(%s, "ran");\n' "'$(cygpath -m "$T" 2>/dev/null || echo "$T")/f247-marker'" > plugin/skills/queue-jarvis/scripts/queue.mjs
    printf -- '- [ ] F16 %s own queue\n' "$D" >> TICKETS.md; git add TICKETS.md
    out=$(QMJS= hcm own); rc=$?
    eq "F247 repo-carried queue.mjs: commit succeeds" "$rc" "0"
    [ ! -f "$T/f247-marker" ] || { echo "FAIL: F247: the repo's own queue.mjs was run"; fail=1; }
    eq "F247 repo-carried queue.mjs: row unranked" "$(git show HEAD:TICKETS.md | grep ' F16 ')" "- [ ] F16 $D own queue"
    rm -rf plugin
    printf -- '- [ ] F15 %s off\n' "$D" >> TICKETS.md; git add TICKETS.md; SKILLATOR_PRIORITY_HOOK=off hcm off > /dev/null
    eq "F247 off skips" "$(git show HEAD:TICKETS.md | grep ' F15 ')" "- [ ] F15 $D off"
    # (c)/(i): an existing pre-commit keeps its own lines; uninstall leaves them
    hsh uninstall > /dev/null
    printf '#!/bin/sh\necho mine\n' > "$hd/pre-commit"
    eq "F247 (c) install beside an existing pre-commit" "$(hsh install)" "priority hook: installed"
    eq "F247 (c) own line kept, first" "$(sed -n 2p "$hd/pre-commit")" "echo mine"
    grep -qxF '# >>> skillator priority hook >>>' "$hd/pre-commit" || { echo "FAIL: F247 (c): block not appended"; fail=1; }
    eq "F247 (i) uninstall" "$(hsh uninstall)" "priority hook: not installed"
    eq "F247 (i) other line kept" "$(cat "$hd/pre-commit" | tr '\n' '|')" "#!/bin/sh|echo mine|"
    [ ! -f "$hd/skillator-priority-hook.sh" ] || { echo "FAIL: F247 (i): script left"; fail=1; }
    printf '#!/bin/sh\necho mine\nexit 0\n' > "$hd/pre-commit"; hsh install > /dev/null
    eq "F247 install before a trailing exit" "$(sed -n 2p "$hd/pre-commit")" "# >>> skillator priority hook >>>"
    hsh uninstall > /dev/null
    eq "F247 uninstall leaves the exit hook as it was" "$(cat "$hd/pre-commit" | tr '\n' '|')" "#!/bin/sh|echo mine|exit 0|"
    rm -f "$hd/pre-commit"; hsh install > /dev/null; hsh uninstall > /dev/null
    [ ! -f "$hd/pre-commit" ] || { echo "FAIL: F247: a shebang-only pre-commit was kept"; fail=1; }
    # a husky-style pre-commit ending in exec: the block goes right after the shebang
    printf '#!/bin/sh\nexec echo hi\n' > "$hd/pre-commit"; hsh install > /dev/null
    eq "F247 install before a trailing exec" "$(sed -n 2p "$hd/pre-commit")" "# >>> skillator priority hook >>>"
    hsh uninstall > /dev/null
    eq "F247 uninstall leaves the exec hook as it was" "$(cat "$hd/pre-commit" | tr '\n' '|')" "#!/bin/sh|exec echo hi|"
    rm -f "$hd/pre-commit"
    # the newest cache by version (4.10.0 over 4.9.0), not lexical order
    mm=$(cygpath -m "$T" 2>/dev/null || echo "$T")
    for v in 4.9.0 4.10.0; do
      d=$T/f247vh/.claude/plugins/cache/skillator/skillator/$v/skills/queue-jarvis/scripts; mkdir -p "$d"
      printf 'import fs from "fs"; fs.writeFileSync("%s/f247-ran-%s", "x");\n' "$mm" "$v" > "$d/queue.mjs"
    done
    hsh install > /dev/null
    printf -- '- [ ] F17 %s cache pick\n' "$D" >> TICKETS.md; git add TICKETS.md
    out=$(HOME="$T/f247vh" SKILLATOR_QUEUE_MJS= PATH="$hpath" hc cache)
    [ -f "$T/f247-ran-4.10.0" ] && [ ! -f "$T/f247-ran-4.9.0" ] || { echo "FAIL: F247: the newest cached queue.mjs (4.10.0) did not win"; fail=1; }
    # a path-only commit: the real index gets the ranked line too
    printf -- '- [ ] F18 %s path only\n' "$D" >> TICKETS.md
    hcm po -o -- TICKETS.md > /dev/null
    eq "F247 path-only commit: ranked in HEAD" "$(git show HEAD:TICKETS.md | grep ' F18 ')" "- [ ] F18 $D path only [priority: P3] [priority-rule: default]"
    eq "F247 path-only commit: the real index is clean" "$(git status --porcelain TICKETS.md)" ""
    # a linked worktree: its own board is ranked, the main checkout's is not touched
    git worktree add -q "$T/f247wt" -b f247wt > /dev/null 2>&1
    before=$(cksum < TICKETS.md)
    cd "$T/f247wt" && printf -- '- [ ] F19 %s in a worktree\n' "$D" >> TICKETS.md && git add TICKETS.md && hcm wt > /dev/null
    eq "F247 linked worktree: its row is ranked" "$(git show HEAD:TICKETS.md | grep ' F19 ')" "- [ ] F19 $D in a worktree [priority: P3] [priority-rule: default]"
    cd "$T/f247" || true
    eq "F247 linked worktree: the main checkout's board untouched" "$(cksum < TICKETS.md)" "$before"
    git worktree remove --force "$T/f247wt" > /dev/null 2>&1
  fi

  # --- F262: [b] bench testing. Each case reseeds F90 so the box in the comment is the box it starts from.
  Z="$T/f262"
  mkdir -p "$Z/.skillator" && cd "$Z" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '- @ben: ben@x.com\n  role: bench-tester\n- @asha: asha@x.com\n  role: live-tester, bench-tester\n  name: Asha\n- @neo: neo@x.com\n  name: Neo\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [%%] F90 %s On the rig (testing: unit run) (no live test: not possible)\n' "$D"
    printf -- '- [ ] F91 %s Not yet\n' "$D"
  } > TICKETS.md
  commit ben@x.com "init" README.md
  eq "F262: bench from [%]" "$(run bench F90 @ben)" "- [b] F90 $D On the rig [bench-tester: @ben] (testing: unit run)"
  eq "F262: bench, same tester" "$(run bench F90 @ben)" "- [b] F90 $D On the rig [bench-tester: @ben] (testing: unit run) no change: F90 already has [bench-tester: @ben]"
  cp TICKETS.md "$T/f262a.md"
  sh "$self" bench F90 @neo > "$T/out" 2>&1 && { echo "FAIL: F262: bench took a member who is not a bench tester"; fail=1; }
  grep -qF 'note: @neo is not a bench tester - add "  role: bench-tester" under @neo in .skillator/team.md' "$T/out" || { echo "FAIL: F262: bench refusal for a non-bench-tester: $(cat "$T/out")"; fail=1; }
  cmp -s TICKETS.md "$T/f262a.md" || { echo "FAIL: F262: a refused bench changed the board"; fail=1; }
  eq "F262: bench changes the bench tester" "$(run bench F90 @asha)" "- [b] F90 $D On the rig [bench-tester: @asha] (testing: unit run)"
  sh "$self" bench F91 @ben > "$T/out" 2>&1 && { echo "FAIL: F262: bench took a [ ] ticket"; fail=1; }
  grep -qF 'F91 is [ ] pending - bench is allowed from: [%] dev testing, [b] bench testing' "$T/out" || { echo "FAIL: F262: bench from [ ]: $(cat "$T/out")"; fail=1; }
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [%%] F90 %s On the rig (testing: unit run)\n' "$D"
  } > TICKETS.md
  sh "$self" live F90 @asha > "$T/out" 2>&1 && { echo "FAIL: F262: live took a [%] ticket"; fail=1; }
  grep -qF 'F90 is [%] dev testing - live is allowed from: [b] bench testing, [^] live testing' "$T/out" || { echo "FAIL: F262: live from [%]: $(cat "$T/out")"; fail=1; }
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [b] F90 %s On the rig [bench-tester: @ben] (testing: unit run)\n' "$D"
  } > TICKETS.md
  eq "F262: live from [b]" "$(run live F90 @asha)" "- [^] F90 $D On the rig [bench-tester: @ben] [live-tester: @asha] (testing: unit run)"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [b] F90 %s On the rig [bench-tester: @ben] (testing: unit run)\n' "$D"
  } > TICKETS.md
  eq "F262: tested pass --no-live from [b]" "$(run tested F90 pass --no-live system-test)" "- [x] F90 $D On the rig [bench-tester: @ben] (testing: unit run) (no live test: planned for system test)"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [%%] F90 %s On the rig [bench-tester: @ben] [live-tester: @asha] (testing: unit run)\n' "$D"
  } > TICKETS.md
  eq "F262: tested pass --no-live from [%] drops both tester tags" "$(run tested F90 pass --no-live not-possible)" "- [x] F90 $D On the rig (testing: unit run) (no live test: not possible)"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [b] F90 %s On the rig [bench-tester: @ben] [live-tester: @asha] (testing: unit run)\n' "$D"
  } > TICKETS.md
  eq "F262: done --no-live from [b]" "$(run done F90 --no-live system-test evidence)" "- [x] F90 $D On the rig [bench-tester: @ben] (testing: unit run) **Done $(date -u +%Y-%m-%d): evidence** (no live test: planned for system test)"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [b] F90 %s On the rig [bench-tester: @ben] (testing: unit run)\n' "$D"
  } > TICKETS.md
  cp TICKETS.md "$T/f262b.md"
  sh "$self" tested F90 pass > "$T/out" 2>&1 && { echo "FAIL: F262: a plain pass closed a [b] ticket"; fail=1; }
  cmp -s TICKETS.md "$T/f262b.md" || { echo "FAIL: F262: a refused pass changed the board"; fail=1; }
  eq "F262: tested fail from [b]" "$(run tested F90 fail)" "- [~] F90 $D On the rig [bench-tester: @ben] (testing: unit run)"
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [b] F90 %s On the rig [bench-tester: @ben] (testing: unit run)\n' "$D"
  } > TICKETS.md
  cp TICKETS.md "$T/f262c.md"
  sh "$self" verify F90 pass evidence > "$T/out" 2>&1 && { echo "FAIL: F262: verify ruled on a [b] ticket"; fail=1; }
  cmp -s TICKETS.md "$T/f262c.md" || { echo "FAIL: F262: a refused verify changed the board"; fail=1; }
  case "$(run pick F90)" in *"skip F90 bench") ;; *) echo "FAIL: F262: pick did not skip a [b] ticket: $(run pick F90)"; fail=1 ;; esac

  cd "$T/.." || true
  [ "$fail" = 0 ] || exit 1
  echo ok
}

# F66: the opt-in Teams status post (teams-uhura), after an edit that worked. On when
# TEAMS_STATUS_POSTS=on, or - that unset - "statusPosts": true in the per-user config
# (~/.skillator/teams.json, SKILLATOR_TEAMS_CONFIG overrides). Off by default. A post
# that fails is one line on stderr; the edit stands and the exit stays 0.
find_ticket_node() {
  # A151: the first node in an absolute PATH entry outside the repo - a '.' or relative
  # entry, or one inside the repo (a node_modules/.bin), could start a node the repo supplies.
  _top=$(cd "$TOP" 2>/dev/null && pwd) || _top=$TOP
  _n=''
  set -f; _o=$IFS; IFS=:
  for _p in $PATH; do
    case $_p in /*) ;; *) continue ;; esac
    case $_p/ in "$_top"/*|"$TOP"/*) continue ;; esac
    if [ -f "$_p/node" ] && [ -x "$_p/node" ]; then _n=$_p/node; break; fi
  done
  IFS=$_o; set +f
}

cmd_intake() {
  find_ticket_node
  [ -n "$_n" ] || die 'intake needs Node on PATH'
  _dir="$(dirname -- "$0")"
  _common=$(git rev-parse --path-format=absolute --git-common-dir) || die 'cannot locate the shared git directory'
  _git=$(command -v git) || die 'intake needs Git on PATH'
  _allocator="${BFRESH%/*}/next-id.sh"
  _shell=/bin/sh
  case $(uname -s) in
    MINGW*|MSYS*) _shell=$(cygpath -m /bin/sh.exe); _git=$(cygpath -m "$_git") ;;
  esac
  if [ "${1:-}" = spreadsheet ]; then
    "$_n" "$_dir/intake.mjs" "$MAIN" "$_common" "$_git" "$_shell" "$_allocator" "$@"
    return $?
  fi
  _board="$MAIN/TICKETS.md"
  board_lock "$_board.lock"
  [ "${1:-}" != accept ] || board_fresh
  touch -c "$LOCKF" 2>/dev/null
  _out=$(BOARD_LOCK_ME=$LOCK_ME "$_n" "$_dir/intake.mjs" "$MAIN" "$_common" "$_git" "$_shell" "$_allocator" "$@") || { board_unlock; return 1; }
  if [ "${1:-}" = accept ]; then board_commit "$_board" "board: intake $_out"; fi
  board_unlock
  printf '%s\n' "$_out"
}

teams_post() {
  case ${TEAMS_STATUS_POSTS:-} in
    on) ;;
    '') grep -Eq '"statusPosts"[[:space:]]*:[[:space:]]*true' "${SKILLATOR_TEAMS_CONFIG:-$HOME/.skillator/teams.json}" 2>/dev/null || return 0 ;;
    *) return 0 ;;
  esac
  _js="$(dirname -- "$0")/../../teams-uhura/scripts/team.mjs"
  [ -f "$_js" ] || return 0
  find_ticket_node
  [ -n "$_n" ] || return 0
  _e=$(TICKET_WAS=${WAS_MARK:-} TEAMS_STATUS_POSTS=on "$_n" "$_js" post-status "$@" 2>&1 > /dev/null) ||
    echo "ticket-meta: teams status post failed (the edit stands): $(printf '%s' "$_e" | tr '\r\n' '  ' | sed 's/^team: //')" >&2
  return 0
}

# F276: the peer bus (peers-uhura) hears start / takeover / coded - best-effort, after the
# board write: off (SKILLATOR_PEERS=off), no peers.mjs or no node: nothing. A failed post is
# one stderr line; the edit, stdout and exit code stand.
peers_post() {
  [ "${SKILLATOR_PEERS:-}" = off ] && return 0
  _pj="$(dirname -- "$0")/../../peers-uhura/scripts/peers.mjs"
  [ -f "$_pj" ] || return 0
  find_ticket_node
  [ -n "$_n" ] || return 0
  _pe=$("$_n" "$_pj" post "$@" 2>&1 > /dev/null) ||
    echo "ticket-meta: peer post failed (the edit stands): $(printf '%s' "$_pe" | tr '\r\n' '  ' | sed 's/^peers: //; s/ *$//')" >&2
  return 0
}

# F218: the one-time move off the [v] box, under the board lock: a [v] row -> [%] with
# [verified: PASS <date>] (date from its (verified PASS <date>: ..) note, else today); any other row
# with a dated (verified V <date>: ..) note and no [verified:] tag gets [verified: V <date>].
# The tag goes where settag would put it (before the trailing (..) groups). Idempotent.
cmd_migrate_verified() {
  [ $# -eq 0 ] || die "usage: migrate-verified"
  f="$MAIN/TICKETS.md"
  [ -f "$f" ] || die "no TICKETS.md at $f"
  board_lock "$f.lock"
  board_fresh
  board_was "$f"
  eol=0
  [ "$(tail -c 1 "$f" | od -An -tx1 | tr -d ' \n')" = 0a ] && eol=1
  tmp="$f.ticket-meta.$$"
  : > "$tmp"
  out=$(TODAY=$(date -u +%Y-%m-%d) EOL=$eol OUT=$tmp awk -v BINMODE=3 "$SETTAG_AWK"'
    { line = $0; cr = ""
      if (sub(/\r$/, "", line)) cr = "\r"
      if (match(line, /^[ \t]*- \[.\][ \t]+[A-Z]+[0-9]+[a-z]?/)) {
        mk = substr(line, index(line, "- [") + 3, 1); tag = ""
        dp = "[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]"
        if (mk == "v") {
          tag = "PASS " ENVIRON["TODAY"]
          if (match(line, "\\(verified PASS " dp ":")) tag = "PASS " substr(line, RSTART + 15, 10)
          line = substr(line, 1, index(line, "- [") + 2) "%" substr(line, index(line, "- [") + 4)
        } else if (!find(line, "verified") && match(line, "\\(verified (PASS|FAIL|OWNER) " dp ":"))
          tag = substr(line, RSTART + 10, RLENGTH - 11)
        if (tag != "") {
          line = settag(line, "verified", tag)   # ord_count 0: verified is last in ORD, so only the (..) / Plan: S<n> rule applies
          print line; n++
        }
      }
      if (NR > 1) printf "\n" > ENVIRON["OUT"]
      printf "%s%s", line, cr > ENVIRON["OUT"] }
    END { if (NR && ENVIRON["EOL"] == "1") printf "\n" > ENVIRON["OUT"]; print "migrated: " n + 0 }' "$f") || { rm -f "$tmp"; die "write failed"; }
  case $out in *'migrated: 0') printf '%s\n' "$out"; rm -f "$tmp"; board_unlock; return 0 ;; esac
  board_put "$tmp" "$f"
  printf '%s\n' "$out"   # A290: only what is on the board
  board_commit "$f" "board: migrate-verified"
  board_unlock
}

# F217: a ticket back to pending (unblock, un-defer) is re-ranked by the priority rules -
# queue-jarvis `auto pending <ID>` beside the skills; F221: `start` runs `auto start <ID>`. Its
# lines (ASK ...) follow the row and a board it changed is committed. No node or no queue.mjs:
# skipped; a failure never fails the move. $1 = the auto mode, $2 = the ID.
auto_priority() {
  _q="$(dirname -- "$0")/../../queue-jarvis/scripts/queue.mjs"
  [ -f "$_q" ] || return 0
  find_ticket_node
  [ -n "$_n" ] || return 0
  if _o=$("$_n" "$_q" auto "$1" "$2"); then
    [ -z "$_o" ] || printf '%s\n' "$_o" | tr -d '\r'
    board_lock "$MAIN/TICKETS.md.lock"; board_commit "$MAIN/TICKETS.md" "board: auto priority $2"; board_unlock
  else
    echo "ticket-meta: auto priority for $2 failed (the move stands)" >&2
  fi
  return 0
}

# F247: `hook install|uninstall|status` - the pre-commit step (priority-hook.sh) that ranks the
# rows a commit adds without a [priority:]. A marked block in <hooks>/pre-commit runs the copy
# <hooks>/skillator-priority-hook.sh; an existing pre-commit's own lines are never rewritten.
# A path-only commit (commit -o / commit -- <path>) holds the real index locked while the hook
# runs, so the hook leaves a marker and a second marked block in <hooks>/post-commit re-stages.
hook_block_add() {   # $1 = hook file, $2 = block text; appends it, or - after a trailing exit/exec - right after the shebang
  if [ ! -f "$1" ]; then
    printf '#!/bin/sh\n%s\n' "$2" > "$1"
  else
    _last=$(grep -v '^[[:space:]]*$' "$1" | tail -n 1)
    case $_last in
      exit|"exit "*|"exit$(printf '\t')"*|exec|"exec "*|"exec$(printf '\t')"*)
        # ends with exit or exec (husky style): a block after it would never run
        _t=$(mktemp "$_hd/.pc.XXXXXX") || die "cannot write $1"
        awk -v b="$2" 'NR == 1 && /^#!/ { print; print b; next } NR == 1 { print b } { print }' "$1" > "$_t" && cat "$_t" > "$1"
        rm -f "$_t" ;;
      *)
        [ -z "$(tail -c 1 "$1")" ] || printf '\n' >> "$1"
        printf '%s\n' "$2" >> "$1" ;;
    esac
  fi
  chmod +x "$1" 2>/dev/null
}
hook_block_del() {   # $1 = hook file; removes the marked block, and the file when only the shebang is left
  [ -f "$1" ] && grep -qxF "$_hm1" "$1" || return 0
  _t=$(mktemp "$_hd/.pc.XXXXXX") || die "cannot write $1"
  awk -v s="$_hm1" -v e="$_hm2" '$0 == s { skip = 1; next } $0 == e { skip = 0; next } !skip' "$1" > "$_t" && cat "$_t" > "$1"
  rm -f "$_t"
  if ! grep -v '^[[:space:]]*$' "$1" | grep -qv '^#!'; then rm -f "$1"; fi
}
cmd_hook() {
  [ $# -eq 1 ] || die "usage: hook install|uninstall|status"
  _hm1='# >>> skillator priority hook >>>'
  _hm2='# <<< skillator priority hook <<<'
  _hb="$_hm1
sh \"\$(git rev-parse --git-path hooks)/skillator-priority-hook.sh\" || true
$_hm2"
  _hbp="$_hm1
sh \"\$(git rev-parse --git-path hooks)/skillator-priority-hook.sh\" post || true
$_hm2"
  _hd=$(cd "$TOP" && git rev-parse --git-path hooks 2>/dev/null) || die "cannot find the hooks dir"
  case $_hd in /*|[A-Za-z]:*) ;; *) _hd=$TOP/$_hd ;; esac
  _hp=$_hd/pre-commit
  _hq=$_hd/post-commit
  _hs=$_hd/skillator-priority-hook.sh
  _has=0
  if [ -f "$_hp" ] && grep -qxF "$_hm1" "$_hp"; then _has=1; fi
  case $1 in
    status) if [ "$_has" = 1 ] && [ -f "$_hs" ]; then echo "priority hook: installed"; else echo "priority hook: not installed"; fi ;;
    install)
      _src="$(dirname -- "$0")/priority-hook.sh"
      [ -f "$_src" ] || die "priority-hook.sh not found beside ticket-meta"
      mkdir -p "$_hd" || die "cannot create $_hd"
      cp "$_src" "$_hs" && chmod +x "$_hs" 2>/dev/null
      if [ -f "$_hq" ] && grep -qxF "$_hm1" "$_hq"; then :; else hook_block_add "$_hq" "$_hbp"; fi
      if [ "$_has" = 1 ]; then echo "priority hook: refreshed"; return 0; fi
      hook_block_add "$_hp" "$_hb"
      echo "priority hook: installed" ;;
    uninstall)
      hook_block_del "$_hp"
      hook_block_del "$_hq"
      rm -f "$_hs"
      echo "priority hook: not installed" ;;
    *) die "usage: hook install|uninstall|status" ;;
  esac
}

[ $# -ge 1 ] || die "usage: ticket-meta.sh apps|app-of|by|apps-of|assign|assign-app|assign-tester|assign-session|decide|decided|coded|testing|tested|bench|live|verify|done|block|defer|tag|src|team|whoami|iam|stamp|session|claim|pick|reconcile|unblock|start|handoff|takeover|progress|holder|migrate-verified|flow|hook|selftest"
c=$1; shift
SUB=$c
[ "$c" = selftest ] && { selftest; exit 0; }
[ "$c" = flow ] && { [ $# -eq 0 ] || die "usage: flow"; cmd_flow; exit 0; }
need_git
export TOP SOH
case $c in
  apps) { app_rows | cut -f1 | sort -u; app_map_rows | cut -f1; } | awk '!seen[$0]++' ;;
  app-of) for p in "$@"; do printf '%s
' "$p"; done | map_paths ;;
  by) [ $# -eq 1 ] || die "usage: by <ID>"; norm_id "$1"; commits_info "$ID" | by_from ;;
  apps-of) [ $# -eq 1 ] || die "usage: apps-of <ID>"; norm_id "$1"; commits_info "$ID" | apps_from ;;
  assign) cmd_assign "$@" && teams_post assign "$@" ;;
  assign-app) cmd_assign_app "$@" && teams_post assign-app "$@" ;;
  assign-tester) cmd_assign_tester "$@" && teams_post assign-tester "$@" ;;
  assign-session) cmd_assign_session "$@" ;;
  decide) cmd_decide "$@" ;;
  decided) cmd_decided "$@" ;;
  coded) cmd_coded "$@" && teams_post coded "$@" && peers_post coded "$ID" ;;
  testing) cmd_testing "$@" && teams_post testing "$@" ;;
  tested) cmd_tested "$@" && teams_post tested "$@" ;;
  bench) cmd_bench "$@" && teams_post bench "$@" ;;
  live) cmd_live "$@" && teams_post live "$@" ;;
  verify) cmd_verify "$@" && teams_post verify "$@" ;;
  done) cmd_done "$@" && teams_post done "$@" ;;
  block) cmd_block "$@" && teams_post block "$@" ;;
  defer) cmd_defer "$@" && teams_post defer "$@" ;;
  tag) cmd_tag "$@" ;;
  src) cmd_src "$@" ;;
  team) cmd_team "$@" ;;
  intake) cmd_intake "$@" ;;
  whoami) cmd_whoami "$@" ;;
  iam) cmd_iam "$@" ;;
  stamp) cmd_stamp "$@" ;;
  session) cmd_session "$@" ;;
  claim) cmd_claim "$@" ;;
  pick) cmd_pick "$@" ;;
  reconcile) cmd_reconcile "$@" ;;
  status) cmd_status "$@" && { [ "${2:-}" != pending ] || auto_priority pending "$ID"; } ;;
  unblock) cmd_unblock "$@" && auto_priority pending "$ID" ;;
  start) cmd_start "$@" && { [ -n "$CLAIMED_ONLY" ] || auto_priority start "$ID"; } && peers_post start "$ID" ;;   # F238: a claim of a [~] row is no start
  handoff) cmd_handoff "$@" ;;
  takeover) cmd_takeover "$@" && peers_post takeover "$ID" --from "$3" ;;
  progress) cmd_progress "$@" ;;
  holder) cmd_holder "$@" ;;
  migrate-verified) cmd_migrate_verified "$@" ;;
  hook) cmd_hook "$@" ;;
  *) die "unknown subcommand: $c" ;;
esac
