import { FinancialProfile } from '../models.js';
import { addMonths, endOfMonth, previousPeriod, readable, startOfMonth, todayIn } from '../lib/dates.js';
import { formatMoney, percent } from '../lib/money.js';
import { budgetsIn, byCategory, comparePeriods, goalsWithFigures, monthlyTrend, recurringSummary, totals } from './finance.js';

const ORDER = { high: 0, medium: 1, low: 2 };

// Ten plain rules over the user's own records. A rule stays silent when it lacks the data to be sure.
export async function buildInsights(user, period) {
  const today = todayIn(user.timezone);
  const month = startOfMonth(today);
  const history = { from: addMonths(month, -3), to: endOfMonth(addMonths(month, -1)) };
  const [sums, categories, budgets, goals, comparison, recurring, past, pastCategories, profile] = await Promise.all([
    totals(user._id, period), byCategory(user._id, period), budgetsIn(user._id, period), goalsWithFigures(user),
    comparePeriods(user, period), recurringSummary(user._id), monthlyTrend(user._id, history), byCategory(user._id, history),
    FinancialProfile.findOne({ userId: user._id }).lean(),
  ]);
  const cash = (v) => formatMoney(v, user.currency);
  const out = [];
  const add = (id, priority, tone, title, description, amount, action, module) => out.push({ id, priority, tone, title, description, amount, action, module, createdAt: new Date() });

  if (sums.expenses > sums.income && sums.income > 0) {
    add('overspend', 'high', 'warning', 'You spent more than you earned', `Expenses were ${cash(sums.expenses - sums.income)} higher than income in this period.`, sums.expenses - sums.income, 'Look through your largest expenses and see which ones could wait.', 'expenses');
  } else if (sums.income > sums.expenses && sums.count > 1) {
    add('positive', 'low', 'good', 'Your cash flow is positive', `You kept ${cash(sums.balance)} after expenses, which is ${sums.savingsRate}% of income.`, sums.balance, 'Consider moving part of it into a savings goal.', 'goals');
  }

  const top = categories[0];
  if (top && categories.length > 1 && top.share >= 35) {
    add('top-category', 'medium', 'info', `${top.name} is your largest expense`, `It made up ${top.share}% of your spending, ${cash(top.amount)} in total.`, top.amount,
      budgets.some((b) => b.categories.some((c) => c.categoryId === top.categoryId)) ? 'See the entries behind it in Expenses.' : `A category limit for ${top.name} can help you keep track.`, budgets.some((b) => b.categories.some((c) => c.categoryId === top.categoryId)) ? 'expenses' : 'budgets');
  }

  for (const b of budgets) {
    const lines = [{ name: b.name, ...b, limit: b.totalLimit }, ...b.categories.map((c) => ({ ...c, name: `${c.name} (${b.name})` }))];
    for (const [i, line] of lines.entries()) {
      if (line.utilization > 100) add(`over-${b._id}-${i}`, 'high', 'warning', `${line.name} is over budget`, `You have spent ${cash(line.spent)} against a limit of ${cash(line.limit)}.`, line.spent - line.limit, 'Review these expenses, or adjust the limit if it was too low.', 'budgets');
      else if (line.utilization >= 75) add(`near-${b._id}-${i}`, 'medium', 'info', `${line.name} is ${line.utilization}% used`, `${cash(line.remaining)} is left until ${readable(b.endDate)}.`, line.remaining, 'Check what is still to come before the period ends.', 'budgets');
    }
  }

  for (const g of goals.filter((x) => x.status === 'active')) {
    if (g.overdue) add(`goal-${g._id}`, 'medium', 'warning', `${g.goalName} has passed its target date`, `${cash(g.remaining)} is still to be saved.`, g.remaining, 'Set a new date that fits your current savings pace.', 'goals');
    else if (g.estimatedCompletion && g.estimatedCompletion > g.targetDate) add(`goal-${g._id}`, 'medium', 'info', `${g.goalName} may finish late`, `At your recorded pace it would complete around ${readable(g.estimatedCompletion)}, after the target of ${readable(g.targetDate)}.`, g.requiredMonthly, `Saving ${cash(g.requiredMonthly)} a month would meet the date.`, 'goals');
    else if (g.progress >= 50) add(`goal-${g._id}`, 'low', 'good', `${g.goalName} is ${g.progress}% complete`, `${cash(g.remaining)} to go.`, g.remaining, 'Keep contributions regular to stay on course.', 'goals');
  }

  if (comparison.available && comparison.expenses.percent !== null && Math.abs(comparison.expenses.percent) >= 10) {
    const { difference, percent: p } = comparison.expenses;
    const up = difference > 0;
    add('compare', up ? 'medium' : 'low', up ? 'info' : 'good', `Spending is ${up ? 'up' : 'down'} ${Math.abs(p)}%`, `You spent ${cash(Math.abs(difference))} ${up ? 'more' : 'less'} than in the previous equivalent period.`, Math.abs(difference), up ? 'Compare categories in Analytics to see what changed.' : 'See which changes made the difference in Analytics.', 'analytics');
  }

  // Unusual: the latest month to date is well above the recent monthly average for the category.
  const activeMonths = past.filter((m) => m.expenses > 0).length;
  if (activeMonths >= 2) {
    const { current } = previousPeriod({ from: month, to: endOfMonth(today) }, today);
    const thisMonth = await byCategory(user._id, current);
    const spentNow = thisMonth.reduce((s, c) => s + c.amount, 0);
    for (const c of thisMonth) {
      const usual = Math.round((pastCategories.find((p) => p.categoryId === c.categoryId)?.amount || 0) / past.length);
      if (usual > 0 && c.amount >= usual * 1.5 && c.amount - usual >= spentNow * 0.05) {
        add(`unusual-${c.categoryId}`, 'medium', 'warning', `Unusual ${c.name} spending`, `${cash(c.amount)} so far this month, compared with about ${cash(usual)} in a typical month.`, c.amount - usual, 'Check whether this was a one-off or a new pattern.', 'expenses');
      }
    }
    const average = Math.round(past.reduce((s, m) => s + m.expenses, 0) / past.length);
    const saved = (profile?.existingSavings || 0) + goals.reduce((s, g) => s + g.currentAmount, 0);
    if (average > 0 && saved < average * 3) {
      add('emergency', 'low', 'info', 'Learn about emergency funds', `A common guideline is three months of expenses. Yours would be about ${cash(average * 3)}, based on your last ${past.length} months.`, average * 3, 'Read the emergency fund guide in the Learning Centre.', 'learn');
    }
  }

  const averageIncome = past.length ? Math.round(past.reduce((s, m) => s + m.income, 0) / past.length) : sums.income;
  const share = percent(recurring.monthlyExpenses, averageIncome);
  if (share !== null && share >= 40) {
    add('recurring', 'medium', 'info', `Recurring costs take ${share}% of income`, `Your active recurring expenses come to about ${cash(recurring.monthlyExpenses)} a month.`, recurring.monthlyExpenses, 'Look for subscriptions or plans you no longer use.', 'recurring');
  }
  return out.sort((a, b) => ORDER[a.priority] - ORDER[b.priority]);
}