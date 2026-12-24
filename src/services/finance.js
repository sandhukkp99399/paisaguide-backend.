import mongoose from 'mongoose';
import { Budget, RecurringTransaction, SavingsContribution, SavingsGoal, Transaction } from '../models.js';
import { addMonths, diffDays, diffMonths, endOfMonth, monthsIn, previousPeriod, startOfMonth, todayIn } from '../lib/dates.js';
import { percent } from '../lib/money.js';
import { budgetUtilization, goalFigures, monthlyEquivalent, remainingBalance, savingsRate } from './calc.js';

const oid = (id) => new mongoose.Types.ObjectId(String(id));
const between = (userId, { from, to }) => ({ userId: oid(userId), date: { $gte: from, $lte: to } });

export async function totals(userId, period) {
  const rows = await Transaction.aggregate([{ $match: between(userId, period) }, { $group: { _id: '$type', sum: { $sum: '$amount' }, count: { $sum: 1 } } }]);
  const pick = (t) => rows.find((r) => r._id === t) || { sum: 0, count: 0 };
  const income = pick('income').sum;
  const expenses = pick('expense').sum;
  return { income, expenses, balance: remainingBalance(income, expenses), savingsRate: savingsRate(income, expenses), count: pick('income').count + pick('expense').count };
}

export async function byCategory(userId, period, type = 'expense') {
  const rows = await Transaction.aggregate([
    { $match: { ...between(userId, period), type } },
    { $group: { _id: '$categoryId', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'category' } },
    { $sort: { amount: -1, _id: 1 } },
  ]);
  const total = rows.reduce((sum, r) => sum + r.amount, 0);
  return rows.map((r) => ({ categoryId: String(r._id), name: r.category[0]?.name || 'Uncategorised', icon: r.category[0]?.icon || 'tag', amount: r.amount, count: r.count, share: percent(r.amount, total) }));
}

export async function monthlyTrend(userId, period) {
  const rows = await Transaction.aggregate([
    { $match: between(userId, period) },
    { $group: { _id: { month: { $substrBytes: ['$date', 0, 7] }, type: '$type' }, sum: { $sum: '$amount' } } },
  ]);
  const value = (month, type) => rows.find((r) => r._id.month === month && r._id.type === type)?.sum || 0;
  const all = monthsIn(period.from, period.to).map((month) => {
    const income = value(month, 'income');
    const expenses = value(month, 'expense');
    return { month, income, expenses, savings: income - expenses };
  });
  // Months before the first record are unknown, not zero.
  const first = all.findIndex((m) => m.income || m.expenses);
  return first < 0 ? [] : all.slice(first);
}

export async function comparePeriods(user, period) {
  const { current, previous } = previousPeriod(period, todayIn(user.timezone));
  const [now, before] = await Promise.all([totals(user._id, current), totals(user._id, previous)]);
  if (!before.count || !now.count) return { available: false, current, previous };
  // If records only begin part-way through the earlier period, any percentage would mislead.
  // A gap of up to a tenth of the period is normal: nobody records something every day.
  const first = await Transaction.findOne({ userId: user._id }).sort({ date: 1 }).select('date').lean();
  const grace = Math.floor((diffDays(previous.from, previous.to) + 1) / 10);
  if (diffDays(previous.from, first.date) > grace) return { available: false, current, previous };
  const change = (a, b) => ({ current: a, previous: b, difference: a - b, percent: b > 0 ? percent(a - b, b) : null });
  return { available: true, current, previous, income: change(now.income, before.income), expenses: change(now.expenses, before.expenses), savings: change(now.balance, before.balance) };
}

export async function budgetWithUsage(userId, budget) {
  const spending = await byCategory(userId, { from: budget.startDate, to: budget.endDate });
  const spent = spending.reduce((sum, c) => sum + c.amount, 0);
  const plain = budget.toObject ? budget.toObject() : budget;
  return {
    ...plain,
    spent,
    remaining: plain.totalLimit - spent,
    utilization: budgetUtilization(spent, plain.totalLimit),
    categories: plain.categoryLimits.map(({ categoryId, limit }) => {
      const key = String(categoryId?._id || categoryId);
      const used = spending.find((c) => c.categoryId === key)?.amount || 0;
      return { categoryId: key, name: categoryId?.name, limit, spent: used, remaining: limit - used, utilization: budgetUtilization(used, limit) };
    }),
    unbudgeted: spending.filter((c) => !plain.categoryLimits.some((l) => String(l.categoryId?._id || l.categoryId) === c.categoryId)),
  };
}

export async function budgetsIn(userId, { from, to }, extra = {}) {
  const budgets = await Budget.find({ userId, startDate: { $lte: to }, endDate: { $gte: from }, ...extra }).sort({ startDate: -1 }).limit(60).populate('categoryLimits.categoryId', 'name');
  return Promise.all(budgets.map((b) => budgetWithUsage(userId, b)));
}

export async function goalsWithFigures(user, filter = {}) {
  const today = todayIn(user.timezone);
  const [goals, flows] = await Promise.all([
    SavingsGoal.find({ userId: user._id, ...filter }).sort({ status: 1, targetDate: 1 }).lean(),
    SavingsContribution.aggregate([
      { $match: { userId: oid(user._id), type: { $ne: 'opening' } } },
      { $group: { _id: '$goalId', first: { $min: '$date' }, net: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, { $multiply: ['$amount', -1] }, '$amount'] } } } },
    ]),
  ]);
  return goals.map((g) => {
    const flow = flows.find((f) => String(f._id) === String(g._id));
    const pace = flow ? flow.net / Math.max(1, diffMonths(flow.first, today) + 1) : 0;
    return { ...g, ...goalFigures(g, today, pace) };
  });
}

export async function goalFlow(userId, { from, to }) {
  const rows = await SavingsContribution.aggregate([{ $match: { ...between(userId, { from, to }), type: { $ne: 'opening' } } }, { $group: { _id: '$type', sum: { $sum: '$amount' } } }]);
  const sum = (t) => rows.find((r) => r._id === t)?.sum || 0;
  return { contributed: sum('contribution'), withdrawn: sum('withdrawal'), net: sum('contribution') - sum('withdrawal') };
}

export async function spendingFrequency(userId, period) {
  const rows = await Transaction.find({ ...between(userId, period), type: 'expense' }).select('date amount').lean();
  const days = Array.from({ length: 7 }, (_, i) => ({ weekday: i, count: 0, amount: 0 }));
  rows.forEach((r) => { const d = days[new Date(r.date).getUTCDay()]; d.count += 1; d.amount += r.amount; });
  return { transactions: rows.length, activeDays: new Set(rows.map((r) => r.date)).size, daysInPeriod: diffDays(period.from, period.to) + 1, weekdays: days };
}

export async function recurringSummary(userId) {
  const rules = await RecurringTransaction.find({ userId, status: 'active' }).sort({ nextDueDate: 1 }).populate('categoryId', 'name icon').lean();
  const items = rules.map((r) => ({ _id: r._id, title: r.title, type: r.type, amount: r.amount, frequency: r.frequency, nextDueDate: r.nextDueDate, category: r.categoryId, monthly: monthlyEquivalent(r.amount, r.frequency) }));
  const sum = (t) => items.filter((i) => i.type === t).reduce((s, i) => s + i.monthly, 0);
  return { items, monthlyExpenses: sum('expense'), monthlyIncome: sum('income') };
}

export async function overview(user, period) {
  const [sums, budgets, goals, flow, recent, recurring, any] = await Promise.all([
    totals(user._id, period),
    budgetsIn(user._id, period, { period: 'monthly' }),
    goalsWithFigures(user),
    goalFlow(user._id, period),
    Transaction.find({ userId: user._id, date: { $lte: period.to } }).sort({ date: -1, _id: -1 }).limit(6).populate('categoryId', 'name icon').lean(),
    recurringSummary(user._id),
    Transaction.exists({ userId: user._id }),
  ]);
  const limit = budgets.reduce((s, b) => s + b.totalLimit, 0);
  const spent = budgets.reduce((s, b) => s + b.spent, 0);
  return {
    period, ...sums, netSavings: sums.balance, movedToGoals: flow.net,
    budget: { count: budgets.length, limit, spent, utilization: budgetUtilization(spent, limit) },
    budgets: budgets.slice(0, 3),
    activeGoals: goals.filter((g) => g.status === 'active').length,
    goals: goals.filter((g) => g.status !== 'paused').slice(0, 4),
    recent, upcoming: recurring.items.slice(0, 4),
    onboarding: { transaction: Boolean(any), budget: Boolean(limit) || Boolean(await Budget.exists({ userId: user._id })), goal: goals.length > 0 },
  };
}

export async function analytics(user, period) {
  const trendFrom = [period.from, addMonths(startOfMonth(period.to), -5)].sort()[0];
  const [sums, trend, categories, incomeCategories, comparison, frequency, recurring, goals, budgets] = await Promise.all([
    totals(user._id, period),
    monthlyTrend(user._id, { from: trendFrom, to: endOfMonth(period.to) }),
    byCategory(user._id, period),
    byCategory(user._id, period, 'income'),
    comparePeriods(user, period),
    spendingFrequency(user._id, period),
    recurringSummary(user._id),
    goalsWithFigures(user),
    budgetsIn(user._id, period),
  ]);
  return { period, totals: sums, trend, categories, incomeCategories, comparison, frequency, recurring, goals, budgets };
}