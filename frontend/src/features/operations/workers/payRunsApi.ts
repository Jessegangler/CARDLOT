// Pay runs on Operations › Workers (#434): backend/cardlot/routes/pay_runs.py.

import { deleteJson, getJson, postForm, postJson } from "../../../lib/apiClient";
import type { PaymentMethod } from "../../inventory/purchase/purchaseLogic";

export interface PayRunAmounts {
  gross_cents: number;
  /** Taxes, and anything else the workers don't get themselves. */
  held_back_cents: number;
  /** What the business pays on top of the gross pay. */
  employer_tax_cents: number;
}

export interface PayRun extends PayRunAmounts {
  id: number;
  paid_on: string;
  /** Null when the taxes went with the pay. */
  taxes_on: string | null;
  net_cents: number;
  /** A part of it is still a draft, so it isn't in the totals yet. */
  waits: boolean;
  /** One of its two entries was reversed by hand in the books, so it isn't in the totals. */
  half_reversed: boolean;
}

export interface PayRunsInYear {
  runs: PayRun[];
  total: PayRunAmounts & { net_cents: number };
}

export interface NewPayRun extends PayRunAmounts {
  paid_on: string;
  taxes_on: string | null;
  payment_method: PaymentMethod;
  one_withdrawal: boolean;
  post_now: boolean;
}

/** The totals of one payday in the payroll company's file. Null is what the file doesn't say. */
export interface ReadPayRun {
  paid_on: string | null;
  gross_cents: number;
  held_back_cents: number;
  employer_tax_cents: number | null;
}

const PAY_RUNS = "/api/workers/pay-runs";

export const loadPayRuns = (year: number) => getJson<PayRunsInYear>(`${PAY_RUNS}?year=${year}`);

export const logPayRun = (run: NewPayRun) => postJson<PayRun>(PAY_RUNS, run);

export const undoPayRun = (id: number) => deleteJson<{ undone: boolean }>(`${PAY_RUNS}/${id}`);

export function readPayRunFile(file: File): Promise<ReadPayRun[]> {
  const form = new FormData();
  form.append("file", file);
  return postForm(`${PAY_RUNS}/file`, form);
}
