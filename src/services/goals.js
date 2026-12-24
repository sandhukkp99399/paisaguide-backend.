import { SavingsContribution, SavingsGoal } from '../models.js';
import { atomically } from '../lib/db.js';
import { HttpError, notFound } from '../lib/http.js';

// The balance change and its history entry succeed or fail together.
export function recordContribution(userId, goalId, { amount, type, date, description }) {
  const delta = type === 'withdrawal' ? -amount : amount;
  return atomically(async (session) => {
    const goal = await SavingsGoal.findOneAndUpdate(
      { _id: goalId, userId, ...(delta < 0 && { currentAmount: { $gte: amount } }) },
      { $inc: { currentAmount: delta } },
      { returnDocument: 'after', session },
    );
    if (!goal) {
      if (await SavingsGoal.exists({ _id: goalId, userId })) throw new HttpError(400, 'You cannot withdraw more than this goal holds.');
      throw notFound('Goal');
    }
    let entry;
    try {
      [entry] = await SavingsContribution.create([{ userId, goalId, amount, type, date, description }], { session });
    } catch (error) {
      if (!session) await SavingsGoal.updateOne({ _id: goalId, userId }, { $inc: { currentAmount: -delta } });
      throw error;
    }
    await syncStatus(goal, session);
    return { goal, entry };
  });
}

export async function syncStatus(goal, session) {
  const reached = goal.currentAmount >= goal.targetAmount;
  const status = reached ? 'completed' : goal.status === 'completed' ? 'active' : goal.status;
  if (status !== goal.status) {
    goal.status = status;
    await SavingsGoal.updateOne({ _id: goal._id }, { status }, { session });
  }
}