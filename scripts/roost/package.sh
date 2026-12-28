#!/usr/bin/env bash
# Turns what electron-builder left in packages/desktop/dist into the files we
# publish, in ./out, each with a SHA-256 checksum next to it.
#
#   scripts/roost/package.sh <platform> <label>
#   scripts/roost/package.sh macos-arm64 0.3.0
#
# <platform> is macos-arm64, macos-x64 or linux-x64. <label> comes from
# channel.sh and ends up in the file name.
set -euo pipefail

platform="${1:?platform (macos-arm64 | macos-x64 | linux-x64)}"
label="${2:?label, see scripts/roost/channel.sh}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
dist="$root/packages/desktop/dist"
out="$root/out"
mkdir -p "$out"

case "$platform" in
  macos-*)
    app="$(find "$dist" -maxdepth 2 -name 'Roost.app' -type d | head -n 1)"
    test -n "$app" || { echo "no Roost.app under $dist" >&2; exit 1; }
    # electron-builder with no identity leaves only the linker's signature on
    # the main binary, and Gatekeeper then calls a downloaded copy "damaged".
    # Sealing the whole bundle ad hoc turns that into the ordinary
    # "unverified developer" prompt.
    xattr -cr "$app"
    codesign --force --deep --sign - "$app"
    codesign --verify --deep --strict "$app"
    stage="$(mktemp -d)"
    ditto "$app" "$stage/Roost.app"
    ln -s /Applications "$stage/Applications"
    file="$out/Roost-$label-$platform.dmg"
    hdiutil create -volname Roost -srcfolder "$stage" -ov -format UDZO "$file"
    rm -rf "$stage"
    ;;
  linux-*)
    image="$(find "$dist" -maxdepth 1 -name '*.AppImage' | head -n 1)"
    test -n "$image" || { echo "no AppImage under $dist" >&2; exit 1; }
    file="$out/Roost-$label-$platform.AppImage"
    cp "$image" "$file"
    ;;
  *)
    echo "unknown platform '$platform'" >&2
    exit 2
    ;;
esac

(cd "$out" && shasum -a 256 "$(basename "$file")" > "$(basename "$file").sha256" && cat "$(basename "$file").sha256")
