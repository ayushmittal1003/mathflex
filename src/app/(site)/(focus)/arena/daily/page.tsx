import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { privateMetadata } from "@/lib/seo/metadata";
import { gameConfig, GAMES, isBuiltIn } from "@/lib/arena/catalog";
import { dayKey, dailyBoard } from "@/lib/arena/server";
import { ArenaGame } from "@/components/arena/ArenaGame";

export const metadata = privateMetadata("Daily Challenge");

// Today's Daily Challenge: the same questions for everyone, one official attempt each.
export default async function DailyPage() {
  const user = await requireUser("/arena/daily");
  const { arena } = await getSettings();
  const d = arena.daily;
  const cfg = gameConfig(arena, d.game);
  if (!arena.enabled || !d.enabled || !cfg) notFound();
  const played = await db.arenaSession.findFirst({ where: { userId: user.id, daily: dayKey() } });

  if (played) {
    const board = played.finishedAt ? await dailyBoard(user.id) : [];
    const mine = board.find((b) => b.me);
    return (
      <div className="arena arena-grid grid min-h-dvh place-items-center px-4">
        <main id="main" className="w-[min(520px,100%)] rounded-2xl border border-(--a-line) bg-(--a-panel) p-7 text-center animate-arena-in">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-(--a-cyan)">Daily Challenge</p>
          <h1 className="mt-2 text-[28px] font-extrabold tracking-[-0.03em]">{played.finishedAt ? "Today's attempt is done" : "Today's attempt was started"}</h1>
          {played.finishedAt ? (
            <p className="mt-3 text-[16px] text-(--a-muted)">You scored <b className="text-(--a-text)">{played.score}</b> with {played.accuracy}% accuracy{mine ? <>, <b className="text-(--a-text)">#{mine.rank}</b> of {board.length} so far</> : ""}.</p>
          ) : (
            <p className="mt-3 text-[16px] text-(--a-muted)">The game was closed before it finished, so it doesn&apos;t count. There&apos;s one official attempt a day.</p>
          )}
          <p className="mt-2 text-sm text-(--a-muted)">A new challenge opens at midnight (IST).</p>
          <div className="mt-6 grid grid-cols-2 gap-2">
            <Link href="/arena/leaderboard?p=daily" className="flex h-12 items-center justify-center rounded-xl bg-(--a-blue) font-bold text-white">Daily board</Link>
            <Link href="/arena" className="flex h-12 items-center justify-center rounded-xl border border-(--a-line) bg-(--a-panel-2) font-bold">Brain Arena</Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="arena arena-grid min-h-dvh">
      <ArenaGame
        game={d.game}
        title={`Daily: ${cfg.title}`}
        blurb="Today's challenge. Everyone gets the same questions in the same order."
        accent={isBuiltIn(d.game) ? GAMES[d.game].accent : "var(--primary)"}
        options={{ difficulties: [d.difficulty], durations: [d.duration], formats: [d.format], counts: [0] }}
        custom={cfg.custom ?? null}
        best={null}
        scoring={arena.scoring}
        daily={{ difficulty: d.difficulty, duration: d.duration, format: d.format }}
      />
    </div>
  );
}
