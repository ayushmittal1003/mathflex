import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getAccessibleChapterIds } from "@/lib/access";
import { performanceData, istDay, type Tier } from "@/lib/performance";
import { weeklyQuests, DAILY_GOAL } from "@/lib/quests";
import { fmtTime } from "@/lib/grading";
import { duration } from "@/lib/format";
import { requestNow } from "@/lib/time";
import { Heatmap, LineChart, Bars, TimeBuckets, SpeedAccuracy } from "@/components/site/web/performance/Charts";
import { QuestBoard, Ring } from "@/components/site/web/performance/QuestBoard";
import { card } from "@/components/site/web/performance/styles";
import { Eyebrow, Mark, posterBg } from "@/components/site/web/primitives";
import { button, container, cx, tone } from "@/components/site/web/ui";
import { privateMetadata } from "@/lib/seo/metadata";

export const metadata = privateMetadata("My Performance");

const h2 = "text-[clamp(24px,2.6vw,30px)] font-extrabold leading-tight tracking-[-0.035em]";
const TIER: Record<Tier["key"], { emoji: string; cls: string }> = {
  NEW: { emoji: "○", cls: "bg-muted text-muted-foreground" },
  STARTER: { emoji: "🌱", cls: "bg-muted text-secondary-foreground" },
  BRONZE: { emoji: "🥉", cls: "bg-brand-2/14 text-[color-mix(in_oklab,var(--brand-2)_60%,black)]" },
  SILVER: { emoji: "🥈", cls: "bg-[oklch(0.93_0.01_255)] text-[oklch(0.4_0.03_255)]" },
  GOLD: { emoji: "🥇", cls: "bg-gold/20 text-[color-mix(in_oklab,var(--gold)_50%,black)]" },
  DIAMOND: { emoji: "💎", cls: "bg-xp/12 text-xp" },
};

export default async function PerformancePage() {
  const user = await requireUser("/performance");
  const settings = await getSettings();
  const f = settings.features;
  if (!f.performance) notFound();
  const owned = await getAccessibleChapterIds(user.id);
  const arenaOn = settings.arena.enabled;
  const [p, q, dailyPlayed] = await Promise.all([
    performanceData(user.id, owned, settings.marking),
    f.quests ? weeklyQuests(user.id, arenaOn) : null,
    arenaOn && settings.arena.daily.enabled ? db.arenaSession.findFirst({ where: { userId: user.id, daily: istDay(requestNow()) }, select: { id: true } }) : null,
  ]);

  const o = p.overall;
  const acc = o.attempted ? Math.round((o.correct / o.attempted) * 100) : null;
  const ownedMastery = p.mastery.filter((c) => c.owned);
  const anyActivity = o.attempted > 0 || p.records.watchedSec > 0;

  // Today's plan: up to three concrete next steps, most useful first.
  const plan: { emoji: string; title: string; body: string; href: string; cta: string }[] = [];
  const bySlug = new Map(p.mastery.map((c) => [c.id, c]));
  if (p.weakTopic) {
    const c = bySlug.get(p.weakTopic.chapterId);
    if (c?.owned) plan.push({ emoji: "🩹", title: `Fix your weakest topic`, body: `${p.weakTopic.topic} (${c.title}): ${Math.round((p.weakTopic.correct / p.weakTopic.attempted) * 100)}% so far.`, href: `/practice/${c.slug}?topic=${encodeURIComponent(p.weakTopic.topic)}`, cta: "Practise topic" });
  }
  if (plan.length === 0) {
    const worst = [...p.openMistakes.entries()].sort((a, b) => b[1] - a[1])[0];
    const c = worst && bySlug.get(worst[0]);
    if (c?.owned) plan.push({ emoji: "↺", title: `Retry ${worst[1]} mistake${worst[1] === 1 ? "" : "s"}`, body: `Questions you got wrong in ${c.title}. Getting them right counts toward a weekly quest.`, href: `/practice/${c.slug}?status=mistakes`, cta: "Retry mistakes" });
  }
  const resume = ownedMastery.find((c) => c.id === p.lastTouched && c.next) ?? ownedMastery.find((c) => c.next && c.partsDone > 0) ?? ownedMastery.find((c) => c.next);
  if (resume?.next) plan.push({ emoji: "▶", title: `Watch Part ${resume.next.order}`, body: `${resume.title}: ${resume.next.title}${resume.next.durationSec ? ` · ${duration(resume.next.durationSec)}` : ""}`, href: `/learn/${resume.slug}?part=${resume.next.order}`, cta: "Continue" });
  if (dailyPlayed === null && arenaOn && settings.arena.daily.enabled) plan.push({ emoji: "⚡", title: "Today's Daily Challenge", body: "One shot a day. Climb today's board and earn bonus XP.", href: "/arena/daily", cta: "Play now" });
  if (plan.length < 3 && p.gaps[0]) {
    const g = p.gaps[0];
    plan.push(g.owned
      ? { emoji: "📈", title: `Biggest gain: ${g.title}`, body: `${g.weightage}% of JEE maths, mastery ${g.mastery}%. Raising it moves your readiness most.`, href: `/practice/${g.slug}?status=new`, cta: "Practise" }
      : { emoji: "🔓", title: `Unlock ${g.title}`, body: `${g.weightage}% of the JEE maths paper and not started yet.`, href: `/chapter/${g.slug}`, cta: "See chapter" });
  }

  const tiles = [
    { label: "Questions solved", value: p.records.solved.toLocaleString("en-IN"), sub: `${o.attempted} attempted` },
    { label: "Accuracy", value: acc === null ? "–" : `${acc}%`, sub: "first attempts" },
    { label: "Avg time", value: o.attempted ? fmtTime(o.timeMs / o.attempted) : "–", sub: "per question · JEE ≈ 2m" },
    { label: "Video watched", value: duration(p.records.watchedSec) || "0m", sub: `${p.records.partsDone} parts finished` },
    { label: "Active days", value: `${p.activeDays}`, sub: "in the last 26 weeks" },
  ];

  return (
    <div className={cx(container.listing, "pb-28 pt-[calc(86px+36px)]")}>
      <section className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div>
          <Eyebrow dot="ok">Performance</Eyebrow>
          <h1 className="mt-5 text-[clamp(28px,4.6vw,56px)] font-extrabold leading-[1.04] tracking-[-0.045em]">
            Your maths, <Mark>in numbers</Mark>
          </h1>
          <p className="mt-3 max-w-[600px] text-[17px] leading-[1.55] text-secondary-foreground">
            How ready you are for JEE maths, where your marks leak, and what to do next. Updated every time you practise.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/my-learning" className={cx(button.md, tone.secondary)}>My Learning</Link>
          {f.practice && <Link href="/practice" className={cx(button.md, tone.primary)}>Practise →</Link>}
        </div>
      </section>

      {/* Readiness hero */}
      <section className="mt-8 grid gap-5 min-[1000px]:grid-cols-[1.15fr_1fr]">
        <div className={cx(card, "flex flex-col gap-6 p-6 min-[600px]:flex-row min-[600px]:items-center tablet:p-8")}>
          <Ring value={p.readiness} max={100} size={168} stroke={14} label={`JEE maths readiness ${p.readiness}%`}>
            <span>
              <span className="block text-[46px] font-extrabold leading-none tracking-[-0.05em] tabular-nums">{p.readiness}<span className="text-2xl">%</span></span>
              <span className="mt-1 block text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">Readiness</span>
            </span>
          </Ring>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-extrabold tracking-[-0.025em]">JEE maths readiness</h2>
            <p className="mt-1.5 text-sm leading-[1.6] text-secondary-foreground">
              Your mastery of every chapter, weighted by how much of the JEE Main maths paper it carries. Untouched chapters count as zero.
            </p>
            <dl className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-muted px-4 py-3">
                <dt className="text-xs font-bold text-muted-foreground">Projected maths score</dt>
                <dd className="mt-1 text-2xl font-extrabold tracking-[-0.03em] tabular-nums">{p.projected}<span className="text-sm font-bold text-muted-foreground"> / 100</span></dd>
              </div>
              <div className="rounded-lg bg-muted px-4 py-3">
                <dt className="text-xs font-bold text-muted-foreground">Syllabus started</dt>
                <dd className="mt-1 text-2xl font-extrabold tracking-[-0.03em] tabular-nums">{p.syllabusTouched}%</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-[1.5] text-muted-foreground">An estimate from your first-attempt marks in each chapter, not a guarantee of your exam result.</p>
          </div>
        </div>

        <div className={cx(card, "flex flex-col p-6 tablet:p-8")}>
          <h2 className="text-xl font-extrabold tracking-[-0.025em]">Where the marks are</h2>
          <p className="mt-1 text-sm text-muted-foreground">High-weightage chapters with the most room to grow</p>
          {p.gaps.length ? (
            <ul className="mt-4 grid gap-2">
              {p.gaps.map((g) => (
                <li key={g.id}>
                  <Link href={g.owned ? `/practice/${g.slug}` : `/chapter/${g.slug}`} className="flex items-center gap-3.5 rounded-lg px-2 py-2.5 transition hover:bg-muted">
                    <span className={cx("grid size-11 flex-none place-items-center rounded-lg font-black text-white", g.symbol.length > 2 ? "text-xs" : "text-base")} style={posterBg(g.coverFrom, g.coverTo)}>{g.symbol}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{g.title}</span>
                      <span className="mt-1 flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${g.mastery}%` }} /></span>
                        <span className="w-24 flex-none text-right text-xs font-semibold tabular-nums text-muted-foreground">mastery {g.mastery}%</span>
                      </span>
                    </span>
                    <span className="flex-none rounded-md bg-gold/18 px-2 py-1 text-xs font-extrabold text-[color-mix(in_oklab,var(--gold)_50%,black)]">{g.weightage}% of JEE</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">Every high-weightage chapter is at Gold or above. Superb.</p>
          )}
        </div>
      </section>

      {/* Headline numbers */}
      <section className={cx(card, "mt-5 grid grid-cols-2 gap-px overflow-hidden bg-border min-[1000px]:grid-cols-5")} aria-label="Your numbers">
        {tiles.map((t, i) => (
          <div key={t.label} className={cx("bg-card p-5 tablet:p-6", i === 4 && "col-span-2 min-[1000px]:col-span-1")}>
            <div className="text-[13px] font-bold text-muted-foreground">{t.label}</div>
            <div className="mt-2 text-[28px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">{t.value}</div>
            <div className="mt-2 text-xs font-semibold text-muted-foreground">{t.sub}</div>
          </div>
        ))}
      </section>

      {/* Today's plan */}
      {plan.length > 0 && (
        <section className="mt-16">
          <h2 className={cx(h2, "mb-6")}>Today&apos;s plan</h2>
          <ol className="grid gap-4 min-[760px]:grid-cols-3">
            {plan.slice(0, 3).map((s, i) => (
              <li key={s.title} className={cx(card, "flex flex-col p-5")}>
                <div className="flex items-center gap-3">
                  <span className="grid size-10 flex-none place-items-center rounded-lg bg-muted text-lg" aria-hidden>{s.emoji}</span>
                  <span className="text-xs font-extrabold uppercase tracking-[0.08em] text-muted-foreground">Step {i + 1}</span>
                </div>
                <h3 className="mt-3 text-[17px] font-extrabold tracking-[-0.02em]">{s.title}</h3>
                <p className="mt-1 text-sm leading-[1.55] text-secondary-foreground">{s.body}</p>
                <div className="mt-auto pt-5"><Link href={s.href} className={cx(button.sm, i === 0 ? tone.primaryFlat : tone.secondary)}>{s.cta} →</Link></div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Goal + quests */}
      {q && (
        <section id="quests" className="mt-16 scroll-mt-28">
          <h2 className={cx(h2, "mb-6")}>Goals &amp; quests</h2>
          <QuestBoard quests={q.quests} daysLeft={q.daysLeft} today={p.todayQuestions} goal={DAILY_GOAL} />
        </section>
      )}

      {/* Activity */}
      <section className="mt-16">
        <h2 className={cx(h2, "mb-6")}>Consistency</h2>
        <div className="grid gap-5 min-[1100px]:grid-cols-[1fr_300px]">
          <div className={cx(card, "min-w-0 p-6")}>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold tracking-[-0.025em]">Activity, last 26 weeks</h3>
                <p className="mt-0.5 text-sm text-muted-foreground">XP earned each day. Active on {p.activeDays} days.</p>
              </div>
              <span className="text-sm font-bold">🔥 {user.streak}-day streak</span>
            </div>
            <div className="no-scrollbar mt-5 overflow-x-auto"><Heatmap days={p.heatmap} /></div>
          </div>
          <div className={cx(card, "grid grid-cols-2 gap-px overflow-hidden bg-border min-[1100px]:grid-cols-1")}>
            {[
              { label: "Best streak", value: `${user.bestStreak} days`, emoji: "🔥" },
              { label: "Longest correct run", value: `${p.records.bestRun} in a row`, emoji: "🎯" },
              { label: "Best day", value: p.records.bestDay ? `${p.records.bestDay.questions} questions` : "–", sub: p.records.bestDay?.label, emoji: "🏅" },
              { label: "PYQs solved", value: p.records.pyqSolved.toLocaleString("en-IN"), emoji: "📜" },
            ].map((r) => (
              <div key={r.label} className="flex items-center gap-3 bg-card px-5 py-4">
                <span className="text-xl" aria-hidden>{r.emoji}</span>
                <span>
                  <span className="block text-xs font-bold text-muted-foreground">{r.label}</span>
                  <span className="block text-lg font-extrabold tracking-[-0.02em] tabular-nums">{r.value}</span>
                  {r.sub && <span className="block text-xs text-muted-foreground">{r.sub}</span>}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Trends */}
      <section className="mt-16">
        <h2 className={cx(h2, "mb-6")}>12-week trends</h2>
        <div className="grid gap-5 min-[1100px]:grid-cols-3">
          <Bars title="Questions per week" sub={`${p.trend.reduce((s, w) => s + w.questions, 0)} in 12 weeks`} data={p.trend.map((w) => ({ label: w.label, value: w.questions }))} />
          <LineChart title="Accuracy" sub="All answers each week" points={p.trend.map((w) => ({ label: w.label, value: w.accuracy }))} unit="pct" max={100} />
          <LineChart title="Time per question" sub="Lower is faster · JEE pace ≈ 2m" points={p.trend.map((w) => ({ label: w.label, value: w.avgSec }))} unit="sec" />
        </div>
      </section>

      {/* Mastery */}
      <section className="mt-16">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h2 className={h2}>Chapter mastery</h2>
          <p className="max-w-[520px] text-sm text-muted-foreground">Mastery = 50% accuracy (needs 10+ questions for full credit) + 25% questions tried + 25% video watched.</p>
        </div>
        {p.mastery.length ? (
          <div className="grid gap-4 min-[760px]:grid-cols-2 min-[1100px]:grid-cols-3">
            {p.mastery.map((c) => {
              const t = TIER[c.tier.key];
              return (
                <div key={c.id} className={cx(card, "flex flex-col p-5")}>
                  <div className="flex items-center gap-3.5">
                    <span className={cx("grid size-12 flex-none place-items-center rounded-xl font-black text-white", c.symbol.length > 2 ? "text-xs" : "text-lg")} style={posterBg(c.coverFrom, c.coverTo)}>{c.symbol}</span>
                    <span className="min-w-0 flex-1">
                      <Link href={c.owned ? `/practice/${c.slug}` : `/chapter/${c.slug}`} className="block truncate text-[17px] font-extrabold tracking-[-0.02em] text-foreground hover:text-primary">{c.title}</Link>
                      <span className="text-xs font-semibold text-muted-foreground">Class {c.classLevel}{c.weightage > 0 && ` · ${c.weightage}% of JEE`}</span>
                    </span>
                    <span className={cx("flex-none rounded-full px-2.5 py-1 text-xs font-extrabold", t.cls)}><span aria-hidden>{t.emoji}</span> {c.tier.label}</span>
                  </div>
                  <div className="mt-5 flex items-baseline justify-between text-[13px] font-semibold"><span>Mastery</span><span className="text-lg font-extrabold tabular-nums">{c.mastery}%</span></div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Mastery ${c.mastery}%`}>
                    <div className="h-full rounded-full bg-gradient-to-r from-primary to-brand-2" style={{ width: `${c.mastery}%` }} />
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                    {[
                      { l: "Accuracy", v: c.attempted ? `${c.accuracy}%` : "–" },
                      { l: "Tried", v: `${c.attempted}/${c.total}` },
                      { l: "Video", v: `${c.partsDone}/${c.parts}` },
                    ].map((m) => (
                      <div key={m.l} className="rounded-lg bg-muted px-2 py-2.5">
                        <dd className="text-[15px] font-extrabold tabular-nums tracking-[-0.02em]">{m.v}</dd>
                        <dt className="mt-0.5 text-xs font-bold uppercase tracking-[0.05em] text-muted-foreground">{m.l}</dt>
                      </div>
                    ))}
                  </dl>
                  {c.tier.key !== "DIAMOND" && <p className="mt-3 text-xs text-muted-foreground">{nextTierHint(c.mastery)}</p>}
                </div>
              );
            })}
          </div>
        ) : (
          <Empty text="Unlock a chapter to start tracking mastery." href="/chapters" cta="Browse chapters" />
        )}
      </section>

      {/* Speed & marks leakage */}
      <section className="mt-16">
        <h2 className={cx(h2, "mb-6")}>Speed &amp; accuracy</h2>
        <div className="grid gap-5 min-[1100px]:grid-cols-[1.25fr_1fr]">
          <div className={cx(card, "p-6")}>
            <h3 className="text-lg font-extrabold tracking-[-0.025em]">Speed vs accuracy by chapter</h3>
            <p className="mt-0.5 mb-4 text-sm text-muted-foreground">Aim for the top-left: right answers inside JEE pace. Hover a dot for the chapter.</p>
            <SpeedAccuracy dots={p.scatter} />
          </div>
          <div className={cx(card, "flex flex-col p-6")}>
            <h3 className="text-lg font-extrabold tracking-[-0.025em]">How long you take, and how it ends</h3>
            <p className="mt-0.5 mb-4 text-sm text-muted-foreground">First attempts, by time taken</p>
            <TimeBuckets data={p.buckets} />
            {o.attempted > 0 && (
              <ul className="mt-5 grid gap-2 text-sm">
                <Insight tone={p.wrongShare > 40 ? "bad" : "ok"} text={<><b>{p.wrongShare}%</b> of your practice time went on questions you got wrong.</>} />
                {p.slowWrong > 0 && <Insight tone="bad" text={<><b>{p.slowWrong}</b> wrong after 3+ minutes. In the exam, skip and come back instead.</>} />}
                {p.fastWrong > 0 && <Insight tone="bad" text={<><b>{p.fastWrong}</b> wrong in under 30 seconds. Slow down and read the question twice.</>} />}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Habits */}
      <section className="mt-16">
        <h2 className={cx(h2, "mb-6")}>Study habits</h2>
        <div className="grid gap-5 min-[900px]:grid-cols-2">
          <div className={cx(card, "p-6")}>
            <h3 className="text-lg font-extrabold tracking-[-0.025em]">When you practise best</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {p.bestBand ? <>You&apos;re most accurate in the <b className="text-foreground">{p.bestBand.label.toLowerCase()}</b>. Put hard chapters there.</> : "Answer 10+ questions at a time of day to compare."}
            </p>
            <ul className="mt-5 grid gap-4">
              {p.bands.map((b) => <HBar key={b.key} label={b.label} hint={b.hint} questions={b.questions} correct={b.correct} best={p.bestBand?.key === b.key} />)}
            </ul>
          </div>
          <Bars title="Questions by weekday" sub="All time" data={p.weekday.map((d) => ({ label: d.label, value: d.questions }))} />
        </div>
      </section>

      {/* PYQs by year */}
      {p.pyqYears.length > 0 && (
        <section className="mt-16">
          <h2 className={cx(h2, "mb-2")}>Past papers by year</h2>
          <p className="mb-6 text-sm text-muted-foreground">PYQs from your chapters: how many you&apos;ve tried from each year, and how you did.</p>
          <div className={cx(card, "p-6")}>
            <ul className="grid gap-x-10 gap-y-4 min-[900px]:grid-cols-2">
              {p.pyqYears.map((y) => (
                <li key={y.year} className="grid grid-cols-[48px_1fr_110px] items-center gap-3 text-sm">
                  <span className="font-extrabold tabular-nums">{y.year}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${y.attempted} of ${y.total} tried`}>
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${y.total ? (y.attempted / y.total) * 100 : 0}%` }} />
                  </span>
                  <span className="text-right tabular-nums text-muted-foreground"><b className="text-foreground">{y.attempted}/{y.total}</b>{y.attempted ? ` · ${Math.round((y.correct / y.attempted) * 100)}%` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {!anyActivity && (
        <div className="mt-16"><Empty text="Your charts fill in as you watch parts and answer questions. Start with today's plan above." href={f.practice ? "/practice" : "/my-learning"} cta="Start practising" /></div>
      )}
    </div>
  );
}

function nextTierHint(m: number) {
  const steps = [{ at: 25, name: "Bronze" }, { at: 50, name: "Silver" }, { at: 75, name: "Gold" }, { at: 90, name: "Diamond" }];
  const n = steps.find((s) => m < s.at);
  return n ? `${n.at - m} points to ${n.name}` : "";
}

function Insight({ tone: t, text }: { tone: "ok" | "bad"; text: React.ReactNode }) {
  return (
    <li className="flex gap-2.5 rounded-lg bg-muted px-3.5 py-2.5 leading-[1.5]">
      <span aria-hidden className={t === "ok" ? "text-ok" : "text-bad"}>{t === "ok" ? "✓" : "!"}</span>
      <span>{text}</span>
    </li>
  );
}

function HBar({ label, hint, questions, correct, best }: { label: string; hint: string; questions: number; correct: number; best: boolean }) {
  const acc = questions ? Math.round((correct / questions) * 100) : 0;
  return (
    <li title={`${label}: ${questions} questions, ${acc}% correct`}>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span><b>{label}</b> <span className="text-xs text-muted-foreground">{hint}</span>{best && <span className="ml-2 rounded-full bg-ok/12 px-2 py-0.5 text-xs font-extrabold text-ok-strong">Best</span>}</span>
        <span className="tabular-nums text-muted-foreground"><b className="text-foreground">{questions ? `${acc}%` : "–"}</b> · {questions} q</span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-r-[4px] rounded-l-full bg-primary" style={{ width: `${acc}%` }} />
      </div>
    </li>
  );
}

function Empty({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <div className="rounded-2xl bg-wash px-6 py-12 text-center">
      <p className="mx-auto max-w-[460px] text-[15px] leading-[1.6] text-secondary-foreground">{text}</p>
      <Link href={href} className={cx(button.md, tone.primary, "mt-5")}>{cta}</Link>
    </div>
  );
}
