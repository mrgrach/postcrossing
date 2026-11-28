import { useEffect, useState } from "react";
import CardTable from "./CardTable";
import type { Card } from "../lib/types";

/** Every postcard, both directions, every country. No map, no charts — just the archive. */
export default function AllCards() {
  const [cards, setCards] = useState<Card[] | null>(null);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/cards.json`)
      .then((r) => r.json())
      .then(setCards)
      .catch(() => setCards([]));
  }, []);

  if (!cards) return <div className="card note">Loading postcards…</div>;
  return <CardTable cards={cards} cap={100} />;
}
