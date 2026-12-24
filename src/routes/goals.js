import { Router } from 'express';
import { z } from 'zod';
import { body, notFound } from '../lib/http.js';
import { todayIn } from '../lib/dates.js';
import { date, money, moneyOrZero, optionalText, text } from '../lib/schemas.js';
import { SavingsContribution, SavingsGoal } from '../models.js';
import { logActivity } from '../services/activity.js';
import { goalsWithFigures } from '../services/finance.js';
import { recordContribution, syncStatus } from '../services/goals.js';

const fields = {
  goalName: text('Goal name', 80), targetAmount: money, targetDate: date, description: optionalText(), priority: z.enum(['low', 'medium', 'high']).default('medium'),
};
const router = Router();
const one = async (req, goalId) => (await goalsWithFigures(req.user, { _id: goalId }))[0];

router.get('/', async (req, res) => res.json(await goalsWithFigures(req.user)));

router.post('/', body(z.object({ ...fields, currentAmount: moneyOrZero.default(0) })), async (req, res) => {
  const { currentAmount, ...data } = req.data;
  const goal = await SavingsGoal.create({ ...data, currentAmount: 0, userId: req.user._id });
  if (currentAmount) {
    await recordContribution(req.user._id, goal._id, {
      amount: currentAmount, type: 'opening', date: todayIn(req.user.timezone), description: 'Already saved when the goal was created',
    });
  }
  await logActivity(req.user._id, 'goal_created', goal._id);
  res.status(201).json(await one(req, goal._id));
});

// The saved amount only changes through contributions, so its history always adds up.
router.put('/:id', body(z.object({ ...fields, status: z.enum(['active', 'paused']).default('active') })), async (req, res) => {
  const goal = await SavingsGoal.findOneAndUpdate({ _id: req.params.id, userId: req.user._id }, req.data, { returnDocument: 'after', runValidators: true });
  if (!goal) throw notFound('Goal');
  await syncStatus(goal);
  await logActivity(req.user._id, 'goal_updated', goal._id);
  res.json(await one(req, goal._id));
});

router.delete('/:id', async (req, res) => {
  const goal = await SavingsGoal.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!goal) throw notFound('Goal');
  await SavingsContribution.deleteMany({ goalId: goal._id, userId: req.user._id });
  await logActivity(req.user._id, 'goal_deleted', goal._id);
  res.json({ message: 'Goal deleted.' });
});

const contribution = z.object({ amount: money, type: z.enum(['contribution', 'withdrawal']).default('contribution'), date, description: optionalText(200) });
router.post('/:id/contributions', body(contribution), async (req, res) => {
  const { entry } = await recordContribution(req.user._id, req.params.id, req.data);
  await logActivity(req.user._id, `goal_${req.data.type}`, req.params.id);
  res.status(201).json({ entry, goal: await one(req, req.params.id) });
});

router.get('/:id/contributions', async (req, res) => {
  const userId = req.user._id;
  if (!(await SavingsGoal.exists({ _id: req.params.id, userId }))) throw notFound('Goal');
  res.json(await SavingsContribution.find({ userId, goalId: req.params.id }).sort({ date: -1, _id: -1 }).limit(200).lean());
});

export default router;
