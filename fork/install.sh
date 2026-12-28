#!/bin/zsh
# Installs apps/web/dist as ~/Code/t3-frontends/ts-code, the folder T3 loads, on each Mac named,
# keeps the build it replaces as a backup, and tags the commit installed/<nightly>-<n>.
#   fork/install.sh <ssh-host|local>...
#   fork/install.sh --back <ssh-host|local>...   swaps in the newest backup for the T3 there
# The folder keeps its name across nightlies, so it is picked once in T3. T3 WATCHES it: its
# window reloads as soon as the new build is in place.
# Refuses a Mac whose T3 is another version than the build. Keeps the two newest backups.
# Once installed on "local", it also rebuilds the browser side panel, if ~/Code/t3-side-panel is there.
set -e -o pipefail
cd "${0:A:h}/.."
back=0
if [[ $1 == --back ]]; then back=1; shift; fi
(( $# )) || { echo "usage: fork/install.sh [--back] <ssh-host|local>..."; exit 2; }

on() {
  local host=$1
  shift
  if [[ $host == local ]]; then zsh -s -- "$@"; else ssh $host zsh -s -- "$@"; fi
}

if (( back )); then
  for host in $@; do
    on $host <<'BACK' || { echo "NOT changed on $host"; exit 1; }
cd ~/Code/t3-frontends || exit 1
mkdir .installing || { echo "another install is running, or one was cut off: remove ~/Code/t3-frontends/.installing"; exit 1; }
trap 'rmdir .installing' EXIT
installed=$(defaults read "/Applications/T3 Code (Nightly).app/Contents/Info" CFBundleShortVersionString) || exit 1
backups=(ts-code-backup-${installed##*.}-<->(N/On))
[[ -d ts-code && ! -L ts-code ]] && (( $#backups )) || { echo "no backup for ${installed##*.}"; exit 1; }
was=$(sed -n 's/^Upstream: .*\.\([0-9][0-9]*\)$/\1/p' ts-code/BUILD-INFO.txt)
kept=ts-code-backup-${was:-0}-$(date +%Y%m%d%H%M%S)
[[ ! -e $kept ]] && mv ts-code $kept || { echo "couldn't move ts-code; nothing changed"; exit 1; }
if ! mv $backups[1] ts-code; then
  mv $kept ts-code && echo "FAILED  the swap; the build is back"
  exit 1
fi
echo "ts-code is $(sed -n 's/^Commit: //p' ts-code/BUILD-INFO.txt | cut -c1-10) again; the other one is $kept"
BACK
    echo "went back on $host"
  done
  exit 0
fi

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
source fork/install-tag.sh
tag=$(next_install_tag "$remote" "$nightly")
incoming=ts-code-incoming-$(date +%Y%m%d%H%M%S)

install_on() {
  local host=$1 target differences
  [[ $host == local ]] && target=~/Code/t3-frontends/$incoming/ || target=$host:Code/t3-frontends/$incoming/
  on $host $incoming ${upstream#v} <<'PREPARE' || return 1
installed=$(defaults read "/Applications/T3 Code (Nightly).app/Contents/Info" CFBundleShortVersionString) || exit 1
[[ $installed == $2 ]] || { echo "T3 is on $installed, and this build is for $2; nothing changed"; exit 1; }
mkdir -p ~/Code/t3-frontends && mkdir ~/Code/t3-frontends/$1
PREPARE
  # Beside the live build first, so that a broken upload never touches it.
  rsync -rct $dist/ $target || return 1
  differences=$(rsync -rctni --delete $dist/ $target) || return 1
  [[ -z $differences ]] || { echo "FAILED  the upload differs; the live build is untouched\n$differences"; return 1; }
  on $host $incoming ${upstream#v} <<'SWAP' || return 1
cd ~/Code/t3-frontends || exit 1
live=ts-code incoming=$1
mkdir .installing || { echo "another install is running, or one was cut off: remove ~/Code/t3-frontends/.installing"; exit 1; }
trap 'rmdir .installing' EXIT
# Again: T3 can have been updated during the upload.
installed=$(defaults read "/Applications/T3 Code (Nightly).app/Contents/Info" CFBundleShortVersionString) || exit 1
[[ $installed == $2 ]] || { rm -r -- $incoming; echo "T3 is on $installed now; nothing changed"; exit 1; }
[[ ! -L $live && ( ! -e $live || -d $live ) ]] || { echo "$live is not a plain folder; left alone"; exit 1; }
if [[ -d $live ]]; then
  was=$(sed -n 's/^Upstream: .*\.\([0-9][0-9]*\)$/\1/p' $live/BUILD-INFO.txt)
  # Dated by the swap and not by the start of the upload, which another install can overtake.
  backup=$live-backup-${was:-0}-$(date +%Y%m%d%H%M%S)
  [[ ! -e $backup ]] && mv $live $backup || { echo "couldn't move $live; nothing changed"; exit 1; }
  echo "backup  $backup"
fi
if ! { [[ ! -e $live ]] && mv $incoming $live; }; then
  if [[ -n $backup && ! -e $live ]] && mv $backup $live; then echo "FAILED  the swap; the old build is back"
  else echo "FAILED  the swap; look in ~/Code/t3-frontends"; fi
  exit 1
fi
# Newest first, by the time at the end of the name.
for old in ${(f)"$(for b in $live-backup-<->-<->(/N); do echo "${b##*-} $b"; done | sort -rn | tail -n +3 | cut -d' ' -f2)"}; do
  [[ $old == ts-code-backup-<->-<-> ]] && rm -r -- $old && echo "removed older backup $old"
done
exit 0
SWAP
  echo "installed ts-code on $host at ${commit[1,10]}, for $nightly"
}

placed=0 failed=0 here=0
for host in $@; do
  if install_on $host; then placed=1; [[ $host != local ]] || here=1; else echo "NOT installed on $host"; failed=1; fi
done
(( placed )) || exit 1
publish_install_tag "$remote" "$tag" "$commit" || {
  echo "The build is live, but its recovery tag is unconfirmed. Check installed/$nightly-* on $remote for $commit before retrying."
  exit 1
}
# Not worth failing the install: an older panel keeps working.
if (( here )) && [[ -d ~/Code/t3-side-panel ]]; then
  fork/build-side-panel.sh ~/Code/t3-side-panel || echo "the side panel was NOT rebuilt; it keeps its old build"
fi
exit $failed
