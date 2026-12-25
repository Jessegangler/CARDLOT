/** Restoring from the screen (#263): backend routes/backups.py. Approver only, and on a PC
 * only there; the server checks. */

import { ApiError, deleteJson, getJson, postForm, postJson } from "../../lib/apiClient";

const BACKUPS = "/api/backups";

export interface Snapshot {
  counts: Record<string, number>;
  last_entry_date: string | null;
  made_at: string | null;
  cardlot_version: string | null;
  files: number | null;
}

export interface Checked {
  backup: Snapshot;
  now: Snapshot;
  /** In plain words: "42 cards and 18 entries were added after this backup." */
  lost: string[];
  notes: string[];
}

export interface RestoreStatus {
  /** The backup that goes back at the next start. */
  pending: string | null;
  /** Online: CARDLOT closes and opens again by itself, right after asking. */
  restarts_itself?: boolean;
  last: { ok: boolean; backup: string; saved_first: string; reason: string; at: string } | null;
  ebay_on_hold: boolean;
  /** False when there were no newer books here to compare with, as on a new PC. */
  compared?: boolean;
  /** Changed after the backup: each is settled before anything goes to eBay again. */
  cards?: RestoredCard[];
}

export interface RestoredCard {
  id: number;
  serial: string;
  description: string;
  /** What happened to it after the backup, in words. */
  what: string;
}

export interface ZipName {
  name: string;
}

export const loadRestoreStatus = () => getJson<RestoreStatus>(`${BACKUPS}/restore`);

export const checkListed = (name: string) => getJson<Checked>(`${BACKUPS}/${encodeURIComponent(name)}/check`);

/** A dropped file: checked, and kept for the restore. */
export function checkDropped(file: File): Promise<Checked> {
  const form = new FormData();
  form.append("file", file);
  return postForm<Checked>(`${BACKUPS}/restore/check`, form);
}

/** `name` empty: the file dropped last. Today is saved first; the swap happens at the next start. */
export const askToRestore = (name: string, confirm: string) =>
  postJson<RestoreStatus>(`${BACKUPS}/restore`, { name, confirm });

export const undoRestore = (confirm: string) => postJson<RestoreStatus>(`${BACKUPS}/restore/undo`, { confirm });

const LOOK_AGAIN_MS = 2000;

/** Online, after asking: resolves once CARDLOT is open again. The restore signs everyone out, so a refused sign-in
 * means it is done; nothing waiting any more means it was tried and didn't happen. */
export async function restoredAndOpenAgain(): Promise<void> {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
    try {
      if (!(await loadRestoreStatus()).pending) return;
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) return;
    }
  }
}

export const cancelRestore = () => deleteJson<RestoreStatus>(`${BACKUPS}/restore`);

export const settleCard = (id: number) => postJson<RestoreStatus>(`${BACKUPS}/restore/cards/${id}/settle`, {});

export const liftEbayHold = () => deleteJson<RestoreStatus>(`${BACKUPS}/restore/ebay-hold`);
