import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { can, type Permission } from "@/lib/permissions";
import { requestNow } from "@/lib/time";
import { cashfreeConfigured, cashfreeMode } from "@/lib/cashfree";
import { bunnyConfigured } from "@/lib/video";
import { claudeConfigured } from "@/lib/flexcare";
import { inr } from "@/lib/format";
import { keyNumbers, latestActivity, learnerFunnel, needsAttention, parseRange, paymentHealth, RANGES, type Metric } from "@/lib/admin-dashboard";
import { Card, Badge } from "@/components/admin/ui";
import { TrendChart } from "@/components/admin/charts";
import { Sparkline } from "@/components/admin/Sparkline";

export const metadata = { title: "Dashboard" };

type SP = Record<string, string | undefined>;
const CHARTABLE = ["revenue", "orders", "signups", "answers", "arena"];
const GROUPS = [["day", "Day"], ["week", "Week"], ["month", "Month"]] as const;

const fmtDate = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const ago = (d: Date, now: number) => {
  const m = Math.max(0, Math.round((now - d.getTime()) / 60_000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};
const value = (m: Metric) => (m.rate ? `${m.total}%` : m.money ? inr(m.total) : m.total.toLocaleString("en-IN"));

function href(sp: SP, patch: Record<string, string | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) q.set(k, v);
  const s = q.toString();
  return `/admin${s ? `?${s}` : ""}`;
}

function Delta({ m }: { m: Metric }) {
  if (m.rate) {
    const diff = Math.round((m.total - m.prevTotal) * 10) / 10;
    if (!m.prevTotal) return <span className="text-xs text-muted">no earlier data</span>;
    return <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${diff > 0 ? "bg-ok/15 text-ok" : diff < 0 ? "bg-bad/10 text-bad" : "bg-surface-2 text-muted"}`}>{diff > 0 ? "▲" : diff < 0 ? "▼" : "●"} {Math.abs(diff)} pts</span>;
  }
  if (!m.prevTotal) return <span className="text-xs text-muted">no earlier data</span>;
  const pct = Math.round(((m.total - m.prevTotal) / m.prevTotal) * 1000) / 10;
  return <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${pct > 0 ? "bg-ok/15 text-ok" : pct < 0 ? "bg-bad/10 text-bad" : "bg-surface-2 text-muted"}`}>{pct > 0 ? "▲" : pct < 0 ? "▼" : "●"} {Math.abs(pct)}%</span>;
}

// Groups per-day values into weeks (7-day chunks from the start of the window) or calendar months.
function group(labels: string[], cur: number[], prev: number[], by: string) {
  if (by === "day") return { labels, cur, prev };
  const sizes: number[] = [];
  if (by === "week") for (let i = 0; i < labels.length; i += 7) sizes.push(Math.min(7, labels.length - i));
  else labels.forEach((l, i) => (i && l.slice(0, 7) === labels[i - 1].slice(0, 7) ? sizes[sizes.length - 1]++ : sizes.push(1)));
  const out = { labels: [] as string[], cur: [] as number[], prev: [] as number[] };
  let at = 0;
  for (const s of sizes) {
    out.labels.push(labels[at]);
    out.cur.push(cur.slice(at, at + s).reduce((a, b) => a + b, 0));
    out.prev.push(prev.slice(at, at + s).reduce((a, b) => a + b, 0));
    at += s;
  }
  return out;
}

const KIND_TONE = { Signup: "brand", Purchase: "ok", Lead: "gold", Arena: "muted", Admin: "muted" } as const;

export default async function Dashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const me = await requireStaff("dashboard");
  const allow = (p: Permission) => can(me.role, p);
  const money = allow("revenue");
  const now = requestNow();
  const r = parseRange(sp.days, now);
  const [metrics, funnel, payments, attention, activity] = await Promise.all([
    keyNumbers(r, money),
    learnerFunnel(r),
    allow("orders") ? paymentHealth(r, money) : Promise.resolve([]),
    needsAttention(),
    latestActivity({ orders: allow("orders"), leads: allow("leads"), students: allow("students"), audit: allow("audit"), money }),
  ]);

  const chartable = metrics.filter((m) => CHARTABLE.includes(m.key));
  const chosen = chartable.find((m) => m.key === sp.metric) ?? chartable[0];
  const by = GROUPS.some(([g]) => g === sp.by) ? sp.by! : "day";
  const chart = group(r.labels, chosen.cur, chosen.prev, by);
  const prevEnd = new Date(r.since.getTime() - 1);

  const setup = [
    { ok: cashfreeConfigured() && cashfreeMode() === "production", label: "Live Cashfree payments", href: "/admin/settings", fix: cashfreeConfigured() ? "Cashfree is in sandbox mode (no real money). Set CASHFREE_ENV=production to go live" : "Add CASHFREE_APP_ID and CASHFREE_SECRET_KEY" },
    { ok: bunnyConfigured(), label: "Bunny Stream video hosting", href: "/admin/video-hosting", fix: "Add Bunny keys to upload lectures" },
    { ok: claudeConfigured(), label: "MathMate AI answers", href: "/admin/flexcare", fix: "Add ANTHROPIC_API_KEY (FAQ-only mode now)" },
  ];

  const attentionRows: { show: boolean; label: string; n: number; href: string; urgent?: boolean }[] = [
    { show: allow("orders"), label: "Payments pending over 1 hour", n: attention.stalePending, href: "/admin/orders?status=PENDING", urgent: true },
    { show: allow("orders"), label: "Failed payments, last 24 hours", n: attention.failed24, href: "/admin/orders?status=FAILED" },
    { show: allow("orders"), label: "Paid, not linked to an account yet", n: attention.unclaimed, href: "/admin/orders?status=PAID" },
    { show: allow("leads"), label: "New enquiries to call", n: attention.newLeads, href: "/admin/leads", urgent: true },
    { show: allow("mentorship"), label: "Mentorship calls to schedule", n: attention.calls, href: "/admin/mentorship", urgent: true },
  ];

  const maxFunnel = Math.max(1, funnel[0].value);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">Dashboard</h1>
          <p className="mt-1 text-sm text-muted">{fmtDate(r.since)} – {fmtDate(r.until)} · compared with {fmtDate(r.prevSince)} – {fmtDate(prevEnd)} (IST)</p>
        </div>
        <div className="flex rounded-lg bg-surface-2 p-0.5" role="group" aria-label="Date range">
          {RANGES.map((d) => (
            <Link key={d} href={href(sp, { days: d === "30" ? null : d })} className={`rounded-md px-3 py-1.5 text-sm font-bold ${r.days === Number(d) ? "bg-brand text-white" : "hover:bg-border"}`}>Last {d} days</Link>
          ))}
        </div>
      </div>

      {allow("settings") && setup.some((s) => !s.ok) && (
        <Card title="Finish setup">
          <ul className="space-y-2 text-sm">
            {setup.map((s) => (
              <li key={s.label} className="flex items-center gap-3">
                <span className={`size-2.5 rounded-full ${s.ok ? "bg-ok" : "bg-gold"}`} />
                <span className="font-semibold">{s.label}</span>
                {!s.ok && <Link href={s.href} className="text-muted underline">{s.fix}</Link>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <section>
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted">Key numbers</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {metrics.map((m) => {
                const inner = (
                  <>
                    <p className="text-xs font-bold uppercase tracking-wider text-muted">{m.label}</p>
                    <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{value(m)}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted"><Delta m={m} /> {m.note ?? "vs previous period"}</p>
                    {m.key !== "mau" && <Sparkline labels={r.labels} values={m.cur} money={m.money} unit={m.rate ? "%" : ""} />}
                  </>
                );
                return CHARTABLE.includes(m.key) ? (
                  <Link key={m.key} href={href(sp, { metric: m.key })} scroll={false} className={`card block p-4 transition hover:border-brand ${chosen.key === m.key ? "ring-2 ring-brand" : ""}`}>{inner}</Link>
                ) : (
                  <div key={m.key} className="card p-4">{inner}</div>
                );
              })}
            </div>
          </section>

          <Card
            title={`${chosen.label} · by ${by}, against the previous period`}
            action={
              <div className="flex rounded-lg bg-surface-2 p-0.5" role="group" aria-label="Group by">
                {GROUPS.map(([g, l]) => <Link key={g} href={href(sp, { by: g === "day" ? null : g })} scroll={false} className={`rounded-md px-3 py-1 text-sm font-bold ${by === g ? "bg-surface shadow" : "text-muted hover:text-foreground"}`}>{l}</Link>)}
              </div>
            }
          >
            <TrendChart labels={chart.labels} current={chart.cur} previous={chart.prev} name={chosen.label} />
            <p className="mt-2 text-xs text-muted">Click a key number above to chart it. Test orders are left out of money and payment figures. Today is so far.</p>
          </Card>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <Card title="Learner funnel">
              <p className="-mt-3 mb-4 text-xs text-muted">Learners who signed up in this range, and how far they got.</p>
              <ul className="space-y-4">
                {funnel.map((f, i) => {
                  return (
                    <li key={f.label}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-semibold">{f.label}</span>
                        <span className="tabular-nums"><b>{f.value.toLocaleString("en-IN")}</b>{i > 0 && <span className="text-muted"> · {funnel[0].value ? Math.round((f.value / funnel[0].value) * 1000) / 10 : 0}% of signups</span>}</span>
                      </div>
                      <div className="mt-1.5 h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-brand" style={{ width: `${(f.value / maxFunnel) * 100}%` }} /></div>
                      {f.sub && <p className="mt-1 text-xs text-muted">{f.sub}</p>}
                    </li>
                  );
                })}
              </ul>
            </Card>

            {allow("orders") && (
              <Card title="Payment health">
                <p className="-mt-3 mb-4 text-xs text-muted">Orders created in this range, by gateway and outcome. Test orders left out.</p>
                {!payments.length && <p className="text-sm text-muted">No orders in this range.</p>}
                <ul className="space-y-5">
                  {payments.map((p) => {
                    const all = p.paid + p.failed + p.pending;
                    const ok = all ? Math.round((p.paid / all) * 1000) / 10 : 0;
                    return (
                      <li key={p.gateway}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="font-semibold capitalize">{p.gateway}</span>
                          <span><b className={ok >= 60 ? "text-ok" : ok >= 35 ? "text-gold" : "text-bad"}>{ok}%</b> <span className="text-xs text-muted">paid, of {all.toLocaleString("en-IN")}</span></span>
                        </div>
                        <div className="mt-1.5 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-surface-2" title={`${p.paid} paid · ${p.failed} failed · ${p.pending} pending`}>
                          {p.paid > 0 && <div className="h-full bg-ok" style={{ width: `${(p.paid / all) * 100}%` }} />}
                          {p.pending > 0 && <div className="h-full bg-gold" style={{ width: `${(p.pending / all) * 100}%` }} />}
                          {p.failed > 0 && <div className="h-full bg-bad" style={{ width: `${(p.failed / all) * 100}%` }} />}
                        </div>
                        <p className="mt-1 flex justify-between text-xs text-muted">
                          <span>✓ {p.paid} paid · ✕ {p.failed} failed · ◷ {p.pending} pending{p.refunded ? ` · ↩ ${p.refunded} refunded` : ""}</span>
                          {p.amount !== null && <span className="font-semibold">{inr(p.amount)}</span>}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
          </div>
        </div>

        <aside className="space-y-6">
          <Card title="Needs attention">
            <ul className="divide-y divide-border text-sm">
              {attentionRows.filter((a) => a.show).map((a) => (
                <li key={a.label}>
                  <Link href={a.href} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand">
                    <span>{a.label}</span>
                    <Badge tone={a.n ? (a.urgent ? "bad" : "gold") : "muted"}>{a.n.toLocaleString("en-IN")}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Latest activity">
            <ul className="space-y-3 text-sm">
              {activity.map((a, i) => {
                const body = (
                  <>
                    <Badge tone={KIND_TONE[a.kind]}>{a.kind}</Badge>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{a.text}</span>
                      <span className="block truncate text-xs text-muted">{ago(a.at, now)}{a.sub ? ` · ${a.sub}` : ""}</span>
                    </span>
                  </>
                );
                return <li key={i}>{a.href ? <Link href={a.href} className="flex items-start gap-2.5 hover:text-brand">{body}</Link> : <div className="flex items-start gap-2.5">{body}</div>}</li>;
              })}
              {!activity.length && <p className="text-muted">Nothing yet.</p>}
            </ul>
          </Card>
        </aside>
      </div>
    </div>
  );
}
