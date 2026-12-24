import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { seedArticles } from '../src/data/articles.js';
import { addDays, addMonths, startOfMonth, todayIn } from '../src/lib/dates.js';
import { AccountActivity, Notification, OWNED, RecurringTransaction, Transaction, User } from '../src/models.js';
import { processRule, runJobs } from '../src/services/recurring.js';

const today = todayIn('Asia/Kolkata');
const month = startOfMonth(today);
let count = 0;

async function newUser(extra = {}) {
  const agent = request.agent(app);
  const call = (method, path, data) => agent[method](`/api${path}`).set('X-Requested-With', 'PaisaGuide').send(data);
  const email = `user${(count += 1)}@test.example`;
  const res = await call('post', '/auth/register', { fullName: 'Test User', email, password: 'Passw0rd!', confirmPassword: 'Passw0rd!', ...extra });
  expect(res.status).toBe(201);
  const categories = (await call('get', '/categories')).body;
  const cat = (name) => categories.find((c) => c.name === name)._id;
  const spend = (amount, category = 'Food', date = today, title = 'Lunch') => call('post', '/transactions', { title, amount, type: 'expense', categoryId: cat(category), date });
  const earn = (amount, date = today) => call('post', '/transactions', { title: 'Pay', amount, type: 'income', categoryId: cat('Salary'), date });
  return { call, email, cat, spend, earn, id: res.body.user.id };
}

beforeAll(async () => {
  if (!config.mongoUri.endsWith('_test')) throw new Error('Refusing to run: the test database name must end in _test.');
  await mongoose.connect(config.mongoUri);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
  await seedArticles();
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('accounts', () => {
  it('registers, rejects duplicates and weak passwords, logs in and out', async () => {
    const { call, email, id } = await newUser();
    const again = { fullName: 'A', email: email.toUpperCase(), password: 'Passw0rd!', confirmPassword: 'Passw0rd!' };
    expect((await call('post', '/auth/register', again)).status).toBe(409);
    expect((await call('post', '/auth/register', { ...again, email: 'x@y.co', password: 'short', confirmPassword: 'short' })).status).toBe(400);
    expect((await call('post', '/auth/register', { ...again, email: 'x@y.co', confirmPassword: 'other' })).body.errors[0].field).toBe('confirmPassword');
    const stored = await User.findById(id).select('+passwordHash');
    expect(stored.passwordHash).toMatch(/^\$2b\$/);
    const login = await call('post', '/auth/login', { email, password: 'Passw0rd!' });
    expect(login.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Lax/);
    expect(JSON.stringify(login.body)).not.toContain('passwordHash');
    expect((await call('post', '/auth/login', { email, password: 'wrong' })).status).toBe(401);
    expect((await call('post', '/auth/login', { email: { $ne: null }, password: { $ne: null } })).status).toBe(400);
    await call('post', '/auth/logout');
    expect((await call('get', '/auth/me')).status).toBe(401);
  });

  it('blocks requests without a session or the app header', async () => {
    for (const path of ['transactions', 'budgets', 'goals', 'recurring', 'dashboard/overview', 'reports/monthly', 'notifications', 'search?q=a', 'account/activity']) {
      expect((await request(app).get(`/api/${path}`)).status).toBe(401);
    }
    expect((await request(app).post('/api/auth/logout')).status).toBe(403);
  });

  it('ends other sessions when the password changes', async () => {
    const { call, email } = await newUser();
    const other = request.agent(app);
    await other.post('/api/auth/login').set('X-Requested-With', 'PaisaGuide').send({ email, password: 'Passw0rd!' });
    expect((await call('put', '/account/password', { currentPassword: 'nope', newPassword: 'N3wPassword' })).status).toBe(400);
    expect((await call('put', '/account/password', { currentPassword: 'Passw0rd!', newPassword: 'N3wPassword' })).status).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect((await call('get', '/auth/me')).status).toBe(200);
  });

  it('records activity without secrets, and deletes everything with the account', async () => {
    const { call, id, spend } = await newUser();
    await spend(500);
    const log = await AccountActivity.find({ userId: id }).lean();
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['account_created', 'transaction_created']));
    expect(JSON.stringify(log)).not.toMatch(/Passw0rd|eyJ/);
    expect((await call('delete', '/account', { currentPassword: 'bad' })).status).toBe(400);
    expect((await call('delete', '/account', { currentPassword: 'Passw0rd!' })).status).toBe(200);
    for (const m of OWNED) expect(await m.countDocuments({ userId: id })).toBe(0);
    expect((await call('get', '/auth/me')).status).toBe(401);
  });

  it('asks before relabelling amounts in another currency', async () => {
    const { call, spend } = await newUser();
    const { user } = (await call('get', '/auth/me')).body;
    const settings = { currency: 'USD', timezone: user.timezone, ...user.preferences };
    await spend(12345);
    expect((await call('put', '/account/settings', settings)).body.needsConfirmation).toBe(true);
    expect((await call('put', '/account/settings', { ...settings, confirmCurrency: true })).body.user.currency).toBe('USD');
    expect((await call('get', '/dashboard/overview')).body.expenses).toBe(12345);
  });
});

describe('ownership', () => {
  it("never exposes or changes another user's records", async () => {
    const a = await newUser();
    const b = await newUser();
    const tx = (await a.spend(1000)).body;
    const goal = (await a.call('post', '/goals', { goalName: 'Private', targetAmount: 100, targetDate: today })).body;
    const [y, m] = month.split('-').map(Number);
    const budget = (await a.call('post', '/budgets', { name: 'Mine', period: 'monthly', year: y, month: m, totalLimit: 500 })).body;
    const rule = (await a.call('post', '/recurring', { title: 'R', amount: 5, type: 'expense', categoryId: a.cat('Food'), frequency: 'monthly', startDate: addDays(today, 3) })).body.rule;
    const good = { title: 'x', amount: 1, type: 'expense', categoryId: b.cat('Food'), date: today };
    const tries = [
      b.call('get', `/transactions/${tx._id}`), b.call('put', `/transactions/${tx._id}`, good), b.call('delete', `/transactions/${tx._id}`),
      b.call('put', `/goals/${goal._id}`, { goalName: 'x', targetAmount: 1, targetDate: today }), b.call('delete', `/goals/${goal._id}`),
      b.call('post', `/goals/${goal._id}/contributions`, { amount: 1, date: today }), b.call('get', `/goals/${goal._id}/contributions`),
      b.call('delete', `/budgets/${budget._id}`), b.call('post', `/recurring/${rule._id}/pause`), b.call('delete', `/recurring/${rule._id}`),
      b.call('delete', `/categories/${a.cat('Food')}`),
    ];
    for (const res of await Promise.all(tries)) expect(res.status).toBe(404);
    expect((await b.call('post', '/transactions', { ...good, categoryId: a.cat('Food') })).status).toBe(400);
    expect((await b.call('get', '/search?q=Lunch')).body.total).toBe(0);
    expect((await b.call('get', '/transactions')).body.total).toBe(0);
    const forged = await b.call('post', '/transactions', { ...good, userId: a.id });
    expect(String((await Transaction.findById(forged.body._id)).userId)).toBe(b.id);
  });
});

describe('transactions, dashboard and budgets', () => {
  it('validates input', async () => {
    const { call, cat } = await newUser();
    const base = { title: 'T', amount: 100, type: 'expense', categoryId: cat('Food'), date: today };
    for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 10.5 }, { amount: '100' }, { title: ' ' }, { date: '2026-02-30' }, { type: 'gift' }, { categoryId: cat('Salary') }, { categoryId: 'abc' }]) {
      expect((await call('post', '/transactions', { ...base, ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await call('get', '/transactions/nope')).status).toBe(400);
    expect((await call('get', '/dashboard/overview?range=custom')).status).toBe(400);
  });

  it('starts empty and recalculates as records change', async () => {
    const { call, spend, earn } = await newUser();
    const empty = (await call('get', '/dashboard/overview')).body;
    expect(empty).toMatchObject({ income: 0, expenses: 0, savingsRate: null, onboarding: { transaction: false, budget: false, goal: false } });
    expect((await call('get', '/dashboard/insights')).body).toEqual([]);
    expect((await call('get', '/dashboard/analytics')).body.comparison.available).toBe(false);
    await earn(6000000);
    const tx = (await spend(3500000)).body;
    expect((await call('get', '/dashboard/overview')).body).toMatchObject({ balance: 2500000, savingsRate: 41.67 });
    await call('put', `/transactions/${tx._id}`, { title: 'Less', amount: 3000000, type: 'expense', categoryId: tx.categoryId, date: today });
    expect((await call('get', '/dashboard/overview')).body.balance).toBe(3000000);
    await call('delete', `/transactions/${tx._id}`);
    expect((await call('get', '/dashboard/overview')).body.expenses).toBe(0);
  });

  it('searches, filters, sorts and pages', async () => {
    const { call, spend } = await newUser();
    for (let i = 1; i <= 23; i += 1) await spend(i * 100, i % 2 ? 'Food' : 'Travel', today, `Item (${i})`);
    const page2 = (await call('get', '/transactions?page=2')).body;
    expect([page2.total, page2.pages, page2.data.length]).toEqual([23, 2, 3]);
    expect((await call('get', '/transactions?sort=highest&limit=1')).body.data[0].amount).toBe(2300);
    expect((await call('get', `/transactions?q=${encodeURIComponent('(2)')}`)).body.total).toBe(1);
    expect((await call('get', `/transactions?to=${addDays(today, -1)}`)).body.total).toBe(0);
    expect((await call('get', '/search?q=item&type=expense')).body.expense.length).toBe(10);
  });

  it('tracks budgets and sends each alert once', async () => {
    const { call, cat, spend, id } = await newUser();
    const [year, m] = month.split('-').map(Number);
    const budget = { name: 'Month', period: 'monthly', year, month: m, totalLimit: 10000, categoryLimits: [{ categoryId: cat('Food'), limit: 5000 }] };
    expect((await call('post', '/budgets', { ...budget, categoryLimits: [{ categoryId: cat('Food'), limit: 10001 }] })).status).toBe(400);
    expect((await call('post', '/budgets', budget)).status).toBe(201);
    expect((await call('post', '/budgets', budget)).status).toBe(409);
    await spend(4000);
    let item = (await call('get', '/budgets')).body.data[0];
    expect(item).toMatchObject({ spent: 4000, remaining: 6000, utilization: 40 });
    expect(item.categories[0].utilization).toBe(80);
    const tx = (await spend(8000, 'Travel')).body;
    const alerts = () => Notification.find({ userId: id }).sort({ createdAt: 1 }).lean();
    expect((await alerts()).map((a) => a.type)).toEqual(['budget_warning', 'budget_exceeded']);
    const { data } = (await call('get', '/notifications')).body;
    await call('delete', `/notifications/${data[0]._id}`);
    await spend(100, 'Travel');
    expect((await alerts()).length).toBe(2);
    expect((await call('get', '/notifications')).body.total).toBe(1);
    await call('delete', `/transactions/${tx._id}`);
    [item] = (await call('get', '/budgets')).body.data;
    expect(item.spent).toBe(4100);
    expect((await call('delete', `/categories/${cat('Food')}`)).status).toBe(409);
  });
});

describe('goals', () => {
  it('keeps the balance equal to its history, even with simultaneous withdrawals', async () => {
    const { call, spend } = await newUser();
    const goal = (await call('post', '/goals', { goalName: 'Laptop', targetAmount: 10000, targetDate: addMonths(today, 5), currentAmount: 3000 })).body;
    expect(goal).toMatchObject({ currentAmount: 3000, remaining: 7000, requiredMonthly: 1400 });
    const move = (type, amount) => call('post', `/goals/${goal._id}/contributions`, { type, amount, date: today });
    expect((await move('withdrawal', 3001)).status).toBe(400);
    const results = await Promise.all([move('withdrawal', 2000), move('withdrawal', 2000)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await move('contribution', 9000)).body.goal).toMatchObject({ currentAmount: 10000, status: 'completed', progress: 100 });
    expect((await move('withdrawal', 500)).body.goal.status).toBe('active');
    const history = (await call('get', `/goals/${goal._id}/contributions`)).body;
    expect(history.reduce((s, h) => s + (h.type === 'withdrawal' ? -h.amount : h.amount), 0)).toBe(9500);
    await spend(700);
    expect((await call('get', '/goals')).body[0].currentAmount).toBe(9500);
  });
});

describe('recurring transactions', () => {
  it('generates each due date once, even when jobs overlap or restart', async () => {
    const { call, cat, id } = await newUser();
    const start = addMonths(today, -3);
    const res = await call('post', '/recurring', { title: 'Rent', amount: 1500000, type: 'expense', categoryId: cat('Housing'), frequency: 'monthly', startDate: start });
    expect(res.body.generated).toBe(4);
    const { rule } = res.body;
    expect(rule.nextDueDate > today).toBe(true);
    await RecurringTransaction.updateOne({ _id: rule._id }, { nextDueDate: start });
    const user = await User.findById(id);
    const stale = await RecurringTransaction.findById(rule._id);
    await Promise.all([processRule(stale, user), processRule(stale, user), processRule(stale, user)]);
    await runJobs();
    expect(await Transaction.countDocuments({ recurringRuleId: rule._id })).toBe(4);
    expect((await RecurringTransaction.findById(rule._id)).nextDueDate).toBe(rule.nextDueDate);
  });

  it('pauses, resumes without back-filling, ends and cancels', async () => {
    const { call, cat } = await newUser();
    const base = { title: 'Gym', amount: 100, type: 'expense', categoryId: cat('Healthcare'), frequency: 'daily' };
    const { rule } = (await call('post', '/recurring', { ...base, startDate: today })).body;
    await call('post', `/recurring/${rule._id}/pause`);
    await RecurringTransaction.updateOne({ _id: rule._id }, { startDate: addDays(today, -10), nextDueDate: addDays(today, -5) });
    await runJobs();
    expect(await Transaction.countDocuments({ recurringRuleId: rule._id })).toBe(1);
    expect((await call('post', `/recurring/${rule._id}/resume`)).body.nextDueDate).toBe(addDays(today, 1));
    expect(await Transaction.countDocuments({ recurringRuleId: rule._id })).toBe(1);
    await call('delete', `/recurring/${rule._id}`);
    expect((await call('get', '/recurring')).body[0]).toMatchObject({ status: 'cancelled', runs: 1 });
    const short = (await call('post', '/recurring', { ...base, startDate: addDays(today, -4), endDate: addDays(today, -2) })).body;
    expect([short.generated, short.rule.status]).toEqual([3, 'completed']);
    // The form sends an empty end date when the field is left blank.
    const open = await call('post', '/recurring', { ...base, startDate: today, endDate: '' });
    expect([open.status, open.body.rule.endDate]).toEqual([201, null]);
    const wrong = await call('post', '/recurring', { ...base, startDate: today, endDate: '2026-02-31' });
    expect([wrong.status, wrong.body.errors[0].message]).toEqual([400, 'Enter a valid date.']);
  });
});

describe('analysis, simulator, reports and learning', () => {
  it('compares periods and explains overspending', async () => {
    const { call, spend, earn } = await newUser();
    const last = addMonths(month, -1);
    await earn(10000, last);
    await spend(4000, 'Food', last);
    await earn(10000, month);
    await spend(12000, 'Food', month);
    const { comparison } = (await call('get', '/dashboard/analytics')).body;
    expect(comparison.expenses).toEqual({ current: 12000, previous: 4000, difference: 8000, percent: 200 });
    const insights = (await call('get', '/dashboard/insights')).body;
    expect(insights[0]).toMatchObject({ id: 'overspend', priority: 'high', amount: 2000 });
    for (const i of insights) expect(Object.keys(i)).toEqual(expect.arrayContaining(['title', 'description', 'amount', 'priority', 'action', 'module', 'createdAt']));
  });

  it('does not compare against a period that was only partly recorded', async () => {
    const { call, spend } = await newUser();
    await spend(4000, 'Food', addDays(addMonths(month, -4), 5));
    await spend(9000, 'Food', month);
    expect((await call('get', '/dashboard/analytics?range=3m')).body.comparison.available).toBe(false);
  });

  it('simulates without touching records', async () => {
    const { call, id, spend } = await newUser();
    await spend(100);
    const before = await Transaction.find({ userId: id }).lean();
    const res = await call('post', '/simulator/what-if', { income: 6000000, expenses: 3500000, expenseReduction: 500000 });
    expect(res.body).toMatchObject({ projected: true, simulated: { remainingBalance: 3000000 } });
    expect(await Transaction.find({ userId: id }).lean()).toEqual(before);
  });

  it('exports reports that match the dashboard and are safe to open', async () => {
    const { call, spend, earn } = await newUser({ fullName: 'आशा Rao' });
    await earn(5000000);
    await spend(123456, 'Food', today, '=HYPERLINK("http://bad","x")');
    const dashboard = (await call('get', '/dashboard/overview')).body;
    const report = (await call('get', '/reports/monthly')).body;
    const value = (label) => report.sections[0].rows.find((r) => r.label === label).value;
    expect([value('Total income'), value('Total expenses'), value('Savings rate')]).toEqual([dashboard.income, dashboard.expenses, dashboard.savingsRate]);
    const csv = await call('get', '/reports/expense/export?format=csv');
    expect(csv.headers['content-disposition']).toMatch(/paisaguide-expense.*\.csv/);
    expect(csv.text).toContain('1234.56');
    expect(csv.text).toContain(`"'=HYPERLINK(""http://bad"",""x"")"`);
    for (const type of ['monthly', 'annual', 'income', 'expense', 'budget', 'savings', 'category']) {
      const pdf = await call('get', `/reports/${type}/export?format=pdf`).buffer().parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
      expect(pdf.status, type).toBe(200);
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    }
    expect((await call('get', '/reports/nothing')).status).toBe(404);
  });

  it('runs calculators and tracks reading', async () => {
    const { call } = await newUser();
    expect((await call('post', '/calculators/emi', { principal: 10000000, annualRate: 10, months: 12 })).body.emi).toBe(879159);
    expect((await call('post', '/calculators/emi', { principal: 10000000, annualRate: -1, months: 12 })).status).toBe(400);
    expect((await call('post', '/calculators/compound-interest', { principal: 1e13, annualRate: 100, years: 100, compoundsPerYear: 365 })).status).toBe(400);
    expect((await call('get', '/articles')).body.length).toBe(10);
    await call('put', '/articles/budgeting/progress', { progress: 80 });
    expect((await call('put', '/articles/budgeting/progress', { bookmarked: true })).body).toEqual({ progress: 80, bookmarked: true });
  });
});
