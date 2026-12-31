"use server";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { allow } from "@/lib/rate-limit";
import { trackServer } from "@/lib/analytics-server";
import { finishSession, startSession, type FinishResult, type StartInput, type StartResult } from "@/lib/arena/server";

// Brain Arena: a game is one start (the server picks the seed and notes the start time) and one
// finish (the server grades everything). Nothing in between: questions come from the seed.
export async function startArena(input: StartInput): Promise<StartResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Log in to play." };
  if (!(await allow(`arena-start:${user.id}`, 90, 3600))) return { ok: false, error: "That's a lot of games! Take a short break and come back." };
  const res = await startSession(user.id, (await getSettings()).arena, {
    game: String(input?.game ?? ""), difficulty: String(input?.difficulty ?? ""), duration: Number(input?.duration), format: String(input?.format ?? ""), count: Number(input?.count), daily: !!input?.daily,
  });
  if (res.ok) await trackServer(res.daily ? "daily_challenge_started" : "game_started", user.id, `${res.game} ${res.difficulty}`);
  return res;
}

export async function finishArena(id: string, answers: unknown): Promise<FinishResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You were logged out. Log in and play again." };
  if (typeof id !== "string" || id.length > 40) return { ok: false, error: "Game not found." };
  const res = await finishSession(user.id, (await getSettings()).arena, id, answers);
  if (res.ok) {
    await trackServer("game_completed", user.id, `${res.score} pts, ${res.accuracy}%`);
    if (res.personalBest) await trackServer("personal_best_achieved", user.id, String(res.score));
    if (res.dailyRank !== null) await trackServer("daily_challenge_completed", user.id, `rank ${res.dailyRank}`);
  }
  return res;
}
