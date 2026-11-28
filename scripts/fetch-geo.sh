#!/usr/bin/env bash
# One-off download of the two reference datasets the build needs. Both are large
# and regenerable, so they are gitignored rather than committed.
#
#   Natural Earth admin-0 (public domain) -> country polygons
#   GeoNames cities500 + admin1 (CC BY 4.0) -> city and state/province names
set -euo pipefail
cd "$(dirname "$0")/../data"

[ -f ne_50m_countries.geojson ] || curl -sL -o ne_50m_countries.geojson \
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson"

if [ ! -f cities500.txt ]; then
  curl -sL -o cities500.zip "https://download.geonames.org/export/dump/cities500.zip"
  unzip -o -q cities500.zip && rm cities500.zip
fi
[ -f admin1CodesASCII.txt ] || curl -sL -o admin1CodesASCII.txt \
  "https://download.geonames.org/export/dump/admin1CodesASCII.txt"

ls -lh ne_50m_countries.geojson cities500.txt admin1CodesASCII.txt
