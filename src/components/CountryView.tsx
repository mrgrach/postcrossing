import { useEffect, useMemo, useState } from "react";
import ArcMap from "./ArcMap";
import CardTable from "./CardTable";
import type { Card, Summary } from "../lib/types";
import type { CityPoint } from "../lib/aggregate";
import { fmt } from "../lib/filters";

/** One country's cards: its own map, and every postcard listed. */
export default function CountryView({ code }: { code: string }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [origins, setOrigins] = useState<Summary["origins"]>([]);
  const [town, setTown] = useState<string>("");

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    Promise.all([
      fetch(`${base}data/cards.json`).then((r) => r.json()),
      fetch(`${base}data/summary.json`).then((r) => r.json()),
    ])
      .then(([c, s]: [Card[], Summary]) => { setCards(c); setOrigins(s.origins); })
      .catch(() => setCards([]));
    // A town can arrive in the URL from a circle clicked on another page, which
    // is what makes "open Berlin" work from the world map.
    setTown(new URLSearchParams(window.location.search).get("town") ?? "");
  }, []);

  // Keep the town in the URL so the view is a link you can send someone.
  useEffect(() => {
    if (cards === null) return;
    const u = new URL(window.location.href);
    if (town) u.searchParams.set("town", town);
    else u.searchParams.delete("town");
    window.history.replaceState(null, "", u.pathname + u.search);
  }, [town, cards]);

  const mine = useMemo(
    () => (cards ?? []).filter((c) => c.country === code),
    [cards, code],
  );
  const shown = useMemo(
    () => (town ? mine.filter((c) => c.place === town) : mine),
    [mine, town],
  );

  if (!cards) return <div className="card note">Loading postcards…</div>;

  return (
    <div className="stack-5">
      {/* The map keeps the whole country in view; narrowing it to one circle
          would throw away the context that makes the selection meaningful. */}
      <ArcMap cards={mine} origins={origins} height="clamp(280px, 44vh, 420px)" fit
              onSelectTown={(t: CityPoint) => setTown(t.place)} />
      <div className="card">
        <div className="tablebar" style={{ marginBottom: "var(--s-3)" }}>
          <div className="h2" style={{ margin: 0 }}>{town || "The cards"}</div>
          {town && (
            <button type="button" className="btn" onClick={() => setTown("")}>
              clear · back to all {fmt.format(mine.length)}
            </button>
          )}
        </div>
        <p className="note" style={{ margin: "0 0 var(--s-4)" }}>
          {town
            ? `${fmt.format(shown.length)} ${shown.length === 1 ? "card" : "cards"} from ${town}.`
            : "Click a circle on the map to open a town."}
          {" "}Every id links to its page on Postcrossing. Postcrossing records only the
          registration date, so the posting date is worked back from the transit time and
          is accurate to the day.
        </p>
        <CardTable cards={shown} showCountry={false} />
      </div>
    </div>
  );
}
