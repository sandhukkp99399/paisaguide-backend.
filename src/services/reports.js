import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { SavingsContribution, Transaction } from '../models.js';
import { formatMoney, toMajor } from '../lib/money.js';
import { analytics, budgetsIn, byCategory, goalFlow, goalsWithFigures, monthlyTrend, totals } from './finance.js';
import { buildInsights } from './insights.js';

export const REPORT_TYPES = {
  monthly: 'Monthly financial report', annual: 'Annual financial report', income: 'Income report', expense: 'Expense report',
  budget: 'Budget report', savings: 'Savings report', category: 'Category spending report',
};
const MAX_ROWS = 20000;
const col = (key, label, kind = 'text', width = 1) => ({ key, label, kind, width });
const NAME = col('name', 'Category', 'text', 2);

// One structure feeds the preview, the CSV and the PDF, so all three show the same figures.
export async function buildReport(user, type, period) {
  const sections = [];
  const table = (title, columns, rows, note) => sections.push({ title, columns, rows, note });
  const summary = async () => {
    const [t, flow] = await Promise.all([totals(user._id, period), goalFlow(user._id, period)]);
    table('Summary', [col('label', 'Measure', 'text', 2), col('value', 'Value', 'mixed')], [
      { label: 'Total income', value: t.income, kind: 'money' }, { label: 'Total expenses', value: t.expenses, kind: 'money' },
      { label: 'Net balance', value: t.balance, kind: 'money' }, { label: 'Savings rate', value: t.savingsRate, kind: 'percent' },
      { label: 'Net moved to savings goals', value: flow.net, kind: 'money' },
    ]);
  };
  const categories = (title, rows) => table(title, [NAME, col('count', 'Entries', 'number'), col('amount', 'Amount', 'money'), col('share', 'Share', 'percent')], rows);
  const months = (rows) => table('Month by month', [col('month', 'Month'), col('income', 'Income', 'money'), col('expenses', 'Expenses', 'money'), col('savings', 'Balance', 'money')], rows);
  const budgets = async () => {
    const list = await budgetsIn(user._id, period);
    table('Budget performance', [col('name', 'Budget', 'text', 2), col('from', 'From', 'date'), col('to', 'To', 'date'), col('limit', 'Limit', 'money'), col('spent', 'Spent', 'money'), col('utilization', 'Used', 'percent')],
      list.map((b) => ({ name: b.name, from: b.startDate, to: b.endDate, limit: b.totalLimit, spent: b.spent, utilization: b.utilization })), 'Each budget is measured over its own full dates.');
    return list;
  };
  const goals = async () => table('Savings goals today', [col('name', 'Goal', 'text', 2), col('target', 'Target', 'money'), col('current', 'Saved', 'money'), col('remaining', 'Remaining', 'money'), col('progress', 'Progress', 'percent'), col('date', 'Target date', 'date')],
    (await goalsWithFigures(user)).map((g) => ({ name: g.goalName, target: g.targetAmount, current: g.currentAmount, remaining: g.remaining, progress: g.progress, date: g.targetDate })));

  if (type === 'monthly' || type === 'annual') {
    await summary();
    if (type === 'annual') months(await monthlyTrend(user._id, period));
    categories('Expenses by category', await byCategory(user._id, period));
    categories('Income by category', await byCategory(user._id, period, 'income'));
    await budgets();
    await goals();
    const insights = await buildInsights(user, period);
    table('Observations', [col('title', 'Observation', 'text', 1), col('description', 'Detail', 'text', 2)], insights.map(({ title, description }) => ({ title, description })), 'Educational observations from your own records, not financial advice.');
  } else if (type === 'income' || type === 'expense') {
    const match = { userId: user._id, type, date: { $gte: period.from, $lte: period.to } };
    const [rows, count, t, cats] = await Promise.all([
      Transaction.find(match).sort({ date: -1, _id: -1 }).limit(MAX_ROWS).populate('categoryId', 'name').lean(),
      Transaction.countDocuments(match), totals(user._id, period), byCategory(user._id, period, type),
    ]);
    table('Summary', [col('label', 'Measure', 'text', 2), col('value', 'Value', 'mixed')], [
      { label: type === 'income' ? 'Total income' : 'Total expenses', value: type === 'income' ? t.income : t.expenses, kind: 'money' }, { label: 'Entries', value: count, kind: 'number' },
    ]);
    categories('By category', cats);
    table('Transactions', [col('date', 'Date', 'date'), col('title', 'Title', 'text', 2), col('category', 'Category', 'text', 1.4), col('method', 'Method'), col('amount', 'Amount', 'money')],
      rows.map((r) => ({ date: r.date, title: r.title, category: r.categoryId?.name || '', method: r.paymentMethod, amount: r.amount })), count > rows.length ? `Showing the latest ${rows.length} of ${count} entries. Choose a shorter period for the rest.` : undefined);
  } else if (type === 'budget') {
    const list = await budgets();
    table('Category limits', [col('budget', 'Budget', 'text', 1.5), NAME, col('limit', 'Limit', 'money'), col('spent', 'Spent', 'money'), col('remaining', 'Remaining', 'money'), col('utilization', 'Used', 'percent')], list.flatMap((b) => b.categories.map((c) => ({ budget: b.name, ...c }))));
  } else if (type === 'savings') {
    const flow = await goalFlow(user._id, period);
    table('Summary', [col('label', 'Measure', 'text', 2), col('value', 'Value', 'mixed')], [{ label: 'Contributed', value: flow.contributed, kind: 'money' }, { label: 'Withdrawn', value: flow.withdrawn, kind: 'money' }, { label: 'Net saved in goals', value: flow.net, kind: 'money' }]);
    await goals();
    const entries = await SavingsContribution.find({ userId: user._id, date: { $gte: period.from, $lte: period.to } }).sort({ date: -1, _id: -1 }).limit(MAX_ROWS).populate('goalId', 'goalName').lean();
    table('Contribution history', [col('date', 'Date', 'date'), col('goal', 'Goal', 'text', 2), col('type', 'Type'), col('amount', 'Amount', 'money'), col('description', 'Note', 'text', 1.5)], entries.map((e) => ({ date: e.date, goal: e.goalId?.goalName || '', type: e.type, amount: e.amount, description: e.description })));
  } else {
    const a = await analytics(user, period);
    categories('Expenses by category', a.categories);
    if (a.comparison.available) table('Compared with the previous period', [col('label', 'Measure', 'text', 2), col('current', 'This period', 'money'), col('previous', 'Previous', 'money'), col('difference', 'Change', 'money'), col('percent', 'Change %', 'percent')], ['income', 'expenses', 'savings'].map((k) => ({ label: k[0].toUpperCase() + k.slice(1), ...a.comparison[k] })));
  }
  return { type, title: REPORT_TYPES[type], currency: user.currency, name: user.fullName, period: { from: period.from, to: period.to }, generatedAt: new Date(), sections };
}

const kindOf = (column, row) => (column.kind === 'mixed' ? row.kind : column.kind);

// Spreadsheet programs run cells that start with these characters as formulas.
const csvCell = (value) => {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function toCsv(report) {
  const lines = [['PaisaGuide', report.title], ['Period', report.period.from, report.period.to], ['Currency', report.currency]];
  for (const s of report.sections) {
    lines.push([], [s.title], s.columns.map((c) => c.label));
    s.rows.forEach((row) => lines.push(s.columns.map((c) => (kindOf(c, row) === 'money' ? toMajor(row[c.key], report.currency) : row[c.key]))));
    if (s.note) lines.push([s.note]);
  }
  return `\uFEFF${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

const fonts = fileURLToPath(new URL('.', `file:///${createRequire(import.meta.url).resolve('@expo-google-fonts/noto-sans/package.json').replaceAll('\\', '/')}`));
const PDF_ROWS = 1500;

export function toPdf(report) {
  const doc = new PDFDocument({ size: 'A4', margin: 44, bufferPages: true, info: { Title: report.title, Author: 'PaisaGuide' } });
  doc.registerFont('body', `${fonts}400Regular/NotoSans_400Regular.ttf`).registerFont('bold', `${fonts}600SemiBold/NotoSans_600SemiBold.ttf`);
  const left = 44;
  const width = doc.page.width - 88;
  const bottom = () => doc.page.height - 64;
  const show = (c, row) => {
    const v = row[c.key];
    if (v === null || v === undefined || v === '') return '–';
    const kind = kindOf(c, row);
    return kind === 'money' ? formatMoney(v, report.currency) : kind === 'percent' ? `${v}%` : String(v);
  };

  doc.rect(0, 0, doc.page.width, 92).fill('#101B2D');
  doc.fillColor('#D6AD60').font('bold').fontSize(18).text('PaisaGuide', left, 24);
  doc.fillColor('#F1F5F9').fontSize(12).text(report.title, left, 50);
  doc.font('body').fontSize(9).fillColor('#94A3B8').text(`${report.period.from} to ${report.period.to}`, left, 50, { width, align: 'right' }).text(report.name, left, 28, { width, align: 'right', height: 14, ellipsis: true });
  let y = 116;

  for (const section of report.sections) {
    const units = section.columns.reduce((s, c) => s + c.width, 0);
    const widths = section.columns.map((c) => (c.width / units) * width);
    const cells = (values, style, colour) => {
      doc.font(style).fontSize(8.5);
      const height = Math.max(...values.map((v, i) => doc.heightOfString(v, { width: widths[i] - 10 }))) + 8;
      if (y + height > bottom()) { doc.addPage(); y = 48; }
      let x = left;
      values.forEach((v, i) => {
        const right = ['money', 'percent', 'number', 'mixed'].includes(section.columns[i].kind);
        doc.font(style).fontSize(8.5).fillColor(colour).text(v, x + 5, y + 4, { width: widths[i] - 10, align: right ? 'right' : 'left' });
        x += widths[i];
      });
      y += height;
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor('#DCE3EA').stroke();
    };
    if (y + 70 > bottom()) { doc.addPage(); y = 48; }
    doc.font('bold').fontSize(12).fillColor('#101B2D').text(section.title, left, y);
    y += 22;
    if (!section.rows.length) {
      doc.font('body').fontSize(9).fillColor('#5B6B7F').text('Nothing recorded for this period.', left, y);
      y += 28;
      continue;
    }
    cells(section.columns.map((c) => c.label), 'bold', '#0B7A56');
    section.rows.slice(0, PDF_ROWS).forEach((row) => cells(section.columns.map((c) => show(c, row)), 'body', '#1F2D3D'));
    const note = section.rows.length > PDF_ROWS ? `The PDF shows the first ${PDF_ROWS} of ${section.rows.length} rows. Export CSV for all of them.` : section.note;
    if (note) { doc.font('body').fontSize(8).fillColor('#5B6B7F').text(note, left, y + 5, { width }); y += 16; }
    y += 20;
  }

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('body').fontSize(8).fillColor('#5B6B7F').text(`Based on records entered by the account holder. Not financial advice.   Page ${i + 1} of ${count}`, left, doc.page.height - 36, { width, align: 'center' });
  }
  doc.end();
  return doc;
}