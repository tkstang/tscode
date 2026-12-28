#!/bin/zsh
# Builds the browser side panel extension for the nightly HEAD is on, as an unpacked folder.
#   fork/build-side-panel.sh [folder]    default: apps/browser-extension/dist
# It never touches apps/web/dist, which is the desktop's build. The folder is replaced as a whole,
# and only if it is new, empty or an earlier build of this extension.
root=${0:A:h}/..
out=${1:-$root/apps/browser-extension/dist}
out=${out:a}
cd $root || exit 1
upstream=$(git describe --tags --abbrev=0 --match 'v*nightly*') || exit 1
commit=$(git rev-parse HEAD)
web=$(mktemp -d) || exit 1
trap 'rm -rf "$web"' EXIT
PATH=$PWD/node_modules/.bin:${VP_HOME:-$HOME/.local/share/vite-plus}/bin:$PATH
# Hosted mode is T3's own build for a page that no T3 server serves. It pairs with servers instead.
(cd apps/web && VITE_HOSTED_APP_CHANNEL=nightly T3CODE_WEB_SOURCEMAP=0 \
  VITE_TS_CODE_COMMIT=${commit[1,10]} APP_VERSION=${upstream#v} \
  vp build --outDir "$web" --emptyOutDir) || exit 1
grep -rFq --include='*.js' "${upstream#v}" "$web" || { echo "the build lacks ${upstream#v}"; exit 1; }
[[ -z $(git status --porcelain) && $(git rev-parse HEAD) == $commit ]] || commit="$commit plus changes"
cat > "$web/BUILD-INFO.txt" <<INFO || { echo "could not write BUILD-INFO.txt"; exit 1; }
TS Code side panel extension
Commit: $commit
Upstream: $upstream
Built: $(date -u +%Y-%m-%dT%H:%MZ)
INFO
node apps/browser-extension/pack.mjs "$web" "$out" "${upstream#v}"
