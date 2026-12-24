// Dashboard, calculators, simulator and reports: everything derived rather than stored.
import { Router } from 'express';
import { z } from 'zod';
import { body, HttpError, query } from '../lib/http.js';
import { addMonths, endOfMonth, resolveRange, startOfMonth, todayIn } from '../lib/dates.js';
import { checkRange, money, moneyOrZero, rangeFields, rangeQuery } from '../lib/schemas.js';
import { formatMoney } from '../lib/money.js';
import { FinancialProfile } from '../models.js';
import * as calc from '../services/calc.js';
import { analytics, overview, recurringSummary, totals } from '../services/finance.js';
import { buildInsights } from '../services/insights.js';
import { buildReport, REPORT_TYPES, toCsv, toPdf } from '../services/reports.js';
import { logActivity } from '../services/activity.js';

const periodOf = (req) => resolveRange(req.filters, todayIn(req.user.timezone));

export const dashboard = Router();
dashboard.get('/overview', query(rangeQuery), async (req, res) => res.json(await overview(req.user, periodOf(req))));
dashboard.get('/analytics', query(rangeQuery), async (req, res) => res.json(await analytics(req.user, periodOf(req))));
dashboard.get('/insights', query(rangeQuery), async (req, res) => res.json(await buildInsights(req.user, periodOf(req))));

const number = (label, max, min = 0) =>
  z.number({ error: `Enter the ${label}.` }).min(min, `The ${label} must be at least ${min}.`).max(max, `The ${label} must be ${max} or less.`);
const annualRate = number('interest rate', 100);
const years = number('time in years', 100);
const plan = z.object({ income: moneyOrZero, expenses: moneyOrZero, target: moneyOrZero.default(0) });

export const calculators = Router();
const calculator = (path, schema, run) =>
  calculators.post(path, body(schema), (req, res) => {
    const result = run(req.data);
    if (Object.values(result).some((v) => typeof v === 'number' && Math.abs(v) > Number.MAX_SAFE_INTEGER)) {
      throw new HttpError(400, 'The result is too large to calculate. Try smaller values.');
    }
    res.json(result);
  });
calculator('/emi', z.object({ principal: money, annualRate, months: number('loan duration', 600, 1).int('Use whole months.') }), calc.emi);
calculator('/simple-interest', z.object({ principal: money, annualRate, years }), calc.simpleInterest);
calculator('/compound-interest', z.object({
  principal: money, annualRate, years,
  compoundsPerYear: z.union([1, 2, 4, 12, 365].map((n) => z.literal(n)), { error: 'Choose how often interest compounds.' }),
}), calc.compoundInterest);
calculator('/savings', plan, calc.savingsPlan);
calculator('/budget', plan, calc.budgetPlan);

export const simulator = Router();

simulator.get('/baseline', async (req, res) => {
  const month = startOfMonth(todayIn(req.user.timezone));
  const [profile, recurring] = await Promise.all([FinancialProfile.findOne({ userId: req.user._id }).lean(), recurringSummary(req.user._id)]);
  const extra = { savingsTarget: profile?.monthlySavingsTarget || 0, recurringExpenses: recurring.monthlyExpenses };
  // The last complete month is a fairer starting point than a month in progress.
  for (const from of [addMonths(month, -1), month]) {
    const t = await totals(req.user._id, { from, to: endOfMonth(from) });
    if (t.count) return res.json({ income: t.income, expenses: t.expenses, source: from.slice(0, 7), ...extra });
  }
  return res.json({ income: profile?.monthlyIncome || 0, expenses: 0, source: profile?.monthlyIncome ? 'profile' : null, ...extra });
});

const signed = z.number().int().min(-1e13).max(1e13).default(0);
const scenario = z.object({
  income: moneyOrZero, expenses: moneyOrZero, incomeChange: signed, expenseReduction: moneyOrZero.default(0), additionalExpense: moneyOrZero.default(0),
  recurringChange: signed, savingsTarget: moneyOrZero.default(0), months: z.number().int().min(1).max(60).default(12),
});
// Reads nothing and writes nothing: a simulation can never touch real records.
simulator.post('/what-if', body(scenario), (req, res) => {
  const result = calc.whatIf(req.data);
  const cash = (v) => formatMoney(v, req.user.currency);
  const { simulated, difference } = result;
  const { savingsTarget } = req.data;
  const change = Math.abs(difference.remainingBalance);
  const observations = [];
  if (simulated.remainingBalance < 0) observations.push(`In this scenario expenses would exceed income by ${cash(-simulated.remainingBalance)} a month.`);
  if (change) observations.push(`Your monthly balance would be ${cash(change)} ${difference.remainingBalance > 0 ? 'higher' : 'lower'}, or ${cash(change * 12)} over a year.`);
  if (savingsTarget) {
    observations.push(simulated.meetsTarget
      ? `Your savings target of ${cash(savingsTarget)} a month would be covered.`
      : `You would be ${cash(savingsTarget - simulated.savingsCapacity)} a month short of your savings target.`);
  }
  if (!observations.length) observations.push('Change a value to see how your month would look.');
  res.json({ ...result, observations });
});

export const reports = Router();
const reportQuery = query(checkRange(z.object({
  ...rangeFields,
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  format: z.enum(['csv', 'pdf']).default('csv'),
})));

const load = (req) => {
  const { type } = req.params;
  if (!Object.hasOwn(REPORT_TYPES, type)) throw new HttpError(404, 'That report does not exist.');
  const today = todayIn(req.user.timezone);
  const { month = today.slice(0, 7), year = Number(today.slice(0, 4)) } = req.filters;
  let period = periodOf(req);
  if (type === 'monthly') period = { from: `${month}-01`, to: endOfMonth(`${month}-01`) };
  if (type === 'annual') period = { from: `${year}-01-01`, to: `${year}-12-31` };
  return buildReport(req.user, type, period);
};

const PREVIEW_ROWS = 50;
reports.get('/:type', reportQuery, async (req, res) => {
  const report = await load(req);
  report.sections = report.sections.map((s) => ({ ...s, total: s.rows.length, rows: s.rows.slice(0, PREVIEW_ROWS) }));
  res.json(report);
});

reports.get('/:type/export', reportQuery, async (req, res) => {
  const { format } = req.filters;
  const report = await load(req);
  await logActivity(req.user._id, 'report_exported', undefined, { report: report.type, format });
  res.attachment(`paisaguide-${report.type}-${report.period.from}-to-${report.period.to}.${format}`);
  if (format === 'csv') res.type('text/csv').send(toCsv(report));
  else toPdf(report).pipe(res.type('application/pdf'));
});
