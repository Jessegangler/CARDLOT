/**
 * Every bookkeeping call to the backend (backend/cardlot/routes/*.py). Money is whole cents (`*_cents`).
 * Dates are ISO strings (YYYY-MM-DD). Errors are thrown as ApiError with the server's plain-English reason.
 */

import { deleteJson, downloadFile, getJson, postForm, postJson, putJson } from "../../lib/apiClient";

const BOOKS = "/api/bookkeeping";

export type AccountKind = "asset" | "liability" | "capital" | "income" | "cost" | "expense";

export interface Account {
  id: number;
  code: string | null;
  name: string;
  kind: AccountKind;
  xero_type: string;
  description: string;
  tax_rate: string;
  bank_account_number: string;
  is_bank: boolean;
  /** What is bought on it is owed until it is paid off (#432). */
  is_credit_card?: boolean;
  active: boolean;
  /** Booked since the business year began, positive in the account's normal direction. */
  ytd_cents: number;
  /** False when anything is booked to it or the posting rules use it: archive it instead. */
  can_delete: boolean;
  /** The posting rules book to it: it can't be archived, and its code and name can't change. */
  used_by_posting_rules: boolean;
}

/** One thing CARDLOT books, and the account of this chart it goes to (#432). */
export interface AccountUse {
  /** Our own code for it, whatever the account's is. */
  code: string;
  name: string;
  kind: AccountKind;
  /** Null: nothing yet, so whatever books there is refused. */
  account_id: number | null;
  suggested_account_id: number | null;
  /** CARDLOT has booked there already, so it stays. */
  is_fixed: boolean;
}

/** What the Add account, Add bank account and edit forms send. */
export interface AccountInput {
  name: string;
  xero_type: string;
  code: string | null;
  description: string;
  tax_rate: string;
  bank_account_number: string;
}

export interface AccountOptions {
  account_types: string[];
  kind_by_type: Record<string, AccountKind>;
  tax_rates: string[];
}

/** What the books started with (#589). `balance_date` is null until then. `why_not`: why they can't be started, or
 * can't be undone. */
export interface StartingBalances {
  balance_date: string | null;
  lines: { account: string; debit_cents: number; credit_cents: number }[];
  why_not: string;
  /** The cost of the cards in stock that the books don't have yet. */
  cards_cost_cents: number;
  /** The books less the cards, once started. */
  inventory_difference_cents: number | null;
  cards_account_id: number | null;
  on_the_way_account_id: number | null;
  sales_tax_account_id: number | null;
}

/** An account in the file. `amount_cents` is debits minus credits when `side_known`, else as the file has it. */
export interface BalanceRow {
  row: number;
  number: string;
  name: string;
  amount_cents: number;
  side_known: boolean;
  account_id: number | null;
  new_type: string;
}

export interface BalancePreview {
  file_name: string;
  as_of: string | null;
  warnings: string[];
  rows: BalanceRow[];
}

/** Every past entry of a QuickBooks Journal report, before it is brought in. */
export interface HistoryPreview {
  entries: number;
  first_day: string;
  last_day: string;
  accounts: BalanceRow[];
}

/** One balance to start with: in an account of the chart, or in a new one. */
export interface StartLine extends AccountChoice {
  debit_cents: number;
  credit_cents: number;
}

/** An account of the chart, or without `account_id` the new one to make. */
export interface AccountChoice {
  account_id: number | null;
  new_name: string;
  new_type: string;
  new_code: string;
}

export interface StartInput {
  balance_date: string;
  lines: StartLine[];
  /** What is left between the two sides is the owners' own money. */
  rest_to_owners: boolean;
}

/** What a chart import added and updated (or would, before it is applied), and any rows it refused. */
export interface ChartImport {
  added: string[];
  updated: string[];
  unchanged: number;
  problems: string[];
  applied: boolean;
}

export type EntryStatus = "draft" | "posted" | "reconciled" | "locked";

export interface EntrySummary {
  id: number;
  entry_date: string;
  reference: string;
  source: string;
  channel: string;
  status: EntryStatus;
  total_cents: number;
  reverses_entry_id: number | null;
  reversed_by_entry_id: number | null;
}

export interface EntryLine {
  id: number;
  account_id: number;
  account_code: string | null;
  account_name: string;
  debit_cents: number;
  credit_cents: number;
  description: string;
  /** The account's tax rate, as Xero shows it beside each line. */
  tax_rate: string;
  card_id: number | null;
  contact_id: number | null;
}

export interface Entry extends EntrySummary {
  lines: EntryLine[];
}

export type JournalStatus = "draft" | "posted" | "voided";

/** Accounting › Manual journals (backend routes/journals.py). `source` "manual" can be edited and voided. */
export interface Journal {
  id: number;
  /** Its number in Xero, for one that came over from there. */
  xero_journal_id: number | null;
  narration: string;
  entry_date: string;
  status: JournalStatus;
  source: string;
  total_cents: number;
  files: number;
  lines: EntryLine[];
}

/** What New, Edit and Copy send. */
export interface JournalInput {
  entry_date: string;
  reference: string;
  post_now: boolean;
  lines: {
    account_id: number;
    debit_cents: number;
    credit_cents: number;
    description: string;
    card_id: number | null;
    contact_id: number | null;
  }[];
}

export type JournalBulkAction = "post" | "delete" | "void";

export interface HistoryRow {
  at: string;
  username: string;
  action: string;
  detail: string;
}

export interface BooksSummary {
  payouts_waiting: number;
  feed_lines_unmatched: number;
}

export interface UploadResult {
  file_name: string;
  kind: string;
  payouts: PayoutSummary[];
  feed_lines_added: number;
  feed_lines_skipped: number;
  summary: string;
}

/** The kinds of file the upload endpoint knows (backend services/uploads.py KIND_NAMES). */
export type UploadKind = "xero_journal_report" | "inventory_sheet" | "bank_statement" | "ebay_payout";

/** One line of the compared month. `has_match`: the other side has one of the same amount. */
export interface ComparedEntry {
  entry_date: string;
  reference: string;
  amount_cents: number;
  has_match: boolean;
}

interface SideTotals {
  balance_cents: number;
  month_cents: number;
}

/** An account in Xero and in CARDLOT. Amounts are debits minus credits; the entries are only there when it differs. */
export interface AccountComparison {
  code: string;
  name: string;
  in_xero: boolean;
  in_cardlot: boolean;
  matches: boolean;
  xero: SideTotals;
  cardlot: SideTotals;
  difference_cents: number;
  month_difference_cents: number;
  xero_entries: ComparedEntry[];
  cardlot_entries: ComparedEntry[];
}

export interface XeroComparison {
  month_from: string;
  date_to: string;
  first_journal_date: string;
  last_journal_date: string;
  accounts: AccountComparison[];
}

export interface PayoutSummary {
  id: number;
  channel: string;
  payout_ref: string;
  payout_date: string | null;
  deposit_date: string;
  net_cents: number;
  status: string;
  needs_review: boolean;
}

export interface Card {
  id: number;
  serial: string;
  description: string;
  status: string;
  cost_cents: number;
  group_count: number;
}

export interface PayoutLine {
  id: number;
  row_number: number;
  kind: string;
  raw_type: string;
  order_number: string;
  title: string;
  description: string;
  item_cents: number;
  shipping_cents: number;
  fees_cents: Record<string, number>;
  net_cents: number;
  card: Card | null;
  cards_sold: number;
  serials: string[];
  /** The low-value cards it sold by count, in words. */
  pile: string | null;
  match_method: string | null;
  net_after_fees_cents: number | null;
  profit_cents: number | null;
  review_reason: string;
}

export interface Payout extends PayoutSummary {
  file_name: string;
  file_amount_cents: number | null;
  entry_id: number | null;
  cogs_entry_id: number | null;
  failed_checks: string[];
  lines: PayoutLine[];
}

export interface Suggestion {
  kind: string;
  label: string;
  entry_ids: number[];
  rule_id: number | null;
  account_id: number | null;
  /** The payment was logged at this card show, which is not in the books yet. `label` is its name. */
  show_id?: number | null;
  /** Kind "renewal": the renewed paper this pays for (#234). `label` is the description to book it with. */
  document_id?: number | null;
}

export interface FeedLine {
  id: number;
  account_id: number;
  account_name: string;
  line_date: string;
  description: string;
  amount_cents: number;
  balance_cents: number | null;
  status: string;
  matched_entry_ids: number[];
  suggestion: Suggestion | null;
  /** Reconcile's Discuss tab. */
  note: string;
  /** Why a person must look at the line before booking it; empty for most lines. */
  flag: string;
}

/** An entry a statement line could confirm (Reconcile's Find & Match), with its amount on the line's account. */
export interface MatchCandidate {
  entry_id: number;
  entry_date: string;
  reference: string;
  amount_cents: number;
}

/** One payout from the files dropped on Reconcile, before anything is booked (backend services/payout_batch.py). */
export interface BatchReview {
  file_name: string;
  /** Empty when the file could not be read at all. */
  payout_ref: string;
  payout_date: string | null;
  net_cents: number | null;
  /**
   * ready: OK books it. pick_deposit: say which deposit it is first. needs_a_look: OK puts it in Payouts as a draft.
   * blocked: it can't be booked now; `reason` says why.
   */
  status: "ready" | "pick_deposit" | "needs_a_look" | "blocked";
  reason: string;
  /** What OK would post: the sales, then the cost of goods. Not saved, so the ids mean nothing. */
  entries: Entry[];
  deposits: { id: number; line_date: string; description: string; amount_cents: number }[];
  deposit_id: number | null;
}

export interface BatchApproval {
  payout_ref: string;
  line_id: number | null;
}

export interface BatchResult {
  payout_ref: string;
  reconciled: boolean;
  /** Without `reconciled`, the draft now waiting in Payouts. */
  payout_id: number | null;
  problem: string;
}

/** A vendor, buyer, partner or the accountant (backend routes/contacts.py). */
export interface Contact {
  id: number;
  name: string;
  kind: string;
  state: string;
  accepts_resale_certificate: boolean;
}

/** Coding a statement line to one account (Reconcile's Create and Transfer tabs). */
export interface CodeLineInput {
  account_id: number;
  description: string;
  save_rule_pattern?: string;
  contact_id?: number | null;
  /** The renewed paper it pays for: it goes with the entry as its receipt. */
  document_id?: number | null;
}

export interface Reconcile {
  account_id: number;
  statement_balance_cents: number | null;
  statement_date: string | null;
  book_balance_cents: number;
  difference_cents: number | null;
  unmatched_lines: FeedLine[];
}

/** A live feed from the bank through Plaid (backend routes/bank_connections.py). */
export interface BankConnection {
  id: number;
  account_id: number;
  institution_name: string;
  bank_account_mask: string;
  environment: string;
  start_date: string;
  last_synced_at: string | null;
  /** The bank shared several accounts and the server could not tell which one this is. */
  needs_account_choice: boolean;
  needs_sign_in: boolean;
  error: string;
}

export interface BankFeeds {
  /** "production", "sandbox" (pretend banks), or empty until the Plaid keys are on the server. */
  environment: string;
  connections: BankConnection[];
}

/** The bank's sign-in page, and the token to ask the server how it went. */
export interface BankLink {
  link_token: string;
  url: string;
}

export interface Split {
  account_id: number;
  amount_cents: number;
  description: string;
}

export interface CloseCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
  blocking: boolean;
}

/** One amount column of a statement, and the dates its amounts cover, for a click through to the entries. */
export interface StatementColumn {
  label: string;
  date_from: string;
  date_to: string;
}

/** A line of a statement, already in reading order. `amounts` has one per column, or none on a heading. */
export interface StatementRow {
  kind: "heading" | "account" | "total" | "result";
  label: string;
  level: number;
  amounts: (number | null)[];
  account_id: number | null;
  code: string | null;
  account_type: string;
}

/** Profit and Loss, Balance Sheet or Trial Balance (backend services/statements.py). */
export interface Statement {
  key: StatementKey;
  title: string;
  period: string;
  columns: StatementColumn[];
  rows: StatementRow[];
}

/** One booked line, on Account Transactions (backend services/ledger_reports.py). */
export interface ActivityRow {
  entry_id: number;
  entry_date: string;
  contact: string;
  description: string;
  reference: string;
  debit_cents: number;
  credit_cents: number;
  running_balance_cents: number;
  /** The other accounts of the entry, as "code name". */
  related_accounts: string[];
}

export interface AccountActivity {
  account_id: number;
  label: string;
  opening_balance_cents: number;
  debit_cents: number;
  credit_cents: number;
  closing_balance_cents: number;
  rows: ActivityRow[];
}

export interface DailyBalance {
  day: string;
  balance_cents: number;
}

/** An entry on the Journal Report. */
export interface ReportedJournal extends Entry {
  posted_at: string | null;
  posted_by: string;
}

/** One state and one filing period: "2026-12", "2026-Q4" or "2026". */
export interface SalesTaxReturn {
  state: string;
  period: string;
  taxable_cents: number;
  other_states_cents: number;
  shipping_left_out_cents: number;
  tax_collected_cents: number;
  tax_owed_cents: number;
}

export interface ProfitFigures {
  income_cents: number;
  cost_of_sales_cents: number;
  expenses_cents: number;
  net_profit_cents: number;
}

/** Figures for the dashboard widgets (backend services/dashboard.py). */
export interface DashboardFigures {
  cash_flow: { month: string; money_in_cents: number; money_out_cents: number }[];
  profit_this_month: ProfitFigures;
  profit_year_to_date: ProfitFigures;
  /** Income this year by channel: ebay, whatnot, direct, in_person. */
  sales_by_channel: Record<string, number>;
  watchlist: { account_id: number; code: string | null; name: string; month_cents: number; ytd_cents: number }[];
  /** Money accounts with statement lines still to reconcile, most first. */
  reconcile_tasks: {
    account_id: number;
    name: string;
    bank_account_number: string;
    lines_to_reconcile: number;
    /** The oldest three lines still to reconcile. */
    first_lines: { line_date: string; description: string; amount_cents: number }[];
  }[];
}

/** Tax time: each partner's share and the 1099-K check (backend services/year_end.py). */
export interface YearEndSummary {
  year: number;
  net_profit_cents: number;
  /** By name; empty when the business has no split, or it can't be worked out. */
  partner_shares: Record<string, number>;
  /** "40%", "1/3", or "40%, then 50%". */
  share_words: Record<string, string>;
  no_split_because: string;
  /** What fits how the business files its taxes; no forms while `review` says what to ask the accountant. */
  filing: { title: string; treatment: string; forms: string; checklist: string[]; review: string };
  platform_sales: Record<string, number>;
  /** At the business's own places to sell (#493), by name; only those with sales in the year. */
  place_sales?: Record<string, number>;
}

/** Accounting › Bank rules: "text USPS → 5300 Postage", offered on matching statement lines in Reconcile. */
export interface BankRuleInput {
  pattern: string;
  account_id: number;
  description: string;
}

export interface BankRule extends BankRuleInput {
  id: number;
  account_code: string | null;
  account_name: string;
}

/** Sales › Sales overview: income per channel between two dates (backend routes/dashboard.py). */
export interface SalesOverview {
  date_from: string;
  date_to: string;
  by_channel: Record<string, number>;
}

/** A to-do typed on the dashboard's Tasks card (backend routes/tasks.py). */
export interface BookTask {
  id: number;
  name: string;
  created_at: string;
}

/** How much of each kind of data is in the app, for the Xero set-up steps. */
export interface SetupStatus {
  accounts: number;
  xero_history_entries: number;
  quickbooks_history_entries: number;
  cards: number;
  statement_lines: number;
}

export type StatementKey = "profit-and-loss" | "balance-sheet" | "trial-balance";
export type CompareBy = "month" | "quarter" | "year";
export type FileFormat = "pdf" | "xlsx" | "csv";

/** The dates a statement is for (P&L takes a range, the others one day) and how many earlier periods go beside it. */
export type StatementQuery = ({ date_from: string; date_to: string } | { as_of: string }) & {
  compare?: number;
  by?: CompareBy;
};

function query(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params).filter(([, value]) => value !== undefined && value !== "");
  return pairs.length ? "?" + new URLSearchParams(pairs.map(([k, v]) => [k, String(v)])).toString() : "";
}

function filesForm(files: File[]): FormData {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  return form;
}

/** What "Get payouts from eBay" brought in (#229). */
export interface FetchedPayouts {
  payouts: PayoutSummary[];
  already_booked: number;
  problems: string[];
}

interface StatementLines {
  count: number;
  money_in_cents: number;
  money_out_cents: number;
  /** The first ones. */
  lines: { row: number; line_date: string; description: string; amount_cents: number }[];
}

/** How CARDLOT reads a statement: backend/cardlot/routes/statements.py. */
export interface StatementPreview {
  /** PayPal, Venmo or the business bank's own file: it goes to `upload`, and nothing else here counts. */
  has_own_importer: boolean;
  /** What a column can be, and the words for it. */
  choices: Record<string, string>;
  columns: { index: number; heading: string; column: string | null; samples: string[] }[];
  /** What no column was found for, in words. */
  missing: string[];
  asks_day_first: boolean;
  asks_plus_is_out: boolean;
  day_first: boolean | null;
  plus_is_out: boolean | null;
  /** Nothing is left to ask. */
  is_clear: boolean;
  new: StatementLines | null;
  /** The same day and amount is in already, in other words. */
  maybe_in: StatementLines | null;
  already_in: number;
  left_out: { row: number; reason: string; text: string }[];
  left_out_count: number;
  warnings: string[];
  seen: string;
}

/** What a person said about a statement. Left out: CARDLOT works it out, or asks. */
export interface StatementAnswers {
  columns: Record<number, string | null>;
  dayFirst?: boolean;
  plusIsOut?: boolean;
}

function statementForm(file: File, accountId: number, answers: StatementAnswers): FormData {
  const form = new FormData();
  form.append("file", file);
  form.append("account_id", String(accountId));
  form.append("columns", JSON.stringify(answers.columns));
  if (answers.dayFirst !== undefined) form.append("day_first", String(answers.dayFirst));
  if (answers.plusIsOut !== undefined) form.append("plus_is_out", String(answers.plusIsOut));
  return form;
}

export const booksApi = {
  summary: () => getJson<BooksSummary>(`${BOOKS}/summary`),
  dashboard: () => getJson<DashboardFigures>(`${BOOKS}/dashboard`),
  sales: (dateFrom: string, dateTo: string) =>
    getJson<SalesOverview>(`${BOOKS}/sales${query({ date_from: dateFrom, date_to: dateTo })}`),
  tasks: () => getJson<BookTask[]>(`${BOOKS}/tasks`),
  addTask: (name: string) => postJson<BookTask>(`${BOOKS}/tasks`, { name }),
  completeTask: (id: number) => postJson<BookTask>(`${BOOKS}/tasks/${id}/done`, {}),
  setupStatus: () => getJson<SetupStatus>(`${BOOKS}/setup`),
  accounts: () => getJson<Account[]>(`${BOOKS}/accounts`),
  accountOptions: () => getJson<AccountOptions>(`${BOOKS}/accounts/options`),
  postingRuleCheck: () => getJson<{ missing: string[] }>(`${BOOKS}/accounts/posting-rule-check`),
  accountUses: () => getJson<AccountUse[]>(`${BOOKS}/accounts/uses`),
  /** Our code -> the account it is, or null to have a new one made. */
  matchAccounts: (accounts: Record<string, number | null>) =>
    putJson<AccountUse[]>(`${BOOKS}/accounts/uses`, { accounts }),
  addRecommendedAccounts: (postingRuleAccountsOnly: boolean) =>
    postJson<{ added: string[] }>(`${BOOKS}/accounts/recommended`, {
      posting_rule_accounts_only: postingRuleAccountsOnly,
    }),
  createAccount: (input: AccountInput) => postJson<Account>(`${BOOKS}/accounts`, input),
  updateAccount: (id: number, input: AccountInput) => putJson<Account>(`${BOOKS}/accounts/${id}`, input),
  archiveAccounts: (ids: number[]) => postJson<unknown>(`${BOOKS}/accounts/archive`, { account_ids: ids }),
  restoreAccounts: (ids: number[]) => postJson<unknown>(`${BOOKS}/accounts/restore`, { account_ids: ids }),
  deleteAccounts: (ids: number[]) => postJson<unknown>(`${BOOKS}/accounts/delete`, { account_ids: ids }),
  setTaxRate: (ids: number[], taxRate: string) =>
    postJson<unknown>(`${BOOKS}/accounts/tax-rate`, { account_ids: ids, tax_rate: taxRate }),
  importChart: (file: File, apply: boolean) => {
    const form = new FormData();
    form.append("file", file);
    return postForm<ChartImport>(`${BOOKS}/accounts/import${query({ apply: apply ? "true" : undefined })}`, form);
  },
  downloadChartTemplate: () => downloadFile(`${BOOKS}/accounts/import-template`, "chart-of-accounts-template.csv"),
  exportChart: () => downloadFile(`${BOOKS}/accounts/export`, "chart-of-accounts.csv"),
  printChart: () => downloadFile(`${BOOKS}/accounts/pdf`, "chart-of-accounts.pdf"),

  entries: (status?: EntryStatus) => getJson<EntrySummary[]>(`${BOOKS}/entries${query({ status })}`),
  entry: (id: number) => getJson<Entry>(`${BOOKS}/entries/${id}`),
  postEntry: (id: number) => postJson<Entry>(`${BOOKS}/entries/${id}/post`, {}),
  journals: () => getJson<Journal[]>(`${BOOKS}/journals`),
  createJournal: (input: JournalInput) => postJson<Entry>(`${BOOKS}/entries`, input),
  /** Returns the journal that holds the changes: a new one when the old one was already posted. */
  editJournal: (id: number, input: JournalInput) => putJson<Entry>(`${BOOKS}/entries/${id}`, input),
  changeJournals: (action: JournalBulkAction, ids: number[]) =>
    postJson<{ changed: number }>(`${BOOKS}/journals/bulk`, { action, entry_ids: ids }),
  journalHistory: (id: number) => getJson<HistoryRow[]>(`${BOOKS}/journals/${id}/history`),
  addJournalNote: (id: number, note: string) => postJson<HistoryRow[]>(`${BOOKS}/journals/${id}/notes`, { note }),
  rules: () => getJson<BankRule[]>(`${BOOKS}/rules`),
  addRule: (input: BankRuleInput) => postJson<BankRule>(`${BOOKS}/rules`, input),
  updateRule: (id: number, input: BankRuleInput) => putJson<BankRule>(`${BOOKS}/rules/${id}`, input),
  deleteRule: (id: number) => deleteJson<unknown>(`${BOOKS}/rules/${id}`),
  deleteDraft: (id: number) => deleteJson<unknown>(`${BOOKS}/entries/${id}`),
  reverseEntry: (id: number, reversalDate: string) =>
    postJson<Entry>(`${BOOKS}/entries/${id}/reverse`, { reversal_date: reversalDate }),

  /** Sabo in Reconcile: the eBay payout CSV for one bank line (backend services/payout_reconcile.py). */
  reconcileWithPayoutFile: (lineId: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return postForm<{ reconciled: boolean; payout: PayoutSummary }>(`${BOOKS}/feed-lines/${lineId}/payout-file`, form);
  },
  reviewPayoutBatch: (files: File[]) => postForm<BatchReview[]>(`${BOOKS}/payout-batch/review`, filesForm(files)),
  /** The same files again: the review keeps nothing on the server. */
  approvePayoutBatch: (files: File[], approved: BatchApproval[]) => {
    const form = filesForm(files);
    form.append("approved", JSON.stringify(approved));
    return postForm<BatchResult[]>(`${BOOKS}/payout-batch/approve`, form);
  },
  /** `expected` comes from the Imports and exports form: the server refuses any other kind of file. */
  upload: (
    files: File[],
    expected?: { kind: UploadKind; dateFrom?: string; dateTo?: string; accountName?: string },
  ) => {
    const form = filesForm(files);
    if (expected) {
      form.append("expected_kind", expected.kind);
      if (expected.dateFrom && expected.dateTo) {
        form.append("date_from", expected.dateFrom);
        form.append("date_to", expected.dateTo);
      }
      if (expected.accountName) form.append("account_name", expected.accountName);
    }
    return postForm<UploadResult[]>(`${BOOKS}/uploads`, form);
  },

  /** How a statement of any bank, credit card or app is read (#432). Saves nothing. */
  previewStatement: (file: File, accountId: number, answers: StatementAnswers) =>
    postForm<StatementPreview>(`${BOOKS}/statements/preview`, statementForm(file, accountId, answers)),
  /** `seen` is of the preview, so what is saved is what was looked at. */
  importStatement: (
    file: File,
    accountId: number,
    answers: StatementAnswers,
    agreed: { seen: string; bringInDoubts: boolean },
  ) => {
    const form = statementForm(file, accountId, answers);
    form.append("seen", agreed.seen);
    form.append("bring_in_doubts", String(agreed.bringInDoubts));
    return postForm<{ added: number; already_in: number }>(`${BOOKS}/statements`, form);
  },

  startingBalances: () => getJson<StartingBalances>(`${BOOKS}/starting-balances`),
  /** Saves nothing: what is in the file, and where each account would go. */
  previewStartingBalances: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return postForm<BalancePreview>(`${BOOKS}/starting-balances/preview`, form);
  },
  /** Saves nothing: how much is in the file, and where each account would go. */
  previewQuickBooksHistory: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return postForm<HistoryPreview>(`${BOOKS}/quickbooks-history/preview`, form);
  },
  /** `goesTo` has every account of the preview, by the row it was first named in. */
  importQuickBooksHistory: (file: File, goesTo: ({ row: number } & AccountChoice)[]) => {
    const form = new FormData();
    form.append("file", file);
    form.append("goes_to", JSON.stringify(goesTo));
    return postForm<Omit<HistoryPreview, "accounts">>(`${BOOKS}/quickbooks-history`, form);
  },
  startBooks: (input: StartInput) => postJson<StartingBalances>(`${BOOKS}/starting-balances`, input),
  undoStartingBalances: () => postJson<StartingBalances>(`${BOOKS}/starting-balances/undo`, {}),

  /** Saves nothing: only the balances are compared. */
  compareWithXero: (file: File, dateFrom: string, dateTo: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("date_from", dateFrom);
    form.append("date_to", dateTo);
    return postForm<XeroComparison>(`${BOOKS}/xero-comparison`, form);
  },

  payouts: (status?: string) => getJson<PayoutSummary[]>(`${BOOKS}/payouts${query({ status })}`),
  payout: (id: number) => getJson<Payout>(`${BOOKS}/payouts/${id}`),
  cardSuggestions: (payoutId: number, lineId: number) =>
    getJson<Card[]>(`${BOOKS}/payouts/${payoutId}/lines/${lineId}/suggestions`),
  matchPayoutLine: (payoutId: number, lineId: number, cardId: number) =>
    postJson<Payout>(`${BOOKS}/payouts/${payoutId}/lines/${lineId}/match`, { card_id: cardId }),
  /** A lot: every card it had, and how many of one that is a group. */
  matchPayoutLot: (payoutId: number, lineId: number, cards: { card_id: number; count: number }[]) =>
    postJson<Payout>(`${BOOKS}/payouts/${payoutId}/lines/${lineId}/match`, { cards }),
  /** Low-value cards sold by count. Without `pileId`: the ones in no named pile. */
  matchPayoutPile: (payoutId: number, lineId: number, pileId: number | null, count: number) =>
    postJson<Payout>(`${BOOKS}/payouts/${payoutId}/lines/${lineId}/match`, { pile: { pile_id: pileId, count } }),
  payoutsFromEbay: () => postJson<FetchedPayouts>(`${BOOKS}/payouts/from-ebay`, {}),
  approvePayout: (id: number) => postJson<Payout>(`${BOOKS}/payouts/${id}/approve`, {}),

  reconcile: (accountId: number) => getJson<Reconcile>(`${BOOKS}/accounts/${accountId}/reconcile`),
  matchFeedLine: (lineId: number, entryIds: number[]) =>
    postJson<FeedLine>(`${BOOKS}/feed-lines/${lineId}/match`, { entry_ids: entryIds }),
  createFromFeedLine: (lineId: number, input: CodeLineInput) =>
    postJson<Entry>(`${BOOKS}/feed-lines/${lineId}/create`, input),
  feedLineCandidates: (lineId: number) => getJson<MatchCandidate[]>(`${BOOKS}/feed-lines/${lineId}/candidates`),
  setFeedLineNote: (lineId: number, note: string) => putJson<FeedLine>(`${BOOKS}/feed-lines/${lineId}/note`, { note }),
  feedLines: (accountId: number) => getJson<FeedLine[]>(`${BOOKS}/feed-lines${query({ account_id: accountId })}`),
  contacts: () => getJson<Contact[]>(`${BOOKS}/contacts`),
  createContact: (name: string) => postJson<Contact>(`${BOOKS}/contacts`, { name }),
  splitFeedLine: (lineId: number, splits: Split[]) =>
    postJson<Entry>(`${BOOKS}/feed-lines/${lineId}/create-split`, { splits }),
  approveMatched: (accountId: number) =>
    postJson<{ confirmed: number }>(`${BOOKS}/feed-lines/approve-matched${query({ account_id: accountId })}`, {}),

  bankConnections: () => getJson<BankFeeds>(`${BOOKS}/bank-connections`),
  startBankLink: (accountId: number, startDate: string, beforeAsking: () => void) =>
    postJson<BankLink>(
      `${BOOKS}/bank-connections/link`,
      { account_id: accountId, start_date: startDate || null },
      beforeAsking,
    ),
  finishBankLink: (accountId: number, linkToken: string, startDate: string) =>
    postJson<{ connection: BankConnection | null }>(`${BOOKS}/bank-connections/finish`, {
      account_id: accountId,
      link_token: linkToken,
      start_date: startDate || null,
    }),
  sharedBankAccounts: (id: number) =>
    getJson<{ plaid_account_id: string; name: string; mask: string }[]>(
      `${BOOKS}/bank-connections/${id}/bank-accounts`,
    ),
  chooseBankAccount: (id: number, plaidAccountId: string) =>
    postJson<BankConnection>(`${BOOKS}/bank-connections/${id}/bank-account`, { plaid_account_id: plaidAccountId }),
  checkBank: (id: number) => postJson<BankConnection>(`${BOOKS}/bank-connections/${id}/sync`, {}),
  disconnectBank: (id: number) => deleteJson<unknown>(`${BOOKS}/bank-connections/${id}`),

  closeChecks: (month: string) => getJson<CloseCheck[]>(`${BOOKS}/periods/${month}/close-checks`),
  lockMonth: (month: string) => postJson<{ month: string; status: string }>(`${BOOKS}/periods/${month}/lock`, {}),
  unlockMonth: (month: string, reason: string) =>
    postJson<{ month: string; status: string }>(`${BOOKS}/periods/${month}/unlock`, { reason }),

  salesTaxReturn: (state: string, period: string) => getJson<SalesTaxReturn>(`${BOOKS}/sales-tax/${state}/${period}`),
  payTax: (state: string, period: string, entryDate: string, amountCents: number) =>
    postJson<Entry>(`${BOOKS}/sales-tax/${state}/${period}/payment`, {
      entry_date: entryDate,
      amount_cents: amountCents,
    }),

  statement: (key: StatementKey, asked: StatementQuery) =>
    getJson<Statement>(`${BOOKS}/reports/${key}${query({ ...asked })}`),
  downloadStatement: (key: StatementKey, asked: StatementQuery, format: FileFormat) =>
    downloadFile(`${BOOKS}/reports/${key}${query({ ...asked, format })}`, `${key}.${format}`),
  /** One account, or every account with something booked in the dates. */
  accountActivity: (accountId: number | undefined, dateFrom: string, dateTo: string) =>
    getJson<AccountActivity[]>(
      `${BOOKS}/reports/account-transactions${query({ account_id: accountId, date_from: dateFrom, date_to: dateTo })}`,
    ),
  downloadAccountActivity: (accountId: number | undefined, dateFrom: string, dateTo: string, format: FileFormat) =>
    downloadFile(
      `${BOOKS}/reports/account-transactions${query({ account_id: accountId, date_from: dateFrom, date_to: dateTo, format })}`,
      `account-transactions.${format}`,
    ),
  dailyBalances: (accountId: number, dateFrom: string, dateTo: string) =>
    getJson<DailyBalance[]>(
      `${BOOKS}/reports/daily-balances${query({ account_id: accountId, date_from: dateFrom, date_to: dateTo })}`,
    ),
  journalReport: (dateFrom: string, dateTo: string) =>
    getJson<ReportedJournal[]>(`${BOOKS}/reports/journals${query({ date_from: dateFrom, date_to: dateTo })}`),
  downloadJournalReport: (dateFrom: string, dateTo: string, format: FileFormat) =>
    downloadFile(
      `${BOOKS}/reports/journals${query({ date_from: dateFrom, date_to: dateTo, format })}`,
      `journal-report.${format}`,
    ),
  profitSplit: (year: number) => postJson<Entry>(`${BOOKS}/year-end/${year}/profit-split`, {}),
  yearEndSummary: (year: number) => getJson<YearEndSummary>(`${BOOKS}/year-end/${year}/summary`),
  downloadYearEnd: (year: number) => downloadFile(`${BOOKS}/year-end/${year}/package`, `cardlot-year-end-${year}.zip`),
};
