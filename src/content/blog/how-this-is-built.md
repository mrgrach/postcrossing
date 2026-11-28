---
title: How this site is built
date: 2026-09-15
summary: One page of Postcrossing holds the whole dataset. Everything here follows from that.
---

## The whole dataset is on one page

Postcrossing's own map page, `/user/<name>/map`, defines two JavaScript globals —
`sentPostcards` and `receivedPostcards` — keyed by postcard id, each carrying the
partner's exact latitude and longitude. No pagination, no API key, no scraping
loop. One authenticated request returns everything.

That single fact decided the architecture. `scripts/fetch.mjs` logs in, pulls that
page, and extracts the two objects by balanced-brace matching. It writes
`data/raw.json` and stops there.

## Countries come from geometry, not from an API

The map payload has coordinates but no country. Rather than call a geocoder
thousands of times, `scripts/build_dataset.py` ray-casts each point against
Natural Earth's admin-0 boundaries — pure standard library, no dependencies,
about four tenths of a second for 1,940 distinct locations.

It's worth checking work like this rather than trusting it. For received cards the
postcard id prefix already names the sender's country, so the two can be compared:
**99.5% agreement**. The handful that disagree are border cases — a `CN` id
resolving to Hong Kong, a `DE` id landing in Switzerland — which is what you'd
expect from people who live near a line on a map.

## Arcs start where I was standing

Postcrossing's travel feature lets you send a card from wherever you happen to be,
and the id prefix records it: 86 of my sent cards start with `GB`, ten with `CA`,
two with `RS`. Drawing those as arcs out of Seattle would be a lie.

The catch is that Postcrossing only stores your *current* address, so history has
to be declared. `config/origins.json` maps prefixes and date ranges to real places —
London, Vancouver, Belgrade — and the build resolves each card to where I actually
posted it.

## Refreshing

`npm run refresh` re-fetches and rebuilds. The data lands in `public/data/`, so a
refresh is just two JSON files — the numbers on the site move on their own as the
postcards keep arriving.
