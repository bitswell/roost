#!/usr/bin/env bash
# Builds the installer for the machine it runs on, without GitHub Actions.
# Use it when a hosted runner is not available, or from another build host
# such as a Radicle runner. It performs the same steps as the workflow.
#
#   scripts/roost/build-local.sh                       # a local build
#   scripts/roost/build-local.sh --tag roost-v0.3.0    # named like the release
#   scripts/roost/build-local.sh --dev
#
# Expects Node and npm at the versions in package.json, and `npm ci` already
# run at the repository root. Files land in ./out; publish them with
# scripts/roost/publish-github.sh or `gh release upload <tag> out/*`.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
channel=""
label=""
while IFS='=' read -r key value; do
  case "$key" in
    channel) channel="$value" ;;
    label) label="$value" ;;
  esac
done < <(scripts/roost/channel.sh "$@")
test -n "$label"

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) platform=macos-arm64; source_path=darwin; copy=copyBinariesDarwin
    flags="--mac dir --arm64 -c.mac.type=development -c.mac.identity=null" ;;
  Darwin-x86_64) platform=macos-x64; source_path=darwin; copy=copyBinariesDarwin
    flags="--mac dir --x64 -c.mac.type=development -c.mac.identity=null" ;;
  Linux-x86_64) platform=linux-x64; source_path=linux; copy=copyBinaries
    flags="--linux AppImage" ;;
  *) echo "no Roost build is defined for $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac

echo "Building Roost $label for $platform ($channel channel)"
rm -rf packages/desktop/dist out
(cd packages/backend && npm run webpack:prod)
(cd packages/desktop && SOURCE_PATH="$source_path" npm run "$copy")
(cd packages/desktop && ENVFILE=.env.staging IS_LOCAL=true npm run build:prod)
# shellcheck disable=SC2086
(cd packages/desktop && USE_HARD_LINKS=false IS_LOCAL=true node_modules/.bin/electron-builder $flags -p never)
find packages/desktop/dist -type d -name tor \( -path '*/resources/tor' -o -path '*/Resources/tor' \) \
  -exec node scripts/check-tor-binaries.mjs --tor-dir {} \;
scripts/roost/package.sh "$platform" "$label"
echo "Done:"
find out -type f
