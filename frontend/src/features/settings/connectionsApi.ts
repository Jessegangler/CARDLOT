// The Connections page (#211, #440): /api/connections (backend/cardlot/routes/connections.py). A key is only ever sent,
// never answered.

import { deleteJson, getJson, postJson, putJson } from "../../lib/apiClient";
import type { Connection, FileService } from "../../lib/connections";

export interface ConnectionState {
  key: Connection;
  /** "not_checked": it has its key, but CARDLOT hasn't reached it since it started. "by_file": the bank, when someone
   * brings in its files instead. */
  state: "not_connected" | "by_file" | "not_checked" | "connected" | "broken";
  /** When broken: what went wrong and what to do. */
  problem: string;
  checked_at: string | null;
  /** Its key is in the settings of the computer CARDLOT runs on, so it can't be removed here. */
  from_settings: boolean;
  /** What it is connected to, such as the channel. */
  account: string;
  /** Someone stopped before the last step: YouTube's channel, or the eBay policies every listing uses. */
  unfinished: boolean;
  /** CARDLOT's own keys at the service are there, so a person only signs in, or for YouTube only types the channel. */
  can_sign_in: boolean;
  /** Whoever runs this CARDLOT types those keys on this page. */
  takes_keys: boolean;
  /** How many transactions the bank sent by itself. */
  brought_in: number;
}

export interface FileState {
  key: FileService | "bank";
  /** The last day in the newest file, and when it came in. Null: no file yet. */
  newest: string | null;
  brought_in: string | null;
}

/** The services the server can check when asked. The bank and eBay are checked all day by themselves. */
const CHECKED_ON_REQUEST: Connection[] = ["whatnot", "youtube"];
export const canCheck = (key: Connection): boolean => CHECKED_ON_REQUEST.includes(key);

const PATH = "/api/connections";

export const loadConnections = () => getJson<ConnectionState[]>(PATH);
export const loadFiles = () => getJson<FileState[]>(`${PATH}/files`);
export const checkConnection = (key: Connection) => postJson<ConnectionState>(`${PATH}/${key}/check`, {});
const sendKey = (path: string) => (key: string) => postJson<ConnectionState>(`${PATH}/${path}`, { key });
export const saveEbayAppId = sendKey("ebay/app-id");
export const saveEbayCertId = sendKey("ebay/cert-id");
export const saveEbayRedirectName = sendKey("ebay/redirect-name");
export const savePlaidClientId = sendKey("bank/client-id");
export const savePlaidSecret = sendKey("bank/secret");
export const removeOwnKeys = (key: Connection) => deleteJson<ConnectionState>(`${PATH}/${key}/keys`);

/** What eBay asks for under "Marketplace Account Deletion" (#462). Refused until CARDLOT knows where they wait. */
export interface EbayNotices {
  address: string;
  verification_token: string;
}
export const loadEbayNotices = () => getJson<EbayNotices>(`${PATH}/ebay-notices`);
export const saveEbayNotices = (address: string, password: string) =>
  postJson<EbayNotices>(`${PATH}/ebay-notices`, { address, password });

export const saveWhatnotKey = sendKey("whatnot/key");
export const saveYouTubeKey = sendKey("youtube/key");
export const saveYouTubeChannel = (channel: string) =>
  postJson<ConnectionState>(`${PATH}/youtube/channel`, { channel });
export const disconnect = (key: Connection) => deleteJson<ConnectionState>(`${PATH}/${key}`);

/** The step each guide was left at, kept with the person's login. Never what was typed. */
const PLACES = "/api/users/me/views/connections";

export async function loadPlaces(): Promise<Record<string, number>> {
  const saved = Object.entries(await getJson<Record<string, unknown>>(PLACES));
  return Object.fromEntries(saved.filter((each): each is [string, number] => typeof each[1] === "number"));
}

export async function savePlace(guide: string, step: number): Promise<void> {
  await putJson(PLACES, { ...(await getJson<Record<string, unknown>>(PLACES)), [guide]: step });
}
