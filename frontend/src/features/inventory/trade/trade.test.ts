import { describe, expect, it } from "vitest";
import { buildTradeRequest } from "./tradeApi";
import { buildTradePreview, costLeavingCents, withKnownValue } from "./tradeLogic";

const ours = (id: number, credit: string, group_count = 1) => ({
  card: {
    id,
    serial: `CL-00000${id}`,
    description: `TEST card ${id}`,
    cost_cents: 1001,
    group_count,
    listed_price_cents: null,
  },
  credit,
});
const trade = {
  cardsOut: [ours(7, "$30"), ours(8, "$20")],
  cardsIn: [{ description: "TEST new card", price: "$65" }],
  cashPaid: "$15",
};

describe("buildTradePreview", () => {
  it("shows the whole entry, and it balances", () => {
    const preview = buildTradePreview(trade);
    expect(preview.canSave).toBe(true);
    expect(preview.creditTotalCents).toBe(5000);
    expect(preview.lines.map((line) => [line.account, line.debitCents - line.creditCents])).toEqual([
      ["4000 Sale of Goods", -3000],
      ["5000 Cost of Goods Sold", 1001],
      ["1290 Card Inventory", -1001],
      ["4000 Sale of Goods", -2000],
      ["5000 Cost of Goods Sold", 1001],
      ["1290 Card Inventory", -1001],
      ["1290 Card Inventory", 6500],
      ["Business bank account", -1500],
    ]);
  });

  it("blocks Save when the new cards do not match credit plus cash", () => {
    const preview = buildTradePreview({ ...trade, cashPaid: "" });
    expect(preview.canSave).toBe(false);
    expect(preview.problems).toContain("New cards add up to $65.00 but credit plus cash is $50.00.");
  });

  it("asks for the credit of each card, and for a card", () => {
    expect(buildTradePreview({ ...trade, cardsOut: [ours(7, "")] }).problems).toContain(
      "CL-000007 needs the credit given.",
    );
    expect(buildTradePreview({ ...trade, cardsOut: [] }).canSave).toBe(false);
  });

  it("takes one card's share of the cost out of a group", () => {
    expect(costLeavingCents(ours(7, "", 3).card)).toBe(333);
  });
});

describe("the value of what came in", () => {
  it("is filled in for one new card, and left alone once typed or with several", () => {
    const blank = { description: "TEST new card", price: "" };
    expect(withKnownValue({ ...trade, cardsIn: [blank] })[0].price).toBe("65.00");
    expect(withKnownValue({ ...trade, cardsOut: [], cashPaid: "", cardsIn: [blank] })).toEqual([blank]);
    expect(withKnownValue({ ...trade, cardsIn: [{ ...blank, price: "9" }] })[0].price).toBe("9");
    expect(withKnownValue({ ...trade, cardsIn: [blank, blank] })).toEqual([blank, blank]);
  });
});

describe("buildTradeRequest", () => {
  it("sends card ids and whole cents, posted only for the approver", () => {
    const form = { ...trade, entryDate: "2026-12-21", reference: "Trade at TEST Store" };
    const request = buildTradeRequest(form, true);
    expect(request.cards_out).toEqual([
      { card_id: 7, credit_cents: 3000 },
      { card_id: 8, credit_cents: 2000 },
    ]);
    expect(request.cards_in[0].price_cents).toBe(6500);
    expect(request.cash_paid_cents).toBe(1500);
    expect(request.store_id).toBeNull();
    expect([request.post_now, buildTradeRequest(form, false).post_now]).toEqual([true, false]);
  });
});
