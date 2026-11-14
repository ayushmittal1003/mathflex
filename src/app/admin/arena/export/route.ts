import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { gameName } from "@/lib/arena/server";

const when = (d: Date | null | undefined) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "");
// Quotes every cell, and stops a spreadsheet running a typed value such as "=..." as a formula.
const cell = (v: string | number | null | undefined) => {
  const s = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

// Brain Arena game report: one row per finished game in the period.
export async function GET(req: Request) {
  const me = await requireStaff("arena");
  const d = Number(new URL(req.url).searchParams.get("days"));
  const days = [7, 30, 90, 365].includes(d) ? d : 30;
  const { arena } = await getSettings();
  const rows = await db.arenaSession.findMany({
    where: { finishedAt: { not: null, gte: new Date(Date.now() - days * 86_400_000) } },
    orderBy: { finishedAt: "desc" },
    take: 50000,
    select: { finishedAt: true, game: true, difficulty: true, durationSec: true, format: true, daily: true, score: true, correct: true, wrong: true, skipped: true, accuracy: true, avgMs: true, bestRun: true, xpEarned: true, personalBest: true, classLevel: true, user: { select: { name: true, email: true } } },
  });
  const head = ["Finished (IST)", "Student", "Email", "Class", "Game", "Difficulty", "Timer (s)", "Format", "Daily", "Score", "Right", "Wrong", "Skipped", "Accuracy %", "Avg time (s)", "Best streak", "XP", "Personal best"];
  const body = rows.map((r) => [when(r.finishedAt), r.user.name, r.user.email, r.classLevel === 13 ? "Dropper" : r.classLevel ?? "", gameName(arena, r.game), r.difficulty, r.durationSec, r.format, r.daily ?? "", r.score, r.correct, r.wrong, r.skipped, r.accuracy, (r.avgMs / 1000).toFixed(1), r.bestRun, r.xpEarned, r.personalBest ? "yes" : ""]);
  await audit(me, "settings.update", `Exported ${rows.length} Brain Arena games (${days} days) to CSV`, { entity: "settings" });
  const csv = [head, ...body].map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(`﻿${csv}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="brain-arena-${days}d.csv"`, "Cache-Control": "no-store" } });
}
