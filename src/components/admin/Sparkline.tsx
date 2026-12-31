"use client";
import { useRef, useState } from "react";

// A small per-day trend under a key number: one 2px brand line, no axes, with a hover readout
// (day and value) so the shape can be checked against the numbers behind it.
export function Sparkline({ labels, values, unit = "" , money = false }: { labels: string[]; values: number[]; unit?: string; money?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  if (values.length < 2) return null;
  const W = 300, H = 44, pad = 3;
  const max = Math.max(1, ...values), min = Math.min(0, ...values);
  const x = (i: number) => (i / (values.length - 1)) * W;
  const y = (v: number) => pad + (H - 2 * pad) * (1 - (v - min) / (max - min || 1));
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const fmt = (v: number) => `${money ? "₹" : ""}${v.toLocaleString("en-IN")}${unit}`;
  const day = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const pick = (cx: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setHover(Math.max(0, Math.min(values.length - 1, Math.round(((cx - r.left) / r.width) * (values.length - 1)))));
  };
  return (
    <div ref={box} className="relative mt-3 h-11 touch-none" onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)} role="img" aria-label={`Per day: ${values.map(fmt).join(", ")}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <path d={d} fill="none" stroke="var(--color-brand)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="stroke-foreground/25" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </svg>
      {hover !== null && (
        <>
          <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-brand" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(values[hover]) / H) * 100}%` }} />
          <span className="pointer-events-none absolute -top-7 z-10 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] shadow" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > values.length / 2 ? "-100%" : "0"})` }}>
            <span className="text-muted">{day(labels[hover])}</span> <b className="tabular-nums">{fmt(values[hover])}</b>
          </span>
        </>
      )}
    </div>
  );
}
