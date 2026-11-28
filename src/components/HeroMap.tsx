import { useEffect, useState } from "react";
import ArcMap from "./ArcMap";
import type { Card, Summary } from "../lib/types";

/** The landing map: every card, no controls in the way. */
export default function HeroMap({ height = 620 }: { height?: number | string }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [origins, setOrigins] = useState<Summary["origins"]>([]);

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    Promise.all([
      fetch(`${base}data/cards.json`).then((r) => r.json()),
      fetch(`${base}data/summary.json`).then((r) => r.json()),
    ]).then(([c, s]: [Card[], Summary]) => { setCards(c); setOrigins(s.origins); }).catch(() => {});
  }, []);

  return <ArcMap cards={cards} origins={origins} height={height} spin />;
}
