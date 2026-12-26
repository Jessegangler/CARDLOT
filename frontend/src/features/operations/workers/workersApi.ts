// Operations › Workers (#434): backend/cardlot/routes/workers.py.

import { deleteJson, getJson, postJson, putJson } from "../../../lib/apiClient";
import { setWorkers, type WorkerName } from "../../../lib/owners";
import type { PaymentMethod, PersonalPaymentChoice } from "../../inventory/purchase/purchaseLogic";

export type WorkerKind = "employee" | "contractor";

/** What is typed about a worker. Never a Social Security or tax ID number. */
export interface WorkerDetails {
  name: string;
  kind: WorkerKind;
  started_on: string | null;
  ended_on: string | null;
  user_id: number | null;
  /** Since when their W-9 is on file. Only for a contractor, as are the two below. */
  w9_on: string | null;
  /** What they were paid in one year before it was logged here. */
  earlier_year: number | null;
  earlier_cents: number;
  /** Their part of what they sell. 500 is 5%. */
  commission_basis_points: number;
}

export interface Worker extends WorkerDetails {
  id: number;
}

export interface ContractorPayment {
  id: number;
  paid_on: string;
  cents: number;
  what_for: string;
  paid_with: string;
  reported_by_others: boolean;
  /** Still a draft, so not in the totals yet. */
  waits: boolean;
  entry_id: number;
}

/** What one contractor was paid in the year. */
export interface ContractorYear {
  worker_id: number;
  total_cents: number;
  reported_by_others_cents: number;
  /** Counts for a 1099-NEC. */
  counts_cents: number;
  needs_1099: boolean;
  payments: ContractorPayment[];
}

export interface WorkersInYear {
  workers: Worker[];
  year: number;
  limit_cents: number;
  /** False when the limit is still that of an earlier year. */
  limit_checked: boolean;
  contractors: ContractorYear[];
  /** What each worker is owed now for what they paid or drove themselves, by their id. */
  owed: Record<string, number>;
}

/** What a worker with a commission sold in a month. */
export interface Commission {
  worker_id: number;
  name: string;
  basis_points: number;
  sales: number;
  sold_cents: number;
  earned_cents: number;
}

export interface PayBack {
  paid_on: string;
  amount_cents: number;
  payment_method: PaymentMethod;
  post_now: boolean;
}

export interface NewPayment {
  paid_on: string;
  amount_cents: number;
  payment: { method: PaymentMethod; partner: string | null; personal_choice: PersonalPaymentChoice };
  what_for: string;
  reported_by_others: boolean;
  post_now: boolean;
}

const WORKERS = "/api/workers";

export const loadWorkers = (year: number) => getJson<WorkersInYear>(`${WORKERS}?year=${year}`);

export const saveWorker = (details: WorkerDetails, id?: number) =>
  id === undefined ? postJson<Worker>(WORKERS, details) : putJson<Worker>(`${WORKERS}/${id}`, details);

export const removeWorker = (id: number) => deleteJson<{ removed: boolean }>(`${WORKERS}/${id}`);

export const payContractor = (id: number, payment: NewPayment) =>
  postJson<ContractorPayment>(`${WORKERS}/${id}/payments`, payment);

export const undoPayment = (id: number) => deleteJson<{ undone: boolean }>(`${WORKERS}/payments/${id}`);

/** For the forms that ask who drove or paid. */
export async function loadWorkerNames(): Promise<void> {
  setWorkers(await getJson<WorkerName[]>(`${WORKERS}/names`));
}

export const payBack = (id: number, body: PayBack) => postJson<{ entry_id: number }>(`${WORKERS}/${id}/pay-back`, body);

export const loadCommissions = (first: string, last: string) =>
  getJson<Commission[]>(`${WORKERS}/commission?first=${first}&last=${last}`);
