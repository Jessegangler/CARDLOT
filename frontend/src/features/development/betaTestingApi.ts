/** DEVELOPMENT TOOLS (#475): backend/cardlot/development/routes.py. The server refuses all of it outside the practice copy. */

import { downloadFile, fetchFile, getJson, postJson } from "../../lib/apiClient";

const PAGE = "/api/beta-testing";

export interface DummyFile {
  name: string;
  business: string;
  about: string;
  cards: number;
  cost_cents: number;
}

export interface InHere {
  /** Every card of a pile counts, and so do sold ones. */
  cards: number;
  cost_cents: number;
  sales: number;
  journal_entries: number;
  last_file: string | null;
  /** The newest one with everything in it. */
  newest_backup: string | null;
  dummy_files: DummyFile[];
}

export type WhatToClear = "cards" | "everything";

export interface Cleared {
  backup: string;
  /** Files that could not be deleted, because another program had them open. */
  files_left: number;
}

const filePath = (name: string) => `${PAGE}/dummy-files/${encodeURIComponent(name)}/download`;

export const loadInHere = () => getJson<InHere>(PAGE);
export const clearData = (what: WhatToClear) => postJson<Cleared>(`${PAGE}/clear`, { what });
export const fetchDummyFile = (name: string) => fetchFile(filePath(name), `${name}.csv`);
export const downloadDummyFile = (name: string) => downloadFile(filePath(name), `${name}.csv`);
