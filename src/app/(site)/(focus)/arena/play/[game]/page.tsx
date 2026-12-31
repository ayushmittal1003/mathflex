import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { privateMetadata } from "@/lib/seo/metadata";
import { gameConfig, GAMES, isBuiltIn } from "@/lib/arena/catalog";
import { ArenaGame } from "@/components/arena/ArenaGame";

export const metadata = privateMetadata("Brain Arena game");

// One Brain Arena game: setup → countdown → play → results, all on this page (no reloads).
// Visitors who aren't logged in can try a couple of questions first, then log in to keep playing.
export default async function ArenaPlayPage({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const user = await getCurrentUser();
  const { arena } = await getSettings();
  const cfg = gameConfig(arena, game);
  if (!arena.enabled || !cfg || !cfg.enabled) notFound();
  const best = user ? await db.arenaSession.aggregate({ where: { userId: user.id, game, finishedAt: { not: null } }, _max: { score: true } }) : null;
  return (
    <div className="arena arena-grid min-h-dvh">
      <ArenaGame
        game={game}
        title={cfg.title}
        blurb={cfg.blurb}
        accent={isBuiltIn(game) ? GAMES[game].accent : "var(--primary)"}
        options={{ difficulties: cfg.difficulties, durations: cfg.durations, formats: cfg.formats, counts: cfg.counts }}
        custom={cfg.custom ?? null}
        best={best?._max.score ?? null}
        scoring={arena.scoring}
        guest={user ? null : { loginHref: `/login?next=${encodeURIComponent(`/arena/play/${game}`)}` }}
      />
    </div>
  );
}
