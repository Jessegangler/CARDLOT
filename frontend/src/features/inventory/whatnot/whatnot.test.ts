import { describe, expect, it } from "vitest";
import { nextStep, splitByListed, summariseShow, type PlannedCard } from "./whatnotLogic";

function card(id: number, change: Partial<PlannedCard> = {}): PlannedCard {
  return {
    cardId: id,
    serial: `CL-00000${id}`,
    description: `Card ${id}`,
    listedCents: 1000,
    timesShownBefore: 0,
    result: "sold",
    soldCents: 1500,
    bundle: null,
    ...change,
  };
}

describe("Whatnot after-show", () => {
  it("splits a 2-for-1 by listed price like the server: leftover cents to the highest listed", () => {
    expect(splitByListed(1000, [3000, 1000])).toEqual([750, 250]);
    expect(splitByListed(1001, [1, 1, 1])).toEqual([335, 333, 333]);
    expect(splitByListed(1001, [1000, 3000])).toEqual([250, 751]);
  });

  it("follows the no-bid path: back of the pile, then 2-for-1, then the bundle box", () => {
    expect(nextStep(card(1, { result: "no_bids" }))).toBe("back_of_pile");
    expect(nextStep(card(1, { result: "no_bids", timesShownBefore: 1 }))).toBe("suggest_two_for_one");
    expect(nextStep(card(1, { result: "no_bids", timesShownBefore: 2 }))).toBe("bundle_box");
  });

  it("totals sold cards, with a bundle counted once at its price", () => {
    const summary = summariseShow({
      id: 1,
      name: "Jan 14",
      date: "2027-01-14",
      cards: [
        card(1),
        card(2, { bundle: 1, soldCents: 1200, listedCents: 3000 }),
        card(3, { bundle: 1, soldCents: 0, listedCents: 1000 }),
        card(4, { result: "no_bids", soldCents: 0 }),
      ],
    });
    expect(summary.canSave).toBe(true);
    expect(summary.soldCount).toBe(3);
    expect(summary.soldTotalCents).toBe(1500 + 1200);
    expect(summary.outcomes.map((outcome) => outcome.soldCents)).toEqual([1500, 900, 300, 0]);
  });

  it("blocks Save while a card is not marked or a sold price is missing", () => {
    const show = { id: null, name: "x", date: "x" };
    expect(summariseShow({ ...show, cards: [card(1, { result: "pending" })] }).canSave).toBe(false);
    expect(summariseShow({ ...show, cards: [card(1, { soldCents: 0 })] }).canSave).toBe(false);
  });
});
