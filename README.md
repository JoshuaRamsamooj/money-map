# MoneyMap

Shared money management with **buckets**: virtual savings accounts backed by slices of your real bank accounts.

One React Native (Expo) codebase runs on **iOS, Android and the web**, backed by a small Node/TypeScript API with SQLite.

| | |
|---|---|
| **Accounts** | Chequing, savings, credit cards, investments, cash, loans. Net worth, owner (you / partner / joint). |
| **Transactions** | Search, filter by account/category, recategorize, add manually. Auto-categorized on import. |
| **Cashflow** | Income vs. spending by month (3/6/12M), savings rate, spending by category. Transfers between your own accounts are excluded. |
| **Buckets** | Pseudo savings accounts that draw from many real accounts. Money can never be double-counted. Unassigned money gets its own bucket. |
| **Budgets** | Spending limits that reset weekly, every 2 weeks, monthly, quarterly or yearly, for chosen categories or all spending. Expected-income budgets, and a monthly plan showing whether income covers the spending limits. Month-by-month review. Refunds are reconciled against the purchase they reverse. |
| **Closing a month** | Each month's actual leftover is split into buckets by a leftover plan. Overspending is charged to the buckets you choose. |
| **Import portal** | Upload a bank CSV. Columns, date format and sign conventions are auto-detected and adjustable. Re-imports are de-duplicated, and any import can be undone. |
| **Users & partner** | Email + password login. Invite a partner to share one household. |

## Quick start

Requires Node 22+ (uses the built-in `node:sqlite`; no native build steps).

```bash
npm run install:all     # installs server/ and app/
npm run seed            # optional: demo household with 6 months of data
npm run server          # API on http://localhost:4000
npm run web             # in another terminal: web app (press w), or
npm run mobile          # Expo dev server: scan the QR code with Expo Go
```

Demo logins (after `npm run seed`): `demo@moneymap.app` / `password123`, and partner `taylor@moneymap.app` / `password123`.

Sample CSVs in three different bank formats are in [`samples/`](samples/).

**API URL.** On the web the app calls `http://<same host>:4000`. On a phone it uses the IP of the machine running Expo, so the phone and computer must be on the same network. Override it with `EXPO_PUBLIC_API_URL=https://api.example.com`.

Other commands: `npm test` (server unit + API tests), `npm run typecheck`.

## How buckets work

A bucket holds **claims** on real accounts, recorded in a ledger (`bucket_entries`). A bucket's slice of an account is the sum of its entries for that account, and its balance is the sum of its slices.

```
Everyday Chequing  $6,423 ──┬── New Car      $1,500
                            ├── Japan Trip     $950
                            └── Unassigned   $3,973
High Interest Sav. $24,850 ─┬── Emergency   $12,000
                            ├── New Car      $4,500
                            ├── ...
                            └── Unassigned   $3,150
```

The rules, enforced on every move (`server/src/allocation.ts`, unit-tested):

1. Only asset accounts (chequing, savings, cash, investment) can fund buckets. Credit cards and loans can't.
2. A bucket's slice of an account is never negative.
3. Claims on an account never exceed what it holds, so **no dollar is promised twice**.
4. `unassigned = balance − claims`, for each account. The **Unassigned** bucket is the total of these.

What you can do:

- **Move money**: Unassigned → bucket, bucket → bucket, bucket → Unassigned. Pick the source accounts yourself, or let it split automatically in proportion to what's available (whole cents, always adds up exactly).
- **Change accounts**: keep a bucket's balance but move its backing, e.g. from chequing to high-interest savings.
- **Shortfalls**: spending can drop an account below what buckets claim. The app flags it everywhere and offers two fixes. *Cover* moves the gap onto another account's unassigned money, keeping bucket balances. *Reduce* shrinks the buckets on that account proportionally.

Bucket moves never change real account balances. They only change who the money is set aside for.

## How budgets work

A budget is an amount per period, scoped to some categories (or all spending: everything except Income and Transfer). Period maths lives in `server/src/budgets.ts` and is unit-tested.

- **Periods** line up with the budget's start date and repeat both ways, so past periods can be reviewed. Weekly and every-2-weeks budgets start on that weekday (line them up with payday). Monthly, quarterly and yearly budgets start on that day of the month. A start date on the 31st means the last day of shorter months.
- **Spending** in a period = purchases (money out) − refunds matched to those purchases − unmatched money back in the budget's categories.
- **Refunds are reconciled against the original payment.** A refund (money in) can be linked to the purchase it reverses (`transactions.refund_of`), in one or several parts, never for more than the purchase cost. A linked refund counts against the *purchase's* category and period. Return November's shoes in December and November's spending nets to zero, while December is untouched. A refund that isn't linked yet counts as a credit in the period it arrived.
- **Matching** suggests purchases for each refund (same merchant, exact amount, same account, recency). The Budgets tab lists unmatched refunds; you can also link one from any transaction. "Not a refund" recategorizes it as Income.
- **Status**: *over budget*; *watch it* when 90% is used or the straight-line projection (once a quarter of the period has passed) goes over; otherwise *on track*.
- **Income budgets** (`kind: "income"`) set how much you expect to earn per period. They count everything categorized as Income (transfers between your own accounts never count). Status: *received* in full, *coming in* while the period runs, or *came up short* once it ends.
- **The monthly plan** converts every budget to a per-month amount (weekly × 52/12, every 2 weeks × 26/12, quarterly ÷ 3, yearly ÷ 12). It compares expected income with planned spending and shows what's left over or how far short it falls. An all-spending budget already contains your category budgets, so planned spending is the larger of the two totals, not their sum. Category budgets that share a category are added together, and the plan warns about it.

- **Budget history**: editing a budget's amount, period, categories or kind records the new terms from that day on (`budget_versions`). Past periods and months are measured against the budget they had at the time. Budgets edited before history existed apply their current terms to the past.
- **Month review**: the Budgets tab steps back month by month. Each month shows income and spending, planned vs. actual, every budget as it was then (other periods converted to a monthly amount, as in the plan), and **unbudgeted** spending in categories no budget covers. Unbudgeted spending counts toward the month's spending and its overspend.

## Closing a month: leftover into buckets

Each bucket can take a whole-percent share of the monthly leftover (`buckets.leftover_share`, set from the "Leftover plan" sheet). Shares add up to 100% at most; the rest stays Unassigned. Once a month is over, closing it (`server/src/monthClose.ts`, unit-tested) computes:

```
leftover  = income received − spending (net of refunds)
overspend = spending − planned spending from the budgets (0 without spending budgets)
base      = leftover + overspend      what would have been left on budget
```

`base` is split by the shares. The overspend, plus any part of `base` below zero, is charged to buckets (or Unassigned) that **you choose**, so going over budget doesn't quietly shrink every goal. Split minus charges always equals the leftover. Bookings are ordinary bucket transfers (withdrawals first, then deposits) of kind `close`, so all bucket invariants hold. A close can be undone unless that money has since moved on.

API: `PUT /api/buckets/leftover-shares`, `GET /api/budgets/months` (closes, the month waiting to be closed, earliest month), `GET /api/budgets/months/:month` (review / preview), `POST` and `DELETE /api/budgets/months/:month/close`.

API: `GET/POST /api/budgets` (the list includes `plan` and `leftoverPlan`), `GET/PATCH/DELETE /api/budgets/:id` (`?offset=-1` is the previous period, `?date=` the client's local today), `GET /api/transactions/unmatched-refunds`, `GET /api/transactions/:id/refund-candidates`, `PUT/DELETE /api/transactions/:id/refund-of`.

## Data ingestion

Every source becomes `NormalizedTransaction[]` and goes through one pipeline (`server/src/ingestion/pipeline.ts`). The pipeline handles dedup, categorization, import history and balance reconciliation.

```
CSV upload ──► csv adapter ──┐
Bank feed  ──► (future)    ──┼──► ingestTransactions() ──► transactions + imports
Script     ──► POST /ingest ─┘
```

- **CSV** (`/api/imports/preview`, `/api/imports`): RFC-4180 parser; handles `,` `;` and tab delimiters, header or no header, a single signed amount or separate debit/credit columns, `$1,234.56`, `(12.00)`, `12.00 DR`, EU decimals, and many date formats. For credit cards it detects "purchases are positive" exports and suggests flipping the signs. An optional statement ending balance (or the file's running-balance column) reconciles the account.
- **Generic feed** (`POST /api/ingest/:accountId`) for future automated sources:
  ```json
  { "source": "my-bank-feed",
    "endingBalance": 642315,
    "transactions": [{ "date": "2026-11-28", "description": "PAYROLL", "amount": 312500, "externalId": "txn_123" }] }
  ```
  Amounts are integer cents (positive = money in). `externalId` is used for dedup when present. Otherwise rows are fingerprinted by date, amount and description, plus their position among identical rows in the batch. Two identical coffees on the same day both import, but re-uploading an overlapping file adds nothing twice.

**Categories.** Rules in `server/src/ingestion/categorize.ts` assign a category to each transaction unless the source supplies one. Card payments and transfers between your own accounts become `Transfer` and are left out of cashflow. When the rules improve, the server re-applies them at startup, but only to rule-assigned transactions (`category_auto = 1`). Anything you recategorize in the app, or that a source categorized, is never overwritten.

Adding a source (e.g. a Plaid/Flinks webhook) means writing an adapter that produces `NormalizedTransaction[]` and calls `ingestTransactions`.

## Households & partners

Every user belongs to one household, and all data is scoped to it. Invite your partner by email from **Household**. There's no email delivery yet: they sign up or sign in with that address and accept the invite. If they were the only member of their old household, their accounts and buckets move into the shared one. Either partner can leave later; the shared data stays with the household.

## Project layout

```
server/                 Express 5 + node:sqlite API (TypeScript, run with tsx)
  src/allocation.ts     bucket engine (pure, unit-tested)
  src/budgets.ts        budget periods, totals, plan, history and refund matching
  src/monthClose.ts     closing a month: leftover split and overspend charges
  src/ingestion/        pipeline, CSV adapter, categorizer
  src/routes/           auth, household, accounts, transactions, imports, buckets, budgets, insights
  scripts/seed.ts       demo data
  test/                 node:test suites (engine, CSV, budgets, end-to-end API)
app/                    Expo SDK 58 + Expo Router (iOS, Android, web)
  src/app/              screens: (tabs)/index, accounts, buckets, budgets, activity, cashflow, import, settings
  src/components/       UI kit, charts, sheets (move money, shortfall, rebalance, forms)
  src/lib/              API client, auth, React Query hooks, formatting
samples/                example bank CSVs
```

## MVP limitations / next steps

- Single currency; amounts are displayed in dollars.
- No email verification or password reset. JWTs are stored in SecureStore on devices and in localStorage on the web.
- The JWT secret is generated into `server/data/` for development. Set `JWT_SECRET` in production, and put the API behind HTTPS.
- Cashflow still counts a refund as income in the month it arrived. Using the budget reconciliation there too, and budget rollover (carrying unspent money into the next period), are natural next steps.
- Months close on calendar months. Deleting a budget also removes its history, so it disappears from past month reviews.
- Bucket "auto-fill" rules (e.g. "$200 to Car every payday") and categorization rules you can edit yourself are natural next features.
