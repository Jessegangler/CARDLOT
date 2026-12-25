/**
 * Show cash requests to the backend. Both moves are transfers between our own money accounts:
 * POST /api/bookkeeping/events/transfer (body `TransferIn` in backend/cardlot/routes/events.py).
 * The transfer takes account ids, so the ids for the bank and 1280 Cash-on-Hand are looked up once from
 * GET /api/bookkeeping/accounts.
 */

import { ApiError, CHART_NOT_SET_UP, getJson, postJson } from "../../../lib/apiClient";
import { parseDollarsToCents } from "../purchase/purchaseLogic";

const ACCOUNTS_PATH = "/api/bookkeeping/accounts";
const TRANSFER_PATH = "/api/bookkeeping/events/transfer";
/** Closes a buying show: over or short goes to 9000 Clearing. Answers null when the count matches. */
const SHOW_CASH_COUNT_PATH = "/api/bookkeeping/events/show-cash-count";
/** backend/cardlot/services/accounts.py: CASH_ON_HAND. */
const CASH_ON_HAND_CODE = "1280";

export interface AccountRow {
  id: number;
  code: string | null;
  /** Our own code for what is booked here, whatever code this chart gives it. */
  books_as?: string;
  name: string;
  is_bank: boolean;
  active: boolean;
  /** True for the account the business banks in. */
  business_bank?: boolean;
}

export interface CashAccounts {
  bankId: number;
  cashOnHandId: number;
}

export interface TransferRequest {
  entry_date: string;
  from_account_id: number;
  to_account_id: number;
  amount_cents: number;
  /** False: saved as a Draft for Jesse to post. */
  post_now: boolean;
}

/** Picks the bank and cash-on-hand ids out of the chart of accounts. */
export function findCashAccounts(accounts: AccountRow[]): CashAccounts {
  const bank = accounts.find((account) => account.business_bank);
  const cash = accounts.find((account) => (account.books_as ?? account.code) === CASH_ON_HAND_CODE);
  if (accounts.length === 0) throw new ApiError(CHART_NOT_SET_UP, 0);
  if (!bank || !cash)
    throw new ApiError("The bank or cash-on-hand account is missing from the books. Tell the approver.", 0);
  return { bankId: bank.id, cashOnHandId: cash.id };
}

export async function loadCashAccounts(): Promise<CashAccounts> {
  return findCashAccounts(await getJson<AccountRow[]>(ACCOUNTS_PATH));
}

/** Take cash out moves bank to cash on hand; a deposit moves cash on hand back to the bank. */
export function buildTransferRequest(
  step: "take_out" | "deposit",
  accounts: CashAccounts,
  entryDate: string,
  amount: string,
): TransferRequest {
  const takingOut = step === "take_out";
  return {
    entry_date: entryDate,
    from_account_id: takingOut ? accounts.bankId : accounts.cashOnHandId,
    to_account_id: takingOut ? accounts.cashOnHandId : accounts.bankId,
    amount_cents: parseDollarsToCents(amount) ?? 0,
    post_now: false,
  };
}

export interface ShowCashCountRequest {
  entry_date: string;
  reference: string;
  expected_cash_cents: number;
  counted_cash_cents: number;
  post_now: boolean;
}

export function postShowCashCount(request: ShowCashCountRequest): Promise<unknown> {
  return postJson(SHOW_CASH_COUNT_PATH, request);
}

export function postTransfer(request: TransferRequest): Promise<unknown> {
  return postJson(TRANSFER_PATH, request);
}
