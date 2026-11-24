"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { claimQuest } from "@/app/actions/quests";
import { useCelebrate } from "@/components/site/Celebrate";
import { button, cx, tone } from "@/components/site/web/ui";
import { card } from "./styles";

type Quest = { key: string; title: string; hint: string; target: number; xp: number; href: string; progress: number; done: boolean; claimed: boolean };

// Ring for a single "part of a whole" number.
export function Ring({ value, max, size = 96, stroke = 9, children, label }: { value: number; max: number; size?: number; stroke?: number; children?: React.ReactNode; label: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, max ? value / max : 0));
  return (
    <span className="relative inline-grid flex-none place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        {pct > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={pct >= 1 ? "var(--ok)" : "var(--primary)"} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} className="transition-[stroke-dasharray] duration-700 ease-out" />}
      </svg>
      <span className="absolute inset-0 grid place-items-center text-center">{children}</span>
    </span>
  );
}

export function QuestBoard({ quests, daysLeft, today, goal, compact = false }: { quests: Quest[]; daysLeft: number; today: number; goal: number; compact?: boolean }) {
  const router = useRouter();
  const celebrate = useCelebrate();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = quests.filter((q) => q.claimed).length;
  const ready = quests.filter((q) => q.done && !q.claimed).length;

  const claim = (key: string) => {
    setBusy(key);
    setError(null);
    start(async () => {
      const res = await claimQuest(key);
      setBusy(null);
      if (!res.ok) return setError(res.error);
      const q = quests.find((x) => x.key === key);
      celebrate({ title: "Quest complete!", subtitle: q?.title, xp: res.xp, emoji: "🎯", badges: res.badge ? [{ ...res.badge, description: "Earned 5,000 XP" }] : [] });
      router.refresh();
    });
  };

  const shown = compact ? [...quests].sort((a, b) => Number(b.done && !b.claimed) - Number(a.done && !a.claimed) || Number(a.claimed) - Number(b.claimed)).slice(0, 3) : quests;

  return (
    <div className={cx("grid gap-5", !compact && "min-[900px]:grid-cols-[280px_1fr]")}>
      {/* Daily goal */}
      <div className={cx(card, "flex items-center gap-5 p-6", !compact && "min-[900px]:flex-col min-[900px]:justify-center min-[900px]:text-center")}>
        <Ring value={today} max={goal} size={compact ? 88 : 132} stroke={compact ? 9 : 12} label={`Daily goal: ${today} of ${goal} questions today`}>
          <span>
            <span className={cx("block font-extrabold leading-none tracking-[-0.04em] tabular-nums", compact ? "text-2xl" : "text-[34px]")}>{Math.min(today, 999)}</span>
            <span className="mt-1 block text-xs font-bold text-muted-foreground">of {goal}</span>
          </span>
        </Ring>
        <div>
          <h3 className="text-lg font-extrabold tracking-[-0.025em]">Daily goal</h3>
          <p className="mt-1 text-sm leading-[1.5] text-secondary-foreground">
            {today >= goal ? "Done for today. Anything more is a bonus." : `${goal - today} more question${goal - today === 1 ? "" : "s"} to hit today's goal.`}
          </p>
          {today < goal && <Link href="/practice" className={cx(button.sm, tone.primaryFlat, "mt-4")}>Practise now</Link>}
        </div>
      </div>

      {/* Weekly quests */}
      <div className={cx(card, "p-6")}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-lg font-extrabold tracking-[-0.025em]">Weekly quests</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">{done}/{quests.length} claimed · resets in {daysLeft} day{daysLeft === 1 ? "" : "s"}</p>
          </div>
          {ready > 0 && <span className="rounded-full bg-ok/12 px-3 py-1 text-xs font-extrabold text-ok-strong">{ready} reward{ready === 1 ? "" : "s"} ready to claim</span>}
        </div>
        <ul className="mt-4 divide-y divide-border">
          {shown.map((q) => (
            <li key={q.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
              <span className={cx("grid size-10 flex-none place-items-center rounded-lg text-lg", q.claimed ? "bg-ok/12" : "bg-muted")} aria-hidden>{q.claimed ? "✓" : q.done ? "🎁" : "🎯"}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className={cx("font-bold", q.claimed && "text-muted-foreground line-through decoration-1")}>{q.title}</span>
                  <span className="flex-none text-sm font-extrabold tabular-nums text-xp">+{q.xp} XP</span>
                </span>
                <span className="mt-1.5 flex items-center gap-3">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${q.progress} of ${q.target}`}>
                    <span className={cx("block h-full rounded-full transition-[width] duration-700", q.done ? "bg-ok" : "bg-primary")} style={{ width: `${(q.progress / q.target) * 100}%` }} />
                  </span>
                  <span className="w-12 flex-none text-right text-xs font-bold tabular-nums text-muted-foreground">{q.progress}/{q.target}</span>
                </span>
                {!compact && !q.done && <span className="mt-1 block text-xs text-muted-foreground">{q.hint}</span>}
              </span>
              {q.done && !q.claimed ? (
                <button type="button" onClick={() => claim(q.key)} disabled={pending} className={cx(button.sm, tone.primaryFlat, "animate-pulse")}>
                  {busy === q.key ? "Claiming…" : "Claim"}
                </button>
              ) : !q.done && !compact ? (
                <Link href={q.href} className={cx(button.sm, tone.secondary)}>Go</Link>
              ) : null}
            </li>
          ))}
        </ul>
        {error && <p className="mt-2 text-sm font-semibold text-bad" role="alert">{error}</p>}
        {compact && <Link href="/performance#quests" className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline">All quests →</Link>}
      </div>
    </div>
  );
}
