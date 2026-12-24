import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { config, CURRENCIES } from '../config.js';
import { body, HttpError, query } from '../lib/http.js';
import { isTimeZone } from '../lib/dates.js';
import { moneyOrZero, optionalText, text } from '../lib/schemas.js';
import { endSession, startSession } from '../middleware/auth.js';
import {
  AccountActivity, Budget, FinancialProfile, NOTIFICATION_TYPES, OWNED, RecurringTransaction, SavingsGoal, Transaction, User,
} from '../models.js';
import { logActivity } from '../services/activity.js';
import { notify } from '../services/notifications.js';
import { password, publicUser } from './auth.js';

const router = Router();

const checkPassword = async (user, plain) => {
  const { passwordHash } = await User.findById(user._id).select('+passwordHash');
  if (await bcrypt.compare(plain, passwordHash)) return;
  const message = 'Your current password is incorrect.';
  throw new HttpError(400, message, { errors: [{ field: 'currentPassword', message }] });
};
const currentPassword = z.string({ error: 'Enter your current password.' }).min(1, 'Enter your current password.').max(200);

router.get('/profile', async (req, res) => {
  res.json({ user: publicUser(req.user), profile: await FinancialProfile.findOne({ userId: req.user._id }).lean() });
});

const profileSchema = z.object({
  fullName: text('Full name', 80), monthlyIncome: moneyOrZero, existingSavings: moneyOrZero, monthlySavingsTarget: moneyOrZero, financialPreferences: optionalText(),
});
router.put('/profile', body(profileSchema), async (req, res) => {
  const { fullName, ...profile } = req.data;
  req.user.fullName = fullName;
  await req.user.save();
  const saved = await FinancialProfile.findOneAndUpdate({ userId: req.user._id }, profile, { upsert: true, returnDocument: 'after' });
  await logActivity(req.user._id, 'profile_updated');
  res.json({ user: publicUser(req.user), profile: saved });
});

const settingsSchema = z.object({
  currency: z.enum(Object.keys(CURRENCIES), { error: 'Choose a supported currency.' }),
  timezone: z.string().refine(isTimeZone, 'Choose a valid time zone.'),
  notifications: z.object(Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, z.boolean()]))),
  budgetThresholds: z.array(z.number().int().min(1).max(100)).max(10).transform((v) => [...new Set(v)].sort((a, b) => a - b)),
  confirmCurrency: z.boolean().default(false),
});
router.put('/settings', body(settingsSchema), async (req, res) => {
  const { currency, timezone, notifications, budgetThresholds, confirmCurrency } = req.data;
  if (currency !== req.user.currency && !confirmCurrency) {
    const used = await Promise.all([Transaction, Budget, SavingsGoal, RecurringTransaction].map((m) => m.exists({ userId: req.user._id })));
    if (used.some(Boolean)) {
      throw new HttpError(409, `Your existing amounts will not be converted. They will keep the same numbers and be shown in ${currency}.`, { needsConfirmation: true });
    }
  }
  req.user.set({ currency, timezone, preferences: { notifications, budgetThresholds } });
  await req.user.save();
  await logActivity(req.user._id, 'settings_updated', undefined, { currency });
  res.json({ user: publicUser(req.user) });
});

router.put('/password', body(z.object({ currentPassword, newPassword: password })), async (req, res) => {
  await checkPassword(req.user, req.data.currentPassword);
  req.user.passwordHash = await bcrypt.hash(req.data.newPassword, config.bcryptRounds);
  req.user.tokenVersion += 1;
  await req.user.save();
  await logActivity(req.user._id, 'password_changed');
  await notify(req.user, {
    type: 'account_activity', title: 'Your password was changed', message: 'Other devices have been logged out. If this was not you, change it again right away.',
    link: '/app/activity', dedupeKey: `password:${req.user.tokenVersion}`,
  });
  startSession(res, req.user);
  res.json({ message: 'Password changed. Other devices have been logged out.' });
});

router.delete('/', body(z.object({ currentPassword })), async (req, res) => {
  await checkPassword(req.user, req.data.currentPassword);
  // The user goes first: that ends all access even if a later step is interrupted.
  await User.deleteOne({ _id: req.user._id });
  await Promise.all(OWNED.map((m) => m.deleteMany({ userId: req.user._id })));
  endSession(res);
  res.json({ message: 'Your account and all of its records have been deleted.' });
});

router.get('/activity', query(z.object({ page: z.coerce.number().int().min(1).max(10000).default(1) })), async (req, res) => {
  const filter = { userId: req.user._id };
  const { page } = req.filters;
  const [data, total] = await Promise.all([
    AccountActivity.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 25).limit(25).lean(),
    AccountActivity.countDocuments(filter),
  ]);
  res.json({ data, total, page, pages: Math.max(1, Math.ceil(total / 25)) });
});

export default router;
