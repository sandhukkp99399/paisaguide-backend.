// The single place financial formulas live. Money in and out is whole minor units.
import { Decimal, percent, toMinorInt } from '../lib/money.js';
import { addMonths, diffMonths } from '../lib/dates.js';

export const remainingBalance = (income, expenses) => income - expenses;
export const savingsRate = (income, expenses) => percent(income - expenses, income);
export const expenseRatio = (income, expenses) => percent(expenses, income);
export const budgetUtilization = (spent, limit) => percent(spent, limit);

export function goalFigures(goal, today, monthlyPace = 0) {
  const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);
  const overdue = remaining > 0 && goal.targetDate < today;
  const months = Math.max(1, diffMonths(today, goal.targetDate));
  const monthsAtPace = remaining > 0 && monthlyPace > 0 ? Math.ceil(remaining / monthlyPace) : null;
  return {
    remaining,
    progress: Math.min(100, percent(goal.currentAmount, goal.targetAmount) ?? 0),
    overdue,
    requiredMonthly: remaining === 0 ? 0 : overdue ? null : new Decimal(remaining).div(months).ceil().toNumber(),
    estimatedCompletion: monthsAtPace && monthsAtPace <= 600 ? addMonths(today, monthsAtPace) : null,
  };
}

export function emi({ principal, annualRate, months }) {
  const p = new Decimal(principal);
  const r = new Decimal(annualRate).div(1200);
  const growth = r.plus(1).pow(months);
  const exact = r.isZero() ? p.div(months) : p.mul(r).mul(growth).div(growth.minus(1));
  const totalRepayment = toMinorInt(exact.mul(months));
  return { emi: toMinorInt(exact), totalRepayment, totalInterest: totalRepayment - principal };
}

export function simpleInterest({ principal, annualRate, years }) {
  const interest = toMinorInt(new Decimal(principal).mul(annualRate).mul(years).div(100));
  return { interest, finalAmount: principal + interest };
}

export function compoundInterest({ principal, annualRate, years, compoundsPerYear }) {
  const n = new Decimal(compoundsPerYear);
  const finalAmount = toMinorInt(new Decimal(annualRate).div(100).div(n).plus(1).pow(n.mul(years)).mul(principal));
  return { finalAmount, interest: finalAmount - principal };
}

export function savingsPlan({ income, expenses, target }) {
  const balance = remainingBalance(income, expenses);
  const capacity = Math.max(0, balance);
  return { remainingBalance: balance, savingsCapacity: capacity, feasible: capacity >= target, shortfall: Math.max(0, target - capacity) };
}

export function budgetPlan({ income, expenses, target }) {
  const balance = remainingBalance(income, expenses);
  return {
    availableBalance: balance,
    expenseRatio: expenseRatio(income, expenses),
    savingsRatio: savingsRate(income, expenses),
    remainingBudget: balance - target,
  };
}

const PER_MONTH = { daily: new Decimal(365).div(12), weekly: new Decimal(52).div(12), monthly: new Decimal(1), quarterly: new Decimal(1).div(3), yearly: new Decimal(1).div(12) };
export const monthlyEquivalent = (amount, frequency) => toMinorInt(PER_MONTH[frequency].mul(amount));

export function whatIf({ income, expenses, incomeChange, expenseReduction, additionalExpense, recurringChange, savingsTarget, months }) {
  const side = (inc, exp) => ({
    income: inc, expenses: exp, remainingBalance: inc - exp, savingsRate: savingsRate(inc, exp),
    savingsCapacity: Math.max(0, inc - exp), meetsTarget: savingsTarget > 0 ? inc - exp >= savingsTarget : null,
  });
  const current = side(income, expenses);
  const simulated = side(Math.max(0, income + incomeChange), Math.max(0, expenses - expenseReduction + additionalExpense + recurringChange));
  return {
    projected: true,
    current,
    simulated,
    difference: {
      income: simulated.income - current.income,
      expenses: simulated.expenses - current.expenses,
      remainingBalance: simulated.remainingBalance - current.remainingBalance,
      savingsCapacity: simulated.savingsCapacity - current.savingsCapacity,
    },
    projection: Array.from({ length: months }, (_, i) => ({
      month: i + 1, current: current.remainingBalance * (i + 1), simulated: simulated.remainingBalance * (i + 1),
    })),
  };
}