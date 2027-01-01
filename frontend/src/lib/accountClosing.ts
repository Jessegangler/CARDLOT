/** Closing the account of a business on a server with a front desk (backend front_desk/closing.py). On a PC there is
 * nothing to close, and the server doesn't know these. */

import { getJson, onceServerIsUp } from "./apiClient";
import { isLookingAround } from "./lookingAround";

export const CLOSING = "/api/businesses/closing";

export interface AccountClosing {
  /** When everything is deleted. Null while the account is open. */
  delete_on: string | null;
  /** When the last copy of the logins is gone. */
  backups_gone_on: string | null;
}

/** Null on a PC, and in the made-up business (#441): only a real account can be closed. */
export async function loadClosing(): Promise<AccountClosing | null> {
  if (isLookingAround()) return null;
  const health = await onceServerIsUp(() => getJson<{ sign_in_by_email?: boolean }>("/api/health"));
  return health.sign_in_by_email ? getJson<AccountClosing>(CLOSING) : null;
}

export const longDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
