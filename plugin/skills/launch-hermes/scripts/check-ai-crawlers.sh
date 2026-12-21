#!/bin/sh
# F303 twin — check-ai-crawlers.mjs
set -e
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/check-ai-crawlers.mjs" "$@"