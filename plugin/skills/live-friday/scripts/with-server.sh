#!/bin/sh
# F305 twin — with-server.mjs (webapp-testing with_server port)
set -e
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/with-server.mjs" "$@"