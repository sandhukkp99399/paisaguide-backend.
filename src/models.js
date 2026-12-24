import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const { ObjectId } = Schema.Types;
const owner = { type: ObjectId, ref: 'User', required: true };
const minor = { type: Number, required: true, validate: { validator: Number.isSafeInteger, message: 'Amounts are whole minor units.' } };
const day = { type: String, match: /^\d{4}-\d{2}-\d{2}$/ };
const kind = { type: String, enum: ['income', 'expense'], required: true };

export const NOTIFICATION_TYPES = ['budget_warning', 'budget_exceeded', 'goal_reminder', 'recurring_reminder', 'monthly_summary', 'account_activity'];

const userSchema = new Schema({
  fullName: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  tokenVersion: { type: Number, default: 0 },
  currency: { type: String, default: 'INR' },
  timezone: { type: String, default: 'Asia/Kolkata' },
  preferences: {
    notifications: Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, { type: Boolean, default: true }])),
    budgetThresholds: { type: [Number], default: [50, 75, 90, 100] },
  },
}, { timestamps: true });

const transactionSchema = new Schema({
  userId: owner,
  title: { type: String, required: true },
  amount: minor,
  type: kind,
  categoryId: { type: ObjectId, ref: 'Category', required: true },
  date: { ...day, required: true },
  description: { type: String, default: '' },
  notes: { type: String, default: '' },
  paymentMethod: { type: String, default: 'other' },
  recurringRuleId: { type: ObjectId, ref: 'RecurringTransaction' },
  occurrenceDate: day,
}, { timestamps: true });
transactionSchema.index({ userId: 1, date: -1, _id: -1 });
transactionSchema.index({ userId: 1, categoryId: 1, date: -1 });
// The guarantee that a recurring rule produces each due date once, whatever restarts or overlaps.
transactionSchema.index({ recurringRuleId: 1, occurrenceDate: 1 }, { unique: true, partialFilterExpression: { recurringRuleId: { $exists: true } } });

const categorySchema = new Schema({
  userId: owner, name: { type: String, required: true }, type: kind,
  icon: { type: String, default: 'tag' }, isDefault: { type: Boolean, default: false },
}, { timestamps: true });
categorySchema.index({ userId: 1, type: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

const budgetSchema = new Schema({
  userId: owner,
  name: { type: String, required: true },
  period: { type: String, enum: ['monthly', 'custom'], default: 'monthly' },
  month: Number, year: Number,
  startDate: { ...day, required: true }, endDate: { ...day, required: true },
  totalLimit: minor,
  categoryLimits: [new Schema({ categoryId: { type: ObjectId, ref: 'Category', required: true }, limit: minor }, { _id: false })],
}, { timestamps: true });
budgetSchema.index({ userId: 1, startDate: -1 });
budgetSchema.index({ userId: 1, year: 1, month: 1 }, { unique: true, partialFilterExpression: { period: 'monthly' } });

const goalSchema = new Schema({
  userId: { ...owner, index: true },
  goalName: { type: String, required: true },
  targetAmount: minor,
  currentAmount: { ...minor, default: 0 },
  targetDate: { ...day, required: true },
  description: { type: String, default: '' },
  priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  status: { type: String, enum: ['active', 'paused', 'completed'], default: 'active' },
}, { timestamps: true });

const contributionSchema = new Schema({
  userId: owner, goalId: { type: ObjectId, ref: 'SavingsGoal', required: true },
  amount: minor, type: { type: String, enum: ['opening', 'contribution', 'withdrawal'], required: true },
  date: { ...day, required: true }, description: { type: String, default: '' },
}, { timestamps: { createdAt: true, updatedAt: false } });
contributionSchema.index({ userId: 1, goalId: 1, date: -1 });

const profileSchema = new Schema({
  userId: { ...owner, unique: true },
  monthlyIncome: { type: Number, default: 0 }, existingSavings: { type: Number, default: 0 },
  monthlySavingsTarget: { type: Number, default: 0 }, financialPreferences: { type: String, default: '' },
}, { timestamps: { createdAt: false, updatedAt: true } });

const recurringSchema = new Schema({
  userId: { ...owner, index: true },
  title: { type: String, required: true }, amount: minor, type: kind,
  categoryId: { type: ObjectId, ref: 'Category', required: true },
  paymentMethod: { type: String, default: 'other' },
  frequency: { type: String, enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'], required: true },
  startDate: { ...day, required: true }, endDate: day, nextDueDate: day,
  status: { type: String, enum: ['active', 'paused', 'completed', 'cancelled'], default: 'active' },
}, { timestamps: true });
recurringSchema.index({ status: 1, nextDueDate: 1 });

const notificationSchema = new Schema({
  userId: owner, title: { type: String, required: true }, message: { type: String, required: true },
  type: { type: String, enum: NOTIFICATION_TYPES, required: true },
  link: String, read: { type: Boolean, default: false },
  deleted: { type: Boolean, default: false }, // kept hidden so the same alert is not sent again
  dedupeKey: { type: String, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
notificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 400 * 86400 });

const activitySchema = new Schema({
  userId: owner, action: { type: String, required: true }, referenceId: ObjectId, metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: { createdAt: true, updatedAt: false } });
activitySchema.index({ userId: 1, createdAt: -1 });
activitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 86400 });

const articleSchema = new Schema({
  title: { type: String, required: true }, slug: { type: String, required: true, unique: true },
  category: { type: String, required: true }, summary: String, content: { type: String, required: true },
  readingTime: Number, featured: { type: Boolean, default: false }, published: { type: Boolean, default: true },
}, { timestamps: true });

const progressSchema = new Schema({
  userId: owner, articleId: { type: ObjectId, ref: 'LearningArticle', required: true },
  progress: { type: Number, default: 0, min: 0, max: 100 }, bookmarked: { type: Boolean, default: false },
}, { timestamps: true });
progressSchema.index({ userId: 1, articleId: 1 }, { unique: true });

export const User = model('User', userSchema);
export const Transaction = model('Transaction', transactionSchema);
export const Category = model('Category', categorySchema);
export const Budget = model('Budget', budgetSchema);
export const SavingsGoal = model('SavingsGoal', goalSchema);
export const SavingsContribution = model('SavingsContribution', contributionSchema);
export const FinancialProfile = model('FinancialProfile', profileSchema);
export const RecurringTransaction = model('RecurringTransaction', recurringSchema);
export const Notification = model('Notification', notificationSchema);
export const AccountActivity = model('AccountActivity', activitySchema);
export const LearningArticle = model('LearningArticle', articleSchema);
export const ArticleProgress = model('ArticleProgress', progressSchema);

// Everything that belongs to one user, for account deletion.
export const OWNED = [Transaction, Category, Budget, SavingsGoal, SavingsContribution, FinancialProfile, RecurringTransaction, Notification, AccountActivity, ArticleProgress];

export const DEFAULT_CATEGORIES = {
  expense: [['Food', 'utensils'], ['Transportation', 'car'], ['Shopping', 'shopping-bag'], ['Housing', 'house'], ['Education', 'graduation-cap'], ['Healthcare', 'heart-pulse'], ['Entertainment', 'clapperboard'], ['Utilities', 'plug'], ['Travel', 'plane'], ['Other', 'tag']],
  income: [['Salary', 'briefcase'], ['Freelancing', 'laptop'], ['Business', 'store'], ['Investments received', 'trending-up'], ['Rental income', 'key'], ['Other income', 'tag']],
};