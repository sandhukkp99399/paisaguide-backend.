import { describe, expect, it } from 'vitest';
import * as calc from '../src/services/calc.js';
import { addMonths, endOfMonth, isDate, previousPeriod, resolveRange } from '../src/lib/dates.js';
import { formatMoney, percent, toMajor } from '../src/lib/money.js';
import { nextOnOrAfter } from '../src/services/recurring.js';

describe('calculations (minor units)', () => {
  it('computes a reducing-balance EMI', () => {
    expect(calc.emi({ principal: 10000000, annualRate: 10, months: 12 })).toEqual({ emi: 879159, totalRepayment: 10549906, totalInterest: 549906 });
    expect(calc.emi({ principal: 1200000, annualRate: 0, months: 12 })).toEqual({ emi: 100000, totalRepayment: 1200000, totalInterest: 0 });
  });
  it('matches the loan figures quoted in the learning article', () => {
    const three = calc.emi({ principal: 50000000, annualRate: 10, months: 36 });
    const five = calc.emi({ principal: 50000000, annualRate: 10, months: 60 });
    expect([Math.round(three.emi / 100), Math.round(five.emi / 100)]).toEqual([16134, 10624]);
    expect([Math.round(three.totalInterest / 10000), Math.round(five.totalInterest / 10000)]).toEqual([808, 1374]);
  });
  it('computes simple and compound interest', () => {
    expect(calc.simpleInterest({ principal: 10000000, annualRate: 8, years: 10 })).toEqual({ interest: 8000000, finalAmount: 18000000 });
    expect(calc.compoundInterest({ principal: 10000000, annualRate: 8, years: 10, compoundsPerYear: 1 })).toEqual({ finalAmount: 21589250, interest: 11589250 });
  });
  it('handles zero income and overspending', () => {
    expect(calc.savingsRate(0, 500)).toBeNull();
    expect(calc.savingsRate(1000, 1500)).toBe(-50);
    expect(calc.savingsPlan({ income: 100, expenses: 150, target: 10 })).toEqual({ remainingBalance: -50, savingsCapacity: 0, feasible: false, shortfall: 10 });
  });
  it('reproduces the simulator example in the PRD', () => {
    const r = calc.whatIf({ income: 6000000, expenses: 3500000, incomeChange: 0, expenseReduction: 500000, additionalExpense: 0, recurringChange: 0, savingsTarget: 0, months: 12 });
    expect(r.simulated).toMatchObject({ expenses: 3000000, remainingBalance: 3000000 });
    expect(r.difference.savingsCapacity).toBe(500000);
  });
  it('works out goal progress and required saving', () => {
    const goal = { targetAmount: 100000, currentAmount: 25000, targetDate: '2026-06-15' };
    expect(calc.goalFigures(goal, '2026-01-10')).toMatchObject({ remaining: 75000, progress: 25, requiredMonthly: 15000, overdue: false });
    expect(calc.goalFigures(goal, '2026-07-01')).toMatchObject({ overdue: true, requiredMonthly: null });
  });
  it('avoids binary rounding errors', () => {
    expect(percent(1, 3)).toBe(33.33);
    expect(toMajor(9007199254740991, 'INR')).toBe('90071992547409.91');
    expect(formatMoney(12345678, 'INR')).toBe('₹1,23,456.78');
  });
});

describe('dates', () => {
  it('keeps month ends', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-02-29', 12)).toBe('2025-02-28');
    expect(addMonths('2026-01-31', -2)).toBe('2025-11-30');
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
    expect(isDate('2026-02-30')).toBe(false);
  });
  it('returns to the 31st after a short month', () => {
    const rule = { startDate: '2026-01-31', frequency: 'monthly' };
    expect(nextOnOrAfter(rule, '2026-02-01')).toBe('2026-02-28');
    expect(nextOnOrAfter(rule, '2026-03-01')).toBe('2026-03-31');
    expect(nextOnOrAfter({ startDate: '2026-01-05', frequency: 'weekly' }, '2026-01-13')).toBe('2026-01-19');
    expect(nextOnOrAfter({ startDate: '2024-02-29', frequency: 'yearly' }, '2025-03-01')).toBe('2026-02-28');
  });
  it('resolves ranges and compares like with like', () => {
    expect(resolveRange({ range: '3m' }, '2026-02-10')).toMatchObject({ from: '2025-12-01', to: '2026-02-28' });
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-31' }, '2026-03-12').previous).toEqual({ from: '2026-02-01', to: '2026-02-12' });
    expect(previousPeriod({ from: '2026-02-01', to: '2026-02-28' }, '2026-05-01').previous).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(previousPeriod({ from: '2026-03-10', to: '2026-03-12' }, '2026-05-01').previous).toEqual({ from: '2026-03-07', to: '2026-03-09' });
  });
});
