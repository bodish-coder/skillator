#!/bin/sh
# peers-uhura (F276) launcher: node peers.mjs with the arguments as given. Same as peers.ps1.
#   sh peers.sh <who|inbox|send|lease|unlease|check|beat|end|trust|post|whoami> ...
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
n=''
set -f; o=$IFS; IFS=:
for p in $PATH; do   # A151: an absolute PATH entry outside both trees
  case $p in /*) ;; *) continue ;; esac
  case $p/ in "${top%/}"/*) continue ;; esac
  [ -n "$own" ] && case $p/ in "${own%/}"/*) continue ;; esac
  if [ -f "$p/node" ] && [ -x "$p/node" ]; then n=$p/node; break; fi
done
IFS=$o; set +f
[ -n "$n" ] || { echo 'peers: node (>= 20) is not on PATH' >&2; exit 2; }
if [ "${1:-}" = selftest ]; then
  "$n" --test "$here/peers.test.mjs" > /dev/null 2>&1 || { echo 'FAIL: peers.test.mjs' >&2; exit 1; }
  w=$(SKILLATOR_SESSION=@cx-test1 "$n" "$here/peers.mjs" whoami --cwd "$here")
  [ "$w" = '@cx-test1 codex env' ] || { echo "FAIL: whoami through the launcher: $w" >&2; exit 1; }
  w=$(SKILLATOR_PEERS=off sh "$0" who)
  [ "$w" = 'peers: off' ] || { echo "FAIL: off: $w" >&2; exit 1; }
  SKILLATOR_SESSION=nodash "$n" "$here/peers.mjs" whoami --cwd "$here" > /dev/null 2>&1; c=$?
  [ "$c" = 2 ] || { echo "FAIL: exit code not passed through: $c" >&2; exit 1; }
  # A151: a node in a PATH entry inside the repo is never chosen
  # - even when run from a subfolder holding a planted nested .git (an empty file)
  t=$(top_of "$here")/.peers-selftest-$$; s=$(top_of "$here")/.peers-selftest-nest-$$
  mkdir -p "$t" "$s" && printf '#!/bin/sh\necho planted\n' > "$t/node" && chmod +x "$t/node" && : > "$s/.git"
  w=$(cd "$here" && SKILLATOR_SESSION=@cx-test1 PATH="$t:$PATH" sh "$here/peers.sh" whoami --cwd "$here" 2>&1)
  v=$(cd "$s" && SKILLATOR_SESSION=@cx-test1 PATH="$t:$PATH" sh "$here/peers.sh" whoami --cwd "$here" 2>&1)
  rm -rf "$t" "$s"
  [ "$w" = '@cx-test1 codex env' ] || { echo "FAIL: repo-planted node chosen: $w" >&2; exit 1; }
  [ "$v" = '@cx-test1 codex env' ] || { echo "FAIL: repo-planted node chosen below a nested .git: $v" >&2; exit 1; }
  # a .git in HOME (dotfiles) is no boundary: from a repo under HOME, the top is that repo
  f=$(top_of "$here")/.peers-selftest-home-$$
  mkdir -p "$f/inner/sub" && : > "$f/.git" && : > "$f/inner/.git"
  v=$(HOME=$f; top_of "$f/inner/sub")
  rm -rf "$f"
  [ "$v" = "$f/inner" ] || { echo "FAIL: home .git taken as the repo top: $v" >&2; exit 1; }
  echo ok; exit 0
fi
exec "$n" "$here/peers.mjs" "$@"
