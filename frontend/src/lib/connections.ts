// Where each outside connection is made today (issue 199). NotConnected names these in its notes.

import type { AppLink } from "./goTo";

/** Where each connection is made today. The keys go on the PC that runs CARDLOT first (docs/GO_LIVE.md). */
export const CONNECT = {
  ebay: {
    how: "Jesse signs in to eBay under Sabo › Sell on eBay, once CARDLOT's eBay keys are on the PC (#91)",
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
