# postcrossed

A map, some charts, and eventually some writing, built from my own Postcrossing
history — 2,946 postcards across 61 countries since 2015.

Static Astro site. No backend, no API keys, no database.

## How the data works

Postcrossing's own map page, `/user/<name>/map`, defines two JavaScript globals
(`sentPostcards`, `receivedPostcards`) keyed by postcard id, each carrying the
partner's exact lat/lon. One authenticated request returns the entire history —
so there is no scraper and no pagination anywhere in this project.

```
scripts/fetch.mjs          log in, pull that page, extract both objects
        ↓ data/raw.json            a snapshot, overwritten every time
scripts/archive.py         merge into the durable record, never losing a fact
        ↓ data/archive.json        the source of truth
scripts/build_dataset.py   + country lookup, + origins, + aggregates
        ↓ public/data/cards.json      (2,946 records, the map reads this)
          public/data/summary.json    (precomputed stats, the pages read this)
```

**The scrape is not the source of truth.** Postcrossing shows no username for a
deleted account, so a plain re-scrape quietly loses information and the
"different people" counts drift downwards over time. `archive.py` merges each
snapshot into `data/archive.json` and never discards a name it already holds, so
the numbers stay correct however many people leave.

The archive separates counting from display: a departed member still counts as a
distinct person, but the site renders their card as *account deleted* rather than
republishing the name of someone who chose to leave.

`data/archive.json` is gitignored, because it holds other people's usernames. It
is also the only file here that cannot be regenerated. **Back it up.**

**Countries come from geometry.** The map payload has coordinates but no country,
so `build_dataset.py` ray-casts each point against Natural Earth admin-0
boundaries — pure standard library, ~0.4s for 1,940 distinct locations. It
validates itself against the postcard-id prefix on received cards: currently
**99.5% agreement**, the rest being genuine border cases.

**Origins are declared, not guessed.** Postcrossing's travel feature lets you post
from anywhere, and the id prefix records it (86 `GB`, 10 `CA`, 2 `RS` for me). But
Postcrossing only stores your *current* address, so history lives in
`config/origins.json` — prefix and/or date range → a real place. Add an entry
there whenever you move or travel, and the arcs start from the right spot.

## Setup

```bash
npm install
npm run dev
```

The app imports local snapshots from `public/data/` and reads
`config/special-origins.json`. A source-only checkout needs these files before
it can run. Keep the real snapshots, origin configuration, archives, and
geocoding cache local. For a public demo, use synthetic snapshots and origins.

## Refreshing the data

```bash
npm run refresh          # fetch, validate, back up, merge, and build
```

Use the macOS Keychain for authentication (see `.env.example`). The refresh
uses an authenticated Postcrossing map request. If the saved session expires,
renew it before refreshing again.

Postcrossing requires written permission for automated access. To rebuild
locally from the existing archive, run:

```bash
INCLUDE_NAMES=0 python3 scripts/build_dataset.py
npm run build
```

This rebuild uses the existing data on disk. Updating a hosted site requires
deploying the rebuilt pages and their data together.

The map page returns your whole history in one request, so there is nothing to
paginate — but everything after the fetch is incremental. `archive.py` reports
exactly what arrived:

```
archive: 2949 cards, 2817 with a name
  +3 new (1 received, 2 sent)
```

and prints `nothing new since the last refresh` when there is nothing to say.

Geocoding is cached per coordinate in the local `data/places.json`.
A partner's location never changes once resolved, so the 42MB gazetteer is only
loaded for coordinates never seen before. A refresh that brings in no new places
runs in about 0.05s and does not need the gazetteer on disk at all; one that does
will tell you to run `scripts/fetch-geo.sh` and name the file it wants.

Credentials live in the **macOS Keychain**, not in a file:

```bash
security add-generic-password -s postcrossing-map -a username -w
security add-generic-password -s postcrossing-map -a cookie   -w
```

`-w` with no value prompts, so the secret never enters your shell history. The
Keychain is encrypted at rest and unlocked by your login password, and unlike a
`.env` it does not sit inside the project where it can be committed, rsynced or
swept up by a backup. `fetch.mjs` checks environment variables, then the
Keychain, then `.env`, so adding a Keychain entry retires the plaintext copy.

Prefer a **session cookie** over a password: it is revocable by logging out and
cannot be used to change the account.

Because the data is plain JSON in `public/data/`, a refresh does not require a
rebuild — the numbers move on their own as postcards keep arriving.

## Deploying

`npm run deploy` builds and rsyncs `dist/` to `DEPLOY_HOST:DEPLOY_PATH`. It's a
pile of static files; any web server will do.

## Writing

Markdown or MDX in `src/content/blog/`, frontmatter `title`, `date`, optional
`summary` and `draft`. It shows up at `/blog/`.

## Colour

Blue = sent, orange = received, everywhere. Both steps are validated for
colour-vision deficiency against their surface, and every chart also ships a
table view, so nothing depends on colour alone.
