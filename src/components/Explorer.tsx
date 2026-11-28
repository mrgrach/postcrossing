import { useEffect, useMemo, useState } from "react";
import ArcMap from "./ArcMap";
import CardTable from "./CardTable";
import { Figure, PerYear, TopCountries, TravelDays } from "./charts";
import type { Card, Summary } from "../lib/types";
import { applyFilters, defaultFilters, fmt, fmtDate, fromParams, toParams, YEAR_MIN, type FilterState } from "../lib/filters";
import { byCountry, perYear, totals, travelDays } from "../lib/aggregate";
import { distance, useUnits } from "../lib/units";
import { cardUrl, CARD_LINK_REL } from "../lib/postcrossing";

export default function Explorer() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState<FilterState>(() => defaultFilters(new Date().getUTCFullYear()));
  const units = useUnits();

  useEffect(() => {
    Promise.all([
      fetch(`${import.meta.env.BASE_URL}data/cards.json`).then((r) => r.json()),
      fetch(`${import.meta.env.BASE_URL}data/summary.json`).then((r) => r.json()),
    ])
      .then(([c, s]: [Card[], Summary]) => {
        const yearMax = s.perYear[s.perYear.length - 1].year;
        setCards(c); setSummary(s);
        setF(fromParams(window.location.search, yearMax));
      })
      .catch(() => setErr("Could not load the postcard data."));
  }, []);

  const yearMax = summary?.perYear.at(-1)?.year ?? new Date().getUTCFullYear();

  // Keep the URL in step so any view is a shareable link.
  useEffect(() => {
    if (!summary) return;
    const qs = toParams(f, yearMax);
    const next = qs ? `?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", next);
  }, [f, summary, yearMax]);

  const shown = useMemo(() => (cards ? applyFilters(cards, f) : []), [cards, f]);
  const t = useMemo(() => totals(shown), [shown]);
  const countries = useMemo(() => byCountry(shown), [shown]);

  if (err) return <div className="card" role="alert">{err}</div>;
  if (!cards || !summary) return <div className="card note">Loading postcards…</div>;

  const set = (patch: Partial<FilterState>) => setF((p) => ({ ...p, ...patch }));
  const toggleDir = (d: "sent" | "received") =>
    set({ dirs: f.dirs.includes(d) ? (f.dirs.length === 1 ? f.dirs : f.dirs.filter((x) => x !== d)) : [...f.dirs, d] });

  return (
    <>
      {/* filters in one row above the views */}
      <div className="card" style={{ marginBottom: "var(--s-4)" }}>
        <div className="filters">
          <div className="fgroup">
            <span className="flabel">direction</span>
            <div className="seg">
              {(["sent", "received"] as const).map((d) => (
                <button key={d} type="button" onClick={() => toggleDir(d)}
                        aria-pressed={f.dirs.includes(d)} className={f.dirs.includes(d) ? "on" : ""}>
                  <i style={{ background: d === "sent" ? "var(--sent)" : "var(--received)" }} aria-hidden="true" />
                  {d === "sent" ? "sent" : "received"}
                </button>
              ))}
            </div>
          </div>

          <div className="fgroup">
            <span className="flabel">years {f.yearFrom} to {f.yearTo}</span>
            {/* ONE range control with two thumbs: both inputs are stacked on a
                shared track, and the span between the thumbs is filled. Two
                side-by-side sliders read as two unrelated settings. */}
            <div className="dual" style={{
              ["--a" as any]: String((f.yearFrom - YEAR_MIN) / Math.max(1, yearMax - YEAR_MIN)),
              ["--b" as any]: String((f.yearTo - YEAR_MIN) / Math.max(1, yearMax - YEAR_MIN)),
            }}>
              <input type="range" min={YEAR_MIN} max={yearMax} value={f.yearFrom}
                     aria-label="First year"
                     onChange={(e) => set({ yearFrom: Math.min(+e.target.value, f.yearTo) })} />
              <input type="range" min={YEAR_MIN} max={yearMax} value={f.yearTo}
                     aria-label="Last year"
                     onChange={(e) => set({ yearTo: Math.max(+e.target.value, f.yearFrom) })} />
            </div>
          </div>

          <div className="fgroup">
            <label className="flabel" htmlFor="country">country</label>
            <select id="country" value={f.countries[0] ?? ""}
                    onChange={(e) => set({ countries: e.target.value ? [e.target.value] : [] })}>
              <option value="">All {summary.allCountries.length} countries</option>
              {summary.allCountries.map((c) => (
                <option key={c.code} value={c.code}>{c.name} ({c.total})</option>
              ))}
            </select>
          </div>

          <div className="fgroup">
            <label className="flabel" htmlFor="days">
              transit {f.daysMax == null ? "any" : `${f.daysMax} days or less`}
            </label>
            <input id="days" type="range" min={2} max={120} step={1} value={f.daysMax ?? 120}
                   onChange={(e) => set({ daysMax: +e.target.value >= 120 ? null : +e.target.value })} />
          </div>

          <div className="fgroup" style={{ flex: 1, minWidth: 160 }}>
            <label className="flabel" htmlFor="q">search</label>
            <input id="q" type="search" placeholder="town, country, card id" value={f.q}
                   onChange={(e) => set({ q: e.target.value })} />
          </div>

          <button type="button" className="btn" onClick={() => setF(defaultFilters(yearMax))}>
            reset
          </button>
        </div>

        <div className="count" style={{ marginTop: "var(--s-3)" }} aria-live="polite">
          showing <b>{fmt.format(t.cards)}</b>{" "}of {fmt.format(cards.length)} cards,{" "}
          {t.countries} {t.countries === 1 ? "country" : "countries"}, {distance(t.km, t.miles, units)}, median {t.medianDays} days in transit
        </div>
      </div>

      <ArcMap
        cards={shown}
        origins={summary.origins}
        height="clamp(320px, 52vh, 560px)"
        onSelectCountry={(iso) => set({ countries: [iso] })}
      />

      <div className="grid" style={{ gridTemplateColumns: "1fr", marginTop: "var(--s-4)" }}>
        <Figure title="Cards per year" note="By registration date.">
          <PerYear data={perYear(shown, f.yearFrom, f.yearTo)} />
        </Figure>
        <Figure title="Time in transit" note="Days between sending and registration.">
          <TravelDays data={travelDays(shown)} />
        </Figure>
        <Figure title="Top countries" note={`${countries.length} countries in the current selection.`}>
          <TopCountries rows={countries} limit={12} />
        </Figure>

        <Figure
          title="The cards"
          note={`${fmt.format(shown.length)} in the current selection. Posting dates are worked back from the transit time, so they are accurate to the day.`}
        >
          <CardTable cards={shown} showDirFilter={false} showSearch={false} />
        </Figure>
      </div>
    </>
  );
}
