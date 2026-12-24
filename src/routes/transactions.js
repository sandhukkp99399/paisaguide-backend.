import { Router } from 'express';
import { z } from 'zod';
import { body, HttpError, notFound, query } from '../lib/http.js';
import { date, id, money, optionalText, text, type } from '../lib/schemas.js';
import { Category, Transaction } from '../models.js';
import { logActivity } from '../services/activity.js';
import { checkBudgets } from '../services/notifications.js';

export const METHODS = ['cash', 'upi', 'card', 'bank transfer', 'wallet', 'other'];

export async function ownCategory(userId, categoryId, kind) {
  if (await Category.exists({ _id: categoryId, userId, type: kind })) return;
  const message = `Choose one of your ${kind} categories.`;
  throw new HttpError(400, message, { errors: [{ field: 'categoryId', message }] });
}
export const escapeRegex = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const schema = z.object({
  title: text('Title', 120), amount: money, type, categoryId: id, date,
  description: optionalText(), notes: optionalText(1000), paymentMethod: z.enum(METHODS).default('other'),
});
const SORT = {
  newest: { date: -1, _id: -1 }, oldest: { date: 1, _id: 1 }, highest: { amount: -1, _id: -1 }, lowest: { amount: 1, _id: 1 }, title: { title: 1, _id: 1 },
};
const list = z.object({
  type: type.optional(), categoryId: id.optional(), paymentMethod: z.enum(METHODS).optional(), recurringRuleId: id.optional(),
  from: date.optional(), to: date.optional(), q: z.string().trim().max(100).optional(),
  sort: z.enum(Object.keys(SORT)).default('newest'),
  page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20),
});

const router = Router();

router.get('/', query(list), async (req, res) => {
  const { q, from, to, sort, page, limit, ...exact } = req.filters;
  const filter = { userId: req.user._id, ...exact };
  if (from || to) filter.date = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  if (q) {
    const match = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ title: match }, { description: match }, { notes: match }];
  }
  const [data, total] = await Promise.all([
    Transaction.find(filter).sort(SORT[sort]).skip((page - 1) * limit).limit(limit).populate('categoryId', 'name icon').lean(),
    Transaction.countDocuments(filter),
  ]);
  res.json({ data, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

router.post('/', body(schema), async (req, res) => {
  await ownCategory(req.user._id, req.data.categoryId, req.data.type);
  const item = await Transaction.create({ ...req.data, userId: req.user._id });
  await logActivity(req.user._id, 'transaction_created', item._id, { type: item.type });
  await checkBudgets(req.user);
  res.status(201).json(item);
});

router.get('/:id', async (req, res) => {
  const item = await Transaction.findOne({ _id: req.params.id, userId: req.user._id }).populate('categoryId', 'name icon').lean();
  if (!item) throw notFound('Transaction');
  res.json(item);
});

router.put('/:id', body(schema), async (req, res) => {
  await ownCategory(req.user._id, req.data.categoryId, req.data.type);
  const item = await Transaction.findOneAndUpdate({ _id: req.params.id, userId: req.user._id }, req.data, { returnDocument: 'after', runValidators: true });
  if (!item) throw notFound('Transaction');
  await logActivity(req.user._id, 'transaction_updated', item._id, { type: item.type });
  await checkBudgets(req.user);
  res.json(item);
});

router.delete('/:id', async (req, res) => {
  const item = await Transaction.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!item) throw notFound('Transaction');
  await logActivity(req.user._id, 'transaction_deleted', item._id, { type: item.type });
  res.json({ message: 'Transaction deleted.' });
});

export default router;
