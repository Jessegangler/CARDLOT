// The shipping watch (#153): backend/cardlot/routes/sabo.py and services/shipping.py.

import { deleteJson, getJson, postJson } from "../../lib/apiClient";

export interface Shipment {
  /** With `id`, names the sale when it is marked. */
  kind: "sale" | "whatnot";
  id: number;
  /** Everything sold together, so it ships together. No serial for low-value cards sold by count. */
  cards: { serial: string; description: string }[];
  channel: string;
  sold_date: string;
  days_waiting: number;
  note: string;
  shipped_at: string | null;
  shipped_by: string;
}

export interface Shipping {
  /** Sales from before this day are left out. */
  since: string | null;
  /** Oldest first. */
  to_ship: Shipment[];
  /** Marked in the last week, newest first. */
  shipped: Shipment[];
}

export function loadShipping(): Promise<Shipping> {
  return getJson<Shipping>("/api/sabo/shipping");
}

export function markShipped({ kind, id }: Shipment): Promise<unknown> {
  return postJson(`/api/sabo/shipping/${kind}/${id}/shipped`, {});
}

export function undoShipped({ kind, id }: Shipment): Promise<unknown> {
  return deleteJson(`/api/sabo/shipping/${kind}/${id}/shipped`);
}
