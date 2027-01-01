/**
 * What the business uses (#492): backend/cardlot/services/features.py. A page or button of something that is off isn't
 * shown. This only hides; what a person may do is whoIsIn.ts. Set with the business's details, before any page opens.
 */

export type Feature =
  | "ebay"
  | "whatnot"
  | "in_person"
  | "youtube"
  | "bank"
  | "paypal"
  | "venmo"
  | "direct"
  | "trades"
  | "todos"
  | "grading"
  | "consignment"
  | "low_value"
  | "mileage"
  | "workers";

/** Everything is on until the business turns it off. The server also lists what starts off, such as workers. */
let off: ReadonlySet<string> = new Set();

export function setFeaturesOff(features: readonly string[] | undefined): void {
  off = new Set(features);
}

export const uses = (feature: Feature): boolean => !off.has(feature);

/** Channels and outside services that have a switch of their own. The others are always used. */
const SWITCHED = ["ebay", "whatnot", "in_person", "youtube", "direct", "bank", "paypal", "venmo"] satisfies Feature[];

/** Whether a channel or an outside service, by its key on the server, is one the business uses. */
export const usesChannel = (key: string): boolean => !(SWITCHED as string[]).includes(key) || !off.has(key);

/** What Sabo watches, the notices under the bell, and the steps of an achievement, by their key on the server
 * (services/sabo_watches.py, notifications.py and achievements.py), when they are about one of these. */
const ABOUT: Record<string, Feature | "drive"> = {
  listed_too_low: "ebay",
  listed_too_high: "ebay",
  still_live_on_ebay: "ebay",
  ebay_stopped: "ebay",
  shows_without_results: "whatnot",
  shows_coming_up: "whatnot",
  whatnot_awaiting_payout: "whatnot",
  grading_due_soon: "grading",
  grading_late: "grading",
  consignments_late: "consignment",
  low_value_count: "low_value",
  show_entries: "in_person",
  show_money: "in_person",
  show_drive: "drive",
  ebay_listing_not_ended: "ebay",
  ebay_auction_unsold: "ebay",
  ebay_sold: "ebay",
  ebay_sold_twice: "ebay",
  ebay_payout: "ebay",
  ebay_not_received: "ebay",
  ebay_account_closed: "ebay",
  sticky_note: "todos",
  todo_overdue: "todos",
  "card.list_ebay": "ebay",
  "whatnot.results_saved": "whatnot",
  "card_show.close": "in_person",
};

/** Whether a list offers one of those. News about something still open comes all the same. */
export const usesFor = (key: string): boolean => {
  const about = ABOUT[key];
  // The drive to a card show is about both.
  return about === "drive" ? uses("in_person") && uses("mileage") : !about || uses(about);
};
