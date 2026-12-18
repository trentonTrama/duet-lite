-- CreateTable
CREATE TABLE "Person" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MeetingPerson" (
    "meetingId" INTEGER NOT NULL,
    "personId" INTEGER NOT NULL,

    PRIMARY KEY ("meetingId", "personId"),
    CONSTRAINT "MeetingPerson_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MeetingPerson_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ActionItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "agendaId" INTEGER NOT NULL,
    "agendaItemId" INTEGER,
    "taskId" INTEGER,
    "title" TEXT NOT NULL DEFAULT '',
    "owner" TEXT,
    "personId" INTEGER,
    "dueOn" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ActionItem_agendaId_fkey" FOREIGN KEY ("agendaId") REFERENCES "Agenda" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ActionItem_agendaItemId_fkey" FOREIGN KEY ("agendaItemId") REFERENCES "AgendaItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ActionItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ActionItem_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ActionItem" ("agendaId", "agendaItemId", "createdAt", "dueOn", "id", "owner", "status", "taskId", "title", "updatedAt") SELECT "agendaId", "agendaItemId", "createdAt", "dueOn", "id", "owner", "status", "taskId", "title", "updatedAt" FROM "ActionItem";
DROP TABLE "ActionItem";
ALTER TABLE "new_ActionItem" RENAME TO "ActionItem";
CREATE INDEX "ActionItem_agendaId_idx" ON "ActionItem"("agendaId");
CREATE INDEX "ActionItem_agendaItemId_idx" ON "ActionItem"("agendaItemId");
CREATE INDEX "ActionItem_taskId_idx" ON "ActionItem"("taskId");
CREATE INDEX "ActionItem_personId_idx" ON "ActionItem"("personId");
CREATE TABLE "new_Settings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "aboutMe" TEXT NOT NULL DEFAULT '',
    "isMemoryAutoSaveOn" BOOLEAN NOT NULL DEFAULT true,
    "calendarSyncMinutes" INTEGER NOT NULL DEFAULT 60,
    "taskInstructions" TEXT NOT NULL DEFAULT '',
    "conversationInstructions" TEXT NOT NULL DEFAULT '',
    "meetingInstructions" TEXT NOT NULL DEFAULT '',
    "arePeopleLinked" BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO "new_Settings" ("aboutMe", "calendarSyncMinutes", "conversationInstructions", "id", "isMemoryAutoSaveOn", "meetingInstructions", "taskInstructions") SELECT "aboutMe", "calendarSyncMinutes", "conversationInstructions", "id", "isMemoryAutoSaveOn", "meetingInstructions", "taskInstructions" FROM "Settings";
DROP TABLE "Settings";
ALTER TABLE "new_Settings" RENAME TO "Settings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "Person_email_key" ON "Person"("email");

-- CreateIndex
CREATE INDEX "MeetingPerson_personId_idx" ON "MeetingPerson"("personId");
