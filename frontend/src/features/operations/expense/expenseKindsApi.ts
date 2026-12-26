// The kinds of expense and the account each goes to (#586): backend/cardlot/routes/expense_kinds.py.

import { getJson, patchJson, postJson } from "../../../lib/apiClient";

export interface ExpenseKind {
  /** Never changes, however often the kind is renamed. */
  key: string;
  name: string;
  account_code: string;
  /** The account's code and name. */
  account: string;
  hidden: boolean;
}

export interface AccountChoice {
  code: string;
  label: string;
}

export type ExpenseKindChange = Partial<Pick<ExpenseKind, "name" | "account_code" | "hidden">>;

const PATH = "/api/bookkeeping/expense-kinds";

/** Every kind, the hidden ones too. */
export const loadExpenseKinds = () => getJson<ExpenseKind[]>(PATH);
/** The accounts a kind may go to. Only for who may change the kinds. */
export const loadAccountChoices = () => getJson<AccountChoice[]>(`${PATH}/accounts`);
export const addExpenseKind = (name: string, accountCode: string) =>
  postJson<ExpenseKind>(PATH, { name, account_code: accountCode });
export const changeExpenseKind = (key: string, changes: ExpenseKindChange) =>
  patchJson<ExpenseKind>(`${PATH}/${key}`, changes);
