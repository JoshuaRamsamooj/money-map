/**
 * Every data source (CSV upload today, bank feeds / aggregators later) turns its input into
 * NormalizedTransaction[] and hands it to `ingestTransactions` in pipeline.ts. Dedup,
 * categorization, balance reconciliation and import history are handled there, once, for all sources.
 */
export interface NormalizedTransaction {
  /** ISO date, YYYY-MM-DD */
  date: string;
  description: string;
  /** Signed integer cents. Positive = money into the account, negative = money out. */
  amount: number;
  /** Stable id from the upstream provider, if it has one. It is the preferred dedup key. */
  externalId?: string;
  /** Optional category from the provider. Otherwise the rule-based categorizer picks one. */
  category?: string;
  /** Running account balance after this transaction (cents), if the source provides it. */
  balance?: number;
}

export interface IngestRequest {
  householdId: string;
  accountId: string;
  userId: string | null;
  /** Free-form source tag: 'csv', 'api', 'plaid', ... */
  source: string;
  filename?: string | null;
  items: NormalizedTransaction[];
  /** Rows the adapter could not parse. Only recorded in the import stats. */
  errorCount?: number;
  /** If set, the account's balance is reconciled to this value (cents) after the import. */
  endingBalance?: number | null;
}

export interface IngestResult {
  importId: string;
  total: number;
  imported: number;
  duplicates: number;
  errors: number;
  balance: number;
}
