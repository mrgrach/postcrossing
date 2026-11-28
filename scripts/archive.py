#!/usr/bin/env python3
"""Merge the latest scrape into a durable, append-only archive.

WHY THIS EXISTS
    Postcrossing shows no username for an account that has been deleted. A plain
    re-scrape therefore LOSES information: a partner who is named today is blank
    tomorrow, and the "different people" counts silently drift downwards.

    So the scrape is never the source of truth. data/archive.json is. Each run
    merges the new snapshot into it and never discards a fact it already holds:

      - a name seen once is kept forever, even after the account disappears
      - the first date a card was seen, and the date its account went away, are
        recorded, so "how many have left since I started archiving" is answerable
      - a card that vanishes from the scrape entirely is still kept

    Run before build_dataset.py. `npm run data` does both.
"""
import json, os, sys, datetime

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(HERE, "data")
RAW = os.path.join(D, "raw.json")
ARCHIVE = os.path.join(D, "archive.json")
RECOVERED = os.path.join(HERE, "config", "recovered-names.json")
TODAY = datetime.date.today().isoformat()


def load(path, default):
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


def main():
    if not os.path.exists(RAW):
        sys.exit("no data/raw.json — run `npm run fetch` first")

    raw = load(RAW, [])
    archive = load(ARCHIVE, {})
    fresh = not archive

    seen_now = set()
    added_ids, renamed, lost_ids = [], 0, []

    for r in raw:
        cid = r["id"]
        seen_now.add(cid)
        prior = archive.get(cid)

        if prior is None:
            archive[cid] = {**r, "first_seen": TODAY, "last_seen": TODAY, "account_gone": None}
            added_ids.append(cid)
            continue

        prior["last_seen"] = TODAY
        # Never let a blank overwrite a name we already hold. That is the whole point.
        if r.get("user"):
            if not prior.get("user"):
                prior["user"] = r["user"]
                renamed += 1
            prior["account_gone"] = None
        elif prior.get("user") and prior.get("account_gone") is None:
            prior["account_gone"] = TODAY
            lost_ids.append(cid)
        # Everything else is immutable history; refresh it anyway in case
        # Postcrossing corrects a coordinate or a transit time.
        for k in ("lat", "lon", "received_date", "days", "dist_mi", "dir"):
            if r.get(k) is not None:
                prior[k] = r[k]

    # Names dug out of old emails for accounts Postcrossing no longer reports.
    # They are marked account_gone so they COUNT as distinct people without the
    # site republishing the name of someone who has left. A recovered name is
    # never overwritten by a later blank scrape, same as any other.
    recovered = 0
    if os.path.exists(RECOVERED):
        for cid, name in load(RECOVERED, {}).items():
            if cid.startswith("_") or not name:
                continue
            row = archive.get(cid)
            if row is None:
                print(f"  ! recovered-names.json has {cid}, which is not in the archive",
                      file=sys.stderr)
                continue
            if not row.get("user"):
                row["user"] = name
                row["account_gone"] = row.get("account_gone") or TODAY
                row["recovered"] = True
                recovered += 1
    if recovered:
        print(f"  {recovered} name(s) restored from config/recovered-names.json",
              file=sys.stderr)

    missing = [c for c in archive if c not in seen_now]

    with open(ARCHIVE, "w") as f:
        json.dump(archive, f, separators=(",", ":"))

    named = sum(1 for v in archive.values() if v.get("user"))
    gone = sum(1 for v in archive.values() if v.get("account_gone"))
    print(f"archive: {len(archive)} cards, {named} with a name", file=sys.stderr)
    if fresh:
        print(f"  seeded from the current scrape; names are protected from here on",
              file=sys.stderr)
    elif not added_ids and not lost_ids and not renamed:
        print("  nothing new since the last refresh", file=sys.stderr)
    else:
        if added_ids:
            byd = {}
            for cid in added_ids:
                byd[archive[cid]["dir"]] = byd.get(archive[cid]["dir"], 0) + 1
            bits = ", ".join(f"{v} {k}" for k, v in sorted(byd.items()))
            print(f"  +{len(added_ids)} new ({bits})", file=sys.stderr)
            for cid in sorted(added_ids,
                              key=lambda c: archive[c]["received_date"], reverse=True)[:10]:
                a = archive[cid]
                when = datetime.date.fromtimestamp(int(a["received_date"]))
                who = a.get("user") or "account deleted"
                print(f"      {cid:14} {a['dir']:8} {when}  {who}", file=sys.stderr)
            if len(added_ids) > 10:
                print(f"      ... and {len(added_ids) - 10} more", file=sys.stderr)
        if renamed:
            print(f"  {renamed} names recovered", file=sys.stderr)
        if lost_ids:
            print(f"  {len(lost_ids)} account(s) deleted today; their names are kept:",
                  file=sys.stderr)
            for cid in lost_ids[:5]:
                print(f"      {cid:14} {archive[cid]['user']}", file=sys.stderr)
    print(f"  {gone} accounts have gone since archiving began "
          f"(their names are still held here)", file=sys.stderr)
    if missing:
        print(f"  {len(missing)} cards no longer in the scrape, kept anyway", file=sys.stderr)


main()
