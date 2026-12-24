import { Router } from 'express';
import { z } from 'zod';
import { body, HttpError, notFound, query } from '../lib/http.js';
import { addMonths, endOfMonth } from '../lib/dates.js';
import { date, id, money, text } from '../lib/schemas.js';
import { Budget, Category } from '../models.js';
import { logActivity } from '../services/activity.js';
import { budgetWithUsage, totals } from '../services/finance.js';
import { checkBudgets } from '../services/notifications.js';

const base = {
  name: text('Name', 80), totalLimit: money,
  categoryLimits: z.array(z.object({ categoryId: id, limit: money })).max(100).default([]),
};
const schema = z
  .discriminatedUnion('period', [
    z.object({
      ...base, period: z.literal('monthly'),
      month: z.number({ error: 'Choose a month.' }).int().min(1).max(12), year: z.number({ error: 'Choose a year.' }).int().min(2000).max(2100),
    }),
    z.object({ ...base, period: z.literal('custom'), startDate: date, endDate: date }),
  ])
  .superRefine((v, ctx) => {
    const fail = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.period === 'custom' && v.endDate < v.startDate) fail('endDate', 'The end date must be after the start date.');
    if (new Set(v.categoryLimits.map((c) => c.categoryId)).size !== v.categoryLimits.length) fail('categoryLimits', 'Each category can only have one limit.');
    if (v.categoryLimits.reduce((s, c) => s + c.limit, 0) > v.totalLimit) fail('categoryLimits', 'Category limits add up to more than the total budget.');
  });

async function prepare(userId, data) {
  const ids = data.categoryLimits.map((c) => c.categoryId);
  if ((await Category.countDocuments({ _id: { $in: ids }, userId, type: 'expense' })) !== ids.length) {
    throw new HttpError(400, 'Choose from your own expense categories.');
  }
  if (data.period === 'custom') return data;
  const startDate = `${data.year}-${String(data.month).padStart(2, '0')}-01`;
  return { ...data, startDate, endDate: endOfMonth(startDate) };
}
const duplicate = (error) => {
  if (error.code === 11000) throw new HttpError(409, 'You already have a budget for that month. Edit it instead.');
  throw error;
};

const router = Router();

router.get('/', query(z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) })), async (req, res) => {
  const userId = req.user._id;
  const { page } = req.filters;
  const [items, total] = await Promise.all([
    Budget.find({ userId }).sort({ startDate: -1, _id: -1 }).skip((page - 1) * 12).limit(12).populate('categoryLimits.categoryId', 'name'),
    Budget.countDocuments({ userId }),
  ]);
  const data = await Promise.all(items.map(async (budget) => {
    const usage = await budgetWithUsage(userId, budget);
    if (budget.period !== 'monthly') return usage;
    const start = addMonths(budget.startDate, -1);
    const before = await totals(userId, { from: start, to: endOfMonth(start) });
    return { ...usage, previousSpent: before.count ? before.expenses : null };
  }));
  res.json({ data, total, page, pages: Math.max(1, Math.ceil(total / 12)) });
});

router.post('/', body(schema), async (req, res) => {
  const item = await Budget.create({ ...(await prepare(req.user._id, req.data)), userId: req.user._id }).catch(duplicate);
  await logActivity(req.user._id, 'budget_created', item._id);
  await checkBudgets(req.user);
  res.status(201).json(item);
});

router.put('/:id', body(schema), async (req, res) => {
  const data = await prepare(req.user._id, req.data);
  const update = data.period === 'custom' ? { $set: data, $unset: { month: 1, year: 1 } } : { $set: data };
  const item = await Budget.findOneAndUpdate({ _id: req.params.id, userId: req.user._id }, update, { returnDocument: 'after', runValidators: true }).catch(duplicate);
  if (!item) throw notFound('Budget');
  await logActivity(req.user._id, 'budget_updated', item._id);
  await checkBudgets(req.user);
  res.json(item);
});

router.delete('/:id', async (req, res) => {
  const item = await Budget.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!item) throw notFound('Budget');
  await logActivity(req.user._id, 'budget_deleted', item._id);
  res.json({ message: 'Budget deleted.' });
});

export default router;
