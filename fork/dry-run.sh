#!/bin/zsh
# Trial-merges an upstream nightly into the fork without touching any branch or worktree.
#   fork/dry-run.sh <new-tag> [<ref>]
# The ref defaults to HEAD. Lists the files that conflict, each with the feature pages that
# mention it. Exit 1 when anything conflicts.
cd "${0:A:h}/.." || exit 1
tag=$1 branch=${2:-HEAD}
git rev-parse -q --verify "$tag^{commit}" > /dev/null ||
  { echo "usage: fork/dry-run.sh <new-tag> [<ref>] (fetch tags first)"; exit 2; }
from=$(git describe --tags --abbrev=0 --match 'v*nightly*' "$branch") || exit 2
echo "# Dry run: $tag into $branch, which is on $from"
echo
if git merge-base --is-ancestor "$tag" "$branch"; then echo "Already in $branch."; exit 0; fi
echo "$(git rev-list --count "$branch..$tag") upstream commits."
merged=$(git -c core.quotePath=false merge-tree --write-tree --name-only --no-messages "$branch" "$tag")
case $? in
  0) echo "It merges clean."; exit 0 ;;
  1) ;;
  *) echo "The trial merge failed."; exit 2 ;;
esac
files=(${(f)"$(tail -n +2 <<< "$merged")"})
echo "Conflicts in ${#files} files:"
echo
for file in $files; do
  pages=(${(f)"$(git grep -lF -- "${file:t}" "$branch" -- apps/tscode-docs/docs/maintainer/features | sed 's|.*/||')"})
  echo "- $file${pages:+ (${(j:, :)pages})}"
done
exit 1
