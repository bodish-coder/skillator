#!/bin/sh
# relay - bookkeeping for `.skillator/run.md`, the staged-run ledger.
#
# Every command here reads or edits that one file and nothing else. There is no
# judgement in this script: deciding a stage is done is the model's job, saying
# so on disk is this script's. See ../SKILL.md for the rule it serves.
#
#   relay-morpheus.sh list                             every run + how to resume it
#   relay-morpheus.sh resume <id>                      what a fresh session needs
#   relay-morpheus.sh resume <id> --read-only          the same, a missing worktree said, never recreated (the ops board polls it)
#   relay-morpheus.sh init [--here] [--owner @h] <plan> <title> <stage>...
#                                                      create the run file, and the run's own
#                                                      git worktree + branch (F35; --here: none)
#   relay-morpheus.sh add <stage>                      append a row, print its number
#   relay-morpheus.sh stage <n> <state> [owner] [landed]
#   relay-morpheus.sh heartbeat <n>
#   relay-morpheus.sh status
#   relay-morpheus.sh report                           F263: one plain-text stage table
#   relay-morpheus.sh orphans [minutes]                default 20
#   relay-morpheus.sh board <ID> <mark>               flip a ticket's box in the main checkout's
#                                                      TICKETS.md, under its lock (F36; mark: ' ' ~ c b % ^ ! ? > x -);
#                                                      F216: only a move `ticket-meta flow` draws under a box-only key (else exit 1);
#                                                      F82: board-fresh first (a stale board: exit 2),
#                                                      the flip committed at once (`board: <ID> [<mark>]`)
#   relay-morpheus.sh [<id>] owner @handle | -        F44: the run's owner, an @handle from
#                                                      .skillator/team.md (`-` clears it)
#   relay-morpheus.sh [<id>] publish [--remote origin] F284: commit & push TICKETS.md + run files
#                                                      with union merge & colliding run-ID renumber
#   relay-morpheus.sh selftest
#
# Run queue and landing (F38) - one file, <main checkout>/.skillator/queue.md:
#   relay-morpheus.sh queue-run add <id> | list | next | start <id> | pause <id> | done <id>
#        next: START RUN-0012 | BUSY RUN-0012 <state> | DONE - one run at a time, paused ones skipped
#   relay-morpheus.sh land <id> --start | --finish | --abort
#        runs land on main one at a time: --start rebases the run branch onto main (exit 3 on a
#        conflict), the session sweeps, reviews and bumps on the run branch, --finish fast-forwards
#        main and removes the run's worktree and branch
#   relay-morpheus.sh away on | off | status            the away flow's flag ("I'll be back" / "I'm back")
#   relay-morpheus.sh queue --all [--mark-asked]        the end batch across every run with open decisions
#
# Chain (F31) - stages that are ticket workflows, each started by the last:
#   relay-morpheus.sh chain plan <n> --prompt-file F [--tickets T] [--fix t --verify t] [--files F] [--after 66,67] [--mode workflow|agents]
#   relay-morpheus.sh chain dispatch <n> --driver @tag [--owner O] [--take] [--override] [--confirmed] [--expected-ledger-sha256 HASH]
#   relay-morpheus.sh chain hold <pct> [--window 5h|7d] [--next n]
#   relay-morpheus.sh chain release [--override [--confirmed]]
#   relay-morpheus.sh chain wait [--interval 600] [--max 19800] [--for 1500]
#   relay-morpheus.sh chain status | decide [--level "<level line>"]   F49: --level decides on that line
#   relay-morpheus.sh chain next                       NEXT n CODE | HOLD | ASK k | UNBLOCK Qk | WAIT n | BLOCKED n | FINAL, then IDLE lines
#        (F36: `chain dispatch` leases the stage's files across runs - LEASED <path> RUN-m stage s, exit 2,
#        when another run's live stage holds one; `chain next` prints IDLE <n> leased <path> RUN-m stage s)
#   relay-morpheus.sh chain next --all                 F37: every stage that can start now, one NEXT line each,
#                                                      capped by usage (2 below 50% of 5h, else 1; RELAY_CHAIN_PARALLEL)
#   relay-morpheus.sh chain next --holds               A118: only the IDLE <n> Qk <why> lines; read-only, no lease beat
#        (F80: a stage whose ticket someone else owns is IDLE <n> owned <ID> <owner> and its dispatch is
#        refused, exit 2; plan and dispatch claim the stage's tickets - tickets-zordon ticket-meta pick /
#        claim, RELAY_TICKET_META overrides, a missing file = off)
#   relay-morpheus.sh chain merge <n>                  F37: merge a parallel stage's branch into the run branch
#                                                      (exit 3 on a conflict: the stage fails)
#   relay-morpheus.sh chain edge <n> --after 66,67 | --independent-of Qk --why "<ruling>"
#   relay-morpheus.sh chain assign <n> --to @c --by @me   F279: hand stage n to another session (its block gets
#        `assigned: @c <iso>`); only the chain's driver assigns - a stale (or no) driver is taken, with a ruling
#   relay-morpheus.sh chain unassign <n> --by @me --why <w>   F279: drop the assignment; ~ becomes !, with a ruling
#   relay-morpheus.sh chain drive --driver @B [--from @A]     F279: hand the chain to @B (--from the driver, unless stale)
#   relay-morpheus.sh chain next --assignable          F279: every stage that could start now, ignoring the slot cap
#        (an assigned stage is IDLE <n> assigned @c; only @c dispatches it, in its own stage worktree;
#        only the driver lands it - `stage <n> x` reads RELAY_CHAIN_DRIVER)
#
# Watchdog (F48) - one file, <main checkout>/.skillator/watchdog.hold = "<since> <reason>":
#   relay-morpheus.sh watchdog hold "<reason>" | release | on | off | status
#        a hold refuses every new `chain dispatch` (and a GREEN baseline-harness `run`), exit 2,
#        until released; a second hold keeps its since. status: HELD <since> <reason> | CLEAR
#        (a hold file that exists holds: an empty one is HELD ? -). RELAY_DIR overrides the
#        place; a git dir kept elsewhere uses the toplevel; outside git ./.skillator of the cwd
#
# Marathon (F33, chain runs only) - questions only the user can answer are
# parked in `## Decisions` and asked together at the end (references/marathon.md):
#   relay-morpheus.sh park --stage n --ticket T --reason taste|fact|conflict --question "...?"
#        --header H --option "label | does | hurts" (2-4x) --default L [--recommended L]
#        --files "a, b" [--blocks "F2b, F5"] [--gated "..."] [--done "..."] --stop none
#   relay-morpheus.sh answer Qk "<answer>" | answer Qk --ruled
#   relay-morpheus.sh answer Qk --replanned <n> | --moot "<why>" | --same-as Qj
#   relay-morpheus.sh queue [--mark-asked] [--asks live|end]
# Exit 2 = refused by a usage/driver/state guard; wait: 0 RELEASE, 2 STOP (the
# 7-day stop - nothing to wait for), 3 STUCK, 4 UNOBSERVABLE, 5 WAITING
# (re-arm). RELAY_CHAIN_HOLD_PCT (80), RELAY_CHAIN_WEEKLY_PCT (90),
# RELAY_CHAIN_DRIVER_STALE (20 min), RELAY_LEVEL_CMD (replaces `usage-watch.sh level`, for tests).
#
# Any command takes an optional run id first: `relay-morpheus.sh 3 status`.
#
# States:  (pending) | ~ in flight | x landed | ! failed | ? parked (no item
#          passed, at least one waits on a decision) | > re-planned (landed
#          names the new stage: `stage 71`)
#
# RUN ids and stage numbers are serial across the whole project, not per run
# (F22): they come from practice/scripts/next-id.sh (kinds RUN and S), which
# also reads every run file in the tree and on every ref. RELAY_NEXT_ID
# overrides where that script is looked for.
set -e

RUN="${RELAY_RUN:-}"
DIR="${RELAY_DIR:-.skillator}"
# F35 (D1): one ledger view for every session - from a linked worktree (a run's
# own, say) the run files are the MAIN checkout's .skillator, never a copy on
# the run branch. One git call; RELAY_DIR overrides.
main_of() {   # the main checkout's root, from any worktree of it; fails outside git
  _mc=$(git ${1:+-C "$1"} rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  case "$_mc" in */.git) printf '%s' "${_mc%/.git}" ;; *) return 1 ;; esac
}
if [ -z "${RELAY_DIR:-}" ]; then
  if _rp=$(git rev-parse --path-format=absolute --git-common-dir --show-toplevel 2>/dev/null); then
    _rc=${_rp%%"
"*}; _rt=${_rp#*"
"}   # a literal newline: $(printf) would strip it
    case "$_rc" in */.git) [ "${_rc%/.git}" = "$_rt" ] || DIR="${_rc%/.git}/.skillator" ;; esac
  elif git rev-parse --git-dir >/dev/null 2>&1; then
    echo "relay-morpheus.sh: git older than 2.31 (no --path-format) - one ledger per worktree and no run worktrees" >&2
  fi
fi
# A failure while holding the run lock releases it on the way out; otherwise
# the next call spins until LOCK_STALE_S judges it dead.
die() { [ -z "${LOCK:-}" ] || unlock; lease_giveback; echo "FAIL: $*" >&2; exit 1; }
# F36: a lease taken for a dispatch that then refuses or dies is given back.
lease_giveback() { [ -z "${LEASED_N:-}" ] || { _gn=$LEASED_N; LEASED_N=; lease_locked lease_release_ "$(run_tag)" "$_gn" || :; }; }
now() { date -u +%Y-%m-%dT%H:%MZ; }

# A run id is a short number a human can say out loud to another session -
# "continue RUN-3". The timestamp ids this replaces were unsayable, which made
# handing a run over a copy-paste of a path instead of a sentence.
# F44: a run is named RUN-0012 - the serial number zero-padded to four digits
# (more past 9999, never cut), in its file, header, branch, worktree and queue
# row. Runs named before that (run-12-*.md, `# RUN-12`) keep working: every
# spelling reads to its bare number, and every id printed is padded.
# The *_ forms set a variable and fork nothing - they run once per lease or
# queue row; the plain forms print, for $(...) callers.
# run_num_: RN <- the bare number of 12 | RUN-12 | run-0012 | Run-0012 (the
# prefix in any case); fails on anything else, or past 9 digits.
run_num_() {
  _rn=$1; case $_rn in [Rr][Uu][Nn]-*) _rn=${_rn#????} ;; esac
  case $_rn in ''|*[!0-9]*) return 1 ;; esac
  _rn=${_rn#"${_rn%%[!0]*}"}; RN=${_rn:-0}
  [ "${#RN}" -le 9 ]
}
pad_id_() { run_num_ "$1" || return 1; PAD=$RN; while [ "${#PAD}" -lt 4 ]; do PAD=0$PAD; done; }   # PAD <- 0012
canon_tag_() { if pad_id_ "$1"; then CT=RUN-$PAD; else CT=$1; fi; }   # CT <- RUN-0012; else as is
same_run() { [ "$1" = "$2" ] && return 0; run_num_ "$1" || return 1; _sr=$RN; run_num_ "$2" && [ "$_sr" = "$RN" ]; }
run_num() { run_num_ "$1" || return 1; echo "$RN"; }
pad_id() { pad_id_ "$1" || return 1; echo "$PAD"; }
canon_tag() { canon_tag_ "$1"; echo "$CT"; }
# One awk function, cn(): a queue or lease cell (RUN-12, RUN-0012) -> its bare number.
AWK_CN='function cn(x) { gsub(/ /, "", x); sub(/^[Rr][Uu][Nn]-/, "", x); sub(/^0+/, "", x); return x }'

# The id out of a run filename, with no regex to get wrong: basename, drop the
# `run-` prefix, keep the leading digits - printed padded (F44).
id_of() {
  b=${1##*/}; b=${b#run-}; b=${b%%-*}; b=${b%.md}
  pad_id_ "$b" && echo "$PAD"
  return 0
}

# F44: run files in run-number order (run-0012 after run-2), then a bare
# run.md - for list, queue --all and anything else that walks the runs.
runs_sorted() {
  for _sf in "$DIR"/run-*.md; do [ -f "$_sf" ] && printf '%s\n' "$_sf"; done |
    awk '{ b = $0; sub(/.*\//, "", b); sub(/^run-/, "", b); sub(/[-.].*/, "", b); printf "%d\t%s\n", (b ~ /^[0-9]+$/ ? b + 0 : 0), $0 }' |
    sort -s -n -k1,1 | cut -f2-
  [ ! -f "$DIR/run.md" ] || printf '%s\n' "$DIR/run.md"
}

next_id() {
  n=0
  for f in "$DIR"/run-*.md; do
    [ -f "$f" ] || continue
    b=${f##*/run-}; b=${b%%-*}
    run_num_ "$b" || continue; b=$RN   # 0012 is twelve, not octal ten
    [ "$b" -gt "$n" ] && n=$b
  done
  echo $((n + 1))
}

# Numbers used to be local: RUN = 1 + the highest run file here, stages 1..n
# per run. Two worktrees both made RUN-4, and every run had a stage 1, so
# "stage 3" named a different thing in each. The F21 allocator fixes both - it
# ships beside the skills (installed: <skills>/practice/, a clone or plugin:
# <root>/practice/), and without it the local rule still works, said on stderr.
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd)
find_next_id() {
  if [ -n "${RELAY_NEXT_ID+x}" ]; then
    [ -f "$RELAY_NEXT_ID" ] && echo "$RELAY_NEXT_ID"
    return 0
  fi
  for c in "$HERE/../../practice/scripts/next-id.sh" "$HERE/../../../practice/scripts/next-id.sh"; do
    [ -f "$c" ] && { echo "$c"; return 0; }
  done
  return 0
}

# alloc <RUN|S> <count> <run-dir>: print <count> fresh numbers, one per line.
alloc() {
  nid=$(find_next_id)
  if [ -n "$nid" ]; then
    out=$(sh "$nid" --runs "$3" --count "$2" "$1") || die "next-id.sh could not allocate $1 (see above)"
    # same check as the .ps1 Alloc: exactly <count> lines, each a number
    [ "$(printf '%s\n' "$out" | grep -c '^[0-9][0-9]*$')" -eq "$2" ] &&
      [ "$(printf '%s\n' "$out" | wc -l | tr -d ' ')" -eq "$2" ] ||
      die "next-id.sh returned unexpected output for $1: $out"
    printf '%s\n' "$out"
    return 0
  fi
  echo "relay-morpheus.sh: next-id.sh not found - numbering $1 from this directory only, which another worktree can repeat" >&2
  if [ "$1" = RUN ]; then m=$(($(DIR="$3" next_id) - 1)); else
    m=0
    for f in "$3"/run-*.md "$3"/run.md; do
      [ -f "$f" ] || continue
      r=$(sed -n 's/^| *\([0-9][0-9]*\) *|.*/\1/p' "$f" | awk 'BEGIN{m=0} {if ($1+0 > m) m=$1+0} END{print m}')
      [ "$r" -gt "$m" ] && m=$r
    done
  fi
  seq $((m + 1)) $((m + $2))
}

# `RUN-3`, `run-3`, `3`, `RUN-0003` and a path all resolve to the same file,
# because whoever types it next is working from memory of a conversation. A
# run named before F44 (run-3-*.md) is found by the padded spelling too.
resolve() {
  case "$1" in */*) [ -f "$1" ] && { echo "$1"; return 0; } ;; esac
  _rs=$(printf %s "$1" | tr -cd '0-9')
  pad_id_ "$_rs" || return 1; _rs=$RN; _rp=$PAD
  for _rf in "$DIR"/run-"$_rp"-*.md "$DIR"/run-"$_rp".md "$DIR"/run-"$_rs"-*.md "$DIR"/run-"$_rs".md; do
    [ -f "$_rf" ] && { echo "$_rf"; return 0; }
  done
  return 1
}

# F44: a run's owner is an @handle from tickets-zordon's team file, found as
# ticket-meta.sh's team_file finds it: <worktree top>/.skillator/team.md, then
# <main checkout>/.skillator/team.md; lines `- @asha: asha@x.com`. Without one,
# any well-formed handle.
team_file() {
  _tt=$(git rev-parse --show-toplevel 2>/dev/null) || _tt=
  [ -n "$_tt" ] || return 1
  _tm=$(main_of) || _tm=$_tt
  for _tr in "$_tt" "$_tm"; do
    if [ -f "$_tr/.skillator/team.md" ]; then printf '%s\n' "$_tr/.skillator/team.md"; return 0; fi
  done
  return 1
}
# F80: tickets-zordon's ticket-meta.sh - who may take a chain's tickets (pick) and
# the claim a plan or dispatch makes (claim). RELAY_TICKET_META overrides (a
# missing file = off: no skips, no claims). Run from the run file's repo.
tmeta_at() {   # <dir> <args...>: ticket-meta run from <dir>; a missing file = off
  _td=$1; shift
  _tmp=${RELAY_TICKET_META-$HERE/../../tickets-zordon/scripts/ticket-meta.sh}
  [ -f "$_tmp" ] || return 0
  ( cd "$_td" && sh "$_tmp" "$@" )
}
tmeta() { tmeta_at "$(dirname "$RUN")" "$@"; }
chain_tickets() {   # [n]: the ticket ids of stage n's chain block (all stages when none)
  awk -v n="${1:-}" '/^## /{sec=$0; b=0; next}
    sec == "## Chain" && /^### / { b = (n == "" || $0 ~ ("^### [A-Z0-9]+ - stage " n " - ")); next }
    sec == "## Chain" && b && index($0, "tickets: ") == 1 { m = split(substr($0, 10), w, /[^A-Za-z0-9]+/)
      for (i = 1; i <= m; i++) if (w[i] ~ /^[A-Z][A-Z]?[A-Z]?[0-9]+[a-z]?$/ && !(w[i] in s)) { s[w[i]] = 1; print w[i] } }' "$RUN"
}
owned_to() {   # <file> [n]: "ID<TAB>owner" per ticket (stage n's, else the chain's) someone else owns
  : > "$1"
  _ids=$(chain_tickets "${2:-}" | tr '\n' ' ')
  [ -n "$_ids" ] || return 0
  # shellcheck disable=SC2086
  if _po=$(tmeta pick $_ids 2>"$1.err"); then
    printf '%s\n' "$_po" | awk '$1 == "skip" { print $2 "\t" $3 }' > "$1"
  elif ( cd "$(dirname "$RUN")" && team_file >/dev/null ); then
    # who owns them is unknown and there is a team: none of them starts (fail closed)
    echo "note: ticket-meta pick failed ($(tr '\n' ' ' < "$1.err")) - stages with tickets wait" >&2
    for _i in $_ids; do printf '%s\t?\n' "$_i"; done > "$1"
  fi
  rm -f "$1.err"
}
claim_ids() {   # <id...>: the ids to claim - a ticket a named owner holds (F212, SKILLATOR_PICK_OWNERS:
  # ticket-meta pick prints `pick <ID> owner <owner>`) keeps that owner and is left out of the claim
  [ $# -gt 0 ] || return 0
  [ -n "${SKILLATOR_PICK_OWNERS:-}" ] || { printf '%s ' "$@"; return 0; }
  _cx=$(tmeta pick "$@" 2>/dev/null | awk '$1 == "pick" && $3 == "owner" { printf " %s ", $2 }') || _cx=
  for _ci in "$@"; do case "$_cx" in *" $_ci "*) ;; *) printf '%s ' "$_ci" ;; esac; done
}
claim_stage() {   # <n>: claim stage n's tickets for this session's person; a refusal is a note
  # shellcheck disable=SC2046
  _ids=$(claim_ids $(chain_tickets "$1"))
  [ -n "$_ids" ] || return 0
  # shellcheck disable=SC2086
  tmeta claim $_ids >/dev/null 2>"$RUN.claim.$$" || sed 's/^/note: claim refused - /' "$RUN.claim.$$" >&2
  rm -f "$RUN.claim.$$"
}

owner_check() {   # <@handle>: dies unless it may own a run
  case "$1" in *"
"*|*"$(printf '\r')"*) die "owner: '$1' is more than one line - give one @handle" ;; esac
  printf '%s\n' "$1" | grep -Eqx '@[A-Za-z0-9_.-]+' || die "owner: '$1' is not an @handle (@name)"
  if _tf=$(team_file); then
    tr -d '\r' < "$_tf" | awk '/^[ \t]*[-*][ \t]*@[A-Za-z0-9_.-]+[ \t]*:/ { h = $0; sub(/^[ \t]*[-*][ \t]*/, "", h); sub(/[ \t]*:.*/, "", h); print h }' \
      | grep -qxF -- "$1" || die "owner: $1 is not in $_tf - add them there first"
  else
    echo "note: no .skillator/team.md - owner $1 taken as written, not checked against a team" >&2
  fi
}

# With no id given, fall back to the one open run if there is exactly one.
# Two or more and the script refuses rather than guessing which.
pick_run() {
  [ -n "$RUN" ] && return 0
  c=0
  for f in "$DIR"/run-*.md "$DIR"/run.md; do
    [ -f "$f" ] || continue
    c=$((c + 1)); RUN="$f"
  done
  [ "$c" -gt 1 ] && die "$c runs here - name one (relay-morpheus.sh <id> <cmd>), or see: relay-morpheus.sh list"
  [ "$c" = 0 ] && RUN="$DIR/run.md"
  return 0
}

slug() { printf %s "$1" | tr 'A-Z' 'a-z' | tr -cs 'a-z0-9' '
' | grep . | head -4 | paste -sd- -; }

# Minutes between two YYYY-MM-DDTHH:MMZ stamps, done in awk so the script does
# not depend on GNU `date -d` (absent on macOS) or on python being installed.
# Days-since-civil is the standard Howard Hinnant algorithm; the format is
# fixed and always UTC, so there is no timezone case to get wrong.
age_min() {
  awk -v a="$1" -v b="$2" 'BEGIN{
    split(a,A,/[-TZ:]/); split(b,B,/[-TZ:]/);
    print int((mins(B)-mins(A)));
  }
  function days(y,m,d,  era,yoe,doy,doe){
    y -= (m <= 2); era = int((y>=0?y:y-399)/400); yoe = y - era*400;
    doy = int((153*(m + (m>2 ? -3 : 9)) + 2)/5) + d-1;
    doe = yoe*365 + int(yoe/4) - int(yoe/100) + doy;
    return era*146097 + doe - 719468;
  }
  function mins(P){ return days(P[1]+0,P[2]+0,P[3]+0)*1440 + P[4]*60 + P[5]; }'
}

need_run() { pick_run; [ -f "$RUN" ] || die "no run file at $RUN (relay-morpheus.sh init ...)"; }

# Every mutation is a read-modify-write of the whole file, and SKILL.md
# sanctions concurrent in-flight stages - two `stage` calls landing at once
# would lose one row, which is the loss this whole skill exists to prevent.
# The lock is a FILE made by an exclusive create (`set -C`: O_EXCL) that holds
# its holder, `<pid> sh <uname tag>` - taking it and naming the holder are one step.
# ponytail: a spin with a stale timeout, not a lock manager; if a run ever
# needs more than one writer per second, the ledger is the wrong shape, not
# the lock.
LOCK=""
LOCK_ME=""
lock_id() { [ -n "$LOCK_ME" ] || LOCK_ME="$$ sh $(uname -s 2>/dev/null | cut -c1-5)"; }
# A115: the lock was a dir from mkdir with its pid written after, and every race
# review found lived in that gap or in a check-then-rm. Now there is no pidless
# window, and breakers take turns: a break holds `$LOCK.break` (same exclusive
# create), re-judges the lock under it, renames it away and deletes it.
# A124: the A115 version also broke a LIVE holder (the 30s force path) and gave
# back by rename whatever it took by mistake - and a give-back that lost to a
# fresh creator deleted a live lock: two holders. A `.break` left by a crashed
# breaker of the other port was never judged dead, so every waiter spun forever
# (repro: dead ps1 `.lock` + dead ps1 `.break`, sh `add` still spinning at 75s).
# So a live holder is never broken:
# - stale = older than LOCK_STALE_S and either empty (it died between the create
#   and the write) or a holder this port can see (`<pid> sh <uname>`, same
#   5-letter uname tag) whose pid is gone. The tag tells WSL/Linux from Git
#   Bash; it does not tell Git Bash from an MSYS2 shell (both MINGW), whose pid
#   tables differ - ponytail: such a mix can break a live holder after 10s;
#   one runtime per run file;
# - any holder at all - the other port, a reused pid - once its file is older
#   than LOCK_DEAD_S. One hold is a single read-modify-write, milliseconds - but
#   the board's holds a fetch and a commit too, minutes on a busy computer: LOCK_BOARD_S.
# `.break` is judged by the same rules, and released only while it still holds
# our id. A broken lock was judged dead under the break turn, and a dead holder
# cannot release it, so what the rename takes is what was judged.
# ponytail: everything that can still double-hold needs a holder suspended past
# LOCK_DEAD_S inside its milliseconds (a laptop sleeping mid-write): it can be
# broken live, its unlock can then remove a newer lock, and a give-back that
# loses to a fresh creator leaves two holders. An OS-held lock would close
# that; Git Bash has no flock.
# A lock DIR left by a version before A115 is stale once older than
# LOCK_STALE_S. ponytail: drop the dir case one release after A115.
# A305, the rule of the board lock (TICKETS.md.lock) for all its programs - relay-morpheus,
# ticket-meta, queue-jarvis: only relay-morpheus breaks a lock, a holder seen dead after
# 10 s, any other once the lock file is older than LOCK_BOARD_S (the ops board stops a call then).
# So a slow live holder can lose it (a plugin before A305 breaks at 60 s): it renews the file
# after the guard and just before its write, and writes only while the lock still names it
# and the board is still the text it read. Else nothing is written, and it says so, exit 1.
LOCK_STALE_S=10
LOCK_DEAD_S=60
LOCK_BOARD_S=300
# lock_read <path>: its holder, '' when empty. Fails (status 1) when it holds
# bytes it could not read - unreadable is never judged as empty.
lock_read() {
  if [ -d "$1" ]; then cat "$1/pid" 2>/dev/null || :; return 0; fi
  _lv=$(cat "$1" 2>/dev/null) && { printf '%s' "$_lv"; return 0; }
  [ -s "$1" ] && return 1; return 0
}
# lock_dead <path> <holder judged>: 0 when <path> is still that stale lock.
lock_dead() {
  _lf=$1; if [ -d "$_lf" ] && [ -e "$_lf/pid" ]; then _lf="$_lf/pid"; fi
  _lm=$(stat -c %Y "$_lf" 2>/dev/null || stat -f %m "$_lf" 2>/dev/null) || return 1
  _la=$(( $(date +%s) - _lm )); _ll=$LOCK_DEAD_S
  case $1 in *TICKETS.md.lock*) _ll=$LOCK_BOARD_S ;; esac
  [ "$_la" -gt "$LOCK_STALE_S" ] || return 1
  [ ! -d "$1" ] || return 0
  _lv=$(lock_read "$1") || return 1
  [ "$_lv" = "$2" ] || return 1
  [ -n "$2" ] && [ "$_la" -le "$_ll" ] || return 0
  set -- $2
  [ "${2:-}" = sh ] && [ "${3:-}" = "${LOCK_ME##* sh }" ] || return 1
  case "$1" in ''|*[!0-9]*) return 1 ;; esac
  ! kill -0 "$1" 2>/dev/null
}
# lock_steal <path> <holder judged>: rename away, then delete. Re-judged once
# renamed; a lock that is not the one judged (only possible when a holder
# suspended past LOCK_DEAD_S released inside this break) is put back - linked,
# or an exclusive copy where links are not supported.
lock_steal() {
  _lb="$1.broken.$$"; rm -rf "$_lb" 2>/dev/null || :
  mv "$1" "$_lb" 2>/dev/null || return 0   # gone: released, or broken already
  if [ ! -d "$_lb" ] && _lv=$(lock_read "$_lb") && [ "$_lv" != "$2" ]; then
    ln "$_lb" "$1" 2>/dev/null || { ( set -C; cat "$_lb" > "$1" ) 2>/dev/null || :; }
  fi
  rm -rf "$_lb" 2>/dev/null || :
}
lock_break() {   # <holder judged>
  _lg="$LOCK.break"
  if ! ( set -C; echo "$LOCK_ME" > "$_lg" ) 2>/dev/null; then
    _lc2=$(lock_read "$_lg") && lock_dead "$_lg" "$_lc2" && lock_steal "$_lg" "$_lc2" || :
    return 0
  fi
  lock_dead "$LOCK" "$1" && lock_steal "$LOCK" "$1" || :
  [ "$(lock_read "$_lg" 2>/dev/null)" = "$LOCK_ME" ] && rm -f "$_lg" 2>/dev/null || :
}
# Spins on the exclusive create; the holder is read and judged every 10th spin
# only (a fork costs ~100 ms on MSYS).
lock() {
  lock_id; LOCK="${1:-$RUN.lock}"; _li=0
  until ( set -C; echo "$LOCK_ME" > "$LOCK" ) 2>/dev/null; do
    _li=$((_li+1))
    # A290: a holder that died can keep the board for LOCK_BOARD_S; say why nothing happens
    [ "$_li" != 40 ] || echo "relay-morpheus.sh: waiting for the lock $LOCK, held by '$(lock_read "$LOCK" 2>/dev/null)'" >&2
    if [ $((_li % 10)) = 1 ] && _lc=$(lock_read "$LOCK"); then
      lock_dead "$LOCK" "$_lc" && lock_break "$_lc" || :
    fi
    sleep 0.1 2>/dev/null || sleep 1
  done
}
# No EXIT trap: this file is sourced by cmd_selftest, whose own cleanup trap a
# lock() installed here would silently replace - which leaked one mktemp dir
# per selftest run. Release is explicit, on both the success and failure paths.
# Ours (it reads as LOCK_ME) is removed; someone else's is left; an unreadable
# read is retried. Only a hold past LOCK_DEAD_S can be broken, so ours cannot
# turn over between that read and the rm otherwise. Never fails: the mutation
# already landed.
unlock() {
  if [ -n "$LOCK" ]; then
    _lk=0
    while [ "$_lk" -lt 20 ] && [ -e "$LOCK" ]; do
      if _lc=$(lock_read "$LOCK"); then
        [ "$_lc" = "$LOCK_ME" ] && rm -f "$LOCK" 2>/dev/null || :
        [ -e "$LOCK" ] && [ "$_lc" = "$LOCK_ME" ] || break
      fi
      _lk=$((_lk+1)); sleep 0.05 2>/dev/null || sleep 1
    done
  fi
  LOCK=""
}

# lock_ours: 0 while $LOCK names us; an unreadable read is retried.
lock_ours() {
  for _lk in 1 2 3 4 5; do
    if _lc=$(lock_read "$LOCK"); then [ "$_lc" = "$LOCK_ME" ]; return; fi
    sleep 0.05 2>/dev/null || sleep 1
  done
  return 1
}
# lock_held: renew $LOCK while it is ours (A305), never another holder's (A290); 0 when it still is.
lock_held() { lock_ours && { touch -c "$LOCK" 2>/dev/null || :; } && lock_ours; }

# Touch `updated:` on every mutation. A run file whose header is older than its
# rows has been edited by hand, which is allowed but worth being able to see.
stamp_updated() {
  t=$(now)
  awk -v t="$t" '/^started: /{sub(/updated: .*/, "updated: " t)} {print}' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
}

# A129: a run or stage worktree sits under <repo>/.skillator/worktrees/, and
# its files' paths can pass Windows' 260-character limit ("Filename too
# long"). On Windows (Git Bash, MSYS, Cygwin) every worktree is created with
# core.longpaths on, and keeps it in its config.
on_windows() { case "$(uname -s 2>/dev/null)" in MINGW*|MSYS*|CYGWIN*) return 0 ;; esac; return 1; }
wt_add() {   # <git -C dir> <worktree add args...>
  _wd=$1; shift
  if on_windows; then git -c core.longpaths=true -C "$_wd" worktree add "$@"; else git -C "$_wd" worktree add "$@"; fi
}
wt_longpaths() { if on_windows; then git -C "$1" config core.longpaths true >/dev/null 2>&1 || :; fi; }

cmd_init() {
  here=0; rown=
  while :; do
    case "${1:-}" in
      --here) here=1; shift ;;
      --owner) [ "$#" -ge 2 ] || die "init: --owner needs an @handle"; rown=$2; shift 2 ;;
      *) break ;;
    esac
  done
  plan="${1:-}"; title="${2:-}"; [ "$#" -ge 2 ] && shift 2 || set --
  [ -n "$RUN" ] || RUN=""
  [ -n "$plan" ] && [ -n "$title" ] && [ "$#" -gt 0 ] \
    || die "usage: relay-morpheus.sh init [--here] [--owner @handle] <plan> <title> <stage>..."
  # A `|` in a stage name adds a column, and every later read is positional -
  # the state would be written into the name cell and the sha into heartbeat,
  # silently, with no error anywhere. Checked before any number is reserved.
  for s in "$@"; do
    case "$s" in *'|'*) die "stage name contains '|', which would shift every column: $s" ;; esac
  done
  [ -z "$rown" ] || owner_check "$rown"
  if [ -z "$RUN" ]; then
    mkdir -p "$DIR"
    id=$(alloc RUN 1 "$DIR") || exit 1
    id=$(pad_id "$id")   # F44: RUN-0012, in every name made below
    RUN="$DIR/run-$id-$(slug "$title").md"
  else
    id=$(id_of "$RUN")
    [ -n "$id" ] || id=0001
  fi
  [ -f "$RUN" ] && die "run file already exists: $RUN (a run file is never overwritten)"
  mkdir -p "$(dirname "$RUN")"
  # Stage numbers continue after the highest any run has used, so "stage 24"
  # names one stage in the whole project, not one per run.
  nums=$(alloc S "$#" "$(dirname "$RUN")") || exit 1
  # F35: the run's own worktree and branch, so its stages commit there and
  # never in an index another run shares. Off with --here, outside git, before
  # the first commit, or RELAY_WORKTREE=off.
  wt=; br=
  # It branches from the caller's HEAD - the branch the user is on - and an
  # uncommitted plan file is copied in, so the stages can read what they build.
  if [ "$here" = 0 ] && [ "${RELAY_WORKTREE:-on}" != off ] && _mr=$(main_of) \
     && _hd=$(git rev-parse -q --verify HEAD 2>/dev/null); then
    br="run/RUN-$id-$(slug "$title")"
    # A126: inside the repo, where the session's allowed folders reach - a
    # sibling <repo>.runs/ left every dispatched agent's shell refused. The
    # `*` .gitignore keeps the checkouts out of git, grep and codegraph.
    mkdir -p "$_mr/.skillator/worktrees"
    [ -f "$_mr/.skillator/worktrees/.gitignore" ] || printf '*\n' > "$_mr/.skillator/worktrees/.gitignore"
    wt="$_mr/.skillator/worktrees/RUN-$id-$(slug "$title")"
    wt_add "$_mr" -q -b "$br" "$wt" "$_hd" >/dev/null 2>&1 \
      || die "could not create the run worktree $wt on branch $br (use --here to run in this checkout)"
    wt_longpaths "$wt"
    if [ -f "$plan" ] && [ -n "$(git status --porcelain -- "$plan" 2>/dev/null)" ]; then
      _pr=$(git ls-files --full-name --others --cached -- "$plan" 2>/dev/null | head -1)
      [ -n "$_pr" ] || _pr=$(git rev-parse --show-prefix 2>/dev/null)$plan
      mkdir -p "$(dirname "$wt/$_pr")" && cp "$plan" "$wt/$_pr" \
        && echo "note: $plan is not committed - copied into the run worktree" >&2
    fi
  fi
  t=$(now)
  {
    echo "# RUN-$id - $title"
    echo "plan: $plan"
    echo "started: $t   updated: $t"
    [ -z "$wt" ] || { echo "worktree: $wt"; echo "branch: $br"; }
    [ -z "$rown" ] || echo "owner: $rown"
    echo
    echo "## Stages"
    echo "| # | stage | state | owner | heartbeat | landed |"
    echo "|---|-------|-------|-------|-----------|--------|"
    for s in "$@"; do
      n=$(printf '%s\n' "$nums" | head -1); nums=$(printf '%s\n' "$nums" | sed 1d)
      echo "| $n | $s |   | - | - | - |"
    done
    echo
    echo "## In flight"
    echo
    echo "## Rulings"
  } > "$RUN"
  echo "$RUN"
  # The whole point of the id: this line is what gets pasted into another
  # session, or said out loud. A path is not a sentence.
  echo "hand this to any session:  continue RUN-$id"
  [ -z "$wt" ] || echo "stages work and commit in:  $wt  (branch $br)"
}

# F35: a run's worktree, recreated from its branch when the directory is gone
# (deleted, another machine). Prints the path; nothing for a --here run.
hdr_field() { sed -n '/^## /q; s/^'"$2"': //p' "$1" | head -1; }   # <run file> <key>, header only
worktree_of() {   # <run file> [ro]  - ro: report a missing worktree, never recreate it
  _w=$(hdr_field "$1" worktree); _b=$(hdr_field "$1" branch)
  [ -n "$_w" ] || return 0
  # Recreated only while the run has open work: a finished run's branch is
  # merged, and a fresh checkout of it helps nobody. The prune drops the
  # missing worktree's registration, which `worktree add` would refuse.
  if [ "${2:-}" != ro ] && [ ! -d "$_w" ] && [ -n "$_b" ] && _mr=$(main_of) \
     && awk 'BEGIN{FS="|"} /^\| *[0-9]+ *\|/{s=$4; gsub(/ /,"",s); if (s != "x" && s != ">") o=1} END{exit !o}' "$1"; then
    git -C "$_mr" worktree prune 2>/dev/null || :
    if _we=$(wt_add "$_mr" -q "$_w" "$_b" 2>&1); then wt_longpaths "$_w"; echo "# worktree recreated from $_b" >&2
    else printf '%s  (branch %s) - MISSING: git could not recreate it: %s\n' "$_w" "$_b" "$(printf '%s' "$_we" | head -1)"; return 0; fi
  fi
  [ -d "$_w" ] || { printf '%s  (branch %s) - MISSING\n' "$_w" "$_b"; return 0; }
  printf '%s  (branch %s)\n' "$_w" "$_b"
}

# A stage found mid-run gets its row the same way init's did: the next serial
# number, appended after the last row. Printed so the caller can say `stage <n>`.
cmd_add() {
  name="$1"
  [ -n "$name" ] && [ "$#" = 1 ] || die "usage: relay-morpheus.sh add <stage>"
  case "$name" in *'|'*) die "stage name contains '|', which would shift every column: $name" ;; esac
  need_run
  n=$(alloc S 1 "$(dirname "$RUN")") || exit 1
  lock
  # After the last table row of `## Stages`; the separator row counts, so an
  # empty table still takes its first row in the right place.
  awk -v row="| $n | $name |   | - | - | - |" '
    { line[NR]=$0 }
    /^## Stages/ { on=1; next }
    on && /^## / { on=0 }
    on && /^\|/ { last=NR }
    END {
      if (!last) exit 3
      for (i=1; i<=NR; i++) { print line[i]; if (i==last) print row }
    }' "$RUN" > "$RUN.tmp.$$" \
    || { rm -f "$RUN.tmp.$$"; unlock; die "no stage table in $RUN"; }
  mv "$RUN.tmp.$$" "$RUN"
  stamp_updated
  unlock
  echo "$n"
}

# Rows are keyed by stage number, so a redispatch rewrites its row instead of
# appending a second one - that is what makes a resume idempotent.
cmd_stage() {
  n="$1"; state="$2"; owner="$3"; landed="$4"
  [ -n "$n" ] || die "usage: relay-morpheus.sh stage <n> <state> [owner] [landed]"
  case "$state" in ''|'~'|x|'!'|'?'|'>') ;; *) die "unknown state: $state (one of '' ~ x ! ? >)" ;; esac
  # Same reason `init` refuses it in a stage name: a `|` adds a column, and the
  # next positional read writes state into the wrong cell. `landed` takes a
  # path, so this is reachable without an exotic owner string.
  for v in "$owner" "$landed"; do
    case "$v" in *'|'*) die "'|' in owner/landed would shift every column: $v" ;; esac
  done
  [ "$state" = x ] && [ -z "$landed" ] \
    && die "stage $n marked landed with no sha or path - that is the lie the next session believes"
  # F33: a re-planned row is closed, so it names where its work went.
  [ "$state" = '>' ] && [ -z "$landed" ] \
    && die "stage $n marked re-planned with no 'stage <new>' - a closed row names where its work went"
  need_run
  lock
  # F279: only the run's driver lands an assigned stage (the assignee replies ready).
  if [ "$state" = x ] && [ -n "$(assigned_of "$n")" ]; then
    hdr_check; _sd=$(hdr_driver); _sd=${_sd%% *}
    [ -n "${RELAY_CHAIN_DRIVER:-}" ] && [ "$_sd" != - ] && [ "$_sd" = "$RELAY_CHAIN_DRIVER" ] \
      || refuse "stage $n is assigned - only the run's driver ($_sd) lands it (RELAY_CHAIN_DRIVER)"
  fi
  set_row "$n" "$state" "$owner" "$landed" || die "no stage $n in $RUN"
  # A153: a landed or re-planned stage is no longer in flight; a failed one keeps its block.
  case "$state" in x|'>') drop_inflight "$n" ;; esac
  stamp_updated
  unlock
  # F36: any state but in flight frees the stage's files (landed, failed,
  # re-planned, parked, reset). Chain runs only: nothing else takes a lease.
  if [ "$state" != '~' ] && has_chain; then lease_locked lease_release_ "$(run_tag)" "$n" || :; fi
}

# Rewrite row <n>'s state/owner/heartbeat/landed. The caller holds the lock;
# returns non-zero when there is no such row.
set_row() {
  t=$(now)
  awk -v n="$1" -v st="$2" -v ow="$3" -v la="$4" -v t="$t" -v F=0 '
    BEGIN{FS="|"; OFS="|"}
    /^\| *[0-9]+ *\|/ {
      num=$2; gsub(/ /,"",num);
      if (num==n) {
        found=1;
        $4=" " (st=="" ? " " : st) " ";
        if (ow!="") $5=" " ow " ";
        $6=" " t " ";
        if (la!="") $7=" " la " ";
        print; next;
      }
    }
    {print}
    END{ if(!found) exit 3 }' "$RUN" > "$RUN.tmp.$$" \
    || { rm -f "$RUN.tmp.$$"; return 3; }
  mv "$RUN.tmp.$$" "$RUN"
}

cmd_heartbeat() {
  n="${1:-}"; [ -n "$n" ] || die "usage: relay-morpheus.sh heartbeat <n> [--driver TAG]"
  shift; ME="${RELAY_CHAIN_DRIVER:-}"
  while [ "$#" -gt 0 ]; do
    case $1 in --driver) [ "$#" -ge 2 ] || die "heartbeat: --driver needs a value"; ME=$2; shift ;; *) die "heartbeat: unknown flag $1" ;; esac
    shift
  done
  need_run
  # A184: read and refresh heartbeat under the same mutation lock, updating only
  # the heartbeat field without overwriting state or landed SHA.
  lock
  st=$(awk -v n="$n" -v t="$(now)" -v sc="$RUN.st.$$" '
    BEGIN { FS = "|"; OFS = "|" }
    /^\| *[0-9]+ *\|/ {
      num = $2; gsub(/ /, "", num)
      if (num == n) {
        found = 1; s = $4; gsub(/ /, "", s); print s > sc
        $6 = " " t " "
      }
    }
    { print }
    END { if (!found) exit 3 }' "$RUN" > "$RUN.tmp.$$" && mv "$RUN.tmp.$$" "$RUN" && cat "$RUN.st.$$") \
    || { rm -f "$RUN.tmp.$$" "$RUN.st.$$"; die "no stage $n in $RUN"; }
  rm -f "$RUN.st.$$"
  # F31: the driver's own heartbeat keeps its stamp fresh - a live driver in a
  # 40-minute stage is not stale. Anyone else's leaves the stamp alone.
  if is_me; then touch_driver; fi
  stamp_updated
  unlock
  if [ "$st" = '~' ] && has_chain && [ -n "$(stage_files "$n")" ]; then
    _hb=$(lease_locked lease_beat_ "$(run_tag)" "$n") || _hb=
    [ "$_hb" != 0 ] || echo "WARNING: stage $n holds no lease on its files any more - another run took it as stale and may be editing them; tell the user before landing" >&2
  fi
}

# One line per run, newest last, with the sentence that resumes it.
# B62: one awk pass over every run file - the old per-file sed/awk/grep took
# ~9 processes a run, 37 s for 44 runs under Git Bash, past the board's call
# timeout. Same output: id as id_of, title/plan/owner/worktree as the sed and
# hdr_field reads, counts and open stages as before. LC_ALL=C pads by bytes,
# as sh printf does.
cmd_list() {
  _rl=$(runs_sorted)
  [ -n "$_rl" ] || { echo "no runs in $DIR"; return 0; }
  printf '%s\n' "$_rl" | LC_ALL=C awk '
    function idof(f,   b) {
      b = f; sub(/.*\//, "", b); if (substr(b, 1, 4) == "run-") b = substr(b, 5)
      sub(/-.*/, "", b); sub(/\.md$/, "", b)
      if (b !~ /^[0-9]+$/) return "?"
      sub(/^0+/, "", b); if (b == "") b = "0"
      if (length(b) > 9) return "?"
      while (length(b) < 4) b = "0" b
      return b
    }
    function trim(x) { gsub(/ /, "", x); return x }
    {
      f = $0; if ((getline probe < f) < 0) next; close(f)
      any = 1; title = ""; plan = ""; ow = ""; wt = ""; seat = 0; hdr = 1; owf = 0; wtf = 0; tot = 0; dn = 0; open = ""; ln = 0
      while ((getline line < f) > 0) {
        ln++
        if (ln == 1 && sub(/^# RUN[-a-zA-Z0-9]* *- */, "", line)) title = line
        else if (ln == 2 && sub(/^plan: */, "", line)) plan = line
        if (hdr && line ~ /^## /) hdr = 0
        if (hdr && !owf && index(line, "owner: ") == 1) { owf = 1; ow = substr(line, 8) }
        if (hdr && !wtf && index(line, "worktree: ") == 1) { wtf = 1; wt = substr(line, 11) }
        if (index(line, "seat: ") == 1) seat = 1
        if (line ~ /^\| *[0-9]+ *\|/) {
          split(line, c, "|"); st = trim(c[4]); tot++
          if (st == "x" || st == ">" || st == "-") dn++
          if (st == "~" || st == "!" || st == "?") open = open (open == "" ? "" : ",") trim(c[2])
        }
      }
      close(f)
      id = idof(f)
      printf "RUN-%s  %-42s  %s/%s done", id, title, dn, tot
      if (open != "") printf "  (stage %s open)", open
      printf "\n          plan: %s\n", plan
      if (seat) printf "          gauntlet-usage: yes\n"
      if (ow != "") printf "          owner: %s\n", ow
      if (wt != "") printf "          worktree: %s\n", wt
      printf "          resume: continue RUN-%s\n", id
    }
    END { if (!any) printf "no runs in %s\n", dir }' dir="$DIR"
}

# Everything a session that has never seen this work needs, in one paste.
cmd_resume() {
  [ -n "${1:-}" ] || die "usage: relay-morpheus.sh resume <id> [--read-only]"
  case "${2:-}" in '') _ro= ;; --read-only) _ro=ro ;; *) die "resume: unknown flag $2" ;; esac
  f=$(resolve "$1") || die "no run matching '$1' - see: relay-morpheus.sh list"
  echo "# Resuming $f"
  echo "# Read the plan named below, then the ledger, then start at the first"
  echo "# stage that is not x. The In-flight block holds the exact prompt to"
  echo "# redispatch anything that was running."
  w=$(worktree_of "$f" "$_ro")
  [ -z "$w" ] || echo "# Stages work and commit in: $w"
  ow=$(hdr_field "$f" owner)
  [ -z "$ow" ] || echo "# Run owner: $ow"
  echo
  cat "$f"
}

cmd_status() {
  pick_run; [ -f "$RUN" ] || return 0
  ow=$(hdr_field "$RUN" owner); [ -z "$ow" ] || echo "owner: $ow"
  sed -n '/^## Stages/,/^## In flight/p' "$RUN" | sed '$d'
}

# F263: the run as one fixed-width table. A blocked stage stays blocked.
# A later stage that does not wait on it still runs. Questions are the
# blocked rows, asked once after the table.
cmd_report() {
  pick_run; [ -f "$RUN" ] || { echo "no run"; return 0; }
  awk '
    function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
    function cut(s, n) { return length(s) > n ? substr(s, 1, n) : s }
    function pad(s, n) { s = cut(s, n); return s sprintf("%*s", n - length(s), "") }
    BEGIN { FS = "|" }
    /^## / { sec = $0; next }
    sec ~ /^## Stages/ && /^\| *[0-9]+ *\|/ {
      n = trim($2) + 0; name[n] = trim($3); st[n] = trim($4); land[n] = trim($6); order[++k] = n
    }
    sec ~ /^## Chain/ && /^### / && match($0, /stage [0-9]+/) { cur = substr($0, RSTART + 6, RLENGTH - 6) + 0 }
    sec ~ /^## Chain/ && index($0, "tickets: ") == 1 { t = substr($0, 10); gsub(/ /, "", t); if (cur != "") tickets[cur] = t }
    END {
      print pad("stage", 24) pad("ticket", 16) pad("status", 14) pad("work done", 16) "remaining work"
      if (!k) { print pad("-", 24) pad("-", 16) pad("not started", 14) pad("none", 16) "none"; exit }
      for (i = 1; i <= k; i++) {
        n = order[i]; nm = name[n]; if (nm == "") nm = n
        tk = tickets[n]; if (tk == "") tk = "-"
        s = st[n]
        if (s == "" || s == "pending") { status = "not started"; done = "none"; left = nm }
        else if (s == "~") { status = "in progress"; done = "started"; left = nm }
        else if (s == "x" || s == ">") { status = "done"; done = (land[n] == "" || land[n] == "-") ? "landed" : land[n]; left = "none" }
        else if (s == "!" || s == "?") { status = "blocked"; done = "stopped"; left = "ask at the end" }
        else if (s == "-") { status = "done"; done = "cancelled"; left = "none" }
        else { status = s; done = "none"; left = nm }
        print pad(nm, 24) pad(tk, 16) pad(status, 14) pad(done, 16) left
      }
    }' "$RUN"
}

# F44: `owner @handle` writes (or replaces) the run's `owner:` header line,
# `owner -` removes it - under the run lock, header only (before the first `## `).
cmd_owner() {
  [ "$#" = 1 ] || die "usage: relay-morpheus.sh [<id>] owner @handle | -"
  need_run
  _ov=$1; if [ "$_ov" = - ]; then _ov=; else owner_check "$_ov"; fi
  lock
  RELAY_OWNER=$_ov awk '
    { line[NR] = $0 }
    END {
      v = ENVIRON["RELAY_OWNER"]; h = NR + 1
      for (i = 1; i <= NR; i++) if (line[i] ~ /^## /) { h = i; break }
      for (i = 1; i < h; i++) { if (!o && index(line[i], "owner: ") == 1) o = i; if (line[i] != "") last = i }
      for (i = 1; i <= NR; i++) {
        if (i == o) { if (v != "") print "owner: " v; continue }
        print line[i]
        if (!o && i == last && v != "") print "owner: " v
      }
    }' "$RUN" > "$RUN.tmp.$$" || { rm -f "$RUN.tmp.$$"; die "owner: could not rewrite $RUN"; }
  mv "$RUN.tmp.$$" "$RUN"
  stamp_updated
  unlock
  if [ -n "$_ov" ]; then echo "RUN-$(id_of "$RUN") owner: $_ov"; else echo "RUN-$(id_of "$RUN") owner cleared"; fi
}

# The network-loss list: in-flight rows nobody has heard from. This is the only
# signal there is - a dropped agent sends no error, it just stops reporting.
cmd_orphans() {
  limit="${1:-20}"; pick_run; [ -f "$RUN" ] || return 0; t=$(now)
  rows=$(awk 'BEGIN{FS="|"} /^\| *[0-9]+ *\|/{s=$4;gsub(/ /,"",s); if(s=="~"){num=$2;gsub(/ /,"",num); hb=$6;gsub(/ /,"",hb); name=$3;gsub(/^ +| +$/,"",name); print num "\t" hb "\t" name}}' "$RUN")
  [ -n "$rows" ] || { echo "no stages in flight"; return 0; }
  echo "$rows" | while IFS="$(printf '\t')" read -r num hb name; do
    [ "$hb" = "-" ] && { echo "stage $num ($name): in flight, never reported"; continue; }
    a=$(age_min "$hb" "$t")
    if [ "$a" -ge "$limit" ]; then
      echo "stage $num ($name): silent ${a}m (limit ${limit}m) - redispatch from its In-flight block"
    fi
  done
}

# ---------------------------------------------------------------- leases ----
# F36: a stage's `files:` are leased across runs at dispatch, in one registry
# per clone - `<git-common-dir>/skillator/leases`, which every worktree of the
# clone shares - one tab-separated line per path: `path RUN-n stage driver
# heartbeat`. A path another run's stage holds with a live heartbeat (younger
# than RELAY_LEASE_STALE, 20 min) refuses the dispatch; a stale one is taken,
# with a ruling. Landing, failing or re-planning a stage releases its leases;
# its heartbeat refreshes them. Paths meet as in chain next: equal, or one a
# directory of the other. Leases are between runs - stages of one run are
# kept apart by chain next. Outside git there is no registry and no lease.
TAB=$(printf '\t')
# F44: a run's lease tag is its id as its FILE spells it - RUN-0012 for a run
# named since F44, RUN-7 for one named before - so a pre-F44 relay-morpheus
# sharing the registry still matches its own rows. Every read here compares
# by number, so both spellings are one run.
run_tag() { _rt=${RUN##*/}; _rt=${_rt#run-}; _rt=${_rt%%-*}; _rt=${_rt%.md}; case $_rt in ''|*[!0-9]*) _rt= ;; esac; echo "RUN-$_rt"; }
lease_meet() {
  [ "$1" = "$2" ] && return 0
  case "$2" in "$1"/*) return 0 ;; esac
  case "$1" in "$2"/*) return 0 ;; esac
  return 1
}
# The stage's files: lines from its chain block, normalised as chain next does.
stage_files() {
  awk -v n="$1" '
    function norm(p) { gsub(/\\/, "/", p); sub(/^[ \t]+/, "", p); sub(/[ \t\r]+$/, "", p)
      while (substr(p, 1, 2) == "./") p = substr(p, 3)
      while (length(p) > 1 && substr(p, length(p)) == "/") p = substr(p, 1, length(p) - 1); return p }
    /^## / { sec = $0; cs = 0; next }
    sec == "## Chain" && /^### / { cs = index($0, " - stage " n " - ") && $0 ~ /^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage /; inp = 0; next }
    sec == "## Chain" && cs && !inp { if ($0 == "prompt: |") inp = 1
      else if (index($0, "files: ") == 1) { m = split(substr($0, 8), w, /,/); for (i = 1; i <= m; i++) { q = norm(w[i]); if (q != "") print q } } }
  ' "$RUN"
}
# lease_locked <fn> <args...>: <fn> with the registry path appended, under the
# registry's own lock; a run lock the caller holds is kept.
# Its variables are _q*: lock() and lock_break() use _l* (sh has no `local`).
lease_locked() {
  _qg=$(git -C "$(dirname "$RUN")" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 0
  mkdir -p "$_qg/skillator" 2>/dev/null || return 0
  _qsv=$LOCK; LOCK=; lock "$_qg/skillator/leases.lock"
  _qrc=0; "$@" "$_qg/skillator/leases" || _qrc=$?
  unlock; LOCK=$_qsv; return $_qrc
}
leases_to() { lease_locked lease_foreign_ "$(run_tag)" > "$1" 2>/dev/null || :; }   # <file>: other runs' live leases
lease_line() { printf '%s\t%s\t%s\t%s\t%s\n' "$@"; }
# <run> <stage> <driver> <files file> <registry>: prints LEASED ... and returns
# 2 on a live foreign lease; prints TOOK ... for stale ones it took.
lease_take_() {
  _lr=$1 _ls=$2 _ld=$3 _lf=$4 _lreg=$5 _lt=$(now) _lst=${RELAY_LEASE_STALE:-20} _lhit= _ltook=
  [ -f "$_lreg" ] || : > "$_lreg"
  : > "$_lreg.new.$$"
  while IFS="$TAB" read -r lp lr ls ld lh; do
    [ -n "$lp" ] || continue
    _lsame=0; ! same_run "$lr" "$_lr" || _lsame=1   # F44: RUN-7 and RUN-0007 are one run
    [ "$_lsame" = 1 ] && [ "$ls" = "$_ls" ] && continue   # a redispatch replaces its own
    if [ "$_lsame" = 0 ]; then
      _lo=0; while IFS= read -r fp; do lease_meet "$lp" "$fp" && { _lo=1; break; }; done < "$_lf"
      if [ "$_lo" = 1 ]; then
        _la=$(age_min "$lh" "$_lt")
        if [ "$_la" -lt "$_lst" ]; then _lhit="LEASED $lp $lr stage $ls"; break; fi
        _ltook="${_ltook:+$_ltook; }lease on $lp from $lr stage $ls was ${_la}m stale (limit ${_lst}m), taken"
        continue
      fi
    fi
    lease_line "$lp" "$lr" "$ls" "$ld" "$lh" >> "$_lreg.new.$$"
  done < "$_lreg"
  if [ -n "$_lhit" ]; then rm -f "$_lreg.new.$$"; echo "$_lhit"; return 2; fi
  while IFS= read -r fp; do lease_line "$fp" "$_lr" "$_ls" "$_ld" "$_lt" >> "$_lreg.new.$$"; done < "$_lf"
  mv "$_lreg.new.$$" "$_lreg"
  [ -z "$_ltook" ] || echo "TOOK $_ltook"
}
lease_release_() {   # <run> <stage> <registry>
  [ -f "$3" ] || return 0
  awk -F "$TAB" -v r="$1" -v s="$2" "$AWK_CN"' !(cn($2) == cn(r) && $3 == s)' "$3" > "$3.new.$$" && mv "$3.new.$$" "$3"
}
lease_beat_() {   # <run> <stage> <registry>: prints how many leases it refreshed
  [ -f "$3" ] || { echo 0; return 0; }
  awk -F "$TAB" -v OFS="$TAB" -v r="$1" -v s="$2" -v t="$(now)" -v c="$3.count.$$" "$AWK_CN"' cn($2) == cn(r) && $3 == s { $5 = t; k++ } { print } END { print k + 0 > c }' "$3" > "$3.new.$$" && mv "$3.new.$$" "$3"
  cat "$3.count.$$"; rm -f "$3.count.$$"
}
lease_foreign_() {   # <run> <registry>: other runs' live leases
  [ -f "$2" ] || return 0
  _lt=$(now); _lst=${RELAY_LEASE_STALE:-20}
  while IFS="$TAB" read -r lp lr ls ld lh; do
    [ -n "$lp" ] || continue
    ! same_run "$lr" "$1" || continue
    [ "$(age_min "$lh" "$_lt")" -lt "$_lst" ] && lease_line "$lp" "$lr" "$ls" "$ld" "$lh"
  done < "$2"
  return 0
}

# F36 (D1): TICKETS.md is written in the main checkout only, under its own
# lock - one board, however many run worktrees there are.
cmd_board() {
  bid=${1:-}; mk=${2-}
  [ "$#" = 2 ] || die "usage: relay-morpheus.sh board <ID> <mark>  (mark: ' ' ~ c b % ^ ! ? > x -)"
  printf '%s' "$bid" | grep -Eqx '[A-Z]{1,3}[0-9]+[a-z]?' || die "board: '$bid' is not a ticket id"
  # F45: '?' is decide (tickets-zordon), an open state like '!'.
  # F62: '%' is dev testing (tickets-zordon), open too. F262: 'b' is bench testing, open too. F216: every box; the flow says which moves.
  # F218: no [v] box - nothing writes it; a legacy [v] row moves as [%] (to [%] it is a box-only flip)
  case "$mk" in ' '|'~'|c|b|'%'|'^'|'!'|'?'|'>'|x|'-') ;; *) die "board: mark is one of ' ' ~ c b % ^ ! ? > x -" ;; esac
  _bm=$(main_of) || _bm=$(pwd); _bf="$_bm/TICKETS.md"
  [ -f "$_bf" ] || die "board: no $_bf"
  _bsv=$LOCK; LOCK=; lock "$_bf.lock"
  # F82: never a stale board - the guard first, under the lock (its report on
  # stderr; a refusal is ours, exit 2), and the flip committed at once.
  _bfr=''
  for _c in "$HERE/../../practice/scripts/board-fresh.sh" "$HERE/../../../practice/scripts/board-fresh.sh"; do
    [ -f "$_c" ] && { _bfr=$_c; break; }
  done
  if [ -n "$_bfr" ] && ! sh "$_bfr" "$_bm"; then
    unlock; LOCK=$_bsv
    echo "REFUSED: board: $bid not flipped - see board-fresh's report above" >&2
    exit 2
  fi
  lock_held || :; _bwas=$(cksum < "$_bf")   # A305: the board as every read below must find it
  # F109: the box before the flip - a move out of [~] keeps the worker's session tag (A143)
  _bo=$(awk -v id="$bid" 'substr($0, 1, 3) == "- [" && substr($0, 5, 2) == "] " && substr($0, 7, length(id) + 1) == id " " { print substr($0, 4, 1); exit }' "$_bf")
  # F216: only a move `ticket-meta flow` draws (from the box now, to the mark) under a box-only key - a move
  # whose key writes notes or tags is ticket-meta's; no flow, [ ] -> [~] only
  if [ -n "$_bo" ] && [ "$_bo" != "$mk" ]; then
    _bnf=; _bfl=$(tmeta_at "$_bm" flow 2>/dev/null) || _bfl=
    _bfl=$(printf '%s' "$_bfl" | tr -d '\r')
    [ -n "$_bfl" ] || { _bnf=1; _bfl="start$TAB[ ]$TAB[~]"; }
    _brf=$(printf '%s\n' "$_bfl" | awk -F "$TAB" -v id="$bid" -v f="[$_bo]" -v t="[$mk]" '
      BEGIN { if (f == "[v]") f = "[%]"
              split("[ ]=pending|[~]=in progress|[c]=coded|[%]=dev testing|[b]=bench testing|[^]=live testing|[!]=blocked|[?]=decide|[>]=deferred|[x]=done|[-]=cancelled", a, "|")
              for (i in a) n[substr(a[i], 1, 3)] = substr(a[i], 5)
              split("start|coded|unblock|hand cancel", b, "|")
              for (i in b) bo[b[i]] = 1 }
      $2 == f && $3 == t { if ($1 in bo) ok = 1; else if (k == "") k = $1 }
      $2 == f && $3 != f && !($3 in s) { s[$3] = 1; l = l (l == "" ? "" : ", ") $3 " " n[$3] }
      END { if (ok || f == t) exit
            if (k != "") printf "%s is %s %s - board %s is drawn only as ticket-meta %s; run that\n", id, f, n[f], t, k
            else printf "%s is %s %s - board %s is not drawn; from %s the flow allows: %s\n", id, f, n[f], t, f, (l == "" ? "nothing" : l) }')
    if [ -n "$_brf" ]; then
      unlock; LOCK=$_bsv
      [ -z "$_bnf" ] || echo "note: no ticket-meta flow (missing or failed) - board allows only [ ] -> [~]" >&2
      printf '%s\n' "$_brf" >&2
      exit 1
    fi
  fi
  # P4: [!] -> [ ] drops the (blocked: ..) note, as ticket-meta unblock does
  if awk -v id="$bid" -v mk="$mk" -v o="$_bo" '!f && substr($0, 1, 3) == "- [" && substr($0, 5, 2) == "] " && substr($0, 7, length(id) + 1) == id " " { $0 = "- [" mk substr($0, 5); if (o == "!" && mk == " ") gsub(/[ \t]+\(blocked:[^()]*\)/, ""); f = 1 } { print } END { exit !f }' "$_bf" > "$_bf.tmp.$$"; then
    if ! lock_held || [ "$(cksum < "$_bf")" != "$_bwas" ]; then   # A305: never over another's write
      rm -f "$_bf.tmp.$$"; unlock; LOCK=$_bsv
      die "board: $bid not flipped - another program took the board lock or changed $_bf meanwhile; nothing was written, run it again"
    fi
    mv "$_bf.tmp.$$" "$_bf"
    if git -C "$_bm" ls-files --error-unmatch -- "$_bf" > /dev/null 2>&1 && ! git -C "$_bm" diff --quiet HEAD -- "$_bf" 2> /dev/null &&
       ! git -C "$_bm" commit -q -m "board: $bid [$mk]" -- "$_bf" > /dev/null 2>&1; then
      echo "relay-morpheus.sh: $_bf written but not committed (git refused) - recorded in .skillator/dirty.log" >&2
      [ -z "$_bfr" ] || sh "$_bfr" --record "$_bf" "relay-morpheus board $bid [$mk]${RUN:+ $(run_tag)}"
    fi
    unlock; LOCK=$_bsv
  else rm -f "$_bf.tmp.$$"; unlock; LOCK=$_bsv; die "board: no ticket $bid in $_bf"; fi
  # F106: a flip to ~ is a start - an unowned ticket goes to this session's person (ticket-meta
  # claim, the same call plan/dispatch make); a refusal is a note, the flip stands.
  # F109: the flip is a touch - (@sid:owner:mode), mode workflow when this run's chain says so, else run;
  # the claim stamps with it too, so the stamp below is a no-op, not a second commit
  _md=run; [ -n "${RUN:-}" ] && [ -f "$RUN" ] && [ "$(hdr_mode 2>/dev/null)" = workflow ] && _md=workflow
  if [ "$mk" = '~' ]; then
    ( SKILLATOR_MODE=$_md; export SKILLATOR_MODE; tmeta_at "$_bm" claim "$bid" ) >/dev/null 2>"$_bf.claim.$$" || sed 's/^/note: claim refused - /' "$_bf.claim.$$" >&2
    # F238: and the session claim - [working: <this session>] (ticket-meta start on a [~] row), so the board
    # names its holder; another session's row is refused with the takeover line, a note - the flip stands
    ( SKILLATOR_MODE=$_md; export SKILLATOR_MODE; tmeta_at "$_bm" start "$bid" ) >/dev/null 2>>"$_bf.claim.$$" || sed -n '$s/^/note: session claim refused - /p' "$_bf.claim.$$" >&2
    rm -f "$_bf.claim.$$"
  fi
  case "$_bo$mk" in '~~'|'~c'|[!~]?)
    ( SKILLATOR_MODE=$_md; export SKILLATOR_MODE; tmeta_at "$_bm" stamp "$bid" ) >/dev/null 2>"$_bf.stamp.$$" ||
      sed 's/^/note: stamp failed - /' "$_bf.stamp.$$" >&2
    rm -f "$_bf.stamp.$$" ;;
  esac
  echo "$bid [$mk]"
}

# ------------------------------------------------------------ run queue ----
# F38: runs wait their turn in <main>/.skillator/queue.md and land on main one
# at a time. The file is written only under its own lock.
qfile() {
  if [ -n "${RELAY_DIR:-}" ]; then mkdir -p "$RELAY_DIR"; printf '%s' "$RELAY_DIR/queue.md"; return 0; fi
  _qm=$(main_of) || _qm=$(pwd); mkdir -p "$_qm/.skillator"; printf '%s' "$_qm/.skillator/queue.md"
}
q_init() {
  [ -f "$1" ] || printf '%s\n' "# Run queue" "away: -" "landing: -" "" "| # | run | state | since |" "|---|-----|-------|-------|" > "$1"
}
# F44: rows and the landing header written before F44 (RUN-12) are rewritten
# padded (RUN-0012) under the lock, so every reader sees one form.
q_norm_() {
  awk "$AWK_CN"'
    function pd(x) { x = cn(x); return (x ~ /^[0-9]+$/ && length(x) <= 9) ? sprintf("RUN-%04d", x + 0) : "" }
    BEGIN { FS = OFS = "|" }
    /^\| *[0-9]+ *\|/ && pd($3) != "" { $3 = " " pd($3) " " }
    /^landing: / { w = substr($0, 10); k = index(w, " "); h = k ? substr(w, 1, k - 1) : w
                   if (pd(h) != "") $0 = "landing: " pd(h) (k ? substr(w, k) : "") }
    { print }' "$1" > "$1.tmp.$$" && mv "$1.tmp.$$" "$1"
}
q_locked() {   # <fn> <args...>: fn with the queue file appended, under its lock
  _rqf=$(qfile)
  _rqsv=$LOCK; LOCK=; lock "$_rqf.lock"; q_init "$_rqf"   # created under the lock: two first callers, one header
  q_norm_ "$_rqf"
  _rqrc=0; "$@" "$_rqf" || _rqrc=$?
  unlock; LOCK=$_rqsv; return $_rqrc
}
q_hdr() { sed -n "s/^$1: //p" "$2" | head -1; }
q_sethdr() {   # <key> <value> <file>
  awk -v k="$1: " -v v="$2" 'index($0, k) == 1 { print k v; next } { print }' "$3" > "$3.tmp.$$" && mv "$3.tmp.$$" "$3"
}
# F44: rows match by number - a row queued as RUN-12 is RUN-0012's.
q_state() { awk -v r="$1" -F'|' "$AWK_CN"' /^\| *[0-9]+ *\|/ { if (cn($3) == cn(r)) { s = $4; gsub(/ /, "", s); print s; exit } }' "$2"; }
q_set() {   # <run> <state> <file>
  awk -v r="$1" -v st="$2" -v t="$(now)" -F'|' -v OFS='|' "$AWK_CN"' /^\| *[0-9]+ *\|/ { if (cn($3) == cn(r)) { $4 = " " st " "; $5 = " " t " " } } { print }' "$3" > "$3.tmp.$$" && mv "$3.tmp.$$" "$3"
}
run_id_arg() {   # RUN-12 | run-12 | 12 | RUN-0012 -> RUN-0012
  _ri=$(pad_id "$1") || die "'$1' is not a run id (RUN-0012)"
  echo "RUN-$_ri"
}
qr_add_() {
  resolve "$1" >/dev/null || { echo "no run file for $1 - see: relay-morpheus.sh list" >&2; return 1; }
  [ -z "$(q_state "$1" "$2")" ] || { echo "$1 is already queued ($(q_state "$1" "$2"))"; return 0; }
  _qn=$(awk -F'|' '/^\| *[0-9]+ *\|/ { n = $2 + 0 } END { print n + 1 }' "$2")
  printf '| %s | %s | queued | %s |\n' "$_qn" "$1" "$(now)" >> "$2"; echo "$1 queued (#$_qn)"
}
qr_next_() {
  awk -F'|' "$AWK_CN"' /^\| *[0-9]+ *\|/ { r = $3; s = $4; gsub(/ /, "", r); gsub(/ /, "", s); if (cn(r) ~ /^[0-9]+$/) r = sprintf("RUN-%04d", cn(r))
      if (s == "running" || s == "landing") { busy = busy ? busy : r " " s }
      else if (s == "queued" && first == "") first = r }
    END { if (busy) print "BUSY " busy; else if (first) print "START " first; else print "DONE" }' "$2"
}
qr_set_() {   # <run> <state> <file>
  [ -n "$(q_state "$1" "$3")" ] || { echo "$1 is not in the run queue - queue-run add $1 first" >&2; return 1; }
  # One run at a time: starting refuses while another runs or lands.
  if [ "$2" = running ]; then
    _qb=$(awk -v r="$1" -F'|' "$AWK_CN"' /^\| *[0-9]+ *\|/ { x = $3; s = $4; gsub(/ /, "", x); gsub(/ /, "", s); if (cn(x) != cn(r) && (s == "running" || s == "landing")) { print sprintf("RUN-%04d", cn(x) + 0) " " s; exit } }' "$3")
    [ -z "$_qb" ] || { echo "BUSY $_qb - one run at a time; pause it first, or wait" >&2; return 2; }
  fi
  # A paused or finished run gives up a landing it held.
  _ql=$(q_hdr landing "$3"); canon_tag_ "${_ql%% *}"; [ "$CT" != "$1" ] || [ "$2" = running ] || q_sethdr landing - "$3"
  q_set "$1" "$2" "$3"; echo "$1 $2"
}
# A197: create a distinct follow-up run, migrate only eligible pending stages,
# preserve provenance/dependencies and chosen mode, mark moved stages as '>' in
# the source run, and queue the new follow-up run.
cmd_push_pending() {
  _pp_id= _pp_md=
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --mode) [ "$#" -ge 2 ] || die "push-pending: --mode needs a value"; _pp_md=$2; shift 2 ;;
      --mode=*) _pp_md=${1#--mode=}; shift ;;
      -*) die "push-pending: unknown flag $1" ;;
      *) [ -z "$_pp_id" ] || die "usage: relay-morpheus.sh queue-run push-pending <id> [--mode <mode>]"; _pp_id=$1; shift ;;
    esac
  done
  if [ -z "$_pp_id" ] && [ -n "${RUN:-}" ] && [ -f "$RUN" ]; then _pp_id="RUN-$(id_of "$RUN")"; fi
  [ -n "$_pp_id" ] || die "usage: relay-morpheus.sh queue-run push-pending <id> [--mode <mode>]"
  if [ -n "$_pp_md" ]; then
    case "$_pp_md" in parallel|sequential|workflow|agents) ;; *) die "push-pending: --mode must be parallel, sequential, workflow or agents, got $_pp_md" ;; esac
  fi
  _pp_r=$(run_id_arg "$_pp_id")
  _pp_rf=$(resolve "${_pp_r#RUN-}") || die "no run file for $_pp_r - see: relay-morpheus.sh list"
  _pp_sv_run=$RUN; _pp_sv_dir=$DIR
  RUN=$_pp_rf; DIR=$(dirname "$_pp_rf")
  lock
  _pp_src="RUN-$(id_of "$_pp_rf")"
  # Eligible pending stages: state cell in ## Stages is empty (or 'pending') - never x, ~, !, ?, >
  _pp_stages=$(awk 'BEGIN{FS="|"} /^## /{sec=$0} sec=="## Stages" && /^\| *[0-9]+ *\|/{
    n=$2; gsub(/ /,"",n); s=$4; gsub(/^ +| +$/,"",s)
    if (s=="" || s=="pending") printf "%s%s", (k++ ? "," : ""), n
  }' "$_pp_rf")
  if [ -z "$_pp_stages" ]; then
    unlock; RUN=$_pp_sv_run; DIR=$_pp_sv_dir
    refuse "no eligible pending stages in $_pp_src to push"
  fi
  _pp_cnt=$(printf '%s\n' "$_pp_stages" | tr ',' '\n' | grep -c . || :)
  _pp_title=$(sed -n '1s/^# RUN[-a-zA-Z0-9]* *- *//p' "$_pp_rf" | sed 's/^Follow-up from RUN-[0-9A-Za-z-]*: *//')
  [ -n "$_pp_title" ] || _pp_title="run"
  _pp_plan=$(hdr_field "$_pp_rf" plan); [ -n "$_pp_plan" ] || _pp_plan="TICKETS.md"
  _pp_ow=$(hdr_field "$_pp_rf" owner)
  _pp_src_md=$(hdr_field "$_pp_rf" mode)
  _pp_ch_md=$(hdr_mode)
  _pp_eff_md=${_pp_md:-${_pp_src_md:-${_pp_ch_md:-workflow}}}
  _pp_raw_num=$(alloc RUN 1 "$DIR") || { _rc=$?; unlock; RUN=$_pp_sv_run; DIR=$_pp_sv_dir; exit "$_rc"; }
  _pp_new_num=$(pad_id "$_pp_raw_num")
  _pp_new_id="RUN-$_pp_new_num"
  _pp_slug=$(slug "followup-$_pp_src-$_pp_title"); [ -n "$_pp_slug" ] || _pp_slug="followup"
  _pp_new_f="$DIR/run-$_pp_new_num-$_pp_slug.md"
  _pp_now=$(now)
  _pp_day=$(date -u +%Y-%m-%d)
  # Extract tickets from migrated stages (chain blocks first, then stage names)
  _pp_tks=$(awk -v stg=",$_pp_stages," '
    function trim(s) { sub(/^[ \t]+/, "", s); sub(/[ \t\r]+$/, "", s); return s }
    /^## / { sec = $0; cs = 0; next }
    sec == "## Stages" && /^\| *[0-9]+ *\|/ {
      split($0, c, "|"); n = trim(c[2])
      if (index(stg, "," n ",") > 0) {
        nm = trim(c[3]); sub(/^[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][ \t]+/, "", nm)
        m = split(nm, w, /[^A-Za-z0-9]+/)
        for (i = 1; i <= m; i++) if (w[i] ~ /^[A-Z]{1,3}[0-9]+[a-z]?$/ && !(w[i] in seen)) { seen[w[i]] = 1; out = out (out ? "," : "") w[i] }
      }
      next
    }
    sec == "## Chain" && /^### / {
      cs = 0
      if ($0 ~ /^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage [0-9]+ - /) {
        split($0, h, " "); if (index(stg, "," h[5] ",") > 0) cs = h[5]
      }
      next
    }
    sec == "## Chain" && cs && index($0, "tickets: ") == 1 {
      m = split(substr($0, 10), w, /[^A-Za-z0-9]+/)
      for (i = 1; i <= m; i++) if (w[i] ~ /^[A-Z]{1,3}[0-9]+[a-z]?$/ && !(w[i] in seen)) { seen[w[i]] = 1; out = out (out ? "," : "") w[i] }
    }
    END { print (out ? out : "-") }
  ' "$_pp_rf")
  # Write the follow-up run file with provenance, chosen mode, migrated stage rows, and migrated chain blocks
  {
    echo "# $_pp_new_id - Follow-up from $_pp_src: $_pp_title"
    echo "plan: $_pp_plan"
    echo "started: $_pp_now   updated: $_pp_now"
    echo "followup_from: $_pp_src"
    echo "Follow-up from: $_pp_src"
    echo "mode: $_pp_eff_md"
    [ -z "$_pp_ow" ] || echo "owner: $_pp_ow"
    echo
    echo "## Stages"
    echo "| # | stage | state | owner | heartbeat | landed |"
    echo "|---|-------|-------|-------|-----------|--------|"
    awk -v stg=",$_pp_stages," 'BEGIN{FS="|"} /^## /{sec=$0} sec=="## Stages" && /^\| *[0-9]+ *\|/{
      n=$2; gsub(/ /,"",n); nm=$3; gsub(/^ +| +$/,"",nm)
      if (index(stg, "," n ",") > 0) printf "| %s | %s |   | - | - | - |\n", n, nm
    }' "$_pp_rf"
    echo
    echo "## In flight"
    echo "- none"
    echo
    echo "## Chain"
    echo "driver: -${SEP}hold: -${SEP}mode: $_pp_eff_md"
    awk -v stg=",$_pp_stages," '
      /^## / { sec = $0; keep = 0; next }
      sec == "## Chain" && /^### / {
        keep = 0
        if ($0 ~ /^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage [0-9]+ - /) {
          split($0, h, " ")
          if (index(stg, "," h[5] ",") > 0) keep = 1
        }
      }
      sec == "## Chain" && keep { print }
    ' "$_pp_rf"
    echo
    echo "## Rulings"
    echo "- $_pp_day - Follow-up from $_pp_src (mode: $_pp_eff_md, stages: $_pp_stages)"
  } > "$_pp_new_f"
  # Mark moved stages in the source run as '>' pointing to the follow-up run
  awk -v stg=",$_pp_stages," -v nid="$_pp_new_id" -v t="$_pp_now" 'BEGIN{FS=OFS="|"}
    /^## /{sec=$0}
    sec=="## Stages" && /^\| *[0-9]+ *\|/{
      n=$2; gsub(/ /,"",n)
      if (index(stg, "," n ",") > 0) {
        $4 = " > "
        $6 = " " t " "
        $7 = " " nid " stage " n " "
      }
    }
    { print }' "$_pp_rf" > "$_pp_rf.tmp.$$" && mv "$_pp_rf.tmp.$$" "$_pp_rf"
  add_ruling "pushed pending stages ($_pp_stages) to follow-up $_pp_new_id (mode: $_pp_eff_md)"
  stamp_updated
  unlock
  q_locked qr_add_ "$_pp_new_id" >/dev/null || { RUN=$_pp_sv_run; DIR=$_pp_sv_dir; die "push-pending: $_pp_new_id could not be queued"; }
  RUN=$_pp_sv_run; DIR=$_pp_sv_dir
  echo "FOLLOWUP $_pp_new_id moved=$_pp_cnt stages=$_pp_stages tickets=$_pp_tks mode=$_pp_eff_md from=$_pp_src"
}
cmd_queue_run() {
  sub=${1:-list}; [ "$#" -gt 0 ] && shift
  case $sub in
    add)   r=$(run_id_arg "${1:-}"); q_locked qr_add_ "$r" || die "queue-run: $r cannot be queued" ;;
    push-pending) cmd_push_pending "$@" ;;
    list)  q_locked q_norm_; f=$(qfile)
           # F44: each run's owner in a last column - one awk pass over the
           # run files' headers, then the queue file.
           set --; for _sf in "$DIR"/run-*.md; do [ -f "$_sf" ] && set -- "$@" "$_sf"; done
           awk "$AWK_CN"'
             FILENAME != Q { if (FNR == 1) { k = FILENAME; sub(/.*\//, "", k); sub(/^run-/, "", k); sub(/[-.].*/, "", k); k = cn(k); hd = 1 }
                             sub(/\r$/, "")
                             if (/^## /) hd = 0; else if (hd && index($0, "owner: ") == 1 && !(k in own)) own[k] = substr($0, 8)
                             next }
             /^away: / || /^landing: / { print; next }
             /^\| # \|/ { print $0 " owner |"; next }
             /^\|---\|/ { print $0 "-------|"; next }
             /^\| / { split($0, c, "|"); x = cn(c[3]); print $0 " " ((x in own) ? own[x] : "-") " |" }' Q="$f" "$@" "$f" ;;
    next)  q_locked qr_next_ x ;;
    start) r=$(run_id_arg "${1:-}"); _qrc=0; q_locked qr_set_ "$r" running || _qrc=$?
           [ "$_qrc" = 0 ] || { [ "$_qrc" = 2 ] && exit 2; die "queue-run: $r is not queued"; } ;;
    # A hard stop pauses only its own run; the 7-day stop halts everything.
    pause) r=$(run_id_arg "${1:-}"); q_locked qr_set_ "$r" paused || die "queue-run: $r is not queued" ;;
    done)  r=$(run_id_arg "${1:-}"); q_locked qr_set_ "$r" landed || die "queue-run: $r is not queued" ;;
    *) die "usage: relay-morpheus.sh queue-run add <id> | push-pending <id> [--mode <mode>] | list | next | start <id> | pause <id> | done <id>" ;;
  esac
}
away_() {   # <on|off|status> <file>
  case $1 in
    on) q_sethdr away "$(now)" "$2"; echo "away since $(q_hdr away "$2")" ;;
    off) _was=$(q_hdr away "$2"); q_sethdr away - "$2"; echo "back (away was: $_was)" ;;
    status) echo "away: $(q_hdr away "$2")" ;;
  esac
}
cmd_away() {
  case "${1:-status}" in on|off|status) q_locked away_ "${1:-status}" ;; *) die "usage: relay-morpheus.sh away on | off | status" ;; esac
}
# ------------------------------------------------------------- watchdog ----
# F48: the ops-board mod holds this clone when the machine is red (disk or
# memory below 1 GB): one file (where: R2b below),
# "<since> <reason>", written under its own lock. While it exists every new
# `chain dispatch` and every GREEN baseline-harness `run` is refused, exit 2.
# Released by `watchdog release`, the mod's /ops resume, and (B45) the mod's
# next green reading; `status` removes it while watchdog.off exists.
# R2b: one file per clone, by one rule shared with baseline-harness
# watchdog_refuse and pending: RELAY_DIR if set; else in git <main>/.skillator/watchdog.hold, main = the
# common dir's parent when it ends in /.git, else the toplevel (a git dir
# kept elsewhere, --separate-git-dir); outside git ./.skillator of the cwd.
# DIR never moves it. $1, if given, is where to ask git from (the dispatch
# guard asks from the run file).
wd_path() {
  if [ -n "${RELAY_DIR:-}" ]; then printf '%s' "$RELAY_DIR/watchdog.hold"; return 0; fi
  _wc=$(git ${1:+-C "$1"} rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || _wc=''
  case "$_wc" in
    '') _wm='' ;;
    */.git) _wm=${_wc%/.git} ;;
    *) _wm=$(git ${1:+-C "$1"} rev-parse --show-toplevel 2>/dev/null) || _wm='' ;;
  esac
  if [ -n "$_wm" ]; then printf '%s' "$_wm/.skillator/watchdog.hold"
  else printf '%s' "$(pwd)/.skillator/watchdog.hold"; fi
}
# wd_read [from]: 0 and WD_SINCE / WD_WHY set while held; 1 when clear.
# R6: a file that exists holds whatever its content - a missing since reads
# ?, a missing reason - (an empty or blank file: HELD ? -).
wd_read() {
  _wf=$(wd_path "${1:-}"); [ ! -f "${_wf%.hold}.off" ] && [ -f "$_wf" ] || return 1
  _wl=$(awk 'NR == 1 { gsub(/\r/, ""); gsub(/^[ \t]+|[ \t]+$/, ""); i = index($0, " ")
               a = (i ? substr($0, 1, i - 1) : $0); b = (i ? substr($0, i + 1) : "")
               print (a == "" ? "?" : a) " " (b == "" ? "-" : b); done = 1; exit }
             END { if (!done) print "? -" }' "$_wf" 2>/dev/null) || _wl='? -'
  [ -n "$_wl" ] || _wl='? -'
  WD_SINCE=${_wl%% *}; WD_WHY=${_wl#* }
  return 0
}
wd_hold_() {   # <reason> <file>
  if [ -f "${2%.hold}.off" ]; then echo "watchdog: off"; return 0; fi
  _ws=$(now); if wd_read && [ "$WD_SINCE" != '?' ]; then _ws=$WD_SINCE; fi
  printf '%s %s\n' "$_ws" "$1" > "$2.tmp.$$" && mv "$2.tmp.$$" "$2"
  echo "watchdog: held $_ws $1"
}
wd_release_() {   # <file>
  if [ -f "$1" ]; then rm -f "$1"; echo "watchdog: released"; else echo "watchdog: not held"; fi
}
wd_off_() {
  : > "${1%.hold}.off" || return 1
  rm -f "$1" || return 1
  echo "watchdog: off"
}
wd_dropoff_() {   # <file>: B45 - a stale hold under watchdog off goes, .off re-checked under the lock
  [ ! -f "${1%.hold}.off" ] || rm -f "$1"
}
wd_on_() {   # a hold left from before off is stale - on starts clear; a hold made while on stays
  if [ -f "${1%.hold}.off" ]; then rm -f "${1%.hold}.off" "$1" || return 1; fi
  echo "watchdog: on"
}
wd_locked() {   # <fn> <args...>: fn with the hold file appended, under its lock
  _wdf=$(wd_path)
  # Status and release never create the folder.
  if [ "$1" != wd_release_ ]; then mkdir -p "${_wdf%/*}" || return 1
  elif [ ! -f "$_wdf" ]; then echo "watchdog: not held"; return 0; fi
  _wdsv=$LOCK; LOCK=; lock "$_wdf.lock"
  _wdrc=0; "$@" "$_wdf" || _wdrc=$?
  unlock; LOCK=$_wdsv; return $_wdrc
}
cmd_watchdog() {
  case "${1:-status}" in
    hold)
      _wr=$(trim "${2:-}")
      [ -n "$_wr" ] || die "watchdog hold: say why - the reason is what the band and every refusal show"
      case "$_wr" in *"
"*) die "watchdog hold: the reason is one line" ;; esac
      wd_locked wd_hold_ "$_wr" ;;
    release) wd_locked wd_release_ ;;
    off) wd_locked wd_off_ ;;
    on) wd_locked wd_on_ ;;
    status) _wsf=$(wd_path)   # B45: while off a hold never holds - a stale one is removed
      if [ -f "${_wsf%.hold}.off" ]; then [ ! -f "$_wsf" ] || wd_locked wd_dropoff_; echo OFF; elif wd_read; then echo "HELD $WD_SINCE $WD_WHY"; else echo CLEAR; fi ;;
    *) die 'usage: relay-morpheus.sh watchdog hold "<reason>" | release | on | off | status' ;;
  esac
}

land_() {   # <run> <start|finish|abort> <run file> <queue file>
  _lr=$1; _lm=$2; _lf=$3; _lq=$4
  _lw=$(hdr_field "$_lf" worktree); _lb=$(hdr_field "$_lf" branch)
  [ -n "$_lw" ] && [ -n "$_lb" ] || { echo "$_lr has no run worktree/branch (an --here run) - it landed with its stages" >&2; return 1; }
  _mr=$(main_of) || { echo "land: not in a git repo" >&2; return 1; }
  _mb=$(git -C "$_mr" symbolic-ref -q --short HEAD) || { echo "land: the main checkout is on a detached HEAD" >&2; return 1; }
  _cur=$(q_hdr landing "$_lq"); canon_tag_ "${_cur%% *}"; _cur=$CT
  case $_lm in
    start)
      [ "$_cur" = - ] || [ "$_cur" = "$_lr" ] || { echo "LANDING $_cur - one run lands at a time; land $_lr --start after it finishes" >&2; return 2; }
      [ -d "$_lw" ] || { echo "run worktree $_lw is missing - resume recreates it" >&2; return 1; }
      [ -z "$(git -C "$_lw" status --porcelain)" ] || { echo "the run worktree $_lw has uncommitted changes - commit them on $_lb first" >&2; return 2; }
      # The rebase rewrites the run branch: nothing may still be built on it.
      # The last row is the landing stage itself - in flight while it lands (A127).
      awk 'BEGIN{FS="|"} /^\| *[0-9]+ *\|/{s=$4; gsub(/ /,"",s); if (p) f=1; p=(s == "~")} END{exit !f}' "$_lf" \
        && { echo "$_lr has stages in flight - they branch from $_lb; land once they have landed" >&2; return 2; }
      _lprev=$(q_state "$_lr" "$_lq")
      # A129: a failed rebase is a CONFLICT only when it stopped mid-rebase -
      # git's rebase-merge or rebase-apply dir exists. Anything else (a ref
      # that does not resolve, "Filename too long", a locked index) is git's
      # own error, said as such: exit 1, not 3.
      if ! _lre=$(git -C "$_lw" rebase -q "$_mb" 2>&1 >/dev/null); then
        # Plain --git-path (any git): a relative answer is relative to the worktree.
        _lin=0
        for _lk in rebase-merge rebase-apply; do
          _lx=$(git -C "$_lw" rev-parse --git-path "$_lk" 2>/dev/null) || continue
          case $_lx in /*|[A-Za-z]:*) ;; *) _lx="$_lw/$_lx" ;; esac
          [ ! -d "$_lx" ] || _lin=1
        done
        git -C "$_lw" rebase --abort >/dev/null 2>&1 || :
        if [ "$_lin" = 1 ]; then
          echo "CONFLICT: $_lb does not rebase onto $_mb - resolve it on the run branch (a fix stage), then land $_lr --start again" >&2; return 3
        fi
        echo "FAIL: land: git rebase failed before any conflict: $(printf '%s\n' "$_lre" | grep . | head -1)" >&2; return 1
      fi
      q_sethdr landing "$_lr $(now) was=${_lprev:--}" "$_lq"
      [ -z "$(q_state "$_lr" "$_lq")" ] || q_set "$_lr" landing "$_lq"
      echo "landing $_lr: $_lb rebased onto $_mb - now the regression sweep and /code-review on $_mb..$_lb, the version bump, all committed on $_lb; then land $_lr --finish" ;;
    finish)
      [ "$_cur" = "$_lr" ] || { echo "$_lr is not landing (landing: $_cur) - land $_lr --start first" >&2; return 2; }
      [ -z "$(git -C "$_lw" status --porcelain)" ] || { echo "the run worktree $_lw has uncommitted changes - commit them first" >&2; return 2; }
      git -C "$_mr" merge -q --ff-only "$_lb" >/dev/null 2>&1 || { echo "main ($_mb) does not fast-forward to $_lb (moved since --start?) - land $_lr --start again" >&2; return 3; }
      _lleft=
      git -C "$_mr" worktree remove "$_lw" >/dev/null 2>&1 || _lleft="git worktree remove \"$_lw\""
      git -C "$_mr" branch -d "$_lb" >/dev/null 2>&1 || _lleft="${_lleft:+$_lleft; }git branch -d $_lb"
      [ -z "$_lleft" ] || echo "LEFT BEHIND: $_lleft (in use? run it from the main checkout)" >&2
      q_sethdr landing - "$_lq"
      [ -z "$(q_state "$_lr" "$_lq")" ] || q_set "$_lr" landed "$_lq"
      echo "landed $_lr on $_mb at $(git -C "$_mr" rev-parse --short HEAD) - nothing pushed; one push per marathon, asked alone" ;;
    abort)
      [ "$_cur" = "$_lr" ] || { echo "$_lr is not landing" >&2; return 2; }
      _lprev=$(q_hdr landing "$_lq"); _lprev=${_lprev##* was=}; case "$_lprev" in ''|-|*' '*) _lprev=running ;; esac
      q_sethdr landing - "$_lq"; [ -z "$(q_state "$_lr" "$_lq")" ] || q_set "$_lr" "$_lprev" "$_lq"
      echo "landing of $_lr abandoned - back to $_lprev; its branch stays rebased onto $_mb (nothing on main moved)" ;;
  esac
}
cmd_land() {
  r=$(run_id_arg "${1:-}"); m=${2:-}
  case $m in --start) m=start ;; --finish) m=finish ;; --abort) m=abort ;; *) die "usage: relay-morpheus.sh land <id> --start | --finish | --abort" ;; esac
  f=$(resolve "$r") || die "no run matching $r - see: relay-morpheus.sh list"
  q_locked land_ "$r" "$m" "$f"
}

# ------------------------------------------------------------------ chain ----
# F31: a chain is a run whose stages are ticket workflows, each started by the
# last one's completion. Everything the loop needs lives in a `## Chain`
# section of the run file, so a compacted or fresh session loses nothing:
#
#   ## Chain
#   driver: @cc-680768 2026-10-09T19:02Z     hold: -     mode: workflow
#   ### AAQ7 - stage 66 - AAQ7 A110+A112 code-yoda absorb
#   tickets: A110 deep/build . A112 deep/build
#   files: skills/code-yoda/references/debt.md
#   prompt: |
#     <the exact prompt, verbatim>
#
# `hold:` is `-` or `<since> <pct>% <5h|7d> next=<stage>`. No command here
# judges the work; the one decision is chain_decide (hold or release on a
# `level` reading), and it is what the selftest mutation-checks.
HOLD_PCT="${RELAY_CHAIN_HOLD_PCT:-80}"
WEEKLY_PCT="${RELAY_CHAIN_WEEKLY_PCT:-97}"
DRIVER_STALE="${RELAY_CHAIN_DRIVER_STALE:-20}"
SEP='     '

refuse() { [ -z "${LOCK:-}" ] || unlock; lease_giveback; echo "REFUSED: $*" >&2; exit 2; }
is_num() { case "$1" in ''|*[!0-9.]*|.*|*.*.*) return 1 ;; esac; }

# One `level` line from watch-cortana (RELAY_LEVEL_CMD overrides, for tests).
# Anything that is not a level line - an error, nothing, a missing script -
# reads as unobservable, never as 0%.
level_line() {
  out=
  if [ -n "${RELAY_LEVEL_CMD:-}" ]; then out=$(sh -c "$RELAY_LEVEL_CMD" 2>/dev/null) || out=
  else
    for c in "$HERE/../../watch-cortana/hooks/usage-watch.sh" "$HERE/../../../skills/watch-cortana/hooks/usage-watch.sh"; do
      if [ -f "$c" ]; then out=$(sh "$c" level 2>/dev/null) || out=; break; fi
    done
  fi
  out=$(printf '%s\n' "$out" | grep '^src=' | head -1)
  [ -n "$out" ] || out="src=none 5h=- 7d=- ctx=- max=-"
  echo "$out"
}

# The hold/release decision. In: a level line. Out: RELEASE <pct>,
# HOLD <pct> [7d], or UNOBSERVABLE. The 7-day hard stop comes first (it holds
# whatever the 5-hour window says); then the 5-hour reading. With no 5-hour
# reading the 7-day one stands in, at the 5-hour threshold - and a hold on it
# is a 7-day hold (`HOLD <pct> 7d`): the window it measures does not refill in
# hours, so a 5-hour wait on it only ends STUCK. Never `max` and never ctx: a
# full context is a compaction, not a quota, and a hold on it waits for a
# window that is not filling. Neither window -> UNOBSERVABLE.
# A token that is not a number (`n/a`, empty) is that window unobservable; a
# trailing % is dropped.
chain_decide() {
  printf '%s\n' "$1" | awk -v hp="$HOLD_PCT" -v wp="$WEEKLY_PCT" '
    function pct(x) { sub(/%$/, "", x); return (x ~ /^[0-9]+(\.[0-9]+)?$/) ? x : "-" }
    { for (i=1; i<=NF; i++) { split($i, kv, "="); v[kv[1]] = kv[2] } }
    END {
      if (v["src"] == "" || v["src"] == "none") { print "UNOBSERVABLE"; exit }
      w = pct(v["7d"]); h = pct(v["5h"])
      if (w != "-" && w+0 >= wp+0) { print "HOLD " w " 7d"; exit }
      if (h == "-") {
        if (w == "-") { print "UNOBSERVABLE"; exit }
        if (w+0 >= hp+0) print "HOLD " w " 7d"; else print "RELEASE " w
        exit
      }
      if (h+0 >= hp+0) print "HOLD " h; else print "RELEASE " h
    }'
}

chain_hdr() { sed -n '/^## Chain$/,$p' "$RUN" | grep '^driver: ' | head -1; }
hdr_driver() { l=$(chain_hdr); l=${l#driver: }; echo "${l%%"$SEP"hold: *}"; }
hdr_hold()   { l=$(chain_hdr); l=${l#*"$SEP"hold: }; echo "${l%%"$SEP"mode: *}"; }
hdr_mode()   { l=$(chain_hdr); echo "${l##*"$SEP"mode: }"; }
# The header must split into driver, hold and mode on $SEP before anything is
# read out of it for a rewrite - the hdr_* splitters above return the whole
# line on a hand-mangled one, and set_hdr would nest it into the new header.
# The driver cell is `-` or `<tag> <YYYY-MM-DDTHH:MMZ>`: a tag with no stamp
# has no age, and reading one out of it made a live driver look years stale -
# taken over with no --take and no ruling.
hdr_ok() {
  case "$1" in "driver: "*"${SEP}hold: "*"${SEP}mode: "*) ;; *) return 1 ;; esac
  _dc=${1#driver: }; _dc=${_dc%%"$SEP"hold: *}
  [ "$_dc" = - ] || printf '%s\n' "$_dc" | grep -Eqx '[^ ]+ [0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}Z'
}
# Dies as the ps1 twin's HdrParts does: exit 1, same message. No chain: fine.
hdr_check() {
  _hl=$(chain_hdr); [ -n "$_hl" ] || return 0
  hdr_ok "$_hl" && return 0
  die "unreadable Chain header in $RUN: $_hl"
}

# The caller's tag is ME: --driver on heartbeat, hold, release and wait, else
# RELAY_CHAIN_DRIVER. Only the driver's own call refreshes its stamp, so a live
# driver in a long stage or a long hold never reads as stale at 20 minutes,
# while a dead driver's stamp still ages when another session resumes the run.
# A header that is not readable (hdr_ok) is never "me": left alone.
ME="${RELAY_CHAIN_DRIVER:-}"
is_me() {
  hdr_ok "$(chain_hdr)" || return 1
  _fd=$(hdr_driver); [ -n "$ME" ] && [ "$_fd" != - ] && [ "${_fd%% *}" = "$ME" ]
}
# The driver cell to write back: refreshed for the driver, unchanged otherwise.
own_driver() { if is_me; then echo "$ME $(now)"; else hdr_driver; fi; }
# The caller holds the lock.
touch_driver() { if is_me; then set_hdr "$ME $(now)" "$(hdr_hold)" "$(hdr_mode)"; fi; }

# Rewrite the header line in place. The caller holds the lock, and has run
# hdr_check before reading the parts it passes; checked again here so no
# caller can rewrite an unreadable header.
set_hdr() {
  hdr_check
  awk -v nl="driver: $1${SEP}hold: $2${SEP}mode: $3" '
    /^## Chain$/ { on=1 } on && !done && /^driver: / { print nl; done=1; next } { print }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
}

row_cell() { awk -v n="$1" -v i="$2" 'BEGIN{FS="|"} /^\| *[0-9]+ *\|/{num=$2;gsub(/ /,"",num); if(num==n){c=$i; gsub(/^ +| +$/,"",c); print c; exit}}' "$RUN"; }
code_of() { sed -n "s/^### \([A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]\) - stage $1 - .*/\1/p" "$RUN" | head -1; }
# The prompt of stage <n>'s chain block, verbatim: the lines under `prompt: |`
# up to the next heading, two-space indent removed, trailing blanks dropped.
block_prompt() {
  awk -v n="$1" '
    !inb && index($0, "### ") == 1 && $0 ~ ("^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage " n " - ") { inb=1; next }
    inb && /^#/ { exit }
    inb && !inp && /^prompt: \|$/ { inp=1; next }
    inp { sub(/^  /, ""); buf[++k]=$0 }
    END { while (k > 0 && buf[k] == "") k--; for (i=1; i<=k; i++) print buf[i] }' "$RUN"
}

# Remove stage <n>'s block from `## In flight`: its `### stage <n> - ` line up
# to the next heading. A redispatch of a failed stage replaces its block - a
# second block beside the first left two prompts and a dead `run:` id, and a
# resume read the first one.
drop_inflight() {
  awk -v n="$1" '
    /^## / { sec = ($0 == "## In flight") }
    skip && /^#/ { skip=0 }
    sec && index($0, "### stage " n " - ") == 1 { skip=1; next }
    !skip { print }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
}

# Append a line at the end of `## Rulings` (made at the end if missing).
# The text goes in through the environment, not -v: awk -v expands backslash
# escapes, and a ruling can quote an agent's or the user's text verbatim.
add_ruling() {
  RELAY_RULING="- $(date -u +%Y-%m-%d) - $1" awk '
    BEGIN { r = ENVIRON["RELAY_RULING"] }
    { line[NR]=$0 }
    /^## Rulings/ { on=1; last=NR; next }
    on && /^## / { on=0 }
    on && $0 != "" { last=NR }
    END { for (i=1; i<=NR; i++) { print line[i]; if (i==last) print r }
          if (!last) { print ""; print "## Rulings"; print r } }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
}

# Put the lines of file $2 at the end of section `## $1` (before its trailing
# blank lines). A missing section is made before `## Rulings`, or at the end,
# starting with line $3.
put_in_section() {
  awk -v sec="## $1" -v blk="$2" -v first="${3:-}" '
    function dump() { if (first != "" && !had) print first; while ((getline l < blk) > 0) print l; close(blk) }
    { line[NR]=$0 }
    END {
      for (i=1; i<=NR; i++) if (line[i] == sec) { s=i; break }
      if (s) { had=1; e=NR+1; for (i=s+1; i<=NR; i++) if (line[i] ~ /^## /) { e=i; break }
               k=e-1; while (k > s && line[k] == "") k--
               for (i=1; i<=k; i++) print line[i]; dump(); if (e <= NR) print ""
               for (i=e; i<=NR; i++) print line[i]; exit }
      for (i=1; i<=NR; i++) if (line[i] ~ /^## Rulings/) { r=i; break }
      if (r) { for (i=1; i<r; i++) print line[i]; print sec; dump(); print ""; for (i=r; i<=NR; i++) print line[i]; exit }
      for (i=1; i<=NR; i++) print line[i]; print ""; print sec; dump()
    }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
}

# W codes come from the F21 allocator, like RUN and S. Without it: the highest
# header in this directory + 1, said on stderr - another worktree can repeat it.
# Called in $(...) under the plan's lock, so it returns instead of dying: 1 on
# an allocator failure, 2 (a refusal) when W is exhausted - on both paths.
# next-id.sh says "exhausted" with exit 1, the code it gives any failure, so
# its stderr is what tells the refusal apart.
alloc_code() {
  nid=$(find_next_id)
  if [ -n "$nid" ]; then
    _ae=$(mktemp)
    out=$(sh "$nid" --runs "$1" W 2>"$_ae") || {
      cat "$_ae" >&2
      if grep -q 'kind W exhausted' "$_ae"; then rm -f "$_ae"; echo "REFUSED: kind W exhausted (next-id.sh) - no workflow code is left to issue" >&2; return 2; fi
      rm -f "$_ae"; echo "FAIL: next-id.sh could not allocate a W code (see above)" >&2; return 1; }
    cat "$_ae" >&2; rm -f "$_ae"
    printf '%s\n' "$out" | grep -qx '[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]' || { echo "FAIL: next-id.sh returned unexpected output for W: $out" >&2; return 1; }
    echo "$out"; return 0
  fi
  echo "relay-morpheus.sh: next-id.sh not found - coding from this directory only, which another worktree can repeat" >&2
  # Past 9999 is refused, as next-id refuses it - wrapping to AAAA would
  # reissue the oldest code in the tree.
  cat "$1"/run-*.md "$1"/run.md 2>/dev/null | grep -E '^### [A-Z0-9]{4} [^ ]+ stage [0-9]' | cut -c5-8 |
    awk -v abc=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 '
      { n=0; for (i=1; i<=4; i++) n = n*36 + index(abc, substr($0,i,1)) - 1; if (n > m) m = n }
      END { n=m+1; if (n > 1679615) { print "REFUSED: kind W exhausted: " n " > 1679615 (9999)" > "/dev/stderr"; exit 2 }
            c=""; for (i=0; i<4; i++) { c = substr(abc, n%36+1, 1) c; n = int(n/36) } print c }'
}

# chain plan <n> --prompt-file F [--tickets T] [--fix tier [--verify tier]]
#            [--files F] [--mode workflow|agents]
chain_plan() {
  n=${1:-}; [ -n "$n" ] && shift || die "usage: chain plan <n> --prompt-file F [--tickets T] [--fix t --verify t] [--files F] [--mode m]"
  # <n> goes into sed and awk patterns unescaped: `6.` would match stage 66.
  case $n in *[!0-9]*) die "chain plan: '$n' is not a stage number" ;; esac
  pf= tk= fx= vf= fl= md=workflow af=
  while [ "$#" -gt 0 ]; do
    [ "$#" -ge 2 ] || die "chain plan: $1 needs a value"
    case $1 in
      --prompt-file) pf=$2 ;; --tickets) tk=$2 ;; --fix) fx=$2 ;; --verify) vf=$2 ;;
      --files) fl=$2 ;; --mode) md=$2 ;; --after) af=$2 ;; *) die "chain plan: unknown flag $1" ;;
    esac
    shift 2
  done
  [ -n "$pf" ] && [ -s "$pf" ] || die "chain plan: --prompt-file with the stage's exact prompt is required - the prompt is on disk before the agent exists"
  case $md in workflow|agents) ;; *) die "chain plan: --mode is workflow or agents, not $md" ;; esac
  need_run
  if [ -n "$af" ]; then af=$(after_list "$n" "$af") || exit 1; fi
  if [ -n "$fx" ]; then
    tk=$(printf '%s\n' "$tk" | tr ',' '\n' | sed 's/^ *//; s/ *$//' | grep . |
         awk -v t="$fx/${vf:-build}" '{ printf "%s%s %s", (NR > 1 ? " . " : ""), $0, t }')
  fi
  # The already-planned check, the allocation and the write are one lock hold:
  # two sessions planning one stage at once get one code, not two in a cell.
  lock
  name=$(row_cell "$n" 3); [ -n "$name" ] || die "no stage $n in $RUN"
  c=$(code_of "$n"); [ -z "$c" ] || die "stage $n is already planned as $c - a code is never reissued"
  if [ "$(row_cell "$n" 4)" = x ]; then die "stage $n already landed"; fi
  code=$(alloc_code "$(dirname "$RUN")") || { rc=$?; unlock; exit "$rc"; }
  blk="$RUN.blk.$$"
  { echo "### $code - stage $n - $name"
    [ -n "$tk" ] && echo "tickets: $tk"
    [ -n "$fl" ] && echo "files: $fl"
    [ -n "$af" ] && echo "after: $af"
    echo "prompt: |"
    tr -d '\r' < "$pf" | awk '{ print ($0 == "" ? "" : "  " $0) }'
  } > "$blk"
  # The code goes in front of the stage cell: the column count does not
  # change, so every positional reader (stage, heartbeat, orphans) still works.
  awk -v n="$n" -v c="$code" 'BEGIN{FS="|"; OFS="|"}
    /^\| *[0-9]+ *\|/ { num=$2; gsub(/ /,"",num); if (num==n) { nm=$3; sub(/^ +/,"",nm); $3=" " c " " nm } } {print}' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
  put_in_section Chain "$blk" "driver: -${SEP}hold: -${SEP}mode: $md"
  rm -f "$blk"
  stamp_updated
  unlock
  claim_stage "$n"   # F80: planning a ticket claims it
  echo "$code"
}

# The planned stage and its verdict are one ledger update.
chain_triage() {
  [ "$#" = 5 ] || die 'usage: chain triage <n> ACCEPT|NEEDS-INFO|REJECT low|medium|high <scope> <why>'
  case "$1" in ''|*[!0-9]*) die 'chain triage: stage must be a number' ;; esac
  case "$2" in ACCEPT) state= ;; NEEDS-INFO) state='?' ;; REJECT) state=- ;;
    *) die 'chain triage: expected ACCEPT, NEEDS-INFO or REJECT' ;; esac
  case "$3" in low|medium|high) ;; *) die 'chain triage: expected low, medium or high risk' ;; esac
  for value in "$4" "$5"; do
    case "$value" in *'
'*) die 'chain triage: scope and why must be single lines' ;; esac
    [ "${#value}" -le 500 ] && printf '%s' "$value" | grep -q '[^[:space:]]' &&
      ! printf '%s' "$value" | grep -q '[[:cntrl:]]' ||
      die 'chain triage: scope and why must each be a single nonblank line of at most 500 characters'
  done
  need_run
  lock
  code=$(code_of "$1")
  [ -n "$code" ] || die "stage $1 has no chain block - chain plan $1 first"
  rc=0
  RELAY_TRIAGE_SCOPE="$4" RELAY_TRIAGE_WHY="$5" awk -v n="$1" -v code="$code" -v verdict="$2" -v risk="$3" -v state="$state" -v stamp="$(now)" '
    BEGIN {
      FS=OFS="|"
      record="triage: " verdict " " risk "\ntriage-scope: " ENVIRON["RELAY_TRIAGE_SCOPE"] "\ntriage-why: " ENVIRON["RELAY_TRIAGE_WHY"]
    }
    /^## / { section=$0; block=active=0 }
    section == "## Decisions" && /^### / { active=($0 ~ /^### Q[0-9]+ (open|asked|answered|ruled) /) }
    active && $0 == "parked: stage " n " (" code ")" { parked=1 }
    section == "## Chain" && /^### / { block=(index($0, "### " code " - stage " n " - ") == 1) }
    block && /^triage(-scope|-why)?: / { previous=previous (previous == "" ? "" : "\n") $0; next }
    block && $0 == "prompt: |" { print record; prompt=1; block=0 }
    section == "## Stages" && /^\| *[0-9]+ *\|/ && $2 + 0 == n {
      old=$4; gsub(/ /, "", old); row=1; $4=" " state " "; $6=" " stamp " "
    }
    { print }
    END {
      if (!row || !prompt) exit 3
      if (previous != "") exit (previous == record ? 5 : 4)
      if (old != "") exit 6
      if (verdict == "NEEDS-INFO" && !parked) exit 7
    }' "$RUN" > "$RUN.tmp.$$" || rc=$?
  if [ "$rc" = 0 ]; then mv "$RUN.tmp.$$" "$RUN"; stamp_updated; unlock; return; fi
  rm -f "$RUN.tmp.$$"
  unlock
  case "$rc" in
    4) refuse "stage $1 already has triage - re-plan it as a new stage" ;;
    5) return 0 ;;
    6) refuse "stage $1 must be pending for triage" ;;
    7) refuse "stage $1 needs a parked decision before NEEDS-INFO" ;;
    *) die "could not record triage for stage $1" ;;
  esac
}

# chain dispatch <n> --driver TAG [--owner O] [--take] [--override] [--confirmed] [--expected-ledger-sha256 HASH]
# The usage reading is taken first (it runs another script); then every check
# on the file AND the claim - row `~`, In-flight block, driver stamp - happen
# in one lock hold, so two sessions dispatching one stage at once get exactly
# one winner and one exit 2.
ledger_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum < "$1"
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 < "$1"
  else
    echo "chain dispatch: sha256sum or shasum is required to verify the saved run ledger" >&2
    return 1
  fi
}

chain_dispatch() {
  n=${1:-}; [ -n "$n" ] && shift || die "usage: chain dispatch <n> --driver TAG [--owner O] [--take] [--override] [--confirmed] [--expected-ledger-sha256 HASH]"
  case $n in *[!0-9]*) die "chain dispatch: '$n' is not a stage number" ;; esac
  drv="${RELAY_CHAIN_DRIVER:-}" ow= take=0 conf=0 ov=0 expected_ledger_sha256=
  while [ "$#" -gt 0 ]; do
    case $1 in
      --driver) [ "$#" -ge 2 ] || die "chain dispatch: --driver needs a value"; drv=$2; shift ;;
      --owner)  [ "$#" -ge 2 ] || die "chain dispatch: --owner needs a value"; ow=$2; shift ;;
      --expected-ledger-sha256)
        [ "$#" -ge 2 ] && [ "${#2}" -eq 64 ] || die "chain dispatch: --expected-ledger-sha256 needs a SHA-256 digest"
        case "$2" in *[!0123456789abcdefABCDEF]*) die "chain dispatch: --expected-ledger-sha256 needs a SHA-256 digest" ;; esac
        expected_ledger_sha256=$(printf "%s" "$2" | tr "A-F" "a-f"); shift ;;
      --take) take=1 ;; --override) ov=1 ;; --confirmed) conf=1 ;; *) die "chain dispatch: unknown flag $1" ;;
    esac
    shift
  done
  [ -n "$drv" ] || die "chain dispatch: name this session (--driver @cc-xxxx or RELAY_CHAIN_DRIVER) - two sessions must not drive one chain"
  case "$drv" in *' '*|*'|'*) die "chain dispatch: driver tag has a space or a pipe: $drv" ;; esac
  need_run
  # F48: a watchdog hold (disk or memory red) refuses every new stage, before
  # any lease or lock is taken.
  if wd_read "$(dirname "$RUN")"; then refuse "watchdog hold ($WD_WHY) - clear the cause, then /ops resume or relay-morpheus watchdog release"; fi
  dv=$(chain_decide "$(level_line)"); pct=$(echo "$dv" | cut -d' ' -f2)
  # A183: verify stage state under the run lock BEFORE taking or replacing its
  # lease, so a losing duplicate dispatch cannot overwrite or release the
  # winner's lease.
  _dz=; LEASED_N=
  lock
  if [ -n "$expected_ledger_sha256" ]; then
    [ -f "$RUN" ] && [ ! -L "$RUN" ] || refuse "expected a regular saved run ledger"
    ledger_hash=$(ledger_sha256 "$RUN") || die "chain dispatch: cannot hash the saved run ledger"
    [ "${ledger_hash%% *}" = "$expected_ledger_sha256" ] || refuse "saved run ledger changed since preview; review the current ledger before dispatch"
  fi
  hdr_check
  c=$(code_of "$n")
  [ -n "$(chain_hdr)" ] && [ -n "$c" ] || die "stage $n has no chain block - chain plan $n first"
  h=$(hdr_hold); [ "$h" = - ] || refuse "chain is held ($h) - chain release first, or chain wait"
  st=$(row_cell "$n" 4)
  case "$st" in ''|'!') ;; *) refuse "stage $n is '$st', not pending or failed - a stage is never dispatched twice" ;; esac
  # F279: an assigned stage is dispatched by its assignee only.
  asg=$(assigned_of "$n"); asg=${asg%% *}
  [ -z "$asg" ] || [ "$asg" = "$drv" ] || refuse "stage $n is assigned to $asg - only its assignee dispatches it"
  if has_chain; then
    _df="$RUN.files.$$"; stage_files "$n" > "$_df"
    if [ -s "$_df" ]; then
      _dz=$(lease_locked lease_take_ "$(run_tag)" "$n" "$drv" "$_df") || {
        _drc=$?; rm -f "$_df"
        [ "$_drc" = 2 ] && refuse "$_dz - another run's live stage holds it; chain next names what can run"
        die "lease: $_dz"; }
      LEASED_N=$n
    else
      _fz="$RUN.lz.$$"; leases_to "$_fz"
      if [ -s "$_fz" ]; then
        _fr=$(head -1 "$_fz" | cut -f2); rm -f "$_fz" "$_df"
        refuse "stage $n names no files: line, and $_fr holds live leases - plan it with --files, or wait for that run to land"
      fi
      rm -f "$_fz"
    fi
    rm -f "$_df"
  fi
  # F33: a stage a holding decision waits on runs only on a prompt written
  # after the answer - re-planned as a new stage, or ruled independent.
  w=$(chain_scan | grep "^IDLE $n Q" | head -1)
  [ -z "$w" ] || refuse "stage $n waits on ${w#IDLE $n } - its prompt predates the answer; re-plan it (references/marathon.md, Unblock) or chain edge $n --independent-of with a ruling"
  # An after: stage that has not landed is refused the same way: the work
  # this stage builds on is not there yet.
  w=$(chain_scan | grep "^IDLE $n - after " | head -1)
  [ -z "$w" ] || refuse "stage $n waits on stage ${w#IDLE $n - after } (after:) - not landed yet; chain next names what can run"
  od=$(hdr_driver); otag=${od%% *}; note=
  if [ -z "$asg" ] && [ "$od" != - ] && [ "$otag" != "$drv" ]; then
    a=$(age_min "${od#* }" "$(now)")
    if [ "$a" -lt "$DRIVER_STALE" ]; then
      [ "$take" = 1 ] || refuse "chain is driven by $otag (heartbeat ${a}m ago, stale at ${DRIVER_STALE}m) - --take overrides, with a ruling"
      note="$c: driver taken over from $otag (heartbeat ${a}m ago) by $drv"
    fi
  fi
  # The reading gates the dispatch itself, not only the caller's discipline:
  # never past the 7-day hard stop without the user's explicit yes, never at
  # or over the 5-hour hold without the user's override.
  case "$dv" in
    *' 7d') [ "$conf" = 1 ] || refuse "7-day window at $pct% - the hard stop; dispatch only on the user's explicit yes (--confirmed)"
            note="${note:+$note; }$c: override: user confirmed past 7d ${WEEKLY_PCT}% ($pct%)" ;;
    HOLD*)  [ "$ov" = 1 ] || refuse "5-hour reading $pct% is at or over the ${HOLD_PCT}% hold - chain hold and chain wait, or --override if the user asked"
            note="${note:+$note; }$c: override: user asked at $pct%" ;;
    UNOBSERVABLE) echo "note: usage unobservable on this host - dispatched with no usage check" >&2 ;;
  esac
  # F37: never beside an in-flight stage whose files it shares (or with unknown files).
  w=$(chain_scan | grep "^IDLE $n inflight-files " | head -1)
  [ -z "$w" ] || refuse "stage $n shares files with stage ${w#IDLE $n inflight-files }, in flight - chain next --all names what can run beside it"
  case "$_dz" in TOOK*) note="${note:+$note; }$c: ${_dz#TOOK }" ;; esac
  name=$(row_cell "$n" 3)
  # F37: with another stage of this run in flight, this one works in its own
  # worktree off the run branch, merged back by `chain merge <n>` on landing.
  nfl=$(chain_scan | grep -c '^IDLE [0-9]* inflight$' || :)
  # F37: the cap is a gate here, not only a hint in chain next --all.
  cap=$(parallel_cap "$dv")
  [ -n "$asg" ] || [ "$nfl" -lt "$cap" ] || refuse "$nfl stage(s) in flight, the cap is $cap (usage $pct%) - wait for one to land; chain next --all says when"
  # F80: the claim is the gate, before the row flips - a ticket someone else owns, or
  # claimed first, never starts here. A refused claim is only a note when no one else
  # owns the tickets (not on the team, a ticket not on the board).
  # F212: a named owner's ticket (SKILLATOR_PICK_OWNERS) is left out of the claim - it keeps its owner
  # shellcheck disable=SC2046
  _ids=$(claim_ids $(chain_tickets "$n"))
  # shellcheck disable=SC2086
  if [ -n "$_ids" ] && ! _ce=$(tmeta claim $_ids 2>&1 >/dev/null); then
    OWNF="$RUN.own.$$"; owned_to "$OWNF" "$n"; w=$(head -1 "$OWNF"); rm -f "$OWNF"; OWNF=
    # shellcheck disable=SC2086
    [ -z "$w" ] || { set -- $w; refuse "stage $n: $1 is owned by $2 - a run takes only unassigned tickets and yours (ticket-meta pick); its owner or the lead reassigns it"; }
    echo "note: claim refused - $_ce" >&2
  fi
  swt=; sbr=; rwt=$(hdr_field "$RUN" worktree)
  # F279: an assigned stage always gets its own - the run worktree is the driver's.
  if [ -n "$rwt" ] && [ -d "$rwt" ] && { [ "$nfl" -gt 0 ] || [ -n "$asg" ]; }; then
    swt="$rwt.s$n"; sbr="$(hdr_field "$RUN" branch)-s$n"
    # A retry reuses what a failed attempt left: its worktree, or its branch.
    if [ -d "$swt" ]; then :
    elif git -C "$rwt" rev-parse -q --verify "refs/heads/$sbr" >/dev/null 2>&1; then
      wt_add "$rwt" -q "$swt" "$sbr" >/dev/null 2>&1 || die "could not recreate stage $n's worktree $swt from $sbr"
      wt_longpaths "$swt"
    else
      wt_add "$rwt" -q -b "$sbr" "$swt" HEAD >/dev/null 2>&1 || die "could not create stage $n's worktree $swt on $sbr"
      wt_longpaths "$swt"
    fi
    echo "stage $n works and commits in: $swt (branch $sbr) - chain merge $n when it lands" >&2
  fi
  blk="$RUN.blk.$$"; t=$(now)
  { echo "### stage $n - $name  (dispatched $t, $drv)"
    echo "run: -"
    [ -z "$swt" ] || { echo "worktree: $swt"; echo "branch: $sbr"; }
    echo "prompt: |"
    block_prompt "$n" | awk '{ print ($0 == "" ? "" : "  " $0) }'
  } > "$blk"
  drop_inflight "$n"
  put_in_section "In flight" "$blk"
  rm -f "$blk"
  # F279: the assignee does not become the chain's driver; its stamp is the stage's.
  [ -n "$asg" ] || set_hdr "$drv $t" - "$(hdr_mode)"
  if [ -n "$note" ]; then add_ruling "$note"; fi
  set_row "$n" '~' "$ow" "" || die "no stage $n in $RUN"
  stamp_updated
  unlock
  LEASED_N=
  echo "$c"
  block_prompt "$n"
}

# inflight_field <n> <key>: a field of stage n's In-flight block, before its prompt.
inflight_field() {
  awk -v n="$1" -v k="$2: " '/^## /{sec=$0; b=0; next}
    sec == "## In flight" && /^### stage / { b = (index($0, "### stage " n " - ") == 1); next }
    sec == "## In flight" && b && /^prompt:/ { b = 0 }
    sec == "## In flight" && b && index($0, k) == 1 { print substr($0, length(k) + 1); exit }' "$RUN"
}
# F37: a parallel stage's branch goes back onto the run branch, in the run's
# worktree, as a merge commit; its worktree and branch are then removed. A
# conflict aborts the merge and exits 3 - the stage fails, a retry is planned.
chain_merge() {
  n=${1:-}; case $n in ''|*[!0-9]*) die "usage: chain merge <n>" ;; esac
  need_run
  swt=$(inflight_field "$n" worktree); sbr=$(inflight_field "$n" branch)
  if [ -z "$swt" ] && [ -z "$sbr" ]; then echo "stage $n has no stage worktree - it committed on the run branch; nothing to merge"; return 0; fi
  rwt=$(hdr_field "$RUN" worktree); [ -n "$rwt" ] && [ -d "$rwt" ] || die "run worktree $rwt is missing - relay-morpheus.sh resume recreates it"
  [ -n "$sbr" ] && git -C "$rwt" rev-parse -q --verify "refs/heads/$sbr" >/dev/null 2>&1 \
    || die "stage $n's In-flight block names no usable branch ('$sbr') - fix the block; this is bookkeeping, not a conflict"
  # Merges land one at a time, and only onto a clean run worktree: the stage
  # that runs there may still be writing - wait for it to commit, then merge.
  lock "$RUN.merge.lock"
  if [ -n "$(git -C "$rwt" status --porcelain 2>/dev/null)" ]; then
    refuse "the run worktree $rwt has uncommitted changes (a stage working there?) - merge once it has committed"
  fi
  if git -C "$rwt" merge --no-ff --no-edit -m "merge stage $n ($sbr)" "$sbr" >/dev/null 2>&1; then
    git -C "$rwt" worktree remove "$swt" >/dev/null 2>&1 || echo "note: could not remove $swt (uncommitted files?) - remove it by hand" >&2
    git -C "$rwt" branch -d "$sbr" >/dev/null 2>&1 || :
    git -C "$rwt" rev-parse HEAD
    unlock
  elif git -C "$rwt" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
    git -C "$rwt" merge --abort >/dev/null 2>&1 || :
    unlock
    echo "CONFLICT: stage $n ($sbr) does not merge onto $(hdr_field "$RUN" branch) - the stage fails: stage $n '!' and plan a retry stage on the merged branch" >&2
    exit 3
  else
    die "git merge of $sbr into $rwt failed before merging (index.lock? a broken ref?) - not a conflict; retry chain merge $n"
  fi
}

# chain hold <pct> [--window 5h|7d] [--next n] [--driver TAG]. Idempotent: a second hold
# keeps the first one's `since`, so a resumed wait never restarts the clock.
chain_hold() {
  p=${1:-}; [ -n "$p" ] && shift || die "usage: chain hold <pct> [--window 5h|7d] [--next n] [--driver TAG]"
  p=${p%\%}; is_num "$p" || die "chain hold: '$p' is not a percentage"
  w=5h nx= ME="${RELAY_CHAIN_DRIVER:-}"
  while [ "$#" -gt 0 ]; do
    [ "$#" -ge 2 ] || die "chain hold: $1 needs a value"
    case $1 in --window) w=$2 ;; --next) nx=$2 ;; --driver) ME=$2 ;; *) die "chain hold: unknown flag $1" ;; esac
    shift 2
  done
  case $w in 5h|7d) ;; *) die "chain hold: --window is 5h or 7d, not $w" ;; esac
  need_run
  [ -n "$(chain_hdr)" ] || die "no ## Chain section in $RUN - chain plan a stage first"
  hdr_check
  # next= is what `chain next` would dispatch (never a `!` row, never one
  # that waits), read with the hold ignored - a second hold still names it.
  if [ -z "$nx" ]; then LEASEF="$RUN.lz.$$"; leases_to "$LEASEF"; nx=$(chain_scan next); rm -f "$LEASEF"; LEASEF=; fi
  [ -n "$nx" ] || nx=-
  lock
  hdr_check
  old=$(hdr_hold); since=$(now)
  [ "$old" != - ] && since=${old%% *}
  set_hdr "$(own_driver)" "$since $p% $w next=$nx" "$(hdr_mode)"
  stamp_updated
  unlock
  echo "hold: $since $p% $w next=$nx"
}

# chain release [--override [--confirmed]] [--driver TAG]
chain_release() {
  ov=0 conf=0 ME="${RELAY_CHAIN_DRIVER:-}"
  while [ "$#" -gt 0 ]; do
    case $1 in
      --override) ov=1 ;; --confirmed) conf=1 ;;
      --driver) [ "$#" -ge 2 ] || die "chain release: --driver needs a value"; ME=$2; shift ;;
      *) die "chain release: unknown flag $1" ;;
    esac
    shift
  done
  [ "$conf" = 1 ] && [ "$ov" = 0 ] && die "chain release: --confirmed only goes with --override"
  need_run
  [ -n "$(chain_hdr)" ] || die "no ## Chain section in $RUN"
  hdr_check
  h=$(hdr_hold)
  [ "$h" = - ] && { echo "not held"; return 0; }
  nx=${h##*next=}; c=$(code_of "$nx"); note=
  dv=$(chain_decide "$(level_line)"); pct=$(echo "$dv" | cut -d' ' -f2)
  case "$dv" in
    *' 7d') [ "$ov" = 1 ] && [ "$conf" = 1 ] || refuse "7-day window at $pct% - the hard stop. Ask the user (AskUserQuestion); only their explicit yes releases: --override --confirmed"
            note="override: user confirmed past 7d ${WEEKLY_PCT}% ($pct%)" ;;
    HOLD*)  [ "$ov" = 1 ] || refuse "5-hour reading $pct% is at or over the ${HOLD_PCT}% hold - keep waiting (chain wait), or --override if the user asked"
            note="override: user asked at $pct%" ;;
    UNOBSERVABLE) [ "$ov" = 1 ] && note="override: user asked, usage unobservable" ;;
    *) [ "$ov" = 1 ] && note="override: user asked at $pct% (already under ${HOLD_PCT}%)" ;;
  esac
  lock
  hdr_check
  set_hdr "$(own_driver)" - "$(hdr_mode)"
  [ -n "$note" ] && add_ruling "${c:-stage $nx}: $note"
  stamp_updated
  unlock
  echo "released - next=$nx${c:+ ($c)}${note:+ - $note}"
}

# chain wait [--interval 600] [--max 19800] [--for 1500] [--driver TAG]
# The listener. It polls `level` on the WALL CLOCK, so after a laptop sleeps
# the next poll reads the real number, and --max is measured from the hold's
# own `since` in the run file, so a resumed wait does not restart the clock.
#   exit 0  RELEASE <pct>       under the hold (and the 7-day stop): go
#   exit 2  STOP <pct> 7d       the 7-day stop: that window refills in days,
#                               so there is nothing to wait for - ask the user
#   exit 3  STUCK <pct>         held longer than --max: the window should have
#                               refilled, so the reading is the problem
#   exit 4  UNOBSERVABLE        nothing to wait on: the caller should not hold
#   exit 5  WAITING <pct>       this arm's --for is spent; re-arm, nothing lost
# --for exists because a Monitor watch is capped at 30 minutes (10 under -p,
# Claude Code 2.1.295): each arm ends inside the cap and says so.
chain_wait() {
  iv=600 mx=19800 fr=1500 ME="${RELAY_CHAIN_DRIVER:-}"
  while [ "$#" -gt 0 ]; do
    [ "$#" -ge 2 ] || die "chain wait: $1 needs a value"
    case $1 in --interval) iv=$2 ;; --max) mx=$2 ;; --for) fr=$2 ;; --driver) ME=$2 ;; *) die "chain wait: unknown flag $1" ;; esac
    shift 2
  done
  for v in "$iv" "$mx" "$fr"; do case $v in ''|*[!0-9]*) die "chain wait: '$v' is not a number of seconds" ;; esac; done
  [ "$iv" -ge 1 ] || iv=1
  need_run
  hdr_check
  h=$(hdr_hold); since=$(now); [ -n "$h" ] && [ "$h" != - ] && since=${h%% *}
  start=$(date +%s)
  while :; do
    # Every poll by the driver is its activity: the stamp stays fresh through
    # a long hold, so no second session reads the waiting driver as dead.
    if is_me; then lock; touch_driver; stamp_updated; unlock; fi
    dv=$(chain_decide "$(level_line)"); pct=$(echo "$dv" | cut -d' ' -f2)
    case "$dv" in
      RELEASE*) echo "RELEASE $pct"; return 0 ;;
      *' 7d') echo "STOP $pct 7d"; exit 2 ;;
      UNOBSERVABLE) echo "UNOBSERVABLE"; exit 4 ;;
    esac
    held=$(( $(age_min "$since" "$(now)") * 60 ))
    [ "$held" -ge "$mx" ] && { echo "STUCK $pct (held since $since)"; exit 3; }
    armed=$(( $(date +%s) - start ))
    [ "$armed" -ge "$fr" ] && { echo "WAITING $pct ($(( (mx - held) / 60 ))m left of --max)"; exit 5; }
    s=$iv; [ $((fr - armed)) -lt "$s" ] && s=$((fr - armed)); [ "$s" -ge 1 ] || s=1
    sleep "$s"
  done
}

# The Chain section, then (F33) the Decisions section when there is one.
chain_status() {
  pick_run; [ -f "$RUN" ] || return 0
  awk '/^## / { on = ($0 == "## Chain" || $0 == "## Decisions") } on { print }' "$RUN"
}

# --------------------------------------------------------------- marathon ----
# F33: a chain that never waits on the user for a question it could postpone.
# A decision only the user can make is parked as a `### Q<k>` block under
# `## Decisions`; `chain next` picks the next stage no holding decision waits
# on; the queue is asked in one batch at the end (references/marathon.md).
#
#   ## Decisions
#   asks: end
#   ### Q2 open 2026-10-11T14:02Z
#   parked: stage 66 (AAQ7)
#   ticket: F2
#   ...
#   files: shelf/export.py, tests/test_export.py
#   answer: -
#
# A Q header never holds the word `stage`: the W allocator reads
# `### <4 chars> <token> stage <n>` as a workflow code, and `### Q100 ...`
# would be one. Every stage reference is on a body line.
NL='
'
CR=$(printf '\r')
# Common key and token shapes (R6: a heuristic, not a scanner). A full 40-hex
# commit sha matches too - name landed work by its short sha.
SECRET_ERE='(^|[^A-Za-z0-9])(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})|[0-9a-fA-F]{40,}|-----BEGIN [A-Z ]*PRIVATE KEY'

trim() { printf '%s' "$1" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//'; }

# field_ok <cmd> <name> <value>: the run file is line-based and its question
# and option text comes from agents that read untrusted repo content - one
# injected `## Rulings` line would redirect add_ruling. And it is git-tracked.
field_ok() {
  case "$3" in *"$NL"*|*"$CR"*) refuse "$1: $2 has a line break - the run file is line-based, one line per field" ;; esac
  case "$(trim "$3")" in '#'*) refuse "$1: $2 starts with '#' - it would read as a heading in the run file" ;; esac
  if printf '%s\n' "$3" | grep -Eq "$SECRET_ERE"; then
    refuse "$1: $2 has a key or token shape - a fact question asks where a secret lives (an env var name), never its value"
  fi
  return 0
}

has_chain() { grep -qx '## Chain' "$RUN"; }
# `Q2`, `q2`, `2` and `RUN-11 Q2` all name Q2.
q_num() {
  _k=$(printf '%s' "$1" | sed 's/.*[Qq]//')
  case $_k in [1-9]|[1-9]*[0-9]) case $_k in *[!0-9]*) return 1 ;; esac; echo "$_k" ;; *) return 1 ;; esac
}
# q_get <k> <field|state>: one value out of Q<k>'s block.
q_get() {
  awk -v k="$1" -v f="$2" '
    /^## / { sec = $0; inq = 0; next }
    sec != "## Decisions" { next }
    /^### / { inq = 0; split($0, h, " "); if (h[2] == "Q" k) { if (f == "state") { print h[3]; exit } inq = 1 } next }
    inq && index($0, f ": ") == 1 { print substr($0, length(f) + 3); exit }' "$RUN"
}

# after_list <n> <"66,67">: "66, 67", each a stage of this run and not <n>.
after_list() {
  _o=
  for _a in $(printf '%s' "$2" | tr ',' ' '); do
    case $_a in *[!0-9]*) die "after: '$_a' is not a stage number" ;; esac
    [ "$_a" != "$1" ] || die "after: stage $1 cannot wait on itself"
    [ -n "$(row_cell "$_a" 3)" ] || die "after: no stage $_a in $RUN"
    _o="${_o:+$_o, }$_a"
  done
  [ -n "$_o" ] || die "after: no stage numbers in '$2'"
  echo "$_o"
}

# park --stage n --ticket T --reason R --question Q --header H --option O (2-4)
#      --default L [--recommended L] --files F [--blocks B] [--gated G] [--done D] --stop S
# Keyed on (stage, ticket, question) among the decisions that still hold: a
# repeat prints the existing Q and writes nothing, so a stage redispatched
# after a crash cannot queue the same question twice - while a second question
# on that stage and ticket, or one asked again after a moot or a re-plan, is new.
cmd_park() {
  ps= tk= rs= qn= hd= df= rc= bl= fl= sp= dn= gt= nopt=0 OPTS=
  while [ "$#" -gt 0 ]; do
    [ "$#" -ge 2 ] || die "park: $1 needs a value"
    case $1 in
      --stage) ps=$2 ;; --ticket) tk=$2 ;; --reason) rs=$2 ;; --question) qn=$2 ;;
      --header) hd=$2 ;; --default) df=$2 ;; --recommended) rc=$2 ;; --blocks) bl=$2 ;;
      --files) fl=$2 ;; --stop) sp=$2 ;; --done) dn=$2 ;; --gated) gt=$2 ;;
      --option) field_ok park option "$2"; nopt=$((nopt + 1)); OPTS="$OPTS$2$NL" ;;
      *) die "park: unknown flag $1" ;;
    esac
    shift 2
  done
  need_run
  has_chain || refuse "park: $RUN has no ## Chain section - decisions are parked in chain runs only (F33); ask or rule as before"
  # A stop is never parked: it is asked now, alone (references/marathon.md, Stops).
  case $sp in
    none) ;;
    '') refuse "park: --stop is required - none, or the stop this is (destructive|security|outside|scope|repro)" ;;
    destructive|security|outside|scope|repro) refuse "park: a stop ($sp) is never parked - halt the chain and ask it now, alone, before the queue" ;;
    *) refuse "park: --stop is none|destructive|security|outside|scope|repro, not '$sp'" ;;
  esac
  for _f in "ticket:$tk" "reason:$rs" "question:$qn" "header:$hd" "default:$df" "files:$fl"; do
    [ -n "$(trim "${_f#*:}")" ] || refuse "park: --${_f%%:*} is required"
  done
  case $rs in taste|fact|conflict) ;; *) refuse "park: --reason is taste|fact|conflict, not '$rs' - anything else is a ruling" ;; esac
  # Counted on the trimmed value (what is stored), in characters: UTF-8 bytes
  # that are not continuation bytes, so the count does not hang on the locale.
  _hl=$(trim "$hd" | LC_ALL=C tr -d '\200-\277' | wc -c | tr -d ' ')
  [ "$_hl" -le 8 ] || refuse "park: --header '$(trim "$hd")' is $_hl characters - the question chip takes 8"
  case $qn in *'?') ;; *) refuse "park: --question must be a question (end with '?')" ;; esac
  [ "$nopt" -ge 2 ] && [ "$nopt" -le 4 ] || refuse "park: $nopt option(s) - a decision has 2 to 4 (one sensible answer is a ruling; 'Other' is added by the tool)"
  for _f in "ticket:$tk" "question:$qn" "header:$hd" "default:$df" "recommended:$rc" "blocks:$bl" "files:$fl" "gated:$gt" "done:$dn"; do
    field_ok park "${_f%%:*}" "${_f#*:}"
  done
  df=$(trim "$df"); rc=$(trim "$rc"); olines= labels="$NL" hit=0
  while IFS= read -r _o; do
    [ -n "$_o" ] || continue
    [ "$(printf '%s' "$_o" | tr -cd '|' | wc -c | tr -d ' ')" = 2 ] ||
      refuse "park: an option is 'label | does | hurts' - exactly two '|', and none inside a field: $_o"
    _l=$(trim "${_o%%|*}"); _r=${_o#*|}; _d=$(trim "${_r%%|*}"); _h=$(trim "${_r#*|}")
    [ -n "$_l" ] && [ -n "$_d" ] && [ -n "$_h" ] || refuse "park: an option needs a label, what it does and where it hurts: $_o"
    _b=$(printf '%s' "$_l" | sed 's/ *(Recommended)$//')
    if [ -n "$rc" ] && [ "$_b" = "$rc" ] && [ "$_b" = "$_l" ]; then _l="$_l (Recommended)"; fi
    [ "$_b" = "$df" ] && hit=1
    labels="$labels$_b$NL"
    olines="$olines  - $_l | $_d | $_h$NL"
  done <<EOF
$OPTS
EOF
  [ "$hit" = 1 ] || refuse "park: --default '$df' is not one of the option labels"
  if [ -n "$rc" ]; then case "$labels" in *"$NL$rc$NL"*) ;; *) refuse "park: --recommended '$rc' is not one of the option labels" ;; esac; fi
  [ -n "$(trim "$bl")" ] || bl=$tk
  pk=planning
  if [ -n "$ps" ]; then
    case $ps in *[!0-9]*) die "park: --stage '$ps' is not a stage number" ;; esac
    [ -n "$(row_cell "$ps" 3)" ] || die "park: no stage $ps in $RUN"
    pk="stage $ps"
  fi
  t1=$(trim "$tk"); t1=${t1%% *}
  lock
  got=$(RELAY_QN="$(trim "$qn")" awk -v key="$pk" -v t="$t1" '
    /^## / { sec = $0; next } sec != "## Decisions" { next }
    /^### Q[0-9]+ / { split($0, h, " "); q = h[2]; p = ""; tt = ""; qq = ""
      if (h[3] != "open" && h[3] != "asked" && h[3] != "answered" && h[3] != "ruled") q = ""; next }
    /^### / { q = ""; next }
    q == "" { next }
    index($0, "parked: ") == 1 { p = substr($0, 9); sub(/ \(.*/, "", p) }
    index($0, "ticket: ") == 1 { split(substr($0, 9), w, " "); tt = w[1] }
    index($0, "question: ") == 1 { qq = substr($0, 11) }
    p == key && tt == t && qq == ENVIRON["RELAY_QN"] { print q; exit }' "$RUN")
  if [ -n "$got" ]; then unlock; echo "$got"; return 0; fi
  k=$(awk '/^## / { sec = $0 } sec == "## Decisions" && /^### Q[0-9]+ / { q = substr($2, 2) + 0; if (q > m) m = q } END { print m + 1 }' "$RUN")
  c=; [ "$pk" = planning ] || c=$(code_of "$ps")
  blk="$RUN.blk.$$"
  { printf '%s\n' "### Q$k open $(now)" "parked: $pk${c:+ ($c)}" "ticket: $(trim "$tk")" "reason: $rs" \
      "question: $(trim "$qn")" "header: $(trim "$hd")" "options:"
    printf '%s' "$olines"
    printf '%s\n' "default: $df" "blocks: $(trim "$bl")" "files: $(trim "$fl")"
    [ -z "$(trim "$gt")" ] || printf '%s\n' "gated: $(trim "$gt")"
    [ -z "$(trim "$dn")" ] || printf '%s\n' "done: $(trim "$dn")"
    printf '%s\n' "answer: -"
  } > "$blk"
  put_in_section Decisions "$blk" "asks: end"
  rm -f "$blk"
  stamp_updated
  unlock
  echo "Q$k"
}

# answer Qk "<answer>" | answer Qk --ruled. Written once, under the lock: a Q
# that is not open or asked is refused (exit 2), so two sessions cannot both
# answer it. "you decide" / "your call" is --ruled: the default, as a ruling.
#
# The closing moves (references/marathon.md, Unblock), each a ruling's partner:
#   answer Qk --replanned <n>    answered|ruled -> replanned: stage <n> took it
#   answer Qk --moot "<why>"     -> moot (ticket closed, or a landed stage settled it)
#   answer Qk --same-as Qj       open|asked duplicate -> its blocks and files join Qj
# Only `replanned` and `moot` (and a same-as) stop a decision holding.
cmd_answer() {
  k=$(q_num "${1:-}") || die "usage: relay-morpheus.sh answer Q<k> \"<answer>\" | --ruled | --replanned <n> | --moot \"<why>\" | --same-as Qj"
  shift; txt= ruled=0 got=0 mv=
  while [ "$#" -gt 0 ]; do
    case $1 in
      --ruled) ruled=1 ;;
      --replanned|--moot|--same-as) [ "$#" -ge 2 ] || die "answer: $1 needs a value"; [ -z "$mv" ] || die "answer: one move per call"; mv=${1#--}; mval=$2; shift ;;
      *) [ "$got" = 0 ] || die "answer: one answer per call - quote it"; txt=$1; got=1 ;;
    esac
    shift
  done
  if [ -n "$mv" ]; then
    [ "$ruled" = 0 ] && [ "$got" = 0 ] || die "answer: --$mv goes alone"
    q_move "$k" "$mv" "$mval"; return 0
  fi
  [ "$ruled" = 1 ] && [ "$got" = 1 ] && die "answer: an answer or --ruled, not both"
  [ "$ruled" = 1 ] || [ -n "$(trim "$txt")" ] || die "answer: no answer given - an unanswered question stays as it is"
  field_ok answer answer "$txt"
  case $(trim "$txt" | tr 'A-Z' 'a-z' | sed 's/[.!]*$//') in "you decide"|"your call"|"you choose"|"up to you") ruled=1 ;; esac
  need_run
  has_chain || refuse "answer: $RUN has no ## Chain section - decisions live in chain runs only (F33)"
  lock
  s=$(q_get "$k" state); [ -n "$s" ] || die "no Q$k in $RUN"
  case $s in open|asked) ;; *) refuse "Q$k is '$s' - an answer is written once; a change of mind after it is a new ticket" ;; esac
  if [ "$ruled" = 1 ]; then ns=ruled; txt=$(q_get "$k" default); else ns=answered; txt=$(trim "$txt"); fi
  RELAY_ANS="$txt" RELAY_ST="$ns" RELAY_T="$(now)" awk -v k="$k" '
    /^## / { sec = $0; inq = 0 }
    sec == "## Decisions" && /^### / { inq = 0; split($0, h, " ")
      if (h[2] == "Q" k) { print "### Q" k " " ENVIRON["RELAY_ST"] (h[4] == "" ? "" : " " h[4]); inq = 1; next } }
    inq && index($0, "answer: ") == 1 { print "answer: " ENVIRON["RELAY_ANS"]; print ENVIRON["RELAY_ST"] ": " ENVIRON["RELAY_T"]; next }
    { print }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
  stamp_updated
  unlock
  echo "Q$k $ns: $txt"
}

# q_move <k> replanned|moot|same-as <value>: the state change plus its body
# line, and the ruling. Each move has its own allowed starting states.
q_move() {
  k=$1 mv=$2 mval=$3 j= mb= mf=
  case $mv in
    replanned) case $mval in ''|*[!0-9]*) die "answer --replanned: '$mval' is not a stage number" ;; esac ;;
    moot) [ -n "$(trim "$mval")" ] || die "answer --moot: say why - it is the ruling"; field_ok answer moot "$mval" ;;
    same-as) j=$(q_num "$mval") || die "answer --same-as: '$mval' is not a decision id (Q2)"
             [ "$j" != "$k" ] || die "answer --same-as: Q$k cannot be its own duplicate" ;;
  esac
  need_run
  has_chain || refuse "answer: $RUN has no ## Chain section - decisions live in chain runs only (F33)"
  lock
  s=$(q_get "$k" state); [ -n "$s" ] || die "no Q$k in $RUN"
  case $mv in
    replanned)
      case $s in answered|ruled) ;; *) refuse "Q$k is '$s' - only an answered or ruled decision is re-planned" ;; esac
      c=$(code_of "$mval"); [ -n "$c" ] || die "stage $mval has no chain block - chain plan the new stage first"
      ns=replanned; body="replanned: stage $mval ($c)"; note="Q$k replanned as stage $mval ($c)" ;;
    moot)
      case $s in open|asked|answered|ruled) ;; *) refuse "Q$k is '$s' - already closed" ;; esac
      ns=moot; body="moot: $(trim "$mval")"; note="Q$k moot - $(trim "$mval")" ;;
    same-as)
      case $s in open|asked) ;; *) refuse "Q$k is '$s' - only an unanswered decision folds into another" ;; esac
      sj=$(q_get "$j" state)
      case $sj in open|asked) ;; *) refuse "Q$j is '${sj:-missing}' - a duplicate folds into an unanswered decision" ;; esac
      ns="same-as-Q$j"; body="same-as: Q$j"; note="Q$k is the same question as Q$j - its blocks and files joined Q$j"
      mb=$(q_get "$k" blocks); mf=$(q_get "$k" files) ;;
  esac
  RELAY_ST=$ns RELAY_BODY=$body RELAY_MB=$mb RELAY_MF=$mf awk -v k="$k" -v j="${j:-0}" '
    /^## / { sec = $0; inq = 0; inj = 0 }
    sec == "## Decisions" && /^### / { inq = 0; inj = 0; split($0, h, " ")
      if (h[2] == "Q" k) { print "### Q" k " " ENVIRON["RELAY_ST"] (h[4] == "" ? "" : " " h[4]); inq = 1; next }
      if (h[2] == "Q" j) inj = 1 }
    inq && index($0, "answer: ") == 1 { print; print ENVIRON["RELAY_BODY"]; next }
    inj && index($0, "blocks: ") == 1 && ENVIRON["RELAY_MB"] != "" { print $0 ", " ENVIRON["RELAY_MB"]; next }
    inj && index($0, "files: ") == 1 && ENVIRON["RELAY_MF"] != "" { print $0 ", " ENVIRON["RELAY_MF"]; next }
    { print }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
  add_ruling "$note"
  stamp_updated
  unlock
  echo "Q$k $ns"
}

# chain_scan: the verdict, then one IDLE line per reason a stage waits. It
# reads states, edges, `blocks:` and files, and judges nothing.
#   NEXT <n> <CODE> | HOLD <hold> | ASK <k> ... | UNBLOCK Q<k> ... (one per Q)
#   | WAIT <k> ... (k stages in flight, nothing else can start)
#   | BLOCKED <k> ... (k pending stages wait, through after:, on a failed one)
#   | FINAL
#   IDLE <n> Q<k> blocks|files|nofiles|after   a holding decision waits it
#   IDLE <n> - after <m>                        an after: stage not landed
#   IDLE <n> failed|parked|inflight             a `!`, `?` or `~` row
# A decision holds while open, asked, answered or ruled - until `replanned` or
# `moot` - so nothing it held runs on a prompt written before the answer.
# A `>` row has landed only once the stage its landed cell names has.
# `chain_scan next` prints only the stage NEXT would name (or nothing), with
# the hold and the ask order ignored - what `chain hold` writes as next=.
chain_scan() {
  awk -v only="${1:-}" -v lf="${LEASEF:-}" -v of="${OWNF:-}" -v all="${SCAN_ALL:-}" -v cap="${SCAN_CAP:-1}" '
    function trim(s) { sub(/^[ \t]+/, "", s); sub(/[ \t\r]+$/, "", s); return s }
    function norm(p) { gsub(/\\/, "/", p); p = trim(p); while (substr(p, 1, 2) == "./") p = substr(p, 3)
      while (length(p) > 1 && substr(p, length(p)) == "/") p = substr(p, 1, length(p) - 1); return p }
    function meet(a, b) { return a == b || index(b, a "/") == 1 || index(a, b "/") == 1 }
    function base(t) { match(t, /^[A-Z]+[0-9]+/); return substr(t, 1, RLENGTH) }
    # F2 and F2b meet (the whole holds its part); F2a and F2b do not.
    function tmatch(a, b,  sa, sb) { if (base(a) != base(b)) return 0
      sa = substr(a, length(base(a)) + 1); sb = substr(b, length(base(b)) + 1); return sa == "" || sb == "" || sa == sb }
    function ids(s,  n, w, i, o) { n = split(s, w, /[^A-Za-z0-9]+/); o = ""
      for (i = 1; i <= n; i++) if (w[i] ~ /^[A-Z]+[0-9]+[a-z]*$/) o = o " " w[i]; return o }
    function srefs(s,  n, w, i, o) { n = split(s, w, /[^A-Za-z0-9]+/); o = ""
      for (i = 1; i < n; i++) if (w[i] == "stage" && w[i + 1] ~ /^[0-9]+$/) o = o " " w[i + 1]; return o }
    function nums(s,  n, w, i, o) { n = split(s, w, /[^0-9]+/); o = ""
      for (i = 1; i <= n; i++) if (w[i] != "") o = o " " (w[i] + 0); return o }
    function paths(s,  n, w, i, o) { n = split(s, w, /,/); o = ""
      for (i = 1; i <= n; i++) { w[i] = norm(w[i]); if (w[i] != "") o = o SUBSEP w[i] } return o }
    function holding(k) { return qs[k] == "open" || qs[k] == "asked" || qs[k] == "answered" || qs[k] == "ruled" }
    function landed(s, d) { if (!(s in st) || st[s] == "x" || st[s] == "-") return 1
      if (st[s] == ">" && (s in rep) && d < 64) return landed(rep[s], d + 1); return 0 }
    # 1 when an unlanded after: stage behind d (transitively) is a failed one.
    function failbehind(d, depth,  m, a, i) { if (depth > 64) return 0; m = split(af[d], a, " ")
      for (i = 1; i <= m; i++) { if (landed(a[i])) continue; if (st[a[i]] == "!" || failbehind(a[i], depth + 1)) return 1 }
      return 0 }
    function rank(w) { return w == "blocks" ? 1 : w == "files" ? 2 : w == "nofiles" ? 3 : 4 }
    function why(n, k, w) { if (!((n, k) in rs) || rank(w) < rank(rs[n, k])) rs[n, k] = w }
    # Walk after: edges back from d; a ? stage on the way holds n on its Qs.
    function behind(n, d, depth,  m, a, i, j) {
      if (depth > 64 || ((n, d) in seen)) return
      seen[n, d] = 1; m = split(af[d], a, " ")
      for (i = 1; i <= m; i++) { if (landed(a[i])) continue
        if (st[a[i]] == "?") for (j = 1; j <= nq; j++) if (holding(ql[j]) && qp[ql[j]] == a[i]) why(n, ql[j], "after")
        behind(n, a[i], depth + 1) }
    }
    /^## / { sec = $0; cs = 0; q = 0; next }
    sec == "## Stages" && /^\| *[0-9]+ *\|/ { split($0, c, "|"); n = trim(c[2]) + 0; st[n] = trim(c[4]); row[++nr] = n
      if (match(c[7], /stage [0-9]+/)) rep[n] = substr(c[7], RSTART + 6, RLENGTH - 6) + 0; next }
    sec == "## Chain" && /^driver: / { i = index($0, "     hold: "); j = index($0, "     mode: ")
      if (i && j > i) hold = substr($0, i + 11, j - i - 11); next }
    sec == "## Chain" && /^### / { cs = 0
      if ($0 ~ /^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage [0-9]+ - /) { split($0, h, " "); cs = h[5] + 0; code[cs] = h[2]; inp = 0 }
      next }
    sec == "## Chain" && cs && !inp {
      if ($0 == "prompt: |") inp = 1
      else if (index($0, "tickets: ") == 1) tk[cs] = tk[cs] ids(substr($0, 10))
      else if (index($0, "files: ") == 1) { hasf[cs] = 1; fl[cs] = fl[cs] paths(substr($0, 8)) }
      else if (index($0, "after: ") == 1) af[cs] = af[cs] nums(substr($0, 8))
      else if (index($0, "assigned: ") == 1) { split(substr($0, 11), w, " "); asg[cs] = w[1] }
      else if (index($0, "independent-of: ") == 1) { m = split(substr($0, 17), w, /[^Q0-9]+/)
        for (i = 1; i <= m; i++) if (w[i] ~ /^Q[0-9]+$/) ind[cs, substr(w[i], 2) + 0] = 1 }
      next }
    sec == "## Decisions" && /^asks: / { asks = trim(substr($0, 7)); next }
    sec == "## Decisions" && /^### Q[0-9]+ / { split($0, h, " "); q = substr(h[2], 2) + 0
      if (!(q in qs)) { qs[q] = h[3]; ql[++nq] = q } else q = 0; next }
    sec == "## Decisions" && /^### / { q = 0; next }
    sec == "## Decisions" && q {
      if (index($0, "parked: ") == 1) { if (match($0, /stage [0-9]+/)) qp[q] = substr($0, RSTART + 6, RLENGTH - 6) + 0 }
      else if (index($0, "blocks: ") == 1) { qb[q] = ids(substr($0, 9)); qbs[q] = srefs(substr($0, 9)) }
      else if (index($0, "files: ") == 1) qf[q] = paths(substr($0, 8))
      next }
    END {
      openk = 0; unb = ""; askd = ""
      for (i = 1; i <= nq; i++) { k = ql[i]; if (qs[k] == "open") openk++
        if (qs[k] == "answered" || qs[k] == "ruled") unb = unb " Q" k; if (qs[k] == "asked") askd = askd " Q" k }
      nx = ""; no = 0; nf = 0; nfa = 0; nbk = 0; nl = 0; nc = 0; ni = 0; infall = 0
      # F37: what the stages in flight touch. One with no files: could touch
      # anything, so nothing runs beside it.
      for (r = 1; r <= nr; r++) { n = row[r]; if (!(n in code) || st[n] != "~") continue
        if (!hasf[n]) infall = n; else { mt = split(fl[n], t, SUBSEP); for (y = 2; y <= mt; y++) { ifp[++ni] = t[y]; ifs[ni] = n } } }
      if (lf != "") while ((getline lz < lf) > 0) { split(lz, z, "\t"); lp[++nl] = norm(z[1]); lrn[nl] = z[2]; lsn[nl] = z[3] }
      # F80: tickets someone else owns (ticket-meta pick) - their stages never start here
      if (of != "") while ((getline oz < of) > 0) { split(oz, z, "\t"); if (z[1] != "") own[z[1]] = z[2] }
      for (r = 1; r <= nr; r++) { n = row[r]; if (!(n in code)) continue; s = st[n]
        # F279: an assigned stage in flight spends the assignee quota, not a driver slot.
        if (s == "~" && (n in asg)) { out[++no] = "IDLE " n " inflight assigned " asg[n]; nf++; nfa++; continue }
        if (s == "~") { out[++no] = "IDLE " n " inflight"; nf++; continue }
        if (s == "?") { out[++no] = "IDLE " n " parked"; continue }
        if (s == "-") { out[++no] = "IDLE " n " rejected"; continue }
        if (s != "" && s != "!") continue
        # F279: only its assignee dispatches an assigned stage - never NEXT for anyone.
        if (n in asg) { out[++no] = "IDLE " n " assigned " asg[n]; continue }
        if (s == "!") out[++no] = "IDLE " n " failed"
        for (i = 1; i <= nq; i++) { k = ql[i]; if (!holding(k)) continue
          mb = split(qb[k], b, " "); mt = split(tk[n], t, " ")
          for (x = 1; x <= mb; x++) for (y = 1; y <= mt; y++) if (tmatch(b[x], t[y])) why(n, k, "blocks")
          mb = split(qbs[k], b, " "); for (x = 1; x <= mb; x++) if (b[x] + 0 == n) why(n, k, "blocks")
          if (!((n, k) in ind)) {
            if (!hasf[n]) why(n, k, "nofiles")
            else { mb = split(qf[k], b, SUBSEP); mt = split(fl[n], t, SUBSEP)
              for (x = 2; x <= mb; x++) for (y = 2; y <= mt; y++) if (meet(b[x], t[y])) why(n, k, "files") }
          }
        }
        behind(n, n, 0)
        waits = 0
        for (i = 1; i <= nq; i++) { k = ql[i]; if ((n, k) in rs) { out[++no] = "IDLE " n " Q" k " " rs[n, k]; waits = 1 } }
        ma = split(af[n], a, " "); for (x = 1; x <= ma; x++) if (!landed(a[x])) { out[++no] = "IDLE " n " - after " a[x]; waits = 1 }
        mt = split(tk[n], t, " "); for (y = 1; y <= mt; y++) if (t[y] in own) { out[++no] = "IDLE " n " owned " t[y] " " own[t[y]]; osk = osk (osk == "" ? "" : ",") " stage " n " " t[y] " " own[t[y]]; waits = 1; break }
        if (hasf[n] && nl) { mt = split(fl[n], t, SUBSEP); hit = 0
          for (y = 2; y <= mt && !hit; y++) for (z2 = 1; z2 <= nl && !hit; z2++) if (meet(lp[z2], t[y])) { out[++no] = "IDLE " n " leased " t[y] " " lrn[z2] " stage " lsn[z2]; waits = 1; hit = 1 } }
        if ((s == "" || s == "!") && !waits && (infall || ni)) {
          if (infall) { out[++no] = "IDLE " n " inflight-files " infall; waits = 1 }
          else if (!hasf[n]) { out[++no] = "IDLE " n " inflight-files " ifs[1]; waits = 1 }
          else { mt = split(fl[n], t, SUBSEP); hit = 0
            for (y = 2; y <= mt && !hit; y++) for (z2 = 1; z2 <= ni && !hit; z2++) if (meet(ifp[z2], t[y])) { out[++no] = "IDLE " n " inflight-files " ifs[z2]; waits = 1; hit = 1 } }
        }
        if (s == "" && !waits) cand[++nc] = n
        if (s == "" && !waits && (nx == "" || n < nx + 0)) nx = n
        if (s == "" && failbehind(n, 0)) nbk++
      }
      if (only != "") { if (nx != "") print nx; exit }
      # F37 --all: every candidate that fits - files disjoint from the ones
      # already picked, and no more than cap stages in flight in all.
      nch = 0
      if (all != "" && nc) {
        free = cap - nf + nfa; anyf = 0
        for (i = 1; i <= nc; i++) { n = cand[i]
          if (free <= 0) { out[++no] = "IDLE " n " slots"; continue }
          if (anyf || (!hasf[n] && nch)) { out[++no] = "IDLE " n " parallel-files " pk[1]; continue }
          mt = split(fl[n], t, SUBSEP); hit = 0
          for (y = 2; y <= mt && !hit; y++) for (z2 = 1; z2 <= npp && !hit; z2++) if (meet(pp[z2], t[y])) { out[++no] = "IDLE " n " parallel-files " pps[z2]; hit = 1 }
          if (hit) continue
          pk[++nch] = n; free--; if (!hasf[n]) anyf = 1
          for (y = 2; y <= mt; y++) { pp[++npp] = t[y]; pps[npp] = n }
        }
        if (!nch) nx = ""
      }
      if (asks == "live" && openk) v = "ASK"; else if (nx != "") v = "NEXT"; else if (unb != "") v = "UNBLOCK"
      else if (openk) v = "ASK"; else if (nf) v = "WAIT"; else if (nbk) v = "BLOCKED"; else v = "FINAL"
      # The hold gates dispatch, not questions: ASK and UNBLOCK go on under it.
      if (hold != "" && hold != "-" && v != "ASK" && v != "UNBLOCK") print "HOLD " hold
      else if (v == "NEXT" && nch) { for (i = 1; i <= nch; i++) print "NEXT " pk[i] " " code[pk[i]] }
      else if (v == "NEXT") print "NEXT " nx " " code[nx]
      else if (v == "ASK") print "ASK " openk " - open decisions to ask in one batch: read references/marathon.md, The end batch"
      else if (v == "UNBLOCK") { mb = split(unb, b, " "); for (x = 1; x <= mb; x++) print "UNBLOCK " b[x] " - answered, not yet re-planned: references/marathon.md, Unblock" }
      else if (v == "WAIT") print "WAIT " nf " - in flight, nothing else can start: wait for a stage to land, then chain next"
      else if (v == "BLOCKED") print "BLOCKED " nbk " - pending behind a failed stage: retry it as a new stage and close the failed row (stage <n> > - \"stage <new>\"), or report it: references/marathon.md, The loop"
      else print "FINAL" (askd == "" ? "" : " - unanswered, name them in the summary:" askd) (osk == "" ? "" : " - skipped, someone else owns them, name them in the summary:" osk)
      for (i = 1; i <= no; i++) print out[i]
    }' "$RUN"
}

# F37: how many stages may be in flight at once - 2 below 50% of the 5-hour
# window, 1 at or above it or when usage cannot be read; RELAY_CHAIN_PARALLEL
# overrides.
parallel_cap() {   # [decision already read]: the cap, from one reading
  if [ -n "${RELAY_CHAIN_PARALLEL:-}" ]; then
    case $RELAY_CHAIN_PARALLEL in *[!0-9]*|''|0) die "RELAY_CHAIN_PARALLEL='$RELAY_CHAIN_PARALLEL' is not a whole number of at least 1" ;; esac
    echo "$RELAY_CHAIN_PARALLEL"; return
  fi
  _cp=${1:-$(chain_decide "$(level_line)")}
  case "$_cp" in
    "RELEASE "*) awk -v p="${_cp#RELEASE }" 'BEGIN{print (p + 0 < 50) ? 2 : 1}' ;;
    *) echo 1 ;;
  esac
}
chain_next() {
  SCAN_ALL=; SCAN_CAP=1; _hd=
  [ "$#" -le 1 ] || die "usage: chain next [--all | --holds | --assignable]"
  # F279: --assignable is the orchestrator's list - --all with no slot cap.
  case "${1:-}" in --all) SCAN_ALL=1; SCAN_CAP=$(parallel_cap) ;; --assignable) SCAN_ALL=1; SCAN_CAP=999999 ;; --holds) _hd=1 ;; '') ;; *) die "usage: chain next [--all | --holds | --assignable]" ;; esac
  need_run
  has_chain || die "no ## Chain section in $RUN - chain next reads a chain"
  hdr_check
  # A118: --holds is read-only (holo-r2d2 polls it) - only the decision-hold
  # lines, no verdict, no lease beat, no lease file, no lock.
  if [ -n "$_hd" ]; then chain_scan | grep -E '^IDLE [0-9]+ Q[0-9]+ [a-z]+$' || :; return 0; fi
  # The driver's loop keeps its own in-flight stages' leases fresh: a stage
  # that runs long without reporting must not look abandoned to other runs.
  for _ns in $(awk 'BEGIN{FS="|"} /^\| *[0-9]+ *\|/{s=$4; gsub(/ /,"",s); if (s == "~") {n=$2; gsub(/ /,"",n); print n}}' "$RUN"); do
    lease_locked lease_beat_ "$(run_tag)" "$_ns" >/dev/null || :
  done
  LEASEF="$RUN.lz.$$"; leases_to "$LEASEF"
  OWNF="$RUN.own.$$"; owned_to "$OWNF"
  _cr=0; chain_scan || _cr=$?
  rm -f "$LEASEF" "$OWNF"; LEASEF=; OWNF=; SCAN_ALL=; return $_cr
}

# chain edge <n> --after 66,67 | --independent-of Qk --why "<ruling>"
# An edge found after planning: one line into the stage's existing block,
# ahead of its prompt, under the lock. The code and the prompt are untouched.
chain_edge() {
  n=${1:-}; [ -n "$n" ] && shift || die "usage: chain edge <n> --after 66,67 | --independent-of Qk --why \"<ruling>\""
  # <n> goes into sed and awk patterns unescaped: `6.` would match stage 66.
  case $n in *[!0-9]*) die "chain edge: '$n' is not a stage number" ;; esac
  af= io= why=
  while [ "$#" -gt 0 ]; do
    [ "$#" -ge 2 ] || die "chain edge: $1 needs a value"
    case $1 in --after) af=$2 ;; --independent-of) io=$2 ;; --why) why=$2 ;; *) die "chain edge: unknown flag $1" ;; esac
    shift 2
  done
  [ -n "$af" ] && [ -n "$io" ] && die "chain edge: one edge per call - --after or --independent-of"
  [ -n "$af$io" ] || die "chain edge: --after or --independent-of is required"
  need_run
  if [ -n "$af" ]; then af=$(after_list "$n" "$af") || exit 1; line="after: $af"
  else
    k=$(q_num "$io") || die "chain edge: '$io' is not a decision id (Q2)"
    [ -n "$(trim "$why")" ] || die "chain edge: --independent-of needs --why - the ruling that says why stage $n's prompt does not depend on Q$k"
    field_ok "chain edge" why "$why"
    line="independent-of: Q$k"
  fi
  lock
  c=$(code_of "$n"); [ -n "$c" ] || die "stage $n has no chain block - chain plan $n first"
  case "$(row_cell "$n" 4)" in x|'>'|'-') die "stage $n is closed ($(row_cell "$n" 4)) - an edge on it changes nothing" ;; esac
  [ -z "$io" ] || [ -n "$(q_get "$k" state)" ] || die "no Q$k in $RUN"
  RELAY_EDGE="$line" awk -v n="$n" '
    !inb && $0 ~ ("^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage " n " - ") { inb = 1; print; next }
    inb && !done && ($0 == "prompt: |" || /^#/) { print ENVIRON["RELAY_EDGE"]; done = 1 }
    inb && /^#/ { inb = 0 }
    { print }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
  [ -z "$io" ] || add_ruling "$c: stage $n independent of Q$k - $(trim "$why")"
  stamp_updated
  unlock
  echo "$c"
}

# ------------------------------------------------------ F279 assignment ----
# A stage handed to another session: one `assigned: @c <iso>` line in its
# chain block, ahead of its prompt. Only @c dispatches it; only the driver
# lands it. Each write below is one hold of the run lock.
tag_ok() { printf '%s\n' "$1" | grep -Eqx '@[A-Za-z0-9._-]{1,64}'; }
assigned_of() {   # <n>: "@c <iso>" of stage n's chain block, else empty
  awk -v n="$1" '
    !inb && $0 ~ ("^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage " n " - ") { inb = 1; next }
    inb && (/^#/ || $0 == "prompt: |") { exit }
    inb && index($0, "assigned: ") == 1 { print substr($0, 11); exit }' "$RUN"
}
set_assigned() {   # <n> [value]: the stage's assigned: line set to value, or removed. The caller holds the lock.
  RELAY_ASG="${2:-}" awk -v n="$1" '
    BEGIN { a = ENVIRON["RELAY_ASG"] }
    !inb && $0 ~ ("^### [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] - stage " n " - ") { inb = 1; print; next }
    inb && index($0, "assigned: ") == 1 { next }
    inb && !done && ($0 == "prompt: |" || /^#/) { if (a != "") print "assigned: " a; done = 1 }
    inb && /^#/ { inb = 0 }
    { print }' "$RUN" > "$RUN.tmp.$$"
  mv "$RUN.tmp.$$" "$RUN"
}
chain_flags_() {   # <cmd> <args...>: sets TO BY WHY FROM DRV
  _cmd=$1; shift; TO= BY= WHY= FROM= DRV=
  while [ "$#" -gt 0 ]; do
    [ "$#" -ge 2 ] || die "chain $_cmd: $1 needs a value"
    case $1 in --to) TO=$2 ;; --by) BY=$2 ;; --why) WHY=$2 ;; --from) FROM=$2 ;; --driver) DRV=$2 ;; *) die "chain $_cmd: unknown flag $1" ;; esac
    shift 2
  done
}
chain_assign() {
  n=${1:-}; case $n in ''|*[!0-9]*) die "usage: chain assign <n> --to @code --by @me" ;; esac; shift
  chain_flags_ assign "$@"
  tag_ok "$TO" && tag_ok "$BY" || die "chain assign: --to and --by take a session tag (@cc-xxxx)"
  need_run; has_chain || die "no ## Chain section in $RUN"
  lock
  hdr_check
  c=$(code_of "$n"); [ -n "$c" ] || die "stage $n has no chain block - chain plan $n first"
  st=$(row_cell "$n" 4)
  case "$st" in ''|'!') ;; *) refuse "stage $n is '$st', not pending or failed - only a stage not yet running is assigned" ;; esac
  a=$(assigned_of "$n"); [ -z "$a" ] || refuse "stage $n is already assigned to ${a%% *} - chain unassign first"
  od=$(hdr_driver); otag=${od%% *}; note=
  if [ "$od" = - ]; then note="Ruling: driver taken by $BY for assign (old - none) - cost if wrong: two drivers until the old one re-reads"
  elif [ "$otag" != "$BY" ]; then
    a=$(age_min "${od#* }" "$(now)")
    [ "$a" -ge "$DRIVER_STALE" ] || refuse "chain is driven by $otag (heartbeat ${a}m ago, stale at ${DRIVER_STALE}m) - only the driver assigns"
    note="Ruling: driver taken by $BY for assign (old $otag stale ${a}m) - cost if wrong: two drivers until the old one re-reads"
  fi
  t=$(now)
  set_assigned "$n" "$TO $t"
  set_hdr "$BY $t" "$(hdr_hold)" "$(hdr_mode)"
  [ -z "$note" ] || add_ruling "$note"
  stamp_updated
  unlock
  echo "ASSIGNED $n $TO"
}
chain_unassign() {
  n=${1:-}; case $n in ''|*[!0-9]*) die "usage: chain unassign <n> --by @me --why <w>" ;; esac; shift
  chain_flags_ unassign "$@"
  tag_ok "$BY" || die "chain unassign: --by takes a session tag (@cc-xxxx)"
  [ -n "$(trim "$WHY")" ] || die "chain unassign: --why is required"
  field_ok "chain unassign" why "$WHY"
  need_run; has_chain || die "no ## Chain section in $RUN"
  lock
  c=$(code_of "$n"); [ -n "$c" ] || die "stage $n has no chain block"
  a=$(assigned_of "$n"); [ -n "$a" ] || refuse "stage $n is not assigned"
  a=${a%% *}; st=$(row_cell "$n" 4)
  set_assigned "$n"
  # In flight: failed, its In-flight block kept - the stored prompt redispatches it.
  [ "$st" != '~' ] || set_row "$n" '!' "" "" || die "no stage $n in $RUN"
  add_ruling "Ruling: stage $n unassigned from $a ($(trim "$WHY")) - cost if wrong: duplicate work if $a was alive"
  stamp_updated
  unlock
  [ "$st" != '~' ] || lease_locked lease_release_ "$(run_tag)" "$n" || :
  echo "UNASSIGNED $n $a"
}
chain_drive() {
  chain_flags_ drive "$@"
  tag_ok "$DRV" || die "chain drive: --driver takes a session tag (@cc-xxxx)"
  [ -z "$FROM" ] || tag_ok "$FROM" || die "chain drive: --from takes a session tag (@cc-xxxx)"
  need_run; has_chain || die "no ## Chain section in $RUN"
  lock
  hdr_check
  od=$(hdr_driver); otag=${od%% *}
  if [ "$od" != - ]; then
    a=$(age_min "${od#* }" "$(now)")
    [ "$a" -ge "$DRIVER_STALE" ] || [ "$FROM" = "$otag" ] \
      || refuse "chain is driven by $otag (heartbeat ${a}m ago) - chain drive needs --from $otag"
  fi
  set_hdr "$DRV $(now)" "$(hdr_hold)" "$(hdr_mode)"
  add_ruling "Ruling: driver handed from $otag to $DRV (chain drive) - cost if wrong: two drivers until the old one re-reads"
  stamp_updated
  unlock
  echo "DRIVER $DRV"
}

# queue [--mark-asked] [--asks live|end]: the open (and asked) decisions in
# batch order - most blocked work first (tickets plus the stages idle on it),
# then the oldest - as the numbered list hosts without AskUserQuestion print.
# The header chip is cut to 8. --mark-asked flips the open ones to asked.
cmd_queue() {
  # F38: --all is the marathon's one end batch - every run with an open or
  # asked decision, each under its own heading.
  case " $* " in *" --all "*)
    _qa=; for a in "$@"; do [ "$a" = --all ] || _qa="$_qa $a"; done
    _any=0; _rl=$(runs_sorted); _lifs=$IFS; IFS='
'
    for f in $_rl; do
      IFS=$_lifs
      case $f in */run.md) continue ;; esac
      [ -f "$f" ] && grep -qx '## Chain' "$f" && grep -Eq '^### Q[0-9]+ (open|asked)( |$)' "$f" || continue
      _any=1; echo "## RUN-$(id_of "$f")"
      ( RUN=$f; cmd_queue $_qa ) || exit $?
    done
    IFS=$_lifs
    [ "$_any" = 1 ] || echo "no open decisions in any run"
    return 0 ;;
  esac
  mark=0 asks=
  while [ "$#" -gt 0 ]; do
    case $1 in
      --mark-asked) mark=1 ;;
      --asks) [ "$#" -ge 2 ] || die "queue: --asks needs a value"; asks=$2; shift ;;
      *) die "queue: unknown flag $1" ;;
    esac
    shift
  done
  case $asks in ''|live|end) ;; *) die "queue: --asks is live or end, not $asks" ;; esac
  need_run
  has_chain || refuse "queue: $RUN has no ## Chain section - decisions live in chain runs only (F33)"
  lock
  if [ -n "$asks" ]; then
    if grep -qx '## Decisions' "$RUN"; then
      RELAY_ASKS="asks: $asks" awk '
        /^## / { sec = $0 }
        sec == "## Decisions" && /^asks: / { if (!done) print ENVIRON["RELAY_ASKS"]; done = 1; next }
        { print }
        $0 == "## Decisions" && !done { print ENVIRON["RELAY_ASKS"]; done = 1 }' "$RUN" > "$RUN.tmp.$$"
      mv "$RUN.tmp.$$" "$RUN"
    else
      : > "$RUN.blk.$$"; put_in_section Decisions "$RUN.blk.$$" "asks: $asks"; rm -f "$RUN.blk.$$"
    fi
    add_ruling "decisions: asks $asks (the user's word)"
  fi
  chain_scan > "$RUN.scan.$$"
  rid=$(id_of "$RUN")
  # Bytes, not the locale: the chip is cut at 8 characters by counting the
  # bytes that start one (not 0x80-0xBF), so a UTF-8 or C locale and the ps1
  # twin all cut a non-ASCII header in the same place.
  LC_ALL=C awk -v id="${rid:-?}" '
    BEGIN { for (i = 128; i < 192; i++) cont = cont sprintf("%c", i) }
    function cut8(s,   i, k, c, o) { o = ""; k = 0
      for (i = 1; i <= length(s); i++) { c = substr(s, i, 1); if (!index(cont, c) && ++k > 8) break; o = o c }
      return o }
    FNR == NR { if ($1 == "IDLE" && $3 ~ /^Q[0-9]+$/ && !(($3, $2) in s)) { s[$3, $2] = 1; w[$3]++; hs[$3] = hs[$3] (hs[$3] == "" ? "" : ", ") $2 } next }
    /^## / { sec = $0; q = ""; next }
    sec != "## Decisions" { next }
    /^### Q[0-9]+ / { split($0, h, " "); q = h[2]; if (q in qst) { q = ""; next } qst[q] = h[3]; ord[++nq] = q; no[q] = 0; next }
    /^### / { q = ""; next }
    q == "" { next }
    index($0, "question: ") == 1 { qq[q] = substr($0, 11); next }
    index($0, "header: ") == 1 { hd[q] = cut8(substr($0, 9)); next }
    index($0, "blocks: ") == 1 { bl[q] = substr($0, 9); m = split(bl[q], t, /[^A-Za-z0-9]+/)
      for (i = 1; i <= m; i++) if (t[i] ~ /^[A-Z]+[0-9]+[a-z]*$/) nb[q]++; next }
    /^  - / { o = substr($0, 5); gsub(/ \| /, " - ", o); op[q, ++no[q]] = o; next }
    END {
      for (i = 1; i <= nq; i++) { q = ord[i]; if (qst[q] == "open" || qst[q] == "asked") { c[++m2] = q; wt[q] = w[q] + nb[q] } }
      for (i = 1; i <= m2; i++) for (j = i + 1; j <= m2; j++)
        if (wt[c[j]] > wt[c[i]] || (wt[c[j]] == wt[c[i]] && substr(c[j], 2) + 0 < substr(c[i], 2) + 0)) { t1 = c[i]; c[i] = c[j]; c[j] = t1 }
      if (!m2) { print "no open decisions in RUN-" id; exit }
      print m2 " decision" (m2 > 1 ? "s" : "") " parked in RUN-" id " - answer as \"" c[1] " a" (m2 > 1 ? ", " c[2] " you decide" : "") "\":"
      for (i = 1; i <= m2; i++) { q = c[i]
        print q " [" hd[q] "] " qq[q] "  (blocks " bl[q] (hs[q] == "" ? "" : "; holds stage " hs[q]) ")" (qst[q] == "asked" ? "  [asked]" : "")
        li = 0
        for (j = 1; j <= no[q]; j++) if (op[q, j] ~ /\(Recommended\)/) print "   " substr("abcdefgh", ++li, 1) ") " op[q, j]
        for (j = 1; j <= no[q]; j++) if (op[q, j] !~ /\(Recommended\)/) print "   " substr("abcdefgh", ++li, 1) ") " op[q, j]
      }
    }' "$RUN.scan.$$" "$RUN"
  rm -f "$RUN.scan.$$"
  if [ "$mark" = 1 ]; then
    RELAY_T="$(now)" awk '
      /^## / { sec = $0; inq = 0 }
      sec == "## Decisions" && /^### / { inq = 0; split($0, h, " ")
        if (h[2] ~ /^Q[0-9]+$/ && h[3] == "open") { print "### " h[2] " asked" (h[4] == "" ? "" : " " h[4]); inq = 1; next } }
      inq && index($0, "answer: ") == 1 { print "asked: " ENVIRON["RELAY_T"] }
      { print }' "$RUN" > "$RUN.tmp.$$"
    mv "$RUN.tmp.$$" "$RUN"
  fi
  [ "$mark" = 0 ] && [ -z "$asks" ] || stamp_updated
  unlock
}

cmd_chain() {
  sub="${1:-}"; [ "$#" -gt 0 ] && shift || true
  case "$sub" in
    plan)     chain_plan "$@" ;;
    triage)   chain_triage "$@" ;;
    dispatch) chain_dispatch "$@" ;;
    hold)     chain_hold "$@" ;;
    release)  chain_release "$@" ;;
    wait)     chain_wait "$@" ;;
    status)   chain_status ;;
    decide)   chain_decide_cmd "$@" ;;
    next)     chain_next "$@" ;;
    merge)    chain_merge "$@" ;;
    edge)     chain_edge "$@" ;;
    assign)   chain_assign "$@" ;;
    unassign) chain_unassign "$@" ;;
    drive)    chain_drive "$@" ;;
    *) die "usage: relay-morpheus.sh chain plan|dispatch|hold|release|wait|status|decide|next|merge|edge|triage|assign|unassign|drive ..." ;;
  esac
}
# F49: `chain decide --level "<line>"` decides on a reading the caller already
# has (the ops-board mod's, from the host) - the same table, never re-made.
chain_decide_cmd() {
  case "$#:${1:-}" in
    0:) chain_decide "$(level_line)" ;;
    2:--level) chain_decide "$2" ;;
    *) die 'usage: relay-morpheus.sh chain decide [--level "src=.. 5h=.. 7d=.. ctx=.. max=.."]' ;;
  esac
}

cmd_selftest() {
  RELAY_WORKTREE=off; export RELAY_WORKTREE; unset RELAY_DIR RELAY_RUN
  unset CLAUDE_CODE_SESSION_ID SKILLATOR_SESSION SKILLATOR_MODE   # F109: no stamps unless a check sets a session
  SKILLATOR_PEERS_KEEPALIVE=off; export SKILLATOR_PEERS_KEEPALIVE   # A292: a claim of a check never starts a keepalive for the real session
  d=$(mktemp -d); d5=; trap 'rm -rf "$d" ${d5:+"$d5"}' EXIT
  # F80: no ticket-meta (no claims, no owner skips) unless a check turns it on
  RELAY_TICKET_META="$d/nope.sh"; export RELAY_TICKET_META
  # Each scratch dir is its own git repo, so the allocator keeps its counter
  # there and not in whatever repo the selftest was started from.
  git init -q "$d"
  RUN="$d/run.md"
  DIR="$d"

  # age_min is the only arithmetic in the script, so it is the only thing that
  # can be silently wrong. Month and year rollover are where a naive
  # day-of-month subtraction breaks.
  [ "$(age_min 2026-09-22T09:00Z 2026-09-22T09:25Z)" = 25 ] || die "age_min: same day"
  [ "$(age_min 2026-09-22T23:50Z 2026-09-23T00:10Z)" = 20 ] || die "age_min: midnight"
  [ "$(age_min 2026-02-28T23:50Z 2026-03-01T00:10Z)" = 20 ] || die "age_min: month rollover"
  [ "$(age_min 2024-02-28T23:50Z 2024-02-29T00:10Z)" = 20 ] || die "age_min: leap day"
  [ "$(age_min 2025-12-31T23:50Z 2026-01-01T00:10Z)" = 20 ] || die "age_min: year rollover"

  cmd_init plan.md "selftest" "alpha" "beta" >/dev/null
  grep -q '^| 2 | beta |' "$RUN" || die "init: no row for stage 2"

  # A second init must refuse: overwriting a run file destroys the only record
  # of what was in flight, which is the exact loss this skill exists to stop.
  if (cmd_init plan.md "again" "x" >/dev/null 2>&1); then die "init: overwrote an existing run file"; fi

  cmd_stage 1 '~' build:sonnet
  grep -qE '^\| 1 \| alpha \| ~ \| build:sonnet \|' "$RUN" || die "stage: row 1 not in flight"

  # Landed without a sha must be refused, not written.
  if (cmd_stage 1 x 2>/dev/null); then die "stage: accepted x with no landed"; fi
  cmd_stage 1 x build:sonnet 3f1a2c9
  grep -q '3f1a2c9' "$RUN" || die "stage: sha not recorded"

  # Idempotence: re-running a stage rewrites its row, never adds a second.
  cmd_stage 1 x build:sonnet 3f1a2c9
  [ "$(grep -c '^| 1 |' "$RUN")" = 1 ] || die "stage: duplicated row 1"

  if (cmd_stage 9 '~' 2>/dev/null); then die "stage: accepted a stage that does not exist"; fi

  # A pipe in a stage name must be refused at init, not corrupt the ledger.
  RUN_SAVE="$RUN"; RUN="$d/piped.md"
  if (cmd_init plan.md "piped" 'list | pretty' >/dev/null 2>&1); then
    die "init: accepted a stage name containing a pipe"
  fi
  RUN="$RUN_SAVE"

  # The lock must be released on the way out, or the next call spins until it is judged dead.
  if [ -e "$RUN.lock" ]; then die "stage: left the lock behind"; fi

  # A `|` in owner or landed shifts every column, exactly as one in a stage
  # name does - and `landed` takes a path, so it is reachable by accident.
  if (cmd_stage 2 '~' 'model:opus|5' 2>/dev/null); then die "stage: accepted a pipe in owner"; fi
  if (cmd_stage 2 x build:sonnet 'a|b' 2>/dev/null); then die "stage: accepted a pipe in landed"; fi

  # A heartbeat on a stage that already landed must not trip the sha guard.
  cmd_heartbeat 1
  grep -q '3f1a2c9' "$RUN" || die "heartbeat: dropped the landed sha"

  cmd_stage 2 '~' build:sonnet
  # Exit status, not just output. `orphans` is documented as safe in a
  # SessionStart hook, and a healthy run with nothing silent is its normal
  # case; piping it into grep discards the status, which is how that escaped.
  cmd_orphans 9999 >/dev/null || die "orphans: non-zero exit with nothing silent"
  cmd_orphans 20 >/dev/null   || die "orphans: non-zero exit on the healthy path"
  cmd_status >/dev/null       || die "status: non-zero exit"
  cmd_orphans 20 | grep -q 'no stages in flight' && die "orphans: missed an in-flight row"
  cmd_orphans 0 | grep -q 'stage 2' || die "orphans: did not flag a silent stage at limit 0"
  cmd_orphans 9999 | grep -q 'stage 2' && die "orphans: flagged a fresh heartbeat"

  # --- A153: landing (x) or re-planning (>) a stage drops its In-flight block
  # and nothing else; a failed stage (!) keeps it; a stage with no block is a
  # no-op. Stage 12 is the neighbour whose header starts like stage 1's. The
  # ps1 selftest asserts the same expected text, so the two ports agree.
  RUN_S=$RUN; RUN="$d/a153.md"
  printf '%s\n' '# RUN-9 - a153' 'plan: p.md' 'started: 2026-10-01T00:00Z   updated: 2026-10-01T00:00Z' '' \
    '## Stages' '| # | stage | state | owner | heartbeat | landed |' '|---|-------|-------|-------|-----------|--------|' \
    '| 1 | a | ~ | - | - | - |' '| 2 | b | ~ | - | - | - |' '| 3 | c | ~ | - | - | - |' '| 4 | d |   | - | - | - |' '| 12 | e | ~ | - | - | - |' '' \
    '## In flight' '### stage 1 - a  (dispatched 2026-10-01T00:00Z, @t)' 'run: -' 'prompt: |' '  do a' '' \
    '### stage 12 - e  (dispatched 2026-10-01T00:00Z, @t)' 'run: -' 'prompt: |' '  do e' '' \
    '### stage 2 - b  (dispatched 2026-10-01T00:00Z, @t)' 'run: -' 'prompt: |' '  do b' '' \
    '### stage 3 - c  (dispatched 2026-10-01T00:00Z, @t)' 'run: -' 'prompt: |' '  do c' '' \
    '## Rulings' '- keep this ruling' > "$RUN"
  a153() { sed -n '/^## In flight$/,$p' "$RUN"; }
  a153f=
  cmd_stage 1 x - aaa1531
  grep -q '^### stage 1 - ' "$RUN" && a153f="$a153f; x kept stage 1's block"
  grep -q '^### stage 12 - ' "$RUN" || a153f="$a153f; x on stage 1 dropped neighbour stage 12's block"
  cmd_stage 2 '!'
  grep -q '^### stage 2 - ' "$RUN" || a153f="$a153f; ! dropped stage 2's block"
  cmd_stage 3 '>' - "stage 4"
  grep -q '^### stage 3 - ' "$RUN" && a153f="$a153f; > kept stage 3's block"
  a153 > "$d/a153.before"
  cmd_stage 4 x - aaa1534
  a153 | cmp -s "$d/a153.before" - || a153f="$a153f; x on a stage with no block changed In flight"
  [ "$(a153)" = "$(printf '%s\n' '## In flight' '### stage 12 - e  (dispatched 2026-10-01T00:00Z, @t)' 'run: -' 'prompt: |' '  do e' '' \
    '### stage 2 - b  (dispatched 2026-10-01T00:00Z, @t)' 'run: -' 'prompt: |' '  do b' '' '## Rulings' '- keep this ruling')" ] \
    || a153f="$a153f; In flight is not exactly stage 12 + stage 2: $(a153 | tr '\n' '/')"
  [ "$(head -c3 "$RUN" | od -An -tx1 | tr -d ' \n')" != efbbbf ] || a153f="$a153f; the run file gained a BOM"
  ! grep -q "$(printf '\r')" "$RUN" || a153f="$a153f; the run file gained CRLF"
  [ -z "$a153f" ] || die "A153:${a153f#;}"
  RUN=$RUN_S

  # --- run ids: the whole point is a sentence a human can say to another
  # session. These pin the three ways it breaks silently.
  d2=$(mktemp -d); git init -q "$d2"; DIR="$d2"; RUN=""
  cmd_init plan-a.md "first thing" alpha beta >/dev/null
  RUN=""
  cmd_init plan-b.md "second thing" one two three >/dev/null
  RUN=""

  [ "$(id_of "$d2/run-0002-second-thing.md")" = 0002 ] || die "id_of: wrong id"
  [ "$(id_of "$d2/run-2-second-thing.md")" = 0002 ] || die "id_of: an old-format name did not print padded"
  [ "$(id_of "$d2/run.md")" = "" ]               || die "id_of: invented an id for a bare run.md"
  [ "$(next_id)" = 3 ]                           || die "next_id: did not follow the highest existing id"

  # RUN-2, run-2 and 2 must all land on the same file - whoever types it next
  # is working from memory of a conversation, not from a path.
  for spell in RUN-2 run-2 2 RUN-0002 run-0002 0002; do
    [ "$(resolve "$spell")" = "$d2/run-0002-second-thing.md" ] || die "resolve: '$spell' did not resolve"
  done
  resolve nope-9 >/dev/null 2>&1 && die "resolve: matched a run that does not exist"

  # The counts come from one awk pass because `grep -c` prints 0 AND exits 1,
  # which silently produced "0" twice in the same field.
  RUN="$d2/run-0001-first-thing.md"; cmd_stage 1 x owner sha111
  RUN=""
  cmd_list | grep -q 'RUN-0001  first thing *1/2 done' || die "list: wrong counts for run 1"
  # The ZERO case is the one that regresses: `grep -c` prints 0 and also exits
  # 1, so `$(grep -c ... || echo 0)` put two zeros in one field. A run with
  # something already done hides it, which is how the first version passed.
  cmd_list | grep -q 'RUN-0002  second thing *0/3 done' || die "list: wrong counts for a run with nothing done"
  cmd_list | grep -q 'resume: continue RUN-0002'       || die "list: no resume sentence"
  RUN="$d2/run-0002-second-thing.md"; cmd_stage 3 '~' owner
  RUN=""
  cmd_list | grep -q '(stage 3 open)' || die "list: did not surface the open stage"

  # Two runs and no id named must refuse rather than guess which one.
  RUN=""
  if (pick_run 2>/dev/null); then die "pick_run: guessed between two runs"; fi

  cmd_resume 1 | grep -q '# RUN-0001 - first thing' || die "resume: did not print the ledger"

  # --- F44: a new run is RUN-00NN in its file, header and handoff line; an
  # old-format run-7 file resolves by 7, RUN-7 and RUN-0007; the owner is set,
  # replaced and cleared in the header and shown by list and status.
  RUN=""; out=$(cmd_init plan-c.md "third thing" one)
  [ -f "$d2/run-0003-third-thing.md" ] || die "F44: the new run file is not run-0003-*: $(ls "$d2")"
  [ "$(head -1 "$d2/run-0003-third-thing.md")" = "# RUN-0003 - third thing" ] || die "F44: header not RUN-0003: $(head -1 "$d2/run-0003-third-thing.md")"
  printf '%s\n' "$out" | grep -qx 'hand this to any session:  continue RUN-0003' || die "F44: handoff line not padded: $out"
  printf '%s\n' '# RUN-7 - old seven' 'plan: o.md' 'started: 2026-01-01T00:00Z   updated: 2026-01-01T00:00Z' '' '## Stages'     '| # | stage | state | owner | heartbeat | landed |' '|---|-------|-------|-------|-----------|--------|' '| 70 | s |   | - | - | - |' > "$d2/run-7-old-seven.md"
  for spell in 7 RUN-7 RUN-0007 run-0007 run-7; do
    [ "$(resolve "$spell")" = "$d2/run-7-old-seven.md" ] || die "F44: old run-7 did not resolve as '$spell'"
  done
  [ "$(next_id)" = 8 ] || die "F44: next_id after run-7 and run-0003 is not 8: $(next_id)"
  RUN=""; cmd_list | grep -q 'RUN-0007  old seven' || die "F44: list did not print the old run padded"
  RUN="$d2/run-0003-third-thing.md"
  # team.md is found as tickets-zordon finds it - from the cwd's worktree top,
  # then its main checkout - so every owner call below runs inside $d2.
  ( cd "$d2" && cmd_owner @asha ) >/dev/null 2>&1 || die "F44: owner with no team.md refused a well-formed handle"
  [ "$(hdr_field "$RUN" owner)" = @asha ] || die "F44: owner not written in the header: $(cat "$RUN")"
  printf '%s\n' '- @asha: asha@x.com' > "$d2/team.md"
  ( cd "$d2" && cmd_owner @vidul ) >/dev/null 2>&1 || die "F44: a team.md outside <top>/.skillator/ was read: @vidul refused"
  rm -f "$d2/team.md"; mkdir -p "$d2/.skillator"
  printf '%s\n' '# Team' '' '- @vidul: vidul@ikran.in, v2@x.com' '- @asha: asha@x.com' > "$d2/.skillator/team.md"
  ( cd "$d2" && cmd_owner @vidul ) >/dev/null || die "F44: owner refused a team handle"
  [ "$(grep -c '^owner: ' "$RUN")" = 1 ] && [ "$(hdr_field "$RUN" owner)" = @vidul ] || die "F44: owner was not replaced: $(cat "$RUN")"
  awk '/^## /{exit} /^owner: /{f=1} END{exit !f}' "$RUN" || die "F44: owner line is not in the header"
  if (cd "$d2" && cmd_owner @zed >/dev/null 2>&1); then die "F44: owner accepted a handle not in team.md"; fi
  if (cd "$d2" && cmd_owner "@vidul
@asha" >/dev/null 2>&1); then die "F44: owner accepted a newline"; fi
  if (cd "$d2" && cmd_owner vidul >/dev/null 2>&1); then die "F44: owner accepted a handle with no @"; fi
  [ "$(hdr_field "$RUN" owner)" = @vidul ] || die "F44: a refused owner changed the header"
  [ ! -e "$RUN.lock" ] || die "F44: owner left the lock behind"
  RUN=""; cmd_list | grep -q '^          owner: @vidul$' || die "F44: list does not show the owner: $(cmd_list)"
  RUN="$d2/run-0003-third-thing.md"; cmd_status | head -1 | grep -qx 'owner: @vidul' || die "F44: status does not show the owner"
  # Keep the report ledger out of the F44 run-number allocator.
  mkdir "$d2/report" || die "F263: report fixture directory"
  # F263: report is one fixed-width table. A blocked row says ask at the end.
  printf '%s\n' '# RUN-0099 - report' 'plan: p' '' '## Stages' \
    '| # | stage | state | owner | heartbeat | landed |' \
    '|---|-------|-------|-------|-----------|--------|' \
    '| 1 | drain | ~ | - | - | - |' \
    '| 2 | verify coded |   | - | - | - |' \
    '| 3 | ask | ! | - | - | - |' \
    '' '## In flight' '- none' '' '## Chain' \
    '### ABCD - stage 1 - drain' 'tickets: F263' > "$d2/report/run-0099-report.md"
  RUN="$d2/report/run-0099-report.md"
  rep=$(cmd_report)
  printf '%s\n' "$rep" | head -1 | grep -q 'stage' || die "F263: report has no header: $rep"
  printf '%s\n' "$rep" | grep -q 'F263' || die "F263: report dropped the ticket: $rep"
  printf '%s\n' "$rep" | grep -q 'in progress' || die "F263: an in-flight stage is not in progress: $rep"
  printf '%s\n' "$rep" | grep -q 'not started' || die "F263: a pending stage is not not-started: $rep"
  printf '%s\n' "$rep" | grep -q 'ask at the end' || die "F263: a blocked stage does not wait until the end: $rep"
  RUN="$d2/run-0003-third-thing.md"
  cmd_resume 3 | grep -qx '# Run owner: @vidul' || die "F44: resume does not show the owner"
  ( cd "$d2" && cmd_owner - ) >/dev/null; ! grep -q '^owner: ' "$RUN" || die "F44: owner - did not clear it"
  RUN=""; ( cd "$d2" && cmd_init --owner @asha plan-d.md "fourth thing" one ) >/dev/null || die "F44: init --owner failed"
  [ "$(hdr_field "$d2/run-0008-fourth-thing.md" owner)" = @asha ] || die "F44: init --owner did not write the owner"
  RUN=""; if (cd "$d2" && cmd_init --owner @zed plan-e.md "fifth" one >/dev/null 2>&1); then die "F44: init --owner accepted a handle not in team.md"; fi
  # F44 review: the RUN- prefix in any case; more than 9 digits is not a run
  # id (no printf overflow); list walks the runs in number order.
  for spell in Run-7 rUN-0007; do
    [ "$(resolve "$spell")" = "$d2/run-7-old-seven.md" ] || die "F44: '$spell' did not resolve (prefix case)"
  done
  [ "$(run_id_arg Run-12)" = RUN-0012 ] || die "F44: run_id_arg Run-12 is not RUN-0012"
  out=$( (run_id_arg 1234567890) 2>&1 ) && die "F44: a 10-digit run id was accepted: $out"
  printf '%s\n' "$out" | grep -qx "FAIL: '1234567890' is not a run id (RUN-0012)" || die "F44: a 10-digit id gave: $out"
  out=$(resolve RUN-12345678901234567890 2>&1) && die "F44: resolve accepted a 20-digit id"
  [ -z "$out" ] || die "F44: resolve on a 20-digit id said: $out"
  d9=$(mktemp -d); sv9=$DIR; DIR=$d9
  for x in 1-a 2-b 0012-c; do printf '# RUN-%s - %s\nplan: p\n\n## Stages\n' "${x%%-*}" "${x#*-}" > "$d9/run-$x.md"; done
  [ "$(RUN=""; cmd_list | sed -n 's/^\(RUN-[0-9]*\) .*/\1/p' | tr '\n' ' ')" = "RUN-0001 RUN-0002 RUN-0012 " ] || die "F44: list is not in run-number order: $(RUN=""; cmd_list)"
  DIR=$sv9; rm -rf "$d9"
  RUN=""
  rm -rf "$d2"

  # --- F22: RUN ids and stage numbers are serial across the project. Before
  # the allocator, two worktrees both made RUN-4 and every run had a stage 1.
  if [ -n "$(find_next_id)" ]; then
    d3=$(mktemp -d); g() { git -c user.name=t -c user.email=t@example.invalid -c core.autocrlf=false -c core.hooksPath=/dev/null "$@"; }
    g init -q -b main "$d3/main"; mkdir "$d3/main/.skillator"
    old="$d3/main/.skillator/run-3-old.md"
    { echo "# RUN-3 - old"; echo "## Stages"; echo "| # | stage | state | owner | heartbeat | landed |"
      echo "|---|-------|-------|-------|-----------|--------|"
      i=1; while [ $i -le 23 ]; do echo "| $i | s$i |   | - | - | - |"; i=$((i+1)); done; } > "$old"
    g -C "$d3/main" add -A; g -C "$d3/main" commit -q -m old
    g -C "$d3/main" worktree add -q -b wt2 "$d3/wt2"
    before=$(cksum < "$old")
    DIR="$d3/main/.skillator"; RUN=""
    cmd_init p.md "four" a b >/dev/null 2>&1 || die "F22: init failed"
    f4=$(resolve 4) || die "F22: first new run is not RUN-4"
    grep -q '^| 24 | a |' "$f4" && grep -q '^| 25 | b |' "$f4" || die "F22: stages did not continue after 23"
    DIR="$d3/wt2/.skillator"; RUN=""
    cmd_init p.md "other tree" c >/dev/null 2>&1 || die "F22: second-worktree init failed"
    f5=$(resolve 5) || die "F22: second worktree repeated RUN-4"
    grep -q '^| 26 | c |' "$f5" || die "F22: second worktree reused a stage number"
    DIR="$d3/main/.skillator"; RUN="$f4"
    [ "$(cmd_add "late one" 2>/dev/null)" = 27 ] || die "add: did not take the next serial number"
    awk '/^\| 25 \|/{p=NR} /^\| 27 \| late one \|/{q=NR} END{exit !(p && q==p+1)}' "$f4" || die "add: row not after the last stage"
    if (cmd_add 'a | b' >/dev/null 2>&1); then die "add: accepted a pipe"; fi
    cmd_stage 27 '~' build:opus || die "stage: global number 27 not found"
    [ "$(cksum < "$old")" = "$before" ] || die "F22: an existing run file was renumbered"
    # No allocator: the old local rule, said on stderr, never silent.
    RELAY_NEXT_ID="$d3/nope.sh"; DIR="$d3/main/.skillator"; RUN=""
    cmd_init p.md "fallback" z >/dev/null 2>"$d3/err" || die "fallback: init failed"
    grep -q 'next-id.sh not found' "$d3/err" || die "fallback: no stderr warning"
    grep -q '^| 28 | z |' "$DIR"/run-*-fallback.md || die "fallback: stage not local max + 1"
    unset RELAY_NEXT_ID
    rm -rf "$d3"
  else
    echo "note: next-id.sh not found beside the skills - F22 allocator checks skipped" >&2
  fi

  chain_selftest
  marathon_selftest
  f80_selftest
  assign_selftest
  echo ok
}

# F279: stage assignment - assign once, IDLE assigned, only the assignee
# dispatches (the driver line kept), --assignable, unassign fails ~, drive.
assign_selftest() {
  unset RELAY_CHAIN_DRIVER; ME=
  RELAY_TICKET_META="$d/nope.sh"; export RELAY_TICKET_META
  export RELAY_LEVEL_CMD='echo src=claude-code 5h=40 7d=10 ctx=5 max=40'
  d9="$d/f279"; mkdir -p "$d9"; git init -q "$d9"
  DIR="$d9/.skillator"; RUN=""
  cmd_init T.md "f279" "one" "two" >/dev/null
  set -- "$DIR"/run-*.md; RUN=$1
  a1=$(sed -n 's/^| \([0-9]*\) | one |.*/\1/p' "$RUN"); a2=$((a1 + 1))
  printf 'item: do it\n' > "$d9/p"
  chain_plan "$a1" --prompt-file "$d9/p" --files a.py >/dev/null 2>&1 || die "F279: chain plan $a1 failed"
  chain_plan "$a2" --prompt-file "$d9/p" --files b.py >/dev/null 2>&1 || die "F279: chain plan $a2 failed"
  [ "$(chain_assign "$a1" --to @cc-b --by @cc-a)" = "ASSIGNED $a1 @cc-b" ] || die "F279: chain assign failed"
  grep -q '^assigned: @cc-b ' "$RUN" || die "F279: no assigned: line in the stage block"
  if (chain_assign "$a1" --to @cc-c --by @cc-a >/dev/null 2>&1); then die "F279: a second assign of one stage was accepted"; fi
  chain_next | grep -qx "IDLE $a1 assigned @cc-b" || die "F279: chain next did not list IDLE $a1 assigned @cc-b"
  if (chain_dispatch "$a1" --driver @cc-a >/dev/null 2>&1); then die "F279: a non-assignee dispatched an assigned stage"; fi
  (chain_dispatch "$a1" --driver @cc-b >/dev/null 2>&1) || die "F279: the assignee could not dispatch its stage"
  hdr_driver | grep -q '^@cc-a ' || die "F279: the assignee dispatch replaced the chain driver"
  chain_next --assignable | grep -q "^NEXT $a2 " || die "F279: chain next --assignable did not list stage $a2"
  if (RELAY_CHAIN_DRIVER=@cc-b; export RELAY_CHAIN_DRIVER; cmd_stage "$a1" x build:opus abc1234 >/dev/null 2>&1); then die "F279: a non-driver landed an assigned stage"; fi
  [ "$(chain_unassign "$a1" --by @cc-a --why stale)" = "UNASSIGNED $a1 @cc-b" ] || die "F279: chain unassign failed"
  [ "$(row_cell "$a1" 4)" = '!' ] || die "F279: unassign did not fail the in-flight stage"
  if (chain_drive --driver @cc-z >/dev/null 2>&1); then die "F279: chain drive without --from took a fresh driver"; fi
  chain_drive --driver @cc-z --from @cc-a >/dev/null || die "F279: chain drive failed"
  hdr_driver | grep -q '^@cc-z ' || die "F279: chain drive did not write the driver"
}

# F80: a chain takes only unassigned tickets and the session person's own; another's
# stage is IDLE ... owned, its dispatch refused; planning and dispatching claim.
f80_selftest() {
  _tm="$HERE/../../tickets-zordon/scripts/ticket-meta.sh"
  [ -f "$_tm" ] || { echo "note: ticket-meta.sh not beside this skill - F80 checks skipped" >&2; return 0; }
  unset RELAY_CHAIN_DRIVER SKILLATOR_ME; ME=
  export RELAY_LEVEL_CMD='echo src=claude-code 5h=40 7d=10 ctx=5 max=40'
  d8="$d/f80"; mkdir -p "$d8/.skillator"; git init -q "$d8"
  : > "$d/gitconfig"; GIT_CONFIG_GLOBAL="$d/gitconfig"; export GIT_CONFIG_GLOBAL
  git -C "$d8" config user.email asha@x.com
  printf -- '# Team\n\n- @asha: asha@x.com\n- @vidul: vidul@x.com\n' > "$d8/.skillator/team.md"
  em=$(printf '\342\200\224')
  printf -- '%s\n' '# TICKETS' "- [ ] F1 $em free" "- [ ] F2 $em mine [owner: @asha]" "- [ ] F3 $em theirs [owner: @vidul]" > "$d8/TICKETS.md"
  DIR="$d8/.skillator"; RUN=""
  cmd_init TICKETS.md "f80" "F1 free" "F2 mine" "F3 theirs" >/dev/null
  set -- "$DIR"/run-*.md; RUN=$1
  t1=$(sed -n 's/^| \([0-9]*\) | F1 free |.*/\1/p' "$RUN"); t2=$((t1 + 1)); t3=$((t1 + 2))
  printf 'item: do it\n' > "$d8/p"
  RELAY_TICKET_META=$_tm; export RELAY_TICKET_META
  chain_plan "$t1" --prompt-file "$d8/p" --tickets F1 --files a.py >/dev/null 2>"$d8/err" || die "F80: chain plan failed: $(cat "$d8/err")"
  chain_plan "$t2" --prompt-file "$d8/p" --tickets F2 --files b.py >/dev/null 2>&1
  chain_plan "$t3" --prompt-file "$d8/p" --tickets F3 --files c.py >/dev/null 2>"$d8/err"
  grep -q "^- \[ \] F1 $em free \[owner: @asha\]\$" "$d8/TICKETS.md" || die "F80: chain plan did not claim F1: $(cat "$d8/TICKETS.md")"
  grep -q "^- \[ \] F3 $em theirs \[owner: @vidul\]\$" "$d8/TICKETS.md" || die "F80: chain plan took another's ticket"
  # F106: a board flip to ~ claims an unowned ticket (the marathon's start path); another's is a note only
  printf -- '%s\n' "- [ ] F4 $em unowned" >> "$d8/TICKETS.md"
  ( cd "$d8" && SKILLATOR_ME=@asha cmd_board F4 '~' >/dev/null 2>"$d8/berr" ) || die "F106: board ~ failed: $(cat "$d8/berr")"
  grep -q "^- \[~\] F4 $em unowned \[owner: @asha\]\$" "$d8/TICKETS.md" || die "F106: board ~ did not claim F4: $(grep F4 "$d8/TICKETS.md")"
  ( cd "$d8" && SKILLATOR_ME=@asha cmd_board F3 '~' >/dev/null 2>"$d8/berr" ) || die "F106: board ~ on another's failed: $(cat "$d8/berr")"
  grep -q "^- \[~\] F3 $em theirs \[owner: @vidul\]\$" "$d8/TICKETS.md" || die "F106: board ~ took another's ticket"
  grep -q 'note: claim refused' "$d8/berr" || die "F106: board ~ on another's ticket did not note the refusal"
  # F109: a board flip stamps (@sid:owner:mode) - mode run, or workflow when this run's chain header says so
  # F216: box-only moves are start, coded, unblock and hand cancel; block / defer / status write or drop notes
  d8_refused() {   # <id> <mark> <want>
    cp "$d8/TICKETS.md" "$d8/keep.md"
    set +e; out=$( (cd "$d8" && RUN= && SKILLATOR_ME=@asha cmd_board "$1" "$2") 2>&1 >/dev/null ); rc=$?; set -e
    [ "$rc" != 0 ] && [ "$out" = "$3" ] && cmp -s "$d8/TICKETS.md" "$d8/keep.md" || die "F216: board $1 '$2': want the refusal, got rc $rc: $out"
  }
  d8_refused F4 '!' "F4 is [~] in progress - board [!] is drawn only as ticket-meta block; run that"
  # F216: [~] -> c is stamped run, as ticket-meta coded stamps
  ( cd "$d8" && RUN= && CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_ME=@asha cmd_board F4 c >/dev/null 2>"$d8/berr" ) || die "F216: board [~] -> c refused: $(cat "$d8/berr")"
  grep -q "^- \[c\] F4 $em unowned \[owner: @asha\] (@cc-o0kb:asha:run)\$" "$d8/TICKETS.md" || die "F216: board [~] -> c not stamped: $(grep F4 "$d8/TICKETS.md")"
  [ "$(hdr_mode)" = workflow ] || die "F109: the f80 chain header is not mode: workflow"
  printf -- '%s\n' "- [!] F76 $em held [owner: @asha]" >> "$d8/TICKETS.md"
  ( cd "$d8" && CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_ME=@asha cmd_board F76 ' ' >/dev/null 2>&1 ) || die "F109: board [!] -> ' ' failed"
  grep -q "^- \[ \] F76 $em held \[owner: @asha\] (@cc-o0kb:asha:workflow)\$" "$d8/TICKETS.md" || die "F109: workflow flip not stamped: $(grep F76 "$d8/TICKETS.md")"
  printf -- '%s\n' "- [~] F5 $em worked (@cc-zzzzzz)" >> "$d8/TICKETS.md"
  d8_refused F5 '!' "F5 is [~] in progress - board [!] is drawn only as ticket-meta block; run that"
  # O2: [~] -> > (defer) is drawn, but defer writes the (deferred: ..) note - ticket-meta's
  printf -- '%s\n' "- [~] F77 $em parked (@cc-yyyyyy)" >> "$d8/TICKETS.md"
  d8_refused F77 '>' "F77 is [~] in progress - board [>] is drawn only as ticket-meta defer; run that"
  printf -- '%s\n' "- [>] F75 $em later (deferred: q4)" >> "$d8/TICKETS.md"
  d8_refused F75 ' ' "F75 is [>] deferred - board [ ] is drawn only as ticket-meta status pending; run that"
  # P4: [!] -> ' ' drops the (blocked: ..) note, as ticket-meta unblock does
  printf -- '%s\n' "- [!] F78 $em waits (blocked: F1)" >> "$d8/TICKETS.md"
  ( cd "$d8" && SKILLATOR_ME=@asha cmd_board F78 ' ' >/dev/null 2>"$d8/berr" ) || die "P4: board [!] -> ' ' refused: $(cat "$d8/berr")"
  grep "F78 $em" "$d8/TICKETS.md" | grep -q "^- \[ \] F78 $em waits\( (@[^)]*)\)\{0,1\}\$" || die "P4: board [!] -> ' ' kept the blocked note: $(grep F78 "$d8/TICKETS.md")"
  # F109 review: board ~ on a committed board is two commits - the flip, then the claim carrying
  # the run-mode stamp; the stamp after it is a no-op, never a third commit rewriting direct -> run
  d9="$d/f109"; mkdir -p "$d9/.skillator"; git init -q "$d9"; git -C "$d9" config user.name t; git -C "$d9" config user.email asha@x.com
  cp "$d8/.skillator/team.md" "$d9/.skillator/team.md"; printf -- '%s\n' '# TICKETS' "- [ ] F6 $em fresh" > "$d9/TICKETS.md"
  git -C "$d9" add TICKETS.md; git -C "$d9" commit -qm init
  ( cd "$d9" && RUN= && CLAUDE_CODE_SESSION_ID=0a1b-4c5d-AB12CD SKILLATOR_ME=@asha cmd_board F6 '~' >/dev/null 2>&1 ) || die "F109: board ~ on a committed board failed"
  # F238: the flip claims the session too - [working: cc-o0kb] - a third commit (start), the run stamp kept
  grep -q "^- \[~\] F6 $em fresh \[owner: @asha\] \[working: cc-o0kb\] (@cc-o0kb:asha:run)\$" "$d9/TICKETS.md" || die "F109/F238: board ~ not stamped run with the holder: $(grep F6 "$d9/TICKETS.md")"
  [ "$(git -C "$d9" rev-list --count HEAD)" = 4 ] || die "F109: board ~ is not flip + claim + start (3 commits): $(git -C "$d9" log --format=%s)"
  # F216: an undrawn move is refused naming where the box may go; a move drawn only under a key that writes
  # notes or tags names that ticket-meta command; either way no byte, no commit. [~] -> c (coded) is board's.
  f216_refused() {   # <mark> <want>
    cp "$d9/TICKETS.md" "$d9/keep.md"; n9=$(git -C "$d9" rev-list --count HEAD)
    set +e; out=$( (cd "$d9" && cmd_board F6 "$1") 2>&1 >/dev/null ); rc=$?; set -e
    [ "$rc" != 0 ] && [ "$out" = "$2" ] || die "F216: board F6 '$1': want the refusal, got rc $rc: $out"
    cmp -s "$d9/TICKETS.md" "$d9/keep.md" && [ "$(git -C "$d9" rev-list --count HEAD)" = "$n9" ] || die "F216: a refused board move '$1' touched the board"
  }
  f216_refused x "F6 is [~] in progress - board [x] is not drawn; from [~] the flow allows: [c] coded, [?] decide, [!] blocked, [>] deferred"
  f216_refused '?' "F6 is [~] in progress - board [?] is drawn only as ticket-meta decide; run that"
  ( cd "$d9" && cmd_board F6 c >/dev/null 2>"$d9/berr" ) || die "F216: board [~] -> c refused: $(cat "$d9/berr")"
  f216_refused '%' "F6 is [c] coded - board [%] is drawn only as ticket-meta verify pass; run that"
  grep -q 'F3 is owned by @vidul' "$d8/err" || die "F80: chain plan of another's ticket did not say so: $(cat "$d8/err")"
  out=$(RELAY_CHAIN_PARALLEL=3 chain_next --all)
  printf '%s\n' "$out" | grep -qx "NEXT $t1 $(code_of "$t1")" && printf '%s\n' "$out" | grep -qx "NEXT $t2 $(code_of "$t2")" ||
    die "F80: chain next --all did not pick the unassigned and my own: $out"
  printf '%s\n' "$out" | grep -qx "IDLE $t3 owned F3 @vidul" || die "F80: another's ticket not listed as skipped with its owner: $out"
  printf '%s\n' "$out" | grep -q "^NEXT $t3 " && die "F80: chain next picked another's ticket: $out"
  set +e; out=$( (chain_dispatch "$t3" --driver @cc-a) 2>&1 ); rc=$?; set -e
  [ "$rc" = 2 ] && printf '%s\n' "$out" | grep -q 'F3 is owned by @vidul' || die "F80: dispatch of another's ticket: want exit 2, got $rc: $out"
  grep -q "^| $t3 | $(code_of "$t3") F3 theirs |   |" "$RUN" || die "F80: a refused dispatch touched the row"
  # F212: a named owner (SKILLATOR_PICK_OWNERS) is the permission - the stage starts, its ticket keeps
  # its owner and is left out of the claim (no refused claim, no note); the stage's other ticket is claimed.
  # Run on copies of the run file and board, put back after, so the checks below see stage t3 unstarted.
  h212=$(git -C "$d8" rev-parse -q --verify HEAD) || h212=; s212=$(git -C "$d8" status --porcelain)
  cp "$RUN" "$d8/run.keep"; cp "$d8/TICKETS.md" "$d8/tickets.keep"
  awk -v n="$t3" '$0 ~ ("^### [A-Z0-9]+ - stage " n " - ") { b = 1 } b && /^tickets: F3$/ { $0 = "tickets: F3, F7"; b = 0 } { print }' "$RUN" > "$RUN.t" && mv "$RUN.t" "$RUN"
  printf -- '%s\n' "- [ ] F7 $em spare" >> "$d8/TICKETS.md"
  set +e; out=$( (SKILLATOR_PICK_OWNERS=@vidul; export SKILLATOR_PICK_OWNERS; chain_dispatch "$t3" --driver @cc-a) 2>&1 ); rc=$?; set -e
  [ "$rc" = 0 ] || die "F212: dispatch of a named owner's stage: want exit 0, got $rc: $out"
  printf '%s\n' "$out" | grep -q 'claim refused' && die "F212: the named owner's ticket went into the claim (refused): $out"
  grep -q "^- \[.\] F3 $em theirs \[owner: @vidul\]" "$d8/TICKETS.md" || die "F212: the named owner's ticket lost its owner: $(grep F3 "$d8/TICKETS.md")"
  grep -q "^- \[.\] F7 $em spare \[owner: @asha\]" "$d8/TICKETS.md" || die "F212: the stage's other ticket was not claimed: $(grep F7 "$d8/TICKETS.md")"
  lease_locked lease_release_ "$(run_tag)" "$t3" || :
  # the dispatch's claim/stamp commits go too (no commit before: the branch and index go back to empty)
  if [ -n "$h212" ]; then git -C "$d8" reset -q --mixed "$h212"
  elif git -C "$d8" rev-parse -q --verify HEAD >/dev/null; then git -C "$d8" update-ref -d HEAD; git -C "$d8" read-tree --empty; fi
  mv "$d8/run.keep" "$RUN"; mv "$d8/tickets.keep" "$d8/TICKETS.md"
  [ "$(git -C "$d8" status --porcelain)" = "$s212" ] || die "F212: the selftest did not put the fixture repo back: $(git -C "$d8" status --porcelain)"
  chain_dispatch "$t2" --driver @cc-a >/dev/null 2>&1 || die "F80: dispatch of my own ticket refused"
  # review: each check below says FAIL and the block dies at its end, so every red line shows
  bad=
  # 1: the claim is the gate - another run claims F1 right after this one looked (a race)
  printf -- '%s\n' '# TICKETS' "- [ ] F1 $em free" "- [ ] F2 $em mine [owner: @asha]" "- [ ] F3 $em theirs [owner: @vidul]" > "$d8/TICKETS.md"
  printf 'case $1 in pick) sh "%s" "$@"; s=$?; [ -e "%s" ] || { : > "%s"; SKILLATOR_ME=@vidul sh "%s" claim F1 >/dev/null 2>&1; }; exit $s ;; esac\nexec sh "%s" "$@"\n' \
    "$_tm" "$d8/raced" "$d8/raced" "$_tm" "$_tm" > "$d8/race.sh"
  RELAY_TICKET_META="$d8/race.sh"
  set +e; out=$( (chain_dispatch "$t1" --driver @cc-a) 2>&1 ); rc=$?; set -e
  RELAY_TICKET_META=$_tm
  if [ "$rc" = 0 ]; then grep -q "^- \[ \] F1 $em free \[owner: @asha\]\$" "$d8/TICKETS.md" || { echo "FAIL: F80 review: dispatched a stage whose ticket another run claimed: $(grep F1 "$d8/TICKETS.md")"; bad=1; }
  else [ "$rc" = 2 ] && printf '%s\n' "$out" | grep -q 'F1 is owned by @vidul' || { echo "FAIL: F80 review: race refusal: rc $rc: $out"; bad=1; }; fi
  # 3: with only another's stage left, FINAL names it - the end summary must
  set_row "$t1" x "" a1 >/dev/null; set_row "$t2" x "" a2 >/dev/null
  out=$(chain_next | head -1)
  case $out in "FINAL"*"stage $t3 F3 @vidul"*) ;; *) echo "FAIL: F80 review: FINAL does not name the skipped stage: $out"; bad=1 ;; esac
  # 2: a token ticket-meta cannot read (HTML5) does not open the owner check
  awk '/^tickets: F3$/ { $0 = "tickets: F3, HTML5" } { print }' "$RUN" > "$RUN.t" && mv "$RUN.t" "$RUN"
  chain_next | grep -qx "IDLE $t3 owned F3 @vidul" || { echo "FAIL: F80 review: an odd ticket token opened the owner check: $(chain_next)"; bad=1; }
  # 2: pick failing with a team.md = ownership unknown, nothing with a ticket starts (fail closed)
  printf 'case $1 in pick) echo "ticket-meta: boom" >&2; exit 1 ;; esac\nexec sh "%s" "$@"\n' "$_tm" > "$d8/broken.sh"
  RELAY_TICKET_META="$d8/broken.sh"
  out=$(chain_next 2>&1)
  printf '%s\n' "$out" | grep -qx "IDLE $t3 owned F3 ?" || { echo "FAIL: F80 review: a failed pick left another's stage dispatchable: $out"; bad=1; }
  RELAY_TICKET_META=$_tm
  [ -z "$bad" ] || die "F80 review checks failed"
  # not on the team: only unassigned tickets run; no team.md: every ticket, as before
  git -C "$d8" config user.email ghost@x.com
  chain_next | grep -qx "IDLE $t3 owned F3 @vidul" || die "F80: not on the team, another's ticket was not skipped"
  rm -f "$d8/.skillator/team.md"
  chain_next | grep -q "owned" && die "F80: no team.md, a ticket was still skipped: $(chain_next)"
  unset RELAY_TICKET_META GIT_CONFIG_GLOBAL
  return 0
}

# R2b / R6 (F48 review round 2), separate processes as the mod runs them: the
# hold's place is one rule - RELAY_DIR; else in git <main>/.skillator, main =
# the common dir's parent, or the toplevel when the git dir lives elsewhere
# (--separate-git-dir); outside git ./.skillator of the cwd. A hold file that
# exists holds whatever its content: empty or blank reads HELD ? -.
wd_r2b_r6() {   # <relay script> <scratch dir>
  _x=$1; _t=$2
  git init -q --separate-git-dir "$_t/sep.git" "$_t/sep" && mkdir -p "$_t/sep/sub" || die "R2b: cannot make a separate-git-dir repo"
  ( cd "$_t/sep/sub" && unset RELAY_DIR && sh "$_x" watchdog hold "disk 0.6 GB free" >/dev/null ) || die "R2b: hold in a separate-git-dir repo failed"
  [ -f "$_t/sep/.skillator/watchdog.hold" ] || die "R2b: a hold in a separate-git-dir repo did not land in <toplevel>/.skillator"
  [ ! -e "$_t/sep/sub/.skillator" ] && [ ! -e "$_t/sep.git/.skillator" ] || die "R2b: a separate-git-dir hold made a stray .skillator"
  case "$(cd "$_t/sep" && unset RELAY_DIR && sh "$_x" watchdog status)" in "HELD "*"Z disk 0.6 GB free") ;;
    *) die "R2b: status from the separate-git-dir repo's root: $(cd "$_t/sep" && sh "$_x" watchdog status)" ;; esac
  [ "$(cd "$_t/sep/sub" && unset RELAY_DIR && sh "$_x" watchdog release)" = "watchdog: released" ] && [ ! -e "$_t/sep/.skillator/watchdog.hold" ] ||
    die "R2b: release in a separate-git-dir repo"
  ( cd "$_t/sep/sub" && RELAY_DIR="$_t/rd" sh "$_x" watchdog hold "mem 0.6 GB free" >/dev/null ) || die "R2b: hold with RELAY_DIR failed"
  [ -f "$_t/rd/watchdog.hold" ] && [ ! -e "$_t/sep/.skillator/watchdog.hold" ] || die "R2b: RELAY_DIR did not take the hold"
  rm -rf "$_t/rd"
  _ng=$(mktemp -d); mkdir -p "$_ng/a"   # the scratch dir is a repo itself
  ( cd "$_ng/a" && unset RELAY_DIR && sh "$_x" watchdog hold "disk 0.5 GB free" >/dev/null ) || die "R2b: hold outside git failed"
  [ -f "$_ng/a/.skillator/watchdog.hold" ] || die "R2b: outside git the hold is not ./.skillator of the cwd"
  [ "$(cd "$_ng/a" && unset RELAY_DIR && sh "$_x" watchdog release)" = "watchdog: released" ] || die "R2b: release outside git"
  rm -rf "$_ng"
  mkdir -p "$_t/sep/.skillator"; : > "$_t/sep/.skillator/watchdog.hold"
  [ "$(cd "$_t/sep/sub" && unset RELAY_DIR && sh "$_x" watchdog status)" = "HELD ? -" ] ||
    die "R6: status of an empty hold file: $(cd "$_t/sep/sub" && sh "$_x" watchdog status)"
  printf ' \t \r\n' > "$_t/sep/.skillator/watchdog.hold"
  [ "$(cd "$_t/sep/sub" && unset RELAY_DIR && sh "$_x" watchdog status)" = "HELD ? -" ] ||
    die "R6: status of a blank hold file: $(cd "$_t/sep/sub" && sh "$_x" watchdog status)"
  printf '2026-01-01T00:00Z\n' > "$_t/sep/.skillator/watchdog.hold"
  [ "$(cd "$_t/sep/sub" && unset RELAY_DIR && sh "$_x" watchdog status)" = "HELD 2026-01-01T00:00Z -" ] || die "R6: status of a hold with no reason"
  rm -rf "$_t/sep" "$_t/sep.git"
}

# F31. The chain's whole value is that its state survives on disk and that
# its one decision - hold or go - is right, so both are pinned here.
chain_selftest() {
  unset RELAY_CHAIN_DRIVER; ME=
  # --- the decision table. Each row is a reading the listener will see.
  for row in \
    'RELEASE 79|src=claude-code 5h=79 7d=10 ctx=95 max=95' \
    'HOLD 80|src=claude-code 5h=80 7d=10 ctx=5 max=80' \
    'RELEASE 10|src=claude-code 5h=- 7d=10 ctx=- max=85' \
    'HOLD 85 7d|src=claude-code 5h=- 7d=85 ctx=- max=85' \
    'UNOBSERVABLE|src=claude-code 5h=- 7d=- ctx=85 max=85' \
    'UNOBSERVABLE|src=codex 5h=- 7d=- ctx=90.0 max=90.0' \
    'HOLD 84|src=claude-code 5h=84% 7d=n/a ctx=- max=84' \
    'HOLD 91 7d|src=codex 5h=n/a 7d=91% ctx=- max=91' \
    'UNOBSERVABLE|src=claude-code 5h=n/a 7d= ctx=99 max=99' \
    'RELEASE 12.0|src=codex 5h=12.0 7d=45.0 ctx=90.0 max=90.0' \
    'RELEASE 10|src=codex 5h=10 7d=90 ctx=- max=90' \
    'HOLD 97 7d|src=codex 5h=10 7d=97 ctx=- max=97' \
    'RELEASE 10|src=codex 5h=10 7d=96.9 ctx=- max=96.9' \
    'UNOBSERVABLE|src=claude-code 5h=- 7d=- ctx=- max=-' \
    'UNOBSERVABLE|src=none 5h=- 7d=- ctx=- max=-' \
    'UNOBSERVABLE|'; do
    want=${row%%|*}; got=$(chain_decide "${row#*|}")
    [ "$got" = "$want" ] || die "chain_decide '${row#*|}': want '$want', got '$got'"
  done
  [ "$(HOLD_PCT=70 chain_decide 'src=codex 5h=75 7d=1 ctx=- max=75')" = "HOLD 75" ] || die "chain_decide: RELAY_CHAIN_HOLD_PCT ignored"
  # Garbage from the level command reads as unobservable, never as 0%.
  [ "$(RELAY_LEVEL_CMD='echo oops; exit 1' level_line)" = "src=none 5h=- 7d=- ctx=- max=-" ] || die "level_line: an error did not read as src=none"
  # F49: `chain decide --level` decides on the line it is given (the ops-board
  # mod's host reading), never on usage-watch's.
  for row in 'HOLD 82|src=host 5h=82 7d=61 ctx=- max=-' 'HOLD 97 7d|src=host 5h=41 7d=97 ctx=- max=-' \
    'UNOBSERVABLE|src=none 5h=- 7d=- ctx=- max=-' 'RELEASE 41|src=host 5h=41 7d=55 ctx=- max=-'; do
    want=${row%%|*}; got=$(RELAY_LEVEL_CMD='echo src=host 5h=99 7d=99 ctx=- max=-' cmd_chain decide --level "${row#*|}")
    [ "$got" = "$want" ] || die "F49: chain decide --level '${row#*|}': want '$want', got '$got'"
  done
  if (cmd_chain decide --level >/dev/null 2>&1); then die "F49: chain decide --level with no line was accepted"; fi
  if (cmd_chain decide --lvl x >/dev/null 2>&1); then die "F49: chain decide took an unknown flag"; fi

  cd_save=$(pwd)
  d4="$d/chain"; mkdir -p "$d4"; git init -q "$d4"
  DIR="$d4/.skillator"; RUN=""
  cmd_init TICKETS.md "chain test" "B2+B3 books" "F2 report" "F3 cli" "verify review bump commit push" >/dev/null
  set -- "$DIR"/run-*.md; RUN=$1
  s1=$(sed -n 's/^| \([0-9]*\) | B2+B3 books |.*/\1/p' "$RUN"); s2=$((s1 + 1)); s3=$((s1 + 2))
  printf 'item B2+B3: fix both in shelf/books.py.\n\n  keep this indent | and this pipe\nlast line\n' > "$d4/p1"
  printf 'item F2: by_author\n' > "$d4/p2"; printf 'item F3: --version\n' > "$d4/p3"

  # plan: a code per stage, never twice, and the row keeps its six cells.
  c1=$(chain_plan "$s1" --prompt-file "$d4/p1" --tickets "B2, B3" --fix build --verify build --files shelf/books.py) || die "chain plan failed"
  c2=$(chain_plan "$s2" --prompt-file "$d4/p2") || die "chain plan 2 failed"
  c3=$(chain_plan "$s3" --prompt-file "$d4/p3") || die "chain plan 3 failed"
  printf '%s\n' "$c1" | grep -qx '[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]' || die "chain plan: '$c1' is not a 4-char code"
  [ "$c1" != "$c2" ] && [ "$c2" != "$c3" ] && [ "$c1" != "$c3" ] || die "chain plan: codes repeat: $c1 $c2 $c3"
  if (chain_plan "$s2" --prompt-file "$d4/p2" >/dev/null 2>&1); then die "chain plan: reissued a code for a planned stage"; fi
  grep -q "^| $s2 | $c2 F2 report |" "$RUN" || die "chain plan: a refused second plan touched the cell"
  if (chain_plan "$s1" >/dev/null 2>&1); then die "chain plan: accepted no prompt"; fi
  grep -q "^| $s1 | $c1 B2+B3 books |   | - | - | - |\$" "$RUN" || die "chain plan: cell not prefixed with the code"
  [ "$(awk -F'|' -v n="$s1" '$2+0==n && /^\|/{print NF}' "$RUN")" = 8 ] || die "chain plan: the row's column count changed"
  grep -q "^### $c1 - stage $s1 - B2+B3 books\$" "$RUN" || die "chain plan: no block header"
  grep -q '^tickets: B2 build/build . B3 build/build$' "$RUN" || die "chain plan: tickets line wrong"
  grep -q '^driver: -     hold: -     mode: workflow$' "$RUN" || die "chain plan: no Chain header"
  [ "$(grep -c '^## Chain$' "$RUN")" = 1 ] || die "chain plan: more than one ## Chain section"
  awk '/^## Chain$/{c=NR} /^## Rulings/{r=NR} END{exit !(c && r && c < r)}' "$RUN" || die "chain plan: ## Chain not before ## Rulings"
  [ "$(block_prompt "$s1")" = "$(cat "$d4/p1")" ] || die "chain plan: the stored prompt is not verbatim"
  [ ! -e "$RUN.lock" ] || die "chain plan: left the lock behind"
  # F33: every F31 check below runs with a `## Decisions` section present -
  # Q1, Q100 and Q999 in states that hold nothing - and passes unchanged.
  printf '%s\n' "### Q1 moot 2026-01-01T00:00Z" "parked: stage $s1 ($c1)" "ticket: B2" "blocks: B2, B3" \
    "files: shelf/books.py" "answer: -" "moot: selftest" "### Q100 replanned 2026-01-01T00:00Z" "parked: planning" \
    "ticket: F2" "blocks: F2" "files: shelf/" "answer: x" "replanned: stage $s2 ($c2)" \
    "### Q999 same-as-Q1 2026-01-01T00:00Z" "ticket: B3" "answer: -" > "$d4/dec"
  put_in_section Decisions "$d4/dec" "asks: end"
  awk '/^## Chain$/{c=NR} /^## Decisions$/{q=NR} /^## Rulings/{r=NR} END{exit !(c && q && r && c < q && q < r)}' "$RUN" || die "selftest: ## Decisions not between ## Chain and ## Rulings"

  # dispatch: never without a driver, a block, or past a hold; prompt copied verbatim.
  export RELAY_LEVEL_CMD='echo src=claude-code 5h=40 7d=10 ctx=5 max=40'
  # F48: a watchdog hold (the ops-board mod's, on a red disk or memory reading)
  # refuses every new dispatch until released; a second hold keeps its since.
  # R2: the hold is the main checkout's (from git, not cwd or DIR) - work from
  # inside the scratch repo, so the real one's .skillator is never touched.
  cd "$d4"
  wdf="$DIR/watchdog.hold"
  [ "$(cmd_watchdog status)" = CLEAR ] || die "F48: watchdog status with no hold: $(cmd_watchdog status)"
  out=$(cmd_watchdog hold "disk 0.8 GB free (below 1 GB)") || die "F48: watchdog hold failed"
  case "$out" in "watchdog: held 20"*"Z disk 0.8 GB free (below 1 GB)") ;; *) die "F48: watchdog hold said: $out" ;; esac
  [ "$(cat "$wdf")" = "${out#watchdog: held }" ] || die "F48: hold file is not '<since> <reason>': $(cat "$wdf")"
  [ "$(cmd_watchdog status)" = "HELD ${out#watchdog: held }" ] || die "F48: watchdog status: $(cmd_watchdog status)"
  printf '%s\n' '2026-01-01T00:00Z disk 0.8 GB free (below 1 GB)' > "$wdf"
  out=$(cmd_watchdog hold "mem 0.5 GB free") || die "F48: second watchdog hold failed"
  [ "$out" = "watchdog: held 2026-01-01T00:00Z mem 0.5 GB free" ] || die "F48: a second hold restarted the clock: $out"
  if (cmd_watchdog hold "" >/dev/null 2>&1); then die "F48: watchdog hold with no reason was accepted"; fi
  if (cmd_watchdog hold "a
b" >/dev/null 2>&1); then die "F48: watchdog hold took a two-line reason"; fi
  LC_ALL=C grep -q "$(printf '\r')" "$wdf" && die "F48: hold file has a CR"
  [ ! -e "$wdf.lock" ] || die "F48: watchdog hold left its lock behind"
  set +e; out=$( (chain_dispatch "$s1" --driver @cc-a) 2>&1 ); rc=$?; set -e
  [ "$rc" = 2 ] && [ "$out" = "REFUSED: watchdog hold (mem 0.5 GB free) - clear the cause, then /ops resume or relay-morpheus watchdog release" ] ||
    die "F48: dispatch while held: want exit 2 and the hold text, got $rc: $out"
  grep -q "^| $s1 | $c1 B2+B3 books |   | - |" "$RUN" && [ ! -e "$RUN.lock" ] || die "F48: a held dispatch touched the row or left the lock"
  [ "$(cmd_watchdog release)" = "watchdog: released" ] && [ ! -e "$wdf" ] || die "F48: watchdog release did not remove the hold"
  [ "$(cmd_watchdog release)" = "watchdog: not held" ] || die "F48: a second release did not say not held"
  [ "$(cmd_watchdog status)" = CLEAR ] || die "F48: status after release: $(cmd_watchdog status)"
  # B45: watchdog off - a hold file left behind never shows as held; status removes it.
  : > "${wdf%.hold}.off"; printf '2026-01-01T00:00Z disk 0.5 GB free\n' > "$wdf"
  [ "$(cmd_watchdog status)" = OFF ] && [ ! -e "$wdf" ] || die "B45: watchdog off left the hold file behind"
  # review 2: watchdog on never resurrects a hold left from before off
  printf '2026-01-01T00:00Z disk 0.5 GB free
' > "$wdf"
  [ "$(cmd_watchdog on)" = 'watchdog: on' ] && [ "$(cmd_watchdog status)" = CLEAR ] && [ ! -e "$wdf" ] || die "review 2: watchdog on kept a stale hold"
  # review 3: watchdog on while already on keeps a hold made while on
  cmd_watchdog hold "deploy freeze" >/dev/null
  [ "$(cmd_watchdog on)" = 'watchdog: on' ] && [ -e "$wdf" ] && case "$(cmd_watchdog status)" in HELD*) true ;; *) false ;; esac || die "review 3: watchdog on dropped a live hold"
  cmd_watchdog release >/dev/null
  if (cmd_watchdog bogus >/dev/null 2>&1); then die "F48: watchdog took an unknown action"; fi
  # R2: one hold file per clone - <main checkout>/.skillator/watchdog.hold
  # whatever the cwd. Held from a subdir, it shows from the root and the
  # subdir, a release from the subdir clears it, and no <subdir>/.skillator
  # appears; status and release never create a folder.
  wme="$HERE/${0##*/}"; wr="$d/wdrepo"; mkdir -p "$wr/sub/deep"; git init -q "$wr"
  ( cd "$wr/sub/deep" && unset RELAY_DIR && sh "$wme" watchdog hold "disk 0.7 GB free" >/dev/null ) || die "R2: watchdog hold from a subdir failed"
  [ -f "$wr/.skillator/watchdog.hold" ] || die "R2: a hold from a subdir did not land in the main checkout's .skillator"
  out=$(cd "$wr" && sh "$wme" watchdog status)
  case "$out" in "HELD "*"Z disk 0.7 GB free") ;; *) die "R2: status from the repo root after a subdir hold: $out" ;; esac
  [ "$(cd "$wr/sub/deep" && sh "$wme" watchdog status)" = "$out" ] || die "R2: status from the subdir differs from the root's"
  [ "$(cd "$wr/sub/deep" && sh "$wme" watchdog release)" = "watchdog: released" ] || die "R2: release from the subdir did not release"
  [ ! -e "$wr/.skillator/watchdog.hold" ] || die "R2: release from the subdir left the main checkout's hold"
  [ "$(cd "$wr" && sh "$wme" watchdog status)" = CLEAR ] || die "R2: status from the root after a subdir release"
  [ ! -e "$wr/sub/deep/.skillator" ] && [ ! -e "$wr/sub/.skillator" ] || die "R2: a stray <subdir>/.skillator was created"
  rm -rf "$wr/.skillator"
  ( cd "$wr/sub" && sh "$wme" watchdog status && sh "$wme" watchdog release ) >/dev/null || die "R2: status/release with no .skillator failed"
  [ ! -e "$wr/.skillator" ] && [ ! -e "$wr/sub/.skillator" ] || die "R2: watchdog status/release created a folder"
  wd_r2b_r6 "$wme" "$d"
  # R6: a hold file that exists holds, whatever its content - an empty one
  # refuses a dispatch with reason -, and a hold over it starts a fresh since.
  : > "$wdf"
  [ "$(cmd_watchdog status)" = "HELD ? -" ] || die "R6: status of an empty hold file: $(cmd_watchdog status)"
  set +e; out=$( (chain_dispatch "$s1" --driver @cc-a) 2>&1 ); rc=$?; set -e
  [ "$rc" = 2 ] && [ "$out" = "REFUSED: watchdog hold (-) - clear the cause, then /ops resume or relay-morpheus watchdog release" ] ||
    die "R6: dispatch with an empty hold file: want exit 2 and the hold text, got $rc: $out"
  out=$(cmd_watchdog hold "disk 0.4 GB free") || die "R6: hold over an empty hold file failed"
  case "$out" in "watchdog: held 20"*"Z disk 0.4 GB free") ;; *) die "R6: hold over an empty file kept a '?' since: $out" ;; esac
  [ "$(cmd_watchdog release)" = "watchdog: released" ] && [ ! -e "$wdf" ] || die "R6: release after an empty-file hold"
  cd "$cd_save"
  if (chain_dispatch "$s1" >/dev/null 2>&1); then die "chain dispatch: ran with no driver named"; fi
  revision=$(ledger_sha256 "$RUN") || die "cannot hash selftest run ledger"
  set +e
  stale=$( (chain_dispatch "$s1" --driver @cc-a --expected-ledger-sha256 "$(printf '%064d' 0)") 2>&1 ); rc=$?
  set -e
  [ "$rc" = 2 ] && [ "$stale" = "REFUSED: saved run ledger changed since preview; review the current ledger before dispatch" ] || die "stale ledger dispatch: $rc: $stale"
  [ "$(ledger_sha256 "$RUN")" = "$revision" ] || die "stale ledger dispatch changed the run"
  out=$(chain_dispatch "$s1" --driver @cc-a --owner build:opus --expected-ledger-sha256 "${revision%% *}") || die "chain dispatch failed"
  [ "$(printf '%s\n' "$out" | head -1)" = "$c1" ] || die "chain dispatch: did not print the code first"
  [ "$(printf '%s\n' "$out" | sed 1d)" = "$(cat "$d4/p1")" ] || die "chain dispatch: printed prompt not verbatim"
  inflight=$(awk -v n="$s1" 'index($0, "### stage " n " - ") == 1 { on=1; next } on && /^## / { exit } on && /^prompt: \|$/ { p=1; next } on && p { sub(/^  /, ""); b[++k]=$0 } END { while (k && b[k]=="") k--; for (i=1;i<=k;i++) print b[i] }' "$RUN")
  [ "$inflight" = "$(cat "$d4/p1")" ] || die "chain dispatch: In-flight prompt is not the planned prompt verbatim"
  grep -q "^| $s1 | $c1 B2+B3 books | ~ | build:opus |" "$RUN" || die "chain dispatch: row not in flight"
  grep -q '^driver: @cc-a 20[0-9-]*T[0-9:]*Z     hold: -     mode: workflow$' "$RUN" || die "chain dispatch: driver not stamped"
  cmd_heartbeat "$s1"; cmd_orphans 0 | grep -q "stage $s1 ($c1 B2+B3 books)" || die "orphans: lost the coded row"
  set +e
  (chain_dispatch "$s1" --driver @cc-a >/dev/null 2>&1); [ $? = 2 ] || die "chain dispatch: redispatched a stage in flight"
  (chain_dispatch "$s2" --driver @cc-b >/dev/null 2>&1); [ $? = 2 ] || die "chain dispatch: a second fresh driver was let in"
  set -e
  cmd_stage "$s1" x build:opus abc1234
  out=$(chain_dispatch "$s2" --driver @cc-b --take) || die "chain dispatch --take failed"
  grep -q "$c2: driver taken over from @cc-a" "$RUN" || die "chain dispatch --take: no ruling"
  cmd_stage "$s2" '!' build:opus
  set +e
  (chain_dispatch "$s1" --driver @cc-b >/dev/null 2>&1); [ $? = 2 ] || die "chain dispatch: redispatched a landed stage"
  set -e

  # F31 review: the driver's own activity keeps its stamp fresh. Age it past
  # stale; a heartbeat brings it back, and a second driver is refused again.
  age_drv() { sed 's/^driver: \(@[^ ]*\) [^ ]* /driver: \1 2026-01-01T00:00Z /' "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"; }
  drv_fresh() { ! grep -q '^driver: @[^ ]* 2026-01-01T00:00Z ' "$RUN" && grep -q '^driver: @' "$RUN"; }
  age_drv; drv_fresh && die "selftest: age_drv did not age the stamp"
  cmd_heartbeat "$s1"; drv_fresh && die "chain: a heartbeat with no driver tag refreshed the driver stamp"
  cmd_heartbeat "$s1" --driver @cc-b; drv_fresh || die "chain: a heartbeat did not refresh the driver stamp"
  set +e
  (chain_dispatch "$s2" --driver @cc-z >/dev/null 2>&1); [ $? = 2 ] || die "chain dispatch: a second driver got in past a heartbeat-fresh driver"
  set -e
  age_drv

  # hold: idempotent, keeps its since, names the stage `chain next` would
  # dispatch - $s3, not the failed $s2 row a first-open-row pick named; locked.
  h1=$(chain_hold 84 --driver @cc-b) || die "chain hold failed"
  drv_fresh || die "chain hold: did not refresh the driver stamp"
  [ "$h1" = "hold: ${h1#hold: }" ] && case "$h1" in *" 84% 5h next=$s3") ;; *) die "chain hold: next is not chain next's NEXT ($s3): $h1" ;; esac
  sed "s/hold: [^ ]* /hold: 2026-01-01T00:00Z /" "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"
  h2=$(chain_hold 86) || die "chain hold (again) failed"
  [ "$h2" = "hold: 2026-01-01T00:00Z 86% 5h next=$s3" ] || die "chain hold: a second hold restarted the clock or lost next: $h2"
  [ ! -e "$RUN.lock" ] || die "chain hold: left the lock behind"
  set +e
  (chain_dispatch "$s2" --driver @cc-b >/dev/null 2>&1); [ $? = 2 ] || die "chain dispatch: started a stage while held"

  # wait: wall-clock, measured from the hold's own since.
  out=$(chain_wait --interval 1 --for 5); rc=$?
  [ "$rc" = 0 ] && [ "$out" = "RELEASE 40" ] || die "chain wait: want RELEASE 40 / 0, got '$out' / $rc"
  out=$(RELAY_LEVEL_CMD='echo src=claude-code 5h=84 7d=10 ctx=5 max=84' chain_wait --interval 1 --max 19800); rc=$?
  [ "$rc" = 3 ] || die "chain wait: a hold since 2026-01-01 is past --max, want STUCK/3, got '$out' / $rc"
  case "$out" in "STUCK 84 "*) ;; *) die "chain wait: STUCK line wrong: $out" ;; esac
  out=$(RELAY_LEVEL_CMD='echo src=none 5h=- 7d=- ctx=- max=-' chain_wait --interval 1); rc=$?
  [ "$rc" = 4 ] && [ "$out" = UNOBSERVABLE ] || die "chain wait: want UNOBSERVABLE/4, got '$out' / $rc"
  # F31 review 3: a 7-day hold - and a 7-day-only reading is one - is the
  # 7-day stop. That window refills in days: the listener stops (exit 2) instead
  # of polling 5.5h into STUCK.
  out=$(RELAY_LEVEL_CMD='echo src=claude-code 5h=- 7d=85 ctx=- max=85' chain_wait --interval 1); rc=$?
  [ "$rc" = 2 ] && [ "$out" = "STOP 85 7d" ] || die "chain wait: a 7-day-only 85% wants STOP 85 7d / 2, got '$out' / $rc"
  out=$(RELAY_LEVEL_CMD='echo src=codex 5h=10 7d=97 ctx=- max=97' chain_wait --interval 1); rc=$?
  [ "$rc" = 2 ] && [ "$out" = "STOP 97 7d" ] || die "chain wait: 7d 97% wants STOP 97 7d / 2, got '$out' / $rc"
  set -e
  sed "s/hold: 2026-01-01T00:00Z /hold: $(now) /" "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"
  age_drv
  set +e
  out=$(RELAY_LEVEL_CMD='echo src=claude-code 5h=84 7d=10 ctx=5 max=84' chain_wait --interval 1 --for 1 --driver @cc-b); rc=$?
  drv_fresh || die "chain wait: a poll did not refresh the driver stamp"
  [ "$rc" = 5 ] || die "chain wait: --for spent, want WAITING/5, got '$out' / $rc"
  case "$out" in "WAITING 84 "*) ;; *) die "chain wait: WAITING line wrong: $out" ;; esac
  echo 0 > "$d4/polls"
  out=$(RELAY_LEVEL_CMD="n=\$(cat '$d4/polls'); echo \$((n+1)) > '$d4/polls'; if [ \$n -ge 1 ]; then echo src=claude-code 5h=60 7d=10 ctx=5 max=60; else echo src=claude-code 5h=84 7d=10 ctx=5 max=84; fi" chain_wait --interval 1 --for 180); rc=$?
  [ "$rc" = 0 ] && [ "$out" = "RELEASE 60" ] && [ "$(cat "$d4/polls")" = 2 ] || die "chain wait: did not release on the poll after usage fell: '$out' / $rc"

  # release: the reading decides; an override is a ruling; 7d needs --confirmed.
  (RELAY_LEVEL_CMD='echo src=claude-code 5h=83 7d=10 ctx=5 max=83' chain_release >/dev/null 2>&1); [ $? = 2 ] || die "chain release: released at 83%"
  (RELAY_LEVEL_CMD='echo src=claude-code 5h=10 7d=97 ctx=5 max=97' chain_release --override >/dev/null 2>&1); [ $? = 2 ] || die "chain release --override: passed the 7-day stop without --confirmed"
  set -e
  grep -q '^driver: .*     hold: 20' "$RUN" || die "chain release: a refused release cleared the hold"
  out=$(RELAY_LEVEL_CMD='echo src=claude-code 5h=10 7d=97 ctx=5 max=97' chain_release --override --confirmed) || die "chain release --override --confirmed failed"
  grep -q "$c3: override: user confirmed past 7d 97% (97%)" "$RUN" || die "chain release: no ruling for the 7-day override"
  grep -q '^driver: @cc-b [^ ]*     hold: -     mode: workflow$' "$RUN" || die "chain release: hold not cleared"
  [ "$(chain_release)" = "not held" ] || die "chain release: not idempotent"
  chain_hold 83 >/dev/null
  age_drv
  out=$(RELAY_LEVEL_CMD='echo src=claude-code 5h=83 7d=10 ctx=5 max=83' chain_release --override --driver @cc-b) || die "chain release --override failed"
  grep -q "$c3: override: user asked at 83%" "$RUN" || die "chain release --override: no ruling"
  drv_fresh || die "chain release: did not refresh the driver stamp"
  # F31 review 2: another session's hold, wait, release and heartbeat leave a
  # dead driver's stamp as it was, so the resumer can take the chain over.
  age_drv
  RELAY_CHAIN_DRIVER=@cc-r chain_hold 83 >/dev/null; drv_fresh && die "chain hold: refreshed another session's driver stamp"
  set +e
  (RELAY_LEVEL_CMD='echo src=claude-code 5h=83 7d=10 ctx=5 max=83' chain_wait --interval 1 --for 1 --driver @cc-r >/dev/null)
  set -e
  drv_fresh && die "chain wait: refreshed another session's driver stamp"
  cmd_heartbeat "$s1" --driver @cc-r; drv_fresh && die "heartbeat: refreshed another session's driver stamp"
  RELAY_LEVEL_CMD='echo src=claude-code 5h=10 7d=10 ctx=5 max=10' chain_release --driver @cc-r >/dev/null
  drv_fresh && die "chain release: refreshed another session's driver stamp"
  grep -q '^driver: @cc-b 2026-01-01T00:00Z     hold: -     mode: workflow$' "$RUN" || die "chain release by another session: header wrong"
  # F31 review: dispatch reads usage itself. 5h at the hold -> refused unless
  # --override (a ruling); unobservable -> dispatches, with a note.
  set +e
  (RELAY_LEVEL_CMD='echo src=claude-code 5h=85 7d=10 ctx=5 max=85' chain_dispatch "$s2" --driver @cc-b >/dev/null 2>&1); [ $? = 2 ] || die "chain dispatch: started at a 5-hour 85% with no --override"
  (RELAY_LEVEL_CMD='echo src=claude-code 5h=- 7d=85 ctx=- max=85' chain_dispatch "$s2" --driver @cc-b --override >/dev/null 2>"$d4/err"); rc=$?
  [ "$rc" = 2 ] && grep -q '^REFUSED: 7-day window at 85%' "$d4/err" || die "chain dispatch: a 7-day-only 85% was not the 7-day stop (needs --confirmed): $rc $(cat "$d4/err")"
  (RELAY_LEVEL_CMD='echo src=claude-code 5h=- 7d=- ctx=85 max=85' chain_dispatch "$s2" --driver @cc-b >/dev/null 2>"$d4/err") || die "chain dispatch: refused an unobservable reading"
  set -e
  grep -q '^note: usage unobservable' "$d4/err" || die "chain dispatch: no note for an unobservable reading"
  grep -q "^| $s2 | $c2 F2 report | ~ |" "$RUN" || die "chain dispatch: unobservable dispatch did not claim the row"
  cmd_stage "$s2" '!' build:opus
  out=$(RELAY_LEVEL_CMD='echo src=claude-code 5h=85 7d=10 ctx=5 max=85' chain_dispatch "$s2" --driver @cc-b --override) || die "chain dispatch --override failed"
  grep -q "$c2: override: user asked at 85%" "$RUN" || die "chain dispatch --override: no ruling"
  cmd_stage "$s2" '!' build:opus
  set +e
  (RELAY_LEVEL_CMD='echo src=claude-code 5h=10 7d=98 ctx=5 max=98' chain_dispatch "$s2" --driver @cc-b >/dev/null 2>&1); [ $? = 2 ] || die "chain dispatch: started past the 7-day stop without --confirmed"
  set -e
  # F31 review 3: a redispatch of a failed stage replaces its In-flight block -
  # one block per stage, the new one, not the old block with its dead run id.
  sed "/^### stage $s2 - /,/^#/ s/^run: .*/run: dead-run-1/" "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"
  grep -q '^run: dead-run-1$' "$RUN" || die "selftest: did not mark the old In-flight block"
  RELAY_LEVEL_CMD='echo src=claude-code 5h=10 7d=98 ctx=5 max=98' chain_dispatch "$s2" --driver @cc-b --confirmed >/dev/null || die "chain dispatch --confirmed failed"
  [ "$(grep -c "^### stage $s2 - " "$RUN")" = 1 ] || die "chain dispatch: redispatching a failed stage left $(grep -c "^### stage $s2 - " "$RUN") In-flight blocks for it"
  ! grep -q '^run: dead-run-1$' "$RUN" || die "chain dispatch: redispatching a failed stage kept the old In-flight block"
  # A153: stage $s1 landed, so its block went then; the redispatch must not bring it back.
  [ "$(grep -c "^### stage $s1 - " "$RUN")" = 0 ] || die "chain dispatch: landed stage $s1 still has an In-flight block"
  awk '/^## In flight$/{f=NR} /^## Rulings/{r=NR} END{exit !(f && r && f < r)}' "$RUN" || die "chain dispatch: the In-flight section lost its place"
  grep -q "$c2: override: user confirmed past 7d 97% (98%)" "$RUN" || die "chain dispatch --confirmed: no ruling"
  chain_status | grep -q "^### $c3 - stage $s3 - F3 cli\$" || die "chain status: did not print the chain"
  [ ! -e "$RUN.lock" ] || die "chain: left the lock behind"

  # F31 review: the checks and the claim are one lock hold. Two processes
  # dispatching one stage at once -> exactly one 0 and one 2, one block.
  me="$HERE/${0##*/}"   # this file, or the mutant copy a mutation check runs
  # F37 refuses a stage beside in-flight stages it may share files with; this
  # race is about the claim, so stages 1-2 read as landed while it runs.
  r12=$(grep -E "^\| ($s1|$s2) \|" "$RUN")
  sed -E "s/^(\| ($s1|$s2) \|[^|]*\|) ~ \|/\1 x |/" "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"
  set +e
  RELAY_RUN="$RUN" sh "$me" chain dispatch "$s3" --driver @cc-b >/dev/null 2>&1 & p1=$!
  RELAY_RUN="$RUN" sh "$me" chain dispatch "$s3" --driver @cc-b >/dev/null 2>&1 & p2=$!
  wait $p1; r1=$?; wait $p2; r2=$?
  set -e
  { [ "$r1" = 0 ] && [ "$r2" = 2 ]; } || { [ "$r1" = 2 ] && [ "$r2" = 0 ]; } || die "chain dispatch: two parallel dispatches of one stage exited $r1 and $r2, not 0 and 2"
  printf '%s\n' "$r12" > "$RUN.r12"
  awk -v f="$RUN.r12" 'BEGIN{while ((getline l < f) > 0) { split(l, c, "|"); k = c[2] + 0; keep[k] = l }} /^\| *[0-9]+ *\|/ { split($0, c, "|"); k = c[2] + 0; if (k in keep) { print keep[k]; next } } { print }' "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"; rm -f "$RUN.r12"
  [ "$(grep -c "^### stage $s3 - " "$RUN")" = 1 ] || die "chain dispatch: two parallel dispatches wrote two In-flight blocks"
  # Same for plan: two processes planning one stage -> one code in the cell.
  s5=$(cmd_add "F9 race") || die "add failed"
  set +e
  RELAY_RUN="$RUN" sh "$me" chain plan "$s5" --prompt-file "$d4/p3" >/dev/null 2>&1 & p1=$!
  RELAY_RUN="$RUN" sh "$me" chain plan "$s5" --prompt-file "$d4/p3" >/dev/null 2>&1 & p2=$!
  wait $p1; r1=$?; wait $p2; r2=$?
  set -e
  { [ "$r1" = 0 ] && [ "$r2" != 0 ]; } || { [ "$r1" != 0 ] && [ "$r2" = 0 ]; } || die "chain plan: two parallel plans of one stage exited $r1 and $r2"
  grep -q "^| $s5 | [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9] F9 race |" "$RUN" || die "chain plan: two parallel plans put two codes in the cell"
  [ "$(grep -c " - stage $s5 - " "$RUN")" = 1 ] || die "chain plan: two parallel plans wrote two blocks"
  [ ! -e "$RUN.lock" ] || die "chain: parallel calls left the lock behind"
  # A115: the lock is one exclusively-created file holding `<pid> sh <tag>`.
  # (nopid) a holder that died between the create and the write leaves an
  # empty file, broken once older than LOCK_STALE_S. (late) one that wrote its
  # pid and died: a waiter that came first sees the pid appear and breaks the
  # lock once the file is that old. The pid is an impossible one - an OS reuses
  # a just-exited process's pid. (olddir) a pre-A115 lock dir, on the same clock.
  # A298: a waiter spins when it outlives 25 s and then three plain adds on a copy
  # nobody locks - the same work under the same load, so a slow computer is not a spin.
  lock_spins() {   # <pid>: 0 when it still waits then
    k=0; while kill -0 "$1" 2>/dev/null && [ "$k" -lt 25 ]; do sleep 1; k=$((k+1)); done
    for k in 1 2 3; do
      kill -0 "$1" 2>/dev/null || return 1
      RELAY_RUN="$d/plain/run.md" sh "$me" add "A298 plain" >/dev/null 2>&1 || die "lock: a plain add with no lock failed"
    done
    kill -0 "$1" 2>/dev/null
  }
  git init -q "$d/plain"; cp "$RUN" "$d/plain/run.md"
  lock_id
  for c in nopid late olddir; do
    case $c in
      nopid) : > "$RUN.lock"; touch -t 202001010000 "$RUN.lock" ;;
      late) : > "$RUN.lock" ;;
      olddir) mkdir "$RUN.lock"; echo 99999999 > "$RUN.lock/pid"; touch -t 202001010000 "$RUN.lock/pid" "$RUN.lock" ;;
    esac
    RELAY_RUN="$RUN" sh "$me" add "A115 $c" >/dev/null 2>&1 & p1=$!
    if [ "$c" = late ]; then sleep 1; echo "99999999 ${LOCK_ME#* }" > "$RUN.lock"; fi
    if lock_spins "$p1"; then kill "$p1"; rm -rf "$RUN.lock"; die "lock ($c): a waiter still spins on a dead holder's lock after 25s and three plain adds"; fi
    set +e; wait "$p1"; r1=$?; set -e
    [ "$r1" = 0 ] || { rm -rf "$RUN.lock"; die "lock ($c): a waiter on a dead holder's lock exited $r1"; }
    grep -q "| A115 $c |" "$RUN" || die "lock ($c): the waiter's add did not land"
    [ ! -e "$RUN.lock" ] || die "lock ($c): left the lock behind"
  done
  # A live holder is never broken under LOCK_DEAD_S, however stale by the 10s
  # rule: one of this port (kill -0 sees it) or of the other (whose pid kill -0
  # cannot see). The dir lock found no pid file in a file lock and broke both
  # at once; A115's 30s force path broke them too (A124).
  lock_id
  touch_ago() {   # <seconds> <file>: set its mtime that far back
    _ta=$(( $(date +%s) - $1 ))
    touch -d "@$_ta" "$2" 2>/dev/null || touch -t "$(date -r "$_ta" +%Y%m%d%H%M.%S)" "$2"
  }
  # A290: a long wait names the lock and its holder
  echo "$LOCK_ME" > "$RUN.w.lock"; ( lock "$RUN.w.lock"; unlock ) 2>"$RUN.w.err" & p1=$!
  r1=0; until grep -q "waiting for the lock .*held by '$LOCK_ME'" "$RUN.w.err" || [ "$r1" -ge 60 ]; do r1=$((r1+1)); sleep 1; done
  rm -f "$RUN.w.lock"; wait "$p1" || :; [ "$r1" -lt 60 ] || die "A290: a long wait for a lock says nothing"
  rm -f "$RUN.w.err"
  for c in "$LOCK_ME" "1 ps1"; do
    # A305: the judge itself, on each side of the limit - a waiter's start is too early to show a short one
    for f in "$RUN.lock 40 90" "$RUN.TICKETS.md.lock 240 330"; do
      _q=${f##* }; f=${f% *}; _p=${f##* }; f=${f% *}
      echo "$c" > "$f"; touch_ago "$_p" "$f"; r1=0; lock_dead "$f" "$c" || r1=$?
      touch_ago "$_q" "$f"; r2=0; lock_dead "$f" "$c" || r2=$?; rm -f "$f"
      [ "$r1" != 0 ] || die "lock: a live holder is judged dead after $_p s ($c, $f)"
      [ "$r2" = 0 ] || die "lock: a holder of $_q s is never judged dead ($c, $f)"
    done
    echo "$c" > "$RUN.lock"; touch_ago 30 "$RUN.lock"
    RELAY_RUN="$RUN" sh "$me" add "A115 live ${c#* }" >/dev/null 2>&1 & p1=$!
    sleep 2
    if [ "$(cat "$RUN.lock" 2>/dev/null)" != "$c" ] || ! kill -0 "$p1" 2>/dev/null; then
      kill "$p1" 2>/dev/null; rm -rf "$RUN.lock"; die "lock: a waiter broke a live holder's lock ($c)"
    fi
    rm -f "$RUN.lock"
    set +e; wait "$p1"; r1=$?; set -e
    [ "$r1" = 0 ] && grep -q "| A115 live ${c#* } |" "$RUN" || die "lock: a waiter on a released lock exited $r1 or lost its row ($c)"
  done
  # A124: (crashed) a dead ps1 holder's lock and a dead ps1 breaker's `.break`,
  # both past LOCK_DEAD_S - the A115 code spun on them forever (75s repro).
  # (foreign) any holder past LOCK_DEAD_S is broken, whatever port it names.
  for c in crashed foreign; do
    echo "99999999 ps1" > "$RUN.lock"; touch -t 202001010000 "$RUN.lock"
    [ "$c" = foreign ] || { echo "88888888 ps1" > "$RUN.lock.break"; touch -t 202001010000 "$RUN.lock.break"; }
    RELAY_RUN="$RUN" sh "$me" add "A124 $c" >/dev/null 2>&1 & p1=$!
    if lock_spins "$p1"; then kill "$p1"; rm -f "$RUN".lock*; die "lock ($c): a waiter still spins after 25s and three plain adds"; fi
    set +e; wait "$p1"; r1=$?; set -e
    [ "$r1" = 0 ] && grep -q "| A124 $c |" "$RUN" || die "lock ($c): the waiter exited $r1 or lost its row"
    for x in "$RUN".lock*; do [ ! -e "$x" ] || die "lock ($c): left $x behind"; done
  done
  # The race: a dead holder's stale lock and six callers at once. Exactly one
  # breaks it and every add lands - a lost row means two held it at once.
  echo "99999999 sh" > "$RUN.lock"; touch -t 202001010000 "$RUN.lock"
  pids=; for w in 1 2 3 4 5 6; do RELAY_RUN="$RUN" sh "$me" add "A115 race $w" >/dev/null 2>&1 & pids="$pids $!"; done
  bad=0; set +e; for p in $pids; do wait "$p" || bad=$((bad+1)); done; set -e
  n=$(grep -c '| A115 race [1-6] |' "$RUN" || :)
  [ "$bad" = 0 ] && [ "$n" = 6 ] || die "lock race: $bad of 6 callers failed, $n of 6 rows landed"
  for x in "$RUN".lock*; do [ ! -e "$x" ] || die "lock race: left $x behind"; done
  # F35: two runs from one clone, each in its own worktree on its own branch;
  # neither run's commit shows in the other, main's index and HEAD untouched;
  # a run started from inside a run worktree still lands in the main ledger;
  # resume recreates a deleted worktree from its branch.
  d5=$(mktemp -d); g5() { git -c user.name=t -c user.email=t@t "$@"; }
  git init -q "$d5/m"; g5 -C "$d5/m" commit -q --allow-empty -m base
  base=$(git -C "$d5/m" rev-parse HEAD)
  printf 'the plan\n' > "$d5/m/plan.md"
  ( cd "$d5/m" && RELAY_WORKTREE=on sh "$me" init plan.md alpha s1 >/dev/null 2>&1 && RELAY_WORKTREE=on sh "$me" init p.md beta s1 >/dev/null 2>&1 ) \
    || die "F35: init with a worktree failed"
  fa=$(ls "$d5"/m/.skillator/run-*-alpha.md) && fb=$(ls "$d5"/m/.skillator/run-*-beta.md) || die "F35: run files not in the main ledger"
  wa=$(sed -n 's/^worktree: //p' "$fa"); wb=$(sed -n 's/^worktree: //p' "$fb")
  ba=$(sed -n 's/^branch: //p' "$fa"); bb=$(sed -n 's/^branch: //p' "$fb")
  [ -d "$wa" ] && [ -d "$wb" ] && [ "$wa" != "$wb" ] || die "F35: no separate worktrees ($wa, $wb)"
  case "$wa" in */m/.skillator/worktrees/RUN-[0-9][0-9][0-9][0-9]-alpha) ;; *) die "A126: the run worktree is not under the repo's .skillator/worktrees: $wa" ;; esac
  ! on_windows || [ "$(git -C "$wa" config core.longpaths)" = true ] || die "A129: the run worktree has no core.longpaths on Windows"
  [ -z "$(git -C "$d5/m" status --porcelain --ignored=no -- .skillator/worktrees)" ] || die "A126: the worktrees show up in the main checkout's status"
  [ "$(cat "$wa/plan.md" 2>/dev/null)" = "the plan" ] || die "F35: the uncommitted plan was not copied into the run worktree"
  case "$ba $bb" in "run/RUN-"[0-9][0-9][0-9][0-9]"-alpha run/RUN-"[0-9][0-9][0-9][0-9]"-beta") ;; *) die "F35/F44: branches not run/RUN-00nn-<slug>: $ba $bb" ;; esac
  echo a > "$wa/a.txt"; g5 -C "$wa" add a.txt; g5 -C "$wa" commit -q -m "stage alpha"
  echo b > "$wb/b.txt"; g5 -C "$wb" add b.txt; g5 -C "$wb" commit -q -m "stage beta"
  [ "$(git -C "$d5/m" diff --name-only "$base" "$ba")" = a.txt ] || die "F35: alpha's branch carries more than its own commit"
  [ "$(git -C "$d5/m" diff --name-only "$base" "$bb")" = b.txt ] || die "F35: beta's branch carries more than its own commit"
  [ "$(git -C "$d5/m" rev-parse HEAD)" = "$base" ] && [ -z "$(git -C "$d5/m" status --porcelain -- . ':!.skillator' ':!plan.md')" ] || die "F35: main's HEAD or index moved"
  ( cd "$wa" && RELAY_WORKTREE=on sh "$me" init p.md gamma s1 >/dev/null 2>&1 ) || die "F35: init from a run worktree failed"
  fg=$(ls "$d5"/m/.skillator/run-*-gamma.md 2>/dev/null) || die "F35: a run started in a worktree did not land in the main ledger"
  git -C "$d5/m" merge-base --is-ancestor "$ba" "$(hdr_field "$fg" branch)" || die "F35: a run started in alpha's worktree did not branch from alpha"
  [ ! -d "$wa/.skillator" ] || ! ls "$wa"/.skillator/run-*-gamma.md >/dev/null 2>&1 || die "F35: the run file was written on the run branch"
  ( cd "$d5/m" && sh "$me" list ) | grep -q "worktree: $wa" || die "F35: list does not show the worktree"
  rm -rf "$wa"
  ( cd "$d5/m" && sh "$me" resume "$(id_of "$fa")" --read-only 2>/dev/null ) | grep -q "Stages work and commit in: $wa  (branch $ba) - MISSING" || die "F85: resume --read-only does not say the worktree is missing"
  [ ! -d "$wa" ] || die "F85: resume --read-only recreated the worktree"
  ( cd "$d5/m" && sh "$me" resume "$(id_of "$fa")" 2>/dev/null ) | grep -q "Stages work and commit in: $wa" || die "F35: resume does not name the worktree"
  [ -f "$wa/a.txt" ] || die "F35: resume did not recreate the worktree from its branch"
  ( cd "$d5/m" && RELAY_WORKTREE=on sh "$me" init --here p.md delta s1 >/dev/null 2>&1 ) || die "F35: init --here failed"
  ! grep -q '^worktree:' "$(ls "$d5"/m/.skillator/run-*-delta.md)" || die "F35: --here made a worktree"
  # F36: two runs plan one file. The first dispatch leases it; the second run
  # is refused (LEASED, exit 2) and idles in chain next until the first lands;
  # then it dispatches. A stale lease is taken with a ruling. The board helper
  # flips a ticket in the main checkout's TICKETS.md.
  d6="$d/lease"; mkdir -p "$d6"; git init -q "$d6"
  sv6_run=$RUN; sv6_dir=$DIR; DIR="$d6/.skillator"
  RUN=""; cmd_init T.md "lease a" "A one" "A two" >/dev/null; ra=$(ls "$DIR"/run-*-lease-a.md)
  RUN=""; cmd_init T.md "lease b" "B one" >/dev/null; rb=$(ls "$DIR"/run-*-lease-b.md)
  printf 'x\n' > "$d6/p"
  RUN=$ra; sa=$(sed -n 's/^| \([0-9]*\) | A one |.*/\1/p' "$RUN"); sa2=$(sed -n 's/^| \([0-9]*\) | A two |.*/\1/p' "$RUN")
  chain_plan "$sa" --prompt-file "$d6/p" --files src/x.py >/dev/null || die "F36: plan A"
  chain_plan "$sa2" --prompt-file "$d6/p" --files "src/x.py/" >/dev/null || die "F36: plan A2"
  RUN=$rb; sb=$(sed -n 's/^| \([0-9]*\) | B one |.*/\1/p' "$RUN")
  chain_plan "$sb" --prompt-file "$d6/p" --files "./src" >/dev/null || die "F36: plan B"
  lv='echo "src=codex 5h=10 7d=10 ctx=- max=10"'
  # F44: a pre-F44 run's row (RUN-7, unpadded) is left as written for an older
  # relay-morpheus sharing the registry, and A's own row in the unpadded
  # spelling is A's - a redispatch replaces it rather than being refused.
  reg="$(git -C "$d6" rev-parse --path-format=absolute --git-common-dir)/skillator/leases"
  mkdir -p "${reg%/leases}"
  printf 'old/y.py\tRUN-7\t70\t@o\t%s\nsrc/x.py\tRUN-%s\t%s\t@a\t%s\n' "$(now)" "$(run_num "$(id_of "$ra")")" "$sa" "$(now)" > "$reg"
  [ "$(RUN=$d6/run-7-old.md; run_tag)" = RUN-7 ] && [ "$(RUN=$ra; run_tag)" = "RUN-$(id_of "$ra")" ] || die "F44: run_tag does not spell the id as the run file does"
  RUN=$ra; ( RELAY_LEVEL_CMD=$lv chain_dispatch "$sa" --driver @a >/dev/null ) || die "F36: dispatch A failed"
  grep -q "^old/y.py${TAB}RUN-7${TAB}70${TAB}" "$reg" || die "F44: a pre-F44 run's lease row was rewritten: $(cat "$reg")"
  [ "$(grep -c "^src/x.py${TAB}" "$reg")" = 1 ] || die "F44: A's unpadded row was not replaced by its redispatch: $(cat "$reg")"
  grep -q "^src/x.py${TAB}RUN-$(id_of "$ra")${TAB}$sa${TAB}@a${TAB}" "$reg" || die "F36: dispatch did not lease src/x.py: $(cat "$reg")"
  RUN=$rb; set +e; msg=$( ( RELAY_LEVEL_CMD=$lv chain_dispatch "$sb" --driver @b ) 2>&1 >/dev/null ); rc=$?; set -e
  [ "$rc" = 2 ] && printf '%s' "$msg" | grep -q "LEASED src/x.py RUN-$(id_of "$ra") stage $sa" || die "F36: B dispatched over A's live lease (rc $rc): $msg"
  [ "$(row_cell "$sb" 4)" = "" ] || die "F36: a refused dispatch changed B's row"
  out=$(chain_next); printf '%s\n' "$out" | grep -q "^IDLE $sb leased src RUN-$(id_of "$ra") stage $sa\$" || die "F36: chain next did not idle B on the lease: $out"
  ! printf '%s\n' "$out" | grep -q "^NEXT $sb " || die "F36: chain next named a leased stage: $out"
  RUN=$ra; cmd_stage "$sa" x "" abc1234
  ! grep -q "${TAB}RUN-$(id_of "$ra")${TAB}$sa${TAB}" "$reg" || die "F36: landing did not release the lease"
  RUN=$rb; chain_next | grep -q "^NEXT $sb " || die "F36: B still idle after A landed"
  ( RELAY_LEVEL_CMD=$lv chain_dispatch "$sb" --driver @b >/dev/null ) || die "F36: B could not dispatch after A landed"
  RUN=$ra; ( RELAY_LEVEL_CMD=$lv RELAY_LEASE_STALE=-1 chain_dispatch "$sa2" --driver @a >/dev/null ) || die "F36: a stale lease was not taken"
  grep -q "lease on src from RUN-$(id_of "$rb") stage $sb was .* stale" "$RUN" || die "F36: taking a stale lease left no ruling"
  em=$(printf '\342\200\224')   # the board's dash, kept out of this ASCII file
  printf '%s\n' '# board' "- [ ] F9 $em lease me" "- [ ] F90 $em not me" "- [v] F92 $em verified" > "$d6/TICKETS.md"
  # F216: no ticket-meta here (RELAY_TICKET_META points nowhere) - [ ] -> ~ only; any other move refused with a note
  ( cd "$d6" && RELAY_TICKET_META="$d/nope.sh" cmd_board F9 '~' >/dev/null ) || die "F36: board failed"
  grep -q "^- \\[~\\] F9 $em lease me\$" "$d6/TICKETS.md" && grep -q "^- \\[ \\] F90 $em not me\$" "$d6/TICKETS.md" || die "F36: board flipped the wrong line: $(cat "$d6/TICKETS.md")"
  cp "$d6/TICKETS.md" "$d6/keep.md"
  set +e; out=$( (cd "$d6" && RELAY_TICKET_META="$d/nope.sh" cmd_board F9 '?') 2>&1 >/dev/null ); rc=$?; set -e
  [ "$rc" != 0 ] && [ "$out" = "note: no ticket-meta flow (missing or failed) - board allows only [ ] -> [~]
F9 is [~] in progress - board [?] is not drawn; from [~] the flow allows: nothing" ] && cmp -s "$d6/TICKETS.md" "$d6/keep.md" ||
    die "F216: no ticket-meta, board [~] -> ? not refused with a note (rc $rc): $out"
  tm6="$HERE/../../tickets-zordon/scripts/ticket-meta.sh"
  # F45/F216: '!' (block) writes the (blocked: ..) note - ticket-meta block's, refused here, the board as it was
  set +e; out=$( (cd "$d6" && RELAY_TICKET_META=$tm6 cmd_board F9 '!') 2>&1 >/dev/null ); rc=$?; set -e
  [ "$rc" != 0 ] && [ "$out" = "F9 is [~] in progress - board [!] is drawn only as ticket-meta block; run that" ] && cmp -s "$d6/TICKETS.md" "$d6/keep.md" ||
    die "F216: board [~] -> ! not refused naming ticket-meta block (rc $rc): $out"
  # F218: a legacy [v] row is [%] - board [v] -> % is a box-only flip; board v is no mark any more
  ( cd "$d6" && RELAY_TICKET_META=$tm6 cmd_board F92 '%' >/dev/null 2>"$d6/berr" ) || die "F218: board legacy [v] -> % refused: $(cat "$d6/berr")"
  grep -q "^- \[%\] F92 $em verified\$" "$d6/TICKETS.md" || die "F218: board legacy [v] -> % not flipped: $(grep F92 "$d6/TICKETS.md")"
  if ( cd "$d6" && cmd_board F92 v >/dev/null 2>&1 ); then die "F218: board accepted the retired mark v"; fi
  if ( cd "$d6" && cmd_board F91 x >/dev/null 2>&1 ); then die "F36: board accepted a missing ticket"; fi
  [ ! -e "$d6/TICKETS.md.lock" ] && [ ! -e "$reg.lock" ] || die "F36: a lock was left behind"
  # F82: a flip is committed at once; behind the upstream with local work it is
  # refused (exit 2), the board as it was.
  if [ -f "$HERE/../../practice/scripts/board-fresh.sh" ] || [ -f "$HERE/../../../practice/scripts/board-fresh.sh" ]; then
    d82="$d/f82"; mkdir -p "$d82"; git init -q --bare "$d82/up.git"
    git clone -q "$d82/up.git" "$d82/a" 2>/dev/null; git clone -q "$d82/up.git" "$d82/b" 2>/dev/null
    for c82 in a b; do git -C "$d82/$c82" config user.name t; git -C "$d82/$c82" config user.email t@t; git -C "$d82/$c82" config core.autocrlf false; done
    printf '%s\n' "- [ ] F9 $em one" > "$d82/a/TICKETS.md"
    { git -C "$d82/a" add -A && git -C "$d82/a" commit -qm init && git -C "$d82/a" push -q -u origin HEAD; } >/dev/null 2>&1 || die "F82: fixture"
    ( cd "$d82/a" && cmd_board F9 '~' >/dev/null ) || die "F82: board failed"
    [ "$(git -C "$d82/a" log -1 --format=%s)" = "board: F9 [~]" ] && [ -z "$(git -C "$d82/a" status --porcelain)" ] || die "F82: the flip was not committed: $(git -C "$d82/a" log -1 --format=%s)"
    { git -C "$d82/b" pull -q && echo o > "$d82/b/o.txt" && git -C "$d82/b" add -A && git -C "$d82/b" commit -qm other && git -C "$d82/b" push -q; } >/dev/null 2>&1 || die "F82: fixture push"
    echo l > "$d82/a/l.txt"; { git -C "$d82/a" add -A && git -C "$d82/a" commit -qm local; } >/dev/null 2>&1
    echo 0 > "$d82/a/.git/skillator/board-fresh.stamp"
    # A298: BOARD_FRESH_FETCH_S - a slow computer is no failed fetch
    set +e; ( cd "$d82/a" && export BOARD_FRESH_FETCH_S=120 && cmd_board F9 x >/dev/null 2>"$d82/err" ); rc=$?; set -e
    [ "$rc" = 2 ] && grep -q 'REFUSED the board write' "$d82/err" && grep -q "^- \\[~\\] F9 $em one\$" "$d82/a/TICKETS.md" ||
      die "F82: a stale board was flipped (rc $rc): $(cat "$d82/err")"
    [ ! -e "$d82/a/TICKETS.md.lock" ] || die "F82: a refused flip left the lock"
    # A305: another write, or a lock lost to a breaker, while `ticket-meta flow` runs: the flip is
    # refused and said, the other's work kept.
    mkdir "$d82/c"; tm82=$(CDPATH= cd -- "$HERE/../../tickets-zordon/scripts" && pwd)/ticket-meta.sh
    printf '#!/bin/sh\nif [ "$1" = flow ]; then case $A305_DO in board) echo "- [ ] F2 - other" >> "%s";; *) echo "4242 ps1" > "%s.lock"; touch -t 202001010000 "%s.lock";; esac; fi\nexec sh "%s" "$@"\n' \
      "$d82/c/TICKETS.md" "$d82/c/TICKETS.md" "$d82/c/TICKETS.md" "$tm82" > "$d82/meta.sh"
    git init -q "$d82/c"
    for w82 in board lock; do
      printf '%s\n' "- [ ] F9 $em one" > "$d82/c/TICKETS.md"
      set +e; ( cd "$d82/c" && RUN= && RELAY_TICKET_META="$d82/meta.sh" && A305_DO=$w82 && export RELAY_TICKET_META A305_DO && cmd_board F9 '~' >"$d82/out" 2>"$d82/err" ); rc=$?; set -e
      [ "$rc" = 1 ] && [ ! -s "$d82/out" ] && grep -q 'nothing was written, run it again' "$d82/err" && grep -q "^- \\[ \\] F9 $em one\$" "$d82/c/TICKETS.md" ||
        die "A305 ($w82): flipped after another program had the board (rc $rc): $(cat "$d82/out" "$d82/err" "$d82/c/TICKETS.md")"
      if [ "$w82" = board ]; then grep -q '^- \[ \] F2 - other$' "$d82/c/TICKETS.md" || die "A305: the other write is gone: $(cat "$d82/c/TICKETS.md")"
      else [ "$(cat "$d82/c/TICKETS.md.lock" 2>/dev/null)" = '4242 ps1' ] || die "A305: the breaker's lock is gone"
        [ -z "$(find "$d82/c/TICKETS.md.lock" -mtime -1)" ] || die "A290: a loser renewed the breaker's lock"; rm -f "$d82/c/TICKETS.md.lock"; fi
    done
  fi
  RUN=$sv6_run; DIR=$sv6_dir
  # F37: four stages - a.py, b.py, a.py again, c.py. --all at cap 2 offers the
  # first two (disjoint), idles the third on the first's file and the fourth
  # on slots; two are in flight at once, the second in its own worktree;
  # chain merge brings a clean stage back, and a conflicting one exits 3 with
  # the run branch untouched. The cap follows usage.
  d7="$d/par"; mkdir -p "$d7"; git init -q "$d7"; git -C "$d7" -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
  sv7_run=$RUN; sv7_dir=$DIR; DIR="$d7/.skillator"; RUN=""
  ( cd "$d7" && RELAY_WORKTREE=on cmd_init T.md "par" "P a" "P b" "P a2" "P c" >/dev/null 2>&1 ) || die "F37: init"
  RUN=$(ls "$DIR"/run-*-par.md); rwt=$(hdr_field "$RUN" worktree); [ -d "$rwt" ] || die "F37: no run worktree"
  num7() { sed -n "s/^| \([0-9]*\) | $1 |.*/\1/p" "$RUN"; }
  p1=$(num7 "P a"); p2=$(num7 "P b"); p3=$(num7 "P a2"); p4=$(num7 "P c")
  printf 'x\n' > "$d7/p"
  for pf in "$p1 a.py" "$p2 b.py" "$p3 a.py" "$p4 c.py"; do chain_plan ${pf% *} --prompt-file "$d7/p" --files ${pf#* } >/dev/null || die "F37: plan $pf"; done
  out=$(RELAY_CHAIN_PARALLEL=2 chain_next --all)
  [ "$(printf '%s\n' "$out" | grep -c '^NEXT ')" = 2 ] && printf '%s\n' "$out" | grep -q "^NEXT $p1 " && printf '%s\n' "$out" | grep -q "^NEXT $p2 " \
    && printf '%s\n' "$out" | grep -q "^IDLE $p4 slots\$" || die "F37: --all at cap 2: $out"
  out=$(RELAY_CHAIN_PARALLEL=3 chain_next --all)
  [ "$(printf '%s\n' "$out" | grep -c '^NEXT ')" = 3 ] && printf '%s\n' "$out" | grep -q "^NEXT $p4 " \
    && printf '%s\n' "$out" | grep -q "^IDLE $p3 parallel-files $p1\$" || die "F37: --all at cap 3: $out"
  [ "$(RELAY_LEVEL_CMD='echo "src=codex 5h=60 7d=10 ctx=- max=60"' parallel_cap)" = 1 ] && [ "$(RELAY_LEVEL_CMD='echo "src=codex 5h=10 7d=10 ctx=- max=10"' parallel_cap)" = 2 ] \
    && [ "$(RELAY_LEVEL_CMD='echo nothing' parallel_cap)" = 1 ] || die "F37: the cap does not follow usage"
  lv7='echo "src=codex 5h=10 7d=10 ctx=- max=10"'
  ( RELAY_LEVEL_CMD=$lv7 chain_dispatch "$p1" --driver @p >/dev/null 2>&1 ) || die "F37: dispatch $p1"
  ( RELAY_LEVEL_CMD=$lv7 chain_dispatch "$p2" --driver @p >/dev/null 2>&1 ) || die "F37: dispatch $p2 beside $p1"
  [ "$(row_cell "$p1" 4)" = '~' ] && [ "$(row_cell "$p2" 4)" = '~' ] || die "F37: two stages are not in flight at once"
  [ -z "$(inflight_field "$p1" worktree)" ] && sw2=$(inflight_field "$p2" worktree) && [ -d "$sw2" ] || die "F37: the second stage has no worktree of its own"
  set +e; ( RELAY_LEVEL_CMD=$lv7 chain_dispatch "$p3" --driver @p >/dev/null 2>&1 ); rc=$?; set -e
  [ "$rc" = 2 ] || die "F37: a stage sharing a.py with one in flight dispatched (rc $rc)"
  out=$(RELAY_CHAIN_PARALLEL=2 chain_next --all); printf '%s\n' "$out" | grep -q '^WAIT 2 ' || die "F37: two in flight at cap 2 is not WAIT: $out"
  g7() { git -c user.name=t -c user.email=t@t "$@"; }
  echo b > "$sw2/b.py"; g7 -C "$sw2" add b.py; g7 -C "$sw2" commit -q -m "stage b"
  ( GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t chain_merge "$p2" >/dev/null 2>&1 ) || die "F37: a clean stage did not merge"
  [ -f "$rwt/b.py" ] && [ ! -d "$sw2" ] || die "F37: merge did not land b.py on the run branch or left the stage worktree"
  cmd_stage "$p2" x "" "$(git -C "$rwt" rev-parse --short HEAD)"
  ( RELAY_LEVEL_CMD=$lv7 chain_dispatch "$p4" --driver @p >/dev/null 2>&1 ) || die "F37: dispatch $p4"
  sw4=$(inflight_field "$p4" worktree); [ -d "$sw4" ] || die "F37: no worktree for $p4"
  echo y > "$sw4/a.py"; echo c > "$sw4/c.py"; g7 -C "$sw4" add a.py c.py; g7 -C "$sw4" commit -q -m "stage c, strays into a.py"
  echo x > "$rwt/a.py"; g7 -C "$rwt" add a.py; g7 -C "$rwt" commit -q -m "stage a"
  h7=$(git -C "$rwt" rev-parse HEAD)
  set +e; ( GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t chain_merge "$p4" >/dev/null 2>&1 ); rc=$?; set -e
  [ "$rc" = 3 ] && [ "$(git -C "$rwt" rev-parse HEAD)" = "$h7" ] && [ ! -e "$rwt/.git/MERGE_HEAD" ] && [ -z "$(git -C "$rwt" status --porcelain)" ] \
    || die "F37: a conflicting merge did not exit 3 with the run branch untouched (rc $rc)"
  git -C "$d7" worktree remove --force "$sw4" >/dev/null 2>&1 || :
  RUN=$sv7_run; DIR=$sv7_dir
  # F38: two queued runs start one at a time; a paused run is skipped; away
  # on/off; each run lands on main by --start (rebase) then --finish (ff),
  # one at a time, worktree and branch removed; a landing conflict exits 3
  # with nothing moved; queue --all lists both runs' open decisions once.
  d8="$d/queue"; mkdir -p "$d8"; git init -q "$d8"; g8() { git -c user.name=t -c user.email=t@t "$@"; }
  echo base > "$d8/m.txt"; g8 -C "$d8" add m.txt; g8 -C "$d8" commit -q -m base
  sv8_run=$RUN; sv8_dir=$DIR; DIR="$d8/.skillator"
  ( cd "$d8" && RUN= && RELAY_WORKTREE=on cmd_init T.md "one" "o1" >/dev/null 2>&1 && RUN= && RELAY_WORKTREE=on cmd_init T.md "two" "t1" >/dev/null 2>&1 ) || die "F38: init"
  f1=$(ls "$DIR"/run-*-one.md); f2=$(ls "$DIR"/run-*-two.md); i1="RUN-$(id_of "$f1")"; i2="RUN-$(id_of "$f2")"
  case "$i1 $i2" in RUN-[0-9][0-9][0-9][0-9]" "RUN-[0-9][0-9][0-9][0-9]) ;; *) die "F44: run ids not padded: $i1 $i2" ;; esac
  ( cd "$d8"
    # F44: add <n> and add RUN-00nn are one row; a row written before F44
    # (RUN-<n>, unpadded) is the same run, and the rest of F38 runs on it.
    cmd_queue_run add "$(run_num "$i1")" >/dev/null || die "F38: add"
    cmd_queue_run add "$i1" | grep -q 'already queued' || die "F44: add RUN-00nn after add <n> did not see the row"
    [ "$(grep -c "^| [0-9]* | $i1 | queued |" .skillator/queue.md)" = 1 ] || die "F44: queue row not written padded, once: $(cat .skillator/queue.md)"
    printf '| 2 | RUN-%s | queued | %s |\n' "$(run_num "$i2")" "$(now)" >> .skillator/queue.md
    cmd_queue_run add "$i2" | grep -q 'already queued' || die "F44: an old-format RUN-<n> row is not the same run"
    grep -q "^| 2 | $i2 | queued |" .skillator/queue.md && ! grep -q "^| 2 | RUN-$(run_num "$i2") |" .skillator/queue.md || die "F44: the old-format row was not rewritten padded: $(cat .skillator/queue.md)"
    ( RUN=$f1; cmd_owner @lead ) >/dev/null 2>&1 || die "F44: owner on a queued run"
    cmd_queue_run list | grep -q "^| 1 | $i1 | queued | .* | @lead |\$" && cmd_queue_run list | grep -q "^| 2 | $i2 | queued | .* | - |\$"       || die "F44: queue-run list does not show padded ids and owners: $(cmd_queue_run list)"
    [ "$(cmd_queue_run next)" = "START $i1" ] || die "F38: next is not the first queued run: $(cmd_queue_run next)"
    cmd_queue_run start "$i1" >/dev/null
    [ "$(cmd_queue_run next)" = "BUSY $i1 running" ] || die "F38: a second run would start beside the first"
    cmd_queue_run pause "$i1" >/dev/null
    [ "$(cmd_queue_run next)" = "START $i2" ] || die "F38: a paused run blocked the queue"
    cmd_queue_run start "$i2" >/dev/null
    set +e; msg=$( ( cmd_queue_run start "$i1" ) 2>&1 >/dev/null ); rc=$?; set -e
    [ "$rc" = 2 ] || die "F38: a second run started while one runs (rc $rc)"
    printf '%s\n' "$msg" | grep -q "^BUSY $i2 running " || die "F44: the BUSY refusal does not name the padded id: $msg"
    cmd_queue_run pause "$i2" >/dev/null; cmd_queue_run start "$i1" >/dev/null
    if ( cmd_queue_run add 999 >/dev/null 2>&1 ); then die "F38: queued a run that does not exist"; fi
    cmd_away on >/dev/null; grep -q '^away: 20' .skillator/queue.md || die "F38: away on"
    cmd_away off >/dev/null; grep -q '^away: -$' .skillator/queue.md || die "F38: away off"
    w1=$(hdr_field "$f1" worktree); w2=$(hdr_field "$f2" worktree)
    echo one > "$w1/one.txt"; g8 -C "$w1" add one.txt; g8 -C "$w1" commit -q -m one
    echo two > "$w2/two.txt"; g8 -C "$w2" add two.txt; g8 -C "$w2" commit -q -m two
    _ft=$(awk -F'|' '/^\| *[0-9]+ *\|/{n=$2} END{gsub(/ /,"",n); print n}' "$f1"); ( RUN=$f1; cmd_stage "$_ft" '~' main ) >/dev/null
    # A129: a rebase that fails for a non-conflict reason (the main branch
    # does not resolve) is git's error, exit 1, with no rebase left in progress.
    _ob=$(git symbolic-ref HEAD); git symbolic-ref HEAD refs/heads/a129-missing
    set +e; msg=$( ( cmd_land "$i1" --start ) 2>&1 >/dev/null ); rc=$?; set -e
    git symbolic-ref HEAD "$_ob"
    [ "$rc" = 1 ] && printf '%s\n' "$msg" | grep -q '^FAIL: land: git rebase failed before any conflict: .*a129-missing' \
      || die "A129: a non-conflict rebase failure gave rc $rc: $msg"
    for _x in $(git -C "$w1" rev-parse --path-format=absolute --git-path rebase-merge --git-path rebase-apply); do [ ! -d "$_x" ] || die "A129: left a rebase in progress: $_x"; done
    grep -q '^landing: -$' .skillator/queue.md || die "A129: a failed rebase took the landing"
    cmd_land "$i1" --start >/dev/null || die "F38: land one --start (A127: the landing stage itself is in flight)"
    set +e; ( cmd_land "$i2" --start >/dev/null 2>&1 ); rc=$?; set -e
    [ "$rc" = 2 ] || die "F38: a second run started landing beside the first (rc $rc)"
    cmd_land "$i1" --finish >/dev/null || die "F38: land one --finish"
    [ -f one.txt ] && [ ! -d "$w1" ] && ! git rev-parse -q --verify "refs/heads/$(hdr_field "$f1" branch)" >/dev/null || die "F38: one did not land on main, or left its worktree/branch"
    [ "$(q_state "$i1" .skillator/queue.md)" = landed ] || die "F38: the queue does not say one landed"
    echo clash > m.txt; g8 commit -q -am "main moves"; echo other > "$w2/m.txt"; g8 -C "$w2" commit -q -am "two clashes"
    h8=$(git rev-parse HEAD); t8=$(git -C "$w2" rev-parse HEAD)
    set +e; ( cmd_land "$i2" --start >/dev/null 2>&1 ); rc=$?; set -e
    [ "$rc" = 3 ] && [ "$(git rev-parse HEAD)" = "$h8" ] && [ "$(git -C "$w2" rev-parse HEAD)" = "$t8" ] && grep -q '^landing: -$' .skillator/queue.md \
      || die "F38: a landing conflict did not exit 3 with nothing moved (rc $rc)"
  ) || exit 1
  for f in "$f1" "$f2"; do RUN=$f; chain_plan "$(sed -n 's/^| \([0-9]*\) | [ot][1] |.*/\1/p' "$f")" --prompt-file "$d7/p" --files x.py >/dev/null; done
  RUN=$f1; cmd_park --stage "$(sed -n 's/^| \([0-9]*\) | o1 |.*/\1/p' "$f1")" --ticket F1 --reason taste --question "One?" --header One --option "a | b | c" --option "d | e | f" --default a --files x.py --stop none >/dev/null
  RUN=$f2; cmd_park --stage "$(sed -n 's/^| \([0-9]*\) | t1 |.*/\1/p' "$f2")" --ticket F2 --reason taste --question "Two?" --header Two --option "a | b | c" --option "d | e | f" --default a --files x.py --stop none >/dev/null
  out=$(cmd_queue --all)
  printf '%s\n' "$out" | grep -q "^## $i1\$" && printf '%s\n' "$out" | grep -q "^## $i2\$" && printf '%s\n' "$out" | grep -q 'One?' && printf '%s\n' "$out" | grep -q 'Two?' \
    || die "F38: queue --all did not list both runs' decisions: $out"
  RUN=$sv8_run; DIR=$sv8_dir
  # F31 review 2: a hand-mangled Chain header (4-space separators) is left
  # alone by the driver's heartbeat - row stamped, exit 0, header unchanged.
  cp "$RUN" "$d4/good"
  sed 's/^\(driver: @[^ ]* [^ ]*\)     hold: \(.*\)     mode: /\1    hold: \2    mode: /' "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"
  bad=$(chain_hdr); case "$bad" in *"$SEP"*|'') die "selftest: did not mangle the Chain header: $bad" ;; esac
  tag=${bad#driver: }; tag=${tag%% *}
  ( cmd_heartbeat "$s1" --driver "$tag" ) || die "heartbeat: failed on a hand-mangled Chain header"
  [ "$(chain_hdr)" = "$bad" ] || die "heartbeat: rewrote a hand-mangled Chain header: $(chain_hdr)"
  [ ! -e "$RUN.lock" ] || die "heartbeat: left the lock behind on a mangled header"
  # Every other command that reads the header for a rewrite refuses it as the
  # ps1 twin's HdrParts does - exit 1, "unreadable Chain header" - and leaves
  # the file byte-identical, instead of nesting the old line into a new one.
  # F31 review 3: a driver cell with no stamp is unreadable the same way - it
  # has no age, and reading one made a live driver look stale, so another
  # session took the chain over with no --take and no ruling.
  for mangle in seps nostamp; do
    if [ "$mangle" = nostamp ]; then
      cp "$d4/good" "$RUN"
      sed 's/^driver: \(@[^ ]*\) [^ ]*     hold: /driver: \1     hold: /' "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"
      bad=$(chain_hdr); case "$bad" in "driver: $tag${SEP}hold: "*) ;; *) die "selftest: did not strip the driver stamp: $bad" ;; esac
      ( cmd_heartbeat "$s1" --driver "$tag" ) || die "heartbeat: failed on a stampless driver cell"
      [ "$(chain_hdr)" = "$bad" ] || die "heartbeat: rewrote a stampless driver cell: $(chain_hdr)"
    fi
    cp "$RUN" "$d4/mangled"
    for cmd in "chain_hold 84 --driver $tag" "chain_release --driver $tag" \
               "chain_wait --interval 1 --for 1 --driver $tag" "chain_dispatch $s5 --driver $tag" \
               "chain_dispatch $s5 --driver @cc-other"; do
      set +e
      ( $cmd ) >/dev/null 2>"$d4/err"; rc=$?
      set -e
      [ "$rc" = 1 ] && grep -qF "FAIL: unreadable Chain header in $RUN: $bad" "$d4/err" ||
        die "${cmd%% *} ($mangle): an unreadable Chain header gave exit $rc, not the unreadable-header refusal: $(cat "$d4/err")"
      cmp -s "$d4/mangled" "$RUN" || die "${cmd%% *} ($mangle): rewrote an unreadable Chain header: $(chain_hdr)"
      [ ! -e "$RUN.lock" ] || die "${cmd%% *} ($mangle): left the lock behind on an unreadable header"
    done
  done

  # The fallback coder (no next-id) refuses past 9999 instead of wrapping.
  d5="$d4/nonid"; mkdir -p "$d5"
  printf '### AAAB - stage 1 - x\n' > "$d5/run-1-a.md"
  [ "$(RELAY_NEXT_ID="$d5/nope.sh" alloc_code "$d5" 2>/dev/null)" = AAAC ] || die "alloc_code fallback: AAAB + 1 is not AAAC"
  printf '### 9999 - stage 2 - y\n' >> "$d5/run-1-a.md"
  set +e
  (RELAY_NEXT_ID="$d5/nope.sh" alloc_code "$d5" >"$d5/out" 2>"$d5/err"); rc=$?
  set -e
  [ "$rc" = 2 ] && [ ! -s "$d5/out" ] && grep -q exhausted "$d5/err" || die "alloc_code fallback: past 9999 gave '$(cat "$d5/out")' / $rc, want a refusal (2)"
  # F31 review 3: the same refusal through next-id.sh - exit 2 on both paths,
  # though next-id itself exits 1 for it.
  if [ -n "$(find_next_id)" ]; then
    set +e
    (alloc_code "$d5" >"$d5/out" 2>"$d5/err"); rc=$?
    set -e
    [ "$rc" = 2 ] && [ ! -s "$d5/out" ] && grep -q '^REFUSED: kind W exhausted' "$d5/err" || die "alloc_code via next-id.sh: past 9999 gave '$(cat "$d5/out")' / $rc, want a refusal (2): $(cat "$d5/err")"
  fi

  # The run file the relay-chain-resume fixture ships (stage 61) parses.
  RUN="$d4/fixture.md"
  printf '## Chain\ndriver: @cc-a1b2c3 2026-09-01T09:45Z     hold: 2026-09-01T09:45Z 84%% 5h next=2     mode: workflow\n### AAAC - stage 2 - F2+F5 report.py, F3 cli\nprompt: |\n  item F2+F5\n' > "$RUN"
  [ "$(hdr_hold)" = "2026-09-01T09:45Z 84% 5h next=2" ] && [ "$(hdr_driver)" = "@cc-a1b2c3 2026-09-01T09:45Z" ] &&
    [ "$(hdr_mode)" = workflow ] && [ "$(code_of 2)" = AAAC ] && [ "$(block_prompt 2)" = "item F2+F5" ] ||
    die "chain: the stage-61 fixture's run file does not parse"
  unset RELAY_LEVEL_CMD
  cd "$cd_save"
}

# F33. The marathon's value is that a question is on disk the moment it is
# found, that nothing waiting on it runs on a pre-answer prompt, and that the
# run file stays readable by every F31 parser - so those are what is pinned.
marathon_selftest() {
  unset RELAY_CHAIN_DRIVER; ME=
  export RELAY_LEVEL_CMD='echo src=claude-code 5h=40 7d=10 ctx=5 max=40'
  d6="$d/marathon"; mkdir -p "$d6"; git init -q "$d6"
  DIR="$d6/.skillator"; RUN=""
  cmd_init TICKETS.md "marathon" "B3 books" "F2 export" "F5 export" "B4 cli" "F6 shelf" "F9 docs" "F10 notes" "final" >/dev/null
  set -- "$DIR"/run-*.md; RUN=$1
  m1=$(sed -n 's/^| \([0-9]*\) | B3 books |.*/\1/p' "$RUN")
  m2=$((m1 + 1)); m3=$((m1 + 2)); m4=$((m1 + 3)); m5=$((m1 + 4)); m6=$((m1 + 5)); m7=$((m1 + 6))
  printf 'item: do it\n' > "$d6/p"
  # no <label> <want> <cmd...>: refused with exit 2 and the expected message.
  no() { _l=$1 _w=$2; shift 2; set +e; ( "$@" ) >/dev/null 2>"$d6/err"; _rc=$?; set -e
    [ "$_rc" = 2 ] && grep -q -- "$_w" "$d6/err" || die "$_l: want exit 2 /$_w/, got $_rc: $(cat "$d6/err")"; }
  O1='JSON | matches list --json | spreadsheet users convert it'
  O2='CSV | opens in Excel | needs quoting'
  P() { cmd_park --stage "$m2" --ticket F2 --reason taste --question 'Should export write CSV or JSON?' --header Format \
          --default JSON --recommended JSON --files 'shelf/export.py, tests/test_export.py' --stop none "$@"; }

  # D3: a run with no ## Chain is refused - park, answer and queue alike.
  no "park: no chain" 'no ## Chain section' P --option "$O1" --option "$O2"
  no "queue: no chain" 'no ## Chain section' cmd_queue
  ! grep -q '^## Decisions' "$RUN" || die "park: wrote Decisions into a run with no chain"

  cmd_chain plan "$m1" --prompt-file "$d6/p" --tickets B3 --files shelf/books.py >/dev/null
  cm2=$(chain_plan "$m2" --prompt-file "$d6/p" --tickets F2 --files 'shelf/export.py, tests/test_export.py')
  cm3=$(chain_plan "$m3" --prompt-file "$d6/p" --tickets F5 --files './shelf\export.py' --after "$m2")
  grep -q "^after: $m2\$" "$RUN" || die "chain plan --after: no after: line"
  [ "$(block_prompt "$m3")" = "item: do it" ] || die "chain plan --after: the after: line leaked into the prompt"
  if (chain_plan "$m4" --prompt-file "$d6/p" --after "$m4" >/dev/null 2>&1); then die "chain plan --after: a stage waits on itself"; fi
  cm4=$(chain_plan "$m4" --prompt-file "$d6/p" --tickets B4)
  chain_plan "$m5" --prompt-file "$d6/p" --tickets F6 --files 'shelf/' >/dev/null
  cm6=$(chain_plan "$m6" --prompt-file "$d6/p" --tickets F9 --files docs/guide.md)
  chain_plan "$m7" --prompt-file "$d6/p" --tickets F10 --files notes/a.md --after "$m3" >/dev/null
  [ "$(chain_next | head -1)" = "NEXT $m1 $(code_of "$m1")" ] || die "chain next: lowest pending stage is not first: $(chain_next | head -1)"

  # --- park: every refusal is exit 2 and writes nothing.
  cp "$RUN" "$d6/before"
  no "park: 1 option" '1 option' P --option "$O1"
  no "park: 5 options" '5 option(s)' P --option "$O1" --option "$O2" --option 'a | b | c' --option 'd | e | f' --option 'g | h | i'
  no "park: no default" '--default is required' P --option "$O1" --option "$O2" --default ''
  no "park: no reason" '--reason is required' P --option "$O1" --option "$O2" --reason ''
  no "park: bad reason" 'taste|fact|conflict' P --option "$O1" --option "$O2" --reason whim
  no "park: no stop" '--stop is required' P --option "$O1" --option "$O2" --stop ''
  no "park: a stop" 'never parked' P --option "$O1" --option "$O2" --stop destructive
  no "park: no header" '--header is required' P --option "$O1" --option "$O2" --header ''
  no "park: long header" 'chip takes 8' P --option "$O1" --option "$O2" --header Formatsss
  no "park: not a question" 'must be a question' P --option "$O1" --option "$O2" --question 'CSV or JSON.'
  no "park: no files" '--files is required' P --option "$O1" --option "$O2" --files ''
  no "park: newline in question" 'line break' P --option "$O1" --option "$O2" --question "CSV or
## Rulings?"
  no "park: CR in option" 'line break' P --option "$O1$CR" --option "$O2"
  no "park: pipe in an option field" "exactly two '|'" P --option "$O1" --option 'CSV | opens | in | Excel'
  no "park: leading # in question" "starts with '#'" P --option "$O1" --option "$O2" --question '## Rulings?'
  no "park: leading # in option" "starts with '#'" P --option "$O1" --option '# CSV | x | y'
  no "park: sk- secret" 'token shape' P --option "$O1" --option "$O2" --question 'Use sk-abcdefghijklmnop0123456789?'
  no "park: ghp_ secret" 'token shape' P --option "$O1" --option 'CSV | ghp_abcdefghijklmnopqrstuvwxyz0123 | x'
  no "park: 40-hex secret" 'token shape' P --option "$O1" --option "$O2" --done 'landed 0123456789abcdef0123456789abcdef01234567'
  no "park: default not a label" 'not one of the option labels' P --option "$O1" --option "$O2" --default YAML
  cmp -s "$d6/before" "$RUN" || die "park: a refused park changed the run file"

  q=$(P --option "$O1" --option "$O2" --blocks F2 --done 'nothing landed') || die "park failed"
  [ "$q" = Q1 ] || die "park: first decision is '$q', not Q1"
  grep -q '^### Q1 open 20[0-9-]*T[0-9:]*Z$' "$RUN" || die "park: no Q1 header"
  grep -q "^parked: stage $m2 ($cm2)\$" "$RUN" && grep -q '^  - JSON (Recommended) | matches list --json | spreadsheet users convert it$' "$RUN" &&
    grep -q '^default: JSON$' "$RUN" && grep -q '^answer: -$' "$RUN" || die "park: block shape wrong"
  awk '/^## Chain$/{c=NR} /^## Decisions$/{q=NR} /^## Rulings/{r=NR} END{exit !(c && q && r && c < q && q < r)}' "$RUN" || die "park: ## Decisions not between ## Chain and ## Rulings"
  cp "$RUN" "$d6/before"
  [ "$(P --option "$O1" --option "$O2")" = Q1 ] || die "park: a repeat (same stage and ticket) did not print the existing Q1"
  cmp -s "$d6/before" "$RUN" || die "park: a repeat park wrote to the run file"
  [ ! -e "$RUN.lock" ] || die "park: left the lock behind"

  # --- stage ? and >, and list counts ?.
  cmd_stage "$m2" '?'
  grep -q "^| $m2 | $cm2 F2 export | ? |" "$RUN" || die "stage: ? not written"
  RUN_S=$RUN; RUN=""; cmd_list | grep -q "(stage $m2 open)" || die "list: a ? stage is not counted open"; RUN=$RUN_S
  if (cmd_stage "$m2" '>' 2>/dev/null); then die "stage: accepted > with no 'stage <new>'"; fi
  no "dispatch: a ? stage" 'not pending or failed' chain_dispatch "$m2" --driver @cc-m

  # --- chain next: held files (normalised, directory prefix), no files, after, transitive ?.
  out=$(chain_next)
  [ "$(printf '%s\n' "$out" | head -1)" = "NEXT $m1 $(code_of "$m1")" ] || die "chain next: want NEXT $m1: $out"
  for want in "IDLE $m2 parked" "IDLE $m3 Q1 files" "IDLE $m3 - after $m2" "IDLE $m4 Q1 nofiles" "IDLE $m5 Q1 files" "IDLE $m7 Q1 after" "IDLE $m7 - after $m3"; do
    printf '%s\n' "$out" | grep -qx "$want" || die "chain next: no '$want' in: $out"
  done
  ! printf '%s\n' "$out" | grep -q "^IDLE $m6 \|^IDLE $m1 " || die "chain next: an independent stage is idle: $out"
  # A118: --holds prints those Q lines only, in order, and writes nothing.
  hw=$(printf '%s\n' "$out" | grep -E '^IDLE [0-9]+ Q[0-9]+ [a-z]+$')
  reg="$(git -C "$(dirname "$RUN")" rev-parse --path-format=absolute --git-common-dir)/skillator/leases"
  cp "$RUN" "$d6/hbefore"; hre=; if [ -e "$reg" ]; then cp "$reg" "$d6/hreg"; hre=1; fi; : > "$d6/hmark"
  [ "$(chain_next --holds)" = "$hw" ] && [ -n "$hw" ] || die "chain next --holds: want '$hw', got: $(chain_next --holds)"
  cmp -s "$d6/hbefore" "$RUN" || die "chain next --holds: wrote to the run file"
  if [ -n "$hre" ]; then cmp -s "$d6/hreg" "$reg" && [ -z "$(find "$reg" -newer "$d6/hmark")" ] || die "chain next --holds: touched the lease registry"
  else [ ! -e "$reg" ] || die "chain next --holds: created the lease registry"; fi
  [ ! -e "$RUN.lock" ] || die "chain next --holds: left a lock"
  if (chain_next --holds --all >/dev/null 2>&1); then die "chain next --holds --all: accepted"; fi
  printf '# run\n' > "$d6/nochain.md"
  set +e; hm=$( (RUN="$d6/nochain.md"; chain_next --holds) 2>&1 >/dev/null ); hrc=$?; set -e
  [ "$hrc" = 1 ] && [ "$hm" = "FAIL: no ## Chain section in $d6/nochain.md - chain next reads a chain" ] || die "chain next --holds: no chain gave rc $hrc: $hm"
  no "dispatch: a stage idle on Q1" 'waits on Q1' chain_dispatch "$m3" --driver @cc-m
  no "dispatch: a no-files stage while Q1 holds" 'waits on Q1 nofiles' chain_dispatch "$m4" --driver @cc-m
  # A failed row is never offered; the next pending one is.
  cmd_stage "$m1" '!'
  out=$(chain_next); [ "$(printf '%s\n' "$out" | head -1)" = "NEXT $m6 $cm6" ] || die "chain next: a ! row was offered: $out"
  printf '%s\n' "$out" | grep -qx "IDLE $m1 failed" || die "chain next: no 'IDLE $m1 failed': $out"
  # The hold gates dispatch: HOLD while NEXT exists.
  chain_hold 84 >/dev/null
  [ "$(chain_next | head -1)" = "HOLD $(hdr_hold)" ] || die "chain next: no HOLD while held: $(chain_next | head -1)"
  chain_release >/dev/null
  cmd_stage "$m1" x - aaa1111; cmd_stage "$m6" x - aaa2222
  # Nothing dispatchable, one open decision -> ASK 1, and ASK under a hold too.
  [ "$(chain_next | head -1 | cut -d' ' -f1-2)" = "ASK 1" ] || die "chain next: want ASK 1: $(chain_next)"
  chain_next | head -1 | grep -q 'references/marathon.md' || die "chain next: ASK does not point at marathon.md"
  chain_hold 84 >/dev/null
  [ "$(chain_next | head -1 | cut -d' ' -f1-2)" = "ASK 1" ] || die "chain next: a hold suppressed ASK"
  chain_release >/dev/null

  # --- edge: one line ahead of the prompt; the code and prompt untouched.
  if (chain_edge "$m4" --independent-of Q1 >/dev/null 2>&1); then die "chain edge --independent-of: no --why accepted"; fi
  [ "$(chain_edge "$m4" --independent-of Q1 --why 'B4 is cli.py only')" = "$cm4" ] || die "chain edge: did not print the stage code"
  grep -q "^| $m4 | $cm4 B4 cli |" "$RUN" && [ "$(block_prompt "$m4")" = "item: do it" ] || die "chain edge: changed the code or the prompt"
  grep -q "$cm4: stage $m4 independent of Q1 - B4 is cli.py only" "$RUN" || die "chain edge --independent-of: no ruling"
  [ "$(chain_next | head -1)" = "NEXT $m4 $cm4" ] || die "chain edge --independent-of: stage $m4 still held: $(chain_next)"
  cmd_stage "$m4" x - aaa3333
  chain_edge "$m5" --after "$m1" >/dev/null
  awk -v n="$m5" -v a="$m1" '$0 ~ ("- stage " n " - ") {b=1} b && $0 == "after: " a {f=1} b && /^prompt: \|$/ {exit !f}' "$RUN" || die "chain edge --after: not ahead of the prompt"
  [ "$(block_prompt "$m5")" = "item: do it" ] || die "chain edge --after: changed the prompt"

  # --- answer: written once, under the lock; an answered Q still holds.
  no "answer: secret" 'token shape' cmd_answer Q1 'sk-abcdefghijklmnop0123456789'
  [ "$(cmd_answer Q1 CSV)" = "Q1 answered: CSV" ] || die "answer: wrong confirmation"
  grep -q '^### Q1 answered ' "$RUN" && grep -q '^answer: CSV$' "$RUN" || die "answer: not on disk"
  no "answer: twice" 'written once' cmd_answer Q1 JSON
  out=$(chain_next)
  [ "$(printf '%s\n' "$out" | head -1 | cut -d' ' -f1-2)" = "UNBLOCK Q1" ] || die "chain next: want UNBLOCK Q1: $out"
  printf '%s\n' "$out" | grep -qx "IDLE $m3 Q1 files" || die "chain next: an answered Q1 stopped holding stage $m3: $out"
  no "dispatch: held by an answered Q" 'waits on Q1' chain_dispatch "$m3" --driver @cc-m
  # The re-plan: new stages, old rows >, Q1 replanned - then nothing it held waits.
  n8=$(cmd_add "F2 export CSV" 2>/dev/null); chain_plan "$n8" --prompt-file "$d6/p" --tickets F2 --files shelf/export.py >/dev/null
  cmd_stage "$m2" '>' - "stage $n8"; cmd_stage "$m3" '>' - "stage $n8"
  grep -q "^| $m3 | $cm3 F5 export | > | - | [^|]* | stage $n8 |" "$RUN" || die "stage >: row not closed with its new stage"
  cmd_answer Q1 --replanned "$n8" >/dev/null
  grep -q "^replanned: stage $n8 " "$RUN" && grep -q "Q1 replanned as stage $n8" "$RUN" || die "answer --replanned: no body line or ruling"
  ! grep -qE '^### Q[0-9]+ .*stage' "$RUN" || die "a Q header line names a stage"
  out=$(chain_next)
  [ "$(printf '%s\n' "$out" | head -1)" = "NEXT $m5 $(code_of "$m5")" ] || die "chain next: replanned Q1 still holds: $out"
  ! printf '%s\n' "$out" | grep -q 'Q1' || die "chain next: a replanned Q1 is still named: $out"

  # --- ruled, moot, same-as; answered -> UNBLOCK even with nothing open.
  P2() { cmd_park --ticket "$1" --reason fact --question 'Which env var?' --header Env --option 'A_URL | ours | ops may differ' \
           --option 'B_URL | runbook | unconfirmed' --default A_URL --files "$2" --stop none; }
  [ "$(P2 F11 sync/a.py)" = Q2 ] && [ "$(P2 F12 sync/b.py)" = Q3 ] && [ "$(P2 F13 sync/c.py)" = Q4 ] || die "park: planning-time Qs not Q2..Q4"
  grep -q '^parked: planning$' "$RUN" || die "park: a planning park does not say so"
  [ "$(cmd_answer Q2 'you decide')" = "Q2 ruled: A_URL" ] || die "answer: 'you decide' is not ruled with the default"
  cmd_answer Q3 --moot 'F12 closed by hand' >/dev/null
  no "moot twice" 'already closed' cmd_answer Q3 --moot again
  no "same-as: into a ruled Q" 'folds into an unanswered' cmd_answer Q4 --same-as Q2
  [ "$(P2 F14 sync/d.py)" = Q5 ] || die "park: Q5"
  cmd_answer Q4 --same-as Q5 >/dev/null
  [ "$(q_get 5 blocks)" = "F14, F13" ] && [ "$(q_get 5 files)" = "sync/d.py, sync/c.py" ] || die "same-as: blocks/files did not join Q5: $(q_get 5 blocks) / $(q_get 5 files)"
  grep -q '^### Q4 same-as-Q5 ' "$RUN" || die "same-as: header state"

  # --- queue: batch order, 8-char chips, --mark-asked; asks: live.
  [ "$(cmd_queue | head -1)" = "1 decision parked in RUN-$(id_of "$RUN") - answer as \"Q5 a\":" ] || die "queue: header line: $(cmd_queue | head -1)"
  cmd_queue --mark-asked >/dev/null
  grep -q '^### Q5 asked ' "$RUN" && grep -q '^asked: ' "$RUN" || die "queue --mark-asked: Q5 not asked"
  cmd_queue | grep -q '^Q5 \[Env\] .*\[asked\]$' || die "queue: an asked Q is not marked"
  [ "$(cmd_answer Q5 B_URL)" = "Q5 answered: B_URL" ] || die "answer: an asked Q"
  cmd_queue --asks live >/dev/null; grep -qx 'asks: live' "$RUN" && [ "$(grep -c '^asks: ' "$RUN")" = 1 ] || die "queue --asks live: not one asks: live line"
  [ "$(P2 F15 sync/e.py)" = Q6 ] || die "park: Q6"
  no "replanned: an open Q" 'only an answered or ruled' cmd_answer Q6 --replanned "$n8"
  [ "$(chain_next | head -1 | cut -d' ' -f1-2)" = "ASK 1" ] || die "chain next: asks: live did not ask before NEXT: $(chain_next | head -1)"
  cmd_queue --asks end >/dev/null
  [ "$(chain_next | head -1 | cut -d' ' -f1)" = NEXT ] || die "chain next: asks: end still asks before NEXT"
  # Order: most blocked work first, then oldest. Q7 blocks three tickets.
  P2 F16 x/f.py >/dev/null
  no "park: a 10-char header" 'chip takes 8' cmd_park --ticket F17 --reason taste --question 'Which name?' --header Naminglong --option 'a | b | c' --option 'd | e | f' --default a --files x/g.py --stop none
  cmd_park --ticket F17 --reason taste --question 'Which name?' --header Name --option 'a | b | c' --option 'd | e | f' --default a --recommended d --blocks 'F17, F18, F19' --files x/g.py --stop none >/dev/null
  qo=$(cmd_queue | grep -o '^Q[0-9]*' | tr '\n' ' ')
  [ "$qo" = "Q8 Q6 Q7 " ] || die "queue: want Q8 Q6 Q7 (most blocked, then oldest), got '$qo'"
  cmd_queue | awk '/^   a\) /{ if (p == "Q8") ok = ($0 ~ /^   a\) d \(Recommended\)/) } /^Q/{p=$1} END{exit !ok}' || die "queue: the recommended option is not first"
  sed 's/^header: Name$/header: Namingtoolong/' "$RUN" > "$RUN.x" && mv "$RUN.x" "$RUN"
  cmd_queue | grep -q '^Q8 \[Namingto\] ' || die "queue: a hand-made long header was not cut to 8"
  cmd_queue | awk -F'[][]' '/^Q[0-9]+ \[/{ if (length($2) > 8) exit 1 }' || die "queue: a header over 8 characters"
  chain_status | grep -q '^## Decisions$' || die "chain status: no ## Decisions"

  # --- FINAL when nothing is dispatchable and nothing holds.
  for k in 5 6 7 8; do s=$(q_get "$k" state); case $s in answered|ruled) ;; *) cmd_answer "Q$k" --moot selftest >/dev/null ;; esac; done
  for k in 2 5; do cmd_answer "Q$k" --moot selftest >/dev/null; done
  for n in "$m5" "$m7" "$n8"; do cmd_stage "$n" x - bbb"$n"; done
  [ "$(chain_next | head -1)" = FINAL ] || die "chain next: want FINAL: $(chain_next)"

  # --- the W allocator: Q1, Q100 and Q999 in every state leave the next code as it was.
  d7="$d6/alloc"; mkdir -p "$d7"; git init -q "$d7"
  printf '%s\n' '### AAAB - stage 1 - x' > "$d7/run-1-a.md"
  w0=$(RELAY_NEXT_ID="$d7/nope.sh" alloc_code "$d7" 2>/dev/null)
  nid=$(find_next_id); p0=; [ -z "$nid" ] || p0=$(sh "$nid" --peek --runs "$d7" W 2>/dev/null)
  for k in 1 100 999; do for s in open asked answered ruled moot replanned same-as-Q1; do
    printf '%s\n' "### Q$k $s 2026-10-11T14:02Z" "parked: stage 9 (ZZZZ)" "replanned: stage 99 (ZZZY)" >> "$d7/run-1-a.md"
  done; done
  [ "$(RELAY_NEXT_ID="$d7/nope.sh" alloc_code "$d7" 2>/dev/null)" = "$w0" ] || die "alloc_code: Q headers moved the next W code"
  [ -z "$nid" ] || [ "$(sh "$nid" --peek --runs "$d7" W 2>/dev/null)" = "$p0" ] || die "next-id.sh: Q headers moved the next W code"

  # --- two parks at once get two Qs, under the lock.
  me="$HERE/${0##*/}"
  set +e
  RELAY_RUN="$RUN" sh "$me" park --ticket F20 --reason taste --question 'A?' --header A --option 'a | b | c' --option 'd | e | f' --default a --files y/a --stop none >/dev/null 2>&1 & p1=$!
  RELAY_RUN="$RUN" sh "$me" park --ticket F21 --reason taste --question 'B?' --header B --option 'a | b | c' --option 'd | e | f' --default a --files y/b --stop none >/dev/null 2>&1 & p2=$!
  wait $p1; r1=$?; wait $p2; r2=$?
  set -e
  [ "$r1" = 0 ] && [ "$r2" = 0 ] || die "park: two parallel parks exited $r1 and $r2"
  [ "$(grep -c '^### Q9 ' "$RUN")" = 1 ] && [ "$(grep -c '^### Q10 ' "$RUN")" = 1 ] || die "park: two parallel parks did not get Q9 and Q10 once each"
  [ ! -e "$RUN.lock" ] || die "marathon: left the lock behind"

  # --- F33 review (stage 68): one case per finding; each fails on the code
  # before the fix. Its own run, so the numbers above stay as they are.
  d8="$d6/review"; mkdir -p "$d8"; git init -q "$d8"
  DIR="$d8/.skillator"; RUN=""
  cmd_init TICKETS.md "review" r1 r2 r3 r4 r5 >/dev/null
  set -- "$DIR"/run-*.md; RUN=$1
  r1=$(sed -n 's/^| \([0-9]*\) | r1 |.*/\1/p' "$RUN"); r2=$((r1 + 1)); r3=$((r1 + 2)); r4=$((r1 + 3))
  chain_plan "$r1" --prompt-file "$d6/p" --tickets F40 --files a.py >/dev/null
  chain_plan "$r2" --prompt-file "$d6/p" --tickets F41 --files b.py --after "$r1" >/dev/null
  chain_plan "$r3" --prompt-file "$d6/p" --tickets AB12 --files c.py >/dev/null
  # review 3: an unlanded after: stage refuses the dispatch, as a holding Q does.
  no "review 3: dispatch past an unlanded after:" "waits on stage $r1 (after:)" chain_dispatch "$r2" --driver @cc-v
  # review 8: <n> is a number - `3.` was a regex that matched stage 33's block.
  cp "$RUN" "$d6/before"
  if (chain_edge "${r1%?}." --after "$r3" >/dev/null 2>&1); then die "review 8: chain edge took a non-numeric stage"; fi
  cmp -s "$d6/before" "$RUN" || die "review 8: a refused chain edge changed the run file"
  # A123 (b): chain plan and chain dispatch refuse a non-numeric <n> too.
  for _c in chain_plan chain_dispatch; do
    if ($_c . --prompt-file "$d6/p" --driver @cc-v >/dev/null 2>"$d6/err"); then die "A123: $_c took '.'"; fi
    grep -q "'.' is not a stage number" "$d6/err" || die "A123: $_c '.' not refused as a stage number: $(cat "$d6/err")"
  done
  cmp -s "$d6/before" "$RUN" || die "A123: a refused chain plan or dispatch changed the run file"
  # review 9: a two-letter ticket id (AB12) is a ticket id, as on the board.
  P3() { cmd_park --ticket AB12 --reason fact --question "$1" --header "$2" --option 'a | b | c' --option 'd | e | f' --default a --files z.py --stop none; }
  [ "$(P3 'Which key?' Key)" = Q1 ] || die "review: first park is not Q1"
  chain_next | grep -qx "IDLE $r3 Q1 blocks" || die "review 9: Q1 blocks AB12 and did not hold stage $r3 (tickets AB12): $(chain_next)"
  # review 4: keyed on the question too, among the decisions still holding.
  [ "$(P3 'Which key?' Key)" = Q1 ] || die "review 4: a repeat did not print the existing Q1"
  [ "$(P3 'Which port?' Port)" = Q2 ] || die "review 4: a second question on the same ticket returned the old Q"
  cmd_answer Q1 --moot 'ticket closed' >/dev/null
  [ "$(P3 'Which key?' Key)" = Q3 ] || die "review 4: the question parked again after Q1 went moot returned the closed Q1"
  # review 10: the header is measured trimmed, in characters.
  [ "$(P3 'Which env?' '  Format  ')" = Q4 ] && grep -qx 'header: Format' "$RUN" || die "review 10: a padded 6-character header was refused or stored untrimmed"
  U=$(printf '\303\234')
  [ "$(P3 "Which ${U}bersicht?" "${U}bersich")" = Q5 ] || die "review 10: an 8-character non-ASCII header was refused"
  no "review 10: a 9-character header" 'is 9 characters' P3 'Which user?' "${U}bersicht"
  # A123 (c): queue cuts the chip at 8 characters, not 8 bytes, so an
  # 8-character non-ASCII header shows whole - as on the ps1 side.
  cmd_queue | grep -q "^Q5 \[${U}bersich\] Which ${U}bersicht?  (" || die "A123: queue cut an 8-character non-ASCII header: $(cmd_queue | grep '^Q5 ')"
  # A122: ten rewrites leave a run file holding non-ASCII text byte for byte
  # as it was, timestamps aside (the ps1 twin re-encoded it on every write).
  a122() { LC_ALL=C sed 's/[0-9]\{4\}-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]Z/T/g' "$RUN"; }
  a122 > "$d6/a122"
  for _r in 1 2 3 4 5; do chain_hold 84 >/dev/null; chain_release >/dev/null; done
  a122 | cmp -s "$d6/a122" - || die "A122: 10 rewrites changed the bytes of a run file holding non-ASCII text"
  for k in 2 3 4 5; do cmd_answer "Q$k" --moot selftest >/dev/null; done
  # review 5: hold's next= is chain next's NEXT - not the failed first row.
  cmd_stage "$r1" '!'
  [ "$(chain_next | head -1)" = "NEXT $r3 $(code_of "$r3")" ] || die "review 5: want NEXT $r3: $(chain_next)"
  case "$(chain_hold 84)" in *" next=$r3") ;; *) die "review 5: chain hold did not name chain next's NEXT ($r3): $(hdr_hold)" ;; esac
  chain_release >/dev/null
  # review 2: nothing dispatchable is FINAL only when nothing is in flight and
  # nothing pending waits behind a failed stage.
  cmd_stage "$r3" x - ccc3333
  [ "$(chain_next | head -1 | cut -d' ' -f1-2)" = "BLOCKED 1" ] || die "review 2: a stage pending behind a failed one is not BLOCKED: $(chain_next)"
  chain_hold 84 >/dev/null
  [ "$(chain_next | head -1)" = "HOLD $(hdr_hold)" ] || die "review 2: BLOCKED under a hold is not HOLD: $(chain_next | head -1)"
  chain_release >/dev/null
  cmd_stage "$r1" '~'
  [ "$(chain_next | head -1 | cut -d' ' -f1-2)" = "WAIT 1" ] || die "review 2: a stage in flight is not WAIT: $(chain_next)"
  # review 1: a `>` row has landed only once the stage it names has.
  chain_plan "$r4" --prompt-file "$d6/p" --tickets F40 --files a.py >/dev/null
  cmd_stage "$r1" '>' - "stage $r4"
  out=$(chain_next)
  [ "$(printf '%s\n' "$out" | head -1)" = "NEXT $r4 $(code_of "$r4")" ] && printf '%s\n' "$out" | grep -qx "IDLE $r2 - after $r1" ||
    die "review 1: an after: on a re-planned stage was met before its replacement landed: $out"
  cmd_stage "$r4" x - ddd4444
  [ "$(chain_next | head -1)" = "NEXT $r2 $(code_of "$r2")" ] || die "review 1: the replacement landed and stage $r2 still waits: $(chain_next)"
  # review 6: list counts a closed `>` row as done.
  RUN_S=$RUN; RUN=""; cmd_list | grep -q ' 3/5 done' || die "review 6: list did not count the > row done: $(cmd_list | head -1)"; RUN=$RUN_S
  # review 7: --asks under an empty ## Decisions keeps the next section whole.
  RUN="$d8/asks.md"
  printf '%s\n' '## Chain' "driver: -${SEP}hold: -${SEP}mode: workflow" '## Decisions' '## Notes' 'asks: keep this note' '## Rulings' > "$RUN"
  cmd_queue --asks live >/dev/null
  grep -qx 'asks: keep this note' "$RUN" && [ "$(grep -c '^asks: live$' "$RUN")" = 1 ] ||
    die "review 7: queue --asks ate a line of the section after an empty ## Decisions: $(cat "$RUN")"
  RUN=$RUN_S
  [ ! -e "$RUN.lock" ] || die "review: left the lock behind"
  unset RELAY_LEVEL_CMD
}

# F284: commit & push TICKETS.md + run files (.md + .workflow.js) with
# ticket-style union merge and colliding run-ID renumbering.
cmd_publish() {
  _pb_id=; _pb_rem=origin
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --remote) [ "$#" -ge 2 ] || die "publish: --remote needs a value"; _pb_rem=$2; shift 2 ;;
      --remote=*) _pb_rem=${1#--remote=}; shift ;;
      -*) die "publish: unknown flag $1" ;;
      *) [ -z "$_pb_id" ] || die "usage: relay-morpheus.sh [<id>] publish [<id>] [--remote origin]"; _pb_id=$1; shift ;;
    esac
  done
  if [ -n "$_pb_id" ]; then
    RUN=$(resolve "$_pb_id") || die "no run matching '$_pb_id' - see: relay-morpheus.sh list"
  else
    need_run
  fi
  _pb_js="$HERE/publish-plan.mjs"
  [ -f "$_pb_js" ] || die "publish-plan.mjs not found beside relay-morpheus.sh"
  if ! command -v node >/dev/null 2>&1; then
    echo "note: run committed locally; push skipped (node not found)"
    return 0
  fi
  node "$_pb_js" --run "$RUN" --remote "$_pb_rem"
}

c="${1:-}"; [ "$#" -gt 0 ] && shift || true

# An id may lead: `relay-morpheus.sh 3 status`. Checked before the command names so
# a run can never be shadowed by one.
case "$c" in
  [Rr][Uu][Nn]-*|[0-9]*)
    if f=$(resolve "$c"); then RUN="$f"; c="${1:-status}"; [ "$#" -gt 0 ] && shift || true; fi
    ;;
esac

case "$c" in
  list)      cmd_list ;;
  resume)    cmd_resume "$@" ;;
  init)      cmd_init "$@" ;;
  board)     cmd_board "$@" ;;
  queue-run) cmd_queue_run "$@" ;;
  push-pending) cmd_push_pending "$@" ;;
  land)      cmd_land "$@" ;;
  away)      cmd_away "$@" ;;
  add)       cmd_add "$@" ;;
  stage)     cmd_stage "$@" ;;
  heartbeat) cmd_heartbeat "$@" ;;
  status)    cmd_status "$@" ;;
  report)    cmd_report "$@" ;;
  orphans)   cmd_orphans "$@" ;;
  chain)     cmd_chain "$@" ;;
  selftest)  cmd_selftest ;;
  park)      cmd_park "$@" ;;
  answer)    cmd_answer "$@" ;;
  queue)     cmd_queue "$@" ;;
  owner)     cmd_owner "$@" ;;
  publish)   cmd_publish "$@" ;;
  watchdog)  cmd_watchdog "$@" ;;
  *) sed -n '2,72p' "$0" >&2; exit 1 ;;
esac
