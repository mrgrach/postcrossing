import { useEffect, useMemo, useRef, useState } from "react";
import DeckGL from "@deck.gl/react";
import { ArcLayer, GeoJsonLayer, ScatterplotLayer, SolidPolygonLayer, TextLayer } from "@deck.gl/layers";
import { _GlobeView as GlobeView, MapView, WebMercatorViewport } from "@deck.gl/core";
import { Map } from "react-map-gl/maplibre";
import maplibregl from "maplibre-gl";
import { Protocol } from "pmtiles";
import "maplibre-gl/dist/maplibre-gl.css";
import { BASEMAP, GLOBE, PROJECTION, basemapStyle } from "../lib/basemap";
import type { Card } from "../lib/types";
import { fmtDate } from "../lib/filters";
import { distance, useUnits } from "../lib/units";
import { cardUrl } from "../lib/postcrossing";
import { countryArcs, cityPoints, countryPoints, type CountryArc, type CityPoint } from "../lib/aggregate";

// The pmtiles:// protocol has to exist before any style referencing it loads.
// Registering it twice throws, so this is idempotent and module-scoped.
let pmtilesReady = false;
function ensurePmtiles() {
  if (pmtilesReady || PROJECTION === "globe" || BASEMAP !== "protomaps") return;
  maplibregl.addProtocol("pmtiles", new Protocol().tile);
  pmtilesReady = true;
}

/** Series colours, stepped per surface. Blue = sent, orange = received. */
const THEME = {
  light: {
    sent: [57, 135, 229] as [number, number, number],
    received: [217, 89, 38] as [number, number, number],
    origin: [255, 255, 255] as [number, number, number],
  },
  dark: {
    sent: [57, 135, 229] as [number, number, number],
    received: [217, 89, 38] as [number, number, number],
    origin: [255, 255, 255] as [number, number, number],
  },
};

function useResolvedTheme(): "light" | "dark" {
  const [t, setT] = useState<"light" | "dark">("light");
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const read = () => {
      const stamped = document.documentElement.dataset.theme;
      setT(stamped === "dark" || (stamped !== "light" && mq.matches) ? "dark" : "light");
    };
    read();
    mq.addEventListener("change", read);
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => { mq.removeEventListener("change", read); obs.disconnect(); };
  }, []);
  return t;
}

/**
 * Arc legibility. With 2,946 arcs and 2,814 of them going to a different person,
 * there is no natural grouping to lean on — every line is its own. Drawn opaque
 * they read as one mass. Three things fix that, and none of them is glow:
 *
 *  ALPHA   low enough that a single arc is faint and only overlap accumulates,
 *          so density becomes the signal instead of noise.
 *  HEIGHT  varied by distance, so arcs sharing a corridor sit at different
 *          altitudes instead of stacking into one stripe.
 *  WIDTH   sub-pixel minimum, so zooming out thins the mass rather than merging it.
 *
 * Deliberately NOT additive blending: blue over orange sums to white, which would
 * destroy the sent/received encoding exactly where the map is densest.
 */
const ARC = {
  heightNear: 0.22,
  // Was 0.95. An arc bows to roughly this fraction of its span ABOVE the straight
  // line, so the tall setting pushed long routes far past the top of the frame no
  // matter how far the view was zoomed out. Zoom padding alone cannot fix that;
  // the arch itself has to be lower.
  heightFar: 0.6,
};

/**
 * Arc weight scales with how many arcs are on screen.
 *
 * The values that keep 2,946 overlapping arcs legible make 97 of them look
 * anaemic, and a country page or a tight filter draws far fewer. Interpolating
 * on log10(n) between a sparse and a dense preset means the homepage is
 * unchanged, a filtered /explore view firms up as it narrows, and a country page
 * with a handful of cards draws them boldly. One rule, no flags.
 */
const SPARSE = { alphaSource: 215, alphaTarget: 75, width: 2.6, widthMinPixels: 1.8 };
const DENSE = { alphaSource: 70, alphaTarget: 14, width: 1, widthMinPixels: 0.6 };

function arcWeight(n: number) {
  // ~20 arcs and fewer count as sparse; ~3,000 and up as dense.
  const lo = Math.log10(20), hi = Math.log10(3000);
  const t = Math.min(1, Math.max(0, (Math.log10(Math.max(n, 1)) - lo) / (hi - lo)));
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    alphaSource: Math.round(mix(SPARSE.alphaSource, DENSE.alphaSource)),
    alphaTarget: Math.round(mix(SPARSE.alphaTarget, DENSE.alphaTarget)),
    width: mix(SPARSE.width, DENSE.width),
    widthMinPixels: mix(SPARSE.widthMinPixels, DENSE.widthMinPixels),
  };
}

/**
 * How much room to leave around the data. Arcs bow well outside the straight
 * line between their endpoints, and at country level they are drawn thick, so a
 * frame that merely contains the endpoints clips the arcs themselves. PAD is
 * subtracted from the computed zoom: each 1.0 is one halving of scale.
 */
const PAD = { arcs: 0.55, circles: 0.2 };

// The plate is about 2.3:1, so the vertical span is only ~43% of the horizontal
// one. Arc arches need that headroom, which is why the opening zoom is lower
// than "fit the endpoints" would suggest, and why the pitch is shallow — tilt
// compresses the top of the frame exactly where the arches are.
const INITIAL_FLAT = { longitude: -25, latitude: 34, zoom: 0.55, pitch: 14, bearing: 0 };
/**
 * The whole-world opening view. At zoom z the world is 512·2^z px wide, so at
 * the old fixed zoom (0.55, ~750px) a wide screen showed the world TWICE side
 * by side. Zoom in just enough that one world fills the box; the poles crop,
 * which costs nothing because nobody there sends postcards. The pitch is
 * dropped too: a tilted plane is narrower at the top, which brought the second
 * copy back along the upper edge.
 */
function worldView(width: number) {
  if (!width) return INITIAL_FLAT;
  const z = Math.log2(width / 512) + 0.05;
  return z <= INITIAL_FLAT.zoom ? INITIAL_FLAT : { longitude: 10, latitude: 28, zoom: z, pitch: 0, bearing: 0 };
}
// A globe wants the whole sphere in frame and no tilt of its own.
const INITIAL_GLOBE = { longitude: -40, latitude: 25, zoom: 1.6, pitch: 0, bearing: 0 };

/** One full turn of the landing map, in seconds. */
const SPIN_SECONDS = 120;
// Built once: a fresh view object every render makes deck rebuild its viewports.
// repeat draws the layers on every world copy, so the world wraps as it drifts.
const FLAT_VIEW = new MapView({ id: "flat", repeat: true });
const GLOBE_VIEW = new GlobeView({ id: "globe", resolution: 12 });

/** Covers the sphere so the far hemisphere cannot show through the near one. */
const WORLD: [number, number][] = [
  [-180, 90], [0, 90], [180, 90], [180, -90], [0, -90], [-180, -90],
];

/**
 * Frames a view on the endpoints supplied. Longitudes are averaged as unit
 * vectors so a set straddling the antimeridian does not average to the middle
 * of the wrong ocean.
 */
function fitView(cards: Card[], endpointsOnly = false, pad = PAD.arcs) {
  if (!cards.length) return null;
  let sx = 0, sy = 0, minLat = 90, maxLat = -90;
  const pts: [number, number][] = [];
  for (const c of cards) {
    pts.push([c.lon, c.lat]);
    // In town mode the origins are irrelevant: including them pulls the frame
    // back across an ocean and squashes every town into one unreadable knot.
    if (!endpointsOnly) pts.push([c.olon, c.olat]);
  }
  for (const [lon, lat] of pts) {
    const r = (lon * Math.PI) / 180;
    sx += Math.cos(r); sy += Math.sin(r);
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
  }
  const lon = (Math.atan2(sy / pts.length, sx / pts.length) * 180) / Math.PI;
  const latitude = (minLat + maxLat) / 2;
  // Widest angular gap from the centre longitude decides how far to pull back.
  let spanLon = 0;
  for (const [l] of pts) {
    let d = Math.abs(l - lon);
    if (d > 180) d = 360 - d;
    spanLon = Math.max(spanLon, d);
  }
  const span = Math.max(spanLon * 2, maxLat - minLat, 4);
  const zoom = Math.max(0.5, Math.min(4.5, Math.log2(360 / span) - pad));
  return { longitude: lon, latitude, zoom, pitch: 22, bearing: 0 };
}

export default function ArcMap({
  cards,
  origins = [],
  height = 560,
  interactive = true,
  onSelectCountry,
  fit = false,
  onSelectTown,
  spin = false,
}: {
  cards: Card[];
  origins?: { name: string; lat: number; lon: number; n: number }[];
  height?: number | string;
  interactive?: boolean;
  /** When given, clicking a country arc filters to that country. */
  onSelectCountry?: (iso: string) => void;
  /** Frame the view on the cards supplied, instead of opening on the whole world. */
  fit?: boolean;
  /** Handle a town click in place. Without it, clicking navigates to the town. */
  onSelectTown?: (town: CityPoint) => void;
  /** Drift the world slowly west to east until the reader touches the map. */
  spin?: boolean;
}) {
  const mode = useResolvedTheme();
  const units = useUnits();
  const c = THEME[mode];
  const globe = PROJECTION === "globe";
  ensurePmtiles();
  // Built once. Called inline it returned a fresh object on every render, which
  // makes react-map-gl call setStyle again each time.
  const mapStyle = useMemo(() => basemapStyle(), []);
  /**
   * TOUCH. A finger has no hover, so the tooltips — which are the only thing
   * naming what an arc or a circle IS — never appear, and the first tap goes
   * straight to an external Postcrossing page. You cannot find out what you are
   * about to open. So on touch the interaction becomes two-step: the first tap
   * on a mark shows its tooltip, a second tap on that same mark follows it, and
   * a tap on empty map dismisses. Desktop hover is untouched.
   *
   * Detected from a real touch pointerdown rather than `pointer: coarse`,
   * because hybrid laptops report a fine pointer while still being touched, and
   * this way the map adapts to how it is actually being used right now.
   */
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const onDown = (e: PointerEvent) => { if (e.pointerType === "touch") setCoarse(true); };
    window.addEventListener("pointerdown", onDown, { passive: true });
    return () => window.removeEventListener("pointerdown", onDown);
  }, []);
  // Which mark is currently "armed" for a second tap. A ref, not state: it is
  // read inside the memoized layer callbacks, where state would go stale.
  const armed = useRef<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  // The map's width, rounded to 40px so a resize does not reset the view on
  // every pixel. Used to open the world map wide enough to fill the box.
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBoxW(Math.round(e.contentRect.width / 40) * 40));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The toggle chooses the SHAPE. Zoom chooses the DETAIL, the way every map
  // people already know behaves — no asking them to pick an aggregation level.
  // Circles are ALWAYS the opening shape, on every map (owner's choice,
  // 23 Nov 2026). Arcs come in two ways: the toggle, or by focusing a circle,
  // which draws the arcs of just that town's or country's cards.
  const [shapePick, setShape] = useState<"arcs" | "circles">("circles");
  // "auto" follows zoom, which is the right default; pinning a level lets you
  // ask for country circles while zoomed in, or towns while zoomed out.
  // A country page (fit) is already one country, so it opens on its towns:
  // a single country-sized circle there says nothing.
  const [level, setLevel] = useState<"auto" | "countries" | "towns">(fit ? "towns" : "auto");
  const initial = useMemo(
    () => (fit ? fitView(cards, false, PAD.arcs) ?? INITIAL_FLAT : globe ? INITIAL_GLOBE : worldView(boxW)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fit, cards.length, globe, boxW],
  );
  // The view the map OPENS on matches the default shape: circles get their own
  // (tighter) fit, the same one the toggle applies.
  const opening = useMemo(
    () => (fit && !globe ? fitView(cards, true, PAD.circles) ?? initial : initial),
    // Deliberately keyed on length only: this is the INITIAL view, and
    // recomputing it on every filter change would yank the camera around while
    // someone is panning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initial, interactive, fit, cards.length, globe],
  );
  const [viewState, setViewState] = useState<any>(opening);
  useEffect(() => setViewState(opening), [opening]);
  // Must come AFTER viewState exists — reading it above is a temporal dead zone
  // and the island fails to hydrate with "Cannot access 'viewState' before
  // initialization", which shows up as a missing map rather than an obvious error.
  const autoDetailed = (viewState?.zoom ?? INITIAL_FLAT.zoom) >= 2.2;
  /**
   * SPIN. The landing map drifts east at one turn per SPIN_SECONDS. Any touch
   * (drag, wheel, click, hovering a mark) stops it for good: once the reader is
   * looking at something, the map must hold still. It never starts for
   * prefers-reduced-motion, and it pauses while the tab is hidden or the map is
   * scrolled out of view, so it costs nothing when nobody is watching.
   */
  const [spinning, setSpinning] = useState(false);
  const stopSpin = () => setSpinning(false);
  useEffect(() => {
    if (!spin || globe || !cards.length) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    setSpinning(true);
  }, [spin, globe, cards.length]);
  useEffect(() => {
    if (!spinning) return;
    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    if (boxRef.current) io.observe(boxRef.current);
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 100);
      last = now;
      if (visible && document.visibilityState === "visible") {
        setViewState((v: any) => {
          let lon = v.longitude + (dt / 1000) * (360 / SPIN_SECONDS);
          if (lon > 180) lon -= 360;
          return { ...v, longitude: lon };
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [spinning]);
  const detailed = level === "auto" ? autoDetailed : level === "towns";
  // NO ARCS AT COUNTRY LEVEL (owner's choice, 23 Nov 2026). Every route at
  // once was a solid fan over the US and Europe, and on the zoomed world view
  // the long great circles ran off the top of the frame. At country level the
  // map is circles only; hovering a country circle still draws that country's
  // own arcs. The arcs pick is remembered and comes back at town level.
  const shape: "arcs" | "circles" = detailed ? shapePick : "circles";
  const [hover, setHover] = useState<{ x: number; y: number; card: Card } | null>(null);
  const [gHover, setGHover] = useState<{ x: number; y: number; arc: CountryArc } | null>(null);
  const grouped = useMemo(
    () => (shape === "arcs" && !detailed ? countryArcs(cards) : []),
    [cards, shape, detailed],
  );
  const dots = useMemo(
    () => (shape === "circles" ? (detailed ? cityPoints(cards) : countryPoints(cards)) : []),
    [cards, shape, detailed],
  );
  const [tHover, setTHover] = useState<{ x: number; y: number; town: CityPoint } | null>(null);
  // A clicked circle PINS its tooltip: it stops following the pointer and
  // becomes clickable, so every card in it can be opened. Hover alone cannot do
  // that, because the tooltip would vanish the moment the pointer moved onto it.
  const [pinned, setPinned] = useState(false);
  const unpin = () => { setPinned(false); armed.current = null; };
  // The cards behind the focused circle, drawn as arcs. This is where arcs earn
  // their place: one town's or one country's journeys read clearly, where all
  // 3,000 at once are a fan of colour.
  const focusKey = shape === "circles" ? tHover?.town.key ?? null : null;
  const focusCards = useMemo(() => {
    if (!focusKey) return [] as Card[];
    return detailed
      ? cards.filter((c) => `${c.lat},${c.lon}` === focusKey)
      : cards.filter((c) => c.country === focusKey);
  }, [cards, focusKey, detailed]);
  const [land, setLand] = useState<unknown>(null);

  useEffect(() => {
    if (!globe) return;
    fetch(`${import.meta.env.BASE_URL}map/land-110m.json`)
      .then((r) => r.json())
      .then(setLand)
      .catch(() => {});
  }, [globe]);

  const w = useMemo(() => arcWeight(cards.length), [cards.length]);

  const layers = useMemo(() => {
    // Received under sent, so the two sets stay legible where they overlap.
    const ordered = [...cards].sort((a, b) => (a.dir === b.dir ? 0 : a.dir === "received" ? -1 : 1));

    const ground = globe
      ? [
          new SolidPolygonLayer({
            id: "ocean",
            data: [WORLD],
            getPolygon: (d: unknown) => d as [number, number][],
            stroked: false,
            filled: true,
            getFillColor: [...GLOBE.ocean, 255],
          }),
          new GeoJsonLayer({
            id: "land",
            data: land as never,
            stroked: true,
            filled: true,
            getFillColor: [...GLOBE.land, 255],
            getLineColor: [...GLOBE.border, 255],
            lineWidthMinPixels: 0.5,
            pickable: false,
          }),
        ]
      : [];

    if (shape === "circles") {
      const maxN = Math.max(1, ...dots.map((t) => t.n));
      // Label the busiest towns only, and let the budget grow as you zoom in.
      // A plain count threshold does not work: Germany has 396 towns that all
      // clear any threshold at once and collapse into mush, while a sparse
      // country would be left bare. A fixed budget reads well at every scale.
      // (deck.gl's CollisionFilterExtension is the "proper" tool here and was
      // tried first — it suppressed every label rather than thinning them.)
      const z = viewState?.zoom ?? 1.35;
      const budget = z >= 6 ? 48 : z >= 4.5 ? 30 : z >= 3 ? 20 : detailed ? 14 : 24;
      // Biggest towns first, and a label is dropped if its box would overlap
      // one already placed. A count budget alone still piled names on top of
      // each other wherever towns are dense (the Ruhr on the Germany page).
      // Relative screen positions depend only on zoom, so this is keyed on zoom.
      const vp = new WebMercatorViewport({
        longitude: viewState?.longitude ?? 0, latitude: viewState?.latitude ?? 0,
        zoom: z, width: boxW || 800, height: boxRef.current?.clientHeight || 500,
      });
      const fs = detailed ? 11 : 12;
      const boxes: [number, number, number, number][] = [];
      const labelled: CityPoint[] = [];
      for (const d of [...dots].sort((a, b) => b.n - a.n)) {
        if (labelled.length >= budget) break;
        const [x, y] = vp.project([d.lon, d.lat]);
        const w = d.city.length * fs * 0.62 + 6, h = fs + 4;
        const b: [number, number, number, number] = [x - w / 2, y - (detailed ? 11 : 14) - h, x + w / 2, y - (detailed ? 11 : 14)];
        if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
        boxes.push(b);
        labelled.push(d);
      }
      return [
        ...ground,
        new ArcLayer<Card>({
          id: "focus-arcs",
          data: focusCards,
          greatCircle: !globe,
          getSourcePosition: (d) => [d.olon, d.olat],
          getTargetPosition: (d) => [d.lon, d.lat],
          getSourceColor: (d) => [...(d.dir === "sent" ? c.sent : c.received), 230],
          getTargetColor: (d) => [...(d.dir === "sent" ? c.sent : c.received), 150],
          getHeight: (d) => {
            if (globe) return 0.6;
            const t = Math.min(d.km / 17000, 1);
            return ARC.heightNear + (ARC.heightFar - ARC.heightNear) * t;
          },
          getWidth: focusCards.length > 60 ? 1.2 : 2,
          widthMinPixels: 1,
          pickable: false,
          updateTriggers: { getSourceColor: mode, getTargetColor: mode },
        }),
        new ScatterplotLayer<CityPoint>({
          id: "dots",
          data: dots,
          getPosition: (d) => [d.lon, d.lat],
          getRadius: (d) => (detailed ? 2 : 4) + (detailed ? 7 : 16) * Math.sqrt(d.n / maxN),
          radiusUnits: "pixels",
          radiusMinPixels: 2.5,
          getFillColor: (d) =>
            d.sent >= d.received ? [...c.sent, 210] : [...c.received, 210],
          stroked: true,
          lineWidthMinPixels: 1,
          getLineColor: [11, 14, 18, 200],
          pickable: interactive,
          autoHighlight: interactive,
          highlightColor: [255, 255, 255, 230],
          onHover: (info) => {
            if (coarse || pinned) return;   // touch uses onClick; a pinned tooltip stays put
            setTHover(info.object && interactive ? { x: info.x, y: info.y, town: info.object } : null);
          },
          onClick: (info) => {
            if (!interactive || !info.object) return;
            // Click (or tap) pins the tooltip with the full, clickable card list.
            // Opening the town / country is a link inside it.
            setTHover({ x: info.x, y: info.y, town: info.object as CityPoint });
            setPinned(true);
            setHover(null); setGHover(null);
          },
          updateTriggers: { getFillColor: mode, getRadius: detailed },
        }),
        new TextLayer<CityPoint>({
          id: "town-labels",
          data: labelled,
          getPosition: (d) => [d.lon, d.lat],
          // City only. "Munich, Bavaria" is twice the width for no extra meaning
          // at map scale; the region is in the tooltip.
          getText: (d) => d.city,
          getSize: detailed ? 11 : 12,
          sizeUnits: "pixels",
          getColor: [233, 237, 241, 225],
          getPixelOffset: [0, detailed ? -11 : -14],
          fontFamily: "ui-monospace, monospace",
          outlineWidth: 3,
          outlineColor: [11, 14, 18, 255],
          fontSettings: { sdf: true },
          // "auto" builds the glyph atlas from the labels themselves; the
          // default ASCII set drew Köln as "K ln" and Nürnberg as "N rnberg".
          characterSet: "auto",
          getTextAnchor: "middle",
          getAlignmentBaseline: "bottom",
          pickable: false,
          updateTriggers: { getText: detailed, getSize: detailed },
        }),
      ];
    }

    if (!detailed) {
      const maxN = Math.max(1, ...grouped.map((g) => g.n));
      return [
        ...ground,
        new ArcLayer<CountryArc>({
          id: "country-arcs",
          data: grouped,
          greatCircle: !globe,
          getSourcePosition: (d) => [d.olon, d.olat],
          getTargetPosition: (d) => [d.lon, d.lat],
          getSourceColor: (d) => [...(d.dir === "sent" ? c.sent : c.received), 200],
          getTargetColor: (d) => [...(d.dir === "sent" ? c.sent : c.received), 110],
          // sqrt so a country with 100 cards reads as busier than one with 25
          // without drowning the map in a single stripe
          getWidth: (d) => 1 + 7 * Math.sqrt(d.n / maxN),
          widthMinPixels: 1,
          getHeight: (d) => {
            if (globe) return 0.6;
            const t = Math.min(d.km / 17000, 1);
            return ARC.heightNear + (ARC.heightFar - ARC.heightNear) * t;
          },
          pickable: interactive,
          autoHighlight: interactive,
          highlightColor: [255, 255, 255, 220],
          onHover: (info) => {
            if (coarse) return;
            setGHover(info.object && interactive ? { x: info.x, y: info.y, arc: info.object } : null);
          },
          onClick: (info) => {
            if (!interactive || !info.object || !onSelectCountry) return;
            onSelectCountry(info.object.country);
          },
          updateTriggers: { getSourceColor: mode, getTargetColor: mode },
        }),
        new ScatterplotLayer({
          id: "origins",
          data: origins,
          getPosition: (d: any) => [d.lon, d.lat],
          getRadius: 4,
          radiusUnits: "pixels",
          radiusMinPixels: 4,
          getFillColor: [...c.origin, 230],
          stroked: true,
          lineWidthMinPixels: 2,
          getLineColor: [11, 14, 18, 255],
          pickable: false,
          updateTriggers: { getFillColor: mode },
        }),
      ];
    }

    return [
      ...ground,
      new ArcLayer<Card>({
        id: "arcs",
        data: ordered,
        // greatCircle is a Mercator device: it bends the arc to follow a great
        // circle on a FLAT map. On a globe the geometry is already spherical, so
        // switching it on flattens every arc onto the surface, where the opaque
        // ocean sphere then occludes it. Lift them off the sphere instead.
        greatCircle: !globe,
        getSourcePosition: (d) => [d.olon, d.olat],
        getTargetPosition: (d) => [d.lon, d.lat],
        getSourceColor: (d) => [...(d.dir === "sent" ? c.sent : c.received), w.alphaSource],
        getTargetColor: (d) => [...(d.dir === "sent" ? c.sent : c.received), w.alphaTarget],
        // Short hops stay low, long hauls arch high, so overlapping corridors
        // separate vertically instead of collapsing onto one line.
        getHeight: (d) => {
          if (globe) return 0.6;
          const t = Math.min(d.km / 17000, 1);
          return ARC.heightNear + (ARC.heightFar - ARC.heightNear) * t;
        },
        getWidth: w.width,
        widthMinPixels: w.widthMinPixels,
        pickable: interactive,
        autoHighlight: interactive,
        highlightColor: [255, 255, 255, 220],
        updateTriggers: { getSourceColor: [mode, w], getTargetColor: [mode, w] },
        onHover: (info) => {
          if (coarse) return;
          setHover(info.object && interactive ? { x: info.x, y: info.y, card: info.object } : null);
        },
        // The tooltip is pointer-events:none so it does not eat the hover, which
        // means it cannot hold the link. The arc itself is the link.
        onClick: (info) => {
          if (!interactive || !info.object) return;
          const key = `card:${info.object.id}`;
          if (coarse && armed.current !== key) {
            armed.current = key;
            setHover({ x: info.x, y: info.y, card: info.object });
            setGHover(null); setTHover(null);
            return;
          }
          window.open(cardUrl(info.object.id), "_blank", "noopener,noreferrer");
        },
      }),
      new ScatterplotLayer({
        id: "origins",
        data: origins,
        getPosition: (d: any) => [d.lon, d.lat],
        getRadius: 4,
        radiusUnits: "pixels",
        radiusMinPixels: 4,
        getFillColor: [...c.origin, 230],
        stroked: true,
        lineWidthMinPixels: 2,
        getLineColor: [11, 14, 18, 255],
        pickable: false,
        updateTriggers: { getFillColor: mode },
      }),
    ];
  }, [cards, origins, c, mode, interactive, globe, land, shape, detailed, grouped, dots, viewState?.zoom, boxW, onSelectCountry, onSelectTown, w, coarse, focusCards, pinned]);

  return (
    <div
      ref={boxRef}
      onPointerDown={spinning ? stopSpin : undefined}
      onWheel={spinning ? stopSpin : undefined}
      style={{
        position: "relative", height, width: "100%",
        borderRadius: "var(--radius)", overflow: "hidden", background: "var(--map-bg)",
        // TOUCH: the page must always be scrollable past the map. deck.gl's
        // controller takes one-finger drag, so on a phone a finger landing on a
        // full-bleed map pans the map and the page never moves — the reader is
        // trapped. "pan-y" hands vertical drags back to the browser, so the page
        // scrolls; horizontal drags still reach deck, and pinch is untouched
        // because the browser is not granted pinch-zoom here. The cost is
        // one-finger vertical panning of the map, which pinch still covers.
        // touch-action only affects touch input, so the mouse is unaffected.
        touchAction: "pan-y",
      }}
    >
      {/* The basemap is a SIBLING of <DeckGL>, not a child.
          As a child, deck.gl owns the child's box and only sizes it once it has
          computed viewports; on a page where ArcMap mounts after its data
          arrives (every country page) that never happened, so MapLibre measured
          its container at the canvas default 300x150 and drew a basemap too
          small to see. MapLibre does not re-measure on its own, so no resize or
          scroll recovered it. As a sibling filling the shell it is sized by CSS
          alone, and deck draws over it. The camera is mirrored from the same
          viewState, and the map is non-interactive so deck keeps sole control
          of panning and zooming. */}
      {!globe && (
        <Map
          mapStyle={mapStyle}
          attributionControl={{ compact: true }}
          interactive={false}
          longitude={viewState.longitude}
          latitude={viewState.latitude}
          zoom={viewState.zoom}
          pitch={viewState.pitch ?? 0}
          bearing={viewState.bearing ?? 0}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        />
      )}
      <DeckGL
        style={{ position: "absolute", inset: "0" }}
        views={globe ? GLOBE_VIEW : FLAT_VIEW}
        // Hovering a mark means the reader is looking at it: stop the drift.
        onHover={spinning ? (info) => { if (info.object) stopSpin(); } : undefined}
        viewState={viewState}
        onViewStateChange={({ viewState: v }) => setViewState(v)}
        controller={interactive}
        layers={layers}
        // Arcs are 1px lines. Without a tolerance they are almost impossible to
        // hover or click, which makes the tooltip and the country filter feel broken.
        // A tap on empty map disarms and dismisses, so touch has a way out
        // that does not require finding a close button.
        onClick={(info) => {
          if (info.object) return;
          unpin();
          setHover(null); setGHover(null); setTHover(null);
        }}
        // 8px suits a mouse. A fingertip is nearer 44px across, and these arcs
        // are 1px lines, so touch gets a much larger tolerance or nothing is
        // ever hittable.
        pickingRadius={coarse ? 22 : 8}
        getCursor={({ isHovering, isDragging }) =>
          isDragging ? "grabbing" : isHovering ? "pointer" : "grab"
        }
      >
      </DeckGL>

      {interactive && (
        <div className="mapctl">
        <div className="seg mapview">
          {(["circles", "arcs"] as const).map((v) => (
            <button key={v} type="button"
                    onClick={() => {
                      setShape(v); unpin();
                      setHover(null); setGHover(null); setTHover(null);
                      if (v === "circles" && !globe && fit) {
                        const f = fitView(cards, true, PAD.circles);
                        if (f) setViewState(f);
                      } else if (v === "arcs" && fit) {
                        setViewState(initial);
                      }
                    }}
                    aria-pressed={shape === v}
                    disabled={v === "arcs" && !detailed}
                    title={v === "arcs" && !detailed ? "arcs show at town level: zoom in or pick towns" : undefined}>
              {v}
            </button>
          ))}
        </div>
        <div className="seg mapview level">
          {(["auto", "countries", "towns"] as const).map((l) => (
            <button key={l} type="button"
                    onClick={() => { setLevel(l); unpin(); setHover(null); setGHover(null); setTHover(null); }}
                    aria-pressed={level === l}
                    title={l === "auto" ? "follow the zoom" : `always ${l}`}>
              {l === "auto" ? `auto · ${autoDetailed ? "towns" : "countries"}` : l}
            </button>
          ))}
        </div>
        </div>
      )}

      {tHover && (
        <div
          role="tooltip"
          style={{
            // Open toward the roomier side, so the box is never cut off by the
            // map's own edges (the map clips its overflow).
            position: "absolute", left: tHover.x, top: tHover.y,
            transform: `translate(${tHover.x > (boxRef.current?.clientWidth ?? 9999) - 320 ? "calc(-100% - 12px)" : "12px"}, ${tHover.y > (boxRef.current?.clientHeight ?? 9999) / 2 ? "calc(-100% - 12px)" : "12px"})`,
            pointerEvents: pinned ? "auto" : "none", zIndex: 6, maxWidth: pinned ? 300 : 260,
            // Never taller than the room on the side it opens to; the card list
            // scrolls inside instead of being cut off by the map edge.
            maxHeight: Math.max(140, (tHover.y > (boxRef.current?.clientHeight ?? 9999) / 2
              ? tHover.y : (boxRef.current?.clientHeight ?? 9999) - tHover.y) - 24),
            overflowY: pinned ? "auto" : "hidden",
            background: "var(--surface-1)", color: "var(--text-1)",
            border: "1px solid var(--line)", borderRadius: "var(--radius)",
            padding: "9px 11px", fontSize: 13, lineHeight: 1.45,
            boxShadow: "0 6px 24px rgba(0,0,0,.18)",
          }}
        >
          <div style={{ fontWeight: 600 }}>{tHover.town.place}</div>
          <div style={{ color: "var(--text-2)" }}>{tHover.town.country_name}</div>
          <div style={{ color: "var(--text-2)" }}>
            {tHover.town.n} {tHover.town.n === 1 ? "card" : "cards"}
            {tHover.town.sent > 0 && tHover.town.received > 0
              ? `, ${tHover.town.sent} out and ${tHover.town.received} back`
              : tHover.town.sent > 0 ? ", all outbound" : ", all inbound"}
          </div>

          {pinned && (
            <button type="button" aria-label="close" onClick={() => { unpin(); setTHover(null); }}
                    style={{ position: "absolute", top: 4, right: 6, border: 0, background: "none",
                             color: "var(--text-2)", fontSize: 16, cursor: "pointer", lineHeight: 1 }}>
              ×
            </button>
          )}

          {(pinned
            ? [...focusCards].sort((a, b) => b.received - a.received)
            : (tHover.town.sample ?? [])).length > 0 && (
            <div style={{ marginTop: 7, borderTop: "1px solid var(--line)", paddingTop: 6,
                          ...(pinned ? { paddingRight: 4 } : {}) }}>
              {(pinned
                ? [...focusCards].sort((a, b) => b.received - a.received)
                : (tHover.town.sample ?? [])).map((s) => (
                <div key={s.id} style={{ display: "flex", gap: 8, alignItems: "baseline",
                                         fontFamily: "var(--font-mono)", fontSize: 11.5,
                                         color: "var(--text-2)" }}>
                  <i style={{ width: 7, height: 7, borderRadius: 2, flex: "none",
                              background: s.dir === "sent" ? "var(--sent)" : "var(--received)" }} />
                  {pinned
                    ? <a href={cardUrl(s.id)} target="_blank" rel="noopener noreferrer"
                         style={{ color: "var(--text-1)" }}>{s.id}</a>
                    : <span style={{ color: "var(--text-1)" }}>{s.id}</span>}
                  <span style={{ marginLeft: "auto" }}>{fmtDate(s.received)}</span>
                </div>
              ))}
              {!pinned && tHover.town.n > (tHover.town.sample ?? []).length && (
                <div style={{ fontSize: 11.5, color: "var(--text-3)", marginTop: 3 }}>
                  and {tHover.town.n - (tHover.town.sample ?? []).length} more
                </div>
              )}
            </div>
          )}

          {!pinned && (
            <div style={{ color: "var(--text-3)", marginTop: 5 }}>click to list every card</div>
          )}
          {pinned && (
            <div style={{ marginTop: 7, fontSize: 12 }}>
              {detailed ? (
                onSelectTown
                  ? <button type="button" className="linklike" onClick={() => { onSelectTown(tHover.town); unpin(); setTHover(null); }}>show only this town →</button>
                  : <a href={`${import.meta.env.BASE_URL}countries/${tHover.town.country.toLowerCase()}/?town=${encodeURIComponent(tHover.town.place)}`}>open this town →</a>
              ) : (
                onSelectCountry
                  ? <button type="button" className="linklike" onClick={() => { onSelectCountry(tHover.town.country); unpin(); setTHover(null); }}>show only this country →</button>
                  : <a href={`${import.meta.env.BASE_URL}countries/${tHover.town.country.toLowerCase()}/`}>open {tHover.town.country_name} →</a>
              )}
            </div>
          )}
        </div>
      )}

      {gHover && (
        <div
          role="tooltip"
          style={{
            position: "absolute", left: Math.min(gHover.x + 12, 9999), top: gHover.y + 12,
            pointerEvents: "none", zIndex: 5, maxWidth: 260,
            background: "var(--surface-1)", color: "var(--text-1)",
            border: "1px solid var(--line)", borderRadius: "var(--radius)",
            padding: "9px 11px", fontSize: 13, lineHeight: 1.45,
            boxShadow: "0 6px 24px rgba(0,0,0,.18)",
          }}
        >
          <div style={{ fontWeight: 600 }}>
            {gHover.arc.dir === "sent" ? "→ " : "← "}
            {gHover.arc.country_name}
          </div>
          <div style={{ color: "var(--text-2)" }}>
            {gHover.arc.n} {gHover.arc.n === 1 ? "card" : "cards"}{" "}
            {gHover.arc.dir === "sent" ? `from ${gHover.arc.origin}` : `to ${gHover.arc.origin}`}
          </div>
          <div style={{ color: "var(--text-2)" }}>
            {distance(gHover.arc.km, gHover.arc.miles, units)} on average
          </div>
          {onSelectCountry && (
            <div style={{ color: "var(--text-3)", marginTop: 4 }}>click to filter to this country</div>
          )}
        </div>
      )}

      {hover && (
        <div
          role="tooltip"
          style={{
            position: "absolute", left: Math.min(hover.x + 12, 9999), top: hover.y + 12,
            pointerEvents: "none", zIndex: 5, maxWidth: 260,
            background: "var(--surface-1)", color: "var(--text-1)",
            border: "1px solid var(--line)", borderRadius: "var(--radius)",
            padding: "9px 11px", fontSize: 13, lineHeight: 1.45,
            boxShadow: "0 6px 24px rgba(0,0,0,.18)",
          }}
        >
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-3)" }}>
            {hover.card.id}
          </div>
          <div style={{ fontWeight: 600 }}>
            {hover.card.dir === "sent" ? "→ " : "← "}
            {hover.card.place || hover.card.country_name}
          </div>
          {hover.card.place && (
            <div style={{ color: "var(--text-2)" }}>{hover.card.country_name}</div>
          )}
          <div style={{ color: "var(--text-2)" }}>
            {hover.card.dir === "sent" ? `from ${hover.card.origin}` : `to ${hover.card.origin}`} ·{" "}
            {distance(hover.card.km, hover.card.miles, units)}
          </div>
          <div style={{ color: "var(--text-2)" }}>
            {hover.card.days} days, registered {fmtDate(hover.card.received)}
          </div>
          <div style={{ color: "var(--text-3)", marginTop: 4 }}>click to open on Postcrossing</div>
        </div>
      )}
    </div>
  );
}
