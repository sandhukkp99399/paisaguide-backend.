import { z } from 'zod';
import { isDate } from './dates.js';

export const id = z.string().regex(/^[a-f\d]{24}$/i, 'Choose a valid option.');
export const date = z.string({ error: 'Enter a date.' }).refine(isDate, 'Enter a valid date.');
export const text = (label, max = 100) =>
  z.string({ error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max, `${label} must be ${max} characters or fewer.`);
export const optionalText = (max = 500) => z.string().trim().max(max, `Use ${max} characters or fewer.`).default('');
const whole = z.number({ error: 'Enter an amount.' }).int('Amounts must be whole minor units.').max(1e13, 'That amount is too large.');
export const money = whole.positive('Amount must be greater than zero.');
export const moneyOrZero = whole.min(0, 'Amount cannot be negative.');
export const type = z.enum(['income', 'expense']);

export const rangeFields = {
  range: z.enum(['current', 'previous', '3m', '6m', '12m', 'custom']).default('current'),
  from: date.optional(),
  to: date.optional(),
};
export const checkRange = (schema) =>
  schema
    .refine((v) => v.range !== 'custom' || (v.from && v.to), { error: 'Choose a start and an end date.', path: ['from'] })
    .refine((v) => !v.from || !v.to || v.from <= v.to, { error: 'The end date must be after the start date.', path: ['to'] })
    .refine((v) => !v.from || !v.to || Date.parse(v.to) - Date.parse(v.from) <= 3700 * 86400000, { error: 'Choose a range of ten years or less.', path: ['to'] });
export const rangeQuery = checkRange(z.object(rangeFields));