#!/bin/sh
# peers-uhura (F276) launcher: node peers.mjs with the arguments as given. Same as peers.ps1.
#   sh peers.sh <join|who|inbox|send|lease|unlease|check|beat|end|trust|post|whoami> ...
#   sh peers.sh inbox --if-due 60   (F278) silent unless 60 s since this session's last check and unread exist
#   sh peers.sh selftest     node --test peers.test.mjs, then the launcher checks; prints ok
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
[ "${SKILLATOR_PEERS:-}" = off ] && [ "${1:-}" != selftest ] && { echo 'peers: off'; exit 0; }
# the repo top: the OUTERMOST directory up from $1 holding a .git entry (dir or file), else
# empty - so a planted nested .git cannot shrink the tree. From inside $HOME the walk stops
# below it: a $HOME/.git (dotfiles) is no boundary - who can write it owns the account anyway.
# A filesystem walk, not git: a git found by an unfiltered PATH lookup could be repo-planted.
top_of() {
  d=$1; r=''; h=${HOME%/}
  [ -n "$h" ] && case $1/ in "$h"/*) ;; *) h='' ;; esac
  while :; do
    [ -n "$h" ] && [ "${d%/}" = "$h" ] && { echo "$r"; return; }
    [ -e "${d%/}/.git" ] && r=$d
    case $d in /|'') echo "$r"; return ;; esac
    d=$(dirname -- "$d")
  done
}
top=$(top_of "$(pwd)"); [ -n "$top" ] || top=$(pwd)   # Git Bash form (/c/...), as PATH entries are
own=$(top_of "$here")   # the launcher's own repo, if any
# A151: the first node in an absolute PATH entry outside both trees. An entry with a `.`
# or `..` segment or a `//` is untrusted, like a relative one. On case-insensitive file
# systems (MSYS/Cygwin, macOS) the compare is case-folded: once over top, own and PATH
# together, the original entry kept for the -x check. Same rule as hooks/peers-hook.sh.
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
  p=${rest%%:*}; rest=${rest#*:}; lq=${lrest%%:*}; lrest=${lrest#*:}
  case $p in /*) ;; *) continue ;; esac
  case $p in *//*) continue ;; esac
  case $p/ in */./*|*/../*) continue ;; esac
  case ${lq%/}/ in "$lt"/*) continue ;; esac
  [ -n "$lo" ] && case ${lq%/}/ in "$lo"/*) continue ;; esac
  if [ -f "$p/node" ] && [ -x "$p/node" ]; then n=$p/node; break; fi
done
[ -n "$n" ] || { echo 'peers: node (>= 20) is not on PATH' >&2; exit 2; }
if [ "${1:-}" = selftest ]; then
  "$n" --test "$here/peers.test.mjs" > /dev/null 2>&1 || { echo 'FAIL: peers.test.mjs' >&2; exit 1; }
  w=$(SKILLATOR_SESSION=@cx-test1 "$n" "$here/peers.mjs" whoami --cwd "$here")
  [ "$w" = '@cx-test1 codex env' ] || { echo "FAIL: whoami through the launcher: $w" >&2; exit 1; }
  w=$(SKILLATOR_PEERS=off sh "$0" who)
  [ "$w" = 'peers: off' ] || { echo "FAIL: off: $w" >&2; exit 1; }
  SKILLATOR_SESSION=nodash "$n" "$here/peers.mjs" whoami --cwd "$here" > /dev/null 2>&1; c=$?
  [ "$c" = 2 ] || { echo "FAIL: exit code not passed through: $c" >&2; exit 1; }
  SKILLATOR_SESSION=@cx-test1 sh "$0" inbox --if-due x --cwd "$here" > /dev/null 2>&1; c=$?
  [ "$c" = 2 ] || { echo "FAIL: --if-due not passed through: $c" >&2; exit 1; }
  # A151: a node in a PATH entry inside the repo is never chosen
  # - even when run from a subfolder holding a planted nested .git (an empty file)
  t=$(top_of "$here")/.peers-selftest-$$; s=$(top_of "$here")/.peers-selftest-nest-$$
  mkdir -p "$t" "$s" && printf '#!/bin/sh\necho planted\n' > "$t/node" && chmod +x "$t/node" && : > "$s/.git"
  w=$(cd "$here" && SKILLATOR_SESSION=@cx-test1 PATH="$t:$PATH" sh "$here/peers.sh" whoami --cwd "$here" 2>&1)
  v=$(cd "$s" && SKILLATOR_SESSION=@cx-test1 PATH="$t:$PATH" sh "$here/peers.sh" whoami --cwd "$here" 2>&1)
  # ... nor through an entry with a `.`/`..` segment, nor (case-insensitive file systems)
  # one that differs from the repo top only in case
  tt=$(top_of "$here"); pp=${tt%/*}
  x=$(cd "$here" && SKILLATOR_SESSION=@cx-test1 PATH="$pp/../${pp##*/}/${tt##*/}/${t##*/}:$tt/./${t##*/}:$PATH" sh "$here/peers.sh" whoami --cwd "$here" 2>&1)
  uc=$(printf '%s' "$t" | tr a-z A-Z); y='@cx-test1 codex env'
  [ -f "$uc/node" ] && y=$(cd "$here" && SKILLATOR_SESSION=@cx-test1 PATH="$uc:$PATH" sh "$here/peers.sh" whoami --cwd "$here" 2>&1)
  rm -rf "$t" "$s"
  [ "$x" = '@cx-test1 codex env' ] || { echo "FAIL: repo-planted node chosen via a dot-segment PATH entry: $x" >&2; exit 1; }
  [ "$y" = '@cx-test1 codex env' ] || { echo "FAIL: repo-planted node chosen via a case-variant PATH entry: $y" >&2; exit 1; }
  [ "$w" = '@cx-test1 codex env' ] || { echo "FAIL: repo-planted node chosen: $w" >&2; exit 1; }
  [ "$v" = '@cx-test1 codex env' ] || { echo "FAIL: repo-planted node chosen below a nested .git: $v" >&2; exit 1; }
  # a .git in HOME (dotfiles) is no boundary: from a repo under HOME, the top is that repo
  f=$(top_of "$here")/.peers-selftest-home-$$
  mkdir -p "$f/inner/sub" && : > "$f/.git" && : > "$f/inner/.git"
  v=$(HOME=$f; top_of "$f/inner/sub")
  rm -rf "$f"
  [ "$v" = "$f/inner" ] || { echo "FAIL: home .git taken as the repo top: $v" >&2; exit 1; }
  sh -n "$here/keepalive.sh" || { echo 'FAIL: keepalive.sh syntax' >&2; exit 1; }
  echo ok; exit 0
fi
exec "$n" "$here/peers.mjs" "$@"
