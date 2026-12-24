#!/bin/zsh
# Installs apps/web/dist on <ssh-host> as ~/Code/t3-frontends/custom-<nightly>, the folder T3
# loads, keeps the build it replaces as a backup, and tags the commit installed/<nightly>-<n>.
#   fork/install.sh <ssh-host>
# T3 WATCHES that folder: its window reloads as soon as the new build is in place.
# Keeps the two newest backups.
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
set -e
cd ~/Code/t3-frontends
[[ ! -L $1 && ( ! -e $1 || -d $1 ) ]] || { echo "$1 is not a plain folder; left alone"; exit 1; }
[[ ! -e $3 ]]
if [[ -d $1 ]]; then mv $1 $3; echo "backup  $3"; fi
mv $2 $1 || { [[ -d $3 ]] && mv $3 $1; echo "swap failed; the old build is back"; exit 1; }
SWAP

git tag $tag $commit
git push -q $remote refs/tags/$tag
echo "installed $name on $host at ${commit[1,10]}, tagged $tag"

ssh $host zsh -s <<'PRUNE'
cd ~/Code/t3-frontends || exit 0
backups=(custom-<->-backup-<->(/N))
# Newest first, by the time at the end of the name.
old=(${(f)"$(for b in $backups; do echo "${b##*-} $b"; done | sort -rn | tail -n +3 | cut -d' ' -f2)"})
for b in $old; do [[ $b == custom-<->-backup-<-> ]] && rm -r -- $b && echo "removed older backup $b"; done
PRUNE
