// Where each outside connection is made today (issue 199). NotConnected names these in its notes.

import type { AppLink } from "./goTo";

/** Where each connection is made today. The keys go on the PC that runs CARDLOT first (docs/GO_LIVE.md). */
export const CONNECT = {
  bank: {
    how: "The approver connects the bank under Bookkeeping › Accounting › Bank accounts, once the bank feed's keys are on the PC (#66)",
    link: { screen: "bookkeeping", books: { tab: "bank-accounts", focus: null } },
  },
  ebay: {
    how: "The approver signs in to eBay under Sabo › Sell on eBay, once CARDLOT's eBay keys are on the PC (#91)",
    link: { screen: "sabo", tab: "sell" },
  },
  whatnot: {
    how: "a read-only Whatnot key goes on the PC that runs CARDLOT (docs/GO_LIVE.md, “Outside analytics”)",
    link: null,
  },
  youtube: {
    how: "The approver connects it under Settings › Connections, one step at a time",
    link: null,
  },
} satisfies Record<string, { how: string; link: AppLink | null }>;

export type Connection = keyof typeof CONNECT;

/** What each connection is for, on the Connections page. `to` goes after "connected to". */
export const CONNECTION_NAMES: Record<Connection, { name: string; to: string; what: string }> = {
  bank: { name: "Bank", to: "your bank", what: "Brings the bank's transactions in to reconcile. It can't move money." },
  ebay: { name: "eBay", to: "eBay", what: "Lists the cards you approve, and brings orders and payouts in." },
  whatnot: { name: "Whatnot", to: "Whatnot", what: "Viewers and impressions of your shows, on Home and Performance." },
  youtube: { name: "YouTube", to: "YouTube", what: "Your channel's views and subscribers, on Home and Performance." },
};

/** Where a "Not connected yet" note goes when clicked: its row on the Connections tab. */
export const CONNECTIONS_TAB: AppLink = { screen: "settings", settings: "connections" };
