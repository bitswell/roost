#!/usr/bin/env bash
# Decides which release channel a build belongs to and prints it as KEY=value
# lines. It is the one place that knows the rules, so every build host (GitHub
# Actions, a Radicle runner, a laptop) names and publishes builds the same way.
#
#   scripts/roost/channel.sh                     # from the CI environment
#   scripts/roost/channel.sh --tag roost-v0.3.0  # a versioned release
#   scripts/roost/channel.sh --dev               # the rolling dev build
#   scripts/roost/channel.sh --pr 12             # the rolling build of a pull request
#
# Channels:
#   release  a roost-v* tag        -> pre-release named after the tag, kept
#   dev      a push to the branch  -> pre-release "roost-dev", replaced each time
#   pr       a pull request        -> pre-release "roost-pr-<n>", replaced each time
#   local    anything else         -> files only, nothing published
set -euo pipefail

sha="${ROOST_SHA:-${GITHUB_SHA:-$(git rev-parse HEAD)}}"
dev_branch="${ROOST_DEV_BRANCH:-roost}"
tag=""
pr=""
force_dev=""

case "${1:-}" in
  --tag) tag="${2:?--tag needs a roost-v* tag}" ;;
  --pr) pr="${2:?--pr needs a number}" ;;
  --dev) force_dev=1 ;;
  "") ;;
  *) echo "usage: channel.sh [--tag roost-vX.Y.Z | --dev | --pr N]" >&2; exit 2 ;;
esac

if [ -z "$tag$pr$force_dev" ]; then
  case "${GITHUB_EVENT_NAME:-}" in
    pull_request) pr="${ROOST_PR_NUMBER:?ROOST_PR_NUMBER is not set}" ;;
    workflow_dispatch) tag="${ROOST_MANUAL_TAG:-}" ;;
  esac
  case "${GITHUB_REF:-}" in
    refs/tags/roost-v*) tag="${tag:-${GITHUB_REF#refs/tags/}}" ;;
    "refs/heads/$dev_branch") [ -n "$tag$pr" ] || force_dev=1 ;;
  esac
fi

short="${sha:0:7}"
if [ -n "$tag" ]; then
  case "$tag" in
    roost-v[0-9]*) ;;
    *) echo "'$tag' is not a roost-v* tag" >&2; exit 1 ;;
  esac
  channel="release"; label="${tag#roost-v}"; release_tag="$tag"; rolling=false
  title="Roost $label (test build)"
elif [ -n "$pr" ]; then
  case "$pr" in *[!0-9]*) echo "'$pr' is not a pull request number" >&2; exit 1 ;; esac
  channel="pr"; label="pr$pr-$short"; release_tag="roost-pr-$pr"; rolling=true
  title="Roost pull request $pr ($short)"
elif [ -n "$force_dev" ]; then
  channel="dev"; label="dev-$short"; release_tag="roost-dev"; rolling=true
  title="Roost dev build ($short)"
else
  channel="local"; label="local-$short"; release_tag=""; rolling=false
  title="Roost local build ($short)"
fi

printf 'channel=%s\nlabel=%s\nrelease_tag=%s\nrolling=%s\ntitle=%s\nsha=%s\n' \
  "$channel" "$label" "$release_tag" "$rolling" "$title" "$sha"
