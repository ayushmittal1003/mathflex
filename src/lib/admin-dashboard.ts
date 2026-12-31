import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

// Numbers for the admin Dashboard: key figures with a previous-period comparison and a per-day
// series, the learner funnel, payment health by gateway, what needs attention and latest activity.
// Days are IST. Test orders (gateway "mock") are left out of every money and payment figure.

const DAY = 86_400_000;
const IST = Prisma.sql`interval '330 minutes'`;
const n = (v: unknown) => Number(v ?? 0);

export const RANGES = ["7", "30", "90"] as const;
export type Range = { days: number; since: Date; until: Date; prevSince: Date; labels: string[]; prevLabels: string[] };

const istDay = (t: number) => new Date(t + 330 * 60_000).toISOString().slice(0, 10);

// The window ends now and covers whole IST days: "30" is today plus the 29 days before it.
export function parseRange(days: string | undefined, now: number): Range {
  const d = RANGES.includes(days as (typeof RANGES)[number]) ? Number(days) : 30;
  const todayStart = new Date(`${istDay(now)}T00:00:00+05:30`).getTime();
  const since = new Date(todayStart - (d - 1) * DAY);
  const prevSince = new Date(since.getTime() - d * DAY);
  const labels = Array.from({ length: d }, (_, i) => istDay(since.getTime() + i * DAY));
  const prevLabels = Array.from({ length: d }, (_, i) => istDay(prevSince.getTime() + i * DAY));
  return { days: d, since, until: new Date(now), prevSince, labels, prevLabels };
}

type Row = { d: string; v: unknown };
const byDay = (rows: Row[], labels: string[]) => {
  const m = new Map(rows.map((r) => [r.d, n(r.v)]));
  return labels.map((l) => m.get(l) ?? 0);
};

// One per-day series over the current and previous windows together (one query each).
async function series(sql: (from: Date, to: Date) => Promise<Row[]>, r: Range) {
  const rows = await sql(r.prevSince, r.until);
  return { cur: byDay(rows, r.labels), prev: byDay(rows, r.prevLabels) };
}

export type Metric = { key: string; label: string; cur: number[]; prev: number[]; total: number; prevTotal: number; money?: boolean; note?: string; rate?: boolean };

export async function keyNumbers(r: Range, money: boolean) {
  const day = (col: Prisma.Sql) => Prisma.sql`to_char(date_trunc('day', ${col} + ${IST}), 'YYYY-MM-DD')`;
  const [rev, orders, signups, answers, active, arena, payOk, payAll, activeNow, activePrev, mauNow, mauPrev] = await Promise.all([
    money ? series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"paidAt"`)} AS d, SUM("total") AS v FROM "Order" WHERE "status" = 'PAID' AND "gateway" <> 'mock' AND "paidAt" >= ${a} AND "paidAt" <= ${b} GROUP BY 1`, r) : null,
    series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"paidAt"`)} AS d, COUNT(*) AS v FROM "Order" WHERE "status" = 'PAID' AND "gateway" <> 'mock' AND "paidAt" >= ${a} AND "paidAt" <= ${b} GROUP BY 1`, r),
    series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"createdAt"`)} AS d, COUNT(*) AS v FROM "User" WHERE "role" = 'STUDENT' AND "createdAt" >= ${a} AND "createdAt" <= ${b} GROUP BY 1`, r),
    series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"createdAt"`)} AS d, COUNT(*) AS v FROM "Attempt" WHERE "createdAt" >= ${a} AND "createdAt" <= ${b} GROUP BY 1`, r),
    series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"at"`)} AS d, COUNT(DISTINCT "userId") AS v FROM "AnalyticsEvent" WHERE "userId" IS NOT NULL AND "at" >= ${a} AND "at" <= ${b} GROUP BY 1`, r),
    series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"finishedAt"`)} AS d, COUNT(*) AS v FROM "ArenaSession" WHERE "finishedAt" >= ${a} AND "finishedAt" <= ${b} GROUP BY 1`, r),
    // Payment success: of the orders that reached an outcome (paid, failed, or still pending after an
    // hour), the share that were paid. Orders created in the last hour are still in progress.
    series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"createdAt"`)} AS d, COUNT(*) AS v FROM "Order" WHERE "gateway" <> 'mock' AND "status" = 'PAID' AND "createdAt" >= ${a} AND "createdAt" <= ${b} GROUP BY 1`, r),
    series((a, b) => db.$queryRaw<Row[]>`SELECT ${day(Prisma.sql`"createdAt"`)} AS d, COUNT(*) AS v FROM "Order" WHERE "gateway" <> 'mock' AND "status" <> 'REFUNDED' AND "createdAt" >= ${a} AND "createdAt" <= ${new Date(Math.min(b.getTime(), Date.now() - 3_600_000))} GROUP BY 1`, r),
    db.$queryRaw<{ v: bigint }[]>`SELECT COUNT(DISTINCT "userId") AS v FROM "AnalyticsEvent" WHERE "userId" IS NOT NULL AND "at" >= ${new Date(`${istDay(r.until.getTime())}T00:00:00+05:30`)}`,
    db.$queryRaw<{ v: bigint }[]>`SELECT COUNT(DISTINCT "userId") AS v FROM "AnalyticsEvent" WHERE "userId" IS NOT NULL AND "at" >= ${new Date(`${istDay(r.until.getTime() - DAY)}T00:00:00+05:30`)} AND "at" < ${new Date(`${istDay(r.until.getTime())}T00:00:00+05:30`)}`,
    db.$queryRaw<{ v: bigint }[]>`SELECT COUNT(DISTINCT "userId") AS v FROM "AnalyticsEvent" WHERE "userId" IS NOT NULL AND "at" >= ${r.since} AND "at" <= ${r.until}`,
    db.$queryRaw<{ v: bigint }[]>`SELECT COUNT(DISTINCT "userId") AS v FROM "AnalyticsEvent" WHERE "userId" IS NOT NULL AND "at" >= ${r.prevSince} AND "at" < ${r.since}`,
  ]);
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  const m = (key: string, label: string, s: { cur: number[]; prev: number[] }, extra: Partial<Metric> = {}): Metric => ({ key, label, cur: s.cur, prev: s.prev, total: sum(s.cur), prevTotal: sum(s.prev), ...extra });
  const rate = (ok: number[], all: number[]) => ok.map((v, i) => (all[i] ? Math.round((v / all[i]) * 1000) / 10 : 0));
  const pct = (ok: number[], all: number[]) => (sum(all) ? Math.round((sum(ok) / sum(all)) * 1000) / 10 : 0);

  const list: Metric[] = [];
  if (rev) list.push(m("revenue", "Net revenue", rev, { money: true }));
  list.push(m("orders", "Paid orders", orders));
  list.push({ key: "payment", label: "Payment success", cur: rate(payOk.cur, payAll.cur), prev: rate(payOk.prev, payAll.prev), total: pct(payOk.cur, payAll.cur), prevTotal: pct(payOk.prev, payAll.prev), rate: true });
  list.push(m("signups", "New signups", signups));
  list.push({ key: "dau", label: "Daily active learners", cur: active.cur, prev: active.prev, total: n(activeNow[0]?.v), prevTotal: n(activePrev[0]?.v), note: "Today so far · vs yesterday" });
  list.push({ key: "mau", label: `Active learners · ${r.days} days`, cur: active.cur, prev: active.prev, total: n(mauNow[0]?.v), prevTotal: n(mauPrev[0]?.v), note: "Logged in and used the site" });
  list.push(m("answers", "Questions answered", answers));
  list.push(m("arena", "Brain Arena games", arena));
  return list;
}

// Learners who signed up in the window and how far they got.
export async function learnerFunnel(r: Range) {
  const W = Prisma.sql`u."role" = 'STUDENT' AND u."createdAt" >= ${r.since} AND u."createdAt" <= ${r.until}`;
  const [row] = await db.$queryRaw<{ signed: bigint; practiced: bigint; watched: bigint; started: bigint; paid: bigint }[]>`
    SELECT COUNT(*) AS signed,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Attempt" a WHERE a."userId" = u."id")) AS practiced,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "PartProgress" p WHERE p."userId" = u."id" AND p."watchedSec" > 0)) AS watched,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Attempt" a WHERE a."userId" = u."id") OR EXISTS (SELECT 1 FROM "PartProgress" p WHERE p."userId" = u."id" AND p."watchedSec" > 0) OR EXISTS (SELECT 1 FROM "ArenaSession" s WHERE s."userId" = u."id")) AS started,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Order" o WHERE o."userId" = u."id" AND o."status" = 'PAID' AND o."gateway" <> 'mock')) AS paid
    FROM "User" u WHERE ${W}`;
  return [
    { label: "Signed up", value: n(row?.signed) },
    { label: "Started learning", value: n(row?.started), sub: "practised, watched a lecture or played Brain Arena" },
    { label: "Watched a lecture", value: n(row?.watched) },
    { label: "Paid", value: n(row?.paid) },
  ];
}

// Orders created in the window, by gateway and outcome.
export async function paymentHealth(r: Range, money: boolean) {
  const rows = await db.$queryRaw<{ gateway: string; status: string; c: bigint; amt: bigint; stale: bigint }[]>`
    SELECT "gateway", "status"::text AS status, COUNT(*) AS c, SUM("total") AS amt,
      COUNT(*) FILTER (WHERE "status" = 'PENDING' AND "createdAt" < ${new Date(Date.now() - 3_600_000)}) AS stale
    FROM "Order" WHERE "gateway" <> 'mock' AND "createdAt" >= ${r.since} AND "createdAt" <= ${r.until} GROUP BY 1, 2`;
  const g = new Map<string, { gateway: string; paid: number; failed: number; pending: number; refunded: number; amount: number }>();
  for (const x of rows) {
    const e = g.get(x.gateway) ?? { gateway: x.gateway, paid: 0, failed: 0, pending: 0, refunded: 0, amount: 0 };
    const c = n(x.c);
    if (x.status === "PAID") { e.paid += c; e.amount += n(x.amt); }
    else if (x.status === "FAILED") e.failed += c;
    else if (x.status === "PENDING") e.pending += c;
    else if (x.status === "REFUNDED") e.refunded += c;
    g.set(x.gateway, e);
  }
  return [...g.values()].sort((a, b) => b.paid + b.failed + b.pending - (a.paid + a.failed + a.pending)).map((e) => ({ ...e, amount: money ? e.amount : null }));
}

// Counts that need someone to act, each linking to where it is handled.
export async function needsAttention() {
  const hour = new Date(Date.now() - 3_600_000);
  const week = new Date(Date.now() - 7 * DAY);
  const [stalePending, unclaimed, newLeads, calls, failed24] = await Promise.all([
    db.order.count({ where: { status: "PENDING", gateway: { not: "mock" }, createdAt: { lt: hour, gte: week } } }),
    db.order.count({ where: { status: "PAID", gateway: { not: "mock" }, userId: null } }),
    db.lead.count({ where: { status: "NEW" } }),
    db.mentorshipBooking.count({ where: { status: "REQUESTED" } }),
    db.order.count({ where: { status: "FAILED", gateway: { not: "mock" }, createdAt: { gte: new Date(Date.now() - DAY) } } }),
  ]);
  return { stalePending, unclaimed, newLeads, calls, failed24 };
}

export type Activity = { at: Date; kind: "Signup" | "Purchase" | "Lead" | "Arena" | "Admin"; text: string; sub?: string; href?: string };

// The latest happenings across the site, newest first. Names only: no emails or phone numbers.
export async function latestActivity(opts: { orders: boolean; leads: boolean; students: boolean; audit: boolean; money: boolean }, take = 14) {
  const [users, orders, leads, arena, audit] = await Promise.all([
    opts.students ? db.user.findMany({ where: { role: "STUDENT" }, orderBy: { createdAt: "desc" }, take, select: { id: true, name: true, classLevel: true, createdAt: true } }) : [],
    opts.orders ? db.order.findMany({ where: { status: "PAID", gateway: { not: "mock" } }, orderBy: { paidAt: "desc" }, take, select: { id: true, orderNo: true, total: true, paidAt: true, user: { select: { name: true } }, items: { select: { title: true }, take: 1 } } }) : [],
    opts.leads ? db.lead.findMany({ orderBy: { createdAt: "desc" }, take, select: { id: true, name: true, classLevel: true, createdAt: true } }) : [],
    db.arenaSession.findMany({ where: { personalBest: true, finishedAt: { not: null } }, orderBy: { finishedAt: "desc" }, take: 6, select: { score: true, game: true, finishedAt: true, user: { select: { name: true } } } }),
    opts.audit ? db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { actorName: true, summary: true, createdAt: true } }) : [],
  ]);
  const cls = (c: number | string | null | undefined) => (c === 13 || c === "DROPPER" ? "Dropper" : c ? `Class ${c}` : "");
  const list: Activity[] = [
    ...users.map((u) => ({ at: u.createdAt, kind: "Signup" as const, text: u.name, sub: cls(u.classLevel), href: opts.students ? `/admin/students/${u.id}` : undefined })),
    ...orders.map((o) => ({ at: o.paidAt!, kind: "Purchase" as const, text: o.items[0]?.title ?? o.orderNo, sub: `${o.user?.name ?? "Guest"}${opts.money ? ` · ₹${o.total.toLocaleString("en-IN")}` : ""}`, href: `/admin/orders/${o.id}` })),
    ...leads.map((l) => ({ at: l.createdAt, kind: "Lead" as const, text: `Enquiry from ${l.name}`, sub: cls(l.classLevel), href: "/admin/leads" })),
    ...arena.map((s) => ({ at: s.finishedAt!, kind: "Arena" as const, text: `New personal best: ${s.score}`, sub: s.user.name })),
    ...audit.map((a) => ({ at: a.createdAt, kind: "Admin" as const, text: a.summary, sub: a.actorName, href: "/admin/audit" })),
  ];
  return list.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, take);
}
