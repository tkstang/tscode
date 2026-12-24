#!/bin/zsh
# Checks apps/web/dist before it is installed: it holds each feature's marker (fork/features.tsv)
# and is newer than HEAD. Read-only.
cd "${0:A:h}/.." || exit 1
dist=apps/web/dist
[[ -f $dist/index.html ]] || { echo "no build in $dist"; exit 1; }
failed=0
while IFS=$'\t' read -r feature marker; do
  [[ -z $feature || $feature == \#* ]] && continue
  if grep -rqF --include='*.js' -- "$marker" $dist; then echo "ok       $feature"
  else echo "MISSING  $feature: the build lacks \"$marker\" (rebuild from HEAD?)"; failed=1; fi
done < fork/features.tsv
# The build must postdate the commit it claims to hold.
if [[ $(stat -f %m $dist/index.html) -lt $(git log -1 --format=%ct HEAD) ]]; then
  echo "STALE    $dist is older than HEAD; rebuild"; failed=1
fi
exit $failed
