import type { ChangedEvent } from '@duet-lite/contract/types';
import { describe, expect, it } from 'vitest';
import { holds, runOwners } from './holds.ts';

const key = (_id: string, path?: Record<string, number>) => [{ _id, baseUrl: '', path }];

const changed = (event: Partial<ChangedEvent> & Pick<ChangedEvent, 'resource'>): ChangedEvent => ({
  type: 'changed',
  change: 'updated',
  id: null,
  taskId: null,
  meetingId: null,
  conversationId: null,
  ...event,
});

describe('holds', () => {
  it('reads again every answer that gives that kind of thing', () => {
    const task = changed({ resource: 'task', id: 12 });
    expect(holds(key('listTasks'), task)).toBe(true);
    expect(holds(key('listSubtasks', { taskId: 12 }), task)).toBe(true);
    expect(holds(key('getTask', { taskId: 12 }), task)).toBe(true);
    // Projects count their tasks.
    expect(holds(key('listProjects'), task)).toBe(true);
    expect(holds(key('listMeetings'), task)).toBe(false);
    expect(holds(key('listTaskLinks', { taskId: 12 }), task)).toBe(false);
  });

  it('leaves alone one thing when the event names another', () => {
    const task = changed({ resource: 'task', id: 12 });
    expect(holds(key('getTask', { taskId: 13 }), task)).toBe(false);
    const plan = changed({ resource: 'plan-step', id: 4, taskId: 12 });
    expect(holds(key('getPlanStep', { planStepId: 4 }), plan)).toBe(true);
    expect(holds(key('getPlanStep', { planStepId: 5 }), plan)).toBe(false);
    expect(holds(key('listTaskPlanSteps', { taskId: 12 }), plan)).toBe(true);
    expect(holds(key('listTaskPlanSteps', { taskId: 13 }), plan)).toBe(false);
  });

  it('matches a subtask to its parent’s list', () => {
    const subtask = changed({ resource: 'task', id: 20, taskId: 12 });
    expect(holds(key('listSubtasks', { taskId: 12 }), subtask)).toBe(true);
    expect(holds(key('getTask', { taskId: 20 }), subtask)).toBe(true);
  });

  it('reads them all again when the id could be several', () => {
    const several = changed({ resource: 'memory', change: 'deleted' });
    expect(holds(key('getMemory', { memoryId: 3 }), several)).toBe(true);
    expect(holds(key('listMemories'), several)).toBe(true);
  });

  it('knows what belongs to nothing isn’t in anything’s list', () => {
    const message = changed({ resource: 'message', id: 103, conversationId: 5 });
    expect(holds(key('listConversationMessages', { conversationId: 5 }), message)).toBe(true);
    expect(holds(key('listConversationMessages', { conversationId: 6 }), message)).toBe(false);
    expect(holds(key('getConversation', { conversationId: 5 }), message)).toBe(true);
    // In no TODO, so no TODO's snippet changed, but the TODOs list may hold one.
    expect(holds(key('getTask', { taskId: 12 }), message)).toBe(false);
  });

  it('reads again what shows a run is going, when asked to', () => {
    const run = changed({ resource: 'run', id: 30, taskId: 12 });
    expect(holds(key('listTaskRuns', { taskId: 12 }), run)).toBe(true);
    expect(holds(key('getRunLog', { runId: 30 }), run)).toBe(true);
    expect(holds(key('getTask', { taskId: 12 }), run)).toBe(false);
    expect(holds(key('getTask', { taskId: 12 }), run, runOwners)).toBe(true);
    expect(holds(key('getTask', { taskId: 13 }), run, runOwners)).toBe(false);
    expect(holds(key('getProject', { projectId: 2 }), run, runOwners)).toBe(true);
  });

  it('reads again a TODO whose counts or links it changes', () => {
    for (const resource of [
      'conversation',
      'document',
      'plan-step',
      'question',
      'approval',
    ] as const) {
      const event = changed({ resource, id: 7, taskId: 12 });
      expect(holds(key('getTask', { taskId: 12 }), event), resource).toBe(true);
      expect(holds(key('getTask', { taskId: 13 }), event), resource).toBe(false);
      expect(holds(key('listTasks'), event), resource).toBe(true);
    }
    for (const resource of ['message', 'document'] as const) {
      const event = changed({ resource, id: 7, taskId: 12 });
      expect(holds(key('listTaskWebLinks', { taskId: 12 }), event), resource).toBe(true);
    }
    const project = changed({ resource: 'project', id: 3 });
    expect(holds(key('listContextFiles', { projectId: 3 }), project)).toBe(true);
    expect(holds(key('listContextFiles', { projectId: 4 }), project)).toBe(false);
  });

  it('ignores keys that aren’t the API’s', () => {
    const settings = changed({ resource: 'settings' });
    expect(holds(['settings'], settings)).toBe(false);
    expect(holds(key('getSettings'), settings)).toBe(true);
  });
});
