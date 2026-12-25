/** Loads the money accounts (bank, PayPal, Venmo, cash) with their reconcile figures, for any screen that shows them. */

import { booksApi, type Account, type Reconcile } from "../api";
import { useLoad, type Loaded } from "../useLoad";

export interface MoneyAccount {
  account: Account;
  books: Reconcile;
}

/** Has statements to reconcile: a bank account, cash box, payment app or credit card. */
export const isMoneyAccount = (account: Account) => (account.is_bank || account.is_credit_card) && account.active;

/** Every active money account with its reconcile figures. The dashboard shows the same table. */
export function useMoneyAccounts(): Loaded<MoneyAccount[]> {
  return useLoad(async () => {
    const accounts = (await booksApi.accounts()).filter(isMoneyAccount);
    return Promise.all(accounts.map(async (account) => ({ account, books: await booksApi.reconcile(account.id) })));
  });
}
