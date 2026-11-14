import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { requestNow } from "@/lib/time";
import { COUNTS, DIFFICULTIES, DIFFICULTY_LABEL, DURATIONS, FORMAT_LABEL, FORMATS, GAME_IDS, GAMES, countLabel } from "@/lib/arena/catalog";
import { adminStats, gameName, leaderboard } from "@/lib/arena/server";
import { Badge, Card, Field, PageHeader, Stat, SubmitButton, Table, Td, Toggle } from "@/components/admin/ui";
import { TrendChart } from "@/components/admin/charts";
import { deleteArenaSet, saveArenaSet, saveArenaSettings } from "./actions";

export const metadata = { title: "Brain Arena" };

const box = "size-4 accent-[var(--primary)]";

// Brain Arena: how it's being played, and every switch (games, options, scoring, XP, Daily Challenge, custom sets).
export default async function AdminArena({ searchParams }: { searchParams: Promise<{ saved?: string; setError?: string; edit?: string; days?: string }> }) {
  await requireStaff("arena");
  const sp = await searchParams;
  const days = [7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const [{ arena }, stats, week] = await Promise.all([getSettings(), adminStats(days), leaderboard("week", null, null)]);
  const editing = sp.edit ? arena.customSets.find((s) => s.id === sp.edit) : null;
  const now = requestNow();
  const labels: string[] = [], games: number[] = [], players: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now + 330 * 60_000 - i * 86_400_000).toISOString().slice(0, 10);
    const row = stats.perDay.find((r) => r.day === d);
    labels.push(d);
    games.push(row?.games ?? 0);
    players.push(row?.players ?? 0);
  }
  const dailyOptions = [...GAME_IDS.map((g) => [g, arena.games[g].title] as const), ...arena.customSets.map((s) => [`c-${s.id}`, `Custom: ${s.title}`] as const)];

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        title="Brain Arena"
        subtitle="Timed maths games at /arena. Play stats, leaderboard, and every setting, live without a deploy."
        action={<div className="flex gap-2"><Link href="/arena" target="_blank" className="rounded-xl border border-border px-3.5 py-2 text-sm font-semibold">Open arena ↗</Link><Link href={`/admin/arena/export?days=${days}`} className="rounded-xl border border-border px-3.5 py-2 text-sm font-semibold">Export CSV</Link></div>}
      />
      {sp.saved && <p className="rounded-xl bg-ok/10 px-4 py-2.5 text-sm font-semibold text-ok">Saved. Students see it straight away.</p>}

      <div className="flex gap-2 text-sm">
        {[7, 30, 90].map((d) => <Link key={d} href={`/admin/arena?days=${d}`} className={`rounded-full px-3 py-1 font-semibold ${d === days ? "bg-foreground text-background" : "bg-muted"}`}>Last {d} days</Link>)}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Games finished" value={stats.games.toLocaleString("en-IN")} sub={`${stats.started.toLocaleString("en-IN")} started (${stats.started ? Math.round((stats.games / stats.started) * 100) : 0}% finished)`} />
        <Stat label="Players" value={stats.players.toLocaleString("en-IN")} sub={stats.players ? `${(stats.games / stats.players).toFixed(1)} games each` : undefined} />
        <Stat label="Average score" value={String(stats.avgScore)} sub={`${stats.avgAccuracy}% accuracy`} />
        <Stat label="Questions answered" value={stats.answers.toLocaleString("en-IN")} sub={`${(stats.avgMs / 1000).toFixed(1)} s avg · ${stats.xp.toLocaleString("en-IN")} XP given`} />
      </div>
      <Card title="Games per day">
        <TrendChart labels={labels} current={games} name="Games" />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Popular games">
          <Table head={["Game", "Games", "Avg score", "Accuracy"]} empty={!stats.perGame.length}>
            {stats.perGame.map((g) => (
              <tr key={g.game} className="border-t border-border"><Td className="font-semibold">{gameName(arena, g.game)}</Td><Td>{g.games}</Td><Td>{g.avgScore}</Td><Td>{g.avgAccuracy}%</Td></tr>
            ))}
          </Table>
        </Card>
        <Card title="Top players this week">
          <Table head={["#", "Student", "Score", "Games"]} empty={!week.top.length}>
            {week.top.slice(0, 10).map((r) => (
              <tr key={r.userId} className="border-t border-border"><Td>{r.rank}</Td><Td><Link href={`/admin/students/${r.userId}`} className="font-semibold hover:underline">{r.name}</Link></Td><Td>{r.score}</Td><Td>{r.games}</Td></tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-muted">Players per day over the period peaked at {Math.max(0, ...players)}.</p>
        </Card>
      </div>

      <form action={saveArenaSettings} className="space-y-6">
        <Card title="Switches" action={<SubmitButton>Save all settings</SubmitButton>}>
          <Toggle name="enabled" label="Brain Arena is open" defaultChecked={arena.enabled} hint="Off hides /arena and the menu link. Scores are kept." />
        </Card>

        <Card title="Games">
          <div className="space-y-4">
            {GAME_IDS.map((g) => {
              const c = arena.games[g];
              return (
                <details key={g} className="rounded-xl border border-border p-4" open={false}>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 font-semibold">
                    <span>{c.title}</span> {c.enabled ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>} <span className="text-xs font-normal text-muted">{GAMES[g].title}</span>
                  </summary>
                  <div className="mt-3 grid gap-3">
                    <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name={`${g}.enabled`} defaultChecked={c.enabled} className={box} /> Show this game</label>
                    <div className="grid gap-3 md:grid-cols-2">
                      <Field label="Title"><input name={`${g}.title`} defaultValue={c.title} maxLength={60} className="input" /></Field>
                      <Field label="Description"><input name={`${g}.blurb`} defaultValue={c.blurb} maxLength={160} className="input" /></Field>
                    </div>
                    <Checks label="Difficulty levels" name={`${g}.d`} all={DIFFICULTIES.map((d) => [d, DIFFICULTY_LABEL[d]])} on={c.difficulties} />
                    <Checks label="Timers" name={`${g}.t`} all={DURATIONS.map((d) => [d, `${d}s`])} on={c.durations} />
                    <Checks label="Answer formats" name={`${g}.f`} all={FORMATS.map((f) => [f, FORMAT_LABEL[f]])} on={c.formats} />
                    <Checks label="Question counts" name={`${g}.n`} all={COUNTS.map((n) => [n, countLabel(n)])} on={c.counts} />
                  </div>
                </details>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted">Unticking every option in a row keeps the old choice (each game needs at least one).</p>
        </Card>

        <Card title="Daily Challenge">
          <Toggle name="daily.enabled" label="Daily Challenge is on" defaultChecked={arena.daily.enabled} hint="Same questions for everyone each day (IST), one official attempt per student." />
          <div className="mt-3 grid gap-3 md:grid-cols-4">
            <Field label="Game"><select name="daily.game" defaultValue={arena.daily.game} className="input">{dailyOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Difficulty"><select name="daily.difficulty" defaultValue={arena.daily.difficulty} className="input">{DIFFICULTIES.map((d) => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}</select></Field>
            <Field label="Timer"><select name="daily.duration" defaultValue={arena.daily.duration} className="input">{DURATIONS.map((d) => <option key={d} value={d}>{d}s</option>)}</select></Field>
            <Field label="Format"><select name="daily.format" defaultValue={arena.daily.format} className="input">{FORMATS.map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}</select></Field>
          </div>
          <p className="mt-2 text-xs text-muted">Changing these mid-day affects players who haven&apos;t played yet today; the question order stays the same for the day.</p>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Scoring">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Right answer"><input name="s.correct" type="number" defaultValue={arena.scoring.correct} className="input" /></Field>
              <Field label="Wrong answer" hint="0 or negative"><input name="s.wrong" type="number" defaultValue={arena.scoring.wrong} className="input" /></Field>
              <Field label="5 in a row bonus"><input name="s.bonus5" type="number" defaultValue={arena.scoring.bonus5} className="input" /></Field>
              <Field label="10 in a row bonus"><input name="s.bonus10" type="number" defaultValue={arena.scoring.bonus10} className="input" /></Field>
              <Field label="Max speed bonus" hint="Per right answer, shrinks to 0 as time passes"><input name="s.speedMax" type="number" defaultValue={arena.scoring.speedMax} className="input" /></Field>
            </div>
          </Card>
          <Card title="XP rewards">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Finishing a game"><input name="x.complete" type="number" defaultValue={arena.xp.complete} className="input" /></Field>
              <Field label="Per right answer"><input name="x.perCorrect" type="number" defaultValue={arena.xp.perCorrect} className="input" /></Field>
              <Field label="New personal best"><input name="x.personalBest" type="number" defaultValue={arena.xp.personalBest} className="input" /></Field>
              <Field label="Daily Challenge played"><input name="x.daily" type="number" defaultValue={arena.xp.daily} className="input" /></Field>
              <Field label="Daily at 85%+ accuracy"><input name="x.dailyHighAccuracy" type="number" defaultValue={arena.xp.dailyHighAccuracy} className="input" /></Field>
              <Field label="Max XP per game"><input name="x.sessionCap" type="number" defaultValue={arena.xp.sessionCap} className="input" /></Field>
              <Field label="Games with XP per day" hint="Stops XP farming"><input name="x.dailySessions" type="number" defaultValue={arena.xp.dailySessions} className="input" /></Field>
            </div>
            <p className="mt-2 text-xs text-muted">Arena XP also counts towards the site-wide XP, streak and leaderboard.</p>
          </Card>
        </div>
        <div className="flex justify-end"><SubmitButton>Save all settings</SubmitButton></div>
      </form>

      <Card title="Custom question sets">
        <p className="text-sm text-muted">Your own questions as a new game card. Students see each set as a game; difficulty doesn&apos;t apply.</p>
        {arena.customSets.length > 0 && (
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
            {arena.customSets.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1"><b>{s.title}</b> <span className="text-sm text-muted">· {s.questions.length} questions</span> {s.enabled ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}</span>
                <Link href={`/admin/arena?edit=${s.id}#set-form`} className="text-sm font-semibold text-primary">Edit</Link>
                <form action={deleteArenaSet.bind(null, s.id)}><SubmitButton danger>Delete</SubmitButton></form>
              </li>
            ))}
          </ul>
        )}
        <form id="set-form" action={saveArenaSet} className="mt-4 space-y-3 rounded-xl bg-muted/50 p-4">
          <p className="text-sm font-bold">{editing ? `Edit “${editing.title}”` : "New set"}</p>
          {sp.setError && <p className="rounded-lg bg-bad/10 px-3 py-2 text-sm font-semibold text-bad">{sp.setError}</p>}
          <input type="hidden" name="id" value={editing?.id ?? ""} />
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Title"><input name="title" defaultValue={editing?.title} required maxLength={60} placeholder="e.g. Trig values sprint" className="input" /></Field>
            <Field label="Description"><input name="blurb" defaultValue={editing?.blurb} maxLength={160} placeholder="Standard angles, in seconds." className="input" /></Field>
          </div>
          <Field label="Questions" hint="One per line: question | answer | choices separated by ; (optional) | explanation (optional). Numeric answers like 0.5 also accept 1/2.">
            <textarea name="questions" rows={8} defaultValue={editing?.questions.map((q) => [q.q, q.a, q.choices.join("; "), q.explain].join(" | ").replace(/( \| )+$/, "")).join("\n")} placeholder={"sin 30° = ? | 0.5\ntan 45° = ? | 1 | 0; 1; √3; 1/√3 | tan 45° = 1\ncos 60° = ? | 1/2 | | cos 60° = 1/2"} className="input font-mono text-sm" />
          </Field>
          <Toggle name="enabled" label="Show this set as a game" defaultChecked={editing?.enabled ?? true} />
          <div className="flex gap-2"><SubmitButton>{editing ? "Save set" : "Add set"}</SubmitButton>{editing && <Link href="/admin/arena#set-form" className="rounded-xl px-3 py-2 text-sm font-semibold text-muted">Cancel</Link>}</div>
        </form>
      </Card>
    </div>
  );
}

function Checks<T extends string | number>({ label, name, all, on }: { label: string; name: string; all: (readonly [T, string])[]; on: T[] }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">{label}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {all.map(([v, l]) => <label key={String(v)} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name={`${name}.${v}`} defaultChecked={on.includes(v)} className={box} /> {l}</label>)}
      </div>
    </fieldset>
  );
}
