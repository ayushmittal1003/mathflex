"use client";
import { useState } from "react";
import { card } from "./styles";

// Charts for /performance. Hand-drawn SVG on the site tokens so they match the rest of the site and
// need no chart library. One series = one mark colour (the brand primary); correct / wrong use the
// reserved status colours and always come with a legend. Every chart has a hover tooltip and a
// screen-reader table.

const MARK = "var(--primary)";
const LINE = "var(--border)";
const INK = "var(--muted-foreground)";


function Tip({ x, flip, children }: { x: number; flip: boolean; children: React.ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-xs text-card shadow-lg"
      style={{ left: `${x}%`, transform: `translateX(${flip ? "calc(-100% - 8px)" : "8px"})` }}
    >
      {children}
    </div>
  );
}

function niceCeil(v: number) {
  if (v <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= v) return m * mag;
  return 10 * mag;
}

// ---- Activity heatmap: 26 weeks × 7 days, one hue light → dark ---------------------------------
type HeatDay = { key: string; label: string; month: string; xp: number; questions: number; future: boolean };
export function Heatmap({ days }: { days: HeatDay[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const C = 15, G = 4, L = 28, T = 16;
  const weeks = Math.ceil(days.length / 7);
  const W = L + weeks * (C + G), H = T + 7 * (C + G);
  const max = Math.max(1, ...days.map((d) => d.xp));
  const level = (xp: number) => (xp <= 0 ? 0 : Math.min(4, Math.ceil((xp / max) * 4)));
  const fill = ["var(--muted)", ...[30, 55, 78, 100].map((p) => `color-mix(in oklab, var(--primary) ${p}%, var(--muted))`)];
  const h = hover !== null ? days[hover] : null;
  const months = days.map((d, i) => (i % 7 === 0 && (i === 0 || days[i - 7]?.month !== d.month) ? { i, m: d.month } : null)).filter(Boolean) as { i: number; m: string }[];

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full min-w-[560px] max-w-[860px]" role="img" aria-label="Daily activity over the last 26 weeks" onPointerLeave={() => setHover(null)}>
        {months.map(({ i, m }) => (
          <text key={i} x={L + Math.floor(i / 7) * (C + G)} y={10} fontSize="8.5" fill={INK}>{m}</text>
        ))}
        {["Mon", "", "Wed", "", "Fri", "", ""].map((d, r) => d && <text key={r} x={0} y={T + r * (C + G) + C - 3} fontSize="8.5" fill={INK}>{d}</text>)}
        {days.map((d, i) =>
          d.future ? null : (
            <rect
              key={d.key}
              x={L + Math.floor(i / 7) * (C + G)}
              y={T + (i % 7) * (C + G)}
              width={C}
              height={C}
              rx={3}
              fill={fill[level(d.xp)]}
              stroke={hover === i ? "var(--foreground)" : "none"}
              strokeWidth={1.5}
              onPointerEnter={() => setHover(i)}
            />
          ),
        )}
      </svg>
      {h && hover !== null && (
        <Tip x={((L + Math.floor(hover / 7) * (C + G)) / W) * 100} flip={hover > days.length / 2}>
          <p className="font-semibold opacity-70">{h.label}</p>
          <p className="font-bold">{h.xp ? `${h.xp} XP` : "No activity"}</p>
          {h.questions > 0 && <p className="opacity-70">{h.questions} questions</p>}
        </Tip>
      )}
      <div className="mt-3 flex items-center justify-end gap-1.5 text-xs text-muted-foreground" aria-hidden>
        Less {fill.map((f) => <span key={f} className="size-3 rounded-[3px]" style={{ background: f }} />)} More
      </div>
    </div>
  );
}

// ---- Line over time (one series, one y-axis from zero; null = no data that week) -----------------
type Pt = { label: string; value: number | null };
export function LineChart({ title, sub, points, unit, max }: { title: string; sub?: string; points: Pt[]; unit: "pct" | "sec"; max?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const f = (v: number) => (unit === "pct" ? `${Math.round(v)}%` : v >= 60 ? `${Math.floor(v / 60)}m ${String(Math.round(v % 60)).padStart(2, "0")}s` : `${Math.round(v)}s`);
  const W = 360, H = 190, L = 46, R = 14, T = 12, B = 26;
  const top = max ?? niceCeil(Math.max(0, ...points.map((p) => p.value ?? 0)) * 1.1);
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, points.length - 1);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  // Break the line where a week has no data.
  let d = "";
  points.forEach((p, i) => {
    if (p.value === null) return;
    d += `${i && points[i - 1].value !== null ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
  });
  const has = points.some((p) => p.value !== null);
  const h = hover !== null ? points[hover] : null;

  return (
    <figure className={`${card} p-6`}>
      <figcaption>
        <h3 className="text-lg font-extrabold tracking-[-0.025em]">{title}</h3>
        {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
      </figcaption>
      {has ? (
        <div className="relative mt-4">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="block h-auto w-full touch-none"
            role="img"
            aria-label={`${title}: ${points.map((p) => `${p.label} ${p.value === null ? "no data" : f(p.value)}`).join(", ")}`}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const px = ((e.clientX - box.left) / box.width) * W;
              setHover(Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / (W - L - R)) * (points.length - 1)))));
            }}
            onPointerLeave={() => setHover(null)}
          >
            {[0, top / 2, top].map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={LINE} strokeDasharray={t ? "3 4" : undefined} />
                <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK}>{f(t)}</text>
              </g>
            ))}
            {points.map((p, i) => (i % 4 === 0 || i === points.length - 1 ? <text key={i} x={x(i)} y={H - 6} fontSize="11" fill={INK} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}>{p.label}</text> : null))}
            <path d={d} fill="none" stroke={MARK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p, i) => p.value !== null && <circle key={i} cx={x(i)} cy={y(p.value)} r={hover === i ? 5 : 3.5} fill={MARK} stroke="var(--card)" strokeWidth="2" />)}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke={INK} strokeDasharray="3 3" />}
          </svg>
          {h && hover !== null && (
            <Tip x={(x(hover) / W) * 100} flip={hover > points.length / 2}>
              <p className="font-semibold opacity-70">Week of {h.label}</p>
              <p className="font-bold">{h.value === null ? "No questions" : f(h.value)}</p>
            </Tip>
          )}
        </div>
      ) : (
        <p className="py-14 text-center text-sm text-muted-foreground">Answer a few questions to see this.</p>
      )}
    </figure>
  );
}

// ---- Vertical bars (one series) -----------------------------------------------------------------
export function Bars({ title, sub, data, unit = "questions" }: { title: string; sub?: string; data: { label: string; value: number }[]; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceCeil(Math.max(5, ...data.map((d) => d.value)));
  return (
    <figure className={`${card} p-6`}>
      <figcaption>
        <h3 className="text-lg font-extrabold tracking-[-0.025em]">{title}</h3>
        {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
      </figcaption>
      <div className="relative mt-5 flex gap-2" aria-hidden>
        <div className="flex h-[150px] flex-col justify-between text-right text-xs tabular-nums text-muted-foreground"><span>{top}</span><span>{top / 2}</span><span>0</span></div>
        <div className="relative flex-1">
          <div className="absolute inset-x-0 top-0 border-t border-dashed border-border" />
          <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
          <div className="absolute inset-x-0 bottom-0 border-t border-border" />
          <div className="relative flex h-[150px] items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
            {data.map((d, i) => (
              <div key={i} className="relative flex h-full flex-1 items-end justify-center" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
                <div className="w-full max-w-8 rounded-t-[4px] transition-opacity" style={{ height: `${(d.value / top) * 100}%`, minHeight: d.value ? 2 : 0, background: MARK, opacity: hover === null || hover === i ? 1 : 0.4 }} />
                {hover === i && (
                  <div className="pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-xs text-card shadow-lg">
                    <p className="font-semibold opacity-70">{d.label}</p>
                    <p className="font-bold">{d.value} {unit}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-[2px] text-xs text-muted-foreground">
            {data.map((d, i) => <span key={i} className="flex flex-1 justify-center overflow-visible whitespace-nowrap">{data.length > 8 && i % 4 && i !== data.length - 1 ? "" : d.label}</span>)}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>{data.map((d, i) => <tr key={i}><th>{d.label}</th><td>{d.value} {unit}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

// ---- Correct vs wrong by time taken (stacked, status colours, legend) --------------------------
export function TimeBuckets({ data }: { data: { label: string; correct: number; wrong: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceCeil(Math.max(4, ...data.map((d) => d.correct + d.wrong)));
  const total = data.reduce((s, d) => s + d.correct + d.wrong, 0);
  return (
    <div>
      <div className="flex flex-wrap gap-4 text-xs font-semibold text-secondary-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ok" /> Correct</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-bad" /> Wrong</span>
      </div>
      {total ? (
        <div className="relative mt-4 flex gap-2" aria-hidden>
          <div className="flex h-[150px] flex-col justify-between text-right text-xs tabular-nums text-muted-foreground"><span>{top}</span><span>{top / 2}</span><span>0</span></div>
          <div className="relative flex-1">
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-border" />
            <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
            <div className="absolute inset-x-0 bottom-0 border-t border-border" />
            <div className="relative flex h-[150px] items-end gap-3" onMouseLeave={() => setHover(null)}>
              {data.map((d, i) => (
                <div key={d.label} className="relative flex h-full flex-1 flex-col items-center justify-end gap-[2px]" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} style={{ opacity: hover === null || hover === i ? 1 : 0.45 }}>
                  {d.wrong > 0 && <div className="w-full max-w-12 rounded-t-[4px] bg-bad" style={{ height: `${(d.wrong / top) * 100}%` }} />}
                  {d.correct > 0 && <div className={`w-full max-w-12 bg-ok ${d.wrong ? "" : "rounded-t-[4px]"}`} style={{ height: `${(d.correct / top) * 100}%` }} />}
                  {hover === i && (
                    <div className="pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-xs text-card shadow-lg">
                      <p className="font-semibold opacity-70">Took {d.label}</p>
                      <p className="font-bold">{d.correct} correct · {d.wrong} wrong</p>
                      {d.correct + d.wrong > 0 && <p className="opacity-70">{Math.round((d.correct / (d.correct + d.wrong)) * 100)}% accuracy</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-3 text-xs text-muted-foreground">{data.map((d) => <span key={d.label} className="flex-1 text-center">{d.label}</span>)}</div>
          </div>
        </div>
      ) : (
        <p className="py-14 text-center text-sm text-muted-foreground">Answer a few questions to see this.</p>
      )}
      <table className="sr-only">
        <caption>Correct and wrong answers by time taken</caption>
        <tbody>{data.map((d) => <tr key={d.label}><th>{d.label}</th><td>{d.correct} correct</td><td>{d.wrong} wrong</td></tr>)}</tbody>
      </table>
    </div>
  );
}

// ---- Speed vs accuracy per chapter ----------------------------------------------------------------
type Dot = { id: string; label: string; x: number; y: number; n: number };
export function SpeedAccuracy({ dots, paceSec = 120 }: { dots: Dot[]; paceSec?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = 310, L = 44, R = 16, T = 16, B = 40;
  const xMax = niceCeil(Math.max(paceSec * 1.5, ...dots.map((d) => d.x)) * 1.05);
  const x = (v: number) => L + (v / xMax) * (W - L - R);
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const fx = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ""}` : `${s}s`);
  const h = hover !== null ? dots[hover] : null;
  if (!dots.length) return <p className="py-16 text-center text-sm text-muted-foreground">Answer 3+ questions in a chapter to plot it here.</p>;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Average time per question against accuracy, one dot per chapter" onPointerLeave={() => setHover(null)}>
        {[0, 50, 100].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={LINE} strokeDasharray={t ? "3 4" : undefined} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK}>{t}%</text>
          </g>
        ))}
        {[0, xMax / 2, xMax].map((t) => <text key={t} x={x(t)} y={H - 22} textAnchor={t ? (t === xMax ? "end" : "middle") : "start"} fontSize="11" fill={INK}>{fx(Math.round(t))}</text>)}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill={INK}>Average time per question →</text>
        {/* Reference lines: JEE pace and a 70% accuracy bar */}
        <line x1={x(paceSec)} x2={x(paceSec)} y1={T} y2={H - B} stroke={INK} strokeDasharray="4 4" />
        <line x1={L} x2={W - R} y1={y(70)} y2={y(70)} stroke={INK} strokeDasharray="4 4" />
        <text x={x(paceSec) + 6} y={H - B - 6} fontSize="10" fill={INK}>JEE pace {fx(paceSec)}</text>
        <text x={L + 6} y={T + 12} fontSize="11" fontWeight="700" fill={INK}>Fast &amp; accurate</text>
        <text x={W - R - 6} y={T + 12} fontSize="11" fontWeight="700" fill={INK} textAnchor="end">Accurate but slow</text>
        <text x={L + 6} y={H - B - 6} fontSize="11" fontWeight="700" fill={INK}>Rushing</text>
        <text x={W - R - 6} y={H - B - 22} fontSize="11" fontWeight="700" fill={INK} textAnchor="end">Needs work</text>
        {dots.map((d, i) => (
          <g key={d.id} onPointerEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
            <circle cx={x(Math.min(d.x, xMax))} cy={y(d.y)} r={14} fill="transparent" />
            <circle cx={x(Math.min(d.x, xMax))} cy={y(d.y)} r={hover === i ? 8 : 6} fill={MARK} stroke="var(--card)" strokeWidth="2" opacity={hover === null || hover === i ? 1 : 0.5} />
          </g>
        ))}
      </svg>
      {h && hover !== null && (
        <Tip x={(x(Math.min(h.x, xMax)) / W) * 100} flip={h.x > xMax / 2}>
          <p className="font-bold">{h.label}</p>
          <p className="opacity-80">{h.y}% accuracy · {fx(h.x)} per question</p>
          <p className="opacity-70">{h.n} questions</p>
        </Tip>
      )}
      <table className="sr-only">
        <caption>Speed and accuracy per chapter</caption>
        <tbody>{dots.map((d) => <tr key={d.id}><th>{d.label}</th><td>{d.y}% accuracy</td><td>{fx(d.x)} per question</td></tr>)}</tbody>
      </table>
    </div>
  );
}
