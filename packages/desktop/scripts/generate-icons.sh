#!/usr/bin/env bash
# Regenerates the app icons in build-resources/ from the BESSER logo's class-box mark
# (docs/source/_static/besser_logo_light.png). Needs ImageMagick (`convert`).
# electron-builder derives the macOS .icns from icon.png; icon.ico is for Windows.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
src="$here/../../docs/source/_static/besser_logo_light.png"
out="$here/build-resources"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# The mark: the class box and its arrow, the left 222 px of the logo.
convert "$src" -crop 222x239+0+0 +repage -trim +repage -resize 600x600 "$tmp/mark.png"
# A white rounded square with the mark centred on it.
convert -size 1024x1024 xc:none -fill white -draw "roundrectangle 64,64 960,960 180,180" "$tmp/bg.png"
convert "$tmp/bg.png" "$tmp/mark.png" -gravity center -composite "$out/icon.png"
convert "$out/icon.png" -define icon:auto-resize=256,128,64,48,32,16 "$out/icon.ico"
mkdir -p "$out/icons"
for size in 16 32 48 64 128 256 512; do
  convert "$out/icon.png" -resize "${size}x${size}" "$out/icons/${size}x${size}.png"
done
echo "Icons written to $out"
