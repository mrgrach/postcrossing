import { useState } from "react";
import { shortName } from "../lib/names";
import type { Bucket, CountryRow, Dir } from "../lib/types";
import { fmt } from "../lib/filters";

/**
 * Round axis steps. Ticks at 0 / max/2 / max printed numbers like 157 and 314,
 * which nobody reads at a glance. Pick a step of 1, 2, 2.5 or 5 x 10^k giving
 * about four intervals, and let the axis top be the next step above the data.
 */
function niceScale(raw: number) {
  const rough = raw / 4;
  const p = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= rough) ?? 10 * p;
  const top = Math.max(step, Math.ceil(raw / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return { top, ticks };
}

/* ---------- shared primitives --------------------------------------------- */

const SENT = "var(--sent)";
const RECEIVED = "var(--received)";
const GAP = 2; // surface gap between adjacent fills

/** Rounded data-end anchored to the baseline: round only the far corners. */
function barPath(x: number, y: number, w: number, h: number, r = 4, dir: "up" | "right" = "up") {
  if (h <= 0 || w <= 0) return "";
  if (dir === "up") {
    const rr = Math.min(r, w / 2, h);
    return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
  }
  const rr = Math.min(r, h / 2, w);
  return `M${x},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h - rr} Q${x + w},${y + h} ${x + w - rr},${y + h} L${x},${y + h} Z`;
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label}>
          <i style={{ background: i.color }} aria-hidden="true" />
          {i.label}
        </span>
      ))}
    </div>
  );
}

function Tip({ x, y, children }: { x: number | string; y: number; children: React.ReactNode }) {
  return (
    <div
      role="tooltip"
      style={{
        position: "absolute", left: x, top: y, transform: "translate(-50%,-115%)",
        pointerEvents: "none", whiteSpace: "nowrap", zIndex: 4,
        background: "var(--surface-1)", border: "1px solid var(--line)",
        borderRadius: 7, padding: "6px 9px", fontSize: 12.5, lineHeight: 1.45,
        boxShadow: "0 5px 18px rgba(0,0,0,.16)",
      }}
    >
      {children}
    </div>
  );
}

/** Every chart ships a table view — identity and value are never colour-alone. */
function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: "pointer", fontSize: "var(--t-100)", color: "var(--text-3)", fontFamily: "var(--font-mono)" }}>
        Table view
      </summary>
      <div style={{ overflowX: "auto", marginTop: 8 }}>
        <table className="data">
          <thead>
            <tr>{head.map((h) => (
              <th key={h} style={{ textAlign: "left", padding: "4px 10px 4px 0", color: "var(--text-3)", fontWeight: 500, borderBottom: "1px solid var(--line)" }}>{h}</th>
            ))}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>{r.map((v, j) => (
                <td key={j} className={j === 0 ? undefined : "n"}>{v}</td>
              ))}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function Figure({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <figure className="card" style={{ margin: 0, position: "relative" }}>
      <figcaption style={{ marginBottom: 12 }}>
        <div className="h2">{title}</div>
        {note && <div className="muted" style={{ fontSize: 13 }}>{note}</div>}
      </figcaption>
      {children}
    </figure>
  );
}

/* ---------- 1. cards per year --------------------------------------------- */

export function PerYear({ data }: { data: { year: number; sent: number; received: number }[] }) {
  const [tip, setTip] = useState<{ x: number; y: number; body: React.ReactNode } | null>(null);
  const W = 720, H = 240, PAD = { t: 14, r: 8, b: 26, l: 36 };
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const { top: max, ticks } = niceScale(Math.max(...data.flatMap((d) => [d.sent, d.received]), 1));
  const band = iw / data.length;
  const bw = Math.max(3, (band - 10) / 2 - GAP / 2);

  return (
    <div style={{ position: "relative" }}>
      <Legend items={[{ label: "Sent", color: SENT }, { label: "Received", color: RECEIVED }]} />
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
           aria-label="Postcards sent and received per year" style={{ display: "block", marginTop: 8, overflow: "visible" }}>
        {ticks.map((t) => {
          const y = PAD.t + ih - (t / max) * ih;
          return (
            <g key={t}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
              <text x={PAD.l - 8} y={y + 4} textAnchor="end" fontSize={11} fill="var(--text-3)" fontFamily="var(--font-mono)">{t}</text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const x0 = PAD.l + i * band + 5;
          const hs = (d.sent / max) * ih, hr = (d.received / max) * ih;
          const show = (body: React.ReactNode, cx: number, cy: number) =>
            setTip({ x: (cx / W) * 100, y: cy, body });
          return (
            <g key={d.year}>
              <path d={barPath(x0, PAD.t + ih - hs, bw, hs)} fill={SENT}
                    onMouseEnter={() => show(<><b>{d.year}</b> · {d.sent} sent</>, x0 + bw / 2, PAD.t + ih - hs)}
                    onMouseLeave={() => setTip(null)} />
              <path d={barPath(x0 + bw + GAP, PAD.t + ih - hr, bw, hr)} fill={RECEIVED}
                    onMouseEnter={() => show(<><b>{d.year}</b> · {d.received} received</>, x0 + bw * 1.5 + GAP, PAD.t + ih - hr)}
                    onMouseLeave={() => setTip(null)} />
              <text x={x0 + bw + GAP / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--text-3)" fontFamily="var(--font-mono)">
                {String(d.year).slice(2)}
              </text>
            </g>
          );
        })}
      </svg>
      {tip && <Tip x={`${tip.x}%`} y={tip.y}>{tip.body}</Tip>}
      <TableView head={["Year", "Sent", "Received"]} rows={data.map((d) => [d.year, d.sent, d.received])} />
    </div>
  );
}

/* ---------- 2. travel-time distribution ------------------------------------ */

const label = (b: Bucket) => (b.to > 1000 ? `${b.from}+` : `${b.from}–${b.to - 1}`);

export function TravelDays({ data }: { data: Record<Dir, Bucket[]> }) {
  const [tip, setTip] = useState<{ x: number; y: number; body: React.ReactNode } | null>(null);
  const W = 720, H = 240, PAD = { t: 14, r: 8, b: 40, l: 36 };
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const bins = data.sent.length;
  const { top: max, ticks } = niceScale(Math.max(...data.sent.map((b) => b.n), ...data.received.map((b) => b.n), 1));
  const band = iw / bins;
  const bw = Math.max(3, (band - 8) / 2 - GAP / 2);

  return (
    <div style={{ position: "relative" }}>
      <Legend items={[{ label: "Sent", color: SENT }, { label: "Received", color: RECEIVED }]} />
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
           aria-label="Distribution of transit time in days" style={{ display: "block", marginTop: 8, overflow: "visible" }}>
        {ticks.map((t) => {
          const y = PAD.t + ih - (t / max) * ih;
          return (
            <g key={t}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
              <text x={PAD.l - 8} y={y + 4} textAnchor="end" fontSize={11} fill="var(--text-3)" fontFamily="var(--font-mono)">{t}</text>
            </g>
          );
        })}
        {data.sent.map((b, i) => {
          const r = data.received[i];
          const x0 = PAD.l + i * band + 4;
          const hs = (b.n / max) * ih, hr = (r.n / max) * ih;
          return (
            <g key={i}>
              <path d={barPath(x0, PAD.t + ih - hs, bw, hs)} fill={SENT}
                    onMouseEnter={() => setTip({ x: ((x0 + bw / 2) / W) * 100, y: PAD.t + ih - hs, body: <><b>{label(b)} days</b> · {b.n} sent</> })}
                    onMouseLeave={() => setTip(null)} />
              <path d={barPath(x0 + bw + GAP, PAD.t + ih - hr, bw, hr)} fill={RECEIVED}
                    onMouseEnter={() => setTip({ x: ((x0 + bw * 1.5 + GAP) / W) * 100, y: PAD.t + ih - hr, body: <><b>{label(b)} days</b> · {r.n} received</> })}
                    onMouseLeave={() => setTip(null)} />
              <text x={x0 + bw + GAP / 2} y={H - 20} textAnchor="middle" fontSize={10} fill="var(--text-3)" fontFamily="var(--font-mono)">{label(b)}</text>
            </g>
          );
        })}
        <text x={PAD.l + iw / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--text-3)" fontFamily="var(--font-mono)">days in transit</text>
      </svg>
      {tip && <Tip x={`${tip.x}%`} y={tip.y}>{tip.body}</Tip>}
      <TableView head={["Days", "Sent", "Received"]}
                 rows={data.sent.map((b, i) => [label(b), b.n, data.received[i].n])} />
    </div>
  );
}

/* ---------- 3. top countries ----------------------------------------------- */

const MAX_LABEL = 20;

export function TopCountries({ rows, limit = 12 }: { rows: CountryRow[]; limit?: number }) {
  const [tip, setTip] = useState<{ x: number; y: number; body: React.ReactNode } | null>(null);
  const top = rows.slice(0, limit);
  const max = Math.max(...top.map((r) => r.total), 1);
  const ROW = 26, W = 720, L = 150, R = 52;
  const H = top.length * ROW + 8;
  const iw = W - L - R;

  return (
    <div style={{ position: "relative" }}>
      <Legend items={[{ label: "Sent", color: SENT }, { label: "Received", color: RECEIVED }]} />
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
           aria-label={`Top ${limit} countries by postcards exchanged`} style={{ display: "block", marginTop: 8, overflow: "visible" }}>
        {top.map((r, i) => {
          const y = i * ROW + 4;
          const ws = (r.sent / max) * iw, wr = (r.received / max) * iw;
          const bh = 13;
          return (
            <g key={r.code}>
              {(() => {
                const label = shortName(r.name);
                const cut = label.length > MAX_LABEL;
                return (
                  // Hovering the NAME shows the same tooltip as the bars, with the
                  // full name, so nothing is ever unreadable. <title> covers
                  // screen readers and keyboard users.
                  <text x={L - 10} y={y + bh - 2} textAnchor="end" fontSize={12.5} fill="var(--text-2)"
                        style={{ cursor: "default" }}
                        onMouseEnter={() => setTip({ x: (L / W) * 100, y,
                          body: <><b>{r.name}</b> · {r.sent} sent · {r.received} received</> })}
                        onMouseLeave={() => setTip(null)}>
                    <title>{r.name}</title>
                    {cut ? label.slice(0, MAX_LABEL - 1) + "…" : label}
                  </text>
                );
              })()}
              <path d={barPath(L, y, ws, bh, 4, "right")} fill={SENT}
                    onMouseEnter={() => setTip({ x: ((L + ws) / W) * 100, y, body: <><b>{r.name}</b> · {r.sent} sent</> })}
                    onMouseLeave={() => setTip(null)} />
              <path d={barPath(L + ws + GAP, y, Math.max(0, wr - GAP), bh, 4, "right")} fill={RECEIVED}
                    onMouseEnter={() => setTip({ x: ((L + ws + wr) / W) * 100, y, body: <><b>{r.name}</b> · {r.received} received</> })}
                    onMouseLeave={() => setTip(null)} />
              {/* selective direct label: the total, at the end of the bar */}
              <text x={L + ws + wr + 8} y={y + bh - 2} fontSize={12} fill="var(--text-3)" fontFamily="var(--font-mono)">
                {fmt.format(r.total)}
              </text>
            </g>
          );
        })}
      </svg>
      {tip && <Tip x={`${tip.x}%`} y={tip.y}>{tip.body}</Tip>}
      <TableView head={["Country", "Sent", "Received", "Total"]}
                 rows={top.map((r) => [r.name, r.sent, r.received, r.total])} />
    </div>
  );
}
