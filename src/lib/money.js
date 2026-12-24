// Money is always a whole number of minor units (paise, cents). Decimal handles ratios.
import Decimal from 'decimal.js';
import { CURRENCIES } from '../config.js';

Decimal.set({ precision: 50 });
export { Decimal };

export const toMinorInt = (value) => new Decimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
export const percent = (part, whole) =>
  whole > 0 ? new Decimal(part).div(whole).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber() : null;

export const toMajor = (minor, currency = 'INR') =>
  new Decimal(minor).div(new Decimal(10).pow(CURRENCIES[currency].decimals)).toFixed(CURRENCIES[currency].decimals);

export const formatMoney = (minor, currency = 'INR') =>
  new Intl.NumberFormat(CURRENCIES[currency].locale, { style: 'currency', currency }).format(toMajor(minor, currency));