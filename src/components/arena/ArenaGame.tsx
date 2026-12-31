"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Delete, Flame, SkipForward, Timer, Trophy, Zap } from "lucide-react";
import { finishArena, startArena } from "@/app/actions/arena";
import { createDeck, grade, optionsFor, questionsFor, type Question } from "@/lib/arena/engine";
import { scoreAnswer, type Answer } from "@/lib/arena/scoring";
import { DIFFICULTY_LABEL, FORMAT_LABEL, type CustomSet, type Difficulty, type Format, type Scoring } from "@/lib/arena/catalog";
import type { FinishResult } from "@/lib/arena/server";
import { track } from "@/lib/track";
import { ArenaResults } from "./ArenaResults";

export type GameOptions = { difficulties: Difficulty[]; durations: number[]; formats: Format[]; counts: number[] };
type Props = {
  game: string;
  title: string;
  blurb: string;
  accent: string;
  options: GameOptions;
  custom: CustomSet | null;
  best: number | null;
  scoring: Scoring;
  // Daily Challenge: fixed settings, one official attempt.
  daily?: { difficulty: Difficulty; duration: number; format: Format } | null;
  // Not logged in: a free taste of the game (nothing saved), then a log-in screen.
  guest?: { loginHref: string } | null;
};
type Running = { id: string; seed: number; difficulty: Difficulty; duration: number; format: Format; count: number; daily: string | null };
type Phase = "setup" | "countdown" | "playing" | "sending" | "done" | "gate";
type Flash = { ok: boolean; answer: string } | null;

const LS_KEY = "arena-setup";
// How many questions a visitor can try before logging in.
export const GUEST_QUESTIONS = 2;
const fmtTime = (ms: number) => `${Math.max(0, Math.ceil(ms / 1000))}`;

export function ArenaGame({ game, title, blurb, accent, options, custom, best, scoring, daily = null, guest = null }: Props) {
  const [difficulty, setDifficulty] = useState<Difficulty>(daily?.difficulty ?? pickAllowed(undefined, options.difficulties));
  const [duration, setDuration] = useState<number>(daily?.duration ?? pickAllowed(undefined, options.durations, 60));
  const [format, setFormat] = useState<Format>(daily?.format ?? pickAllowed(undefined, options.formats));
  const [count, setCount] = useState<number>(daily ? 0 : pickAllowed(undefined, options.counts, 0));
  // The last setup used for this game (this browser only), applied after the first render.
  useEffect(() => {
    if (daily) return;
    let saved: { difficulty?: Difficulty; duration?: number; format?: Format; count?: number } | undefined;
    try { saved = (JSON.parse(localStorage.getItem(LS_KEY) ?? "{}") as Record<string, typeof saved>)[game]; } catch {}
    if (!saved) return;
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from browser storage */
    setDifficulty(pickAllowed(saved.difficulty, options.difficulties));
    setDuration(pickAllowed(saved.duration, options.durations, 60));
    setFormat(pickAllowed(saved.format, options.formats));
    setCount(pickAllowed(saved.count, options.counts, 0));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [game, daily, options]);
  const [phase, setPhase] = useState<Phase>("setup");
  const [error, setError] = useState("");
  const [run, setRun] = useState<Running | null>(null);
  const [result, setResult] = useState<Extract<FinishResult, { ok: true }> | null>(null);
  const [tried, setTried] = useState<Answer[]>([]);

  useEffect(() => { track("game_selected", game); }, [game]);

  const start = async () => {
    setError("");
    setPhase("countdown");
    try { localStorage.setItem(LS_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(LS_KEY) ?? "{}"), [game]: { difficulty, duration, format, count } })); } catch {}
    if (guest) {
      // A visitor's taste runs only in the browser: nothing is saved, so there's nothing to check.
      track("arena_guest_trial", game);
      setRun({ id: "guest", seed: Math.floor(Math.random() * 2 ** 31), difficulty, duration, format, count: GUEST_QUESTIONS, daily: null });
      return;
    }
    const res = await startArena({ game, difficulty, duration, format, count, daily: !!daily }).catch(() => null);
    if (!res || !res.ok) {
      setPhase("setup");
      setError(res && !res.ok ? res.error : "Couldn't start the game. Check your connection and try again.");
      return;
    }
    setRun({ id: res.id, seed: res.seed, difficulty: res.difficulty, duration: res.duration, format: res.format, count: res.count, daily: res.daily });
  };

  const finish = useCallback(async (id: string, answers: Answer[]) => {
    if (id === "guest") {
      setTried(answers);
      setPhase("gate");
      track("arena_guest_gate", game);
      return;
    }
    setPhase("sending");
    // A dropped connection gets two more tries before giving up.
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await finishArena(id, answers).catch(() => null);
      if (res?.ok) { setResult(res); setPhase("done"); return; }
      if (res && !res.ok) { setError(res.error); setPhase("setup"); return; }
      await new Promise((r) => setTimeout(r, 1200));
    }
    setError("We couldn't send your answers. Check your connection and play again.");
    setPhase("setup");
  }, [game]);

  const playing = useCallback(() => setPhase("playing"), []);

  if (phase === "gate" && run && guest) {
    return <GuestGate title={title} answers={tried} questions={questionsFor({ game, difficulty: run.difficulty, seed: run.seed, custom }, tried.length)} loginHref={guest.loginHref} />;
  }
  if (phase === "done" && result && run) {
    return <ArenaResults game={game} title={title} result={result} sessionId={run.id} daily={!!run.daily} onAgain={daily ? null : () => { setResult(null); setRun(null); void start(); }} />;
  }
  if ((phase === "countdown" || phase === "playing" || phase === "sending") && run) {
    return <Play key={run.id} run={run} game={game} title={title} custom={custom} scoring={scoring} phase={phase} onPlaying={playing} onEnd={(answers) => finish(run.id, answers)} />;
  }

  // ---------- Setup ----------
  return (
    <main id="main" className="mx-auto block w-[min(640px,calc(100%-32px))] py-6 animate-arena-in">
      <Link href="/arena" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-(--a-muted) hover:text-(--a-text)"><ArrowLeft className="size-4" /> Brain Arena</Link>
      <div className="mt-3 overflow-hidden rounded-2xl border border-(--a-line) bg-(--a-panel)">
        <div className="relative p-6" style={{ background: `radial-gradient(120% 140% at 100% 0%, color-mix(in oklab, ${accent} 18%, transparent), transparent 60%)` }}>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">{daily ? "Daily Challenge" : "Game setup"}</p>
          <h1 className="mt-2 text-[clamp(26px,6vw,36px)] font-extrabold leading-tight tracking-[-0.03em]">{title}</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-(--a-muted)">{blurb}</p>
          {best !== null && best > 0 && <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-(--a-soft) px-3 py-1 text-[13px] font-semibold"><Trophy className="size-3.5 text-(--a-gold)" /> Your best: {best}</p>}
        </div>
        <div className="grid gap-5 border-t border-(--a-line) p-6">
          {guest && (
            <p className="rounded-xl border border-primary/25 bg-primary/6 px-4 py-3 text-[14px] leading-relaxed">
              <b>Try {GUEST_QUESTIONS} questions free, no login.</b> Then log in once to play full games, save your scores and XP, and get on the leaderboard.
            </p>
          )}
          {daily ? (
            <ul className="grid gap-2 text-[15px] text-(--a-muted)">
              <li>• Same questions for everyone today, {DIFFICULTY_LABEL[daily.difficulty].toLowerCase()} level.</li>
              <li>• {daily.duration} seconds, {FORMAT_LABEL[daily.format].toLowerCase()}. The timer can&apos;t be paused.</li>
              <li>• <b className="text-(--a-text)">One official attempt.</b> Your score goes on today&apos;s Daily board, with bonus XP.</li>
            </ul>
          ) : (
            <>
              <Choice label="Difficulty" value={difficulty} onChange={setDifficulty} items={options.difficulties.map((d) => [d, DIFFICULTY_LABEL[d]])} hidden={options.difficulties.length < 2} />
              <Choice label="Time" value={duration} onChange={setDuration} items={options.durations.map((d) => [d, `${d}s`])} />
              <Choice label="Answer by" value={format} onChange={setFormat} items={options.formats.map((f) => [f, FORMAT_LABEL[f]])} hidden={options.formats.length < 2} />
              <Choice label="Questions" value={count} onChange={setCount} items={options.counts.map((c) => [c, c === 0 ? "Until time's up" : String(c)])} hidden={!!guest} />
            </>
          )}
          <ScoringHelp rules={scoring} />
          {error && <p role="alert" className="rounded-xl bg-(--a-bad)/12 px-4 py-3 text-sm font-semibold text-(--a-bad)">{error}</p>}
          <button type="button" onClick={start} className="h-14 rounded-xl bg-primary text-[17px] font-extrabold text-primary-foreground shadow-cta transition hover:brightness-108 active:scale-[0.98]">
            {daily ? "Start official attempt" : guest ? `Try ${GUEST_QUESTIONS} questions free` : "Start game"}
          </button>
          <p className="hidden text-center text-xs text-(--a-muted) pointer-fine:block">Keyboard: type, <kbd className="rounded bg-(--a-soft) px-1">Enter</kbd> to submit, <kbd className="rounded bg-(--a-soft) px-1">Esc</kbd> to skip{format === "MCQ" ? ", 1–4 to choose" : ""}.</p>
        </div>
      </div>
    </main>
  );
}

function ScoringHelp({ rules: r }: { rules: Scoring }) {
  const n = (x: number) => (x < 0 ? `−${-x}` : `+${x}`);
  return (
    <details className="rounded-xl border border-(--a-line) bg-(--a-bg)/50 px-4 py-3 text-sm text-(--a-muted)">
      <summary className="cursor-pointer font-semibold text-(--a-text)">How scoring works</summary>
      <ul className="mt-2 grid gap-1">
        <li>Right {n(r.correct)}, wrong {n(r.wrong)}, skip 0.</li>
        <li>Answer fast for up to {n(r.speedMax)} speed bonus.</li>
        <li>5 right in a row {n(r.bonus5)}, 10 in a row {n(r.bonus10)}.</li>
        <li>Accuracy beats blind speed: a wrong answer costs more than a skip.</li>
      </ul>
    </details>
  );
}

function Choice<T extends string | number>({ label, value, onChange, items, hidden }: { label: string; value: T; onChange: (v: T) => void; items: [T, string][]; hidden?: boolean }) {
  if (hidden) return null;
  return (
    <fieldset>
      <legend className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-(--a-muted)">{label}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map(([v, l]) => (
          <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`min-h-11 rounded-lg border px-2 py-2 text-[14px] font-bold transition ${value === v ? "border-(--a-cyan) bg-(--a-cyan)/12 text-(--a-text)" : "border-(--a-line) bg-(--a-panel-2) text-(--a-muted) hover:text-(--a-text)"}`}>
            {l}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

// ---------- The live game ----------
function Play({ run, game, title, custom, scoring, phase, onPlaying, onEnd }: { run: Running; game: string; title: string; custom: CustomSet | null; scoring: Scoring; phase: Phase; onPlaying: () => void; onEnd: (a: Answer[]) => void }) {
  const deck = useMemo(() => createDeck({ game, difficulty: run.difficulty, seed: run.seed, custom }), [game, run.difficulty, run.seed, custom]);
  const [q, setQ] = useState<Question | null>(null);
  const [count, setCount] = useState(3);
  const [left, setLeft] = useState(run.duration * 1000);
  const [input, setInput] = useState("");
  const [flash, setFlash] = useState<Flash>(null);
  const [stats, setStats] = useState({ score: 0, right: 0, wrong: 0, skipped: 0, run: 0, best: 0 });
  const answers = useRef<Answer[]>([]);
  const endAt = useRef(0);
  const qStart = useRef(0);
  const runRef = useRef(0);
  const scoreRef = useRef(0);
  const ended = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const touch = useTouch();
  const options = useMemo(() => (q && (run.format === "MCQ" || q.choices) ? optionsFor(q, run.seed) : null), [q, run.format, run.seed]);

  // 3, 2, 1, go. The game clock starts with the first question.
  useEffect(() => {
    if (count <= 0) return;
    const t = setTimeout(() => {
      if (count === 1) {
        endAt.current = performance.now() + run.duration * 1000;
        qStart.current = performance.now();
        setQ(deck.next());
        onPlaying();
      }
      setCount((c) => c - 1);
    }, 800);
    return () => clearTimeout(t);
  }, [count, deck, run.duration, onPlaying]);

  const end = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    const n = answers.current.length;
    track("question_answered", String(n - answers.current.filter((a) => a.given === null).length));
    onEnd(answers.current);
  }, [onEnd]);

  // The countdown. It never pauses; the server also checks the time.
  useEffect(() => {
    if (!q || ended.current) return;
    const id = setInterval(() => {
      const ms = endAt.current - performance.now();
      setLeft(ms);
      if (ms <= 0) end();
    }, 100);
    return () => clearInterval(id);
  }, [q, end]);

  const submit = useCallback((given: string | null) => {
    if (!q || flash || ended.current) return;
    if (given !== null && !given.trim()) return;
    const ms = Math.round(performance.now() - qStart.current);
    answers.current.push({ i: q.i, given, ms });
    const skipped = given === null;
    const ok = !skipped && grade(q, given);
    const r = scoreAnswer(scoring, ok, skipped, ms, q.complexity, runRef.current);
    runRef.current = r.run;
    scoreRef.current = scoreRef.current + r.points;
    setStats((s) => ({ score: Math.max(0, scoreRef.current), right: s.right + (ok ? 1 : 0), wrong: s.wrong + (!ok && !skipped ? 1 : 0), skipped: s.skipped + (skipped ? 1 : 0), run: r.run, best: Math.max(s.best, r.run) }));
    if (skipped) track("question_skipped", game);
    const next = () => {
      setFlash(null);
      setInput("");
      if (run.count > 0 && answers.current.length >= run.count) return end();
      setQ(deck.next());
      qStart.current = performance.now();
      inputRef.current?.focus();
    };
    if (skipped) return next();
    setFlash({ ok, answer: q.display });
    setTimeout(next, ok ? 260 : 650);
  }, [q, flash, run.count, deck, end, game, scoring]);

  // Keyboard: digits go to the box; Enter submits; Esc skips; 1–4 pick a choice.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!q || ended.current) return;
      if (e.key === "Escape") { e.preventDefault(); submit(null); return; }
      if (options && /^[1-4]$/.test(e.key) && options[Number(e.key) - 1]) { e.preventDefault(); submit(options[Number(e.key) - 1]); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [q, options, submit]);

  if (count > 0) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="text-center">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-(--a-muted)">{title}</p>
          <div key={count} className="mt-4 text-[120px] font-black leading-none tabular-nums animate-arena-count" style={{ color: "var(--primary)" }}>{count}</div>
        </div>
      </div>
    );
  }
  if (phase === "sending") {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <div className="mx-auto size-12 animate-spin rounded-full border-4 border-(--a-line) border-t-(--a-cyan)" />
          <p className="mt-5 text-lg font-bold">Time! Checking your answers…</p>
        </div>
      </div>
    );
  }
  if (!q) return null;

  const total = run.duration * 1000;
  const frac = Math.max(0, Math.min(1, left / total));
  const low = left < 10_000;
  const done = stats.right + stats.wrong + stats.skipped;
  const progress = run.count > 0 ? done / run.count : 1 - frac;

  return (
    <div className="mx-auto flex min-h-dvh w-[min(720px,100%)] flex-col px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3">
      {/* Top: game, timer, score, streak */}
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold text-(--a-muted)">{title}{run.daily ? " · Daily" : ""}</p>
          <p className="text-[26px] font-black leading-none tabular-nums" aria-label={`Score ${stats.score}`}>{stats.score}</p>
        </div>
        <div className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-extrabold tabular-nums ${stats.run >= 3 ? "bg-(--a-gold)/15 text-(--a-gold)" : "bg-(--a-soft) text-(--a-muted)"}`} title="Answers right in a row">
          <Flame className="size-4" /> {stats.run}
        </div>
        <TimerRing frac={frac} low={low} label={fmtTime(left)} />
      </header>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-(--a-soft)" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${progress * 100}%`, background: "linear-gradient(90deg, var(--a-blue), var(--a-violet))" }} />
      </div>

      {/* Middle: the question */}
      <main id="main" className="flex flex-1 flex-col justify-center py-4">
        <div key={q.i} className={`relative rounded-2xl border bg-(--a-panel) px-5 py-8 text-center animate-arena-in ${flash ? (flash.ok ? "border-(--a-ok) animate-arena-ok" : "border-(--a-bad) animate-arena-bad") : "border-(--a-line)"}`}>
          <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-(--a-muted)">Q{done + 1}{run.count ? ` of ${run.count}` : ""}{game === "mixed" ? "" : ` · ${q.topic}`}</p>
          <p className="mt-3 break-words font-extrabold leading-tight tracking-[-0.02em] tabular-nums" style={{ fontSize: q.text.length > 40 ? "clamp(20px,5vw,28px)" : q.text.length > 18 ? "clamp(26px,7vw,40px)" : "clamp(38px,11vw,64px)" }}>{q.text}</p>
          {flash && (
            <p className={`mt-3 text-[15px] font-bold ${flash.ok ? "text-(--a-ok)" : "text-(--a-bad)"}`} aria-live="assertive">{flash.ok ? "Correct!" : `Answer: ${flash.answer}`}</p>
          )}
        </div>

        {options ? (
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            {options.map((o, k) => (
              <button key={o + k} type="button" disabled={!!flash} onClick={() => submit(o)} className="flex min-h-16 items-center gap-2 rounded-xl border border-(--a-line) bg-(--a-panel-2) px-3 text-left text-[clamp(17px,4.5vw,22px)] font-extrabold tabular-nums transition hover:border-(--a-cyan) active:scale-[0.98] disabled:opacity-70">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-(--a-soft) text-xs text-(--a-muted)">{k + 1}</span> {o}
              </button>
            ))}
          </div>
        ) : (
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(input); }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value.replace(/[^\d.\-−/a-zA-Z ]/g, "").slice(0, 24))}
              readOnly={touch}
              inputMode={touch ? "none" : "text"}
              autoFocus={!touch}
              autoComplete="off"
              aria-label="Your answer"
              placeholder="Answer"
              className="h-14 min-w-0 flex-1 rounded-xl border border-(--a-line) bg-(--a-bg) px-4 text-center text-[24px] font-extrabold tabular-nums text-(--a-text) outline-none placeholder:text-(--a-muted)/60 focus:border-(--a-cyan)"
            />
            {!touch && <button disabled={!!flash} className="h-14 rounded-xl bg-(--a-blue) px-6 text-[16px] font-extrabold text-white disabled:opacity-60">Submit</button>}
          </form>
        )}
      </main>

      {/* Bottom: counts, difficulty, skip, keypad on phones */}
      <div className="flex items-center justify-between gap-2 text-[13px] font-bold">
        <span className="text-(--a-ok)">✓ {stats.right}</span>
        <span className="text-(--a-bad)">✗ {stats.wrong}</span>
        <span className="text-(--a-muted)">{DIFFICULTY_LABEL[run.difficulty]}</span>
        <button type="button" onClick={() => submit(null)} disabled={!!flash} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-(--a-muted) hover:text-(--a-text)"><SkipForward className="size-4" /> Skip</button>
      </div>
      {touch && !options && <Keypad onKey={(k) => setInput((v) => (k === "back" ? v.slice(0, -1) : (v + k).slice(0, 24)))} onSubmit={() => submit(input)} disabled={!!flash} />}
    </div>
  );
}

function TimerRing({ frac, low, label }: { frac: number; low: boolean; label: string }) {
  const R = 22, C = 2 * Math.PI * R;
  return (
    <div className="relative size-14 shrink-0" role="timer" aria-label={`${label} seconds left`}>
      <svg viewBox="0 0 56 56" className="size-14 -rotate-90">
        <circle cx="28" cy="28" r={R} fill="none" stroke="var(--a-line)" strokeWidth="5" />
        <circle cx="28" cy="28" r={R} fill="none" stroke={low ? "var(--a-bad)" : "var(--a-text)"} strokeWidth="5" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} style={{ transition: "stroke-dashoffset 0.1s linear" }} />
      </svg>
      <span className={`absolute inset-0 grid place-items-center text-[17px] font-black tabular-nums ${low ? "text-(--a-bad)" : ""}`}><Timer className="sr-only" />{label}</span>
    </div>
  );
}

function Keypad({ onKey, onSubmit, disabled }: { onKey: (k: string) => void; onSubmit: () => void; disabled: boolean }) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "−", "0", "."];
  const press = (k: string) => { if (!disabled) onKey(k === "−" ? "-" : k); };
  return (
    <div className="mt-2 grid grid-cols-4 gap-2" aria-label="Number keys">
      {keys.map((k, i) => (
        <button key={k} type="button" onClick={() => press(k)} className="h-[52px] rounded-xl bg-(--a-panel-2) text-[22px] font-bold tabular-nums active:bg-(--a-line)" style={{ gridColumn: `${(i % 3) + 1}`, gridRow: `${Math.floor(i / 3) + 1}` }}>{k}</button>
      ))}
      <button type="button" onClick={() => press("back")} aria-label="Delete" className="grid h-[52px] place-items-center rounded-xl bg-(--a-panel-2) active:bg-(--a-line)" style={{ gridColumn: 4, gridRow: 1 }}><Delete className="size-6" /></button>
      <button type="button" onClick={() => press("/")} aria-label="Fraction slash" className="h-[52px] rounded-xl bg-(--a-panel-2) text-[22px] font-bold active:bg-(--a-line)" style={{ gridColumn: 4, gridRow: 2 }}>/</button>
      <button type="button" onClick={onSubmit} disabled={disabled} className="rounded-xl bg-(--a-blue) text-[17px] font-extrabold text-white active:brightness-110 disabled:opacity-60" style={{ gridColumn: 4, gridRow: "3 / span 2" }}><Zap className="mx-auto size-5" />Go</button>
    </div>
  );
}

// Phones get the on-screen keypad (and no system keyboard covering the question).
function useTouch() {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(pointer: coarse)");
    const on = () => setTouch(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return touch;
}

function pickAllowed<T>(want: T | undefined, allowed: T[], fallback?: T): T {
  if (want !== undefined && allowed.includes(want)) return want;
  if (fallback !== undefined && allowed.includes(fallback)) return fallback;
  return allowed[0];
}


// After a visitor's free questions: how they did, and the way in.
function GuestGate({ title, answers, questions, loginHref }: { title: string; answers: Answer[]; questions: Question[]; loginHref: string }) {
  const right = answers.filter((a, k) => questions[k] && grade(questions[k], a.given)).length;
  return (
    <main id="main" className="mx-auto block w-[min(560px,calc(100%-32px))] py-10 animate-arena-in">
      <div className="overflow-hidden rounded-2xl border border-(--a-line) bg-(--a-panel) text-center shadow-[0_30px_60px_-40px_rgb(80_20_0/0.45)]">
        <div className="px-6 pb-6 pt-8" style={{ background: "radial-gradient(120% 120% at 50% 0%, color-mix(in oklab, var(--primary) 12%, transparent), transparent 65%)" }}>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-(--a-muted)">{title}</p>
          <p className="mt-3 text-[clamp(44px,12vw,64px)] font-black leading-none tabular-nums">{right}/{answers.length}</p>
          <p className="mt-2 text-[16px] font-bold">{right === answers.length && answers.length ? "Perfect start!" : right ? "Nice start!" : "Warm-up done!"}</p>
        </div>
        <ul className="grid gap-2 border-t border-(--a-line) p-5 text-left">
          {answers.map((a, k) => {
            const q = questions[k];
            if (!q) return null;
            const ok = grade(q, a.given);
            return (
              <li key={k} className={`rounded-xl border px-4 py-3 ${a.given === null ? "border-(--a-line)" : ok ? "border-(--a-ok)/40" : "border-(--a-bad)/40"}`}>
                <p className="text-[17px] font-extrabold">{q.text}</p>
                <p className="mt-0.5 text-[14px]">{a.given === null ? <span className="text-(--a-muted)">Skipped · answer {q.display}</span> : ok ? <span className="font-bold text-(--a-ok)">✓ {a.given}</span> : <><span className="font-bold text-(--a-bad)">✗ {a.given}</span> <span className="text-(--a-muted)">· answer</span> <b>{q.display}</b></>}</p>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-(--a-line) p-6">
          <p className="text-[18px] font-extrabold tracking-[-0.01em]">Log in to keep playing</p>
          <p className="mt-1.5 text-[14px] leading-relaxed text-(--a-muted)">Full timed games, all 8 categories, the Daily Challenge, XP, streaks and the leaderboard. Log in once with your mobile number; you stay logged in.</p>
          <Link href={loginHref} className="mt-5 flex h-13 items-center justify-center rounded-xl bg-primary text-[16px] font-extrabold text-primary-foreground shadow-cta transition hover:brightness-108">Log in &amp; keep playing</Link>
          <Link href="/arena" className="mt-3 inline-block text-[14px] font-semibold text-(--a-muted) hover:text-(--a-text)">Back to Brain Arena</Link>
        </div>
      </div>
    </main>
  );
}
