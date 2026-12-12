// Plan steps and questions over HTTP. No rules here: they're in the services.
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import { TasksService } from '../tasks/tasks.service.ts';
import { PlanStepsService } from './plan-steps.service.ts';
import { QuestionsService } from './questions.service.ts';

export function planRoutes(config: Config, db: Database, events: Events) {
  const tasks = new TasksService(config, db, events);
  const steps = new PlanStepsService(db, events, tasks);
  const questions = new QuestionsService(db, events, tasks);
  return {
    listTaskPlanSteps: async (request, reply) => {
      reply.code(200).send(await steps.list(request.params.taskId));
    },
    createPlanStep: async (request, reply) => {
      reply.code(201).send(await steps.create(request.params.taskId, request.body));
    },
    getPlanStep: async (request, reply) => {
      reply.code(200).send(await steps.get(request.params.planStepId));
    },
    updatePlanStep: async (request, reply) => {
      reply.code(200).send(await steps.update(request.params.planStepId, request.body));
    },
    deletePlanStep: async (request, reply) => {
      await steps.delete(request.params.planStepId);
      reply.code(204).send();
    },
    listQuestions: async (request, reply) => {
      reply.code(200).send(await questions.list(request.query?.status));
    },
    listTaskQuestions: async (request, reply) => {
      reply.code(200).send(await questions.listForTask(request.params.taskId));
    },
    createQuestion: async (request, reply) => {
      reply.code(201).send(await questions.create(request.params.taskId, request.body));
    },
    getQuestion: async (request, reply) => {
      reply.code(200).send(await questions.get(request.params.questionId));
    },
    updateQuestion: async (request, reply) => {
      reply.code(200).send(await questions.update(request.params.questionId, request.body));
    },
    deleteQuestion: async (request, reply) => {
      await questions.delete(request.params.questionId);
      reply.code(204).send();
    },
  } satisfies Handlers;
}
