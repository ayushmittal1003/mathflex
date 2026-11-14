"use client";
import { useState } from "react";

// Brain Arena charts. One series per chart, so one mark colour: the site primary (validated for
// the light surface: OKLCH L 0.637 in the 0.43–0.77 band, ≥ 3:1 against the card); text keeps text colours.
const MARK = "var(--primary)";

type Point = { label: string; value: number };

// Line over time with a crosshair tooltip. One y-axis, starting at zero.
const FORMATS = { pct: (v: number) => `${Math.round(v)}%`, sec: (v: number) => `${v.toFixed(1)} s`, int: (v: number) => String(Math.round(v)) };
export function TrendLine({ title, points, unit, max }: { title: string; points: Point[]; unit: keyof typeof FORMATS; max?: number }) {
  const format = FORMATS[unit];
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = 190, L = 44, R = 12, T = 12, B = 26;
  const top = Math.max(max ?? 0, ...points.map((p) => p.value)) || 1;
  const nice = max ?? niceCeil(top);
  const x = (i: number) => (points.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (points.length - 1));
  const y = (v: number) => T + (1 - v / nice) * (H - T - B);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const ticks = [0, nice / 2, nice];
  const h = hover !== null ? points[hover] : null;

  if (!points.length) return <Empty title={title} />;
  return (
    <figure className="rounded-2xl border border-(--a-line) bg-(--a-panel) p-4">
      <figcaption className="text-[15px] font-bold">{title}</figcaption>
      <div className="relative mt-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full touch-none"
          role="img"
          aria-label={`${title}: ${points.map((p) => `${p.label} ${format(p.value)}`).join(", ")}`}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - box.left) / box.width) * W;
            let best = 0;
            points.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
            setHover(best);
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--a-line)" />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--a-muted)">{format(t)}</text>
            </g>
          ))}
          <text x={x(0)} y={H - 6} fontSize="11" fill="var(--a-muted)" textAnchor={points.length === 1 ? "middle" : "start"}>{points[0].label}</text>
          {points.length > 1 && <text x={x(points.length - 1)} y={H - 6} fontSize="11" fill="var(--a-muted)" textAnchor="end">{points[points.length - 1].label}</text>}
          <path d={path} fill="none" stroke={MARK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {points.length <= 20 && points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.value)} r="4" fill={MARK} stroke="var(--a-panel)" strokeWidth="2" />)}
          {h && hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--a-muted)" strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(h.value)} r="5" fill={MARK} stroke="var(--a-panel)" strokeWidth="2" />
            </g>
          )}
        </svg>
        {h && hover !== null && (
          <div className="pointer-events-none absolute top-0 rounded-lg border border-(--a-line) bg-(--a-bg) px-2.5 py-1.5 text-[12px] shadow-lg" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > points.length / 2 ? "-105%" : "5%"})` }}>
            <div className="text-(--a-muted)">{h.label}</div>
            <div className="font-bold tabular-nums">{format(h.value)}</div>
          </div>
        )}
      </div>
    </figure>
  );
}

// Accuracy per category: horizontal bars on one 0–100% scale, each labelled with its value.
export function CategoryBars({ title, rows }: { title: string; rows: { label: string; value: number; note: string }[] }) {
  if (!rows.length) return <Empty title={title} />;
  return (
    <figure className="rounded-2xl border border-(--a-line) bg-(--a-panel) p-4">
      <figcaption className="text-[15px] font-bold">{title}</figcaption>
      <ul className="mt-3 grid gap-2.5">
        {rows.map((r) => (
          <li key={r.label} title={`${r.label}: ${r.value}% right · ${r.note}`}>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="font-semibold">{r.label}</span>
              <span className="tabular-nums text-(--a-muted)"><b className="text-(--a-text)">{r.value}%</b> · {r.note}</span>
            </div>
            <div className="mt-1 h-2.5 rounded-full bg-(--a-soft)">
              <div className="h-full rounded-r-[4px] rounded-l-full" style={{ width: `${Math.max(1, r.value)}%`, background: MARK }} />
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function Empty({ title }: { title: string }) {
  return (
    <div className="rounded-2xl border border-(--a-line) bg-(--a-panel) p-4">
      <p className="text-[15px] font-bold">{title}</p>
      <p className="mt-6 pb-6 text-center text-[14px] text-(--a-muted)">Play a few games to see this.</p>
    </div>
  );
}

function niceCeil(v: number) {
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= v) return m * mag;
  return 10 * mag;
}
