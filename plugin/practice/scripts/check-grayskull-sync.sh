#!/bin/sh
# .skillator/grayskull.md must be a faithful instance of the template block in
# skills/grayskull-power/references/arming.md. The ONLY licensed difference is
# the <SKILL_DIR> substitution (twice: usage-watch.sh and usage-watch.ps1).
#   sh practice/scripts/check-grayskull-sync.sh
set -e
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
tpl="$root/skills/grayskull-power/references/arming.md"
live="$root/../.skillator/grayskull.md"   # F91: this repo's own file, beside plugin/
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

die() { echo "FAIL: $1" >&2; exit 1; }

[ -f "$tpl" ] || die "template missing: $tpl"
[ -f "$live" ] || die "live copy missing: $live"

# The template block = the first ```markdown fence in arming.md.
awk '/^```markdown$/{f=1;next} f&&/^```$/{exit} f' "$tpl" > "$tmp/tpl"
grep -q 'grayskull-power is ON' "$tmp/tpl" ||
  die "no \`\`\`markdown template block found in $tpl"

# Licensed substitution: whatever stands in for <SKILL_DIR> is folded back to the
# placeholder on both sides, so only real drift survives the diff.
# The watcher skill's directory name is matched, not hardcoded: this script
# broke the moment `handoff-watch` was renamed, which is exactly when a
# sync check is least useful. `[a-z0-9-]*` is the skill dir, whatever it is now.
sub='s|[^ `"]*/\.\./\([a-z0-9-]*\)/hooks/usage-watch|<SKILL_DIR>/../\1/hooks/usage-watch|g'
# F219: the `code-yoda: <level>` line (and the blank after it) is the repo's own restraint
# level, set by the user - any of the four, or none (read as full), is not drift.
yoda='skip && /^$/ { skip = 0; next } { skip = 0 } /^code-yoda:[ \t]*(ultra|full|lite|off)[ \t\r]*$/ { skip = 1; next } 1'
sed "$sub" "$tmp/tpl" | awk "$yoda" > "$tmp/a"
sed "$sub" "$live"    | awk "$yoda" > "$tmp/b"

if ! diff -u "$tmp/a" "$tmp/b" > "$tmp/d"; then
  echo "FAIL: .skillator/grayskull.md has drifted from the arming.md template." >&2
  echo "  template: $tpl (the authority)" >&2
  echo "  live:     $live" >&2
  echo "  --- expected (a) vs live (b), <SKILL_DIR> already normalised ---" >&2
  sed 1,2d "$tmp/d" >&2
  exit 1
fi

# The substitution must actually have been made, and must point at a real file.
grep -q '<SKILL_DIR>' "$live" && die "$live still contains the literal <SKILL_DIR>"
p=$(sed -n 's|.*`\(.*/\.\./[a-z0-9-]*/hooks/usage-watch\.sh\) check`.*|\1|p' "$live")
[ -n "$p" ] || die "no usage-watch.sh path found in $live"
case $p in /*|?:/*) ;; *) p="$root/../$p" ;; esac
[ -f "$p" ] || die "usage-watch path does not resolve to a file: $p"

echo "ok — .skillator/grayskull.md matches the arming.md template"
