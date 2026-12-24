// Notifications, learning centre and global search.
import { Router } from 'express';
import { z } from 'zod';
import { body, notFound, query } from '../lib/http.js';
import { date } from '../lib/schemas.js';
import { ArticleProgress, Budget, LearningArticle, Notification, SavingsGoal, Transaction } from '../models.js';
import { escapeRegex } from './transactions.js';

export const notifications = Router();
const visible = (req) => ({ userId: req.user._id, deleted: false });

notifications.get('/', query(z.object({ page: z.coerce.number().int().min(1).max(1000).default(1), unread: z.enum(['true', 'false']).optional() })), async (req, res) => {
  const { page, unread: only } = req.filters;
  const filter = { ...visible(req), ...(only === 'true' && { read: false }) };
  const [data, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 20).limit(20).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...visible(req), read: false }),
  ]);
  res.json({ data, total, unread, page, pages: Math.max(1, Math.ceil(total / 20)) });
});

notifications.post('/read-all', async (req, res) => {
  await Notification.updateMany({ ...visible(req), read: false }, { read: true });
  res.json({ message: 'All notifications marked as read.' });
});

notifications.patch('/:id', body(z.object({ read: z.boolean() })), async (req, res) => {
  const item = await Notification.findOneAndUpdate({ ...visible(req), _id: req.params.id }, { read: req.data.read }, { returnDocument: 'after' });
  if (!item) throw notFound('Notification');
  res.json(item);
});

notifications.delete('/:id', async (req, res) => {
  const item = await Notification.findOneAndUpdate({ ...visible(req), _id: req.params.id }, { deleted: true, read: true });
  if (!item) throw notFound('Notification');
  res.json({ message: 'Notification deleted.' });
});

export const learn = Router();
const withProgress = (article, p) => ({ ...article, progress: p?.progress || 0, bookmarked: p?.bookmarked || false });

learn.get('/', async (req, res) => {
  const [articles, progress] = await Promise.all([
    LearningArticle.find({ published: true }).select('-content').sort({ featured: -1, _id: 1 }).lean(),
    ArticleProgress.find({ userId: req.user._id }).lean(),
  ]);
  res.json(articles.map((a) => withProgress(a, progress.find((p) => String(p.articleId) === String(a._id)))));
});

learn.get('/:slug', async (req, res) => {
  const article = await LearningArticle.findOne({ slug: req.params.slug, published: true }).lean();
  if (!article) throw notFound('Article');
  res.json(withProgress(article, await ArticleProgress.findOne({ userId: req.user._id, articleId: article._id }).lean()));
});

learn.put('/:slug/progress', body(z.object({ progress: z.number().int().min(0).max(100).default(0), bookmarked: z.boolean().optional() })), async (req, res) => {
  const article = await LearningArticle.findOne({ slug: req.params.slug, published: true }).select('_id').lean();
  if (!article) throw notFound('Article');
  const { progress, bookmarked } = req.data;
  const p = await ArticleProgress.findOneAndUpdate(
    { userId: req.user._id, articleId: article._id },
    { $max: { progress }, ...(bookmarked !== undefined && { $set: { bookmarked } }) },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false },
  ).lean();
  res.json({ progress: p.progress, bookmarked: p.bookmarked || false });
});

export const search = Router();
const searchQuery = z.object({
  q: z.string({ error: 'Type something to search for.' }).trim().min(1, 'Type something to search for.').max(100),
  type: z.enum(['all', 'income', 'expense', 'budgets', 'goals', 'articles']).default('all'),
  from: date.optional(), to: date.optional(), limit: z.coerce.number().int().min(1).max(25).default(10),
});

search.get('/', query(searchQuery), async (req, res) => {
  const { q, type, from, to, limit } = req.filters;
  const match = new RegExp(escapeRegex(q), 'i');
  const userId = req.user._id;
  const want = (kind) => type === 'all' || type === kind;
  const within = from || to ? { ...(from && { $gte: from }), ...(to && { $lte: to }) } : null;
  const entries = (kind) =>
    want(kind)
      ? Transaction.find({ userId, type: kind, ...(within && { date: within }), $or: [{ title: match }, { description: match }, { notes: match }] })
        .sort({ date: -1 }).limit(limit).populate('categoryId', 'name icon').lean()
      : [];
  const [income, expense, budgets, goals, articles] = await Promise.all([
    entries('income'),
    entries('expense'),
    want('budgets') ? Budget.find({ userId, name: match, ...(to && { startDate: { $lte: to } }), ...(from && { endDate: { $gte: from } }) }).limit(limit).lean() : [],
    want('goals') ? SavingsGoal.find({ userId, $or: [{ goalName: match }, { description: match }], ...(within && { targetDate: within }) }).limit(limit).lean() : [],
    want('articles') && !within ? LearningArticle.find({ published: true, $or: [{ title: match }, { summary: match }, { category: match }] }).select('title slug category summary').limit(limit).lean() : [],
  ]);
  res.json({ income, expense, budgets, goals, articles, total: income.length + expense.length + budgets.length + goals.length + articles.length });
});
