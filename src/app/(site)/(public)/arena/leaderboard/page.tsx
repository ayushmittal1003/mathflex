import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { privateMetadata } from "@/lib/seo/metadata";
import { dailyBoard, leaderboard, type LbEntry, type Period } from "@/lib/arena/server";
import { ArenaFrame } from "@/components/arena/ArenaFrame";

export const metadata = privateMetadata("Brain Arena leaderboard");

const PERIODS: [string, string][] = [["daily", "Daily Challenge"], ["day", "Today"], ["week", "This week"], ["month", "This month"], ["all", "All time"]];
const CLASSES: [string, string][] = [["", "Everyone"], ["11", "Class 11"], ["12", "Class 12"], ["13", "Droppers (JEE)"]];

// Rankings by total Brain Arena score. Only first name + initial and avatar colour are shown.
export default async function ArenaLeaderboard({ searchParams }: { searchParams: Promise<{ p?: string; c?: string }> }) {
  const { arena } = await getSettings();
  if (!arena.enabled) notFound();
  const sp = await searchParams;
  const p = PERIODS.some(([k]) => k === sp.p) ? sp.p! : "week";
  const c = CLASSES.some(([k]) => k === sp.c) ? sp.c! : "";
  const user = await getCurrentUser();
  const href = (np: string, nc: string) => `/arena/leaderboard?p=${np}${nc ? `&c=${nc}` : ""}`;

  const daily = p === "daily" ? await dailyBoard(user?.id ?? null) : null;
  const board = p !== "daily" ? await leaderboard(p as Period, c ? Number(c) : null, user?.id ?? null) : null;

  return (
    <ArenaFrame active="board">
      <h1 className="mt-6 text-[clamp(26px,5vw,38px)] font-extrabold tracking-[-0.03em]">Leaderboard</h1>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Period">
        {PERIODS.map(([k, l]) => (
          <Link key={k} href={href(k, c)} aria-current={p === k ? "page" : undefined} className={`min-h-10 rounded-full border px-4 py-2 text-[14px] font-bold ${p === k ? "border-(--a-cyan) bg-(--a-cyan)/12" : "border-(--a-line) text-(--a-muted) hover:text-(--a-text)"}`}>{l}</Link>
        ))}
      </div>
      {p !== "daily" && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Class">
          {CLASSES.map(([k, l]) => (
            <Link key={k} href={href(p, k)} aria-current={c === k ? "page" : undefined} className={`min-h-9 rounded-full px-3.5 py-1.5 text-[13px] font-semibold ${c === k ? "bg-(--a-soft) text-(--a-text)" : "text-(--a-muted) hover:text-(--a-text)"}`}>{l}</Link>
          ))}
        </div>
      )}

      <section className="mt-5 overflow-hidden rounded-2xl border border-(--a-line) bg-(--a-panel)">
        {daily ? (
          daily.length ? (
            <table className="w-full text-[14px]">
              <thead><tr className="text-left text-[12px] text-(--a-muted)"><th className="w-14 px-4 py-3 font-semibold">Rank</th><th className="font-semibold">Student</th><th className="px-3 text-right font-semibold">Score</th><th className="hidden px-3 text-right font-semibold sm:table-cell">Accuracy</th><th className="hidden px-4 text-right font-semibold sm:table-cell">Avg time</th></tr></thead>
              <tbody>
                {daily.map((r) => (
                  <tr key={r.rank} className={`border-t border-(--a-line) ${r.me ? "bg-(--a-cyan)/10" : ""}`}>
                    <td className="px-4 py-2.5 font-extrabold tabular-nums">{medal(r.rank)}</td>
                    <td><Who name={r.name} color={r.avatarColor} me={r.me} /></td>
                    <td className="px-3 text-right font-extrabold tabular-nums">{r.score}</td>
                    <td className="hidden px-3 text-right tabular-nums sm:table-cell">{r.accuracy}%</td>
                    <td className="hidden px-4 text-right tabular-nums sm:table-cell">{(r.avgMs / 1000).toFixed(1)} s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty text="No one has played today's challenge yet." cta={{ href: "/arena/daily", label: "Play it first" }} />
        ) : board && board.top.length ? (
          <Rows rows={board.top} around={board.around} />
        ) : <Empty text="No games in this period yet." cta={{ href: "/arena#games", label: "Play a game" }} />}
      </section>
      {board?.myRank && <p className="mt-3 text-[14px] text-(--a-muted)">You&apos;re <b className="text-(--a-text)">#{board.myRank}</b> of {board.total}.</p>}
      {user && !board?.myRank && p !== "daily" && <p className="mt-3 text-[14px] text-(--a-muted)">Play a game to get on this board.</p>}
      <p className="mt-2 text-[12px] text-(--a-muted)">Ranked by total Brain Arena score in the period. Only first names and initials are shown.</p>
    </ArenaFrame>
  );
}

function Rows({ rows, around }: { rows: LbEntry[]; around: LbEntry[] }) {
  const row = (r: LbEntry) => (
    <tr key={r.userId} className={`border-t border-(--a-line) ${r.me ? "bg-(--a-cyan)/10" : ""}`}>
      <td className="px-4 py-2.5 font-extrabold tabular-nums">{medal(r.rank)}</td>
      <td><Who name={r.name} color={r.avatarColor} me={r.me} /></td>
      <td className="px-3 text-right font-extrabold tabular-nums">{r.score.toLocaleString("en-IN")}</td>
      <td className="hidden px-3 text-right tabular-nums sm:table-cell">{r.xp.toLocaleString("en-IN")}</td>
      <td className="px-4 text-right tabular-nums">{r.games}</td>
    </tr>
  );
  return (
    <table className="w-full text-[14px]">
      <thead><tr className="text-left text-[12px] text-(--a-muted)"><th className="w-14 px-4 py-3 font-semibold">Rank</th><th className="font-semibold">Student</th><th className="px-3 text-right font-semibold">Score</th><th className="hidden px-3 text-right font-semibold sm:table-cell">XP</th><th className="px-4 text-right font-semibold">Games</th></tr></thead>
      <tbody>
        {rows.map(row)}
        {around.length > 0 && <tr><td colSpan={5} className="border-t border-(--a-line) py-1 text-center text-(--a-muted)">⋯</td></tr>}
        {around.map(row)}
      </tbody>
    </table>
  );
}

const medal = (rank: number) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank);

function Who({ name, color, me }: { name: string; color: string; me: boolean }) {
  return (
    <span className="flex items-center gap-2.5 py-1">
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: color }}>{name[0]}</span>
      <span className="font-semibold">{name}{me && <span className="text-(--a-cyan)"> (you)</span>}</span>
    </span>
  );
}

function Empty({ text, cta }: { text: string; cta: { href: string; label: string } }) {
  return (
    <div className="p-10 text-center">
      <p className="text-[15px] text-(--a-muted)">{text}</p>
      <Link href={cta.href} className="mt-4 inline-flex h-11 items-center rounded-xl bg-(--a-blue) px-5 font-bold text-white">{cta.label}</Link>
    </div>
  );
}
