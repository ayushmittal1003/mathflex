import type { Scoring } from "./catalog";

// One answer as the game records it. `given` null = skipped. `ms` = time spent on that question.
export type Answer = { i: number; given: string | null; ms: number };
export type ScoredAnswer = Answer & { correct: boolean; skipped: boolean; points: number; bonus: number; speed: number; run: number };

export type Totals = {
  score: number; correct: number; wrong: number; skipped: number; attempted: number;
  accuracy: number; // % of answered (not skipped) questions that were right
  bestRun: number; avgMs: number; fastestMs: number | null;
};

// Time allowed per question before the speed bonus runs out, by how much work it takes.
export const speedWindowMs = (complexity: number) => 2500 + 1500 * complexity;

// The scoring rules, in one place:
//   right +correct, wrong +wrong (negative), skipped 0
//   speed bonus up to speedMax for a right answer, shrinking to 0 over the question's time window
//   every 5th right answer in a row +bonus5, every 10th +bonus10 (flat bonuses: no multipliers)
//   a skip or a wrong answer ends the run; the total never goes below 0
export function scoreAnswer(rules: Scoring, correct: boolean, skipped: boolean, ms: number, complexity: number, runBefore: number) {
  if (skipped) return { points: 0, bonus: 0, speed: 0, run: 0 };
  if (!correct) return { points: rules.wrong, bonus: 0, speed: 0, run: 0 };
  const run = runBefore + 1;
  const speed = Math.max(0, Math.round(rules.speedMax * (1 - ms / speedWindowMs(complexity))));
  const bonus = run % 10 === 0 ? rules.bonus10 : run % 5 === 0 ? rules.bonus5 : 0;
  return { points: rules.correct + speed + bonus, bonus, speed, run };
}

export function totals(scored: ScoredAnswer[]): Totals {
  const correct = scored.filter((a) => a.correct).length;
  const skipped = scored.filter((a) => a.skipped).length;
  const wrong = scored.length - correct - skipped;
  const answered = correct + wrong;
  const rightTimes = scored.filter((a) => a.correct).map((a) => a.ms);
  const allTimes = scored.filter((a) => !a.skipped).map((a) => a.ms);
  return {
    score: Math.max(0, scored.reduce((s, a) => s + a.points, 0)),
    correct, wrong, skipped, attempted: scored.length,
    accuracy: answered ? Math.round((correct / answered) * 1000) / 10 : 0,
    bestRun: scored.reduce((m, a) => Math.max(m, a.run), 0),
    avgMs: allTimes.length ? Math.round(allTimes.reduce((s, t) => s + t, 0) / allTimes.length) : 0,
    fastestMs: rightTimes.length ? Math.min(...rightTimes) : null,
  };
}
