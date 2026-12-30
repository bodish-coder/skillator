# board-lock.sh - the board lock for the sh tools beside it (A307): sourced by archive-tickets.sh and
# renumber-tickets.sh, never run. The functions are ticket-meta.sh's own, line for line (it must also
# work without this folder); tests/board-writers-a307.test.mjs keeps the two in step. The rule: LOCK_BOARD_S in
# relay-morpheus.sh. The caller has die(), unlocks on EXIT, and does not use the names w, h and deadline.
LOCKF='' LOCK_ME='' BOARD_WAS=''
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
