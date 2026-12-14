-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Settings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "aboutMe" TEXT NOT NULL DEFAULT '',
    "isMemoryAutoSaveOn" BOOLEAN NOT NULL DEFAULT true,
    "calendarSyncMinutes" INTEGER NOT NULL DEFAULT 60,
    "taskInstructions" TEXT NOT NULL DEFAULT '',
    "conversationInstructions" TEXT NOT NULL DEFAULT '',
    "meetingInstructions" TEXT NOT NULL DEFAULT ''
);
INSERT INTO "new_Settings" ("aboutMe", "calendarSyncMinutes", "id", "isMemoryAutoSaveOn") SELECT "aboutMe", "calendarSyncMinutes", "id", "isMemoryAutoSaveOn" FROM "Settings";
DROP TABLE "Settings";
ALTER TABLE "new_Settings" RENAME TO "Settings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
