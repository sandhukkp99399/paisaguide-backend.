import { Budget, Notification, RecurringTransaction } from '../models.js';
import { addDays, addMonths, endOfMonth, readable, startOfMonth, todayIn } from '../lib/dates.js';
import { formatMoney } from '../lib/money.js';
import { budgetWithUsage, goalsWithFigures, totals } from './finance.js';

// The unique dedupeKey means each alert is sent at most once, even after it is deleted.
export async function notify(user, { type, title, message, link, dedupeKey }) {
  if (user.preferences?.notifications?.[type] === false) return false;
  const result = await Notification.updateOne(
    { userId: user._id, dedupeKey },
    { $setOnInsert: { type, title, message, link, read: false, deleted: false, createdAt: new Date() } },
    { upsert: true },
  ).catch((error) => { if (error.code === 11000) return { upsertedCount: 0 }; throw error; });
  return result.upsertedCount > 0;
}

export async function checkBudgets(user) {
  const today = todayIn(user.timezone);
  const budgets = await Budget.find({ userId: user._id, startDate: { $lte: today }, endDate: { $gte: today } }).populate('categoryLimits.categoryId', 'name');
  for (const budget of budgets) {
    const usage = await budgetWithUsage(user._id, budget);
    const lines = [{ key: 'total', label: budget.name, ...usage, limit: usage.totalLimit }, ...usage.categories.map((c) => ({ key: c.categoryId, label: `${c.name} in ${budget.name}`, ...c }))];
    for (const line of lines) {
      if (line.utilization === null) continue;
      const amounts = `${formatMoney(line.spent, user.currency)} of ${formatMoney(line.limit, user.currency)} spent.`;
      if (line.utilization > 100) {
        await notify(user, { type: 'budget_exceeded', title: `${line.label} is over budget`, message: amounts, link: '/app/budgets', dedupeKey: `budget:${budget._id}:${line.key}:over:${line.limit}` });
        continue;
      }
      const reached = Math.max(0, ...user.preferences.budgetThresholds.filter((t) => t <= line.utilization));
      if (reached) {
        await notify(user, { type: 'budget_warning', title: `${line.label} has reached ${reached}%`, message: amounts, link: '/app/budgets', dedupeKey: `budget:${budget._id}:${line.key}:${reached}:${line.limit}` });
      }
    }
  }
}

export async function dailyChecks(user) {
  const today = todayIn(user.timezone);
  await checkBudgets(user);

  const soon = await RecurringTransaction.find({ userId: user._id, status: 'active', type: 'expense', nextDueDate: { $gte: today, $lte: addDays(today, 3) } });
  for (const rule of soon) {
    await notify(user, { type: 'recurring_reminder', title: `${rule.title} is due on ${readable(rule.nextDueDate)}`, message: `${formatMoney(rule.amount, user.currency)} will be recorded on that date.`, link: '/app/recurring', dedupeKey: `recurring:${rule._id}:${rule.nextDueDate}` });
  }

  for (const goal of await goalsWithFigures(user, { status: 'active' })) {
    if (goal.overdue || goal.targetDate <= addDays(today, 30)) {
      await notify(user, {
        type: 'goal_reminder', title: goal.overdue ? `${goal.goalName} has passed its target date` : `${goal.goalName} is due by ${readable(goal.targetDate)}`,
        message: `${formatMoney(goal.remaining, user.currency)} left to save.`, link: '/app/goals', dedupeKey: `goal:${goal._id}:${goal.targetDate}:${today.slice(0, 7)}`,
      });
    }
  }

  const start = addMonths(startOfMonth(today), -1);
  const last = await totals(user._id, { from: start, to: endOfMonth(start) });
  if (last.count) {
    await notify(user, {
      type: 'monthly_summary', title: `Your summary for ${readable(start).slice(2)}`,
      message: `Income ${formatMoney(last.income, user.currency)}, expenses ${formatMoney(last.expenses, user.currency)}, balance ${formatMoney(last.balance, user.currency)}.`,
      link: '/app/reports', dedupeKey: `summary:${start}`,
    });
  }
}