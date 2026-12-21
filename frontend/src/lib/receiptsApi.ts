/**
 * Keeps a receipt (photo or PDF) with an entry: POST /api/bookkeeping/entries/{id}/receipt (multipart, field "file").
 * The entry is booked first; the screen then sends the receipt to the new entry's id (backend routes/receipts.py).
 * Shared by every entry screen that takes a receipt.
 */

import { postForm } from "./apiClient";

export interface ReceiptOut {
  id: number;
  entry_id: number;
  file_name: string;
  url: string;
}

export function attachReceipt(entryId: number, file: File): Promise<ReceiptOut> {
  const form = new FormData();
  form.append("file", file);
  return postForm<ReceiptOut>(`/api/bookkeeping/entries/${entryId}/receipt`, form);
}
