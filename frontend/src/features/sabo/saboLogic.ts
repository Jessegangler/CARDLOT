import { can } from "../../lib/whoIsIn";
import { NO_FILTERS } from "../inventory/cards/cardTableLogic";
import type { CardQuery } from "../inventory/cards/cardsApi";
import type { EbayStatus } from "../inventory/saboSeller/saboSellerApi";

/** Every card on Hold, the most expensive first. For someone who may not see costs, by title (#582). */
export const holdFirst = (): Omit<CardQuery, "limit"> => ({
  statuses: ["hold"],
  search: "",
  filters: NO_FILTERS,
  sort: can("see_cost") ? { key: "cost_cents", ascending: false } : { key: "description", ascending: true },
});

/** What one of Sabo's jobs can do today, for the Overview (issue 199). */
export interface Today {
  works: "yes" | "part" | "no";
  text: string;
}

export const TODAY_WORDS = { yes: "Works", part: "Partly working", no: "Not hooked up yet" };

/** Advice comes from our own sales and works without eBay (#265). Only listing with a click needs it connected. */
export function salesToday(ebay: EbayStatus | null | undefined, error: string): Today {
  if (error) return { works: "part", text: "Couldn't ask whether eBay is connected." };
  if (!ebay) return { works: "part", text: "Checking the eBay connection…" };
  if (ebay.connected)
    return { works: "yes", text: "Checks prices against our own sales, and lists on eBay with a click." };
  const waitsFor = ebay.environment ? "the approver's eBay sign-in, under Sell on eBay" : "the eBay keys (#91)";
  return {
    works: "part",
    text: `The price check works. Listing on eBay with a click waits for ${waitsFor}.`,
  };
}
