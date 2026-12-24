import { LearningArticle } from '../models.js';

// Content format: "## " starts a heading, "- " a list item, and a blank line a new paragraph.
const articles = [
  {
    title: 'Personal finance in five questions', slug: 'personal-finance-basics', category: 'Personal finance basics', featured: true,
    summary: 'A simple way to see where you stand before you plan anything.',
    content: `Managing money starts with knowing a few numbers, not with complicated products. Answer these five questions and you will already have a clear picture.

## 1. What comes in?
Add up the money that reaches your account in a typical month: salary after deductions, freelance work, rent received. If it varies, use a cautious average of the last few months.

## 2. What goes out?
Record every expense for one month, including small ones. Most people are surprised by one or two categories.

## 3. What is left?
Income minus expenses is your remaining balance. If it is positive, you have room to save. If it is negative, you are using savings or borrowing to cover the gap.

## 4. What do you owe?
List each loan or card balance with its interest rate and monthly payment. The rate matters more than the size when deciding what to repay first.

## 5. What are you working towards?
Give each goal an amount and a date. "Save ₹60,000 by December" is easier to act on than "save more".

## Try it
- Record this week's income and expenses in Transactions.
- Check your remaining balance on the Dashboard at the end of the month.`,
  },
  {
    title: 'Build a budget you can keep', slug: 'budgeting', category: 'Budgeting', featured: true,
    summary: 'Start from what you really spend, then adjust one category at a time.',
    content: `A budget is a plan for money you have not spent yet. It works best when it is close to your real life.

## Start with real numbers
Look at last month's spending by category. Setting limits far below what you actually spend usually fails by the second week.

## Separate needs, wants and savings
A well-known starting point is 50/30/20: half of income for needs, 30% for wants and 20% for savings. It is a guide, not a rule. In an expensive city, or on a lower income, needs may take far more.

## Change one thing at a time
Pick a single category to reduce, by an amount you will barely notice. When that feels normal, pick the next one.

## Leave a buffer
Festivals, repairs and gifts happen every year. A small "Other" limit stops them breaking the plan.

## Review, do not judge
If you go over, ask whether the limit was realistic. Adjusting a budget is part of using it.`,
  },
  {
    title: 'Emergency funds explained', slug: 'emergency-funds', category: 'Emergency funds', featured: true,
    summary: 'What an emergency fund is for, how big it should be and where to keep it.',
    content: `An emergency fund is money set aside for things you cannot plan: a medical bill, an urgent repair or a gap between jobs. Its purpose is to keep a bad week from turning into debt.

## How much?
A common guideline is three to six months of essential expenses. If your income is irregular or others depend on you, aim for the higher end.

## Example
If essentials cost ₹25,000 a month, three months is ₹75,000. Saving ₹5,000 a month would take 15 months.

## Starting small counts
A first target of one month, or even ₹10,000, already covers many everyday surprises.

## Where to keep it
- Somewhere safe that you can reach within a day or two.
- Apart from the account you spend from.
- Not in anything whose value can fall suddenly.

## When to use it
Ask whether it is necessary, unexpected and urgent. If you use it, start refilling it as soon as you can.`,
  },
  {
    title: 'Savings strategies that last', slug: 'savings-strategies', category: 'Savings strategies',
    summary: 'Small systems that make saving happen without constant effort.',
    content: `Saving is easier when it does not depend on willpower at the end of the month.

## Pay yourself first
Move money to savings on the day your income arrives. What remains is what you can spend.

## Give each goal its own place
Separate goals show progress clearly, and it is harder to spend money with a name on it.

## Raise it when income rises
When you get a raise, send part of the increase to savings before your spending adjusts.

## Pause before large purchases
Wait 48 hours before any unplanned purchase above an amount you choose.

## Work backwards
Divide what you still need by the months remaining. For ₹48,000 in 12 months you need ₹4,000 a month. If that is not possible, move the date rather than giving up on the goal.`,
  },
  {
    title: 'Understanding loans and EMIs', slug: 'understanding-loans', category: 'Understanding loans',
    summary: 'What an EMI pays for, and why the length of a loan matters so much.',
    content: `An EMI, or equated monthly instalment, is a fixed payment that covers both interest and part of the amount borrowed.

## How the split changes
With a reducing-balance loan, interest is charged on what you still owe. Early payments are mostly interest; later ones mostly repay the loan.

## The formula
EMI = P × r × (1 + r)^n ÷ ((1 + r)^n − 1)

P is the amount borrowed, r the monthly interest rate and n the number of months.

## Why the term matters
Borrow ₹5,00,000 at 10% a year. Over 3 years the EMI is about ₹16,134 and total interest about ₹80,800. Over 5 years the EMI falls to about ₹10,624, but total interest rises to about ₹1,37,400.

## Before signing
- Compare the total repayment, not only the EMI.
- Ask about processing fees and prepayment charges.
- Check whether the rate is fixed or can change.

Use the EMI calculator to compare options side by side.`,
  },
  {
    title: 'How interest rates work', slug: 'interest-rates', category: 'Interest rates',
    summary: 'Flat, reducing, annual, monthly: read a rate the way a lender does.',
    content: `An interest rate is the price of using money. The same number can mean very different costs depending on how it is applied.

## Annual or monthly
A card charging 3% a month is not a cheap 3%. Over a year it is 36% before compounding, and about 42.6% with it.

## Flat or reducing
A flat rate charges interest on the original amount for the whole term, even as you repay. A reducing rate charges only on what is left. A flat rate can cost close to twice as much as the same reducing rate.

## Fixed or floating
A fixed rate stays the same. A floating rate moves with the market, so your payment or term can change.

## Real return on savings
If savings earn 6% and prices rise 5%, your buying power grows by only about 1%.

## A useful habit
Always ask for the total amount you will pay or receive. It makes different offers comparable.`,
  },
  {
    title: 'Compound interest, step by step', slug: 'compound-interest', category: 'Compound interest',
    summary: 'Why time matters more than the size of your first deposit.',
    content: `Simple interest is paid only on the original amount. Compound interest is also paid on interest already earned, so growth speeds up.

## Compare the two
₹1,00,000 at 8% for 10 years:

- Simple interest gives ₹80,000, for a total of ₹1,80,000.
- Yearly compounding gives about ₹1,15,892, for a total of about ₹2,15,892.

## The formula
A = P(1 + r/n)^(n×t)

P is the starting amount, r the yearly rate, n how often interest is added each year and t the number of years.

## The rule of 72
Divide 72 by the yearly rate to estimate how long money takes to double. At 8% that is about 9 years.

## It works against you too
Unpaid card balances compound in the same way. Clearing them is often the most valuable use of spare money.

Real returns vary and are never guaranteed. Try your own figures in the calculator.`,
  },
  {
    title: 'Borrowing responsibly', slug: 'responsible-borrowing', category: 'Responsible borrowing',
    summary: 'Questions to ask before you borrow, and signs that debt is getting heavy.',
    content: `Borrowing can help you study, buy a home or handle an emergency. It becomes a problem when payments crowd out everything else.

## Before you borrow
- Do I need this now, or could I save for it?
- What will it cost in total, including fees?
- Could I still pay if my income stopped for two months?

## Keep payments manageable
Many lenders look for total loan payments below roughly 40% of monthly income. Staying lower gives you room for surprises.

## Repaying several debts
Two common approaches:

- Highest rate first costs the least in total.
- Smallest balance first gives quick wins that keep some people motivated.

Always pay at least the minimum on every debt.

## Warning signs
Paying only minimum amounts, borrowing to repay other loans, or avoiding statements are signs to act early. Contact the lender: many offer revised plans if you ask before missing a payment.

Check that any lending app is run by a registered lender before sharing documents.`,
  },
  {
    title: 'Plan your finances for the year', slug: 'financial-planning', category: 'Financial planning',
    summary: 'A one-hour plan covering goals, big dates and a monthly check-in.',
    content: `A plan does not predict the future. It helps you decide in advance, when you are calm.

## 1. List the fixed dates
Write down school fees, insurance renewals, festivals and travel. Divide the total by twelve to see what to set aside each month.

## 2. Choose up to three goals
Too many goals compete with each other. Give each one an amount, a date and a priority.

## 3. Put protection first
An emergency fund and suitable insurance come before long-term plans, because one shock can undo years of progress.

## 4. Test it
Use the What If? simulator to see what happens if income falls or rent rises. If a small change breaks the plan, add more buffer.

## 5. Check in monthly
Fifteen minutes is enough: compare spending with the budget, update your goals and note one thing to change.

For decisions about investments, tax or insurance, consider speaking to a qualified professional who knows your situation.`,
  },
  {
    title: 'Spending with intention', slug: 'spending-discipline', category: 'Spending discipline',
    summary: 'Practical ways to spend less on what you do not value.',
    content: `Spending discipline is not about never enjoying your money. It means spending on purpose.

## Find the leaks
Sort last month's expenses from highest to lowest, then by category. Look for things you had forgotten about: those are the easiest to cut.

## Review subscriptions
List every recurring payment and ask when you last used it. Cancelling one ₹499 plan saves ₹5,988 a year.

## Add a little friction
- Remove saved cards from shopping sites.
- Turn off sale notifications.
- Shop with a list.

## Think in hours
Divide a price by what you earn in an hour. It turns an abstract number into time.

## Keep some fun money
A fixed amount you can spend without explaining makes the rest of the plan easier to follow.

## After an overspend
One expensive week is not a failure. Record it, look at what led to it and carry on.`,
  },
];

const minutes = (content) => Math.max(1, Math.round(content.split(/\s+/).length / 180));

// Adds missing articles only, so edits made in the database are kept.
export async function seedArticles() {
  await LearningArticle.bulkWrite(articles.map((a) => ({
    updateOne: { filter: { slug: a.slug }, update: { $setOnInsert: { featured: false, published: true, ...a, readingTime: minutes(a.content) } }, upsert: true },
  })));
}
