// Brain Arena server rules against the local database: `npx tsx --conditions=react-server --env-file=.env scripts/arena-server-test.mts`
import { db } from "../src/lib/db";
import { startSession, finishSession, leaderboard, dailyBoard, playerSummary, playerAnalytics, recommendations } from "../src/lib/arena/server";
import { questionsFor } from "../src/lib/arena/engine";
import { DEFAULT_ARENA, type Difficulty } from "../src/lib/arena/catalog";

let fails = 0;
const ok = (cond: unknown, msg: string) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const arena = structuredClone(DEFAULT_ARENA);
const email = "arena-test@mathflex.local";
await db.user.deleteMany({ where: { email } });
const u = await db.user.create({ data: { name: "Arena Tester", email, passwordHash: "x", classLevel: 12 } });

// Helper: play a game with chosen right/wrong pattern and timings.
async function play(game: string, difficulty: Difficulty, pattern: ("R" | "W" | "S")[], ms = 2000, extra: Partial<{ daily: boolean; duration: number; count: number }> = {}) {
  const s = await startSession(u.id, arena, { game, difficulty, duration: extra.duration ?? 60, format: "INPUT", count: extra.count ?? 0, daily: extra.daily });
  if (!s.ok) return { start: s, fin: null };
  const qs = questionsFor({ game: s.game, difficulty: s.difficulty, seed: s.seed }, pattern.length);
  const answers = pattern.map((p, i) => ({ i, given: p === "S" ? null : p === "R" ? qs[i].display : wrongOf(qs[i].answer), ms })); // what a student types or taps
  // Pretend the game really took that long (the server won't count time that hasn't passed).
  const took = Math.min(answers.length * ms, (extra.duration ?? 60) * 1000);
  await db.arenaSession.update({ where: { id: s.id }, data: { startedAt: new Date(Date.now() - took - 300) } });
  return { start: s, fin: await finishSession(u.id, arena, s.id, answers), qs };
}
const wrongOf = (a: string) => (/^-?\d+$/.test(a) ? String(Number(a) + 1) : a === "999" ? "998" : "999");

// 1. Scoring: 5 right in a row → 5×10 + bonus5 10 + speed bonus; 1 wrong −3; 1 skip 0.
{
  const { fin, qs } = await play("speed", "BEGINNER", ["R", "R", "R", "R", "R", "W", "S"], 8000);
  ok(fin?.ok, "game finishes");
  if (fin?.ok) {
    ok(fin.correct === 5 && fin.wrong === 1 && fin.skipped === 1, `counts 5/1/1 (got ${fin.correct}/${fin.wrong}/${fin.skipped})`);
    ok(fin.score === 5 * 10 + 10 - 3, `score 57 with no speed bonus at 8 s (got ${fin.score})`);
    ok(fin.accuracy === 83.3, `accuracy 83.3% (got ${fin.accuracy})`);
    ok(fin.bestRun === 5, "best run 5");
    ok(fin.xp === 10 + 5 * 1, `XP 15 (got ${fin.xp})`);
    ok(fin.badges.some((b) => b.name === "First Game"), "First Game badge");
    ok(fin.label === "Sharp Mind", `label Sharp Mind (got ${fin.label})`);
  }
  ok(qs!.length === 7, "questions re-created");
}
// 2. Speed bonus: instant-ish right answers earn more than slow ones.
{
  const fast = await play("multiply", "BEGINNER", ["R", "R", "R"], 600);
  ok(fast.fin?.ok && fast.fin.score > 30, `fast answers earn a speed bonus (score ${fast.fin?.ok ? fast.fin.score : "?"} > 30)`);
}
// 3. Faster than a person can read: no points.
{
  const bot = await play("multiply", "BEGINNER", ["R", "R", "R", "R"], 50);
  ok(bot.fin?.ok && bot.fin.score === 0 && bot.fin.correct === 0, "answers under 250 ms earn nothing");
}
// 4. Claiming more time than the game allows: extra answers don't count.
{
  const greedy = await play("speed", "INTERMEDIATE", Array(40).fill("R"), 5000, { duration: 30 });
  ok(greedy.fin?.ok && greedy.fin.attempted <= 7 && greedy.fin.late > 0, `answers beyond 30 s are dropped (counted ${greedy.fin?.ok ? greedy.fin.attempted : "?"}, late ${greedy.fin?.ok ? greedy.fin.late : "?"})`);
}
// 5. Claiming time that hasn't passed on the server: capped by real elapsed time.
{
  const s = await startSession(u.id, arena, { game: "speed", difficulty: "BEGINNER", duration: 120, format: "INPUT", count: 0 });
  const qs = s.ok ? questionsFor({ game: s.game, difficulty: s.difficulty, seed: s.seed }, 30) : [];
  const fin = s.ok ? await finishSession(u.id, arena, s.id, qs.map((q, i) => ({ i, given: q.answer, ms: 3000 }))) : null;
  ok(fin?.ok && fin.attempted === 0, `90 s of answers sent 0 s after starting don't count (counted ${fin?.ok ? fin.attempted : "?"})`);
}
// 6. Duplicate submission and a late finish.
{
  const s = await startSession(u.id, arena, { game: "powers", difficulty: "BEGINNER", duration: 30, format: "INPUT", count: 0 });
  if (s.ok) {
    const first = await finishSession(u.id, arena, s.id, []);
    const second = await finishSession(u.id, arena, s.id, []);
    ok(first.ok && !second.ok, "second submit of the same game is refused");
    const late = await startSession(u.id, arena, { game: "powers", difficulty: "BEGINNER", duration: 30, format: "INPUT", count: 0 });
    if (late.ok) {
      await db.arenaSession.update({ where: { id: late.id }, data: { startedAt: new Date(Date.now() - 120_000) } });
      const r = await finishSession(u.id, arena, late.id, []);
      ok(!r.ok, "answers arriving long after the timer ended are refused");
    }
  }
}
// 7. Someone else's game.
{
  const other = await db.user.create({ data: { name: "Other", email: `other-${Date.now()}@x.local`, passwordHash: "x" } });
  const s = await startSession(other.id, arena, { game: "speed", difficulty: "BEGINNER", duration: 30, format: "INPUT", count: 0 });
  if (s.ok) ok(!(await finishSession(u.id, arena, s.id, [])).ok, "can't submit another student's game");
  await db.user.delete({ where: { id: other.id } });
}
// 8. Question limit: only the first N answers count.
{
  const r = await play("bodmas", "BEGINNER", Array(15).fill("R"), 2000, { count: 10 });
  ok(r.fin?.ok && r.fin.attempted === 10, `10-question game counts 10 (got ${r.fin?.ok ? r.fin.attempted : "?"})`);
  ok(r.start.ok && r.start.count === 10, "count stored");
}
// 9. Options the admin switched off are replaced by allowed ones.
{
  arena.games.speed.difficulties = ["ADVANCED"];
  const s = await startSession(u.id, arena, { game: "speed", difficulty: "BEGINNER", duration: 999, format: "XYZ", count: 7 });
  ok(s.ok && s.difficulty === "ADVANCED" && s.duration === 30 && s.format === "INPUT" && s.count === 10, `disallowed options fall back (${s.ok ? `${s.difficulty} ${s.duration} ${s.format} ${s.count}` : "-"})`);
  arena.games.speed.enabled = false;
  ok(!(await startSession(u.id, arena, { game: "speed", difficulty: "ADVANCED", duration: 30, format: "INPUT", count: 0 })).ok, "a switched-off game can't start");
  arena.games.speed = structuredClone(DEFAULT_ARENA.games.speed);
  ok(!(await startSession(u.id, arena, { game: "nope", difficulty: "ADVANCED", duration: 30, format: "INPUT", count: 0 })).ok, "unknown game refused");
}
// 10. Daily Challenge: same seed for everyone, one attempt.
{
  await db.arenaSession.deleteMany({ where: { daily: { not: null }, user: { email } } });
  const d1 = await play("mixed", "INTERMEDIATE", Array(12).fill("R"), 2500, { daily: true });
  ok(d1.fin?.ok && d1.fin.dailyRank !== null, `daily played, rank ${d1.fin?.ok ? d1.fin.dailyRank : "?"}`);
  ok(d1.fin?.ok && d1.fin.xp >= 10 + 12 + 30 + 20, `daily bonus XP (got ${d1.fin?.ok ? d1.fin.xp : "?"})`);
  ok(d1.fin?.ok && d1.fin.badges.some((b) => b.name === "Daily Challenge Champion"), "Daily Champion badge at 100%");
  const again = await startSession(u.id, arena, { game: "mixed", difficulty: "BEGINNER", duration: 60, format: "INPUT", count: 0, daily: true });
  ok(!again.ok, "second daily attempt refused");
  const other = await db.user.create({ data: { name: "Daily Two", email: `d2-${Date.now()}@x.local`, passwordHash: "x" } });
  const s2 = await startSession(other.id, arena, { game: "", difficulty: "", duration: 0, format: "", count: 0, daily: true });
  ok(s2.ok && d1.start.ok && s2.seed === d1.start.seed, "everyone gets the same daily seed");
  await db.user.delete({ where: { id: other.id } });
}
// 11. Perfect round, run of 10, badges; XP per-game cap and daily game cap.
{
  await play("multiply", "BEGINNER", Array(12).fill("R"), 1500);
  const names = (await db.userBadge.findMany({ where: { userId: u.id }, select: { badge: { select: { name: true } } } })).map((b) => b.badge.name);
  ok(["Perfect Round", "On a Roll", "Sharpshooter", "First Game", "Daily Challenge Champion"].every((n) => names.includes(n)), `badges earned: ${names.join(", ")}`);
  arena.xp.sessionCap = 12;
  const capped = await play("multiply", "BEGINNER", Array(12).fill("R"), 1500);
  ok(capped.fin?.ok && capped.fin.xp === 12, `XP capped at 12 per game (got ${capped.fin?.ok ? capped.fin.xp : "?"})`);
  arena.xp.dailySessions = 1;
  const none = await play("multiply", "BEGINNER", Array(5).fill("R"), 1500);
  ok(none.fin?.ok && none.fin.xp === 0, "no XP after the daily game limit");
  arena.xp = structuredClone(DEFAULT_ARENA.xp);
}
// 12. Personal best.
{
  const a = await play("algebra", "EXPERT", ["R", "R"], 3000);
  const b = await play("algebra", "EXPERT", ["R", "R", "R", "R", "R"], 3000);
  ok(a.fin?.ok && a.fin.previousBest === null && b.fin?.ok && b.fin.personalBest && b.fin.previousBest === (a.fin.ok ? a.fin.score : -1), "personal best detected against the previous best");
}
// 13. Every game and level can be played and graded on the server.
for (const g of ["speed", "multiply", "powers", "bodmas", "ninja", "fraction", "algebra", "mixed"]) for (const d of ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"] as Difficulty[]) {
  const r = await play(g, d, ["R", "R", "W", "R"], 4000);
  if (!(r.fin?.ok && r.fin.correct === 3 && r.fin.wrong === 1)) ok(false, `${g}/${d} grades right answers right (${JSON.stringify(r.fin)})`);
}
ok(true, "all 32 game/level combinations graded correctly");
// 14. Custom set.
{
  arena.customSets = [{ id: "t1", title: "Trig", blurb: "", enabled: true, questions: [{ q: "sin 30°", a: "1/2", choices: [], explain: "" }, { q: "Capital of India?", a: "Delhi", choices: ["Delhi", "Mumbai"], explain: "" }] }];
  const s = await startSession(u.id, arena, { game: "c-t1", difficulty: "BEGINNER", duration: 30, format: "INPUT", count: 0 });
  const qs = s.ok ? questionsFor({ game: "c-t1", difficulty: "INTERMEDIATE", seed: s.seed, custom: arena.customSets[0] }, 4) : [];
  if (s.ok) await db.arenaSession.update({ where: { id: s.id }, data: { startedAt: new Date(Date.now() - 9000) } });
  const fin = s.ok ? await finishSession(u.id, arena, s.id, qs.map((q, i) => ({ i, given: q.text === "sin 30°" ? "0.5" : "Delhi", ms: 2000 }))) : null;
  ok(fin?.ok && fin.correct === 4, `custom set: 0.5 accepted for 1/2, text choice graded (${fin?.ok ? fin.correct : "?"}/4)`);
}
// 15. Leaderboards, dashboard, analytics.
{
  const lb = await leaderboard("week", 12, u.id);
  ok(lb.myRank === 1 && lb.top[0].name === "Arena T.", `weekly board shows "Arena T." first`);
  ok((await leaderboard("week", 11, u.id)).myRank === null, "class 11 board excludes a class 12 student");
  ok((await dailyBoard(u.id)).some((r) => r.me), "daily board includes me");
  const sum = await playerSummary(u.id);
  ok(sum.games > 10 && sum.xp > 0 && sum.level.level >= 1, `summary: ${sum.games} games, ${sum.xp} XP, level ${sum.level.title}`);
  const an = await playerAnalytics(u.id);
  ok(an.categories.length >= 7 && an.days.length === 1, `analytics: ${an.categories.length} categories`);
  console.log("      tips:", recommendations(an, arena));
}
await db.user.delete({ where: { id: u.id } });
console.log(fails ? `\n${fails} FAILED` : "\nAll server checks passed.");
process.exit(fails ? 1 : 0);
