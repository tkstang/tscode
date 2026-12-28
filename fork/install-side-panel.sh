#!/bin/zsh
# Builds the browser side panel and puts it in ~/Code/t3-side-panel on each Mac named that already
# has one there. Other Macs are left alone. install.sh runs it after an install.
#   fork/install-side-panel.sh <ssh-host|local>...
cd "${0:A:h}/.." || exit 1
dist=apps/browser-extension/dist failed=0 found=()

on() {
  local host=$1
  shift
  if [[ $host == local ]]; then zsh -s -- "$@"; else ssh $host zsh -s -- "$@"; fi
}

for host in $@; do
  has=$(on $host <<< 'grep -qsx "TS Code side panel extension" ~/Code/t3-side-panel/BUILD-INFO.txt && echo yes || echo no')
  case $has in
    yes) found+=($host) ;;
    no) ;;
    *) echo "couldn't look for a side panel on $host"; failed=1 ;;
  esac
done
(( $#found )) || exit $failed
fork/build-side-panel.sh || exit 1

for host in $found; do
  # Beside the panel in use first, so that a broken upload never touches it.
  incoming=t3-side-panel-incoming-$(uuidgen)
  [[ $host == local ]] && target=~/Code/$incoming/ || target=$host:Code/$incoming/
  if rsync -rct $dist/ $target && on $host $incoming <<'SWAP'
cd ~/Code || exit 1
incoming=$1 previous=$1-previous lock=t3-side-panel-installing
mkdir $lock || { rm -rf -- $incoming; echo "another update is running, or one was cut off: remove ~/Code/$lock"; exit 1; }
trap 'rmdir $lock; rm -rf -- $incoming' EXIT
# Again: the build and the upload took a while.
grep -qsx "TS Code side panel extension" t3-side-panel/BUILD-INFO.txt || { echo "~/Code/t3-side-panel changed meanwhile; left alone"; exit 1; }
trap '' INT HUP TERM # the browser's folder must not stay missing between the two moves
mv t3-side-panel $previous || exit 1
mv $incoming t3-side-panel || { mv $previous t3-side-panel || echo "the old build is in ~/Code/$previous"; exit 1; }
rm -r -- $previous
SWAP
  then echo "side panel updated on $host"
  else echo "side panel NOT updated on $host"; failed=1; fi
done
exit $failed
