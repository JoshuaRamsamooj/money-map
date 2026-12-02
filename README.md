# MoneyMap

Shared money management with **buckets**: virtual savings accounts backed by slices of your real bank accounts.

One React Native (Expo) codebase runs on **iOS, Android and the web**, backed by a small Node/TypeScript API with SQLite.

| | |
|---|---|
| **Accounts** | Chequing, savings, credit cards, investments, cash, loans. Net worth, owner (you / partner / joint). |
| **Transactions** | Search, filter by account/category, recategorize, add manually. Auto-categorized on import. |
| **Cashflow** | Income vs. spending by month (3/6/12M), savings rate, spending by category. Transfers between your own accounts are excluded. |
| **Buckets** | Pseudo savings accounts that draw from many real accounts. Money can never be double-counted. Unassigned money gets its own bucket. |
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
  src/ingestion/        pipeline, CSV adapter, categorizer
  src/routes/           auth, household, accounts, transactions, imports, buckets, insights
  scripts/seed.ts       demo data
  test/                 node:test suites (engine, CSV, end-to-end API)
app/                    Expo SDK 58 + Expo Router (iOS, Android, web)
  src/app/              screens: (tabs)/index, accounts, buckets, activity, cashflow, import, settings
  src/components/       UI kit, charts, sheets (move money, shortfall, rebalance, forms)
  src/lib/              API client, auth, React Query hooks, formatting
samples/                example bank CSVs
```

## MVP limitations / next steps

- Single currency; amounts are displayed in dollars.
- No email verification or password reset. JWTs are stored in SecureStore on devices and in localStorage on the web.
- The JWT secret is generated into `server/data/` for development. Set `JWT_SECRET` in production, and put the API behind HTTPS.
- Bucket "auto-fill" rules (e.g. "$200 to Car every payday") and categorization rules you can edit yourself are natural next features.
