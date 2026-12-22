/**
 * Keeps a receipt (photo or PDF) with an entry: POST /api/bookkeeping/entries/{id}/receipt (multipart, field "file").
 * The entry is booked first; the screen then sends the receipt to the new entry's id (backend routes/receipts.py).
 * Shared by every entry screen that takes a receipt.
 */

import { fetchBlob, getJson, postForm } from "./apiClient";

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

export function listReceipts(entryId: number): Promise<ReceiptOut[]> {
  return getJson<ReceiptOut[]>(`/api/bookkeeping/entries/${entryId}/receipts`);
}

/** Shows a receipt in a new browser tab. The tab opens at once, or the browser would block it as a pop-up. */
export async function openReceipt(receipt: ReceiptOut): Promise<void> {
  const tab = window.open("", "_blank");
  try {
    const url = URL.createObjectURL(await fetchBlob(receipt.url));
    if (tab) tab.location.href = url;
  } catch (reason) {
    tab?.close();
    throw reason;
  }
}
