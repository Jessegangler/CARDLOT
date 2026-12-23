/** The company's papers: /api/documents (backend/cardlot/routes/documents.py). */

import { deleteJson, downloadFile, getJson, patchJson, postForm, postJson } from "../../../lib/apiClient";

const DOCUMENTS = "/api/documents";
/** What the file window offers; the server checks the file itself. */
export const ACCEPTED_FILES = ".pdf,.jpg,.jpeg,.png,.gif,.webp,.heic,.doc,.docx,.xls,.xlsx,.csv,.zip";

export interface DocumentVersion {
  id: number;
  name: string;
  folder: string;
  size: number;
  uploaded_by: string;
  uploaded_at: string;
  url: string;
}

export interface CompanyDocument extends DocumentVersion {
  deleted_by: string;
  deleted_at: string | null;
  /** Newest first. */
  earlier_versions: DocumentVersion[];
}

export interface DocumentList {
  /** The folders this login may see. */
  folders: string[];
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

export function uploadDocument(file: File, folder: string): Promise<CompanyDocument> {
  const form = withFile(file);
  form.append("folder", folder);
  return postForm(DOCUMENTS, form);
}

export function uploadNewVersion(id: number, file: File): Promise<CompanyDocument> {
  return postForm(`${DOCUMENTS}/${id}/versions`, withFile(file));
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

/** The browser saves the file; it never opens inside CARDLOT. */
export function downloadDocument(version: DocumentVersion): Promise<void> {
  return downloadFile(version.url, version.name);
}
