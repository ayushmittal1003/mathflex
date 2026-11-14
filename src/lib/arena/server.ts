import "server-only";
import { randomInt } from "node:crypto";
import { db } from "@/lib/db";
import { awardXp, grantBadge } from "@/lib/gamification";
import { Prisma } from "@/generated/prisma/client";
import { hashSeed } from "./core";
import { createDeck, gameTitle, grade } from "./engine";
import { scoreAnswer, totals, type Answer, type ScoredAnswer } from "./scoring";
import { ARENA_BADGES, arenaLevel, classify, DIFFICULTIES, FORMATS, gameConfig, GAME_IDS, isBuiltIn, type ArenaSettings, type Difficulty, type Format } from "./catalog";

// ---------- Days (IST) ----------
const IST = 330 * 60_000;
export const dayKey = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
const dayStart = (t = Date.now()) => new Date(Date.parse(`${dayKey(t)}T00:00:00Z`) - IST);

// A game is over at its time limit; the answers must reach us within this much more (slow networks).
const FINISH_GRACE_MS = 20_000;
// Faster than this isn't a person reading the question: the answer earns nothing.
const MIN_ANSWER_MS = 250;
const MAX_ANSWERS = 300;

export type StartInput = { game: string; difficulty: string; duration: number; format: string; count: number; daily?: boolean };
export type StartResult =
  | { ok: true; id: string; seed: number; game: string; difficulty: Difficulty; duration: number; format: Format; count: number; daily: string | null }
  | { ok: false; error: string };

export async function startSession(userId: string, arena: ArenaSettings, input: StartInput): Promise<StartResult> {
  if (!arena.enabled) return { ok: false, error: "Brain Arena is closed right now." };
  const user = await db.user.findUnique({ where: { id: userId }, select: { classLevel: true, isBlocked: true } });
  if (!user || user.isBlocked) return { ok: false, error: "Please log in again." };

  if (input.daily) {
    const d = arena.daily;
    if (!d.enabled) return { ok: false, error: "There's no Daily Challenge today." };
    const cfg = gameConfig(arena, d.game);
    if (!cfg) return { ok: false, error: "Today's challenge isn't set up yet." };
    const day = dayKey();
    try {
      const s = await db.arenaSession.create({
        data: { userId, game: d.game, difficulty: d.difficulty, durationSec: d.duration, format: d.format, questionLimit: 0, seed: hashSeed(`daily:${day}`), daily: day, classLevel: user.classLevel },
      });
      return { ok: true, id: s.id, seed: s.seed, game: s.game, difficulty: d.difficulty, duration: d.duration, format: d.format, count: 0, daily: day };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "You've used today's official attempt. A new challenge opens at midnight." };
      throw e;
    }
  }

  const cfg = gameConfig(arena, input.game);
  if (!cfg || !cfg.enabled) return { ok: false, error: "This game isn't available right now." };
  const difficulty = (DIFFICULTIES as readonly string[]).includes(input.difficulty) && cfg.difficulties.includes(input.difficulty as Difficulty) ? (input.difficulty as Difficulty) : cfg.difficulties[0];
  const duration = cfg.durations.includes(input.duration) ? input.duration : cfg.durations[0];
  const format = (FORMATS as readonly string[]).includes(input.format) && cfg.formats.includes(input.format as Format) ? (input.format as Format) : cfg.formats[0];
  const count = cfg.counts.includes(input.count) ? input.count : cfg.counts[0];
  if (!difficulty || !duration || !format || count === undefined) return { ok: false, error: "This game has no options switched on." };
  const s = await db.arenaSession.create({
    data: { userId, game: input.game, difficulty, durationSec: duration, format, questionLimit: count, seed: randomInt(1, 2 ** 31 - 1), classLevel: user.classLevel },
  });
  return { ok: true, id: s.id, seed: s.seed, game: s.game, difficulty, duration, format, count, daily: null };
}

export type FinishResult =
  | {
      ok: true; score: number; correct: number; wrong: number; skipped: number; attempted: number; accuracy: number; avgMs: number; bestRun: number; fastestMs: number | null;
      xp: number; label: string; personalBest: boolean; previousBest: number | null; badges: { name: string; emoji: string; description: string }[];
      level: ReturnType<typeof arenaLevel>; levelUp: boolean; dailyRank: number | null; late: number;
    }
  | { ok: false; error: string };

// Grades a finished game on the server. The browser only sends what was typed and how long each
// answer took; the questions, right answers, score and XP are all worked out here again.
export async function finishSession(userId: string, arena: ArenaSettings, id: string, raw: unknown): Promise<FinishResult> {
  const s = await db.arenaSession.findUnique({ where: { id } });
  if (!s || s.userId !== userId) return { ok: false, error: "Game not found." };
  if (s.finishedAt) return { ok: false, error: "This game was already submitted." };
  const elapsed = Date.now() - s.startedAt.getTime();
  const limitMs = s.durationSec * 1000;
  if (elapsed > limitMs + FINISH_GRACE_MS) return { ok: false, error: "Time ran out before your answers reached us. Start a new game." };

  // Clean the answers: in order, at most one per question, sensible times.
  const list = Array.isArray(raw) ? raw.slice(0, MAX_ANSWERS) : [];
  const answers: Answer[] = [];
  for (const [k, a] of list.entries()) {
    const x = a as Partial<Answer>;
    if (x?.i !== k) break;
    const ms = Math.max(0, Math.min(600_000, Math.round(Number(x.ms) || 0)));
    const given = typeof x.given === "string" ? x.given.slice(0, 40) : null;
    answers.push({ i: k, given, ms });
  }
  const limited = s.questionLimit > 0 ? answers.slice(0, s.questionLimit) : answers;

  // The time used can't be more than the game's limit, nor more than really passed on the server.
  const budget = Math.min(limitMs, elapsed) + 1500;
  const custom = s.game.startsWith("c-") ? (gameConfig(arena, s.game)?.custom ?? null) : null;
  if (s.game.startsWith("c-") && !custom) return { ok: false, error: "This question set was removed." };
  const deck = createDeck({ game: s.game, difficulty: s.difficulty as Difficulty, seed: s.seed, custom });
  const scored: ScoredAnswer[] = [];
  const detail: { t: string; a: string; g: string | null; ok: boolean; ms: number; topic: string; skill: string; game: string; pts: number; ex: string }[] = [];
  let used = 0, run = 0, late = 0;
  for (const a of limited) {
    const q = deck.next();
    used += a.ms;
    if (used > budget) { late++; continue; } // answered after the time was up: not counted
    const skipped = a.given === null || a.ms < MIN_ANSWER_MS;
    const correct = !skipped && grade(q, a.given);
    const r = scoreAnswer(arena.scoring, correct, skipped, a.ms, q.complexity, run);
    run = r.run;
    scored.push({ ...a, correct, skipped, ...r });
    detail.push({ t: q.text, a: q.display, g: a.given, ok: correct, ms: a.ms, topic: q.topic, skill: q.skill, game: q.game, pts: r.points, ex: q.explain });
  }
  const t = totals(scored);

  // Personal best for this game and level.
  const prev = await db.arenaSession.aggregate({ where: { userId, game: s.game, difficulty: s.difficulty, finishedAt: { not: null } }, _max: { score: true } });
  const previousBest = prev._max.score;
  const personalBest = t.score > 0 && t.score > (previousBest ?? 0);

  // XP, capped per game and per day, and only for games actually played.
  const x = arena.xp;
  const answered = t.correct + t.wrong;
  let xp = 0;
  if (answered >= 3) {
    xp = x.complete + x.perCorrect * t.correct + (personalBest && previousBest !== null ? x.personalBest : 0);
    if (s.daily) xp += x.daily + (t.accuracy >= 85 ? x.dailyHighAccuracy : 0);
    xp = Math.min(xp, x.sessionCap);
    const rewardedToday = await db.arenaSession.count({ where: { userId, finishedAt: { gte: dayStart() }, xpEarned: { gt: 0 } } });
    if (rewardedToday >= x.dailySessions && !s.daily) xp = 0;
  }

  // Close the game exactly once, even if the browser sends it twice.
  const closed = await db.arenaSession.updateMany({
    where: { id, finishedAt: null },
    data: { finishedAt: new Date(), score: t.score, correct: t.correct, wrong: t.wrong, skipped: t.skipped, bestRun: t.bestRun, avgMs: t.avgMs, fastestMs: t.fastestMs, accuracy: t.accuracy, xpEarned: xp, personalBest, answers: detail },
  });
  if (closed.count === 0) return { ok: false, error: "This game was already submitted." };

  const xpNow = await arenaXp(userId); // includes this game
  const before = arenaLevel(xpNow - xp);
  const level = arenaLevel(xpNow);
  const badges: { name: string; emoji: string; description: string }[] = [];
  if (xp > 0) badges.push(...(await awardXp(userId, xp, `Brain Arena: ${gameName(arena, s.game)}`, 5)).badges);
  badges.push(...(await arenaBadges(userId, t, !!s.daily)));

  let dailyRank: number | null = null;
  if (s.daily) dailyRank = 1 + (await db.arenaSession.count({ where: { daily: s.daily, finishedAt: { not: null }, OR: [{ score: { gt: t.score } }, { score: t.score, accuracy: { gt: t.accuracy } }] } }));

  return { ok: true, ...t, xp, label: classify(t.accuracy), personalBest, previousBest, badges, level, levelUp: level.level > before.level, dailyRank, late };
}

export const gameName = (arena: ArenaSettings, game: string) => gameConfig(arena, game)?.title ?? gameTitle(game);

async function arenaBadges(userId: string, t: ReturnType<typeof totals>, daily: boolean) {
  await ensureArenaBadges();
  const answered = t.correct + t.wrong;
  const all = await db.arenaSession.aggregate({ where: { userId, finishedAt: { not: null } }, _sum: { correct: true }, _count: true });
  const codes: string[] = [];
  if (all._count >= 1) codes.push("ARENA_FIRST");
  if ((all._sum.correct ?? 0) >= 100) codes.push("ARENA_100");
  if (t.bestRun >= 10) codes.push("ARENA_RUN10");
  if (answered >= 10 && t.accuracy >= 95) codes.push("ARENA_95");
  if (t.correct >= 15 && t.avgMs > 0 && t.avgMs < 2500) codes.push("ARENA_SPEED");
  if (answered >= 10 && t.wrong === 0 && t.skipped === 0) codes.push("ARENA_PERFECT");
  if (daily && answered >= 10 && t.accuracy >= 90) codes.push("ARENA_DAILY");
  const out = [];
  for (const c of codes) {
    const b = await grantBadge(userId, c);
    if (b) out.push(b);
  }
  return out;
}

let badgesReady = false;
async function ensureArenaBadges() {
  if (badgesReady) return;
  for (const b of ARENA_BADGES) {
    await db.badge.upsert({ where: { code: b.code }, create: b, update: {} });
  }
  badgesReady = true;
}

export async function arenaXp(userId: string) {
  const a = await db.arenaSession.aggregate({ where: { userId, finishedAt: { not: null } }, _sum: { xpEarned: true } });
  return a._sum.xpEarned ?? 0;
}

// ---------- The student's dashboard ----------
export async function playerSummary(userId: string) {
  const [user, agg, perGame, recent, xp, today, badges] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { name: true, streak: true, bestStreak: true, classLevel: true } }),
    db.arenaSession.aggregate({ where: { userId, finishedAt: { not: null } }, _count: true, _max: { score: true }, _sum: { correct: true, wrong: true } }),
    db.arenaSession.groupBy({ by: ["game"], where: { userId, finishedAt: { not: null } }, _count: true, _max: { score: true } }),
    db.arenaSession.findMany({ where: { userId, finishedAt: { not: null } }, orderBy: { finishedAt: "desc" }, take: 6, select: { id: true, game: true, difficulty: true, score: true, accuracy: true, correct: true, finishedAt: true, daily: true, personalBest: true } }),
    arenaXp(userId),
    db.arenaSession.findFirst({ where: { userId, daily: dayKey() }, select: { id: true, score: true, accuracy: true, finishedAt: true } }),
    db.userBadge.findMany({ where: { userId, badge: { code: { in: ARENA_BADGES.map((b) => b.code) } } }, select: { badge: { select: { code: true } }, createdAt: true } }),
  ]);
  const answered = (agg._sum.correct ?? 0) + (agg._sum.wrong ?? 0);
  return {
    name: user?.name ?? "",
    streak: user?.streak ?? 0,
    games: agg._count,
    best: agg._max.score ?? 0,
    accuracy: answered ? Math.round(((agg._sum.correct ?? 0) / answered) * 1000) / 10 : 0,
    xp,
    level: arenaLevel(xp),
    perGame: Object.fromEntries(perGame.map((g) => [g.game, { plays: g._count, best: g._max.score ?? 0 }])) as Record<string, { plays: number; best: number }>,
    recent,
    today,
    badges: Object.fromEntries(badges.map((b) => [b.badge.code, b.createdAt])) as Record<string, Date>,
  };
}

// ---------- Personal analytics ----------
type Detail = { ok: boolean; ms: number; topic: string; game: string; g: string | null };
export async function playerAnalytics(userId: string) {
  const rows = await db.arenaSession.findMany({ where: { userId, finishedAt: { not: null } }, orderBy: { finishedAt: "asc" }, take: 500, select: { finishedAt: true, score: true, accuracy: true, avgMs: true, correct: true, wrong: true, skipped: true, fastestMs: true, answers: true, game: true } });
  // Per day: average accuracy, response time and best score.
  const byDay = new Map<string, { acc: number[]; ms: number[]; score: number }>();
  const cats = new Map<string, { right: number; total: number; ms: number[] }>();
  let fastest: number | null = null;
  for (const r of rows) {
    const k = dayKey(r.finishedAt!.getTime());
    const d = byDay.get(k) ?? { acc: [], ms: [], score: 0 };
    if (r.correct + r.wrong > 0) { d.acc.push(r.accuracy); d.ms.push(r.avgMs); }
    d.score = Math.max(d.score, r.score);
    byDay.set(k, d);
    if (r.fastestMs !== null) fastest = fastest === null ? r.fastestMs : Math.min(fastest, r.fastestMs);
    for (const a of (r.answers as Detail[] | null) ?? []) {
      if (a.g === null) continue;
      const key = a.game === "custom" ? "custom" : a.game;
      const c = cats.get(key) ?? { right: 0, total: 0, ms: [] };
      c.total++;
      if (a.ok) { c.right++; c.ms.push(a.ms); }
      cats.set(key, c);
    }
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const days = [...byDay.entries()].slice(-30).map(([day, d]) => ({ day, accuracy: Math.round(avg(d.acc) * 10) / 10, ms: Math.round(avg(d.ms)), score: d.score }));
  const categories = [...cats.entries()].map(([game, c]) => ({ game, accuracy: c.total ? Math.round((c.right / c.total) * 1000) / 10 : 0, answered: c.total, avgMs: Math.round(avg(c.ms)) })).sort((a, b) => b.answered - a.answered);
  const correct = rows.reduce((s, r) => s + r.correct, 0), wrong = rows.reduce((s, r) => s + r.wrong, 0);
  return { games: rows.length, answered: correct + wrong + rows.reduce((s, r) => s + r.skipped, 0), accuracy: correct + wrong ? Math.round((correct / (correct + wrong)) * 1000) / 10 : 0, avgMs: Math.round(avg(rows.filter((r) => r.correct + r.wrong > 0).map((r) => r.avgMs))), fastest, best: rows.reduce((m, r) => Math.max(m, r.score), 0), days, categories, recentWeek: weekChange(rows) };
}

// Average response time this week vs last week (only when both weeks have games).
function weekChange(rows: { finishedAt: Date | null; avgMs: number; correct: number; wrong: number }[]) {
  const now = Date.now(), week = 7 * 86_400_000;
  const pick = (from: number, to: number) => rows.filter((r) => r.finishedAt && r.finishedAt.getTime() >= from && r.finishedAt.getTime() < to && r.correct + r.wrong > 0).map((r) => r.avgMs);
  const a = pick(now - week, now + 1), b = pick(now - 2 * week, now - week);
  if (a.length < 2 || b.length < 2) return null;
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.round(((avg(b) - avg(a)) / avg(b)) * 100); // positive = faster
}

// Advice that the numbers actually support (and nothing when they don't).
export function recommendations(a: Awaited<ReturnType<typeof playerAnalytics>>, arena: ArenaSettings) {
  const tips: string[] = [];
  const solid = a.categories.filter((c) => c.answered >= 15 && c.game !== "custom");
  const name = (g: string) => gameName(arena, g);
  if (solid.length >= 2) {
    const best = [...solid].sort((x, y) => y.accuracy - x.accuracy)[0];
    const worst = [...solid].sort((x, y) => x.accuracy - y.accuracy)[0];
    if (best.accuracy - worst.accuracy >= 10) tips.push(`You're strongest at ${name(best.game)} (${best.accuracy}% right). ${name(worst.game)} is at ${worst.accuracy}%: try a round of it next.`);
    const slow = [...solid].sort((x, y) => y.avgMs - x.avgMs)[0];
    if (slow.avgMs > 0 && slow !== worst) tips.push(`Your slowest category is ${name(slow.game)} at ${(slow.avgMs / 1000).toFixed(1)} s per right answer.`);
  } else if (solid.length === 1 && solid[0].accuracy < 80) {
    tips.push(`Your accuracy in ${name(solid[0].game)} is ${solid[0].accuracy}%. Slow down a little: a wrong answer costs more than a skip.`);
  }
  if (a.recentWeek !== null && Math.abs(a.recentWeek) >= 5) tips.push(a.recentWeek > 0 ? `Your average response time improved by ${a.recentWeek}% this week.` : `You answered ${-a.recentWeek}% slower this week than last. A short warm-up round helps.`);
  if (!tips.length && a.games > 0 && a.games < 5) tips.push("Play a few more games and we'll show where you're strongest and what to practise.");
  return tips;
}

// ---------- Leaderboards ----------
export type Period = "day" | "week" | "month" | "all";
export type LbEntry = { rank: number; userId: string; name: string; avatarColor: string; score: number; xp: number; games: number; me: boolean };
const publicName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return `${first ?? "Student"}${rest.length ? ` ${rest[rest.length - 1][0]}.` : ""}`;
};
const since = (p: Period) => (p === "day" ? dayStart() : p === "week" ? new Date(Date.now() - 7 * 86_400_000) : p === "month" ? new Date(Date.now() - 30 * 86_400_000) : undefined);

export async function leaderboard(period: Period, classLevel: number | null, meId: string | null) {
  const where: Prisma.ArenaSessionWhereInput = { finishedAt: { not: null, ...(since(period) ? { gte: since(period) } : {}) }, user: { role: "STUDENT", isBlocked: false, ...(classLevel ? { classLevel } : {}) } };
  const grouped = await db.arenaSession.groupBy({ by: ["userId"], where, _sum: { score: true, xpEarned: true }, _count: true, orderBy: { _sum: { score: "desc" } }, take: 1000 });
  const users = await db.user.findMany({ where: { id: { in: grouped.map((g) => g.userId) } }, select: { id: true, name: true, avatarColor: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  const all: LbEntry[] = grouped.map((g, i) => ({ rank: i + 1, userId: g.userId, name: publicName(byId.get(g.userId)?.name ?? "Student"), avatarColor: byId.get(g.userId)?.avatarColor ?? "#64748B", score: g._sum.score ?? 0, xp: g._sum.xpEarned ?? 0, games: g._count, me: g.userId === meId }));
  const mine = all.findIndex((e) => e.me);
  return { top: all.slice(0, 50), around: mine >= 50 ? all.slice(mine - 2, mine + 3) : [], total: all.length, myRank: mine >= 0 ? mine + 1 : null };
}

export async function dailyBoard(meId: string | null, day = dayKey()) {
  const rows = await db.arenaSession.findMany({ where: { daily: day, finishedAt: { not: null }, user: { isBlocked: false } }, orderBy: [{ score: "desc" }, { accuracy: "desc" }, { avgMs: "asc" }], take: 100, select: { userId: true, score: true, accuracy: true, avgMs: true, user: { select: { name: true, avatarColor: true } } } });
  return rows.map((r, i) => ({ rank: i + 1, name: publicName(r.user.name), avatarColor: r.user.avatarColor, score: r.score, accuracy: r.accuracy, avgMs: r.avgMs, me: r.userId === meId }));
}

// ---------- Admin ----------
export async function adminStats(days = 30) {
  const from = new Date(Date.now() - days * 86_400_000);
  const where = { finishedAt: { not: null, gte: from } };
  const [agg, players, perGame, perDay, started] = await Promise.all([
    db.arenaSession.aggregate({ where, _count: true, _avg: { score: true, accuracy: true, avgMs: true }, _sum: { correct: true, wrong: true, skipped: true, xpEarned: true } }),
    db.arenaSession.groupBy({ by: ["userId"], where }).then((g) => g.length),
    db.arenaSession.groupBy({ by: ["game"], where, _count: true, _avg: { score: true, accuracy: true } }),
    db.$queryRaw<{ day: string; games: bigint; players: bigint }[]>`SELECT to_char(("finishedAt" + interval '330 minutes')::date, 'YYYY-MM-DD') AS day, count(*) AS games, count(DISTINCT "userId") AS players FROM "ArenaSession" WHERE "finishedAt" >= ${from} GROUP BY 1 ORDER BY 1`,
    db.arenaSession.count({ where: { startedAt: { gte: from } } }),
  ]);
  return {
    games: agg._count, started, players,
    avgScore: Math.round(agg._avg.score ?? 0), avgAccuracy: Math.round((agg._avg.accuracy ?? 0) * 10) / 10, avgMs: Math.round(agg._avg.avgMs ?? 0),
    answers: (agg._sum.correct ?? 0) + (agg._sum.wrong ?? 0) + (agg._sum.skipped ?? 0), xp: agg._sum.xpEarned ?? 0,
    perGame: perGame.map((g) => ({ game: g.game, games: g._count, avgScore: Math.round(g._avg.score ?? 0), avgAccuracy: Math.round((g._avg.accuracy ?? 0) * 10) / 10 })).sort((a, b) => b.games - a.games),
    perDay: perDay.map((d) => ({ day: d.day, games: Number(d.games), players: Number(d.players) })),
  };
}

export const ALL_GAME_IDS = GAME_IDS;
export const builtIn = isBuiltIn;
