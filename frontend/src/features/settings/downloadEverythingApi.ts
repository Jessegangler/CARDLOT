/** "Download everything" (backend routes/download_everything.py). Only the owner may call these; the server checks. */

import { downloadFile, getJson, postJson } from "../../lib/apiClient";

const EVERYTHING = "/api/download-everything";

export interface EverythingStatus {
  /** The server is making the file now. */
  making: boolean;
  /** Why the last try failed, or "". */
  problem: string;
  /** The newest file that is ready. The server deletes it at `deleted_at`. */
  download: { name: string; made_at: string; deleted_at: string; size_bytes: number } | null;
}

export const loadEverything = () => getJson<EverythingStatus>(EVERYTHING);

/** Starts making it on the server and answers at once. */
export const makeEverything = () => postJson<EverythingStatus>(EVERYTHING, {});

export const downloadEverything = (name: string) => downloadFile(`${EVERYTHING}/${encodeURIComponent(name)}`, name);
