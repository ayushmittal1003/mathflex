import Link from "next/link";
import { notFound } from "next/navigation";
import { Lightbulb } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { privateMetadata } from "@/lib/seo/metadata";
import { ARENA_BADGES } from "@/lib/arena/catalog";
import { gameName, playerAnalytics, playerSummary, recommendations } from "@/lib/arena/server";
import { ArenaFrame } from "@/components/arena/ArenaFrame";
import { CategoryBars, TrendLine } from "@/components/arena/ArenaCharts";

export const metadata = privateMetadata("My Brain Arena stats");

const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

// Personal performance: totals, trends over time, strengths and weaknesses, advice from real data.
export default async function ArenaMe() {
  const user = await requireUser("/arena/me");
  const { arena } = await getSettings();
  if (!arena.enabled) notFound();
  const [a, me] = await Promise.all([playerAnalytics(user.id), playerSummary(user.id)]);
  const tips = recommendations(a, arena);
  const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

  const tiles: [string, string][] = [
    ["Games played", String(a.games)],
    ["Questions answered", a.answered.toLocaleString("en-IN")],
    ["Overall accuracy", `${a.accuracy}%`],
    ["Avg time per answer", a.avgMs ? sec(a.avgMs) : "–"],
    ["Fastest right answer", a.fastest ? sec(a.fastest) : "–"],
    ["Personal best", String(a.best)],
    ["Day streak", `${me.streak}`],
    ["Arena XP", `${me.xp.toLocaleString("en-IN")} · L${me.level.level} ${me.level.title}`],
  ];

  return (
    <ArenaFrame active="me">
      <div>
        <h1 className="mt-6 text-[clamp(26px,5vw,38px)] font-extrabold tracking-[-0.03em]">My performance</h1>
        <dl className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {tiles.map(([k, v]) => (
            <div key={k} className="rounded-xl border border-(--a-line) bg-(--a-panel) px-4 py-3">
              <dt className="text-[12px] font-semibold text-(--a-muted)">{k}</dt>
              <dd className="mt-1 text-[19px] font-extrabold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>

        {tips.length > 0 && (
          <section aria-label="Tips" className="mt-4 rounded-2xl border border-(--a-cyan)/30 bg-(--a-cyan)/6 p-4">
            <ul className="grid gap-2">
              {tips.map((t) => <li key={t} className="flex gap-2 text-[15px]"><Lightbulb className="mt-0.5 size-4 shrink-0 text-(--a-cyan)" /> {t}</li>)}
            </ul>
          </section>
        )}

        {a.games === 0 ? (
          <p className="mt-8 rounded-2xl border border-(--a-line) bg-(--a-panel) p-8 text-center text-[15px] text-(--a-muted)">No games yet. <Link href="/arena#games" className="font-bold text-(--a-cyan)">Play your first one</Link> and your charts will start here.</p>
        ) : (
          <>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <TrendLine title="Accuracy by day" points={a.days.map((d) => ({ label: shortDay(d.day), value: d.accuracy }))} unit="pct" max={100} />
              <TrendLine title="Average response time by day" points={a.days.map((d) => ({ label: shortDay(d.day), value: d.ms / 1000 }))} unit="sec" />
              <TrendLine title="Best score by day" points={a.days.map((d) => ({ label: shortDay(d.day), value: d.score }))} unit="int" />
              <CategoryBars title="Accuracy by category" rows={a.categories.map((c) => ({ label: c.game === "custom" ? "Custom sets" : gameName(arena, c.game), value: c.accuracy, note: `${c.answered} answered${c.avgMs ? `, ${(c.avgMs / 1000).toFixed(1)} s` : ""}` }))} />
            </div>
            <details className="mt-4 rounded-2xl border border-(--a-line) bg-(--a-panel) p-4">
              <summary className="cursor-pointer text-[15px] font-bold">Day-by-day table</summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-[14px] tabular-nums">
                  <thead><tr className="text-left text-(--a-muted)"><th className="py-1.5 pr-4 font-semibold">Day</th><th className="pr-4 font-semibold">Accuracy</th><th className="pr-4 font-semibold">Avg time</th><th className="font-semibold">Best score</th></tr></thead>
                  <tbody>{[...a.days].reverse().map((d) => <tr key={d.day} className="border-t border-(--a-line)"><td className="py-1.5 pr-4">{shortDay(d.day)}</td><td className="pr-4">{d.accuracy}%</td><td className="pr-4">{d.ms ? sec(d.ms) : "–"}</td><td>{d.score}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
          </>
        )}

        <section aria-labelledby="ach-h" className="mt-4 rounded-2xl border border-(--a-line) bg-(--a-panel) p-5">
          <h2 id="ach-h" className="text-[18px] font-extrabold">Achievements · {ARENA_BADGES.filter((b) => me.badges[b.code]).length} of {ARENA_BADGES.length}</h2>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ARENA_BADGES.map((b) => {
              const got = me.badges[b.code];
              return (
                <li key={b.code} className={`rounded-xl border p-3 ${got ? "border-(--a-gold)/40 bg-(--a-gold)/8" : "border-(--a-line) bg-(--a-bg)/40"}`}>
                  <span aria-hidden className={`text-[24px] ${got ? "" : "opacity-35 grayscale"}`}>{b.emoji}</span>
                  <p className="mt-1 text-[14px] font-bold">{b.name}</p>
                  <p className="text-[12px] leading-snug text-(--a-muted)">{b.description}</p>
                  <p className={`mt-1 text-[11px] font-bold ${got ? "text-(--a-gold)" : "text-(--a-muted)"}`}>{got ? `Unlocked ${got.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : "Locked"}</p>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </ArenaFrame>
  );
}
