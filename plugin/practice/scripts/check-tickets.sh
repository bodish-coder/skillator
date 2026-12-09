#!/bin/sh
# TICKETS.md integrity. The board is append-only and merged by git, so the two
# ways it goes wrong are both merge artefacts, plus one content check:
#   1. Duplicate IDs - two branches allocated the same number, the conflict was
#      resolved by keeping both sides, and nothing noticed. An ID that means two
#      things is worse than a missing ticket: "do A43" is now ambiguous forever.
#   2. Conflict markers committed into the file.
#   3. A closed ([x]) row whose line still ends in a bare "Plan: S<n>" pointer
#      with no outcome ever recorded - the ticket says a plan ran, but never
#      says what happened when it did (A78).
#   4. A warning only (A156): an open line whose title is over 60 characters
#      or empty.
# The archive beside the board (<board without .md>-archive.md, written by
# archive-tickets.sh - F27) is checked with it: an ID in both files, or twice
# in the archive, is a duplicate too.
# Run before a merge commit and before pushing a board change:
#   sh practice/scripts/check-tickets.sh [path/to/TICKETS.md]   (default: the
#     current git repo's top-level TICKETS.md, else ./TICKETS.md - A92)
#   sh practice/scripts/check-tickets.sh --selftest
set -e

die() { echo "FAIL: $1" >&2; exit 1; }

run_selftest() {
  stmp=$(mktemp -d)
  trap 'rm -rf "$stmp"' EXIT

  # Failing case: [x] ticket ends in a bare Plan: S<n> pointer, no outcome.
  cat > "$stmp/bad.md" <<'EOF'
# Board

- [x] A1 - some ticket that got closed. Plan: S3
EOF
  if sh "$0" "$stmp/bad.md" >"$stmp/bad.out" 2>&1; then
    echo "SELFTEST FAIL: bare Plan pointer on a [x] row did not fail" >&2
    cat "$stmp/bad.out" >&2
    exit 1
  fi
  grep -q 'bare Plan pointer' "$stmp/bad.out" || {
    echo "SELFTEST FAIL: wrong failure reason for bare Plan pointer" >&2
    cat "$stmp/bad.out" >&2
    exit 1
  }

  # Passing case: same shape, but an outcome is recorded after the pointer.
  cat > "$stmp/good.md" <<'EOF'
# Board

- [x] A1 - some ticket that got closed. Plan: S3. Shipped as designed, GREEN.
EOF
  if ! sh "$0" "$stmp/good.md" >"$stmp/good.out" 2>&1; then
    echo "SELFTEST FAIL: [x] row with a recorded outcome after Plan: S<n> failed" >&2
    cat "$stmp/good.out" >&2
    exit 1
  fi

  # Passing case: a bare Plan pointer on a still-open ([~]) ticket is fine -
  # the check only cares once the ticket claims to be done.
  cat > "$stmp/open.md" <<'EOF'
# Board

- [~] A2 - in progress. Plan: S4
EOF
  if ! sh "$0" "$stmp/open.md" >"$stmp/open.out" 2>&1; then
    echo "SELFTEST FAIL: open ([~]) ticket with a bare Plan pointer was wrongly failed" >&2
    cat "$stmp/open.out" >&2
    exit 1
  fi

  # Failing case: only a trailing attribution tag after the pointer still
  # counts as no outcome recorded.
  cat > "$stmp/tag.md" <<'EOF'
# Board

- [x] A3 - closed with only an attribution tag. Plan: S5 (claude-opus-5 2026-09-22)
EOF
  if sh "$0" "$stmp/tag.md" >"$stmp/tag.out" 2>&1; then
    echo "SELFTEST FAIL: bare Plan pointer followed only by a tag did not fail" >&2
    cat "$stmp/tag.out" >&2
    exit 1
  fi

  # F45: [?] (decide) is a ticket state like any other: a board with
  # one passes, it is open (a bare Plan pointer on it is fine), and its ID
  # still counts toward duplicates.
  printf '# Board\n\n- [?] A6 - waiting on a decision [decide: @asha]. Plan: S4\n- [ ] A7 - open\n' > "$stmp/q.md"
  sh "$0" "$stmp/q.md" >"$stmp/q.out" 2>&1 || {
    echo "SELFTEST FAIL: a board with a [?] line failed" >&2; cat "$stmp/q.out" >&2; exit 1; }
  grep -q '2 ticket IDs' "$stmp/q.out" || {
    echo "SELFTEST FAIL: [?] line not counted as a ticket" >&2; cat "$stmp/q.out" >&2; exit 1; }
  printf -- '- [?] A7 - same number, decide\n' >> "$stmp/q.md"
  if sh "$0" "$stmp/q.md" >/dev/null 2>&1; then
    echo "SELFTEST FAIL: a [?] line duplicating an ID passed" >&2; exit 1
  fi

  # F62: [%] (testing: built, waiting on a test result) likewise - it passes, it
  # is open, and its ID counts toward duplicates.
  printf '# Board\n\n- [%%] A8 - built, under test (testing: a live check). Plan: S4\n- [ ] A9 - open\n' > "$stmp/t.md"
  sh "$0" "$stmp/t.md" >"$stmp/t.out" 2>&1 || {
    echo "SELFTEST FAIL: a board with a [%] line failed" >&2; cat "$stmp/t.out" >&2; exit 1; }
  grep -q '2 ticket IDs' "$stmp/t.out" || {
    echo "SELFTEST FAIL: [%] line not counted as a ticket" >&2; cat "$stmp/t.out" >&2; exit 1; }
  # F218: a legacy [v] line (no box writes it now) reads as [%] - it still counts toward duplicates
  printf -- '- [v] A9 - same number, legacy verified\n' >> "$stmp/t.md"
  if sh "$0" "$stmp/t.md" >/dev/null 2>&1; then
    echo "SELFTEST FAIL: a legacy [v] line duplicating an ID passed" >&2; exit 1
  fi
  # F207: [^] (live testing) likewise - it passes, is open, counts toward duplicates, and its title is checked like any open line's.
  # F262: [b] (bench testing) is open the same way, between dev testing and live testing.
  printf '# Board\n\n- [^] A8 - built, in live test [live-tester: @asha]\n- [ ] A9 - open\n' > "$stmp/l.md"
  sh "$0" "$stmp/l.md" >"$stmp/l.out" 2>&1 || {
    echo "SELFTEST FAIL: a board with a [^] line failed" >&2; cat "$stmp/l.out" >&2; exit 1; }
  grep -q '2 ticket IDs' "$stmp/l.out" || {
    echo "SELFTEST FAIL: [^] line not counted as a ticket" >&2; cat "$stmp/l.out" >&2; exit 1; }
  printf '# Board\n\n- [^] A8 - %061d [live-tester: @asha]\n' 0 > "$stmp/lw.md"
  sh "$0" "$stmp/lw.md" 2>&1 | grep -q 'WARN: A8 title is 61 characters' || {
    echo "SELFTEST FAIL: a [^] line's 61-character title drew no warning" >&2; exit 1; }
  printf '# Board\n\n- [b] A8 - on the rig [bench-tester: @ben]\n- [ ] A9 - open\n' > "$stmp/b.md"
  sh "$0" "$stmp/b.md" >"$stmp/b.out" 2>&1 || {
    echo "SELFTEST FAIL: a board with a [b] line failed" >&2; cat "$stmp/b.out" >&2; exit 1; }
  grep -q '2 ticket IDs' "$stmp/b.out" || {
    echo "SELFTEST FAIL: [b] line not counted as a ticket" >&2; cat "$stmp/b.out" >&2; exit 1; }
  # F216: [c] (coded) likewise - it passes, is open, counts as a ticket; [decide-from:] is not title text
  printf '# Board\n\n- [c] A8 - built, landed [decide-from: ~]\n- [ ] A9 - open\n' > "$stmp/c.md"
  sh "$0" "$stmp/c.md" >"$stmp/c.out" 2>&1 || {
    echo "SELFTEST FAIL: a board with a [c] line failed" >&2; cat "$stmp/c.out" >&2; exit 1; }
  grep -q '2 ticket IDs' "$stmp/c.out" || {
    echo "SELFTEST FAIL: [c] line not counted as a ticket" >&2; cat "$stmp/c.out" >&2; exit 1; }
  printf '# Board\n\n- [c] A8 - %061d [decide-from: ~]\n' 0 > "$stmp/cw.md"
  sh "$0" "$stmp/cw.md" 2>&1 | grep -q 'WARN: A8 title is 61 characters' || {
    echo "SELFTEST FAIL: a [c] line's 61-character title drew no warning" >&2; exit 1; }

  # A92: with no argument the board is the current git repo's top-level
  # TICKETS.md (from a subdirectory too), else the current directory's -
  # never the board beside this script.
  self=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/$(basename -- "$0")
  mkdir -p "$stmp/repo/sub/deeper" "$stmp/nogit"
  printf '# Board\n\n- [ ] Z1 - the repo board\n' > "$stmp/repo/TICKETS.md"
  printf '# Board\n\n- [ ] Y1 - a stray board in a subdir\n' > "$stmp/repo/sub/TICKETS.md"
  git -C "$stmp/repo" init -q || { echo "SELFTEST FAIL: git init" >&2; exit 1; }
  out=$(cd "$stmp/repo/sub/deeper" && GIT_CEILING_DIRECTORIES="$stmp" sh "$self" 2>&1) || {
    echo "SELFTEST FAIL: default board inside a git repo failed: $out" >&2; exit 1; }
  case "$out" in
    *"/repo/TICKETS.md,"*) ;;
    *) echo "SELFTEST FAIL: default board is not the git top-level's: $out" >&2; exit 1 ;;
  esac
  printf '# Board\n\n- [ ] X1 - outside git\n' > "$stmp/nogit/TICKETS.md"
  out=$(cd "$stmp/nogit" && GIT_CEILING_DIRECTORIES="$stmp" sh "$self" 2>&1) || {
    echo "SELFTEST FAIL: default board outside git failed: $out" >&2; exit 1; }
  case "$out" in
    *"/nogit/TICKETS.md,"*) ;;
    *) echo "SELFTEST FAIL: outside git, default board is not ./TICKETS.md: $out" >&2; exit 1 ;;
  esac
  if (cd "$stmp/repo/sub" && rm -f "$stmp/repo/TICKETS.md" && GIT_CEILING_DIRECTORIES="$stmp" sh "$self") >"$stmp/none.out" 2>&1; then
    echo "SELFTEST FAIL: a repo with no board passed (fell back to another board?)" >&2
    cat "$stmp/none.out" >&2; exit 1
  fi

  # F27: an ID in both the board and its archive is a duplicate; distinct
  # IDs across the two pass, and the archive's markers are caught.
  printf '# Board\n\n- [ ] A5 - open\n' > "$stmp/arch.md"
  printf '# Archive\n\n## Agent-found\n\n- [x] A4 - old\n' > "$stmp/arch-archive.md"
  sh "$0" "$stmp/arch.md" >"$stmp/arch.out" 2>&1 || {
    echo "SELFTEST FAIL: distinct IDs across board and archive failed" >&2; cat "$stmp/arch.out" >&2; exit 1; }
  grep -q '(1 archived)' "$stmp/arch.out" || {
    echo "SELFTEST FAIL: archive not counted" >&2; cat "$stmp/arch.out" >&2; exit 1; }
  printf -- '- [x] A5 - same number, archived\n' >> "$stmp/arch-archive.md"
  if sh "$0" "$stmp/arch.md" >"$stmp/arch.out" 2>&1; then
    echo "SELFTEST FAIL: ID in both board and archive passed" >&2; exit 1
  fi
  grep -q 'arch-archive.md:6:' "$stmp/arch.out" || {
    echo "SELFTEST FAIL: duplicate report does not point into the archive" >&2; cat "$stmp/arch.out" >&2; exit 1; }
  printf '# Archive\n\n<<<<<<< HEAD\n- [x] A4 - old\n' > "$stmp/arch-archive.md"
  if sh "$0" "$stmp/arch.md" >/dev/null 2>&1; then
    echo "SELFTEST FAIL: conflict markers in the archive passed" >&2; exit 1
  fi

  # Every ticket archived: the empty board is still a valid board.
  mkdir "$stmp/sp ace"
  printf '# TICKETS\n\n## Bugs\n' > "$stmp/sp ace/T.md"
  printf '# Archive\n\n- [x] B1 - old\n' > "$stmp/sp ace/T-archive.md"
  sh "$0" "$stmp/sp ace/T.md" >/dev/null 2>&1 || {
    echo "SELFTEST FAIL: board emptied by archiving rejected" >&2; exit 1; }
  # A path with a space: conflict markers are still found, not skipped.
  printf '<<<<<<< HEAD\n' >> "$stmp/sp ace/T-archive.md"
  if sh "$0" "$stmp/sp ace/T.md" >/dev/null 2>&1; then
    echo "SELFTEST FAIL: conflict markers missed under a path with a space" >&2; exit 1
  fi

  # A156: an open line's title (pending.sh's cut) over 60 characters or empty
  # is a warning naming the ID and the length - the exit stays 0. Closed lines
  # and a long line whose title cuts short pass silently.
  t70=$(printf '%070d' 0 | tr 0 x)
  printf '%s\n' '# Board' '' "- [ ] A1 - $t70" '- [~] A2 -' "- [x] A3 - $t70" \
    "- [ ] A4 - short title [owner: @x]. Then $t70 (testing: $t70)" > "$stmp/title.md"
  sh "$0" "$stmp/title.md" >"$stmp/title.out" 2>&1 || {
    echo "SELFTEST FAIL: a long title failed the board instead of warning" >&2; cat "$stmp/title.out" >&2; exit 1; }
  grep -q 'WARN: A1 title is 70 characters' "$stmp/title.out" &&
    grep -q 'WARN: A2 title is 0 characters' "$stmp/title.out" || {
    echo "SELFTEST FAIL: long or empty open title not warned with ID and length" >&2; cat "$stmp/title.out" >&2; exit 1; }
  if grep -qE 'WARN: A[34] ' "$stmp/title.out"; then
    echo "SELFTEST FAIL: a closed line or a short cut title was warned" >&2; cat "$stmp/title.out" >&2; exit 1
  fi

  # F109: both session tag shapes - the old (@cc-xxxxxx) and (@sid:owner:mode) - are a tag, not
  # title text (the title cut), and a bare Plan pointer followed only by either is still bare.
  printf '%s\n' '# Board' '' "- [x] A3 - closed. Plan: S3 (@cc-k7q2:asha:workflow)" > "$stmp/tags-bare.md"
  if sh "$0" "$stmp/tags-bare.md" >"$stmp/tags.out" 2>&1; then
    echo "SELFTEST FAIL: a bare Plan pointer followed only by a new-shape tag passed" >&2; cat "$stmp/tags.out" >&2; exit 1
  fi
  t50=$(printf '%050d' 0 | tr 0 x)
  printf '%s\n' '# Board' '' "- [ ] A1 - short one [owner: @asha] (@cc-a4f1c9)" "- [~] A2 - short two [owner: @asha] (@cc-k7q2:asha:run)" \
    "- [ ] A4 - $t50 (@cc-k7q2:asha:direct)" "- [ ] A5 - (@cc-k7q2:asha:run)" "- [ ] A6 - (@cc-a4f1c9)" > "$stmp/tags.md"
  sh "$0" "$stmp/tags.md" >"$stmp/tags.out" 2>&1 || { echo "SELFTEST FAIL: both tag shapes rejected" >&2; cat "$stmp/tags.out" >&2; exit 1; }
  grep -q '5 ticket IDs' "$stmp/tags.out" || { echo "SELFTEST FAIL: tagged lines not counted" >&2; cat "$stmp/tags.out" >&2; exit 1; }
  # a line that is only a tag has an empty title - the tag is cut, never counted as title text
  if [ "$(grep -c 'WARN' "$stmp/tags.out")" != 2 ] || ! grep -q 'WARN: A5 title is 0 characters' "$stmp/tags.out" ||
     ! grep -q 'WARN: A6 title is 0 characters' "$stmp/tags.out"; then
    echo "SELFTEST FAIL: a tag counted as title text" >&2; cat "$stmp/tags.out" >&2; exit 1
  fi

  # F178: a [session: <code>] tag is a tag, not title text; A253: so is [priority-rule: N]
  printf '%s\n' '# Board' '' "- [ ] A1 - $t50 [owner: @asha] [session: cc-1ir0] [priority-rule: 2]" > "$stmp/sess.md"
  sh "$0" "$stmp/sess.md" >"$stmp/sess.out" 2>&1 || { echo "SELFTEST FAIL: a [session:] tag failed the board" >&2; cat "$stmp/sess.out" >&2; exit 1; }
  if grep -q 'WARN' "$stmp/sess.out"; then echo "SELFTEST FAIL: a [session:] tag counted as title text" >&2; cat "$stmp/sess.out" >&2; exit 1; fi

  echo "ok - check-tickets.sh selftest passed"
}

if [ "${1:-}" = "--selftest" ]; then
  run_selftest
  exit 0
fi

# A92: the default board is the one for the repo you are standing in, never
# this script's own repo - an installed copy lives far from the user's board.
# Outside any git repo, the current directory.
if [ -n "${1:-}" ]; then
  board=$1
elif top=$(git rev-parse --show-toplevel 2>/dev/null) && [ -n "$top" ]; then
  board=$top/TICKETS.md
else
  board=$(pwd)/TICKETS.md
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

[ -f "$board" ] || die "no board at $board"
# F27: closed tickets archived beside the board still own their numbers.
# The files go in "$@" so a path with spaces stays one argument.
archive=${board%.md}-archive.md
set -- "$board"
case $board in *.md) [ -f "$archive" ] && set -- "$board" "$archive" ;; esac

# Conflict markers first - every other check is meaningless in a half-merged file.
for f in "$@"; do
  if grep -nE '^(<<<<<<<|=======|>>>>>>>) ?' "$f" > "$tmp/c"; then
    echo "FAIL: unresolved merge conflict markers in $f" >&2
    sed 's/^/  /' "$tmp/c" >&2
    exit 1
  fi
done

# One ID per ticket line: "- [x] A43 — title", sub-parts "B7a" included.
# Sub-parts are indented under a parent, so leading space is allowed.
idre='s/^[[:space:]]*- \[.\][[:space:]]*\([A-Z][A-Z]*[0-9][0-9]*[a-z]*\)[[:space:]].*/\1/p'
sed -n "$idre" "$board" > "$tmp/ids"
[ $# -eq 1 ] || sed -n "$idre" "$archive" >> "$tmp/ids"
# A board emptied by archiving is still a board while its archive holds IDs.
[ -s "$tmp/ids" ] || die "no ticket lines found in $board - is this a board?"

sort "$tmp/ids" | uniq -d > "$tmp/dups"
if [ -s "$tmp/dups" ]; then
  echo "FAIL: duplicate ticket IDs in $*" >&2
  echo "  An ID is permanent and means one thing. Two branches allocated the same" >&2
  echo "  number and the merge kept both. Per tickets-zordon's collision rule, the" >&2
  echo "  LATER line takes a fresh number and keeps ' (was <ID>)' on it; the" >&2
  echo "  earlier one is never renumbered." >&2
  while read -r id; do
    echo "  --- $id ---" >&2
    # /dev/null makes grep print the file name even when there is only one.
    grep -nE "^[[:space:]]*- \[.\][[:space:]]*$id[[:space:]]" "$@" /dev/null | sed 's/^/    /' >&2
  done < "$tmp/dups"
  exit 1
fi

# A78: a closed ([x]) row whose line still ends in a bare "Plan: S<n>" pointer
# with nothing said about what happened when that stage ran. A trailing
# " (...)" attribution/session tag - (@cc-xxxxxx) or F109's (@sid:owner:mode) -
# is allowed after the pointer, but real
# outcome text (RED/GREEN, what shipped, what changed) is not - that's what
# makes it "bare".
if grep -nE '^[[:space:]]*- \[x\][[:space:]].*Plan: S[0-9][0-9]*\.?([[:space:]]*\([^()]*\))*[[:space:]]*$' \
  "$@" /dev/null > "$tmp/bareplan"; then
  echo "FAIL: [x] ticket(s) with a bare Plan pointer and no outcome recorded in $board" >&2
  echo "  Status is [x] (closed) but the line still ends in 'Plan: S<n>' with no" >&2
  echo "  outcome after it - only trailing attribution tags, if any. Record what" >&2
  echo "  happened when that stage ran (RED/GREEN, what shipped, what changed), or" >&2
  echo "  the ticket isn't really closed yet." >&2
  sed 's/^/  /' "$tmp/bareplan" >&2
  exit 1
fi

# A156: a warning, never a failure - an open line's title over 60 characters or
# empty. The title is pending.sh's cut: tags and (testing: ...) dropped, cut at
# the first " (" or ". ". Characters, not bytes: a UTF-8 sequence counts one.
LC_ALL=C awk '
  { sub(/\r$/, "") }
  /^[ \t]*- \[[ ~!?%v^cb]\][ \t]+[A-Z]+[0-9]+[a-z]*([ \t]|$)/ {
    r = $0; sub(/^[ \t]*- \[.\][ \t]+/, "", r); match(r, /^[A-Z]+[0-9]+[a-z]*/)
    id = substr(r, 1, RLENGTH); r = substr(r, RLENGTH + 1)
    sub(/^[ \t]*(\342\200\224|\342\200\223|-)?[ \t]*/, "", r)
    gsub(/\[(app|src|priority|priority-rule|severity|release|depends-on|owner|session|decide|decide-from|by|bench-tester|live-tester):[^]]*\]/, "", r); gsub(/\(@[^() ]+\)/, "", r); gsub(/\(testing:[^)]*\)/, "", r)
    a = index(r, " ("); b = index(r, ". "); if (b && (!a || b < a)) a = b
    if (a) r = substr(r, 1, a - 1)
    gsub(/[ \t]+/, " ", r); gsub(/^ +| +$/, "", r)
    s = r; gsub(/[\300-\367][\200-\277]*/, "?", s); n = length(s)
    if (n == 0 || n > 60) print "WARN: " id " title is " n " characters (max 60): " substr(r, 1, 80)
  }' "$board" >&2

n=$(wc -l < "$tmp/ids" | tr -d ' ')
if [ $# -eq 1 ]; then
  echo "ok - $n ticket IDs in $board, no duplicates, no conflict markers"
else
  na=$(sed -n "$idre" "$archive" | wc -l | tr -d ' ')
  echo "ok - $n ticket IDs in $board and $(basename -- "$archive") ($na archived), no duplicates, no conflict markers"
fi
