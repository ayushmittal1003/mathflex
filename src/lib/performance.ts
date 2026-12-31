import "server-only";
import { db } from "./db";
import { grade, type Marking } from "./grading";
import { QUESTION_SELECT } from "./qbank";

// Everything behind /performance, built only from data we already store (attempts, part progress,
// the XP ledger and Brain Arena sessions). Accuracy uses each question's FIRST real attempt, like
// the practice dashboard, so retrying can't inflate it. Days and hours are counted in IST.

const DAY = 86_400_000;
const IST = 330 * 60_000;
export const istDay = (t: number | Date) => new Date((typeof t === "number" ? t : t.getTime()) + IST).toISOString().slice(0, 10);
const istHour = (d: Date) => new Date(d.getTime() + IST).getUTCHours();
const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", ...o });

// Start of the current week (Monday 00:00 IST) as a UTC timestamp.
export function weekStart(now = Date.now()) {
  const ist = new Date(now + IST);
  const dow = (ist.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - dow) - IST;
}

export type Tier = { key: "NEW" | "STARTER" | "BRONZE" | "SILVER" | "GOLD" | "DIAMOND"; label: string };
export function tierOf(mastery: number, touched: boolean): Tier {
  if (!touched) return { key: "NEW", label: "Not started" };
  if (mastery >= 90) return { key: "DIAMOND", label: "Diamond" };
  if (mastery >= 75) return { key: "GOLD", label: "Gold" };
  if (mastery >= 50) return { key: "SILVER", label: "Silver" };
  if (mastery >= 25) return { key: "BRONZE", label: "Bronze" };
  return { key: "STARTER", label: "Starter" };
}

// How sure we are about a chapter's accuracy: full confidence from 10 first attempts.
const confidence = (attempted: number) => Math.min(1, attempted / 10);

const TIME_BUCKETS = [
  { label: "< 30s", max: 30_000 },
  { label: "30s–1m", max: 60_000 },
  { label: "1–2m", max: 120_000 },
  { label: "2–3m", max: 180_000 },
  { label: "3–5m", max: 300_000 },
  { label: "5m +", max: Infinity },
];
const HOUR_BANDS = [
  { key: "morning", label: "Morning", hint: "5 am – 12 pm", test: (h: number) => h >= 5 && h < 12 },
  { key: "afternoon", label: "Afternoon", hint: "12 – 5 pm", test: (h: number) => h >= 12 && h < 17 },
  { key: "evening", label: "Evening", hint: "5 – 9 pm", test: (h: number) => h >= 17 && h < 21 },
  { key: "night", label: "Night", hint: "9 pm – 5 am", test: (h: number) => h >= 21 || h < 5 },
];

export async function performanceData(userId: string, owned: Set<string>, m: Marking) {
  const now = Date.now();
  const heatFrom = weekStart(now) - 25 * 7 * DAY; // 26 full weeks, Monday-aligned
  const [attempts, chapters, progress, xpEvents] = await Promise.all([
    db.attempt.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: {
        questionId: true, selected: true, selectedMany: true, numericValue: true, isCorrect: true, timeMs: true, createdAt: true,
        question: { select: { ...QUESTION_SELECT, year: true, exam: true } },
      },
    }),
    db.chapter.findMany({
      where: { OR: [{ isPublished: true }, { id: { in: [...owned] } }] },
      orderBy: [{ classLevel: "asc" }, { sortOrder: "asc" }],
      select: {
        id: true, slug: true, title: true, classLevel: true, jeeWeightage: true, symbol: true, coverFrom: true, coverTo: true,
        parts: { select: { id: true, order: true, title: true, durationSec: true }, orderBy: { order: "asc" } },
        _count: { select: { questions: { where: { isPublished: true } } } },
      },
    }),
    db.partProgress.findMany({ where: { userId }, select: { partId: true, watchedSec: true, videoDone: true, practiceDone: true, updatedAt: true, part: { select: { chapterId: true } } } }),
    db.xpEvent.findMany({ where: { userId, createdAt: { gte: new Date(heatFrom) } }, select: { amount: true, createdAt: true } }),
  ]);

  // Question counts per PYQ year in the chapters this student can open (for coverage by year).
  const pyqTotals = await db.question.groupBy({
    by: ["year"],
    where: { isPublished: true, type: "PYQ", chapterId: { in: [...owned] }, year: { not: null } },
    _count: { _all: true },
  });

  const real = attempts.filter((a) => !(a.selected === null && !a.selectedMany.length && a.numericValue === null));

  // ---- First real attempt per question ---------------------------------------------------------
  const first = new Map<string, (typeof real)[number] & { marks: number }>();
  for (const a of real) if (!first.has(a.questionId)) first.set(a.questionId, { ...a, marks: grade(a.question, a, m).marks });
  const firsts = [...first.values()];

  type Tally = { attempted: number; correct: number; marks: number; maxMarks: number; timeMs: number };
  const tally = (): Tally => ({ attempted: 0, correct: 0, marks: 0, maxMarks: 0, timeMs: 0 });
  const add = (t: Tally, a: (typeof firsts)[number]) => {
    t.attempted++;
    if (a.isCorrect) t.correct++;
    t.marks += a.marks;
    t.maxMarks += m.correct;
    t.timeMs += Math.min(a.timeMs, 600_000);
  };
  const byChapter = new Map<string, Tally>();
  for (const a of firsts) {
    const t = byChapter.get(a.question.chapterId) ?? tally();
    byChapter.set(a.question.chapterId, t);
    add(t, a);
  }

  // ---- Chapter mastery + JEE readiness -----------------------------------------------------------
  const prog = new Map(progress.map((p) => [p.partId, p]));
  const mastery = chapters
    .filter((c) => owned.has(c.id) || byChapter.has(c.id))
    .map((c) => {
      const t = byChapter.get(c.id) ?? tally();
      const total = Math.max(c._count.questions, t.attempted);
      const acc = t.attempted ? t.correct / t.attempted : 0;
      const coverage = total ? t.attempted / total : 0;
      const partsDone = c.parts.filter((p) => prog.get(p.id)?.videoDone).length;
      const video = c.parts.length ? partsDone / c.parts.length : 0;
      // 50% accuracy (scaled by how many questions back it), 25% questions tried, 25% video watched.
      const score = Math.round(100 * (0.5 * acc * confidence(t.attempted) + 0.25 * coverage + 0.25 * video));
      const touched = t.attempted > 0 || c.parts.some((p) => (prog.get(p.id)?.watchedSec ?? 0) > 0);
      const next = c.parts.find((p) => !(prog.get(p.id)?.videoDone && prog.get(p.id)?.practiceDone));
      return {
        id: c.id, slug: c.slug, title: c.title, classLevel: c.classLevel, weightage: c.jeeWeightage, symbol: c.symbol, coverFrom: c.coverFrom, coverTo: c.coverTo,
        owned: owned.has(c.id), attempted: t.attempted, total, accuracy: Math.round(acc * 100), coverage: Math.round(coverage * 100),
        video: Math.round(video * 100), partsDone, parts: c.parts.length, avgMs: t.attempted ? t.timeMs / t.attempted : 0,
        marks: t.marks, maxMarks: t.maxMarks, mastery: score, tier: tierOf(score, touched), next,
      };
    })
    .sort((a, b) => b.mastery - a.mastery || b.weightage - a.weightage);

  // Readiness = mastery weighted by each chapter's share of the JEE maths paper (every published
  // chapter counts, so untouched chapters pull it down). The projected score uses first-attempt
  // marks per chapter, damped when there are few attempts. Both are estimates, labelled as such.
  const weighted = chapters.filter((c) => c.jeeWeightage > 0);
  const wSum = weighted.reduce((s, c) => s + c.jeeWeightage, 0) || 1;
  const mById = new Map(mastery.map((x) => [x.id, x]));
  const readiness = Math.round(weighted.reduce((s, c) => s + c.jeeWeightage * (mById.get(c.id)?.mastery ?? 0), 0) / wSum);
  const projected = Math.round(
    weighted.reduce((s, c) => {
      const t = byChapter.get(c.id);
      if (!t?.maxMarks) return s;
      return s + (c.jeeWeightage / wSum) * 100 * Math.max(0, t.marks / t.maxMarks) * confidence(t.attempted);
    }, 0),
  );
  const syllabusTouched = Math.round((100 * weighted.filter((c) => (mById.get(c.id)?.tier.key ?? "NEW") !== "NEW").reduce((s, c) => s + c.jeeWeightage, 0)) / wSum);
  // Highest-value gaps: big JEE chapters with low mastery.
  const gaps = mastery
    .filter((c) => c.weightage > 0 && c.mastery < 75)
    .map((c) => ({ ...c, upside: c.weightage * (100 - c.mastery) }))
    .sort((a, b) => b.upside - a.upside)
    .slice(0, 3);

  // ---- Activity heatmap (26 weeks) --------------------------------------------------------------
  const xpDay = new Map<string, number>();
  for (const e of xpEvents) xpDay.set(istDay(e.createdAt), (xpDay.get(istDay(e.createdAt)) ?? 0) + e.amount);
  const qDay = new Map<string, { q: number; c: number }>();
  for (const a of real) {
    const k = istDay(a.createdAt);
    const d = qDay.get(k) ?? { q: 0, c: 0 };
    d.q++;
    if (a.isCorrect) d.c++;
    qDay.set(k, d);
  }
  const today = istDay(now);
  const heatmap = Array.from({ length: 26 * 7 }, (_, i) => {
    const t = heatFrom + i * DAY + DAY / 2;
    const key = istDay(t);
    return { key, label: fmt(t, { weekday: "short", day: "numeric", month: "short" }), month: fmt(t, { month: "short" }), xp: xpDay.get(key) ?? 0, questions: qDay.get(key)?.q ?? 0, future: key > today };
  });
  const activeDays = heatmap.filter((d) => d.xp > 0 || d.questions > 0).length;

  // ---- Weekly trends (12 weeks): questions, accuracy, average time ------------------------------
  const ws = weekStart(now);
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const from = ws - (11 - i) * 7 * DAY;
    return { from, to: from + 7 * DAY, label: fmt(from + DAY / 2, { day: "numeric", month: "short" }), questions: 0, correct: 0, timeMs: 0 };
  });
  for (const a of real) {
    const t = a.createdAt.getTime();
    const w = weeks.find((x) => t >= x.from && t < x.to);
    if (!w) continue;
    w.questions++;
    if (a.isCorrect) w.correct++;
    w.timeMs += Math.min(a.timeMs, 600_000);
  }
  const trend = weeks.map((w) => ({
    label: w.label,
    questions: w.questions,
    accuracy: w.questions ? Math.round((w.correct / w.questions) * 100) : null,
    avgSec: w.questions ? Math.round(w.timeMs / w.questions / 1000) : null,
  }));

  // ---- Time per question: correct vs wrong, and time spent on wrong answers ---------------------
  const buckets = TIME_BUCKETS.map((b) => ({ label: b.label, correct: 0, wrong: 0 }));
  let wrongMs = 0, totalMs = 0;
  for (const a of firsts) {
    const ms = Math.min(a.timeMs, 600_000);
    if (ms <= 0) continue;
    const b = buckets[TIME_BUCKETS.findIndex((x) => ms < x.max)];
    if (a.isCorrect) b.correct++; else b.wrong++;
    totalMs += ms;
    if (!a.isCorrect) wrongMs += ms;
  }
  const slowWrong = firsts.filter((a) => !a.isCorrect && a.timeMs >= 180_000).length;
  const fastWrong = firsts.filter((a) => !a.isCorrect && a.timeMs > 0 && a.timeMs < 30_000).length;

  // ---- Speed vs accuracy per chapter (3+ first attempts) ---------------------------------------
  const scatter = mastery
    .filter((c) => c.attempted >= 3)
    .map((c) => ({ id: c.id, label: c.title, x: Math.round(c.avgMs / 1000), y: c.accuracy, n: c.attempted }));

  // ---- Study habits: accuracy by time of day and by weekday --------------------------------------
  const bands = HOUR_BANDS.map((b) => ({ key: b.key, label: b.label, hint: b.hint, questions: 0, correct: 0 }));
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => ({ label, questions: 0, correct: 0 }));
  for (const a of real) {
    const band = bands[HOUR_BANDS.findIndex((b) => b.test(istHour(a.createdAt)))];
    band.questions++;
    if (a.isCorrect) band.correct++;
    const wd = weekday[(new Date(a.createdAt.getTime() + IST).getUTCDay() + 6) % 7];
    wd.questions++;
    if (a.isCorrect) wd.correct++;
  }
  const bestBand = bands.filter((b) => b.questions >= 10).sort((a, b) => b.correct / b.questions - a.correct / a.questions)[0] ?? null;

  // ---- PYQs by year -----------------------------------------------------------------------------
  const pyq = new Map<number, { year: number; total: number; attempted: number; correct: number }>();
  for (const r of pyqTotals) if (r.year) pyq.set(r.year, { year: r.year, total: r._count._all, attempted: 0, correct: 0 });
  for (const a of firsts) {
    if (a.question.type !== "PYQ" || !a.question.year) continue;
    const y = pyq.get(a.question.year) ?? { year: a.question.year, total: 0, attempted: 0, correct: 0 };
    y.attempted++;
    if (a.isCorrect) y.correct++;
    y.total = Math.max(y.total, y.attempted);
    pyq.set(a.question.year, y);
  }
  const pyqYears = [...pyq.values()].sort((a, b) => a.year - b.year);

  // ---- Personal records -------------------------------------------------------------------------
  let run = 0, bestRun = 0;
  for (const a of real) { run = a.isCorrect ? run + 1 : 0; bestRun = Math.max(bestRun, run); }
  const bestDay = [...qDay.entries()].sort((a, b) => b[1].q - a[1].q)[0];
  const watchedSec = progress.reduce((s, p) => s + p.watchedSec, 0);
  const records = {
    bestRun,
    bestDay: bestDay ? { questions: bestDay[1].q, label: fmt(new Date(`${bestDay[0]}T12:00:00+05:30`).getTime(), { day: "numeric", month: "short", year: "numeric" }) } : null,
    watchedSec,
    partsDone: progress.filter((p) => p.videoDone).length,
    solved: firsts.filter((a) => a.isCorrect).length,
    pyqSolved: firsts.filter((a) => a.isCorrect && a.question.type === "PYQ").length,
  };

  // ---- Topic weak spot for "Today's plan" -------------------------------------------------------
  const topics = new Map<string, { chapterId: string; topic: string; attempted: number; correct: number }>();
  for (const a of firsts) {
    if (!a.question.topic) continue;
    const k = `${a.question.chapterId}::${a.question.topic.toLowerCase()}`;
    const t = topics.get(k) ?? { chapterId: a.question.chapterId, topic: a.question.topic, attempted: 0, correct: 0 };
    t.attempted++;
    if (a.isCorrect) t.correct++;
    topics.set(k, t);
  }
  const weakTopic = [...topics.values()].filter((t) => t.attempted >= 3 && t.correct / t.attempted < 0.6).sort((a, b) => a.correct / a.attempted - b.correct / b.attempted)[0] ?? null;

  // Latest attempt per question is wrong = still a mistake to fix.
  const latest = new Map<string, (typeof real)[number]>();
  for (const a of real) latest.set(a.questionId, a);
  const openMistakes = new Map<string, number>();
  for (const a of latest.values()) if (!a.isCorrect) openMistakes.set(a.question.chapterId, (openMistakes.get(a.question.chapterId) ?? 0) + 1);

  const overall = firsts.reduce((t, a) => (add(t, a), t), tally());
  const lastTouched = [...progress].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0]?.part.chapterId ?? null;

  return {
    overall, mastery, readiness, projected, syllabusTouched, gaps,
    heatmap, activeDays, trend, buckets, wrongShare: totalMs ? Math.round((wrongMs / totalMs) * 100) : 0, slowWrong, fastWrong,
    scatter, bands, bestBand, weekday, pyqYears, records, weakTopic, openMistakes, lastTouched,
    todayQuestions: qDay.get(today)?.q ?? 0,
  };
}

export type PerformanceData = Awaited<ReturnType<typeof performanceData>>;
