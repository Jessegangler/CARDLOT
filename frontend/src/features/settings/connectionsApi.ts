// The Connections tab (#211): GET /api/connections (backend/cardlot/routes/connections.py). Never holds a key.

import { getJson } from "../../lib/apiClient";

export interface ConnectionState {
  key: string;
  /** Its keys are on the PC, so a person can connect it now. */
  keys_on_pc: boolean;
  connected: boolean;
}

export function loadConnections(): Promise<ConnectionState[]> {
  return getJson<ConnectionState[]>("/api/connections");
}
