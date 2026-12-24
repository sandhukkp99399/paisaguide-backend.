import { Router } from 'express';
import { z } from 'zod';
import { body, HttpError, notFound } from '../lib/http.js';
import { addDays, todayIn } from '../lib/dates.js';
import { date, id, money, text, type } from '../lib/schemas.js';
import { RecurringTransaction, Transaction } from '../models.js';
import { logActivity } from '../services/activity.js';
import { nextOnOrAfter, processRule } from '../services/recurring.js';
import { METHODS, ownCategory } from './transactions.js';

const schema = z
  .object({
    title: text('Title', 120), amount: money, type, categoryId: id, paymentMethod: z.enum(METHODS).default('other'),
    frequency: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'yearly'], { error: 'Choose a frequency.' }),
    startDate: date, endDate: z.union([z.literal(''), date], { error: 'Enter a valid date.' }).nullish().transform((v) => v || null),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { error: 'The end date must be after the start date.', path: ['endDate'] });

const router = Router();
const find = async (req) => {
  const rule = await RecurringTransaction.findOne({ _id: req.params.id, userId: req.user._id });
  if (!rule) throw notFound('Recurring transaction');
  return rule;
};
const ended = (rule) => Boolean(rule.endDate) && rule.nextDueDate > rule.endDate;
const fresh = (rule) => RecurringTransaction.findById(rule._id).lean();

router.get('/', async (req, res) => {
  const [rules, runs] = await Promise.all([
    RecurringTransaction.find({ userId: req.user._id }).sort({ status: 1, nextDueDate: 1 }).populate('categoryId', 'name icon').lean(),
    Transaction.aggregate([
      { $match: { userId: req.user._id, recurringRuleId: { $exists: true } } },
      { $group: { _id: '$recurringRuleId', count: { $sum: 1 }, last: { $max: '$occurrenceDate' } } },
    ]),
  ]);
  res.json(rules.map((rule) => {
    const run = runs.find((r) => String(r._id) === String(rule._id));
    return { ...rule, runs: run?.count || 0, lastRun: run?.last || null };
  }));
});

router.post('/', body(schema), async (req, res) => {
  await ownCategory(req.user._id, req.data.categoryId, req.data.type);
  if (req.data.startDate < addDays(todayIn(req.user.timezone), -366)) {
    const message = 'Choose a start date within the last year.';
    throw new HttpError(400, message, { errors: [{ field: 'startDate', message }] });
  }
  const rule = await RecurringTransaction.create({ ...req.data, userId: req.user._id, nextDueDate: req.data.startDate });
  const generated = await processRule(rule, req.user);
  await logActivity(req.user._id, 'recurring_created', rule._id);
  res.status(201).json({ rule: await fresh(rule), generated });
});

// Edits apply from today on; transactions already recorded are left alone.
router.put('/:id', body(schema), async (req, res) => {
  const rule = await find(req);
  if (rule.status === 'cancelled') throw new HttpError(400, 'A cancelled rule cannot be edited.');
  await ownCategory(req.user._id, req.data.categoryId, req.data.type);
  const reschedule = rule.startDate !== req.data.startDate || rule.frequency !== req.data.frequency || rule.status === 'completed';
  rule.set(req.data);
  if (reschedule) {
    const last = await Transaction.findOne({ recurringRuleId: rule._id }).sort({ occurrenceDate: -1 }).select('occurrenceDate');
    const today = todayIn(req.user.timezone);
    rule.nextDueDate = nextOnOrAfter(rule, last && last.occurrenceDate >= today ? addDays(last.occurrenceDate, 1) : today);
  }
  if (rule.status !== 'paused') rule.status = ended(rule) ? 'completed' : 'active';
  await rule.save();
  await processRule(rule, req.user);
  await logActivity(req.user._id, 'recurring_updated', rule._id);
  res.json(await fresh(rule));
});

router.post('/:id/pause', async (req, res) => {
  const rule = await RecurringTransaction.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id, status: 'active' }, { status: 'paused' }, { returnDocument: 'after' },
  );
  if (!rule) {
    await find(req);
    throw new HttpError(400, 'Only an active rule can be paused.');
  }
  await logActivity(req.user._id, 'recurring_paused', rule._id);
  res.json(rule);
});

// Dates missed while paused are skipped, not back-filled.
router.post('/:id/resume', async (req, res) => {
  const rule = await find(req);
  if (rule.status !== 'paused') throw new HttpError(400, 'Only a paused rule can be resumed.');
  const today = todayIn(req.user.timezone);
  if (rule.nextDueDate < today) rule.nextDueDate = nextOnOrAfter(rule, today);
  rule.status = ended(rule) ? 'completed' : 'active';
  await rule.save();
  await processRule(rule, req.user);
  await logActivity(req.user._id, 'recurring_resumed', rule._id);
  res.json(await fresh(rule));
});

// Cancelling keeps the rule, and everything it recorded, as history.
router.delete('/:id', async (req, res) => {
  const rule = await find(req);
  rule.status = 'cancelled';
  await rule.save();
  await logActivity(req.user._id, 'recurring_cancelled', rule._id);
  res.json({ message: 'Recurring transaction cancelled. Past records are kept.' });
});

export default router;
