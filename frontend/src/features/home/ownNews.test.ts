import { describe, expect, it } from "vitest";
import type { InventorySummary } from "../inventory/dashboard/summaryApi";
import type { Lot } from "../performance/performanceApi";
import { ownHighlights, saboTips } from "./ownNews";

const TODAY = "2026-12-21";
const inventory = (listed: number, slow = 0) =>
  ({ cards_listed: listed, listed_value_cents: 5000, attention: { listed_too_long: slow } }) as InventorySummary;
const lot = (name: string, received: number, paidBackOn: string | null = null) =>
  ({ lot: name, cost_cents: 10000, received_cents: received, paid_back_on: paidBackOn }) as Lot;
const EMPTY = { goalCents: null, soldCents: 0, lots: [], inventory: inventory(0) };

describe("Home's own news", () => {
  it("says nothing about an empty CARDLOT", () => {
    expect(ownHighlights(EMPTY, TODAY)).toEqual([]);
    expect(saboTips(EMPTY)).toEqual([]);
  });

  it("reports the goal once it is hit, lots paid back lately, and the listings", () => {
    const lots = [lot("TEST old", 12000, "2026-10-01"), lot("TEST new", 12000, "2026-12-14"), lot("TEST open", 100)];
    const figures = { goalCents: 100000, soldCents: 124000, lots, inventory: inventory(2) };
    expect(ownHighlights(figures, TODAY).map(({ text, date }) => [text, date])).toEqual([
      ["This month's sales goal is hit: $1,240 of $1,000.", "Dec 21"],
      ["TEST new is paid back. The rest is profit.", "Dec 14"],
      ["2 cards are listed, asking $50 in all.", "Right now"],
    ]);
    expect(ownHighlights({ ...figures, soldCents: 99999 }, TODAY)).toHaveLength(2);
  });

  it("says when the next graded cards are due, and when they are late", () => {
    const due = (expected_return: string) => {
      const next_grading_return = { grader: "PSA", expected_return, cards: 3 };
      const [news] = ownHighlights({ ...EMPTY, inventory: { ...inventory(0), next_grading_return } }, TODAY);
      return [news.text, news.date, news.down];
    };
    expect(due("2027-01-15")).toEqual(["3 cards due back from PSA.", "Jan 15", false]);
    expect(due("2026-12-20")).toEqual(["3 cards should have been back from PSA by now.", "Dec 20", true]);
  });

  it("names the next Whatnot show, or the one still waiting for its results", () => {
    const on = (show_date: string) => {
      const next_show = { id: 1, name: "TEST show", show_date, cards: 30 };
      return ownHighlights({ ...EMPTY, inventory: { ...inventory(0), next_show } }, TODAY)[0].text;
    };
    expect(on(TODAY)).toBe("Next on Whatnot: TEST show, with 30 cards.");
    expect(on("2026-12-20")).toBe("The results of TEST show on Whatnot aren't saved yet.");
  });

  it("gives tips on the lot closest to paid back and on slow listings", () => {
    const lots = [lot("TEST far", 1000), lot("TEST close", 6000), lot("TEST done", 12000, "2026-12-14")];
    expect(saboTips({ lots, inventory: inventory(3, 1) }).map((tip) => tip.text)).toEqual([
      "TEST close is 60% paid back. $40 more and it's all profit.",
      "1 listing has sat 30 days or more. A lower price might get it moving.",
    ]);
  });
});
