#!/usr/bin/env sh
# prose-lint — scan prose against the shared floor in references/plain-prose.md.
# Offline, read-only: reads text files, prints tells, changes nothing. Twin of prose-lint.mjs.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/prose-lint.mjs" "$@"