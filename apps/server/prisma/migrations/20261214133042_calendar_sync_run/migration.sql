-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CalendarSync" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "runId" INTEGER,
    "from" DATETIME NOT NULL,
    "to" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "activity" TEXT,
    "summary" TEXT,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    CONSTRAINT "CalendarSync_runId_fkey" FOREIGN KEY ("runId") REFERENCES "Run" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_CalendarSync" ("activity", "createdAt", "error", "finishedAt", "from", "id", "status", "summary", "to") SELECT "activity", "createdAt", "error", "finishedAt", "from", "id", "status", "summary", "to" FROM "CalendarSync";
DROP TABLE "CalendarSync";
ALTER TABLE "new_CalendarSync" RENAME TO "CalendarSync";
CREATE UNIQUE INDEX "CalendarSync_runId_key" ON "CalendarSync"("runId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
