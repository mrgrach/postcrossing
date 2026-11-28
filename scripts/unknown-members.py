#!/usr/bin/env python3
"""List every card whose member Postcrossing no longer names.

Writes data/unknown-members.csv, newest first, so the ones most likely to still
be findable in old notification emails are at the top. Anything you recover goes
into config/recovered-names.json as "postcard id": "username"; archive.py folds
it in on the next run and the counts correct themselves.

Recovered names COUNT but are never displayed: the account is gone, and its owner
does not get republished here.
"""
import json, csv, datetime, os, sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(HERE, "data")

archive = json.load(open(os.path.join(D, "archive.json")))
cards = {x["id"]: x for x in json.load(open(os.path.join(HERE, "public", "data", "cards.json")))}

rows = []
for cid, v in archive.items():
    if v.get("user"):
        continue
    card = cards.get(cid, {})
    recv = int(v["received_date"])
    rows.append({
        "postcard_id": cid,
        "direction": v["dir"],
        "sent": datetime.date.fromtimestamp(recv - v["days"] * 86400).isoformat(),
        "registered": datetime.date.fromtimestamp(recv).isoformat(),
        "days": v["days"],
        "country": card.get("country_name", ""),
        "town": card.get("place", ""),
        "distance_km": card.get("km", ""),
        "url": f"https://www.postcrossing.com/postcards/{cid}",
    })

if not rows:
    print("every card has a member name", file=sys.stderr)
    sys.exit()

rows.sort(key=lambda r: r["registered"], reverse=True)
out = os.path.join(D, "unknown-members.csv")
with open(out, "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

sent = sum(1 for r in rows if r["direction"] == "sent")
print(f"{len(rows)} cards with no member name ({sent} sent, {len(rows)-sent} received)",
      file=sys.stderr)
print(f"  {rows[-1]['registered']} .. {rows[0]['registered']}  ->  {out}", file=sys.stderr)
