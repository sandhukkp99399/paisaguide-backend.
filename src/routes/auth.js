import { Router } from 'express';
import bcrypt from 'bcrypt';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config, CURRENCIES } from '../config.js';
import { body, HttpError } from '../lib/http.js';
import { isTimeZone } from '../lib/dates.js';
import { text } from '../lib/schemas.js';
import { endSession, requireUser, startSession } from '../middleware/auth.js';
import { Category, DEFAULT_CATEGORIES, FinancialProfile, User } from '../models.js';
import { logActivity } from '../services/activity.js';

export const password = z
  .string({ error: 'Password is required.' })
  .min(8, 'Use at least 8 characters.')
  .refine((v) => Buffer.byteLength(v) <= 72, 'That password is too long.')
  .refine((v) => /[a-z]/i.test(v) && /\d/.test(v), 'Include at least one letter and one number.');
const email = z.string({ error: 'Email is required.' }).trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address.'));

export const publicUser = (u) => ({
  id: u._id, fullName: u.fullName, email: u.email, currency: u.currency, timezone: u.timezone, preferences: u.preferences, createdAt: u.createdAt,
});

const limiter = (limit, options) =>
  rateLimit({
    windowMs: 15 * 60000, limit: config.test ? 1000 : limit, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in 15 minutes.' }, ...options,
  });
// Compared against when an email is unknown, so both cases take the same time.
const dummyHash = bcrypt.hashSync('not-a-real-password', config.bcryptRounds);

export async function createAccount({ fullName, email: address, password: plain, currency = 'INR', timezone = 'Asia/Kolkata' }) {
  const user = await User.create({ fullName, email: address, passwordHash: await bcrypt.hash(plain, config.bcryptRounds), currency, timezone });
  await Category.insertMany(
    Object.entries(DEFAULT_CATEGORIES).flatMap(([type, list]) => list.map(([name, icon]) => ({ userId: user._id, name, icon, type, isDefault: true }))),
  );
  await FinancialProfile.create({ userId: user._id });
  return user;
}

const router = Router();

const registration = z
  .object({
    fullName: text('Full name', 80),
    email,
    password,
    confirmPassword: z.string({ error: 'Confirm your password.' }),
    currency: z.enum(Object.keys(CURRENCIES)).optional(),
    timezone: z.string().refine(isTimeZone).optional().catch(undefined),
  })
  .refine((v) => v.password === v.confirmPassword, { error: 'The passwords do not match.', path: ['confirmPassword'] });

router.post('/register', limiter(20), body(registration), async (req, res) => {
  if (await User.exists({ email: req.data.email })) {
    const message = 'An account with this email already exists.';
    throw new HttpError(409, message, { errors: [{ field: 'email', message }] });
  }
  const user = await createAccount(req.data);
  await logActivity(user._id, 'account_created');
  startSession(res, user);
  res.status(201).json({ user: publicUser(user) });
});

const credentials = z.object({ email, password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200) });

router.post('/login', limiter(10, { skipSuccessfulRequests: true }), body(credentials), async (req, res) => {
  const user = await User.findOne({ email: req.data.email }).select('+passwordHash');
  const ok = await bcrypt.compare(req.data.password, user?.passwordHash || dummyHash);
  if (!user || !ok) {
    if (user) await logActivity(user._id, 'login_failed');
    throw new HttpError(401, 'Incorrect email or password.');
  }
  await logActivity(user._id, 'login');
  startSession(res, user);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  endSession(res);
  res.json({ message: 'Logged out.' });
});
router.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

export default router;
