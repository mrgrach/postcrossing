#!/usr/bin/env python3
"""Join the raw Postcrossing scrape with an offline country lookup.

Input : data/raw.json                      (written by scripts/fetch.mjs)
        data/ne_50m_countries.geojson      (Natural Earth admin-0)
Output: src/data/cards.json
"""
import json, math, os, sys
from collections import Counter

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # project root
D = os.path.join(HERE, "data")
OUT = os.path.join(HERE, "public", "data")
CFG = json.load(open(os.path.join(HERE, "config", "origins.json")))
HOMES = CFG["homes"]
TRIPS = CFG["trips"]

def home_at(ts):
    """Your registered address on a given date. Ranges are inclusive; first match wins."""
    import datetime as _dt
    d = _dt.date.fromtimestamp(ts).isoformat()
    for h in HOMES:
        if h.get("from") and d < h["from"]:
            continue
        if h.get("to") and d > h["to"]:
            continue
        return h
    return HOMES[-1]

def origin_for(card):
    """Where the card physically started.

    Sent: the trip city if it went out under Postcrossing's travel feature (the id
    prefix names the country you posted from), otherwise home on the send date.
    Received: it landed at whatever address was registered when you logged it —
    which is NOT always Kenmore, since you moved three times.
    """
    if card["dir"] == "sent":
        import datetime as _dt
        prefix = card["id"].split("-")[0]
        d = _dt.date.fromtimestamp(card["sent_ts"]).isoformat()
        for t in TRIPS:
            # A prefix can cover more than one trip (CA = Vancouver and Victoria),
            # so trips are date-ranged too; first match wins.
            if t["prefix"] != prefix:
                continue
            if t.get("from") and d < t["from"]:
                continue
            if t.get("to") and d > t["to"]:
                continue
            return t
        return home_at(card["sent_ts"])
    return home_at(card["received"])

# ---------- country index ----------------------------------------------------
CC_NAME = {}


def load_countries():
    g = json.load(open(os.path.join(D, "ne_50m_countries.geojson")))
    out = []
    for f in g["features"]:
        p = f["properties"]
        iso = p.get("ISO_A2_EH") or p.get("ISO_A2") or ""
        if iso in ("-99", "", None):
            iso = (p.get("ISO_A3_EH") or "")[:2]
        name = p.get("NAME") or p.get("NAME_LONG") or iso
        geom = f["geometry"]
        if not geom:
            continue
        if iso and iso not in ("-99", ""):
            CC_NAME.setdefault(iso, name)
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        for poly in polys:
            xs = [c[0] for c in poly[0]]; ys = [c[1] for c in poly[0]]
            out.append({"iso": iso, "name": name, "rings": poly,
                        "bbox": (min(xs), min(ys), max(xs), max(ys))})
    return out

def in_ring(x, y, ring):
    """Ray casting. ring = [[lon,lat], ...]"""
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y):
            xint = (xj - xi) * (y - yi) / (yj - yi) + xi
            if x < xint:
                inside = not inside
        j = i
    return inside

def locate(lon, lat, countries):
    for c in countries:
        x0, y0, x1, y1 = c["bbox"]
        if not (x0 <= lon <= x1 and y0 <= lat <= y1):
            continue
        rings = c["rings"]
        if in_ring(lon, lat, rings[0]) and not any(in_ring(lon, lat, h) for h in rings[1:]):
            return c["iso"], c["name"]
    return None

def nearest(lon, lat, countries):
    """Fallback for coastal/offshore points: nearest polygon vertex."""
    best, bestd = None, 1e18
    for c in countries:
        x0, y0, x1, y1 = c["bbox"]
        cx = min(max(lon, x0), x1); cy = min(max(lat, y0), y1)
        if (cx - lon) ** 2 + (cy - lat) ** 2 > bestd:
            continue
        for pt in c["rings"][0]:
            d = (pt[0] - lon) ** 2 + (pt[1] - lat) ** 2
            if d < bestd:
                bestd, best = d, (c["iso"], c["name"])
    return best, math.sqrt(bestd)

# ---------- places (city / state / province) ---------------------------------
def load_places():
    """GeoNames gazetteer. Postcrossing stores user locations as GeoNames points,
    so 92% of partner coordinates match a city record EXACTLY to five decimals —
    this is a lookup, not a guess. The rest fall back to the nearest populated
    place within 25 km; beyond that the address is genuinely rural and only the
    country is reported."""
    need = ["cities500.txt", "admin1CodesASCII.txt"]
    for f in need:
        if not os.path.exists(os.path.join(D, f)):
            sys.exit(f"missing {f} — run: bash scripts/fetch-geo.sh")

    adm = {}
    for line in open(os.path.join(D, "admin1CodesASCII.txt"), encoding="utf-8"):
        f = line.rstrip("\n").split("\t")
        if len(f) >= 2:
            adm[f[0]] = f[1]

    exact, grid = {}, {}
    for line in open(os.path.join(D, "cities500.txt"), encoding="utf-8"):
        f = line.rstrip("\n").split("\t")
        if len(f) < 15:
            continue
        lat, lon = float(f[4]), float(f[5])
        rec = {"city": f[1], "cc": f[8], "admin1": f[10],
               "pop": int(f[14] or 0), "lat": lat, "lon": lon}
        exact.setdefault((round(lat, 5), round(lon, 5)), []).append(rec)
        grid.setdefault((int(lat // 1), int(lon // 1)), []).append(rec)
    return exact, grid, adm


def resolve_place(lat, lon, exact, grid, adm):
    hit = exact.get((round(lat, 5), round(lon, 5)))
    if hit:
        # a shared coordinate means duplicate records; the largest is the place
        r = max(hit, key=lambda x: x["pop"])
        return r, 0.0

    # Distances in km on a local flat projection. A degree of longitude shrinks
    # with cos(latitude): treating it as 111 km everywhere (the old code) made a
    # town 17 km away in Finland look like 30+ km and left those cards rural.
    best, bd = None, 1e18
    kx = 111.32 * math.cos(math.radians(lat))
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for r in grid.get((int(lat // 1) + dy, int(lon // 1) + dx), ()):
                d = ((r["lat"] - lat) * 111.32) ** 2 + ((r["lon"] - lon) * kx) ** 2
                if d < bd:
                    bd, best = d, r
    km = math.sqrt(bd) if best else 1e9
    return best, km


NEAR_KM = 25     # within this, the town IS the place
NEAR_MAX_KM = 80 # beyond NEAR_KM but within this, label the card "near <town>"


def _norm(x):
    """Loose key for spotting a region that merely repeats the city or country:
    'State of Berlin' vs 'Berlin', 'St.-Petersburg' vs 'Saint Petersburg'."""
    x = x.lower()
    for junk in ("state of ", "city of ", "province of ", "region of ",
                 " region", " province", " oblast", " prefecture"):
        x = x.replace(junk, "")
    x = "".join(ch for ch in x if ch.isalnum())
    return x.replace("saint", "st")


def place_label(city, region, country):
    """'City, Region' — but only when the region actually adds information."""
    if not city:
        return ""
    if not region:
        return city
    c, r, k = _norm(city), _norm(region), _norm(country)
    if r == k or r in c or c in r:
        return city
    return f"{city}, {region}"


# ---------- summary ----------------------------------------------------------
def summarize(cards):
    """Precomputed aggregates so the landing page never loads the full dataset."""
    import datetime, time
    sent = [c for c in cards if c["dir"] == "sent"]
    recv = [c for c in cards if c["dir"] == "received"]

    seen = {datetime.date.fromtimestamp(c["received"]).year for c in cards}
    # Fill the full span: a year with no cards is a fact worth drawing, not a gap
    # to skip on the axis.
    years = list(range(min(seen), max(seen) + 1))
    per_year = []
    for y in years:
        per_year.append({
            "year": y,
            "sent": sum(1 for c in sent if datetime.date.fromtimestamp(c["received"]).year == y),
            "received": sum(1 for c in recv if datetime.date.fromtimestamp(c["received"]).year == y),
        })

    by_country = {}
    for c in cards:
        e = by_country.setdefault(c["country"], {
            "code": c["country"], "name": c["country_name"],
            "sent": 0, "received": 0, "km": 0, "_days": [], "_cities": Counter(), "_years": set(),
        })
        e[c["dir"]] += 1
        e["km"] += c["km"]
        e["_days"].append(c["days"])
        if c["city"]:   # a "near <town>" label is not a town the card went to
            e["_cities"][c["place"]] += 1
        e["_years"].add(datetime.date.fromtimestamp(c["received"]).year)
    for e in by_country.values():
        d = sorted(e.pop("_days"))
        yrs = e.pop("_years")
        e["total"] = e["sent"] + e["received"]
        e["medianDays"] = d[len(d) // 2] if d else 0
        cities = e.pop("_cities")
        e["cities"] = len(cities)
        # The single most-written-to place. "towns" on its own tracks the card
        # count almost exactly (median 1.38 cards per town), so it says little;
        # which town, and how concentrated, is the part worth showing.
        top = cities.most_common(1)
        e["topCity"] = {"place": top[0][0], "n": top[0][1]} if top else None
        e["firstYear"] = min(yrs) if yrs else None
        e["lastYear"] = max(yrs) if yrs else None
    top = sorted(by_country.values(), key=lambda e: -e["total"])

    def hist(vals, edges):
        out = [{"from": edges[i], "to": edges[i + 1], "n": 0} for i in range(len(edges) - 1)]
        for v in vals:
            for b in out:
                if b["from"] <= v < b["to"]:
                    b["n"] += 1
                    break
        return out

    origins = {}
    for c in cards:
        o = origins.setdefault(c["origin"], {"name": c["origin"], "lat": c["olat"],
                                             "lon": c["olon"], "n": 0})
        o["n"] += 1

    def pick(rows, key, rev=False):
        r = sorted(rows, key=lambda c: c[key], reverse=rev)[0]
        # no "user": summary.json is published, and usernames never are
        return {k: r[k] for k in ("id", "dir", "country_name", "days", "km", "miles", "received")}

    by_city = {}
    for c in cards:
        if not c["city"]:
            continue
        k = (c["city"], c["region"], c["country_name"])
        e = by_city.setdefault(k, {"city": c["city"], "region": c["region"],
                                   "place": c["place"], "country": c["country_name"], "n": 0})
        e["n"] += 1
    top_cities = sorted(by_city.values(), key=lambda e: -e["n"])[:20]

    return {
        "generated": int(time.time()),
        "topCities": top_cities,
        "cities": len(by_city),
        "totals": {
            "cards": len(cards), "sent": len(sent), "received": len(recv),
            "countries": len(by_country),
            # Postcrossing returns an empty username for accounts that have since
            # been deleted; 132 such cards would otherwise collapse to one member.
            "partners": len({c["_name"] for c in cards if c["_name"]}),
            "partnersUnknown": sum(1 for c in cards if not c["_name"]),
            "partnersGone": len({c["_name"] for c in cards if c["_name"] and c["gone"]}),
            "sentTo": len({c["_name"] for c in sent if c["_name"]}),
            "receivedFrom": len({c["_name"] for c in recv if c["_name"]}),
            "mutual": len({c["_name"] for c in sent if c["_name"]} &
                          {c["_name"] for c in recv if c["_name"]}),
            # miles is Postcrossing's own figure; km is our conversion of it, so
            # imperial display must use this rather than converting back.
            "km": sum(c["km"] for c in cards),
            "miles": sum(c["miles"] for c in cards),
        },
        "perYear": per_year,
        "topCountries": top[:20],
        "allCountries": top,
        "travelDays": {
            "sent": hist([c["days"] for c in sent], [0,3,5,7,10,14,21,30,45,60,90,10**6]),
            "received": hist([c["days"] for c in recv], [0,3,5,7,10,14,21,30,45,60,90,10**6]),
        },
        "distance": hist([c["km"] for c in cards], [0,1000,2500,5000,7500,10000,12500,15000,10**6]),
        "origins": sorted(origins.values(), key=lambda o: -o["n"]),
        "records": {
            "fastest": pick(cards, "days"), "slowest": pick(cards, "days", True),
            "farthest": pick(cards, "km", True), "nearest": pick(cards, "km"),
        },
        "medianDays": {
            "sent": sorted(c["days"] for c in sent)[len(sent)//2],
            "received": sorted(c["days"] for c in recv)[len(recv)//2],
        },
    }

# ---------- build ------------------------------------------------------------
GEO_CACHE = os.path.join(D, "places.json")


def resolve_new(uniq, cache):
    """Resolve only coordinates we have never seen before.

    Every partner location is permanent once resolved, so the expensive part of
    this build — loading a 2.9MB country geojson and a 39MB gazetteer, then
    ray-casting and nearest-neighbouring every point — only ever needs to run for
    genuinely new ones. A refresh that brings in a handful of postcards touches a
    handful of coordinates, and a refresh that brings in none touches the
    gazetteer not at all, so it is not even required to be on disk.
    """
    # Also re-resolve rural entries cached before the "near <town>" label existed.
    missing = [c for c in uniq
               if f"{c[0]},{c[1]}" not in cache
               or (not cache[f"{c[0]},{c[1]}"]["city"] and "near" not in cache[f"{c[0]},{c[1]}"])]
    if not missing:
        print("places: 0 new coordinates, gazetteer not needed", file=sys.stderr)
        return 0

    for f in ("cities500.txt", "admin1CodesASCII.txt", "ne_50m_countries.geojson"):
        if not os.path.exists(os.path.join(D, f)):
            sys.exit(f"{len(missing)} new coordinates need {f} — run: bash scripts/fetch-geo.sh")

    countries = load_countries()
    exact, grid, adm = load_places()
    print(f"resolving {len(missing)} new coordinate(s) "
          f"against {len(countries)} polygons", file=sys.stderr)

    ex = near_n = none_n = 0
    for lat, lon in missing:
        r, km = resolve_place(lat, lon, exact, grid, adm)
        entry = {"city": "", "region": "", "cc": ""}
        if r is not None and km <= NEAR_KM:
            ex += (km == 0.0); near_n += (km > 0.0)
            entry = {"city": r["city"],
                     "region": adm.get(f"{r['cc']}.{r['admin1']}", ""),
                     "cc": r["cc"]}
        else:
            none_n += 1
            # Rural: no town is the place, but the nearest one orients a reader.
            # Kept apart from `city` so town counts never include it.
            entry["near"] = r["city"] if (r is not None and km <= NEAR_MAX_KM) else ""
            entry["near_region"] = adm.get(f"{r['cc']}.{r['admin1']}", "") if entry["near"] else ""
            entry["near_km"] = round(km) if entry["near"] else None

        hit = locate(lon, lat, countries)
        if hit is None:
            hit, _ = nearest(lon, lat, countries)
        iso, cname = hit or ("??", "Unknown")
        # A matched city record names its own country, which beats ray-casting a
        # point against a border polygon.
        if entry["cc"] and entry["cc"] in CC_NAME:
            iso, cname = entry["cc"], CC_NAME[entry["cc"]]
        entry["iso"], entry["country"] = iso, cname
        cache[f"{lat},{lon}"] = entry

    print(f"places: {ex} exact, {near_n} nearest<=25km, {none_n} rural "
          f"({sum(1 for c in missing if cache[f'{c[0]},{c[1]}'].get('near'))} labelled 'near')", file=sys.stderr)
    return len(missing)


def main():
    # The ARCHIVE, not the scrape. See scripts/archive.py: a re-scrape loses the
    # usernames of anyone who has deleted their account, so it is never the
    # source of truth.
    arch = os.path.join(D, "archive.json")
    if not os.path.exists(arch):
        sys.exit("no data/archive.json — run: python3 scripts/archive.py")
    recs = list(json.load(open(arch)).values())
    uniq = sorted({(r["lat"], r["lon"]) for r in recs})

    cache = json.load(open(GEO_CACHE)) if os.path.exists(GEO_CACHE) else {}
    before = len(cache)
    print(f"{len(recs)} cards, {len(uniq)} unique coords, {before} already resolved",
          file=sys.stderr)

    added = resolve_new(uniq, cache)
    if added:
        json.dump(cache, open(GEO_CACHE, "w"), separators=(",", ":"))

    cards = []
    for r in recs:
        pl = cache[f"{r['lat']},{r['lon']}"]
        iso, cname = pl["iso"], pl["country"]
        miles = int(r["dist_mi"].replace(" miles", "").replace(",", ""))
        recv = int(r["received_date"])
        sent_ts = recv - r["days"] * 86400   # day-accurate; exact value not in map payload
        o = origin_for({"dir": r["dir"], "id": r["id"], "sent_ts": sent_ts, "received": recv})
        cards.append({
            "id": r["id"],
            "dir": r["dir"],
            "lat": r["lat"], "lon": r["lon"],
            # `user` is for DISPLAY. Someone who deleted their account is not
            # re-published by name here, even though the archive still holds it.
            "user": "" if r.get("account_gone") else r.get("user", ""),
            # `_name` is for COUNTING only and is stripped before writing. It is
            # what keeps "different people" correct after an account disappears:
            # two deleted accounts are still two people.
            "_name": r.get("user", ""),
            "gone": bool(r.get("account_gone")),
            "country": iso, "country_name": cname,
            "city": pl["city"],
            "region": pl["region"],
            "place": place_label(pl["city"], pl["region"], cname)
                     or (("near " + place_label(pl["near"], pl.get("near_region", ""), cname))
                         if pl.get("near") else ""),
            "olat": o["lat"], "olon": o["lon"], "origin": o["name"],
            "sent": sent_ts,
            "received": recv,
            "days": r["days"],
            "km": round(miles * 1.609344),
            "miles": miles,
        })

    # validation: for RECEIVED cards the id prefix is the sender's country
    ok = bad = 0
    mism = Counter()
    for c in cards:
        if c["dir"] != "received":
            continue
        pre = c["id"].split("-")[0]
        if len(pre) == 2:
            if pre == c["country"]:
                ok += 1
            else:
                bad += 1
                mism[(pre, c["country"])] += 1
    print(f"\nvalidation vs card-id prefix (received): {ok} match, {bad} differ "
          f"({100*ok/(ok+bad):.1f}% agreement)", file=sys.stderr)
    for (a, b), n in mism.most_common(12):
        print(f"   id={a} geo={b}  x{n}", file=sys.stderr)

    for d in ("sent", "received"):
        oc = Counter(c["origin"] for c in cards if c["dir"] == d)
        print(f"\n{d} origins:", dict(oc.most_common()), file=sys.stderr)

    os.makedirs(OUT, exist_ok=True)
    summary = summarize(cards)

    # PRIVACY. cards.json is a PUBLISHED artifact - it ships to the website and,
    # if this repo is public, into git history where deleting it later retracts
    # nothing. It carried 2,814 other people's real Postcrossing usernames.
    #
    # Names are still read from the archive and still COUNT: summarize() has
    # already run above, off `_name`, so "1,409 wrote to / 1,405 heard from" and
    # every partner figure on /stats stay exact. Only the published rows lose
    # them.
    #
    # Stripping is the DEFAULT, not a flag you must remember: a build that
    # forgets the flag is the safe one, not the leaky one. Set INCLUDE_NAMES=1
    # for a private local build if you want the member column back.
    keep_names = os.environ.get("INCLUDE_NAMES") == "1"
    for c in cards:
        c.pop("_name", None)   # never leaves the build, in either mode
        if not keep_names:
            c.pop("user", None)
    if keep_names:
        print("\n!! INCLUDE_NAMES=1 - cards.json CONTAINS 2,814 real usernames."
              "\n!! Do not commit or deploy this build.", file=sys.stderr)
    json.dump(cards, open(os.path.join(OUT, "cards.json"), "w"), separators=(",", ":"))
    json.dump(summary, open(os.path.join(OUT, "summary.json"), "w"),
              separators=(",", ":"))
    print(f"\nwrote public/data/cards.json + summary.json ({len(cards)} cards)", file=sys.stderr)

main()
