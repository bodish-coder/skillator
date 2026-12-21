#!/bin/sh
# F303 twin — bump-version.mjs
set -e
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/bump-version.mjs" "$@"