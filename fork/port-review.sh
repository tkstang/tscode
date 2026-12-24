#!/bin/zsh
# Lists what a move to a new nightly can break without a merge conflict, for the review step.
#   fork/port-review.sh <new-tag> [<old-nightly>] [<branch>] [<path>...]
# Compares upstream's changes since the old nightly with the files the fork edits. The branch
# defaults to tkstang/custom-<old-nightly>, the paths to the web client. Read-only; run it before
# or after the port. It names places to look at and never fails: judging them is the review's job.
cd "${0:A:h}/.." || exit 1
new=$1 old=${2:-}
git rev-parse -q --verify "$new^{commit}" > /dev/null ||
  { echo "usage: fork/port-review.sh <new-tag> [<old-nightly>] [<branch>] [<path>...] (fetch tags first)"; exit 2; }
if [[ -z $old ]]; then
  old=$(git for-each-ref --format='%(refname:short)' 'refs/heads/tkstang/custom-*' |
    sed 's/.*custom-//' | grep -E '^[0-9]+$' | grep -vx "${new##*.}" | sort -n | tail -1)
fi
branch=${3:-tkstang/custom-$old}
paths=(${@:4})
(( ${#paths} )) || paths=(apps/web packages/client-runtime)
from=$(git describe --tags --abbrev=0 --match "*nightly*.$old" "$branch") ||
  { echo "no branch $branch on nightly $old"; exit 2; }
tests=(':(glob)**/*.test.ts' ':(glob)**/*.test.tsx')
notests=(':(exclude,glob)**/*.test.ts' ':(exclude,glob)**/*.test.tsx')

typeset -A edited
for f in ${(f)"$(git diff --name-only --diff-filter=MD $from $branch -- $paths)"}; do edited[$f]=1; done
mark() { (( ${+edited[$1]} )) && echo "* $1" || echo "  $1"; }

echo "# $from to $new, against $branch (* = a file the fork edits)"

echo "\n## Settings upstream added or removed"
echo "Each must still change something visible, also in the screens the fork replaced."
git diff $from $new -- packages/contracts/src/settings.ts |
  sed -nE 's/^([+-])  ([a-z][A-Za-z0-9]*): .*/\1 \2/p' | sort -u | while read -r sign key; do
  echo "$sign $key"
  [[ $sign == + ]] || continue
  for f in ${(f)"$(git grep -lw "$key" $new -- $paths $notests | sed "s|^$new:||")"}; do
    echo "    $(mark $f)"
  done
done

# The changed lines of a file, without comments: a nested key or a new default has no name of its own.
changed() {
  git diff -U0 $from $new -- $1 | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)|^[+-][[:space:]]*(//|/?\*|$)' |
    grep -E $2 | sed -E 's/^([+-])[[:space:]]+/\1 /'
}
echo "\n## Changed defaults and choices in those settings"
changed packages/contracts/src/settings.ts 'efault|Literals|optional|^[+-] {3,}[a-z][A-Za-z0-9]*:'
echo "\n## Changed shortcuts and commands"
changed packages/shared/src/keybindings.ts 'key:|command:'
changed packages/contracts/src/keybindings.ts '"[a-z][A-Za-z]*\.[A-Za-z.]+"'

echo "\n## Entry points and settings screens: new ones, and changed ones the fork edits"
others=0
while IFS=$'\t' read -r how f; do
  if [[ $how == A ]]; then echo "+ $f"
  elif (( ${+edited[$f]} )); then echo "* $f"
  else (( others += 1 )); fi
done < <(git diff --name-status --no-renames --diff-filter=AM $from $new -- $paths $notests |
  grep -iE 'settings|keybinding|shortcut|palette|menu|routes/')
echo "($others more changed that the fork doesn't edit)"

echo "\n## Outside links upstream added"
git diff $from $new -- $paths $notests ':(exclude,glob)**/translations/**' |
  grep '^+' | grep -oE 'https?://[A-Za-z0-9.:/#?=&_%-]+' |
  grep -vE '^https?://(localhost|127\.|10\.|192\.168\.|[^/]*example\.|[^/]*\.(test|local|invalid)([:/]|$))' | sort -u

echo "\n## Files the fork edits that upstream moved or deleted"
git diff --name-status --diff-filter=DR $from $new -- $paths |
  while IFS=$'\t' read -r how f to; do
    (( ${+edited[$f]} )) && echo "* $f${to:+ -> $to}"
  done

echo "\n## Other files both sides changed"
echo "Git may merge these without a conflict."
git diff --name-only --diff-filter=M $from $new -- $paths $notests |
  while read -r f; do (( ${+edited[$f]} )) && echo "* $f"; done

echo "\n## Upstream tests that hold fork tests (lines added)"
echo "Move the fork's own into a fork file when a port conflicts there."
git diff --numstat --diff-filter=M $from $branch -- $paths |
  awk -F'\t' '$3 ~ /\.test\.tsx?$/ { print $1 "\t" $3 }' | sort -rn
exit 0
