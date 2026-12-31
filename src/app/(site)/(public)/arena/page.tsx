import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, ChevronRight, Flame, Gamepad2, Sparkles, Star, Target, Trophy } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { privateMetadata } from "@/lib/seo/metadata";
import { ARENA_BADGES, DIFFICULTY_LABEL, FORMAT_LABEL, GAME_IDS, GAMES, gameConfig, isBuiltIn } from "@/lib/arena/catalog";
import { dailyBoard, gameName, leaderboard, playerSummary } from "@/lib/arena/server";
import { ArenaFrame } from "@/components/arena/ArenaFrame";

export const metadata = privateMetadata("Brain Arena: JEE Maths Speed Games");

const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Brain Arena home: who you are in the arena, today's challenge, the games, and how you stack up.
export default async function ArenaHome() {
  const [user, { arena }] = await Promise.all([getCurrentUser(), getSettings()]);
  if (!arena.enabled) notFound();
  const [me, board, today] = await Promise.all([
    user ? playerSummary(user.id) : null,
    leaderboard("week", null, user?.id ?? null),
    arena.daily.enabled ? dailyBoard(user?.id ?? null) : Promise.resolve([]),
  ]);
  const games = [
    ...GAME_IDS.filter((g) => arena.games[g]?.enabled !== false).map((g) => ({ id: g as string, cfg: gameConfig(arena, g)!, info: GAMES[g] })),
    ...arena.customSets.filter((s) => s.enabled && s.questions.length).map((s) => ({ id: `c-${s.id}`, cfg: gameConfig(arena, `c-${s.id}`)!, info: { title: s.title, blurb: s.blurb, level: `${s.questions.length} questions`, accent: "var(--primary)", glyph: "★" } })),
  ];
  const dailyCfg = arena.daily.enabled ? gameConfig(arena, arena.daily.game) : null;

  return (
    <ArenaFrame active="games">
      {/* Welcome */}
      <section className="relative mt-5 overflow-hidden rounded-3xl border border-(--a-line) bg-(--a-panel) p-6 sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-(--a-violet)/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-28 left-1/3 size-72 rounded-full bg-(--a-cyan)/15 blur-3xl" />
        <div className="relative">
          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-(--a-cyan)">Mathflex Brain Arena</p>
          <h1 className="mt-2 text-[clamp(28px,5.5vw,48px)] font-extrabold leading-[1.05] tracking-[-0.035em]">
            {me ? <>Welcome back, {me.name.split(" ")[0]}</> : <>Sharpen your maths reflexes</>}
          </h1>
          {!me && <p className="mt-3 max-w-[560px] text-[16px] leading-relaxed text-(--a-muted)">Timed maths games built for JEE: mental arithmetic, squares and roots, BODMAS, algebra and more. Play in 1–2 minutes, earn XP, climb the board. Try any game with 2 free questions, no login needed.</p>}
          {me ? (
            <>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <span className="rounded-full px-3.5 py-1.5 text-[14px] font-extrabold" style={{ background: "linear-gradient(120deg, var(--a-blue), var(--a-violet))", color: "var(--primary-foreground)" }}>Level {me.level.level} · {me.level.title}</span>
                <span className="text-[13px] text-(--a-muted)">{me.level.next ? `${me.level.toNext} XP to ${me.level.next.title}` : "Top level"}</span>
              </div>
              <div className="mt-2 h-2 max-w-[460px] overflow-hidden rounded-full bg-(--a-soft)">
                <div className="h-full rounded-full" style={{ width: `${Math.round(me.level.progress * 100)}%`, background: "linear-gradient(90deg, var(--a-cyan), var(--a-violet))" }} />
              </div>
              <dl className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {([[Sparkles, "Arena XP", me.xp.toLocaleString("en-IN")], [Flame, "Day streak", `${me.streak} day${me.streak === 1 ? "" : "s"}`], [Trophy, "Personal best", String(me.best)], [Gamepad2, "Games played", String(me.games)]] as const).map(([Icon, k, v]) => (
                  <div key={k} className="rounded-xl border border-(--a-line) bg-(--a-bg)/50 px-4 py-3">
                    <dt className="flex items-center gap-1.5 text-[12px] font-semibold text-(--a-muted)"><Icon className="size-3.5" /> {k}</dt>
                    <dd className="mt-1 text-[22px] font-extrabold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <div className="mt-6 flex flex-wrap gap-2">
              <Link href="#games" className="flex h-12 items-center rounded-xl bg-primary px-6 text-[15px] font-extrabold text-primary-foreground shadow-cta">Try a game free</Link>
              <Link href="/login?next=/arena" className="flex h-12 items-center rounded-xl border border-(--a-line) bg-(--a-panel) px-6 text-[15px] font-bold">Log in</Link>
            </div>
          )}
        </div>
      </section>

      {/* Daily Challenge */}
      {dailyCfg && (
        <section aria-labelledby="daily-h" className="mt-5 grid gap-4 rounded-3xl border border-(--a-gold)/30 bg-[linear-gradient(120deg,rgb(251_191_36/0.10),transparent_55%)] p-6 sm:grid-cols-[1.3fr_1fr] sm:p-7">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.18em] text-(--a-gold)"><CalendarDays className="size-4" /> Daily Challenge</p>
            <h2 id="daily-h" className="mt-2 text-[24px] font-extrabold tracking-[-0.02em]">{dailyCfg.title}</h2>
            <p className="mt-1 text-[15px] text-(--a-muted)">{DIFFICULTY_LABEL[arena.daily.difficulty]} · {arena.daily.duration}s · {FORMAT_LABEL[arena.daily.format]} · same questions for everyone · one official attempt · bonus XP</p>
            {me?.today?.finishedAt ? (
              <p className="mt-4 text-[15px]">Done for today: <b>{me.today.score} points</b>, {me.today.accuracy}% accuracy.</p>
            ) : (
              <Link href="/arena/daily" className="mt-5 inline-flex h-12 items-center gap-1.5 rounded-xl bg-primary px-6 text-[15px] font-extrabold text-primary-foreground shadow-cta">{me?.today ? "See today's attempt" : "Play today's challenge"} <ChevronRight className="size-4" /></Link>
            )}
          </div>
          <div className="rounded-2xl border border-(--a-line) bg-(--a-bg)/60 p-4">
            <p className="text-[13px] font-bold text-(--a-muted)">Today&apos;s top scores</p>
            {today.length ? (
              <ol className="mt-2 grid gap-1.5">
                {today.slice(0, 3).map((r) => (
                  <li key={r.rank} className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 ${r.me ? "bg-(--a-cyan)/10" : ""}`}>
                    <span className="w-5 text-center text-[13px] font-extrabold text-(--a-gold)">{r.rank}</span>
                    <span className="grid size-7 place-items-center rounded-full text-[12px] font-bold text-white" style={{ background: r.avatarColor }}>{r.name[0]}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{r.name}{r.me ? " (you)" : ""}</span>
                    <span className="text-[14px] font-extrabold tabular-nums">{r.score}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-2 text-[14px] text-(--a-muted)">No scores yet today. Be the first!</p>}
            <Link href="/arena/leaderboard?p=daily" className="mt-3 inline-block text-[13px] font-bold text-(--a-cyan)">Full daily board →</Link>
          </div>
        </section>
      )}

      {/* Games */}
      <section id="games" aria-labelledby="games-h" className="scroll-mt-24 pt-8">
        <h2 id="games-h" className="text-[22px] font-extrabold tracking-[-0.02em]">Choose a game</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {games.map(({ id, cfg, info }) => {
            const mine = me?.perGame[id];
            const levels = cfg.difficulties.length > 1 ? `${DIFFICULTY_LABEL[cfg.difficulties[0]]}–${DIFFICULTY_LABEL[cfg.difficulties[cfg.difficulties.length - 1]]}` : isBuiltIn(id) ? DIFFICULTY_LABEL[cfg.difficulties[0]] : info.level;
            return (
              <li key={id} className="group relative flex flex-col overflow-hidden rounded-2xl border border-(--a-line) bg-(--a-panel) p-5 transition hover:-translate-y-0.5 hover:border-(--a-cyan)/60">
                <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-36 rounded-full opacity-15 blur-2xl transition group-hover:opacity-30" style={{ background: info.accent }} />
                <span aria-hidden className="relative grid size-12 place-items-center rounded-xl text-[20px] font-black" style={{ background: `color-mix(in oklab, ${info.accent} 16%, transparent)`, color: `color-mix(in oklab, ${info.accent} 62%, black)` }}>{info.glyph}</span>
                <h3 className="relative mt-4 text-[17px] font-extrabold leading-tight">{cfg.title}</h3>
                <p className="relative mt-1.5 flex-1 text-[14px] leading-snug text-(--a-muted)">{cfg.blurb}</p>
                <p className="relative mt-3 text-[12px] font-semibold text-(--a-muted)">{levels}</p>
                <div className="relative mt-3 flex items-center justify-between border-t border-(--a-line) pt-3 text-[13px]">
                  <span className="text-(--a-muted)">Best <b className="text-(--a-text) tabular-nums">{mine?.best ?? "–"}</b></span>
                  <span className="text-(--a-muted)">Played <b className="text-(--a-text) tabular-nums">{mine?.plays ?? 0}</b></span>
                </div>
                <Link href={`/arena/play/${id}`} className="relative mt-3 flex h-11 items-center justify-center rounded-xl bg-primary text-[15px] font-extrabold text-primary-foreground shadow-cta transition hover:brightness-108" aria-label={`Play ${cfg.title}`}>
                  Play now
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-4 pt-8 lg:grid-cols-2">
        {/* Leaderboard preview */}
        <section aria-labelledby="lb-h" className="rounded-2xl border border-(--a-line) bg-(--a-panel) p-5">
          <div className="flex items-center justify-between">
            <h2 id="lb-h" className="flex items-center gap-2 text-[18px] font-extrabold"><Trophy className="size-5 text-(--a-gold)" /> This week&apos;s leaders</h2>
            <Link href="/arena/leaderboard" className="text-[13px] font-bold text-(--a-cyan)">Full board →</Link>
          </div>
          {board.top.length ? (
            <ol className="mt-3 grid gap-1">
              {board.top.slice(0, 5).map((r) => (
                <li key={r.userId} className={`flex items-center gap-3 rounded-lg px-2 py-2 ${r.me ? "bg-(--a-cyan)/10" : ""}`}>
                  <span className="w-5 text-center text-[13px] font-extrabold text-(--a-muted)">{r.rank}</span>
                  <span className="grid size-8 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: r.avatarColor }}>{r.name[0]}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{r.name}{r.me ? " (you)" : ""}</span>
                  <span className="text-[14px] font-extrabold tabular-nums">{r.score.toLocaleString("en-IN")}</span>
                </li>
              ))}
            </ol>
          ) : <p className="mt-3 text-[14px] text-(--a-muted)">No games this week yet. Your first game puts you on the board.</p>}
          {me && board.myRank && board.myRank > 5 && <p className="mt-2 text-[13px] text-(--a-muted)">You&apos;re #{board.myRank} of {board.total} this week.</p>}
        </section>

        {/* Recent games */}
        <section aria-labelledby="recent-h" className="rounded-2xl border border-(--a-line) bg-(--a-panel) p-5">
          <div className="flex items-center justify-between">
            <h2 id="recent-h" className="flex items-center gap-2 text-[18px] font-extrabold"><Target className="size-5 text-(--a-cyan)" /> Recent games</h2>
            {me && <Link href="/arena/me" className="text-[13px] font-bold text-(--a-cyan)">My performance →</Link>}
          </div>
          {me?.recent.length ? (
            <ul className="mt-3 grid gap-1">
              {me.recent.map((g) => (
                <li key={g.id}>
                  <Link href={`/arena/result/${g.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-(--a-soft)">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold">{g.daily ? "Daily · " : ""}{gameName(arena, g.game)} {g.personalBest && <Star className="inline size-3.5 fill-(--a-gold) text-(--a-gold)" aria-label="personal best" />}</span>
                      <span className="text-[12px] text-(--a-muted)">{DIFFICULTY_LABEL[g.difficulty as keyof typeof DIFFICULTY_LABEL] ?? g.difficulty} · {when(g.finishedAt!)}</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[15px] font-extrabold tabular-nums">{g.score}</span>
                      <span className="text-[12px] text-(--a-muted)">{g.accuracy}%</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-[14px] text-(--a-muted)">{me ? "Your games will show here. Pick one above!" : "Log in to keep your scores, XP and streak."}</p>}
        </section>
      </div>

      {/* Achievements */}
      <section aria-labelledby="ach-h" className="mt-4 rounded-2xl border border-(--a-line) bg-(--a-panel) p-5">
        <h2 id="ach-h" className="text-[18px] font-extrabold">Achievements</h2>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ARENA_BADGES.map((b) => {
            const got = me?.badges[b.code];
            return (
              <li key={b.code} className={`rounded-xl border p-3 ${got ? "border-(--a-gold)/40 bg-(--a-gold)/8" : "border-(--a-line) bg-(--a-bg)/40"}`}>
                <span aria-hidden className={`text-[24px] ${got ? "" : "opacity-35 grayscale"}`}>{b.emoji}</span>
                <p className="mt-1 text-[14px] font-bold">{b.name}</p>
                <p className="text-[12px] leading-snug text-(--a-muted)">{b.description}</p>
                <p className={`mt-1 text-[11px] font-bold ${got ? "text-(--a-gold)" : "text-(--a-muted)"}`}>{got ? "Unlocked" : "Locked"}</p>
              </li>
            );
          })}
        </ul>
      </section>
    </ArenaFrame>
  );
}
