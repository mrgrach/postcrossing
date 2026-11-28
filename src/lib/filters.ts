import type { Card, Dir } from "./types";

export interface FilterState {
  dirs: Dir[];
  /** inclusive year bounds, on the registration (received) date */
  yearFrom: number;
  yearTo: number;
  /** ISO-2 codes; empty = all */
  countries: string[];
  /** travel-time bounds in days */
  daysMax: number | null;
  /** free text over partner name / country / card id */
  q: string;
}

export const YEAR_MIN = 2015;

export function defaultFilters(yearMax: number): FilterState {
  return { dirs: ["sent", "received"], yearFrom: YEAR_MIN, yearTo: yearMax, countries: [], daysMax: null, q: "" };
}

export const yearOf = (unix: number) => new Date(unix * 1000).getUTCFullYear();

export function applyFilters(cards: Card[], f: FilterState): Card[] {
  const q = f.q.trim().toLowerCase();
  const set = f.countries.length ? new Set(f.countries) : null;
  return cards.filter((c) => {
    if (!f.dirs.includes(c.dir)) return false;
    const y = yearOf(c.received);
    if (y < f.yearFrom || y > f.yearTo) return false;
    if (set && !set.has(c.country)) return false;
    if (f.daysMax != null && c.days > f.daysMax) return false;
    if (q && !((c.user ?? "").toLowerCase().includes(q) ||
               c.country_name.toLowerCase().includes(q) ||
               c.place.toLowerCase().includes(q) ||
               c.id.toLowerCase().includes(q))) return false;
    return true;
  });
}

/** Filter state <-> URL, so any view is a shareable link. */
export function toParams(f: FilterState, yearMax: number): string {
  const p = new URLSearchParams();
  if (f.dirs.length === 1) p.set("dir", f.dirs[0]);
  if (f.yearFrom !== YEAR_MIN) p.set("from", String(f.yearFrom));
  if (f.yearTo !== yearMax) p.set("to", String(f.yearTo));
  if (f.countries.length) p.set("c", f.countries.join(","));
  if (f.daysMax != null) p.set("days", String(f.daysMax));
  if (f.q) p.set("q", f.q);
  return p.toString();
}

export function fromParams(search: string, yearMax: number): FilterState {
  const p = new URLSearchParams(search);
  const f = defaultFilters(yearMax);
  const dir = p.get("dir");
  if (dir === "sent" || dir === "received") f.dirs = [dir];
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : null);
  f.yearFrom = num("from") ?? f.yearFrom;
  f.yearTo = num("to") ?? f.yearTo;
  f.countries = p.get("c")?.split(",").filter(Boolean) ?? [];
  f.daysMax = num("days");
  f.q = p.get("q") ?? "";
  return f;
}

export const fmt = new Intl.NumberFormat("en-US");
export const fmtDate = (unix: number) =>
  new Date(unix * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
