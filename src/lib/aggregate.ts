import { shortName } from "./names";
import type { Bucket, Card, CountryRow, Dir } from "./types";
import { yearOf } from "./filters";

export const DAY_EDGES = [0, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 1e6];

export function hist(values: number[], edges: number[]): Bucket[] {
  const out = edges.slice(0, -1).map((f, i) => ({ from: f, to: edges[i + 1], n: 0 }));
  for (const v of values) {
    for (const b of out) if (v >= b.from && v < b.to) { b.n++; break; }
  }
  return out;
}

export function perYear(cards: Card[], from: number, to: number) {
  const rows: { year: number; sent: number; received: number }[] = [];
  for (let y = from; y <= to; y++) rows.push({ year: y, sent: 0, received: 0 });
  const at = new Map(rows.map((r) => [r.year, r]));
  for (const c of cards) {
    const row = at.get(yearOf(c.received));
    if (row) row[c.dir]++;
  }
  return rows;
}

export function byCountry(cards: Card[]): CountryRow[] {
  const m = new Map<string, CountryRow>();
  for (const c of cards) {
    let e = m.get(c.country);
    if (!e) m.set(c.country, (e = { code: c.country, name: c.country_name, sent: 0, received: 0, total: 0 }));
    e[c.dir]++; e.total++;
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

export function travelDays(cards: Card[]): Record<Dir, Bucket[]> {
  return {
    sent: hist(cards.filter((c) => c.dir === "sent").map((c) => c.days), DAY_EDGES),
    received: hist(cards.filter((c) => c.dir === "received").map((c) => c.days), DAY_EDGES),
  };
}

export function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function totals(cards: Card[]) {
  return {
    cards: cards.length,
    sent: cards.filter((c) => c.dir === "sent").length,
    received: cards.filter((c) => c.dir === "received").length,
    countries: new Set(cards.map((c) => c.country)).size,
    // No partner count here. Usernames are stripped from the published cards,
    // so any client-side tally would read 0. The real figures are computed at
    // build time off the archive and live in summary.json.
    km: cards.reduce((a, c) => a + c.km, 0),
    miles: cards.reduce((a, c) => a + c.miles, 0),
    medianDays: median(cards.map((c) => c.days)),
  };
}

export interface CountryArc {
  key: string;
  dir: Dir;
  origin: string;
  olat: number;
  olon: number;
  /** centroid of the partners actually written to in this country */
  lat: number;
  lon: number;
  country: string;
  country_name: string;
  n: number;
  km: number;
  miles: number;
}

/**
 * Collapses cards into one arc per origin + destination country + direction.
 * 2,946 arcs become about 260.
 *
 * Grouped by ORIGIN too, not just country, so the travel-feature trips stay
 * honest: the cards posted from London keep leaving from London instead of
 * being averaged into a phantom mid-Atlantic home.
 *
 * The target is the mean position of the partners actually written to in that
 * country, not the country's geometric centre, so the arc lands where the post
 * really went.
 */
export function countryArcs(cards: Card[]): CountryArc[] {
  const g = new Map<string, Card[]>();
  for (const c of cards) {
    const k = `${c.origin}|${c.country}|${c.dir}`;
    const a = g.get(k);
    if (a) a.push(c); else g.set(k, [c]);
  }
  const out: CountryArc[] = [];
  for (const [key, v] of g) {
    const n = v.length;
    const sum = (f: (c: Card) => number) => v.reduce((a, c) => a + f(c), 0);
    out.push({
      key, dir: v[0].dir, origin: v[0].origin, olat: v[0].olat, olon: v[0].olon,
      lat: sum((c) => c.lat) / n,
      lon: sum((c) => c.lon) / n,
      country: v[0].country, country_name: v[0].country_name,
      n,
      km: Math.round(sum((c) => c.km) / n),
      miles: Math.round(sum((c) => c.miles) / n),
    });
  }
  // Heaviest last so the biggest flows draw on top.
  return out.sort((a, b) => a.n - b.n);
}

export interface CityPoint {
  key: string;
  lat: number;
  lon: number;
  /** "Munich" — what goes on the map */
  city: string;
  /** "Munich, Bavaria" — what goes in the tooltip */
  place: string;
  country: string;
  country_name: string;
  n: number;
  sent: number;
  received: number;
  /** the most recent few, for the tooltip */
  sample: { id: string; dir: Dir; received: number; days: number }[];
}

/**
 * One point per town a card actually reached.
 *
 * This is the answer to "show me the cities" — not a deeper basemap. Protomaps
 * at z0-6 is 43MB; the same world at street level is roughly 40GB, so the detail
 * cannot be self-hosted. But the archive already knows all 1,920 towns exactly,
 * because Postcrossing stores member locations as GeoNames points. Labelling
 * those is both cheaper and more useful: it shows only the places that are
 * actually part of this collection.
 */
export function cityPoints(cards: Card[]): CityPoint[] {
  const g = new Map<string, CityPoint>();
  for (const c of cards) {
    if (!c.place) continue;
    const key = `${c.lat},${c.lon}`;
    let e = g.get(key);
    if (!e) {
      e = { key, lat: c.lat, lon: c.lon, city: c.city || c.place, place: c.place,
            country: c.country, country_name: c.country_name,
            n: 0, sent: 0, received: 0, sample: [] };
      g.set(key, e);
    }
    e.n++; e[c.dir]++;
    e.sample.push({ id: c.id, dir: c.dir, received: c.received, days: c.days });
  }
  for (const e of g.values()) {
    e.sample.sort((a, b) => b.received - a.received);
    e.sample = e.sample.slice(0, 4);
  }
  // Busiest last so the biggest towns draw on top of their neighbours.
  return [...g.values()].sort((a, b) => a.n - b.n);
}

/** One point per country, at the mean position of the cards there. */
export function countryPoints(cards: Card[]): CityPoint[] {
  const g = new Map<string, CityPoint & { _lat: number; _lon: number }>();
  for (const c of cards) {
    let e = g.get(c.country);
    if (!e) {
      e = { key: c.country, lat: 0, lon: 0, _lat: 0, _lon: 0,
            city: shortName(c.country_name), place: c.country_name,
            country: c.country, country_name: c.country_name,
            n: 0, sent: 0, received: 0, sample: [] };
      g.set(c.country, e);
    }
    e.n++; e[c.dir]++; e._lat += c.lat; e._lon += c.lon;
  }
  return [...g.values()]
    .map((e) => ({ ...e, lat: e._lat / e.n, lon: e._lon / e.n }))
    .sort((a, b) => a.n - b.n);
}
