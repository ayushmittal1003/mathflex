"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getSettings, saveSetting } from "@/lib/settings";
import { bool, int, str } from "@/lib/form";
import { COUNTS, DIFFICULTIES, DURATIONS, FORMATS, GAME_IDS, gameConfig, type ArenaSettings, type CustomSet, type Difficulty, type Format, type GameId } from "@/lib/arena/catalog";

const done = (q: string) => {
  revalidatePath("/arena", "layout");
  revalidatePath("/admin/arena");
  redirect(`/admin/arena?${q}`);
};
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

// Games, options, scoring, XP and the Daily Challenge. Each game keeps at least one choice per option.
export async function saveArenaSettings(form: FormData) {
  const me = await requireStaff("arena");
  const cur = (await getSettings()).arena;
  const games = { ...cur.games };
  for (const g of GAME_IDS) {
    const pick = <T extends string | number>(key: string, all: readonly T[], keep: T[]) => {
      const chosen = all.filter((v) => form.get(`${g}.${key}.${v}`) === "on");
      return chosen.length ? chosen : keep;
    };
    games[g] = {
      enabled: bool(form, `${g}.enabled`),
      title: str(form, `${g}.title`).slice(0, 60) || cur.games[g].title,
      blurb: str(form, `${g}.blurb`).slice(0, 160) || cur.games[g].blurb,
      difficulties: pick<Difficulty>("d", DIFFICULTIES, cur.games[g].difficulties),
      durations: pick<number>("t", DURATIONS, cur.games[g].durations),
      formats: pick<Format>("f", FORMATS, cur.games[g].formats),
      counts: pick<number>("n", COUNTS, cur.games[g].counts),
    };
  }
  const dailyGame = str(form, "daily.game") as GameId;
  const arena: ArenaSettings = {
    ...cur,
    enabled: bool(form, "enabled"),
    games,
    scoring: {
      correct: clamp(int(form, "s.correct", cur.scoring.correct), 1, 100),
      wrong: clamp(int(form, "s.wrong", cur.scoring.wrong), -100, 0),
      bonus5: clamp(int(form, "s.bonus5", cur.scoring.bonus5), 0, 200),
      bonus10: clamp(int(form, "s.bonus10", cur.scoring.bonus10), 0, 400),
      speedMax: clamp(int(form, "s.speedMax", cur.scoring.speedMax), 0, 50),
    },
    xp: {
      complete: clamp(int(form, "x.complete", cur.xp.complete), 0, 500),
      perCorrect: clamp(int(form, "x.perCorrect", cur.xp.perCorrect), 0, 50),
      personalBest: clamp(int(form, "x.personalBest", cur.xp.personalBest), 0, 500),
      daily: clamp(int(form, "x.daily", cur.xp.daily), 0, 500),
      dailyHighAccuracy: clamp(int(form, "x.dailyHighAccuracy", cur.xp.dailyHighAccuracy), 0, 500),
      sessionCap: clamp(int(form, "x.sessionCap", cur.xp.sessionCap), 10, 2000),
      dailySessions: clamp(int(form, "x.dailySessions", cur.xp.dailySessions), 1, 200),
    },
    daily: {
      enabled: bool(form, "daily.enabled"),
      game: gameConfig(cur, dailyGame) ? dailyGame : cur.daily.game,
      difficulty: (DIFFICULTIES as readonly string[]).includes(str(form, "daily.difficulty")) ? (str(form, "daily.difficulty") as Difficulty) : cur.daily.difficulty,
      duration: (DURATIONS as readonly number[]).includes(int(form, "daily.duration")) ? int(form, "daily.duration") : cur.daily.duration,
      format: (FORMATS as readonly string[]).includes(str(form, "daily.format")) ? (str(form, "daily.format") as Format) : cur.daily.format,
    },
  };
  await saveSetting("arena", arena);
  await audit(me, "settings.update", `Brain Arena settings saved (${arena.enabled ? "on" : "off"}; ${GAME_IDS.filter((g) => games[g].enabled).length} games on)`, { entity: "settings" });
  done("saved=1");
}

// A custom question set: one question per line, "question | answer | choice; choice; choice | explanation".
export async function saveArenaSet(form: FormData) {
  const me = await requireStaff("arena");
  const cur = (await getSettings()).arena;
  const id = str(form, "id") || randomBytes(4).toString("hex");
  const errors: string[] = [];
  const questions: CustomSet["questions"] = [];
  str(form, "questions").split(/\r?\n/).forEach((line, n) => {
    if (!line.trim()) return;
    const [q = "", a = "", choices = "", explain = ""] = line.split("|").map((x) => x.trim());
    const opts = choices ? choices.split(";").map((c) => c.trim()).filter(Boolean) : [];
    if (!q || !a) return errors.push(`line ${n + 1}: needs a question and an answer`);
    if (opts.length && !opts.includes(a)) return errors.push(`line ${n + 1}: the answer must be one of the choices`);
    if (opts.length === 1) return errors.push(`line ${n + 1}: give at least 2 choices, or none`);
    questions.push({ q: q.slice(0, 200), a: a.slice(0, 40), choices: opts.slice(0, 6).map((c) => c.slice(0, 40)), explain: explain.slice(0, 300) });
  });
  if (errors.length) return done(`setError=${encodeURIComponent(errors.slice(0, 5).join("; "))}&edit=${id}`);
  if (!questions.length) return done(`setError=${encodeURIComponent("Add at least one question.")}&edit=${id}`);
  const set: CustomSet = { id, title: str(form, "title").slice(0, 60) || "Custom set", blurb: str(form, "blurb").slice(0, 160), enabled: bool(form, "enabled"), questions: questions.slice(0, 500) };
  const sets = cur.customSets.some((s) => s.id === id) ? cur.customSets.map((s) => (s.id === id ? set : s)) : [...cur.customSets, set].slice(0, 30);
  await saveSetting("arena", { ...cur, customSets: sets });
  await audit(me, "settings.update", `Brain Arena set "${set.title}" saved (${set.questions.length} questions)`, { entity: "settings" });
  done("saved=set");
}

export async function deleteArenaSet(id: string) {
  const me = await requireStaff("arena");
  const cur = (await getSettings()).arena;
  const set = cur.customSets.find((s) => s.id === id);
  if (!set) return done("");
  await saveSetting("arena", { ...cur, customSets: cur.customSets.filter((s) => s.id !== id), daily: cur.daily.game === `c-${id}` ? { ...cur.daily, game: "mixed" } : cur.daily });
  await audit(me, "settings.update", `Brain Arena set "${set.title}" deleted`, { entity: "settings" });
  done("saved=deleted");
}
