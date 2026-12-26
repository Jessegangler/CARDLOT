/** What each owner gets (#430): backend/cardlot/services/owners_money.py. Whole cents. */

import { deleteJson, downloadFile, getJson, postJson, putJson } from "../../lib/apiClient";

const OWNERS = "/api/performance/owners";

/** From sales down to what was kept. Costs are above zero. */
export interface ProfitLines {
  sales_cents: number;
  card_cost_cents: number;
  fees_cents: number;
  shipping_cents: number;
  other_costs_cents: number;
  other_income_cents: number;
  kept_cents: number;
}

export interface OwnerMoney {
  owner_id: number;
  name: string;
  /** "40%", or "40%, then 50%". Empty for who had left by then. */
  share: string;
  share_cents: number;
  taken_out_cents: number;
  paid_back_cents: number;
  put_in_cents: number;
  still_theirs_cents: number;
  /** Their own column: they may type their tax rate and hours in it. */
  is_theirs: boolean;
  /** In hundredths of a percent, and only in their own column. */
  tax_rate: number | null;
  tax_cents: number | null;
  /** Null while hours are turned off. */
  minutes: number | null;
}

export interface LoggedHours {
  id: number;
  day: string;
  minutes: number;
}

export interface CashNow {
  money_cents: number;
  sales_tax_cents: number;
  owed_to_owners_cents: number;
  bills_cents: number;
  could_pay_out_cents: number;
}

export interface OwnersMoney {
  lines: ProfitLines;
  owners: OwnerMoney[];
  drafts: number;
  nobodys_cents: number;
  paid_back_to_unknown_cents: number;
  /** Why the shares are only a way to look at it, or "". */
  note: string;
  only_own: boolean;
  sees_everyone: boolean;
  log_hours: boolean;
  cash: CashNow;
}

export interface PayOut {
  amount_cents: number;
  /** Each owner's id, name and cents. */
  owners: [number, string, number][];
  left_cents: number;
  too_much: boolean;
}

export const loadOwnersMoney = (from: string, to: string) =>
  getJson<OwnersMoney>(`${OWNERS}?date_from=${from}&date_to=${to}`);

/** Books nothing. */
export const tryPayOut = (cents: number) => getJson<PayOut>(`${OWNERS}/pay-out?amount_cents=${cents}`);

export const saveWhoSees = (onlyOwn: boolean) =>
  putJson<{ only_own: boolean }>(`${OWNERS}/who-sees`, { only_own: onlyOwn });

export const saveLogHours = (on: boolean) => putJson<{ on: boolean }>(`${OWNERS}/log-hours`, { on });

/** Null: no estimate. */
export const saveTaxRate = (ownerId: number, rate: number | null) =>
  putJson<unknown>(`${OWNERS}/${ownerId}/tax-rate`, { rate });

export const loadHours = (ownerId: number, from: string, to: string) =>
  getJson<LoggedHours[]>(`${OWNERS}/${ownerId}/hours?date_from=${from}&date_to=${to}`);
export const addHours = (ownerId: number, day: string, minutes: number) =>
  postJson<LoggedHours>(`${OWNERS}/${ownerId}/hours`, { day, minutes });
export const removeHours = (id: number) => deleteJson<unknown>(`${OWNERS}/hours/${id}`);

export const downloadOwnerPage = (ownerId: number, from: string, to: string) =>
  downloadFile(`${OWNERS}/${ownerId}/pdf?date_from=${from}&date_to=${to}`, `owner-${from}-to-${to}.pdf`);
