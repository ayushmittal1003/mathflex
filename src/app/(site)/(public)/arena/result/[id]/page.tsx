import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { privateMetadata } from "@/lib/seo/metadata";
import { classify, DIFFICULTY_LABEL, type Difficulty } from "@/lib/arena/catalog";
import { gameName } from "@/lib/arena/server";
import { ArenaFrame } from "@/components/arena/ArenaFrame";

export const metadata = privateMetadata("Game analysis");

type Row = { t: string; a: string; g: string | null; ok: boolean; ms: number; topic: string; pts: number; ex: string };

// Every question of one finished game: what you answered, the right answer, time and a worked hint.
export default async function ArenaResult({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/arena/result/${id}`);
  const s = await db.arenaSession.findUnique({ where: { id } });
  if (!s || s.userId !== user.id || !s.finishedAt) notFound();
  const { arena } = await getSettings();
  const rows = (s.answers as Row[] | null) ?? [];
  // Per topic: how many right, for the "where you lost points" summary.
  const topics = new Map<string, { right: number; total: number }>();
  for (const r of rows) {
    if (r.g === null) continue;
    const t = topics.get(r.topic) ?? { right: 0, total: 0 };
    t.total++;
    if (r.ok) t.right++;
    topics.set(r.topic, t);
  }
  const weak = [...topics.entries()].filter(([, t]) => t.total >= 2 && t.right / t.total < 0.7).sort((a, b) => a[1].right / a[1].total - b[1].right / b[1].total);

  return (
    <ArenaFrame active={null}>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[13px] font-bold text-(--a-muted)">{s.daily ? "Daily Challenge · " : ""}{DIFFICULTY_LABEL[s.difficulty as Difficulty] ?? s.difficulty} · {s.durationSec}s · {s.finishedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
          <h1 className="mt-1 text-[clamp(24px,5vw,34px)] font-extrabold tracking-[-0.03em]">{gameName(arena, s.game)}: {s.score} points</h1>
          <p className="mt-1 text-[15px] text-(--a-muted)">{classify(s.accuracy)} · {s.correct} right, {s.wrong} wrong, {s.skipped} skipped · {s.accuracy}% accuracy · best streak {s.bestRun}</p>
        </div>
        {!s.daily && <Link href={`/arena/play/${s.game}`} className="flex h-11 items-center rounded-xl bg-(--a-blue) px-5 font-bold text-white">Play again</Link>}
      </div>

      {weak.length > 0 && (
        <p className="mt-4 rounded-xl border border-(--a-gold)/30 bg-(--a-gold)/8 px-4 py-3 text-[14px]">
          Where you lost points: {weak.slice(0, 3).map(([t, v]) => `${t} (${v.right}/${v.total})`).join(", ")}.
        </p>
      )}

      <ol className="mt-4 grid gap-2">
        {rows.map((r, i) => (
          <li key={i} className={`rounded-xl border bg-(--a-panel) p-4 ${r.g === null ? "border-(--a-line)" : r.ok ? "border-(--a-ok)/35" : "border-(--a-bad)/40"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="text-[13px] font-semibold text-(--a-muted)">#{i + 1} · {r.topic}</p>
              <p className="text-[13px] tabular-nums text-(--a-muted)">{(r.ms / 1000).toFixed(1)} s · <b className={r.pts > 0 ? "text-(--a-ok)" : r.pts < 0 ? "text-(--a-bad)" : ""}>{r.pts > 0 ? `+${r.pts}` : r.pts}</b></p>
            </div>
            <p className="mt-1 text-[19px] font-extrabold">{r.t}</p>
            <p className="mt-1 text-[14px]">
              {r.g === null ? <span className="text-(--a-muted)">Skipped</span> : r.ok ? <span className="font-bold text-(--a-ok)">✓ {r.g}</span> : <><span className="font-bold text-(--a-bad)">✗ {r.g}</span> <span className="text-(--a-muted)">· answer</span> <b>{r.a}</b></>}
            </p>
            {!r.ok && r.ex && <p className="mt-1.5 text-[13px] leading-relaxed text-(--a-muted)">{r.ex}</p>}
          </li>
        ))}
      </ol>
      {!rows.length && <p className="mt-6 text-(--a-muted)">No questions were answered in this game.</p>}
    </ArenaFrame>
  );
}
