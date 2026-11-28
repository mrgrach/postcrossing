import { layersWithPartialCustomTheme } from "protomaps-themes-base";

export type BasemapName = "protomaps" | "carto";
export type Projection = "globe" | "flat";

/**
 * THE PROJECTION SWITCH. "flat" restores the Mercator map with the Protomaps
 * basemap and its labels; "globe" renders the Earth as a sphere with deck.gl and
 * drops the tiled basemap entirely.
 *
 * The trade is labels for honesty. A Mercator map stretches the high latitudes
 * and cuts every arc that crosses the antimeridian; on a sphere a great circle
 * is just a great circle, which is what these 2,946 arcs actually are. The globe
 * has no place names, because deck.gl draws the land itself from a 165KB
 * Natural Earth outline rather than from vector tiles.
 */
export const PROJECTION: Projection = "flat";

/** Globe palette. Same two values as the Protomaps overrides, so the arcs keep
 *  the contrast they were validated for: 4.77:1 over water, 3.70:1 over land. */
export const GLOBE = {
  ocean: [14, 20, 26] as [number, number, number],   // #0e141a
  land: [34, 43, 52] as [number, number, number],    // #222b34
  border: [61, 71, 84] as [number, number, number],
};

/**
 * THE REVERT SWITCH. Set to "carto" to go back to the hosted CARTO basemap;
 * nothing else needs changing and no files need restoring.
 *
 * "protomaps" serves the basemap from this site's own host: one 43MB
 * world-z6.pmtiles file that the browser reads with HTTP range requests, so a
 * visitor downloads only the handful of tiles their viewport needs. Glyphs are
 * self-hosted too, which means the map has no third-party runtime dependency
 * at all: no API key, no quota, nothing to rate-limit or take away.
 *
 * The tradeoff is zoom. The extract stops at z6, so zooming past roughly
 * country level overzooms rather than revealing more detail. That is fine here
 * because the map opens at z1.35 and the content is the arcs, not the ground.
 */
export const BASEMAP: BasemapName = "protomaps";

/** Both modes use the dark ground: it takes the received series from ~2.8:1 to
 *  ~4.9:1 contrast. See src/styles/global.css. */
const CARTO_DARK = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

const base = () => import.meta.env.BASE_URL;

export function protomapsStyle() {
  return {
    version: 8 as const,
    glyphs: `${base()}map/fonts/{fontstack}/{range}.pbf`,
    sources: {
      protomaps: {
        type: "vector" as const,
        url: `pmtiles://${base()}map/world-z6.pmtiles`,
        attribution:
          '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    // Protomaps' own "dark" theme paints water #31353f and background #34373d,
    // which is far lighter than the CARTO ground this design was validated
    // against and drops the received series to 3.07:1. These overrides take it
    // back down: 4.77:1 over water, 3.70:1 over land, against a 3:1 bar for
    // graphical objects. Land stays 1.29:1 lighter than sea so coastlines read.
    //
    // NOTE the second argument is the theme NAME here, not the object that
    // namedTheme() returns — this variant looks the theme up itself and merges
    // the partial over it.
    layers: layersWithPartialCustomTheme(
      "protomaps",
      "dark",
      { background: "#0e141a", water: "#0e141a", earth: "#222b34" },
      "en",
    ),
  };
}

/** A style URL (CARTO) or an inline style object (Protomaps). */
export function basemapStyle() {
  return BASEMAP === "carto" ? CARTO_DARK : protomapsStyle();
}
