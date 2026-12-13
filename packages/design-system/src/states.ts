// How each status and kind from the API looks on screen: one badge tone, one label.
// Keyed by the contract's own types, so a new value in the spec fails the type check until it gets a look here.
import type {
  ActionItemStatus,
  ApprovalStatus,
  DocumentKind,
  ProjectStatus,
  RunStatus,
  SyncStatus,
  TaskStatus,
} from '@duet-lite/contract/types';

/** The design system's Badge tones. Vermilion (`accent`) is kept for the one main action, so no status uses it. */
export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export interface StatusLook {
  tone: StatusTone;
  /** Sentence case. The Badge sets it in uppercase mono. */
  label: string;
  /** A leading dot, for states that are live or waiting on someone. */
  dot: boolean;
}

const look = (tone: StatusTone, label: string, dot = false): StatusLook => ({ tone, label, dot });

export const taskStatusLook = {
  open: look('neutral', 'Open'),
  'in-progress': look('info', 'In progress', true),
  blocked: look('danger', 'Blocked'),
  done: look('success', 'Done'),
  dismissed: look('neutral', 'Dismissed'),
} satisfies Record<TaskStatus, StatusLook>;

export const runStatusLook = {
  queued: look('neutral', 'Queued'),
  running: look('info', 'Running', true),
  done: look('success', 'Done'),
  failed: look('danger', 'Failed'),
  stopped: look('warning', 'Stopped'),
  interrupted: look('warning', 'Interrupted'),
} satisfies Record<RunStatus, StatusLook>;

export const approvalStatusLook = {
  pending: look('warning', 'Pending', true),
  // `approved` means a run is making the call now, so say what is happening.
  approved: look('info', 'Sending', true),
  sent: look('success', 'Sent'),
  failed: look('danger', 'Failed'),
  rejected: look('neutral', 'Rejected'),
} satisfies Record<ApprovalStatus, StatusLook>;

// Only a project that isn't going on now is marked, as today; `active` is there for a picker.
export const projectStatusLook = {
  active: look('neutral', 'Active'),
  paused: look('neutral', 'Paused'),
  done: look('success', 'Done'),
} satisfies Record<ProjectStatus, StatusLook>;

/**
 * A schedule's state, worked out from its fields: `broken` when it can't run (`cronError`), else
 * `paused` when it's off, else `on`.
 */
export type ScheduleState = 'on' | 'paused' | 'broken';

export const scheduleStateLook = {
  on: look('success', 'On'),
  paused: look('neutral', 'Paused'),
  broken: look('danger', 'Can’t run'),
} satisfies Record<ScheduleState, StatusLook>;

/**
 * How a memory is marked in lists: `new` when Claude saved or changed it and it isn't reviewed
 * (`isReviewed` false), `archived` when it's kept but not sent. An active, reviewed one isn't marked.
 */
export type MemoryState = 'new' | 'archived';

export const memoryStateLook = {
  new: look('info', 'New'),
  archived: look('neutral', 'Archived'),
} satisfies Record<MemoryState, StatusLook>;

/** How a conversation with a message the user hasn't seen (`isUnread`) is marked, such as a TODO's thread. */
export const conversationUnreadLook = look('info', 'New');

export const actionItemStatusLook = {
  open: look('neutral', 'Open'),
  done: look('success', 'Done'),
  dismissed: look('neutral', 'Dismissed'),
} satisfies Record<ActionItemStatus, StatusLook>;

export const syncStatusLook = {
  running: look('info', 'Syncing', true),
  done: look('success', 'Synced'),
  failed: look('danger', 'Failed'),
  stopped: look('warning', 'Stopped'),
} satisfies Record<SyncStatus, StatusLook>;

/** On screen a document is called an artifact (see issue #14), and its kind is shown as this label. */
export const documentKindLabel = {
  artifact: 'Artifact',
  lessons: 'Lessons learned',
  prep: 'Prep',
  summary: 'Summary',
  transcript: 'Transcript',
} satisfies Record<DocumentKind, string>;
