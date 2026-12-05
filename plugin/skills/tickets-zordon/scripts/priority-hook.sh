#!/bin/sh
# priority-hook.sh - F247: a git pre-commit step that ranks the ticket rows a commit adds to
# TICKETS.md without a [priority:] tag (queue-jarvis `auto log <IDs>`: priority rules, else
# `[priority: P3] [priority-rule: default]`), then re-stages TICKETS.md. Installed by
# `ticket-meta hook install` as <hooks>/skillator-priority-hook.sh.
# It never blocks a commit (always exit 0), stages nothing but TICKETS.md, and only when
# TICKETS.md had no unstaged edits. SKILLATOR_PRIORITY_HOOK=off skips it.

[ "${SKILLATOR_PRIORITY_HOOK:-}" = off ] && exit 0
say() { echo "skillator priority hook: $*" >&2; }

top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$top" 2>/dev/null || exit 0
mark=$(unset GIT_INDEX_FILE; git rev-parse --git-path skillator-restage 2>/dev/null) || exit 0
if [ "${1:-}" = post ]; then
  # post-commit: only after a path-only commit that carried the ranked board, and only if the
  # working copy is still exactly that blob (so no later edit is swept in)
  [ -f "$mark" ] || exit 0
  h=$(cat "$mark"); rm -f "$mark"
  [ -n "$h" ] && [ "$(git rev-parse HEAD:TICKETS.md 2>/dev/null)" = "$h" ] \
    && [ "$(git hash-object TICKETS.md 2>/dev/null)" = "$h" ] \
    && git add -- TICKETS.md > /dev/null 2>&1
  exit 0
fi
rm -f "$mark"
git diff --cached --quiet -- TICKETS.md 2>/dev/null && exit 0

# open rows: ' ' ~ c ! ? % ^ ; IDs as ticket-meta's norm_id accepts
ids_of() {
  awk -v want_unranked="$1" '/^- \[[ ~c!?%^]\] [A-Za-z][A-Za-z]?[A-Za-z]?[0-9]+[a-z]? / {
    id = substr($0, 7); sub(/ .*/, "", id)
    if (want_unranked == 1 && index($0, "[priority:") > 0) next
    print id }'
}
all_of() {
  awk '/^- \[.\] [A-Za-z][A-Za-z]?[A-Za-z]?[0-9]+[a-z]? / { id = substr($0, 7); sub(/ .*/, "", id); print id }'
}
cand=$(git show :TICKETS.md 2>/dev/null | tr -d '\r' | ids_of 1)
[ -n "$cand" ] || exit 0
old=$(git show HEAD:TICKETS.md 2>/dev/null | tr -d '\r' | all_of | tr '\n' ' ')
ids=''
for i in $cand; do
  case " $old " in *" $i "*) ;; *) ids="$ids $i" ;; esac
done
ids=${ids# }
[ -n "$ids" ] || exit 0

# Never a queue.mjs from the repo's working tree (a repo could carry its own and get it run on
# every commit): $SKILLATOR_QUEUE_MJS is the explicit opt-in, else the installed copies only.
q=''
[ -n "${SKILLATOR_QUEUE_MJS:-}" ] && [ -f "$SKILLATOR_QUEUE_MJS" ] && q=$SKILLATOR_QUEUE_MJS
if [ -z "$q" ]; then
  q=$(for p in "$HOME"/.claude*/plugins/cache/*/skillator/*/skills/queue-jarvis/scripts/queue.mjs; do
        [ -f "$p" ] || continue
        v=${p%/skills/queue-jarvis/*}; v=${v##*/}
        printf '%s %s\n' "$v" "$p"
      done | sort -V -k1,1 | tail -n 1 | cut -d' ' -f2-)
fi
if [ -z "$q" ]; then
  for p in "$HOME/.codex/skills" "$HOME/.cursor/skills" "$HOME/.pi/agent/skills" "$HOME/.config/opencode/skills"; do
    [ -f "$p/queue-jarvis/scripts/queue.mjs" ] && { q=$p/queue-jarvis/scripts/queue.mjs; break; }
  done
fi
if [ -z "$q" ]; then say "queue.mjs not found - $ids left unranked"; exit 0; fi
command -v node > /dev/null 2>&1 || { say "node not found - $ids left unranked"; exit 0; }

if ! git diff --quiet -- TICKETS.md 2>/dev/null; then
  say "TICKETS.md has unstaged edits - run: node $q auto log $ids"
  exit 0
fi

# shellcheck disable=SC2086
if out=$(node "$q" --current-worktree auto log $ids 2>&1); then
  [ -z "$out" ] || printf '%s\n' "$out" | tr -d '\r'
  git add -- TICKETS.md > /dev/null 2>&1 || say "could not re-stage TICKETS.md"
  # a path-only commit (commit -o / commit -- <path>) runs us with a temporary GIT_INDEX_FILE and
  # holds the real index locked, so it cannot be re-staged now: leave the ranked blob's hash for
  # the post-commit step (`post`), which stages TICKETS.md once the commit carries that blob
  if [ -n "${GIT_INDEX_FILE:-}" ]; then
    real=$(unset GIT_INDEX_FILE; git rev-parse --git-path index 2>/dev/null)   # with it set, git answers with it
    if [ -n "$real" ] && [ "$real" != "$GIT_INDEX_FILE" ] && ! [ "$real" -ef "$GIT_INDEX_FILE" ]; then
      git hash-object TICKETS.md > "$mark" 2>/dev/null || rm -f "$mark"
    fi
  fi
else
  say "auto log failed ($(printf '%s' "$out" | tr '\r\n' '  ')) - $ids left unranked"
fi
exit 0
