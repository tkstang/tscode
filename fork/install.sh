#!/bin/zsh
# Installs apps/web/dist on <ssh-host> as ~/Code/t3-frontends/custom-<nightly>, the folder T3
# loads, keeps the build it replaces as a backup, and tags the commit installed/<nightly>-<n>.
#   fork/install.sh <ssh-host>
# T3 WATCHES that folder: its window reloads as soon as the new build is in place.
# Keeps the two newest backups of each nightly.
set -e -o pipefail
cd "${0:A:h}/.."
host=$1
[[ -n $host ]] || { echo "usage: fork/install.sh <ssh-host>"; exit 2; }
[[ -z $(git status --porcelain) ]] || { echo "uncommitted changes"; exit 1; }
remote=$(git remote -v | awk '/[:\/]tkstang\/tscode(\.git)? \(push\)$/ { print $1; exit }')
[[ -n $remote ]] || { echo "no remote for the fork"; exit 1; }
upstream=$(git describe --tags --abbrev=0 --match 'v*nightly*')
nightly=${upstream##*.} dist=apps/web/dist commit=$(git rev-parse HEAD)
[[ $nightly == <-> ]] || { echo "no nightly number in $upstream"; exit 1; }
fork/check-build.sh || { echo "build check failed; not installed"; exit 1; }
# A copy, so that a rebuild meanwhile changes nothing.
copy=$(mktemp -d)
trap 'rm -r -- $copy' EXIT
cp -Rc $dist/ $copy/
dist=$copy
grep -qx "Commit: $commit" $dist/BUILD-INFO.txt || { echo "the build changed meanwhile; not installed"; exit 1; }
git fetch -q $remote '+refs/tags/installed/*:refs/tags/installed/*'
last=$(git tag -l "installed/$nightly-*" | sed 's/.*-//' | sort -n | tail -1)
tag=installed/$nightly-$(( ${last:-0} + 1 ))
name=custom-$nightly stamp=$(date +%Y%m%d%H%M%S)
incoming=$name-incoming-$stamp

# Beside the live build first, so that a broken upload never touches it.
ssh $host "mkdir -p ~/Code/t3-frontends && mkdir ~/Code/t3-frontends/$incoming"
rsync -rct $dist/ $host:Code/t3-frontends/$incoming/
differences=$(rsync -rctni --delete $dist/ $host:Code/t3-frontends/$incoming/)
if [[ -n $differences ]]; then
  echo "FAILED  the upload differs; the live build is untouched\n$differences"
  ssh $host "rm -r ~/Code/t3-frontends/$incoming"
  exit 1
fi

ssh $host zsh -s -- $name $incoming $name-backup-$stamp <<'SWAP'
cd ~/Code/t3-frontends || exit 1
live=$1 incoming=$2 backup=$3
mkdir .installing || { echo "another install is running, or one was cut off: remove ~/Code/t3-frontends/.installing"; exit 1; }
trap 'rmdir .installing' EXIT
[[ ! -L $live && ( ! -e $live || -d $live ) ]] || { echo "$live is not a plain folder; left alone"; exit 1; }
[[ ! -e $backup ]] || { echo "$backup exists; nothing changed"; exit 1; }
if [[ -d $live ]]; then
  mv $live $backup || { echo "couldn't move $live; nothing changed"; exit 1; }
  echo "backup  $backup"
fi
if [[ ! -e $live ]] && mv $incoming $live; then exit 0; fi
if [[ -d $backup && ! -e $live ]] && mv $backup $live; then echo "FAILED  the swap; the old build is back"
else echo "FAILED  the swap; look in ~/Code/t3-frontends"; fi
exit 1
SWAP
echo "installed $name on $host at ${commit[1,10]}"

git tag $tag $commit && git push -q $remote refs/tags/$tag ||
  { echo "The build is live, but its tag isn't on GitHub: git tag $tag $commit; git push $remote $tag"; exit 1; }
echo "tagged  $tag"

ssh $host zsh -s <<'PRUNE'
cd ~/Code/t3-frontends || exit 0
typeset -A kept
backups=(custom-<->-backup-<->(/N))
# Newest first, by the time at the end of the name.
for b in $(for b in $backups; do echo "${b##*-} $b"; done | sort -rn | cut -d' ' -f2); do
  nightly=${b%%-backup-*}
  (( kept[$nightly] += 1 ))
  if (( kept[$nightly] > 2 )) && [[ $b == custom-<->-backup-<-> ]]; then rm -r -- $b && echo "removed older backup $b"; fi
done
PRUNE
