import { Router } from 'express';
import { z } from 'zod';
import { body, HttpError, notFound } from '../lib/http.js';
import { text, type } from '../lib/schemas.js';
import { Budget, Category, RecurringTransaction, Transaction } from '../models.js';

const icon = z.string().regex(/^[a-z0-9-]{1,40}$/).optional();
const router = Router();
const duplicate = (error) => {
  if (error.code === 11000) throw new HttpError(409, 'You already have a category with that name.');
  throw error;
};

router.get('/', async (req, res) => {
  res.json(await Category.find({ userId: req.user._id }).sort({ type: 1, isDefault: -1, _id: 1 }).lean());
});

router.post('/', body(z.object({ name: text('Name', 40), type, icon })), async (req, res) => {
  if ((await Category.countDocuments({ userId: req.user._id })) >= 200) throw new HttpError(400, 'You have reached the limit of 200 categories.');
  res.status(201).json(await Category.create({ ...req.data, userId: req.user._id }).catch(duplicate));
});

router.put('/:id', body(z.object({ name: text('Name', 40), icon })), async (req, res) => {
  const item = await Category.findOneAndUpdate({ _id: req.params.id, userId: req.user._id }, req.data, { returnDocument: 'after' }).catch(duplicate);
  if (!item) throw notFound('Category');
  res.json(item);
});

router.delete('/:id', async (req, res) => {
  const userId = req.user._id;
  const item = await Category.findOne({ _id: req.params.id, userId });
  if (!item) throw notFound('Category');
  const used = await Promise.all([
    Transaction.exists({ userId, categoryId: item._id }),
    RecurringTransaction.exists({ userId, categoryId: item._id }),
    Budget.exists({ userId, 'categoryLimits.categoryId': item._id }),
  ]);
  if (used.some(Boolean)) throw new HttpError(409, 'This category is used by your records. Move them to another category first, or rename this one.');
  await Category.deleteOne({ _id: item._id, userId });
  res.json({ message: 'Category deleted.' });
});

export default router;
