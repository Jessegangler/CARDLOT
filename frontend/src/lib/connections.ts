// The outside services CARDLOT connects to, and the page where a person connects them (#440).

import type { AppLink } from "./goTo";

export type Connection = "bank" | "ebay" | "whatnot" | "youtube";

/** What each connection is for, on the Connections page. `to` goes after "connected to". */
export const CONNECTION_NAMES: Record<Connection, { name: string; to: string; what: string }> = {
  bank: { name: "Bank", to: "your bank", what: "Brings the bank's transactions in to reconcile. It can't move money." },
  ebay: { name: "eBay", to: "eBay", what: "Lists the cards you approve, and brings orders and payouts in." },
  whatnot: { name: "Whatnot", to: "Whatnot", what: "Viewers and impressions of your shows, on Home and Performance." },
  youtube: { name: "YouTube", to: "YouTube", what: "Your channel's views and subscribers, on Home and Performance." },
};

/** The Connections page. */
export const CONNECTIONS_TAB: AppLink = { screen: "settings", settings: "connections" };

/** The guide of one service on that page. Closing it goes back to where the person was. */
export const guideOf = (connect: Connection): AppLink => ({ ...CONNECTIONS_TAB, connect });

/** What comes in as a file, so there is nothing to connect (#139, #145). Each has a card on the same page. */
export type FileService = "paypal" | "venmo" | "whatnot";

export const FILE_NAMES: Record<FileService, { name: string; file: string; what: string }> = {
  paypal: { name: "PayPal", file: "PayPal file", what: "Payments and PayPal's fees, ready to reconcile." },
  venmo: { name: "Venmo", file: "Venmo file", what: "Payments and Venmo's fees, ready to reconcile." },
  whatnot: {
    name: "Whatnot payouts",
    file: "Whatnot payout file",
    what: "What each payout paid, card by card, with Whatnot's fees.",
  },
};

/** The card of one of those, opened at where to get the file and where to drop it. */
export const fileGuideOf = (service: FileService): AppLink => ({ ...CONNECTIONS_TAB, connect: `${service}_file` });
