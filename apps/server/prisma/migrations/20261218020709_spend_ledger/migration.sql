-- Every call to Claude is kept here from now on, runs included, so deleting a meeting or a conversation, and
-- with it its runs, doesn't take back what was spent. The quick calls already here were all naming.-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AiCall" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "runId" INTEGER,
    "usage" JSONB NOT NULL DEFAULT [],
    "costUsd" REAL,
    "resume" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_AiCall" ("costUsd", "createdAt", "id", "kind", "area", "usage") SELECT "costUsd", "createdAt", "id", "kind", 'naming', "usage" FROM "AiCall";
DROP TABLE "AiCall";
ALTER TABLE "new_AiCall" RENAME TO "AiCall";
CREATE UNIQUE INDEX "AiCall_runId_key" ON "AiCall"("runId");
CREATE INDEX "AiCall_createdAt_idx" ON "AiCall"("createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- The runs so far that used or cost anything, by what they were for, as the spend summary counts them: a schedule's
-- run is the schedule's though it makes a task, and a meeting's or a task's conversation is the meeting's or the task's.
INSERT INTO "AiCall" ("kind", "area", "runId", "usage", "costUsd", "resume", "createdAt")
SELECT "kind",
  CASE
    WHEN "kind" = 'calendar-sync' THEN 'calendar'
    WHEN "scheduleId" IS NOT NULL THEN 'schedules'
    WHEN "meetingId" IS NOT NULL THEN 'meetings'
    WHEN "taskId" IS NOT NULL THEN 'tasks'
    WHEN "conversationId" IS NOT NULL THEN 'conversations'
    ELSE 'tasks'
  END,
  "id", "usage", "costUsd", "resume", "startedAt"
FROM "Run"
WHERE "startedAt" IS NOT NULL AND ("costUsd" IS NOT NULL OR "usage" NOT IN ('[]', ''))
ORDER BY "id";
