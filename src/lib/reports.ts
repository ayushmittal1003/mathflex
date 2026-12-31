import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { funnelReport, parseFilters } from "./site-analytics";

// Aggregate business + student-performance report for the owner's daily/weekly reports
// (served by /api/reports). Numbers only: no emails, phone numbers or full names ever leave here.
// "Real students" leaves out staff, blocked accounts and the seeded demo students; "real sales"
// leaves out test-checkout (mock) orders.

const DAY = 86_400_000;
const n = (v: unknown) => Number(v ?? 0);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const change = (now: number, prev: number) => (prev ? Math.round(((now - prev) / prev) * 1000) / 10 : null);
const DEMO = "%@demo.mathflex.in";
const REAL_USER = Prisma.sql`u."role" = 'STUDENT' AND NOT u."isBlocked" AND u."email" NOT LIKE ${DEMO}`;
const realUser = { role: "STUDENT" as const, isBlocked: false, NOT: { email: { endsWith: "@demo.mathflex.in" } } };
const firstNameInitial = (name: string) => {
  const [first, last] = name.trim().split(/\s+/);
  return last ? `${first} ${last[0]}.` : first;
};

export const REPORT_DAYS = [1, 7, 30] as const;
export type ReportDays = (typeof REPORT_DAYS)[number];

export async function buildReport(days: ReportDays, now = Date.now()) {
  const until = new Date(now);
  const since = new Date(now - days * DAY);
  const prevSince = new Date(now - 2 * days * DAY);
  const realSale = (from: Date, to: Date) => ({ status: "PAID" as const, gateway: { not: "mock" }, paidAt: { gte: from, lt: to } });

  const [
    totalStudents, newStudents, prevNewStudents, activeStudents, prevActiveStudents,
    sales, prevSales, refunds, stuckPayments, items, coupons,
    attempts, prevAttempts, byChapter, weakTopics, partsDone, dropOff,
    boughtNotStarted, xp, streakLeaders,
    leadsByChannel, leadsByCampaign, staleLeads, renewalsDue, mentorship, chats, funnel,
  ] = await Promise.all([
    db.user.count({ where: realUser }),
    db.user.count({ where: { ...realUser, createdAt: { gte: since, lt: until } } }),
    db.user.count({ where: { ...realUser, createdAt: { gte: prevSince, lt: since } } }),
    db.user.count({ where: { ...realUser, lastActiveOn: { gte: since } } }),
    db.user.count({ where: { ...realUser, lastActiveOn: { gte: prevSince, lt: since } } }),
    db.order.aggregate({ where: realSale(since, until), _count: true, _sum: { total: true, discount: true } }),
    db.order.aggregate({ where: realSale(prevSince, since), _count: true, _sum: { total: true } }),
    db.order.count({ where: { status: "REFUNDED", gateway: { not: "mock" }, createdAt: { gte: since } } }),
    db.order.groupBy({ by: ["status"], where: { status: { in: ["PENDING", "FAILED"] }, gateway: { not: "mock" }, createdAt: { gte: since } }, _count: true }),
    db.$queryRaw<{ title: string; type: string; sold: bigint; revenue: bigint }[]>`
      SELECT i."title", i."itemType"::text AS type, COUNT(*) AS sold, SUM(i."price") AS revenue
      FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId"
      WHERE o."status" = 'PAID' AND o."gateway" <> 'mock' AND o."paidAt" >= ${since} AND o."paidAt" < ${until}
      GROUP BY 1, 2 ORDER BY revenue DESC LIMIT 10`,
    db.order.groupBy({ by: ["couponCode"], where: { ...realSale(since, until), couponCode: { not: null } }, _count: true, _sum: { discount: true, total: true } }),
    db.$queryRaw<{ total: bigint; correct: bigint; students: bigint; avg_ms: number | null }[]>`
      SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE a."isCorrect") AS correct, COUNT(DISTINCT a."userId") AS students, AVG(a."timeMs") AS avg_ms
      FROM "Attempt" a JOIN "User" u ON u."id" = a."userId"
      WHERE a."createdAt" >= ${since} AND a."createdAt" < ${until} AND ${REAL_USER}`,
    db.$queryRaw<{ total: bigint; correct: bigint }[]>`
      SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE a."isCorrect") AS correct
      FROM "Attempt" a JOIN "User" u ON u."id" = a."userId"
      WHERE a."createdAt" >= ${prevSince} AND a."createdAt" < ${since} AND ${REAL_USER}`,
    db.$queryRaw<{ chapter: string; total: bigint; correct: bigint; students: bigint }[]>`
      SELECT c."title" AS chapter, COUNT(*) AS total, COUNT(*) FILTER (WHERE a."isCorrect") AS correct, COUNT(DISTINCT a."userId") AS students
      FROM "Attempt" a JOIN "User" u ON u."id" = a."userId" JOIN "Question" q ON q."id" = a."questionId" JOIN "Chapter" c ON c."id" = q."chapterId"
      WHERE a."createdAt" >= ${since} AND a."createdAt" < ${until} AND ${REAL_USER}
      GROUP BY 1 ORDER BY total DESC`,
    db.$queryRaw<{ chapter: string; topic: string; total: bigint; correct: bigint }[]>`
      SELECT c."title" AS chapter, q."topic" AS topic, COUNT(*) AS total, COUNT(*) FILTER (WHERE a."isCorrect") AS correct
      FROM "Attempt" a JOIN "User" u ON u."id" = a."userId" JOIN "Question" q ON q."id" = a."questionId" JOIN "Chapter" c ON c."id" = q."chapterId"
      WHERE a."createdAt" >= ${since} AND a."createdAt" < ${until} AND ${REAL_USER} AND q."topic" IS NOT NULL AND q."topic" <> ''
      GROUP BY 1, 2 HAVING COUNT(*) >= 10
      ORDER BY COUNT(*) FILTER (WHERE a."isCorrect")::float / COUNT(*) ASC LIMIT 5`,
    db.$queryRaw<{ videos: bigint; practice: bigint; parts: bigint }[]>`
      SELECT COUNT(*) FILTER (WHERE p."videoDone") AS videos, COUNT(*) FILTER (WHERE p."practiceDone") AS practice, COUNT(*) FILTER (WHERE p."completedAt" >= ${since}) AS parts
      FROM "PartProgress" p JOIN "User" u ON u."id" = p."userId"
      WHERE p."updatedAt" >= ${since} AND p."updatedAt" < ${until} AND ${REAL_USER}`,
    // All-time: how many students reached each part, to find where a chapter loses them.
    db.$queryRaw<{ chapter: string; part: number; title: string; students: bigint }[]>`
      SELECT c."title" AS chapter, pt."order" AS part, pt."title" AS title, COUNT(DISTINCT p."userId") AS students
      FROM "PartProgress" p JOIN "User" u ON u."id" = p."userId" JOIN "Part" pt ON pt."id" = p."partId" JOIN "Chapter" c ON c."id" = pt."chapterId"
      WHERE ${REAL_USER}
      GROUP BY 1, 2, 3 ORDER BY 1, 2`,
    // Bought in the last 14 days but no progress on anything yet: a follow-up count, not a list.
    db.$queryRaw<{ students: bigint }[]>`
      SELECT COUNT(DISTINCT e."userId") AS students
      FROM "Entitlement" e JOIN "User" u ON u."id" = e."userId"
      WHERE e."source" = 'purchase' AND e."createdAt" >= ${new Date(now - 14 * DAY)} AND ${REAL_USER}
        AND NOT EXISTS (SELECT 1 FROM "PartProgress" p WHERE p."userId" = e."userId")`,
    db.$queryRaw<{ total: bigint }[]>`
      SELECT COALESCE(SUM(x."amount"), 0) AS total FROM "XpEvent" x JOIN "User" u ON u."id" = x."userId"
      WHERE x."createdAt" >= ${since} AND x."createdAt" < ${until} AND ${REAL_USER}`,
    db.user.findMany({ where: { ...realUser, streak: { gt: 0 } }, orderBy: [{ streak: "desc" }, { xp: "desc" }], take: 5, select: { name: true, streak: true, xp: true } }),
    db.lead.groupBy({ by: ["channel"], where: { createdAt: { gte: since, lt: until } }, _count: true }),
    db.lead.groupBy({ by: ["utmCampaign"], where: { createdAt: { gte: since, lt: until } }, _count: true, orderBy: { _count: { utmCampaign: "desc" } }, take: 8 }),
    db.lead.count({ where: { status: "NEW", createdAt: { lt: new Date(now - DAY) } } }),
    db.entitlement.count({ where: { source: "purchase", expiresAt: { gte: until, lt: new Date(now + 30 * DAY) }, user: realUser } }),
    db.mentorshipBooking.groupBy({ by: ["status"], _count: true }),
    db.chatLog.count({ where: { createdAt: { gte: since, lt: until } } }),
    funnelReport(parseFilters({ days: String(days) }, now)),
  ]);

  const revenue = n(sales._sum.total);
  const prevRevenue = n(prevSales._sum.total);
  const att = attempts[0];
  const prevAtt = prevAttempts[0];

  // Biggest part-to-part drop per chapter (only chapters at least 5 students started).
  const chapters = new Map<string, { part: number; title: string; students: number }[]>();
  for (const r of dropOff) chapters.set(r.chapter, [...(chapters.get(r.chapter) ?? []), { part: r.part, title: r.title, students: n(r.students) }]);
  const dropOffs = [...chapters.entries()]
    .map(([chapter, parts]) => {
      let worst = { from: 0, to: 0, lost: 0, lostPct: 0, atPart: "" };
      for (let i = 1; i < parts.length; i++) {
        const lost = parts[i - 1].students - parts[i].students;
        const lostPct = pct(lost, parts[i - 1].students) ?? 0;
        if (lostPct > worst.lostPct) worst = { from: parts[i - 1].part, to: parts[i].part, lost, lostPct, atPart: parts[i - 1].title };
      }
      return { chapter, started: parts[0]?.students ?? 0, finishedLastPart: parts.at(-1)?.students ?? 0, biggestDrop: worst.lost > 0 ? worst : null };
    })
    .filter((c) => c.started >= 5 && c.biggestDrop)
    .sort((a, b) => (b.biggestDrop!.lostPct - a.biggestDrop!.lostPct))
    .slice(0, 5);

  const step = (key: string) => funnel.shop.find((s) => s.key === key)?.visitors ?? 0;
  return {
    generatedAt: until.toISOString(),
    period: { days, since: since.toISOString(), until: until.toISOString(), comparedWith: { since: prevSince.toISOString(), until: since.toISOString() } },
    students: {
      total: totalStudents,
      newSignups: newStudents, newSignupsChangePct: change(newStudents, prevNewStudents),
      active: activeStudents, activeChangePct: change(activeStudents, prevActiveStudents),
      boughtLast14DaysNotStarted: n(boughtNotStarted[0]?.students),
      streakLeaders: streakLeaders.map((s) => ({ name: firstNameInitial(s.name), streak: s.streak, xp: s.xp })),
      xpEarned: n(xp[0]?.total),
    },
    sales: {
      paidOrders: sales._count, revenue, revenueChangePct: change(revenue, prevRevenue),
      averageOrder: sales._count ? Math.round(revenue / sales._count) : 0,
      discountsGiven: n(sales._sum.discount),
      refunds, pendingOrFailed: Object.fromEntries(stuckPayments.map((s) => [s.status, s._count])),
      topItems: items.map((i) => ({ title: i.title, type: i.type, sold: n(i.sold), revenue: n(i.revenue) })),
      coupons: coupons.map((c) => ({ code: c.couponCode, orders: c._count, discount: n(c._sum.discount), revenue: n(c._sum.total) })).sort((a, b) => b.orders - a.orders),
      renewalsDueNext30Days: renewalsDue,
    },
    learning: {
      questionsAttempted: n(att?.total), studentsPractising: n(att?.students),
      accuracyPct: pct(n(att?.correct), n(att?.total)), prevAccuracyPct: pct(n(prevAtt?.correct), n(prevAtt?.total)),
      avgSecondsPerQuestion: att?.avg_ms ? Math.round(att.avg_ms / 100) / 10 : null,
      videosFinished: n(partsDone[0]?.videos), practiceSetsFinished: n(partsDone[0]?.practice), partsCompleted: n(partsDone[0]?.parts),
      byChapter: byChapter.map((c) => ({ chapter: c.chapter, attempts: n(c.total), students: n(c.students), accuracyPct: pct(n(c.correct), n(c.total)) })),
      weakestTopics: weakTopics.map((t) => ({ chapter: t.chapter, topic: t.topic, attempts: n(t.total), accuracyPct: pct(n(t.correct), n(t.total)) })),
      biggestDropOffsAllTime: dropOffs,
    },
    leads: {
      new: leadsByChannel.reduce((s, l) => s + l._count, 0),
      byChannel: Object.fromEntries(leadsByChannel.map((l) => [l.channel, l._count])),
      byCampaign: leadsByCampaign.map((l) => ({ campaign: l.utmCampaign ?? "(none)", leads: l._count })),
      uncontactedOver24h: staleLeads,
    },
    website: {
      funnel: funnel.shop.map((s) => ({ step: s.label, visitors: s.visitors })),
      visitToPurchasePct: pct(step("purchase"), step("visit")),
      enquiryFunnel: funnel.lead.map((s) => ({ step: s.label, visitors: s.visitors })),
    },
    support: { chatbotQuestions: chats, mentorship: Object.fromEntries(mentorship.map((m) => [m.status, m._count])) },
  };
}
