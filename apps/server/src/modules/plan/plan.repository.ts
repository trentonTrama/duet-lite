// The only place plan steps and questions touch the database.
import type { Database } from '../../db/database.ts';
import { Prisma } from '../../generated/prisma/client.ts';

type Tx = Prisma.TransactionClient;
type StepFields = Omit<Prisma.PlanStepUncheckedCreateInput, 'taskId' | 'position'>;

// Plan steps

const inOrder = [
  { position: 'asc' },
  { id: 'asc' },
] satisfies Prisma.PlanStepOrderByWithRelationInput[];

export function findPlanSteps(db: Database, taskId: number) {
  return db.planStep.findMany({ where: { taskId }, orderBy: inOrder });
}

export function findPlanStep(db: Database, id: number) {
  return db.planStep.findUnique({ where: { id } });
}

/**
 * Puts the steps in `order` at positions 1, 2, 3…, changing only the ones that moved. Positions stay a plain count
 * from 1, so "at 2" always means second.
 */
async function renumber(tx: Tx, order: { id: number; position: number }[]) {
  for (const [index, step] of order.entries()) {
    if (step.position !== index + 1) {
      await tx.planStep.update({ where: { id: step.id }, data: { position: index + 1 } });
    }
  }
}

/** Where `position` lands in a list of `length`: from 1, at the end if left out or past it. */
const slot = (position: number | undefined, length: number) =>
  Math.min(Math.max((position ?? length + 1) - 1, 0), length);

export function createPlanStep(
  db: Database,
  taskId: number,
  position: number | undefined,
  data: StepFields,
) {
  return db.$transaction(async (tx) => {
    const steps = await tx.planStep.findMany({ where: { taskId }, orderBy: inOrder });
    const created = await tx.planStep.create({ data: { ...data, taskId, position: 0 } });
    steps.splice(slot(position, steps.length), 0, created);
    await renumber(tx, steps);
    return created.id;
  });
}

export function updatePlanStep(
  db: Database,
  id: number,
  position: number | undefined,
  data: Prisma.PlanStepUncheckedUpdateInput,
) {
  return db.$transaction(async (tx) => {
    const step = await tx.planStep.update({ where: { id }, data });
    if (position !== undefined) {
      const others = (
        await tx.planStep.findMany({ where: { taskId: step.taskId }, orderBy: inOrder })
      ).filter((other) => other.id !== id);
      others.splice(slot(position, others.length), 0, step);
      await renumber(tx, others);
    }
    return step;
  });
}

export function deletePlanStep(db: Database, id: number) {
  return db.$transaction(async (tx) => {
    const step = await tx.planStep.delete({ where: { id } });
    // Close the gap it leaves.
    await renumber(
      tx,
      await tx.planStep.findMany({ where: { taskId: step.taskId }, orderBy: inOrder }),
    );
    return step;
  });
}

export function findConversationTask(db: Database, id: number) {
  return db.conversation.findUnique({ where: { id }, select: { taskId: true } });
}

/** Runs a write, answering null if its row was deleted meanwhile (Prisma's P2025). */
export async function unlessGone<T>(write: () => Promise<T>): Promise<T | null> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')
      return null;
    throw error;
  }
}

// Questions

export function findQuestions(db: Database, where: Prisma.QuestionWhereInput) {
  return db.question.findMany({ where, orderBy: { id: 'asc' } });
}

export function findQuestion(db: Database, id: number) {
  return db.question.findUnique({ where: { id } });
}

export function createQuestion(db: Database, data: Prisma.QuestionUncheckedCreateInput) {
  return db.question.create({ data });
}

export function updateQuestion(
  db: Database,
  id: number,
  data: Prisma.QuestionUncheckedUpdateInput,
) {
  return db.question.update({ where: { id }, data });
}

export function deleteQuestion(db: Database, id: number) {
  return db.question.delete({ where: { id } });
}
