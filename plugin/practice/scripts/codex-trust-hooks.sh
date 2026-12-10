#!/usr/bin/env sh
# F268: grant Codex hook trust for skillator-owned hooks (wraps codex-trust-hooks.mjs).
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ "${1-}" = '--selftest' ] || [ "${1-}" = 'selftest' ]; then
  exec node "$here/codex-trust-hooks.mjs" --selftest
fi
exec node "$here/codex-trust-hooks.mjs" "$@"
