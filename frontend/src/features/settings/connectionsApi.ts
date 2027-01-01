// The Connections page (#211, #440): /api/connections (backend/cardlot/routes/connections.py). A key is only ever sent,
// never answered.

import { deleteJson, getJson, postJson, putJson } from "../../lib/apiClient";
import type { Connection } from "../../lib/connections";

export interface ConnectionState {
  key: Connection;
  /** "not_checked": it has its key, but CARDLOT hasn't reached it since it started. */
  state: "not_connected" | "not_checked" | "connected" | "broken";
  /** When broken: what went wrong and what to do. */
  problem: string;
  checked_at: string | null;
  /** Its key is in the settings of the computer CARDLOT runs on, so it can't be removed here. */
  from_settings: boolean;
  /** What it is connected to, such as the channel. */
  account: string;
  /** A key is saved, but someone stopped before the channel. */
  unfinished: boolean;
}

/** The services the server can check when asked. The bank and eBay are checked all day by themselves. */
const CHECKED_ON_REQUEST: Connection[] = ["whatnot", "youtube"];
export const canCheck = (key: Connection): boolean => CHECKED_ON_REQUEST.includes(key);

const PATH = "/api/connections";

export const loadConnections = () => getJson<ConnectionState[]>(PATH);
export const checkConnection = (key: Connection) => postJson<ConnectionState>(`${PATH}/${key}/check`, {});
export const saveWhatnotKey = (key: string) => postJson<ConnectionState>(`${PATH}/whatnot/key`, { key });
export const saveYouTubeKey = (key: string) => postJson<ConnectionState>(`${PATH}/youtube/key`, { key });
export const saveYouTubeChannel = (channel: string) =>
  postJson<ConnectionState>(`${PATH}/youtube/channel`, { channel });
export const disconnect = (key: Connection) => deleteJson<ConnectionState>(`${PATH}/${key}`);

/** The step each guide was left at, kept with the person's login. Never what was typed. */
const PLACES = "/api/users/me/views/connections";

export async function loadPlace(guide: string): Promise<number> {
  const step = (await getJson<Record<string, unknown>>(PLACES))[guide];
  return typeof step === "number" && step > 0 ? step : 0;
}

export async function savePlace(guide: string, step: number): Promise<void> {
  await putJson(PLACES, { ...(await getJson<Record<string, unknown>>(PLACES)), [guide]: step });
}
