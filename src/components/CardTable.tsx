import { useEffect, useMemo, useState } from "react";
import type { Card, Dir } from "../lib/types";
import { fmt, fmtDate } from "../lib/filters";
import { distance, useUnits } from "../lib/units";
import { cardUrl, CARD_LINK_REL } from "../lib/postcrossing";
import { shortName } from "../lib/names";

type SortKey = "id" | "place" | "user" | "sent" | "received" | "km" | "days";
type Way = "asc" | "desc";

const COLUMNS: { key: SortKey; label: string; numeric?: boolean; country?: never }[] = [
  { key: "id", label: "card" },
  { key: "place", label: "city" },
  // "member" is dropped at runtime when the data carries no usernames, which is
  // the default — see hasNames below and the privacy note in build_dataset.py.
  { key: "user", label: "member" },
  { key: "sent", label: "sent", numeric: true },
  { key: "received", label: "received", numeric: true },
  { key: "km", label: "distance", numeric: true },
  { key: "days", label: "days", numeric: true },
];

/** Sorts US-9 before US-10, which a plain string compare gets backwards. */
function compareId(a: string, b: string) {
  const [pa, na] = a.split("-");
  const [pb, nb] = b.split("-");
  return pa === pb ? Number(na) - Number(nb) : pa.localeCompare(pb);
}

function compare(a: Card, b: Card, key: SortKey) {
  switch (key) {
    case "id": return compareId(a.id, b.id);
    // Blank city or deleted account sorts last rather than leading the list.
    case "place": return (a.place || "￿").localeCompare(b.place || "￿");
    case "user": return (a.user || "￿").localeCompare(b.user || "￿");
    default: return a[key] - b[key];
  }
}

/**
 * The cards themselves. Sortable on every column, filterable by direction, and
 * capped by default because 2,946 rows of DOM is slow to paint — the cap is
 * always stated, never silent, and resets when the input or the controls change.
 */
export default function CardTable({
  cards,
  showCountry = true,
  showDirFilter = true,
  showSearch = true,
  cap = 250,
}: {
  cards: Card[];
  showCountry?: boolean;
  /** Off where the page already has its own direction control. */
  showDirFilter?: boolean;
  /** Off where the page already has its own search box. */
  showSearch?: boolean;
  cap?: number;
}) {
  const units = useUnits();
  const [sort, setSort] = useState<SortKey>("received");
  const [way, setWay] = useState<Way>("desc");
  const [dir, setDir] = useState<Dir | "all">("all");
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => setShowAll(false), [cards, sort, way, dir, q]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let kept = dir === "all" ? cards : cards.filter((c) => c.dir === dir);
    if (needle) {
      kept = kept.filter(
        (c) =>
          c.id.toLowerCase().includes(needle) ||
          (c.user ?? "").toLowerCase().includes(needle) ||
          c.place.toLowerCase().includes(needle) ||
          c.country_name.toLowerCase().includes(needle),
      );
    }
    const sorted = [...kept].sort((a, b) => compare(a, b, sort));
    return way === "asc" ? sorted : sorted.reverse();
  }, [cards, sort, way, dir, q]);

  const visible = showAll ? rows : rows.slice(0, cap);

  const click = (k: SortKey) => {
    if (k === sort) setWay(way === "asc" ? "desc" : "asc");
    // Text reads naturally A->Z; numbers and dates are most useful biggest-first.
    else { setSort(k); setWay(k === "id" || k === "place" || k === "user" ? "asc" : "desc"); }
  };

  // Whether this build carries usernames at all. One pass, not per row: an
  // empty member column on every row would be worse than no column.
  const hasNames = useMemo(() => cards.some((c) => c.user), [cards]);
  const counts = useMemo(() => ({
    all: cards.length,
    sent: cards.filter((c) => c.dir === "sent").length,
    received: cards.filter((c) => c.dir === "received").length,
  }), [cards]);

  // `sent` is derived as received - days, so it is accurate to the day but not
  // to the hour; Postcrossing's payload carries only the registration timestamp.
  const base = hasNames ? COLUMNS : COLUMNS.filter((col) => col.key !== "user");
  const cols = showCountry
    ? [...base.slice(0, 2), { key: "place" as SortKey, label: "country" }, ...base.slice(2)]
    : base;

  return (
    <>
      <div className="tablebar">
        {showDirFilter && (
          <div className="seg">
            {(["all", "sent", "received"] as const).map((d) => (
              <button key={d} type="button" onClick={() => setDir(d)} aria-pressed={dir === d}>
                {d !== "all" && (
                  <i style={{ background: d === "sent" ? "var(--sent)" : "var(--received)" }} />
                )}
                {d} {counts[d]}
              </button>
            ))}
          </div>
        )}
        {showSearch && (
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
                 placeholder={hasNames ? "card, member, town, country" : "card, town, country"}
                 aria-label="Search the cards" />
        )}
        {/* Phones get a list, not a table, so the column headers that sort it
            are gone; this select is the same sort in a form a thumb can use. */}
        <select className="sortpick" aria-label="Sort the cards"
                value={`${sort}:${way}`}
                onChange={(e) => { const [k, w] = e.target.value.split(":"); setSort(k as SortKey); setWay(w as Way); }}>
          <option value="received:desc">newest first</option>
          <option value="received:asc">oldest first</option>
          <option value="days:desc">longest in transit</option>
          <option value="days:asc">fastest</option>
          <option value="km:desc">farthest</option>
          <option value="km:asc">nearest</option>
          <option value="place:asc">town A–Z</option>
        </select>
        <span className="count">
          {rows.length === visible.length
            ? `${fmt.format(rows.length)} shown`
            : `${fmt.format(visible.length)} of ${fmt.format(rows.length)}`}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="note">No cards match.</p>
      ) : (
        <>
        {/* PHONE. Seven columns at 390px wrapped every city onto four lines and
            pushed dates and distance off screen. Below 600px each card is a
            three-line entry instead; CSS shows one or the other. */}
        <ul className="cardlist">
          {visible.map((c) => (
            <li key={c.id}>
              <div className="cl-top">
                <i style={{ background: c.dir === "sent" ? "var(--sent)" : "var(--received)" }} title={c.dir} />
                <a className="mono cardlink" href={cardUrl(c.id)} target="_blank" rel={CARD_LINK_REL}>{c.id}</a>
                <span className="mono">{c.days} days</span>
              </div>
              <div className="cl-place">
                {c.place || "rural"}{showCountry ? `, ${shortName(c.country_name)}` : ""}
              </div>
              <div className="mono cl-meta">
                {fmtDate(c.sent)} → {fmtDate(c.received)} · {distance(c.km, c.miles, units)}
              </div>
            </li>
          ))}
        </ul>
        <div className="cardtable" style={{ overflowX: "auto" }}>
          <table className="data sortable">
            <thead>
              <tr>
                {cols.map((col) => {
                  const isCountry = col.label === "country";
                  const active = !isCountry && sort === col.key;
                  return (
                    <th key={col.label} className={col.numeric ? "n" : undefined}
                        aria-sort={active ? (way === "asc" ? "ascending" : "descending") : undefined}>
                      {isCountry ? col.label : (
                        <button type="button" onClick={() => click(col.key)}>
                          {col.label}
                          <span aria-hidden="true">{active ? (way === "asc" ? "▲" : "▼") : ""}</span>
                        </button>
                      )}
                    </th>
                  );
                })}
                <th className="n">dir</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id}>
                  <td>
                    <a className="mono cardlink" href={cardUrl(c.id)} target="_blank" rel={CARD_LINK_REL}>
                      {c.id}
                    </a>
                  </td>
                  <td>{c.place || <span style={{ color: "var(--text-3)" }}>rural</span>}</td>
                  {showCountry && <td title={c.country_name}>{shortName(c.country_name)}</td>}
                  {hasNames && (
                    <td>{c.user || <span style={{ color: "var(--text-3)" }}>account deleted</span>}</td>
                  )}
                  <td className="n mut">{fmtDate(c.sent)}</td>
                  <td className="n">{fmtDate(c.received)}</td>
                  <td className="n">{distance(c.km, c.miles, units)}</td>
                  <td className="n">{c.days}</td>
                  <td className="n">
                    <i
                      title={c.dir}
                      style={{
                        display: "inline-block", width: 8, height: 8, borderRadius: 2,
                        background: c.dir === "sent" ? "var(--sent)" : "var(--received)",
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {rows.length > visible.length && (
        <button type="button" className="btn" style={{ marginTop: "var(--s-4)" }}
                onClick={() => setShowAll(true)}>
          show all {fmt.format(rows.length)}
        </button>
      )}
    </>
  );
}
