// Brain Arena: games, options, levels and badges. Shared by the browser and the server.

export const GAME_IDS = ["speed", "multiply", "powers", "bodmas", "ninja", "fraction", "algebra", "mixed"] as const;
export type BuiltInGame = (typeof GAME_IDS)[number];
// Admin-made question sets are games too: "c-<set id>".
export type GameId = BuiltInGame | `c-${string}`;
export const isBuiltIn = (g: string): g is BuiltInGame => (GAME_IDS as readonly string[]).includes(g);

export const DIFFICULTIES = ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { BEGINNER: "Beginner", INTERMEDIATE: "Intermediate", ADVANCED: "Advanced", EXPERT: "Expert" };
export const diffIndex = (d: Difficulty) => DIFFICULTIES.indexOf(d);

export const DURATIONS = [30, 60, 90, 120] as const;
export const FORMATS = ["INPUT", "MCQ"] as const;
export type Format = (typeof FORMATS)[number];
export const FORMAT_LABEL: Record<Format, string> = { INPUT: "Type the answer", MCQ: "Multiple choice" };
// 0 means "as many as you can before the timer ends".
export const COUNTS = [10, 20, 30, 0] as const;
export const countLabel = (n: number) => (n === 0 ? "Unlimited" : `${n} questions`);

export type GameInfo = { title: string; blurb: string; level: string; accent: string; glyph: string };
export const GAMES: Record<BuiltInGame, GameInfo> = {
  speed: { title: "Speed Arithmetic", blurb: "Add, subtract, multiply and divide against the clock.", level: "Warm-up to Expert", accent: "#38BDF8", glyph: "+−" },
  multiply: { title: "Multiplication Master", blurb: "Tables to 30, near-100 tricks, numbers ending in 5.", level: "Core skill", accent: "#818CF8", glyph: "×" },
  powers: { title: "Squares, Cubes & Roots", blurb: "Squares to 50, cubes to 30 and their roots.", level: "Memory + speed", accent: "#A78BFA", glyph: "x²" },
  bodmas: { title: "BODMAS Battle", blurb: "Brackets, powers, negatives and fractions, in the right order.", level: "Precision", accent: "#F472B6", glyph: "( )" },
  ninja: { title: "Number Ninja", blurb: "Sequences, remainders, primes and missing numbers.", level: "Reasoning", accent: "#34D399", glyph: "∴" },
  fraction: { title: "Fraction & Percentage Sprint", blurb: "Fractions, decimals, percentages and ratios.", level: "Number sense", accent: "#FBBF24", glyph: "%" },
  algebra: { title: "Algebra Reflex", blurb: "Equations, identities, surds, indices and logs.", level: "JEE basics", accent: "#22D3EE", glyph: "x=" },
  mixed: { title: "Brain Arena: Mixed", blurb: "Every category, shuffled. You never know what's next.", level: "The full test", accent: "#F97316", glyph: "∞" },
};

// ---------- Player levels (from Brain Arena XP) ----------
export const LEVELS = [
  { level: 1, title: "Rookie", xp: 0 },
  { level: 2, title: "Quick Thinker", xp: 300 },
  { level: 3, title: "Calculator Crusher", xp: 900 },
  { level: 4, title: "Math Warrior", xp: 2000 },
  { level: 5, title: "Brain Master", xp: 4000 },
  { level: 6, title: "Math Genius", xp: 7500 },
  { level: 7, title: "Arena Champion", xp: 12500 },
  { level: 8, title: "Grandmaster", xp: 20000 },
] as const;

export function arenaLevel(xp: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].xp) i++;
  const cur = LEVELS[i];
  const next = LEVELS[i + 1];
  return { ...cur, next: next ?? null, progress: next ? (xp - cur.xp) / (next.xp - cur.xp) : 1, toNext: next ? next.xp - xp : 0 };
}

// ---------- Result label from accuracy ----------
export function classify(accuracy: number) {
  if (accuracy > 95) return "Brain Master";
  if (accuracy >= 85) return "Math Warrior";
  if (accuracy >= 70) return "Sharp Mind";
  if (accuracy >= 50) return "Good Attempt";
  return "Keep Practising";
}

// ---------- Achievements ----------
// Stored as Badge rows (the site's badge system). STREAK_7 is the site-wide 7-day streak badge.
export const ARENA_BADGES = [
  { code: "ARENA_FIRST", name: "First Game", emoji: "🎮", description: "Finished your first Brain Arena game", color: "#38BDF8" },
  { code: "ARENA_100", name: "Century", emoji: "💯", description: "100 correct answers in Brain Arena", color: "#818CF8" },
  { code: "ARENA_RUN10", name: "On a Roll", emoji: "🔥", description: "10 correct answers in a row", color: "#F97316" },
  { code: "ARENA_95", name: "Sharpshooter", emoji: "🎯", description: "95%+ accuracy in a game of 10+ answers", color: "#34D399" },
  { code: "ARENA_SPEED", name: "Speed Demon", emoji: "⚡", description: "15+ correct answers averaging under 2.5 seconds", color: "#FBBF24" },
  { code: "STREAK_7", name: "On Fire", emoji: "🔥", description: "7-day learning streak", color: "#FB923C" },
  { code: "ARENA_PERFECT", name: "Perfect Round", emoji: "✨", description: "10+ answers, every one right, none skipped", color: "#E879F9" },
  { code: "ARENA_DAILY", name: "Daily Challenge Champion", emoji: "👑", description: "90%+ accuracy in a Daily Challenge", color: "#FACC15" },
] as const;

// ---------- Defaults the admin can change (Admin → Brain Arena) ----------
export type GameConfig = { enabled: boolean; title: string; blurb: string; difficulties: Difficulty[]; durations: number[]; formats: Format[]; counts: number[] };
export type Scoring = { correct: number; wrong: number; bonus5: number; bonus10: number; speedMax: number };
export type XpRules = { complete: number; perCorrect: number; personalBest: number; daily: number; dailyHighAccuracy: number; sessionCap: number; dailySessions: number };
export type CustomSet = { id: string; title: string; blurb: string; enabled: boolean; questions: { q: string; a: string; choices: string[]; explain: string }[] };
export type DailyConfig = { enabled: boolean; game: GameId; difficulty: Difficulty; duration: number; format: Format };

export const defaultGameConfig = (g: BuiltInGame): GameConfig => ({
  enabled: true,
  title: GAMES[g].title,
  blurb: GAMES[g].blurb,
  difficulties: [...DIFFICULTIES],
  durations: [...DURATIONS],
  formats: [...FORMATS],
  counts: [...COUNTS],
});

export const DEFAULT_ARENA = {
  enabled: true,
  games: Object.fromEntries(GAME_IDS.map((g) => [g, defaultGameConfig(g)])) as Record<BuiltInGame, GameConfig>,
  scoring: { correct: 10, wrong: -3, bonus5: 10, bonus10: 25, speedMax: 5 } as Scoring,
  xp: { complete: 10, perCorrect: 1, personalBest: 15, daily: 30, dailyHighAccuracy: 20, sessionCap: 120, dailySessions: 20 } as XpRules,
  daily: { enabled: true, game: "mixed", difficulty: "INTERMEDIATE", duration: 60, format: "INPUT" } as DailyConfig,
  customSets: [] as CustomSet[],
};
export type ArenaSettings = typeof DEFAULT_ARENA;

// The options a game offers, checked against what the server allows (never trust the browser's pick).
export function gameConfig(arena: ArenaSettings, game: string): (GameConfig & { custom?: CustomSet }) | null {
  if (isBuiltIn(game)) return arena.games[game] ?? defaultGameConfig(game);
  if (game.startsWith("c-")) {
    const set = arena.customSets.find((s) => `c-${s.id}` === game);
    if (!set) return null;
    // A custom set has its own questions, so difficulty doesn't apply.
    return { enabled: set.enabled && set.questions.length > 0, title: set.title, blurb: set.blurb, difficulties: ["INTERMEDIATE"], durations: [...DURATIONS], formats: set.questions.every((q) => q.choices.length >= 2) ? [...FORMATS] : ["INPUT"], counts: [...COUNTS], custom: set };
  }
  return null;
}
