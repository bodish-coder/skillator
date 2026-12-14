#!/bin/sh
# skillator plugin, F276 peers-uhura: one launcher for the five peer hooks
# (session-start | prompt | pre-edit | stop | session-end). Shell builtins until there is
# work: off (SKILLATOR_PEERS=off), no repo, or the event's file missing -> silent, exit 0.
# Then peers.mjs hook <event> reads the event on stdin (exec keeps it). Never blocks a
# prompt or a tool: peers.mjs prints no decision, and any failure is silent.
# F278: session-start may start the session's keepalive (one process walk, so a 20 s
# timeout); prompt and stop only respawn a dead one, never walk.
[ "${SKILLATOR_PEERS:-}" = off ] && exit 0
ev=${1:-}
case $ev in session-start|prompt|pre-edit|stop|session-end) ;; *) exit 0 ;; esac
cr=$(printf '\r')
d=$PWD
c=''
# A275: a gitdir or commondir naming a UNC path (two leading slashes, before or after it is
# joined) is refused before it is touched - a share can leak the NTLM hash - and the git
# dirs used must hold a HEAD file. Refused: peers off for this cwd, silent.
while [ -n "$d" ]; do
  if [ -d "$d/.git" ]; then c="$d/.git"; [ -f "$c/HEAD" ] || exit 0; break; fi
  if [ -f "$d/.git" ]; then
    IFS= read -r l < "$d/.git" || exit 0
    l=${l%"$cr"}
    g=${l#gitdir: }
    case $g in [\\/][\\/]*) exit 0 ;; esac
    case $g in /*|[A-Za-z]:*) ;; *) g="$d/$g" ;; esac
    case $g in [\\/][\\/]*) exit 0 ;; esac
    [ -f "$g/HEAD" ] || exit 0
    if [ -f "$g/commondir" ]; then
      IFS= read -r cd < "$g/commondir" || exit 0
      cd=${cd%"$cr"}
      case $cd in ''|[\\/][\\/]*) exit 0 ;; esac
      case $cd in /*|[A-Za-z]:*) c=$cd ;; *) c="$g/$cd" ;; esac
      case $c in [\\/][\\/]*) exit 0 ;; esac
      [ -f "$c/HEAD" ] || exit 0
    else
      c=$g
    fi
    break
  fi
  n=${d%/*}
  [ "$n" = "$d" ] && exit 0
  d=$n
done
[ -n "$c" ] || exit 0
p="$c/skillator/peers"
case $ev in
  prompt) [ -f "$p/bus.jsonl" ] || exit 0 ;;
  pre-edit|stop|session-end) [ -d "$p/live" ] || exit 0 ;;
esac
# The repo top for A151, as the peers.sh launcher (b9ffde7) finds it: the OUTERMOST
# directory up from $1 holding a .git entry, so a planted nested .git cannot shrink the
# tree; from inside $HOME the walk stops below it (a dotfiles $HOME/.git is no boundary).
# Builtins only (sets t): this runs on every prompt.
top_of() {
  w=${1%/}; t=''; h=${HOME%/}
  [ -n "$h" ] && case $w/ in "$h"/*) ;; *) h='' ;; esac
  while :; do
    [ -n "$h" ] && [ "$w" = "$h" ] && return 0
    [ -e "$w/.git" ] && t=$w
    n=${w%/*}
    [ "$n" = "$w" ] && return 0
    [ -z "$w" ] && return 0
    w=$n
  done
}
top_of "$PWD"; top=${t:-$d}
# the plugin's own tree (a marketplace clone is a git repo): its top is excluded too
case $0 in */*|*\\*) hd=${0%[\\/]*} ;; *) hd=. ;; esac   # C:\...\hooks\x.sh on Windows
here=$PWD
cd -- "$hd/../skills/peers-uhura/scripts" 2>/dev/null || exit 0
sd=$PWD
cd -- "$here" 2>/dev/null || exit 0
top_of "$sd"; own=$t
# A151: the first node in an absolute PATH entry outside both trees. An entry with a `.`
# or `..` segment or a `//` is untrusted, like a relative one. On case-insensitive file
# systems (MSYS/Cygwin, macOS) the compare is case-folded: once over top, own and PATH
# together, the original entry kept for the -x check. (A symlinked entry pointing into the
# repo is not resolved - a residual.)
case ${OSTYPE:-}${MSYSTEM:+msys} in
  *msys*|*cygwin*|darwin*) f=1 ;;
  '') case $(uname -s 2>/dev/null) in MINGW*|MSYS*|CYGWIN*|Darwin) f=1 ;; *) f='' ;; esac ;;
  *) f='' ;;
esac
nl='
'
if [ -n "$f" ]; then
  l=${top%/}$nl${own%/}$nl$PATH
  # bash 4+ (Git Bash's sh) folds with no process; else one tr (macOS bash 3.2, others)
  if [ "${BASH_VERSINFO:-0}" -ge 4 ] 2>/dev/null; then eval 'l=${l,,}'; else l=$(printf '%s' "$l" | tr A-Z a-z); fi
  lt=${l%%"$nl"*}; l=${l#*"$nl"}; lo=${l%%"$nl"*}; lp=${l#*"$nl"}
else
  lt=${top%/}; lo=${own%/}; lp=$PATH
fi
n=''
rest=$PATH:; lrest=$lp:
while [ -n "$rest" ]; do
  q=${rest%%:*}; rest=${rest#*:}; lq=${lrest%%:*}; lrest=${lrest#*:}
  case $q in /*) ;; *) continue ;; esac
  case $q in *//*) continue ;; esac
  case $q/ in */./*|*/../*) continue ;; esac
  case ${lq%/}/ in "$lt"/*) continue ;; esac
  [ -n "$lo" ] && case ${lq%/}/ in "$lo"/*) continue ;; esac
  if [ -f "$q/node" ] && [ -x "$q/node" ]; then n=$q/node; break; fi
done
[ -n "$n" ] || exit 0
# F279: the shift orchestrator ticks on Stop only while orchestrate.json exists and its
# tick.stamp is 2+ minutes old - file tests here, no node otherwise. Detached, stdin closed
# (the event JSON is peers.mjs's), output dropped; any failure is silent.
if [ "$ev" = stop ] && [ -f "$c/skillator/shift-cortana/orchestrate.json" ]; then
  ts="$c/skillator/shift-cortana/tick.stamp"
  # /usr/bin/find by path: a PATH `find` can be Windows find.exe. Without it the tick
  # is spawned and rate-limits itself (shift.mjs tick reads the stamp too).
  fresh=''
  if [ -x /usr/bin/find ] && [ -f "$ts" ]; then fresh=$(/usr/bin/find "$ts" -mmin -2 2>/dev/null); fi
  if [ -z "$fresh" ]; then
    "$n" "$sd/../../shift-cortana/scripts/shift.mjs" tick </dev/null >/dev/null 2>&1 &
  fi
fi
exec "$n" "$sd/peers.mjs" hook "$ev"
