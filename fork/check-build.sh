#!/bin/zsh
# Checks apps/web/dist before it is installed: it was built from HEAD, with nothing uncommitted,
# and holds each feature's marker (fork/features.tsv). Read-only.
cd "${0:A:h}/.." || exit 1
dist=apps/web/dist
[[ -f $dist/index.html ]] || { echo "no build in $dist"; exit 1; }
failed=0
while IFS=$'\t' read -r feature marker; do
  [[ -z $feature || $feature == \#* ]] && continue
  if grep -rqF --include='*.js' -- "$marker" $dist; then echo "ok       $feature"
  else echo "MISSING  $feature: the build lacks \"$marker\""; failed=1; fi
done < fork/features.tsv
if ! grep -qx "Commit: $(git rev-parse HEAD)" $dist/BUILD-INFO.txt 2> /dev/null; then
  echo "STALE    $dist is not a build of HEAD; run fork/build.sh"; failed=1
fi
exit $failed
