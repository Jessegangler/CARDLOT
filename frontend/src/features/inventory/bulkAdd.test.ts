import { describe, expect, it } from "vitest";
import { changeTitle, newEntry, type CardEntry } from "./addCards/cardEntryLogic";
import { batchRequest, checkBatch, emptyBatch, lotName, shareWithRows, type Batch } from "./bulkAddLogic";

function entry(title: string, price: string, more: Partial<CardEntry> = {}): CardEntry {
  return { ...changeTitle(newEntry(), title), price, sport: "Hockey", ...more };
}

const batch: Batch = {
  ...emptyBatch(),
  date: "2026-12-14",
  from: " TEST show ",
  paid: "$28.00",
  rows: [
    entry("2025 Topps Chrome - Sam Testman #88", "$6.00", { assignedTo: "eBay" }),
    entry("2024 Topps base", "22", { count: "40" }),
  ],
};

describe("bulk add", () => {
  it("starts with no cards in it", () => {
    expect(emptyBatch().rows).toEqual([]);
  });

  it("sends one purchase, with every card in one lot named like the sheet's", () => {
    expect(lotName(batch)).toBe("TEST show, Dec 14");
    expect(checkBatch(batch).problem).toBeNull();
    expect(batchRequest(batch, false)).toMatchObject({
      entry_date: "2026-12-14",
      reference: "Purchase from TEST show",
      lot: "TEST show, Dec 14",
      post_now: false,
      cards_total_cents: 2800,
      cards: [
        { description: "2025 Topps Chrome - Sam Testman #88", price_cents: 600, group_count: 1, assigned_to: "eBay" },
        { description: "2024 Topps base", price_cents: 2200, group_count: 40, sport: "Hockey", assigned_to: "" },
      ],
    });
  });

  it("says what is in the way of saving", () => {
    const problem = (changes: Partial<Batch>) => checkBatch({ ...batch, ...changes }).problem;
    expect(problem({ rows: [] })).toMatch(/at least one card/);
    expect(problem({ rows: [...batch.rows, newEntry()] })).toMatch(/marked red/);
    expect(problem({ rows: [{ ...batch.rows[0], scan: "reading" }] })).toMatch(/Still reading/);
    expect(problem({ shipping: "lots" })).toMatch(/Shipping paid/);
    expect(problem({ from: "" })).toMatch(/where it was bought/);
    expect(problem({ paid: "$30.00" })).toMatch(/\$28\.00\) must add up to the total paid \(\$30\.00/);
    expect(problem({ method: "partner_personal" })).toMatch(/pay back or add to capital/);
  });

  it("books shipping and sales tax next to the cards", () => {
    const shipped = { ...batch, shipping: "4.50", salesTax: "1.68", channel: "ebay" as const };
    expect(checkBatch(shipped)).toMatchObject({ problem: null, paidCents: 2800, totalCents: 3418 });
    expect(batchRequest(shipped, false)).toMatchObject({
      cards_total_cents: 2800,
      shipping_cents: 450,
      sales_tax_cents: 168,
      channel: "ebay",
    });
  });

  it("puts a shared answer on the cards without one of their own", () => {
    const shared = shareWithRows(shareWithRows(batch, "assignedTo", "Whatnot"), "assignedTo", "Card show inventory");
    expect(shared.rows.map((row) => row.assignedTo)).toEqual(["eBay", "Card show inventory"]);
  });
});
