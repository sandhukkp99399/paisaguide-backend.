import { RecurringTransaction, Transaction, User } from '../models.js';
import { addDays, addMonths, diffDays, diffMonths, todayIn } from '../lib/dates.js';
import { checkBudgets, dailyChecks } from './notifications.js';

const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };
const DAYS = { daily: 1, weekly: 7 };

// Always counted from the start date, so a rule on the 31st returns to the 31st after a short month.
export function nextOnOrAfter({ startDate, frequency }, date) {
  if (date <= startDate) return startDate;
  if (DAYS[frequency]) return addDays(startDate, Math.ceil(diffDays(startDate, date) / DAYS[frequency]) * DAYS[frequency]);
  const step = MONTHS[frequency];
  let i = Math.floor(diffMonths(startDate, date) / step);
  while (addMonths(startDate, i * step) < date) i += 1;
  return addMonths(startDate, i * step);
}

// Safe to run twice or be interrupted: the unique index rejects a repeated due date, and the
// rule only moves on if nobody changed it meanwhile.
export async function processRule(rule, user) {
  const today = todayIn(user.timezone);
  let current = rule.toObject ? rule.toObject() : rule;
  let created = 0;
  while (current.status === 'active' && current.nextDueDate <= today && (!current.endDate || current.nextDueDate <= current.endDate)) {
    const due = current.nextDueDate;
    try {
      await Transaction.create({
        userId: current.userId, title: current.title, amount: current.amount, type: current.type, categoryId: current.categoryId,
        paymentMethod: current.paymentMethod, date: due, recurringRuleId: current._id, occurrenceDate: due,
      });
      created += 1;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    const next = nextOnOrAfter(current, addDays(due, 1));
    const done = current.endDate && next > current.endDate;
    current = await RecurringTransaction.findOneAndUpdate(
      { _id: current._id, status: 'active', nextDueDate: due },
      { nextDueDate: next, ...(done && { status: 'completed' }) },
      { returnDocument: 'after' },
    ).lean();
    if (!current) break;
  }
  if (created) await checkBudgets(user);
  return created;
}

let running = false;
export async function runJobs() {
  if (running) return;
  running = true;
  try {
    // Dates differ by time zone, so take anything due by tomorrow and let each user's own date decide.
    const latest = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    for await (const rule of RecurringTransaction.find({ status: 'active', nextDueDate: { $lte: latest } }).cursor()) {
      const user = await User.findById(rule.userId);
      if (user) await processRule(rule, user).catch((e) => console.error('Recurring rule failed:', String(rule._id), e.message));
    }
    for await (const user of User.find().cursor()) {
      await dailyChecks(user).catch((e) => console.error('Daily checks failed:', e.message));
    }
  } finally {
    running = false;
  }
}

export function startScheduler(minutes = 15) {
  const run = () => runJobs().catch((e) => console.error('Scheduled job failed:', e.message));
  run();
  return setInterval(run, minutes * 60000);
}