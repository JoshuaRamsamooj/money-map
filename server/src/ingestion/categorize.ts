export const CATEGORIES = [
  'Income',
  'Housing',
  'Utilities',
  'Groceries',
  'Dining',
  'Transport',
  'Shopping',
  'Entertainment',
  'Subscriptions',
  'Health',
  'Travel',
  'Education',
  'Gifts',
  'Fees',
  'Transfer',
  'Other',
] as const;

/** Excluded from cashflow because the money only moves between your own accounts. */
export const NON_CASHFLOW = new Set(['Transfer']);

type Rule = [RegExp, string];

/**
 * Paying off a credit card from another of your accounts ("MAPLE VISA PAYMENT", "AMEX PYMT",
 * "PAYMENT TO MASTERCARD"). It's a transfer, not spending; the purchases on the card are the spending.
 */
const CARD_PAYMENT_RULE: Rule = [
  /\b(visa|master ?card|mc|amex|american express|discover|credit ?card|cc|card)\b.*\b(payment|pmt|pymt|paymt)\b|\b(payment|pmt|pymt)\b.*\b(visa|master ?card|amex|american express|discover|credit ?card)\b/i,
  'Transfer',
];

/** Rules before CARD_PAYMENT_RULE was added. Only used to migrate existing rows (see db.ts). */
const BASE_RULES: Rule[] = [
  [/\b(transfer|xfer|tfr)\b|payment\s*-?\s*thank\s*you|payment received|credit card payment|cc payment|autopay|online (banking )?payment|pymt/i, 'Transfer'],
  [/payroll|salary|direct dep|deposit.*(pay|employer)|\bpay\b.*(cheque|check)|interest (paid|earned)|dividend|tax refund|cra\b|irs treas/i, 'Income'],
  [/\brent\b|mortgage|property tax|condo fee|strata|landlord/i, 'Housing'],
  [/hydro|electric|water|gas bill|enbridge|internet|rogers|bell (canada|mobility)|telus|comcast|verizon|at&t|t-mobile|fido|koodo|utility/i, 'Utilities'],
  [/grocer|supermarket|whole foods|trader joe|safeway|loblaw|sobeys|no frills|kroger|costco|walmart|aldi|freshco|farm boy/i, 'Groceries'],
  [/restaurant|cafe|coffee|starbucks|tim hortons|mcdonald|burger|pizza|sushi|uber ?eats|doordash|skip ?the ?dishes|grubhub|\bbar\b|\bpub\b|bistro|kitchen|grill/i, 'Dining'],
  [/uber|lyft|taxi|transit|presto|metro pass|parking|shell|esso|petro|chevron|exxon|gas station|fuel|car wash|toll/i, 'Transport'],
  [/netflix|spotify|disney\+?|hulu|apple\.com\/bill|icloud|youtube premium|prime video|patreon|subscription|crave/i, 'Subscriptions'],
  [/cinema|theatre|theater|ticketmaster|steam|playstation|xbox|nintendo|concert|museum/i, 'Entertainment'],
  [/pharmacy|shoppers drug|cvs|walgreens|dental|dentist|clinic|hospital|physio|optometr|gym|fitness/i, 'Health'],
  [/airbnb|hotel|marriott|hilton|expedia|air canada|westjet|delta|united|airline|booking\.com|via rail/i, 'Travel'],
  [/tuition|university|college|course|udemy|coursera|books?tore/i, 'Education'],
  [/\bfee\b|service charge|overdraft|nsf|interest charge|annual fee/i, 'Fees'],
  [/amazon|amzn|best buy|ikea|target|home depot|canadian tire|apple store|etsy|ebay|winners|h&m|zara|uniqlo/i, 'Shopping'],
];

const RULES: Rule[] = [CARD_PAYMENT_RULE, ...BASE_RULES];

export function categorize(description: string, amount: number, rules: Rule[] = RULES): string {
  for (const [re, cat] of rules) if (re.test(description)) return cat;
  return amount > 0 ? 'Income' : 'Other';
}

/** What the rules produced before the card-payment rule existed. */
export const categorizeLegacy = (description: string, amount: number) => categorize(description, amount, BASE_RULES);

export function normalizeCategory(c: unknown): string | null {
  if (typeof c !== 'string') return null;
  const match = CATEGORIES.find((k) => k.toLowerCase() === c.trim().toLowerCase());
  return match ?? null;
}
