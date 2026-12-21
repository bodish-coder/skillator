#!/usr/bin/env sh
# F289 twin — wraps check-hidden-content.mjs
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/check-hidden-content.mjs" "$@"