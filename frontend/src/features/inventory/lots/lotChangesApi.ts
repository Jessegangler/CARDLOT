/** Splitting, joining and renaming lots: /api/inventory/lots (backend/cardlot/routes/lots.py). They book nothing. */

import { deleteJson, getJson, postJson } from "../../../lib/apiClient";

const LOTS_PATH = "/api/inventory/lots";

export interface LotChange {
  id: number;
  kind: "split" | "join" | "rename";
  from_lot: string;
  to_lot: string;
  created_at: string;
}

export interface SplitRequest {
  lot: string;
  new_lot: string;
  card_ids: number[];
  /** The part of the lot's low-value cards that goes along. */
  low_value_cost_cents: number;
  low_value_cards: number | null;
}

/** The ones that were not undone, the newest first. */
export function loadLotChanges(): Promise<LotChange[]> {
  return getJson<LotChange[]>(`${LOTS_PATH}/changes`);
}

export function splitLot(request: SplitRequest): Promise<LotChange> {
  return postJson<LotChange>(`${LOTS_PATH}/split`, request);
}

export function renameLot(lot: string, newName: string): Promise<LotChange> {
  return postJson<LotChange>(`${LOTS_PATH}/rename`, { lot, new_name: newName });
}

export function joinLots(lot: string, into: string): Promise<LotChange> {
  return postJson<LotChange>(`${LOTS_PATH}/join`, { lot, into });
}

export function undoLotChange(id: number): Promise<unknown> {
  return deleteJson(`${LOTS_PATH}/changes/${id}`);
}
