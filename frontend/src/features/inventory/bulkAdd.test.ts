import { describe, expect, it } from "vitest";
import { BLANK_ROW, batchRequest, checkBatch, emptyBatch, type Batch } from "./bulkAddLogic";

const batch: Batch = {
  ...emptyBatch(),
  date: "2026-12-14",
  from: " TEST show ",
  paid: "$28.00",
  rows: [
    { ...BLANK_ROW, id: "1", title: "2025 TEST Chrome #88", price: "$6.00", sport: "Hockey", assignedTo: "eBay" },
    { ...BLANK_ROW, id: "2", player: "Sam Testman", price: "22" },
  ],
};

describe("bulk add", () => {
  it("starts with no cards in it", () => {
    expect(emptyBatch().rows).toEqual([]);
  });

  it("sends one purchase, with every card in one lot named after the vendor", () => {
    expect(checkBatch(batch).problem).toBeNull();
    expect(batchRequest(batch, false)).toMatchObject({
      entry_date: "2026-12-14",
      reference: "Purchase from TEST show",
      lot: "TEST show",
      post_now: false,
      cards_total_cents: 2800,
      cards: [
        { description: "2025 TEST Chrome #88", price_cents: 600, group_count: 1, sport: "Hockey", assigned_to: "eBay" },
        { description: "Sam Testman", price_cents: 2200, group_count: 1, sport: "", assigned_to: "" },
      ],
    });
  });

  it("puts a single card in no lot, but still says who it came from", () => {
    const single = batchRequest({ ...batch, rows: [batch.rows[0]], paid: "6" }, false);
    expect([single.lot, single.reference]).toEqual(["", "Purchase from TEST show"]);
  });

  it("says what is in the way of saving", () => {
    const problem = (changes: Partial<Batch>) => checkBatch({ ...batch, ...changes }).problem;
    expect(problem({ rows: [] })).toMatch(/at least one card/);
    expect(problem({ rows: [...batch.rows, { ...BLANK_ROW, id: "3" }] })).toMatch(/red rows/);
    expect(problem({ from: "" })).toMatch(/Add the vendor/);
    expect(problem({ paid: "$30.00" })).toMatch(/\$28\.00\) must add up to the total paid \(\$30\.00/);
    expect(problem({ method: "partner_personal" })).toMatch(/pay back or add to capital/);
  });
});
