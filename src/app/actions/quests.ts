"use server";
import { revalidatePath } from "next/cache";
import { getCurrentUser, getImpersonator } from "@/lib/auth";
import { isStaff } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { claimQuestXp, QUESTS, type QuestKey } from "@/lib/quests";
import { grantBadge } from "@/lib/gamification";
import { db } from "@/lib/db";

export type QuestClaim = { ok: true; xp: number; badge: { name: string; emoji: string } | null } | { ok: false; error: string };

// The page only shows the button; the server re-checks that the quest is really finished.
export async function claimQuest(key: string): Promise<QuestClaim> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in." };
  if (isStaff(user.role) || (await getImpersonator())) return { ok: false, error: "Only students can claim quests." };
  const settings = await getSettings();
  if (!settings.features.quests) return { ok: false, error: "Quests are turned off." };
  if (!QUESTS.some((q) => q.key === key)) return { ok: false, error: "That quest doesn't exist." };
  const res = await claimQuestXp(user.id, key as QuestKey, settings.arena.enabled);
  if (!res.ok) return res;
  const after = await db.user.findUnique({ where: { id: user.id }, select: { xp: true } });
  const badge = after && after.xp >= 5000 ? await grantBadge(user.id, "XP_5000") : null;
  revalidatePath("/performance");
  revalidatePath("/my-learning");
  return { ok: true, xp: res.xp, badge: badge && { name: badge.name, emoji: badge.emoji } };
}
