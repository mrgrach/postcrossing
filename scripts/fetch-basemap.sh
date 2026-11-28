#!/usr/bin/env bash
# Builds the self-hosted basemap: one world .pmtiles extract plus the glyphs the
# labels need. Both are large and regenerable, so they are gitignored.
#
# The planet build is ~128GB, but `pmtiles extract` reads it over HTTP range
# requests and pulls only the zoom levels asked for: z0-6 is about 43MB and
# takes a couple of seconds. The browser then range-requests individual tiles
# out of that file, so a visitor downloads only their viewport.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/map

MAXZOOM="${MAXZOOM:-6}"
BUILD="${BUILD:-$(date -v-1d +%Y%m%d 2>/dev/null || date -d yesterday +%Y%m%d)}"

if [ ! -f public/map/world-z6.pmtiles ]; then
  if ! command -v pmtiles >/dev/null 2>&1; then
    echo "pmtiles CLI not found."
    echo "  brew install protomaps/tap/pmtiles"
    echo "  or grab a binary: https://github.com/protomaps/go-pmtiles/releases"
    exit 1
  fi
  echo "extracting world z0-$MAXZOOM from build $BUILD ..."
  pmtiles extract "https://build.protomaps.com/$BUILD.pmtiles" \
    public/map/world-z6.pmtiles --maxzoom="$MAXZOOM"
fi

if [ ! -d "public/map/fonts/Noto Sans Regular" ]; then
  echo "fetching glyphs ..."
  tmp=$(mktemp -d)
  curl -sL "https://codeload.github.com/protomaps/basemaps-assets/tar.gz/refs/heads/main" \
    | tar -xz -C "$tmp"
  src="$tmp/basemaps-assets-main/fonts"
  mkdir -p public/map/fonts
  for f in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic"; do
    cp -R "$src/$f" public/map/fonts/
  done
  rm -rf "$tmp"
fi

du -sh public/map/world-z6.pmtiles public/map/fonts
