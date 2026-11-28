import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import { Protocol } from "pmtiles";
import "maplibre-gl/dist/maplibre-gl.css";
import { protomapsStyle } from "../lib/basemap";
import { countryPoints, cityPoints, type CityPoint } from "../lib/aggregate";
import type { Card } from "../lib/types";

/**
 * EXPERIMENT (23 Nov 2026): a real 3D globe on its own page (/globe/).
 *
 * The old attempt used deck.gl's _GlobeView, which would not draw ArcLayer.
 * This one lets MapLibre 5 own the camera with its native globe projection
 * (the Protomaps basemap, labels and all) and draws deck.gl INTERLEAVED into
 * MapLibre's own WebGL context via MapboxOverlay, so the layers follow the
 * sphere. Self-contained on purpose: ArcMap.tsx is untouched.
 */

const SENT: [number, number, number] = [57, 135, 229];
const RECV: [number, number, number] = [217, 89, 38];
const SPIN_SECONDS = 90; // one turn

/** Points along the great circle from A to B, arched up to 12% of its length. */
function greatCircle(lon1: number, lat1: number, lon2: number, lat2: number, steps = 32): number[][] {
  const r = Math.PI / 180;
  const p1 = [Math.cos(lat1 * r) * Math.cos(lon1 * r), Math.cos(lat1 * r) * Math.sin(lon1 * r), Math.sin(lat1 * r)];
  const p2 = [Math.cos(lat2 * r) * Math.cos(lon2 * r), Math.cos(lat2 * r) * Math.sin(lon2 * r), Math.sin(lat2 * r)];
  const d = Math.acos(Math.min(1, Math.max(-1, p1[0] * p2[0] + p1[1] * p2[1] + p1[2] * p2[2])));
  if (d < 1e-6) return [[lon1, lat1, 0], [lon2, lat2, 0]];
  const peak = d * 6371000 * 0.12;
  const out: number[][] = [];
  let prevLon = lon1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = Math.sin((1 - t) * d) / Math.sin(d), b = Math.sin(t * d) / Math.sin(d);
    const x = a * p1[0] + b * p2[0], y = a * p1[1] + b * p2[1], z = a * p1[2] + b * p2[2];
    let lon = Math.atan2(y, x) / r;
    // keep the line continuous across the antimeridian
    while (lon - prevLon > 180) lon -= 360;
    while (lon - prevLon < -180) lon += 360;
    prevLon = lon;
    out.push([lon, Math.atan2(z, Math.hypot(x, y)) / r, peak * Math.sin(Math.PI * t)]);
  }
  return out;
}

let pmtilesReady = false;
function ensurePmtiles() {
  if (pmtilesReady) return;
  maplibregl.addProtocol("pmtiles", new Protocol().tile);
  pmtilesReady = true;
}

export default function GlobeMap({ height = "78vh" }: { height?: number | string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlay = useRef<MapboxOverlay | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [shape, setShape] = useState<"circles" | "arcs">("circles");
  const [level, setLevel] = useState<"countries" | "towns">("towns");
  const [focus, setFocus] = useState<CityPoint | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; p: CityPoint } | null>(null);
  const [spinning, setSpinning] = useState(true);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/cards.json`).then((r) => r.json()).then(setCards).catch(() => {});
  }, []);

  // Map + overlay, once.
  useEffect(() => {
    if (!box.current) return;
    ensurePmtiles();
    const style: any = { ...protomapsStyle(), projection: { type: "globe" } };
    const map = new maplibregl.Map({
      container: box.current,
      style,
      center: [-30, 35],
      zoom: 1.85,
      attributionControl: { compact: true },
    });
    const ov = new MapboxOverlay({ interleaved: true, layers: [] });
    map.addControl(ov as any);
    mapRef.current = map;
    overlay.current = ov;
    const stop = () => setSpinning(false);
    map.on("mousedown", stop);
    map.on("touchstart", stop);
    map.on("wheel", stop);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setSpinning(false);
    return () => { map.remove(); mapRef.current = null; overlay.current = null; };
  }, []);

  // Spin: nudge the centre east every frame while nobody is touching it.
  useEffect(() => {
    if (!spinning) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 100);
      last = now;
      const map = mapRef.current;
      if (map && document.visibilityState === "visible") {
        const c = map.getCenter();
        map.setCenter([c.lng - (dt / 1000) * (360 / SPIN_SECONDS), c.lat]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spinning]);

  const dots = useMemo(
    () => (level === "towns" ? cityPoints(cards) : countryPoints(cards)),
    [cards, level],
  );
  const maxN = useMemo(() => Math.max(1, ...dots.map((d) => d.n)), [dots]);
  const arcCards = useMemo(() => {
    if (shape === "arcs") return cards;
    if (!focus) return [];
    return level === "towns"
      ? cards.filter((c) => `${c.lat},${c.lon}` === focus.key)
      : cards.filter((c) => c.country === focus.country);
  }, [cards, shape, focus, level]);

  const arcPaths = useMemo(
    () => arcCards.map((c) => ({
      dir: c.dir,
      path: c.dir === "sent" ? greatCircle(c.olon, c.olat, c.lon, c.lat) : greatCircle(c.lon, c.lat, c.olon, c.olat),
    })),
    [arcCards],
  );

  useEffect(() => {
    const ov = overlay.current;
    if (!ov) return;
    // deck's ArcLayer does not render on MapLibre's globe (tried: interleaved,
    // overlaid, height 0, depth test off). So each arc is a PathLayer line
    // along the great circle, lifted off the surface in a gentle arch.
    const arcs = new PathLayer<{ path: number[][]; dir: string }>({
      id: "arcs",
      data: arcPaths,
      getPath: (d) => d.path as any,
      getColor: (d) => [...(d.dir === "sent" ? SENT : RECV), shape === "arcs" ? 60 : 180],
      getWidth: shape === "arcs" ? 1 : 1.5,
      widthUnits: "pixels",
      widthMinPixels: 1,
      jointRounded: false,
    });
    const circles = new ScatterplotLayer<CityPoint>({
      id: "dots",
      data: shape === "circles" ? dots : [],
      getPosition: (d) => [d.lon, d.lat],
      getRadius: (d) => (level === "towns" ? 2 : 4) + (level === "towns" ? 7 : 16) * Math.sqrt(d.n / maxN),
      radiusUnits: "pixels",
      radiusMinPixels: 2.5,
      getFillColor: (d) => [...(d.sent >= d.received ? SENT : RECV), 210],
      stroked: true,
      lineWidthMinPixels: 1,
      getLineColor: [11, 14, 18, 200],
      pickable: true,
      autoHighlight: true,
      highlightColor: [255, 255, 255, 230],
      onHover: (info) => {
        const p = (info.object as CityPoint) ?? null;
        if (p) setSpinning(false);
        setFocus(p);
        setTip(p ? { x: info.x, y: info.y, p } : null);
      },
    });
    ov.setProps({ layers: [arcs, circles] });
  }, [arcPaths, dots, maxN, shape, level]);

  const btn = (on: boolean): React.CSSProperties => ({
    font: "inherit", fontSize: 12, padding: "4px 10px", borderRadius: 6, cursor: "pointer",
    border: `1px solid ${on ? "var(--fg-muted, #888)" : "transparent"}`,
    background: on ? "var(--surface-1, #1a2129)" : "transparent", color: "inherit",
  });

  return (
    <div style={{ position: "relative", height, width: "100%", borderRadius: "var(--radius)", overflow: "hidden", background: "#05080b" }}>
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      <div style={{ position: "absolute", top: 12, left: 12, display: "flex", flexDirection: "column", gap: 6, zIndex: 2 }}>
        <div>
          {(["circles", "arcs"] as const).map((s) => (
            <button key={s} type="button" style={btn(shape === s)} onClick={() => { setShape(s); setFocus(null); setTip(null); }}>{s}</button>
          ))}
        </div>
        <div>
          {(["countries", "towns"] as const).map((l) => (
            <button key={l} type="button" style={btn(level === l)} onClick={() => { setLevel(l); setFocus(null); setTip(null); }}>{l}</button>
          ))}
        </div>
        <div>
          <button type="button" style={btn(spinning)} onClick={() => setSpinning((v) => !v)}>
            {spinning ? "pause spin" : "spin"}
          </button>
        </div>
      </div>
      {tip && (
        <div style={{
          position: "absolute", left: tip.x + 12, top: tip.y + 12, zIndex: 3, pointerEvents: "none",
          background: "var(--surface-1, #1a2129)", color: "var(--fg, #eee)", fontSize: 12,
          padding: "8px 10px", borderRadius: 8, boxShadow: "0 4px 16px rgba(0,0,0,.4)", maxWidth: 260,
        }}>
          <b>{tip.p.place || tip.p.country_name}</b>
          <div>{tip.p.n} cards, {tip.p.sent} out and {tip.p.received} back</div>
        </div>
      )}
    </div>
  );
}
