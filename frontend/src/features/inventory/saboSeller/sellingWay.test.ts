import { describe, expect, it } from "vitest";
import { differsFromUsual, listingTerms, startingWay, wayBlock } from "./sellingWay";

const fixed = startingWay(undefined);
const auction = { ...fixed, sellAs: "auction" as const };

describe("how a card sells on eBay", () => {
  it("sends nothing extra for a plain fixed price, also after looking at the auction boxes", () => {
    expect(listingTerms(fixed)).toEqual({});
    expect(listingTerms({ ...fixed, reserve: "20", buyNow: "50", lowestOffer: "5" })).toEqual({});
  });

  it("sends an auction's own boxes and the start in UTC", () => {
    const startsAt = "2027-01-03T20:00";
    expect(listingTerms({ ...auction, days: 5, reserve: "20", takesOffers: true, startsAt })).toEqual({
      sell_as: "auction",
      days: 5,
      reserve_cents: 2000,
      buy_now_cents: undefined,
      starts_at: new Date(startsAt).toISOString(),
    });
  });

  it("stops amounts eBay would refuse, and ones that aren't amounts", () => {
    expect(wayBlock({ ...auction, reserve: "9.99" }, 999)).toMatch(/reserve has to be more/);
    expect(wayBlock({ ...auction, buyNow: "12.98" }, 999)).toMatch(/30% above/);
    expect(wayBlock({ ...auction, buyNow: "12.99" }, 999)).toBe("");
    expect(wayBlock({ ...fixed, takesOffers: true, lowestOffer: "50" }, 5000)).toMatch(/less than the price/);
    expect(wayBlock({ ...auction, reserve: "abc" }, 999)).toMatch(/isn't a price/);
  });

  it("puts up as many of a group as typed, never more than there are", () => {
    const group = startingWay(undefined, 5);
    expect(listingTerms(group, 5)).toEqual({ quantity: 5 });
    expect(wayBlock({ ...group, quantity: "3" }, 500, 5)).toBe("");
    for (const quantity of ["6", "0", "", "1.5"]) {
      expect(wayBlock({ ...group, quantity }, 500, 5)).toMatch(/put up 1 to 5/);
    }
  });

  it("starts with the usual way and offers to change it only when it differs", () => {
    const usual = { sell_as: "auction" as const, takes_offers: false, days: 5 };
    expect(startingWay(usual)).toMatchObject({ sellAs: "auction", days: 5, isUsual: false });
    expect(differsFromUsual(startingWay(usual), usual)).toBe(false);
    expect(differsFromUsual(fixed, usual)).toBe(true);
  });
});
