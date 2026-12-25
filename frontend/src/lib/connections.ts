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
    how: "a YouTube API key goes on the PC that runs CARDLOT (docs/GO_LIVE.md, “Outside analytics”)",
    link: null,
  },
} satisfies Record<string, { how: string; link: AppLink | null }>;

export type Connection = keyof typeof CONNECT;

/** What each connection is for, for the Connections tab in Settings (#211). */
export const CONNECTION_NAMES: Record<Connection, { name: string; what: string }> = {
  bank: { name: "Bank feed", what: "Brings the bank's transactions in to reconcile." },
  ebay: { name: "eBay", what: "Lists cards, and later ends listings and brings orders and payouts in." },
  whatnot: { name: "Whatnot figures", what: "Viewers and impressions of our shows, on Home and Performance." },
  youtube: { name: "YouTube figures", what: "Views and subscribers, on Home and Performance." },
};

/** Where a "Not connected yet" note goes when clicked: its row on the Connections tab. */
export const CONNECTIONS_TAB: AppLink = { screen: "settings", settings: "connections" };
