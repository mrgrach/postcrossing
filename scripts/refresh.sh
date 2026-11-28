#!/bin/bash
# Authorized refresh: fetch -> sanity-check -> back up -> merge -> rebuild.
#
# Run by hand:      bash scripts/refresh.sh
#
# The point of this wrapper rather than `npm run refresh` is the GUARD. A fetch
# that half-fails — expired cookie, Postcrossing changing the page, a captive
# wifi portal returning 200 with HTML — yields a small or empty raw.json, and
# archive.py would then merge that emptiness into the one irreplaceable file in
# the project. So nothing is merged until the scrape is shown to be plausible.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUPS="${POSTCROSSING_BACKUPS:-$HOME/Developer/postcrossing/backups}"
LOGDIR="$ROOT/logs"
LOG="$LOGDIR/refresh.log"
mkdir -p "$BACKUPS" "$LOGDIR"

say() { printf '%s  %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" | tee -a "$LOG"; }
die() { say "FAILED: $*"; exit 1; }

# --- node ---------------------------------------------------------------------
# Resolve Node from PATH or nvm so the script works outside interactive shells.
NODE="${NODE_BIN:-}"
[ -z "$NODE" ] && NODE="$(command -v node 2>/dev/null || true)"
if [ -z "$NODE" ] && [ -d "$HOME/.nvm/versions/node" ]; then
  NODE="$(ls -1d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -V | tail -1)"
fi
[ -x "$NODE" ] || die "no node found (set NODE_BIN=/path/to/node)"
export PATH="$(dirname "$NODE"):$PATH"
PY="$(command -v python3 || echo /usr/bin/python3)"
[ -x "$PY" ] || die "no python3 found"

count() {  # cards in a json file, or 0
  "$PY" - "$1" <<'PYEOF' 2>/dev/null || echo 0
import json,sys
try:
    d=json.load(open(sys.argv[1]))
    print(len(d if isinstance(d,list) else d.get("cards",d)))
except Exception:
    print(0)
PYEOF
}

cd "$ROOT" || die "cannot cd to $ROOT"
say "--- refresh starting (node $("$NODE" --version)) ---"

RAW="$ROOT/data/raw.json"
ARCHIVE="$ROOT/data/archive.json"
PREV_RAW=$(count "$RAW")
PREV_ARCHIVE=$(count "$ARCHIVE")
say "before: raw=$PREV_RAW archive=$PREV_ARCHIVE"

# Keep the old scrape so a bad fetch cannot destroy the last good one.
[ -f "$RAW" ] && cp "$RAW" "$RAW.prev"

# --- fetch --------------------------------------------------------------------
if ! "$NODE" scripts/fetch.mjs >>"$LOG" 2>&1; then
  [ -f "$RAW.prev" ] && mv "$RAW.prev" "$RAW"
  die "fetch.mjs exited non-zero — credentials expired? see $LOG"
fi

NEW_RAW=$(count "$RAW")
say "fetched: raw=$NEW_RAW (was $PREV_RAW)"

# --- the guard ----------------------------------------------------------------
# Your own sent/received history only ever grows: a partner deleting their
# account blanks their NAME but leaves the card. So a scrape smaller than the
# last one means the scrape is wrong, not that you lost postcards. 2% of slack
# absorbs any genuine edge case without letting a truncated page through.
FLOOR=$(( PREV_RAW * 98 / 100 ))
if [ "$NEW_RAW" -eq 0 ]; then
  mv "$RAW" "$ROOT/data/raw.rejected.json" 2>/dev/null
  [ -f "$RAW.prev" ] && mv "$RAW.prev" "$RAW"
  die "scrape returned 0 cards. Nothing merged. Bad scrape kept at data/raw.rejected.json"
fi
if [ "$PREV_RAW" -gt 0 ] && [ "$NEW_RAW" -lt "$FLOOR" ]; then
  mv "$RAW" "$ROOT/data/raw.rejected.json" 2>/dev/null
  [ -f "$RAW.prev" ] && mv "$RAW.prev" "$RAW"
  die "scrape shrank $PREV_RAW -> $NEW_RAW (floor $FLOOR). Nothing merged. Bad scrape kept at data/raw.rejected.json"
fi

# --- back up the irreplaceable file BEFORE merging ----------------------------
if [ -f "$ARCHIVE" ]; then
  cp "$ARCHIVE" "$BACKUPS/archive.$(date +%Y%m%d-%H%M%S).json" || die "could not back up archive.json"
  # keep the 30 most recent, drop the rest
  ls -1t "$BACKUPS"/archive.*.json 2>/dev/null | tail -n +31 | while read -r f; do rm -f "$f"; done
fi

# --- merge + rebuild ----------------------------------------------------------
"$PY" scripts/archive.py    >>"$LOG" 2>&1 || die "archive.py failed — archive.json is backed up in $BACKUPS"
INCLUDE_NAMES=0 "$PY" scripts/build_dataset.py >>"$LOG" 2>&1 || die "build_dataset.py failed"

# --- rebuild the SITE, not just the data ---------------------------------------
# Astro output is static, and the pages that show figures — the homepage totals,
# /stats, /cards, the country pages — `import summary from public/data/summary.json`
# at BUILD time. Regenerating the JSON alone therefore changes nothing a visitor
# sees on those pages: the km/miles total, the card count and the people counts
# all stay at their old values until the site is rebuilt.
#
# The React islands (map, explore, country view, all-cards) fetch the same JSON
# at RUNTIME, so they would update on their own. Skipping the build is what
# produces the worst outcome of the two: a map drawing 2,961 arcs beside a
# headline still reading 2,946. Rebuild, so the whole page agrees with itself.
if [ "${SKIP_BUILD:-}" = "1" ]; then
  say "SKIP_BUILD=1 — data updated, site NOT rebuilt (static pages still show the old figures)"
else
  NPM="$(dirname "$NODE")/npm"
  [ -x "$NPM" ] || NPM="$(command -v npm || true)"
  if [ -x "$NPM" ] && "$NPM" run build >>"$LOG" 2>&1; then
    say "site rebuilt"
  else
    die "site rebuild failed after merging data. Check $LOG and rerun npm run build."
  fi
fi

NEW_ARCHIVE=$(count "$ARCHIVE")
rm -f "$RAW.prev"

if [ "$NEW_ARCHIVE" -lt "$PREV_ARCHIVE" ]; then
  die "archive SHRANK $PREV_ARCHIVE -> $NEW_ARCHIVE. This should be impossible; restore from $BACKUPS"
fi

ADDED=$(( NEW_ARCHIVE - PREV_ARCHIVE ))
if [ "$ADDED" -gt 0 ]; then say "OK: +$ADDED new cards, archive now $NEW_ARCHIVE"
else                        say "OK: nothing new, archive still $NEW_ARCHIVE"; fi
say "--- refresh done ---"
