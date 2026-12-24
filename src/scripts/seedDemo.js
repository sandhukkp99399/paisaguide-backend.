// Creates (or resets) one clearly labelled demo account with sample records. Other accounts are untouched.
import mongoose from 'mongoose';
import { config } from '../config.js';
import { addDays, addMonths, endOfMonth, startOfMonth, todayIn } from '../lib/dates.js';
import { Budget, Category, FinancialProfile, OWNED, RecurringTransaction, SavingsGoal, Transaction, User } from '../models.js';
import { createAccount } from '../routes/auth.js';
import { recordContribution } from '../services/goals.js';
import { dailyChecks } from '../services/notifications.js';
import { processRule } from '../services/recurring.js';

const EMAIL = 'demo@paisaguide.example';
const PASSWORD = 'Demo@12345';
const rupees = (n) => n * 100;

if (config.production) {
  console.error('The demo account has a public password, so it is not created when NODE_ENV is production.');
  process.exit(1);
}
await mongoose.connect(config.mongoUri);
try {
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  const old = await User.findOne({ email: EMAIL });
  if (old) {
    await Promise.all(OWNED.map((m) => m.deleteMany({ userId: old._id })));
    await User.deleteOne({ _id: old._id });
  }
  const user = await createAccount({ fullName: 'Demo User', email: EMAIL, password: PASSWORD });
  const userId = user._id;
  const today = todayIn(user.timezone);
  const month = startOfMonth(today);
  const categories = Object.fromEntries((await Category.find({ userId })).map((c) => [c.name, c._id]));

  const rules = [
    ['Monthly salary', 62000, 'income', 'Salary', 1, 'bank transfer'],
    ['House rent', 16000, 'expense', 'Housing', 3, 'bank transfer'],
    ['Broadband', 799, 'expense', 'Utilities', 7, 'upi'],
    ['Music subscription', 119, 'expense', 'Entertainment', 12, 'card'],
  ];
  for (const [title, amount, type, category, day, paymentMethod] of rules) {
    const startDate = addDays(addMonths(month, -6), day - 1);
    const rule = await RecurringTransaction.create({ userId, title, amount: rupees(amount), type, categoryId: categories[category], paymentMethod, frequency: 'monthly', startDate, nextDueDate: startDate });
    await processRule(rule, user);
  }

  // [title, category, day of month, typical amount, method]; amounts vary a little by month.
  const usual = [
    ['Groceries', 'Food', 4, 3200, 'upi'], ['Lunch with colleagues', 'Food', 9, 780, 'upi'], ['Groceries', 'Food', 16, 2900, 'card'], ['Dinner out', 'Food', 20, 1350, 'card'],
    ['Metro card top-up', 'Transportation', 2, 1000, 'upi'], ['Cab rides', 'Transportation', 14, 860, 'wallet'], ['Electricity bill', 'Utilities', 10, 1650, 'upi'],
    ['Clothes', 'Shopping', 13, 2100, 'card'], ['Movie tickets', 'Entertainment', 18, 640, 'upi'], ['Pharmacy', 'Healthcare', 8, 520, 'cash'], ['Online course', 'Education', 6, 1200, 'card'],
  ];
  const entries = [];
  for (let back = 6; back >= 0; back -= 1) {
    const start = addMonths(month, -back);
    usual.forEach(([title, category, day, amount, paymentMethod], i) => {
      const factor = 85 + ((back * 13 + i * 7) % 31);
      entries.push({ title, amount: amount * factor, type: 'expense', category, date: addDays(start, day - 1), paymentMethod });
    });
    if (back % 2 === 0) entries.push({ title: 'Freelance design work', amount: rupees(7000 + back * 500), type: 'income', category: 'Freelancing', date: addDays(start, 11), paymentMethod: 'bank transfer' });
  }
  entries.push({ title: 'Weekend trip', amount: rupees(6800), type: 'expense', category: 'Travel', date: addDays(addMonths(month, -2), 21), paymentMethod: 'card' });
  entries.push({ title: 'New headphones', amount: rupees(4600), type: 'expense', category: 'Shopping', date: month, paymentMethod: 'card' });
  const past = entries.filter((e) => e.date <= today);
  await Transaction.insertMany(past.map(({ category, ...e }) => ({ ...e, userId, categoryId: categories[category] })));

  for (let back = 2; back >= 0; back -= 1) {
    const startDate = addMonths(month, -back);
    await Budget.create({
      userId, name: `${new Date(startDate).toLocaleString('en', { month: 'long', timeZone: 'UTC' })} budget`, period: 'monthly',
      month: Number(startDate.slice(5, 7)), year: Number(startDate.slice(0, 4)), startDate, endDate: endOfMonth(startDate), totalLimit: rupees(36000),
      categoryLimits: [['Housing', 16000], ['Food', 9000], ['Shopping', 5000], ['Transportation', 2500], ['Utilities', 3000]].map(([c, limit]) => ({ categoryId: categories[c], limit: rupees(limit) })),
    });
  }

  const goals = [
    ['Emergency fund', 150000, addMonths(today, 10), 'high', 30000, 9000],
    ['New laptop', 80000, addMonths(today, 4), 'medium', 0, 8500],
    ['Trip to Himachal', 35000, addMonths(today, 7), 'low', 5000, 2500],
  ];
  for (const [goalName, target, targetDate, priority, opening, monthly] of goals) {
    const goal = await SavingsGoal.create({ userId, goalName, targetAmount: rupees(target), targetDate, priority });
    if (opening) await recordContribution(userId, goal._id, { amount: rupees(opening), type: 'opening', date: addMonths(month, -5), description: 'Already saved' });
    for (let back = 4; back >= 0; back -= 1) {
      const date = addDays(addMonths(month, -back), 4);
      if (date <= today) await recordContribution(userId, goal._id, { amount: rupees(monthly), type: 'contribution', date, description: 'Monthly saving' });
    }
  }
  await FinancialProfile.updateOne({ userId }, { monthlyIncome: rupees(62000), existingSavings: rupees(20000), monthlySavingsTarget: rupees(20000) });
  await dailyChecks(user);
  console.log(`Demo account ready: ${EMAIL} / ${PASSWORD} (${await Transaction.countDocuments({ userId })} transactions)`);
} finally {
  await mongoose.disconnect();
}
