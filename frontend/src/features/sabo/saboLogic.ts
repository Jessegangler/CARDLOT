import { NO_FILTERS } from "../inventory/cards/cardTableLogic";
import type { CardQuery } from "../inventory/cards/cardsApi";
import type { EbayStatus } from "../inventory/saboSeller/saboSellerApi";

/** Every card on Hold, the most expensive first. */
export const HOLD_BY_COST: Omit<CardQuery, "limit"> = {
  statuses: ["hold"],
  search: "",
  filters: NO_FILTERS,
  sort: { key: "cost_cents", ascending: false },
};

/** What one of Sabo's jobs can do today, for the Overview (issue 199). */
export interface Today {
  works: "yes" | "part" | "no";
  text: string;
}

export const TODAY_WORDS = { yes: "Works", part: "Partly working", no: "Not hooked up yet" };

/** Sales checks prices on eBay only once eBay is connected; until then it works with prices typed in by hand. */
export function salesToday(ebay: EbayStatus | null | undefined, error: string): Today {
  if (error) return { works: "part", text: "Couldn't ask whether eBay is connected." };
  if (!ebay) return { works: "part", text: "Checking the eBay connection…" };
  if (ebay.connected) return { works: "yes", text: "Checks prices on eBay, and lists with a click." };
  const waitsFor = ebay.environment ? "Jesse's eBay sign-in, under Sell on eBay" : "the eBay keys (#91)";
  return {
    works: "part",
    text: `Works with sold prices typed in by hand. Checking eBay by itself waits for ${waitsFor}.`,
  };
}
