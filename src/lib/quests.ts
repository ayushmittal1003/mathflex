import "server-only";
import { db } from "./db";
import { istDay, weekStart } from "./performance";

// Daily goal + weekly quests. Progress is always computed from real activity (nothing to fake from
// the browser), and a claim is an XpEvent whose reason names the quest and the week, so each quest
// pays once per week. Weeks run Monday to Sunday, IST.

export const DAILY_GOAL = 15; // questions a day

export type QuestKey = "solve" | "fix" | "parts" | "days" | "arena";
type QuestDef = { key: QuestKey; title: string; hint: string; target: number; xp: number; href: string; arena?: boolean };

export const QUESTS: QuestDef[] = [
  { key: "solve", title: "Solve 50 questions", hint: "Any chapter, any level", target: 50, xp: 150, href: "/practice" },
  { key: "fix", title: "Fix 10 old mistakes", hint: "Get a question right that you got wrong before", target: 10, xp: 120, href: "/practice" },
  { key: "parts", title: "Finish 2 video parts", hint: "Watch the video and clear its practice set", target: 2, xp: 100, href: "/my-learning" },
  { key: "days", title: "Practise on 5 different days", hint: "Little and often beats one long night", target: 5, xp: 150, href: "/practice" },
  { key: "arena", title: "Play 3 Brain Arena games", hint: "Quick maths, sharper speed", target: 3, xp: 75, href: "/arena", arena: true },
];

export const weekKey = (now = Date.now()) => istDay(weekStart(now));
export const questReason = (key: QuestKey, week = weekKey()) => `quest:${week}:${key}`;

export type QuestState = QuestDef & { progress: number; done: boolean; claimed: boolean };

export async function weeklyQuests(userId: string, arenaOn: boolean): Promise<{ quests: QuestState[]; week: string; endsAt: number; daysLeft: number; today: number }> {
  const from = new Date(weekStart());
  const week = weekKey();
  const defs = QUESTS.filter((q) => !q.arena || arenaOn);
  const [weekAttempts, parts, games, claims] = await Promise.all([
    db.attempt.findMany({
      where: { userId, createdAt: { gte: from } },
      select: { questionId: true, isCorrect: true, createdAt: true, selected: true, selectedMany: true, numericValue: true },
    }),
    db.partProgress.count({ where: { userId, completedAt: { gte: from } } }),
    arenaOn ? db.arenaSession.count({ where: { userId, finishedAt: { gte: from } } }) : 0,
    db.xpEvent.findMany({ where: { userId, reason: { startsWith: `quest:${week}:` } }, select: { reason: true } }),
  ]);
  const real = weekAttempts.filter((a) => !(a.selected === null && !a.selectedMany.length && a.numericValue === null));

  // A fix = a question answered correctly this week that had a wrong attempt before that correct one.
  const rightThisWeek = new Map<string, Date>();
  for (const a of real) if (a.isCorrect && !rightThisWeek.has(a.questionId)) rightThisWeek.set(a.questionId, a.createdAt);
  let fixes = 0;
  if (rightThisWeek.size) {
    const wrongs = await db.attempt.findMany({
      where: { userId, isCorrect: false, questionId: { in: [...rightThisWeek.keys()] } },
      select: { questionId: true, createdAt: true, selected: true, selectedMany: true, numericValue: true },
    });
    const fixed = new Set<string>();
    for (const w of wrongs) {
      const skipped = w.selected === null && !w.selectedMany.length && w.numericValue === null;
      if (!skipped && w.createdAt < rightThisWeek.get(w.questionId)!) fixed.add(w.questionId);
    }
    fixes = fixed.size;
  }

  const progress: Record<QuestKey, number> = {
    solve: real.length,
    fix: fixes,
    parts,
    days: new Set(real.map((a) => istDay(a.createdAt))).size,
    arena: games,
  };
  const claimed = new Set(claims.map((c) => c.reason));
  const todayKey = istDay(new Date());
  return {
    week,
    today: real.filter((a) => istDay(a.createdAt) === todayKey).length,
    endsAt: from.getTime() + 7 * 86_400_000,
    daysLeft: Math.max(1, Math.ceil((from.getTime() + 7 * 86_400_000 - Date.now()) / 86_400_000)),
    quests: defs.map((d) => ({ ...d, progress: Math.min(d.target, progress[d.key]), done: progress[d.key] >= d.target, claimed: claimed.has(questReason(d.key, week)) })),
  };
}

// Pays a finished quest once. An advisory lock per student + quest + week makes double clicks and
// parallel requests safe; XP goes straight to the ledger without touching the daily streak.
export async function claimQuestXp(userId: string, key: QuestKey, arenaOn: boolean): Promise<{ ok: true; xp: number } | { ok: false; error: string }> {
  const { quests, week } = await weeklyQuests(userId, arenaOn);
  const q = quests.find((x) => x.key === key);
  if (!q) return { ok: false, error: "That quest isn't available." };
  if (!q.done) return { ok: false, error: "Finish the quest first." };
  const reason = questReason(key, week);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${userId}:${reason}`}))`;
    if (await tx.xpEvent.findFirst({ where: { userId, reason }, select: { id: true } })) return { ok: false as const, error: "Already claimed this week." };
    await tx.xpEvent.create({ data: { userId, amount: q.xp, reason } });
    await tx.user.update({ where: { id: userId }, data: { xp: { increment: q.xp } } });
    return { ok: true as const, xp: q.xp };
  });
}
