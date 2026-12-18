-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Run" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "agentId" INTEGER NOT NULL,
    "taskId" INTEGER,
    "meetingId" INTEGER,
    "conversationId" INTEGER,
    "scheduleId" INTEGER,
    "promptId" INTEGER,
    "approvalId" INTEGER,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "trigger" TEXT NOT NULL DEFAULT 'user',
    "instructions" TEXT,
    "activity" TEXT,
    "sessionId" TEXT,
    "contextTokens" INTEGER,
    "costUsd" REAL,
    "usage" JSONB NOT NULL DEFAULT [],
    "resume" JSONB,
    "error" TEXT,
    "changedDocumentIds" JSONB NOT NULL DEFAULT [],
    "environment" JSONB,
    "logPath" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    CONSTRAINT "Run_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Run_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Run_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Run_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Run_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Run_promptId_fkey" FOREIGN KEY ("promptId") REFERENCES "Prompt" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Run_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "Approval" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
-- The runs so far used nothing that was counted: an empty list. SQLite would give them an empty string for the
-- column's default, which isn't JSON, and every read of one would fail.
INSERT INTO "new_Run" ("activity", "agentId", "approvalId", "changedDocumentIds", "contextTokens", "conversationId", "costUsd", "createdAt", "environment", "error", "finishedAt", "id", "instructions", "kind", "logPath", "meetingId", "promptId", "scheduleId", "sessionId", "startedAt", "status", "taskId", "trigger", "usage") SELECT "activity", "agentId", "approvalId", "changedDocumentIds", "contextTokens", "conversationId", "costUsd", "createdAt", "environment", "error", "finishedAt", "id", "instructions", "kind", "logPath", "meetingId", "promptId", "scheduleId", "sessionId", "startedAt", "status", "taskId", "trigger", '[]' FROM "Run";
DROP TABLE "Run";
ALTER TABLE "new_Run" RENAME TO "Run";
CREATE INDEX "Run_status_createdAt_idx" ON "Run"("status", "createdAt");
CREATE INDEX "Run_taskId_idx" ON "Run"("taskId");
CREATE INDEX "Run_meetingId_idx" ON "Run"("meetingId");
CREATE INDEX "Run_conversationId_idx" ON "Run"("conversationId");
CREATE INDEX "Run_scheduleId_idx" ON "Run"("scheduleId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
