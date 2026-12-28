#!/usr/bin/env bash
# Attaches everything in ./out to a GitHub pre-release.
#
#   eval "$(scripts/roost/channel.sh ...)" style values are passed in:
#   scripts/roost/publish-github.sh <release_tag> <rolling> <sha> <title>
#
# A rolling release (dev, pull request) is deleted and made again at the new
# commit, so it only ever holds the latest build. A versioned release is
# created once and its files replaced if the same tag is rebuilt.
# Needs the gh CLI, GH_TOKEN and GH_REPO (or a checkout gh can read).
set -euo pipefail

release_tag="${1:?release tag}"
rolling="${2:?true or false}"
sha="${3:?commit}"
title="${4:?title}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
test -n "$(ls out 2>/dev/null)" || { echo "nothing in ./out to publish" >&2; exit 1; }

notes="Unsigned test build of commit $sha. See docs/roost/RELEASING.md for install steps."
if [ "$rolling" = true ]; then
  notes="$notes This release is replaced by every new build on its channel."
  gh release delete "$release_tag" --cleanup-tag --yes >/dev/null 2>&1 || true
  gh release create "$release_tag" --prerelease --target "$sha" --title "$title" --notes "$notes"
elif ! gh release view "$release_tag" >/dev/null 2>&1; then
  gh release create "$release_tag" --prerelease --verify-tag --title "$title" --notes "$notes"
fi
gh release upload "$release_tag" out/* --clobber
