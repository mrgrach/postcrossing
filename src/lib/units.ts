import { useEffect, useState } from "react";

export type Unit = "metric" | "imperial";

export const UNIT_KEY = "units";

/**
 * Postcrossing computes and stores distances in MILES — the map payload returns
 * strings like "5,993 miles". The km on every card is our conversion of that, so
 * imperial display uses the stored miles rather than converting km back, which
 * would round twice.
 *
 * Feet never appears: the shortest card in the archive travelled 58 km (36 mi),
 * so there is no distance small enough to warrant it.
 */
export function distance(km: number, miles: number, u: Unit) {
  const n = new Intl.NumberFormat("en-US");
  return u === "imperial" ? `${n.format(miles)} mi` : `${n.format(km)} km`;
}

/** Reads the unit stamped on <html>, and follows it when the toggle flips. */
export function useUnits(): Unit {
  const [u, setU] = useState<Unit>("metric");
  useEffect(() => {
    const read = () =>
      setU(document.documentElement.dataset.units === "imperial" ? "imperial" : "metric");
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-units"] });
    return () => obs.disconnect();
  }, []);
  return u;
}
