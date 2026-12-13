#!/bin/sh
# peers-uhura F278 keepalive: one per session code, started detached by peers.mjs (ensureKeepalive).
#   keepalive.sh <ka> <beat> <nonce> <hostPid> <image> <interval> <sleep> <probe|-> <node> <mjs> <code> <top>
# Every <interval> s: exit silently unless <ka>'s first line is still our nonce (ended, or a newer
# keepalive took over); beat <beat> while the host CLI process lives; once it is gone, run
# `peers.mjs keepalive-exit` (marks the record ended) and exit - never outlives the host by more
# than one interval. Never reads the watchdog hold: it beats through one. No file text is ever run -
# <ka> line 1 is only compared. Externals are absolute paths from peers.mjs (A273); no UNC (A275).
# <probe> is tasklist.exe on Windows (Git Bash's kill -0 takes MSYS pids, not Windows pids); the
# image name in its answer guards against pid reuse. `-` = POSIX kill -0.
[ $# -eq 12 ] || exit 2
ka=$1 bt=$2 nonce=$3 hpid=$4 img=$5 iv=$6 slp=$7 probe=$8 node=$9
shift 9
mjs=$1 code=$2 top=$3
case $nonce in ????????????????) ;; *) exit 2 ;; esac
case $nonce in *[!0-9a-f]*) exit 2 ;; esac
case $hpid in ''|*[!0-9]*) exit 2 ;; esac
case $iv in ''|*[!0-9]*) exit 2 ;; esac
case $code in ''|*[!a-z0-9_-]*) exit 2 ;; esac
case $img in ''|*[!A-Za-z0-9._\ -]*) exit 2 ;; esac
for a in "$ka" "$bt" "$slp" "$node" "$mjs" "$top"; do case $a in ''|//*|\\\\*) exit 2 ;; esac; done
case $probe in -|[A-Za-z]:/*) ;; *) exit 2 ;; esac
up() {
  if [ "$probe" = - ]; then kill -0 "$hpid" 2>/dev/null; return; fi
  o=$("$probe" /FI "PID eq $hpid" /FO CSV /NH 2>/dev/null) || return 1
  case $o in *"\"$img\",\"$hpid\","*) return 0 ;; esac
  return 1
}
while :; do
  "$slp" "$iv" || exit 0
  l=''
  [ -f "$ka" ] && IFS= read -r l < "$ka"
  [ "$l" = "$nonce" ] || exit 0
  if up; then printf '%s\n' "$nonce" > "$bt" 2>/dev/null; continue; fi
  "$node" "$mjs" keepalive-exit "$code" "$nonce" --cwd "$top" > /dev/null 2>&1
  exit 0
done
