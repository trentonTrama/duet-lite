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
  Person |o--o{ ActionItem : "agreed to"
  Meeting }o--o{ Person : invites

  Task |o--o{ Task : "is made of"
  Task ||--o{ TaskLink : "is related by"
  Task ||--o{ PlanStep : "is planned by"
  Task ||--o{ Question : raises

  Conversation ||--o{ Message : contains
  Conversation }o--o{ Agent : includes
  Conversation |o--o{ Task : "comes up with"
  Task |o--o{ Conversation : "is discussed in"
  Meeting |o--o{ Conversation : "is discussed in"
  Project |o--o{ Conversation : groups

  Task |o--o{ Document : keeps
  Meeting |o--o{ Document : keeps
  Conversation |o--o{ Document : keeps
  Task |o--o{ Run : "is worked on by"
  Meeting |o--o{ Run : "is worked on by"
  Conversation |o--o{ Run : "is answered by"
  Agent ||--o{ Run : does
  Run ||--o{ Approval : "asks for"

  Schedule |o--o{ Run : starts
  Prompt |o--o{ Run : starts
```

A conversation can also be tagged with any of these, a person included, which the diagram leaves out. `CalendarSync` and the settings
stand alone, except that a calendar sync points at the `calendar-sync` run that reads the calendar.

## What each one is

| Resource | What it is |
|---|---|
| **Task** | A unit of work to be done. Nothing else is a task |
| **Plan step**, **question** | How Claude means to do a task, and what it needs to ask |
| **Meeting** | Something on the calendar |
| **Agenda**, **agenda item** | The plan for a meeting. A meeting has at most one agenda |
| **Action item** | Something a person in a meeting committed to or was asked for, with or without an owner or due date. It comes from the agenda, and may have a task |
| **Conversation**, **message** | A chat between the user and one or more agents. It can stand alone |
| **Agent** | An AI the user can talk to. Each is Claude, with its own name and instructions |
| **Document** | A file that belongs to a task, a meeting or a conversation, such as a draft or a summary |
| **Run** | One time an agent worked on a task or a meeting, or answered in a conversation |
| **Approval** | One exact Slack or Jira call that Claude wants to make |
| **Project** | A larger piece of work, which tasks, meetings and conversations belong to |
| **Schedule** | A prompt that runs on its own |
| **Prompt** | A prompt the user saved, to run with one click |
| **Memory** | Something Claude knows about the user |
| **Person** | Someone the user meets with. Never the user |

## From a meeting to finished work

1. A calendar sync adds the **meeting**.
2. The user or Claude writes its **agenda**, as **agenda items**.
3. After the meeting, Claude writes the summary, a **document**, and adds the **action items**: what someone committed to
   or was asked for. Follow-ups that Claude only suggests stay in the summary. It also brings the agenda up to date:
   covered items are done, each has a comment (a conversation tagged with it) on what came of it, and topics that
   weren't planned are added at the end.
4. The user decides which action items get a **task**: add the task, then set the action item's `taskId`. Any guidance
   the user gives for it goes in the task's description, which Claude's first run reads. Claude adds none itself, but
   sets `taskId` when a task the user already has covers the item.
5. Each stage has a conversation to follow up in: **Agenda and prep**, **Summary** and **Action items**. Claude's runs post
   in their stage's, and the user's own comments and questions sit beside them, grouped the same way on screen.
6. If a later meeting brings it up again, that agenda's action item points to the same task.

## People

- **A calendar sync adds them** from each meeting's attendees, everyone but the user: one per email, or by name for an
  attendee with none. The user can add, change and delete them too. Each meeting's people follow its attendees.
- **An action item's owner is free text,** and its `personId` is the person that names, among its meeting's people:
  a full name, an email, or a first name only one of them has. The app may choose the person instead. When someone is
  invited later, the sync gives them the action items that already named them.
- **A person's TODOs are their action items' tasks.** Nothing on a task says who it's for.
- **Tag a conversation with a person** to talk about them: its agents can read who they are, what they agreed to do,
  and the meetings they were in.

Finishing the task doesn't finish the action item. They're often different people's to close.

## Conversations

Think of Slack, where the other people are mostly AI agents.

- **A conversation stands alone by default.** Or it belongs to a task or a meeting, which can each have any number of them.
- **It includes one or more agents.** The user is always in it. Change who's in it at any time.
- **Tag anything it's about:** a project, task, meeting, agenda, agenda item, action item, or a passage in a document. The
  agents can read what's tagged. A tag doesn't move the conversation or let agents change anything.
- **Mention an agent** by its handle, such as `@researcher`, and it answers. If nobody is mentioned, the first agent does.
- **It reads like a forum thread.** It has a title, a `blurb` (how its opening post starts) and a `replyCount`, so a list
  says what it's about and how long it is without opening it. Each post in it can have a `title` too: agents start theirs
  with a Markdown heading, which is taken off the body. The user's have none, so the app shows how they start.
- **Agents answer the user, not each other.** Otherwise two agents could keep each other going, at a cost, without end.
- **Tasks can come out of it.** Those have its `conversationId`, and are listed at `/api/conversations/{conversationId}/tasks`.

| | Stands alone | Belongs to a task or meeting |
|---|---|---|
| Start it | `POST /api/conversations` | `POST /api/tasks/{taskId}/conversations` |
| Claude session | Its own, one per agent | The task's or meeting's, one per agent |
| Deleted with the task or meeting | No | Yes |

Every agent follows the same safety rules. An agent's instructions can't loosen them.

## What the AI cost

Each run keeps what it used: its `costUsd`, and its `usage`, the tokens each model read and wrote. A subagent's turns
count, under the model it ran on.

- **A run's cost is its own.** On a resumed session the CLI can report what the whole session has cost so far, so a run
  takes away what the session's earlier runs left the CLI holding. Calls the run doesn't stream, such as compacting,
  still count. A run stopped before Claude finished keeps its tokens but has no cost. Runs saved before this was
  counted had the carried-over part taken away once, when the database was updated.
- **Picking up a session costs something too.** A resumed run's first turn reads the earlier conversation again: cheap
  while the prompt cache is warm, but written to the cache again once it has expired. `resume` says how much it read,
  whether the cache had expired, and its share of the run's cost.
- **Quick calls count.** Naming a task or a conversation added without a title isn't a run, but what it cost is kept
  for the summary all the same.
- **What was spent stays spent.** Every call, run or quick call, is kept apart from what it was for, so deleting a
  meeting or a conversation, and its runs with it, doesn't take its spend back.
- **`GET /api/spend` adds it all up** since a time, by area, model and day, with what resumes cost. Totals for a task or
  a meeting are its runs, added up by the app.

## Rules

- **Every resource has a number for an `id`, and one address:** `/api/things/{thingId}`. Task links are the exception: they
  can only be listed, added and deleted.
- **Lists nest one level:** `/api/agendas/1/action-items`, then `/api/action-items/2`. Never deeper.
- **What can't exist without a parent is added under it,** such as an action item under its agenda. The rest is added at
  the top, such as a task.
- **Links are ids.** A response holds ids, not whole resources.
- **Starting something is adding it.** To run Claude, add a run. To stop it, change the run's `status`.
- **Wrapping up a task is three calls:** set its status, add a `wrap-up` message, and start a `lessons` run.
- **On screen, a task is a TODO and a document an artifact.**
- **Nothing belongs to both a task and a meeting.** A document belongs to exactly one task, meeting or conversation. A run
  has a task or a meeting, a conversation, or both. A schedule's run that failed before it could make its task has none, and so does a `calendar-sync` run.
- **Counts are worked out, not stored.** So are `isUnread` on a task or a meeting, `activeRunId` and `lastRunStatus`.

## What's under what

| Under | Lists |
|---|---|
| Project | Tasks, meetings, conversations, memories, context files |
| Task | Subtasks, plan steps, questions, conversations, documents, runs, approvals, action items, task links, web links |
| Meeting series | Meetings |
| Meeting | Agendas (one at most), action items, people, conversations, documents, runs, approvals, web links |
| Agenda | Agenda items, action items |
| Agenda item | Action items |
| Conversation | Messages, tasks, documents, runs, approvals, web links |
| Schedule | Runs, tasks |
| Run | Approvals |
| Person | Meetings, action items, conversations (the ones tagged with them) |

Not stored, so without an `id`: context files, web links, the two previews, and the spend summary. `POST /api/tool-checks` is the one call
that isn't about a resource: it answers the drafts-only hook.

## What deleting does

| Delete | Goes with it | Stays |
|---|---|---|
| Task | Its plan steps, questions, links, conversations, documents, runs and approvals | Tasks inside it, and action items |
| Meeting | Its agenda, agenda items, action items, conversations, documents, runs and approvals | Tasks |
| Agenda | Its items. Refused if it has action items | |
| Project | | Its tasks, meetings, conversations and memories, with no project |
| Conversation | Its messages, and any documents, runs and approvals that are only its own | Tasks that came out of it |
| Agent | Refused for Claude, or once it has written a message: turn it off instead | |
| Person | Who was invited to what, and tags | Action items, with the owner's name and no person. A sync adds them again if they're invited again |
| Anything tagged | The tag | The conversation |
| Schedule, prompt | | What they made |
