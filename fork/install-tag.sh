# Sourced by install.sh. Choose from the fork's published tags, independent of local tags.
next_install_tag() {
  local remote=$1 nightly=$2 last
  last=$(git ls-remote --refs --tags "$remote" "refs/tags/installed/$nightly-*" |
    sed -n 's|^.*/installed/[0-9]*-\([0-9][0-9]*\)$|\1|p' | sort -n | tail -1) || return 1
  echo "installed/$nightly-$(( ${last:-0} + 1 ))"
}

publish_install_tag() {
  local remote=$1 tag=$2 commit=$3 existing nightly=${2#installed/}
  nightly=${nightly%-*}
  # Push the frozen commit directly. A competing install can win between lookup and push.
  until git push -q --no-follow-tags "$remote" "${commit}:refs/tags/$tag"; do
    existing=$(git ls-remote --refs "$remote" "refs/tags/$tag") || return 1
    [[ -n $existing ]] || return 1
    [[ ${existing%%[[:space:]]*} == $commit ]] && break
    tag=$(next_install_tag "$remote" "$nightly") || return 1
  done
  echo "tagged  $tag"
}
