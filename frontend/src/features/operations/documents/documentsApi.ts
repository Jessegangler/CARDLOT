/** The company's papers: /api/documents (backend/cardlot/routes/documents.py). */

import { deleteJson, downloadFile, getJson, patchJson, postForm, postJson, putJson } from "../../../lib/apiClient";

const DOCUMENTS = "/api/documents";
/** What the file window offers; the server checks the file itself. */
export const ACCEPTED_FILES = ".pdf,.jpg,.jpeg,.png,.gif,.webp,.heic,.doc,.docx,.xls,.xlsx,.csv,.zip";

export interface DocumentVersion {
  id: number;
  name: string;
  folder: string;
  size: number;
  content_type: string;
  uploaded_by: string;
  uploaded_at: string;
  url: string;
  /** YYYY-MM-DD; null when it doesn't expire. */
  expires_on: string | null;
  renewal_cost_cents: number | null;
}

/** When a paper expires (#234). A null cost means nobody said, which isn't $0. */
export interface Expiry {
  expires_on: string;
  /** Null when it doesn't renew. */
  renews_every_months: number | null;
  renewal_cost_cents: number | null;
  renew_at: string;
  /** The account the cost goes to; null when it isn't picked yet. */
  cost_account_id: number | null;
}

export interface CostAccount {
  id: number;
  label: string;
}

/** What renewing cost, on its way into the books. Empty: nothing was renewed, or it cost nothing. */
export type CostState = "" | "waiting" | "booked" | "paid_another_way";

export interface CompanyDocument extends DocumentVersion {
  deleted_by: string;
  deleted_at: string | null;
  /** Until it expires, below zero once it has. */
  days_left: number | null;
  renews_every_months: number | null;
  renew_at: string;
  /** The date to suggest when renewing it. */
  next_expires_on: string | null;
  cost_account_id: number | null;
  /** The code of that account, or "". */
  cost_account_code: string;
  cost_state: CostState;
  /** Newest first. */
  earlier_versions: DocumentVersion[];
}

export interface DocumentList {
  /** The folders this login may see. */
  folders: string[];
  /** Of those: they still hold papers, but take no new ones. */
  hidden_folders?: string[];
  documents: CompanyDocument[];
}

function withFile(file: File): FormData {
  const form = new FormData();
  form.append("file", file);
  return form;
}

export function loadDocuments(search: string, deleted: boolean): Promise<DocumentList> {
  return getJson(`${DOCUMENTS}?${new URLSearchParams({ search, deleted: String(deleted) })}`);
}

/** Every paper with an expiration date, the first to run out first. */
export function loadExpiring(): Promise<CompanyDocument[]> {
  return getJson(`${DOCUMENTS}/expiring`);
}

export function uploadDocument(file: File, folder: string, expiry: Expiry | null): Promise<CompanyDocument> {
  const form = withFile(file);
  form.append("folder", folder);
  for (const [field, value] of Object.entries(expiry ?? {})) {
    if (value !== null) form.append(field, String(value));
  }
  return postForm(DOCUMENTS, form);
}

export function uploadNewVersion(id: number, file: File): Promise<CompanyDocument> {
  return postForm(`${DOCUMENTS}/${id}/versions`, withFile(file));
}

/** A new version with a new date, and what renewing cost this time. */
export function renewDocument(
  id: number,
  file: File,
  expiresOn: string,
  costCents: number,
  costAccountId: number | null,
): Promise<CompanyDocument> {
  const form = withFile(file);
  form.append("expires_on", expiresOn);
  form.append("cost_cents", String(costCents));
  if (costAccountId !== null) form.append("cost_account_id", String(costAccountId));
  return postForm(`${DOCUMENTS}/${id}/renew`, form);
}

/** Null takes the date away, with everything about renewing. */
export function saveExpiry(id: number, expiry: Expiry | null): Promise<CompanyDocument> {
  return putJson(`${DOCUMENTS}/${id}/expiry`, expiry ?? {});
}

/** The accounts that what renewing costs may go to. */
export function loadCostAccounts(): Promise<CostAccount[]> {
  return getJson(`${DOCUMENTS}/cost-accounts`);
}

/** The expense that was logged for a renewal: the paper goes with it as its receipt. */
export function costIsExpense(id: number, entryId: number): Promise<CompanyDocument> {
  return putJson(`${DOCUMENTS}/${id}/cost`, { entry_id: entryId });
}

/** False: it waits for its bank line again. */
export function setPaidAnotherWay(id: number, paid: boolean): Promise<CompanyDocument> {
  return putJson(`${DOCUMENTS}/${id}/cost`, { paid_another_way: paid });
}

export function changeDocument(id: number, change: { name?: string; folder?: string }): Promise<CompanyDocument> {
  return patchJson(`${DOCUMENTS}/${id}`, change);
}

export function deleteDocument(id: number): Promise<CompanyDocument> {
  return deleteJson(`${DOCUMENTS}/${id}`);
}

export function restoreDocument(id: number): Promise<CompanyDocument> {
  return postJson(`${DOCUMENTS}/${id}/restore`, {});
}

/** The browser saves the file. Only PDFs and pictures can also open inside CARDLOT (showPaper.ts). */
export function downloadDocument(version: DocumentVersion): Promise<void> {
  return downloadFile(version.url, version.name);
}
