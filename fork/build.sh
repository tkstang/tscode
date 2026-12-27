#!/bin/zsh
# Builds the web client into apps/web/dist for the nightly HEAD is on, and records the commit in
# dist/BUILD-INFO.txt, which install.sh checks. A build with uncommitted changes can't be installed.
cd "${0:A:h}/.." || exit 1
upstream=$(git describe --tags --abbrev=0 --match 'v*nightly*') || exit 1
commit=$(git rev-parse HEAD)
# Metas' own icon isn't published yet, so it is kept beside the repository on the Mac that builds.
icon=~/.local/share/ts-code/metas-icon private=apps/web/src/components/metas/private
if [[ -f $icon/metas-on-light.svg && -f $icon/metas-on-dark.svg ]]; then
  cp $icon/metas-on-{light,dark}.svg $private/ || exit 1
else echo "no Metas icon in $icon: this build shows the boxes"; fi
PATH=$PWD/node_modules/.bin:${VP_HOME:-$HOME/.local/share/vite-plus}/bin:$PATH
VITE_TS_CODE_COMMIT=${commit[1,10]} APP_VERSION=${upstream#v} vp run --no-cache build || exit 1
grep -rFq --include='*.js' "${upstream#v}" apps/web/dist || { echo "the build lacks ${upstream#v}"; exit 1; }
# After the build, which takes a while: the checkout must be clean and still the same.
[[ -z $(git status --porcelain) && $(git rev-parse HEAD) == $commit ]] || commit="$commit plus changes"
cat > apps/web/dist/BUILD-INFO.txt <<INFO
Custom T3 build
Commit: $commit
Upstream: $upstream
Built: $(date -u +%Y-%m-%dT%H:%MZ)
Load: View > Use Custom Frontend... > this folder. Revert: View > Restore Bundled Frontend.
INFO
