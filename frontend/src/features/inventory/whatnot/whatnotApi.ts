/**
 * Whatnot screen requests. For now only the card lookup: GET /api/inventory/cards/by-serial/{serial}.
 * BACKEND (B3 A): saving a show and its results needs the endpoints asked for in issue #43.
 */

import { getJson } from "../../../lib/apiClient";

export interface FoundCard {
  id: number;
  serial: string;
  description: string;
  status: string;
}

export function findCard(serial: string): Promise<FoundCard> {
  return getJson<FoundCard>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}
