# The data model

What duet-lite keeps, and how it fits together. Each box is a resource in the API and a table in the database.
[The spec](../postman/specs/duet-lite-api.yaml) has every field.

```mermaid
erDiagram
  Project |o--o{ Task : groups
  Project |o--o{ Meeting : groups
  Project |o--o{ Memory : "narrows"
  MeetingSeries |o--o{ Meeting : repeats

  Meeting ||--o| Agenda : "is planned by"
  Agenda ||--o{ AgendaItem : lists
  Agenda ||--o{ ActionItem : produces
  AgendaItem |o--o{ ActionItem : "came up under"
  ActionItem }o--o| Task : "gets done by"

  Task |o--o{ Task : "is made of"
  Task ||--o{ TaskLink : "is related by"
  Task ||--o{ PlanStep : "is planned by"
  Task ||--o{ Question : raises

  Task |o--o{ Thread : discusses
  Meeting |o--o{ Thread : discusses
  Thread ||--o{ Comment : contains
  Task |o--o{ Document : keeps
  Meeting |o--o{ Document : keeps
  Task |o--o{ Run : "is worked on by"
  Meeting |o--o{ Run : "is worked on by"
  Run ||--o{ Approval : "asks for"

  Schedule |o--o{ Run : starts
  Prompt |o--o{ Run : starts
```

`CalendarSync` and the settings stand alone.

## What each one is

| Resource | What it is |
|---|---|
| **Task** | A unit of work to be done. Nothing else is a task |
| **Plan step**, **question** | How Claude means to do a task, and what it needs to ask |
| **Meeting** | Something on the calendar |
| **Agenda**, **agenda item** | The plan for a meeting. A meeting has at most one agenda |
| **Action item** | Something people in a meeting agreed to do. It comes from the agenda, and may have a task |
| **Thread**, **comment** | A conversation about a task or a meeting |
| **Document** | A file that belongs to a task or a meeting, such as a draft or a summary |
| **Run** | One time Claude worked on a task or a meeting |
| **Approval** | One exact Slack or Jira call that Claude wants to make |
| **Project** | A larger piece of work, which tasks and meetings belong to |
| **Schedule** | A prompt that runs on its own |
| **Prompt** | A prompt the user saved, to run with one click |
| **Memory** | Something Claude knows about the user |

## From a meeting to finished work

1. A calendar sync adds the **meeting**.
2. The user or Claude writes its **agenda**, as **agenda items**.
3. After the meeting, Claude writes the summary, a **document**, and adds the **action items**.
4. An action item that needs work gets a **task**: add the task, then set the action item's `taskId`. Claude does them the
   other way round, adding its task first.
5. If a later meeting brings it up again, that agenda's action item points to the same task.

Finishing the task doesn't finish the action item. They're often different people's to close.

## Rules

- **Every resource has a number for an `id`, and one address:** `/api/things/{thingId}`.
- **Links are ids.** A resource never contains another one. To get a task's questions, list `/api/questions?taskId=12`.
- **Starting something is adding it.** To run Claude, add a run. To stop it, change the run's `status`.
- **A thread, document, run or approval belongs to a task or a meeting, never both.** It has a `taskId` and a
  `meetingId`, and one is null. A schedule's run that failed before it could make its task has neither.
- **Counts are worked out, not stored.** So are `isUnread`, `activeRunId` and `lastRunStatus`.

Not stored, so without an `id`: context files, web links, and the two previews. `POST /api/tool-checks` is the one call
that isn't about a resource: it answers the drafts-only hook.

## What deleting does

| Delete | Goes with it | Stays |
|---|---|---|
| Task | Its plan steps, questions, links, threads, documents, runs and approvals | Tasks inside it, and action items |
| Meeting | Its agenda, agenda items, action items, threads, documents, runs and approvals | Tasks |
| Agenda | Its items. Refused if it has action items | |
| Project | | Its tasks, meetings and memories, with no project |
| Thread | Its comments | |
| Schedule, prompt | | What they made |

## What changed from the old app

| Old app | Now |
|---|---|
| A meeting's conversation is a hidden task | Threads belong to the meeting |
| A meeting's agenda, prep and summary are files on that task | The agenda is a resource. The rest are the meeting's documents |
| A meeting's action items become tasks straight away | They're action items, and may have a task |
| The plan and questions are lines in `action-plan.md` | Plan steps and questions are resources. Claude changes them through the API |
| "Actions" are one-click prompts | Prompts, so they aren't mistaken for action items |
| "Artifacts" | Documents |
| A schedule keeps its own history | Its history is its runs |
| Wrapping up is one call | Set the status, add a `wrap-up` comment, start a `lessons` run |
