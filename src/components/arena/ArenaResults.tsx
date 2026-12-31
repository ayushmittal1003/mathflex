"use client";
import { useEffect } from "react";
import Link from "next/link";
import confetti from "canvas-confetti";
import { BarChart3, Gamepad2, LayoutDashboard, RotateCcw, Trophy } from "lucide-react";
import type { FinishResult } from "@/lib/arena/server";

type Result = Extract<FinishResult, { ok: true }>;

export function ArenaResults({ game, title, result: r, sessionId, daily, onAgain }: { game: string; title: string; result: Result; sessionId: string; daily: boolean; onAgain: (() => void) | null }) {
  const celebrate = r.personalBest || r.levelUp || r.badges.length > 0;
  useEffect(() => {
    if (!celebrate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    void confetti({ particleCount: 120, spread: 75, origin: { y: 0.35 }, colors: ["#E7000B", "#FF6900", "#F0B100", "#7F22FE"] });
  }, [celebrate]);

  const stats: [string, string][] = [
    ["Questions", String(r.attempted)],
    ["Correct", String(r.correct)],
    ["Wrong", String(r.wrong)],
    ["Accuracy", `${r.accuracy}%`],
    ["Avg time", r.avgMs ? `${(r.avgMs / 1000).toFixed(1)} s` : "–"],
    ["Best streak", String(r.bestRun)],
  ];

  return (
    <main id="main" className="mx-auto block w-[min(640px,calc(100%-32px))] py-8 animate-arena-in">
      <div className="overflow-hidden rounded-2xl border border-(--a-line) bg-(--a-panel)">
        <div className="relative px-6 pb-6 pt-7 text-center" style={{ background: "radial-gradient(120% 120% at 50% 0%, color-mix(in oklab, var(--primary) 14%, transparent), transparent 65%)" }}>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-(--a-muted)">{title}{daily ? " · Daily Challenge" : ""}</p>
          <p className="mt-3 text-[clamp(64px,18vw,96px)] font-black leading-none tabular-nums">{r.score}</p>
          <p className="mt-1 text-sm font-semibold text-(--a-muted)">points</p>
          <p className="mt-4 inline-block rounded-full px-4 py-1.5 text-[15px] font-extrabold" style={{ background: "linear-gradient(120deg, var(--a-blue), var(--a-violet))", color: "var(--primary-foreground)" }}>{r.label}</p>
          {r.personalBest ? (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[15px] font-bold text-(--a-gold)"><Trophy className="size-4" /> {r.previousBest === null ? "Your first record on this level!" : `New personal best! (was ${r.previousBest})`}</p>
          ) : r.previousBest !== null ? (
            <p className="mt-3 text-sm text-(--a-muted)">Personal best: {r.previousBest} · {r.previousBest - r.score} to beat it</p>
          ) : null}
          {r.dailyRank !== null && <p className="mt-2 text-[15px] font-bold text-(--a-cyan)">#{r.dailyRank} on today&apos;s Daily board so far</p>}
        </div>

        <dl className="grid grid-cols-3 border-y border-(--a-line)">
          {stats.map(([k, v], i) => (
            <div key={k} className={`px-3 py-4 text-center ${i % 3 ? "border-l border-(--a-line)" : ""} ${i >= 3 ? "border-t border-(--a-line)" : ""}`}>
              <dt className="text-[12px] font-semibold text-(--a-muted)">{k}</dt>
              <dd className="mt-1 text-[20px] font-extrabold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-3 p-6">
          <div className="rounded-xl bg-(--a-bg)/60 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[15px] font-bold">{r.xp > 0 ? `+${r.xp} XP` : "No XP this game"}</span>
              <span className="text-[13px] text-(--a-muted)">Level {r.level.level} · {r.level.title}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-(--a-soft)">
              <div className="h-full rounded-full" style={{ width: `${Math.round(r.level.progress * 100)}%`, background: "linear-gradient(90deg, var(--a-cyan), var(--a-violet))" }} />
            </div>
            <p className="mt-1.5 text-[12px] text-(--a-muted)">
              {r.levelUp ? `Level up! You're now a ${r.level.title}.` : r.level.next ? `${r.level.toNext} XP to ${r.level.next.title}` : "Top level reached."}
              {r.xp === 0 && " (XP needs at least 3 answered questions; there's also a daily cap.)"}
            </p>
          </div>
          {r.badges.length > 0 && (
            <div className="rounded-xl border border-(--a-gold)/40 bg-(--a-gold)/8 p-4">
              <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-(--a-gold)">Unlocked</p>
              <ul className="mt-2 grid gap-1.5">
                {r.badges.map((b) => <li key={b.name} className="text-[15px]"><span aria-hidden>{b.emoji}</span> <b>{b.name}</b> <span className="text-(--a-muted)">· {b.description}</span></li>)}
              </ul>
            </div>
          )}
          {r.late > 0 && <p className="text-[13px] text-(--a-muted)">{r.late} answer{r.late === 1 ? "" : "s"} came in after the time was up and didn&apos;t count.</p>}

          <div className="grid grid-cols-2 gap-2 pt-1">
            {onAgain ? (
              <button type="button" onClick={onAgain} className="flex h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-extrabold text-white" style={{ background: "linear-gradient(120deg, var(--a-blue), var(--a-violet))", color: "var(--primary-foreground)" }}><RotateCcw className="size-4" /> Play again</button>
            ) : (
              <Link href="/arena/leaderboard?p=daily" className="flex h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-extrabold text-white" style={{ background: "linear-gradient(120deg, var(--a-blue), var(--a-violet))", color: "var(--primary-foreground)" }}><Trophy className="size-4" /> Daily board</Link>
            )}
            <Link href={`/arena/result/${sessionId}`} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-(--a-line) bg-(--a-panel-2) text-[15px] font-bold"><BarChart3 className="size-4" /> Detailed analysis</Link>
            <Link href={`/arena#games`} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-(--a-line) bg-(--a-panel-2) text-[15px] font-bold" data-game={game}><Gamepad2 className="size-4" /> Try another game</Link>
            <Link href="/arena" className="flex h-12 items-center justify-center gap-2 rounded-xl border border-(--a-line) bg-(--a-panel-2) text-[15px] font-bold"><LayoutDashboard className="size-4" /> Dashboard</Link>
          </div>
        </div>
      </div>
    </main>
  );
}
