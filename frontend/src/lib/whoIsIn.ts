/**
 * What the signed-in person may do, so a button or page they may not use isn't shown (#437). The server asks again on
 * every call; this only decides what to show. Set at sign-in (app/appLogic.js), before any page opens.
 */

import { uses } from "./features";

/** The permissions in backend/cardlot/permissions.py that a screen asks about. */
export type Permission =
  | "see_team"
  | "team"
  | "see_cards"
  | "see_cost"
  | "edit_cards"
  | "sell"
  | "sell_below_lowest"
  | "refund"
  | "list_on_ebay"
  | "bulk_change"
  | "import_cards"
  | "buy"
  | "goals"
  | "see_books"
  | "see_owners"
  | "keep_books"
  | "set_up_books"
  | "post"
  | "see_mileage"
  | "log_own"
  | "export"
  | "tax_documents"
  | "documents"
  | "connect"
  | "people"
  | "business"
  | "update"
  | "account";

/** Null until the server has said. Everything shows then, and the server refuses what isn't allowed. */
let allowed: ReadonlySet<string> | null = null;

export function setPermissions(permissions: readonly string[] | undefined): void {
  allowed = permissions ? new Set(permissions) : null;
}

/** Whose CARDLOT they look at, while they see it as someone else (backend/cardlot/services/see_as.py). Else "". What
 * goes by whose login it is isn't asked for then: the server refuses it (deps.GOES_BY_LOGIN). */
let seeingAs = "";

export function setSeeingAs(name: string): void {
  seeingAs = name;
}

export const whoIsSeen = (): string => seeingAs;

export const can = (permission: Permission): boolean => allowed === null || allowed.has(permission);

/** Selling on eBay with Sabo's help. Sabo's price check still says what a card cost, so it takes that too (#582). */
export const canSellOnEbay = (): boolean => uses("ebay") && can("list_on_ebay") && can("see_cost");

/** What someone may do after a yes from who may (#583), and the permission to ask for it. As ASKS_FOR in
 * backend/cardlot/permissions.py. */
export const ASKS_FOR: Readonly<Record<string, string>> = { sell_below_lowest: "ask_below_lowest" };

/** Whether they may give a role with these permissions: never one that may do more than they may. Asking is less. */
export const hasAll = (permissions: readonly string[]): boolean => {
  if (allowed === null) return true;
  const mine = new Set([...allowed, ...[...allowed].map((each) => ASKS_FOR[each])]);
  return permissions.every((each) => mine.has(each));
};
