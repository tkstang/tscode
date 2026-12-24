#!/bin/zsh
# Installs apps/web/dist on <ssh-host> as ~/Code/t3-frontends/custom-<nightly>, the folder T3
# loads, keeps the build it replaces as a backup, and tags the commit installed/<nightly>-<n>.
#   fork/install.sh <ssh-host>
# Keeps the two newest backups. T3 shows the new build once it is reloaded.
set -e
cd "${0:A:h}/.."
host=$1
[[ -n $host ]] || { echo "usage: fork/install.sh <ssh-host>"; exit 2; }
[[ -z $(git status --porcelain) ]] || { echo "uncommitted changes"; exit 1; }
upstream=$(git describe --tags --abbrev=0 --match 'v*nightly*')
nightly=${upstream##*.} dist=apps/web/dist
folder=Code/t3-frontends/custom-$nightly
fork/check-build.sh || { echo "build check failed; not installed"; exit 1; }
grep -rFq --include='*.js' "${upstream#v}" $dist || { echo "not built with APP_VERSION=${upstream#v}"; exit 1; }
cat > $dist/BUILD-INFO.txt <<INFO
Custom T3 build
Branch: $(git branch --show-current)
Commit: $(git rev-parse HEAD)
Upstream: $upstream
Staged: $(date -u +%Y-%m-%dT%H:%MZ)
Load: View > Use Custom Frontend... > this folder. Revert: View > Restore Bundled Frontend.
INFO
ssh $host zsh -s -- $folder $(date +%Y%m%d%H%M) <<'BACKUP'
cd ~ && mkdir -p ${1:h}
[[ -d $1 ]] || exit 0
cp -Rc $1 $1-backup-$2 && echo "backup  ~/$1-backup-$2"
BACKUP
# T3 may be running from the folder: new files first, then the page that loads them, then old files go.
rsync -rc --exclude index.html --exclude BUILD-INFO.txt $dist/ $host:$folder/
rsync -c $dist/BUILD-INFO.txt $dist/index.html $host:$folder/
rsync -rc --delete $dist/ $host:$folder/
differences=$(rsync -rcn --delete --out-format=%n $dist/ $host:$folder/ | wc -l | tr -d ' ')
[[ $differences == 0 ]] || { echo "FAILED  $differences files differ on $host"; exit 1; }
last=$(git tag -l "installed/$nightly-*" | sed 's/.*-//' | sort -n | tail -1)
tag=installed/$nightly-$(( ${last:-0} + 1 ))
git tag $tag
echo "installed $host:~/$folder at $(git rev-parse --short=10 HEAD), tagged $tag (push the tag)"
ssh $host zsh -s <<'PRUNE'
cd ~/Code/t3-frontends || exit 0
backups=(custom-<->-backup-<->(/NOn))
old=(${backups[3,-1]})
(( ${#old} )) || exit 0
rm -rf -- $old
echo "removed older backups: $old"
PRUNE
