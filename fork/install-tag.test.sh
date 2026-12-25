#!/bin/zsh
# Run with zsh fork/install-tag.test.sh. Only the tag helper runs, with Git in memory.
set -eu -o pipefail
typeset -A published=(installed/42-7 old)
typeset -i pushes=0
failure=none

git() {
  local name ref sha
  case $1 in
    ls-remote)
      [[ $failure != offline ]] || return 1
      for name in ${(k)published}; do
        ref=refs/tags/$name
        if [[ $ref = ${~argv[-1]} ]]; then
          printf '%s\t%s\n' "$published[$name]" "$ref"
        fi
      done
      ;;
    push)
      (( ++pushes ))
      [[ $failure != rejected && $failure != offline ]] || return 1
      ref=${argv[-1]}
      sha=${ref%%:*}
      name=${ref#*:refs/tags/}
      [[ $sha != +* && $name == installed/42-<-> ]] || return 1
      [[ -z ${published[$name]-} ]] || return 1
      published[$name]=$sha
      [[ $failure != lost ]]
      ;;
    *) echo "unexpected git command: $*" >&2; exit 1 ;;
  esac
}
source "${0:A:h}/install-tag.sh"

# Both uploads choose 8 before either finishes. The second finishes first.
first=$(next_install_tag fork 42)
second=$(next_install_tag fork 42)
[[ $first == installed/42-8 && $second == $first ]]
publish_install_tag fork $second bbb
publish_install_tag fork $first aaa
[[ $published[installed/42-8] == bbb && $published[installed/42-9] == aaa ]]

failure=lost
publish_install_tag fork installed/42-10 ccc
[[ $published[installed/42-10] == ccc && ${#published} == 4 ]]

for failure in rejected offline; do
  before=$pushes
  if publish_install_tag fork installed/42-11 ddd; then exit 1; fi
  [[ $pushes == $(( before + 1 )) && ${#published} == 4 ]]
done
echo "Install tag tests passed"
