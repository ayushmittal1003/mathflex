-- CreateTable
CREATE TABLE "ArenaSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "format" TEXT NOT NULL,
    "questionLimit" INTEGER NOT NULL,
    "seed" INTEGER NOT NULL,
    "daily" TEXT,
    "classLevel" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "score" INTEGER NOT NULL DEFAULT 0,
    "correct" INTEGER NOT NULL DEFAULT 0,
    "wrong" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "bestRun" INTEGER NOT NULL DEFAULT 0,
    "avgMs" INTEGER NOT NULL DEFAULT 0,
    "fastestMs" INTEGER,
    "accuracy" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "xpEarned" INTEGER NOT NULL DEFAULT 0,
    "personalBest" BOOLEAN NOT NULL DEFAULT false,
    "answers" JSONB,

    CONSTRAINT "ArenaSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ArenaSession_userId_game_finishedAt_idx" ON "ArenaSession"("userId", "game", "finishedAt");

-- CreateIndex
CREATE INDEX "ArenaSession_finishedAt_idx" ON "ArenaSession"("finishedAt");

-- CreateIndex
CREATE INDEX "ArenaSession_daily_score_idx" ON "ArenaSession"("daily", "score");

-- CreateIndex
CREATE UNIQUE INDEX "ArenaSession_userId_daily_key" ON "ArenaSession"("userId", "daily");

-- AddForeignKey
ALTER TABLE "ArenaSession" ADD CONSTRAINT "ArenaSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

