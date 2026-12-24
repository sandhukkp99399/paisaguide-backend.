// Calendar dates are plain "YYYY-MM-DD" strings, so they never shift between time zones
// and compare correctly with < and >.
const parts = (d) => d.split('-').map(Number);
const make = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

export const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && make(...parts(v)) === v;

export const todayIn = (timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const isTimeZone = (tz) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
};

// For sentences shown to people: "31 Dec 2026".
export const readable = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d));

export const startOfMonth =(d) => `${d.slice(0, 7)}-01`;
export const endOfMonth = (d) => { const [y, m] = parts(d); return make(y, m + 1, 0); };
export const addDays = (d, n) => { const [y, m, day] = parts(d); return make(y, m, day + n); };
// 31 January plus one month is the last day of February.
export const addMonths = (d, n) => {
  const [y, m, day] = parts(d);
  const last = Number(make(y, m + n + 1, 0).slice(8));
  return make(y, m + n, Math.min(day, last));
};
export const diffDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const diffMonths = (a, b) => { const [y1, m1] = parts(a); const [y2, m2] = parts(b); return (y2 - y1) * 12 + m2 - m1; };

export const monthsIn = (from, to) => {
  const out = [];
  for (let d = startOfMonth(from); d <= to; d = addMonths(d, 1)) out.push(d.slice(0, 7));
  return out;
};

export function resolveRange({ range = 'current', from, to }, today) {
  const month = startOfMonth(today);
  const back = { current: 0, '3m': 2, '6m': 5, '12m': 11 };
  if (range === 'custom') return { range, from, to };
  if (range === 'previous') {
    const start = addMonths(month, -1);
    return { range, from: start, to: endOfMonth(start) };
  }
  return { range, from: addMonths(month, -back[range]), to: endOfMonth(today) };
}

// The equally long period just before. A period still in progress is compared
// only up to the same point, so a part-month is not set against a full month.
export function previousPeriod({ from, to }, today) {
  const end = to > today && from <= today ? today : to;
  if (from.endsWith('-01') && (to === endOfMonth(to))) {
    const months = diffMonths(from, to) + 1;
    const shifted = addMonths(end, -months);
    return {
      current: { from, to: end },
      previous: { from: addMonths(from, -months), to: end === endOfMonth(end) ? endOfMonth(shifted) : shifted },
    };
  }
  const days = diffDays(from, end) + 1;
  return { current: { from, to: end }, previous: { from: addDays(from, -days), to: addDays(from, -1) } };
}