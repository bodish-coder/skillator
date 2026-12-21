#!/usr/bin/env sh
# F289 twin — wraps check-skill-layout.mjs
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/check-skill-layout.mjs" "$@"