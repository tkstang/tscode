#!/bin/zsh
# Full check of the app. Prints each result and exits non-zero if any failed.
# `effect-tsgo vp check` is also the type check. Tests use the global vp: the local one loads
# Vitest twice when the path's capitalisation differs from the real folder's.
cd "${0:A:h}/.." || exit 1
bin=${VP_HOME:-$HOME/.local/share/vite-plus}/bin
logs=$(mktemp -d)
failed=0
step() {
  local name=$1; shift
  if "$@" > "$logs/$name.log" 2>&1; then echo "ok    $name"; else echo "FAIL  $name"; failed=1; fi
  grep -E "^(error|Found)|^ +(Test Files|Tests) |^ FAIL" "$logs/$name.log"
}
checks() { PATH=$PWD/node_modules/.bin:$bin:$PATH effect-tsgo vp check apps/web packages/client-runtime packages/tscode-shared; }
runtime() { (cd packages/client-runtime && "$bin/vp" test run) && (cd packages/tscode-shared && "$bin/vp" test run); }
web() { (cd apps/web && "$bin/vp" test run); }
step check checks
step runtime-tests runtime
step web-tests web
step space-service node --test fork/mobile-sync/server.test.ts
step install-tag zsh fork/install-tag.test.sh
step build fork/build.sh
echo "commit $(git rev-parse HEAD)$(git diff --quiet HEAD || echo ' plus uncommitted changes')"
echo "logs   $logs"
exit $failed
