import { describe, expect, it } from "vitest";
import { MICHIGAN } from "../../../test/michiganTax";
import { buildTradeRequest } from "./tradeApi";
import { buildTradePreview, costLeavingCents, describeTrade, withKnownValue, type TradeInput } from "./tradeLogic";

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
const trade: TradeInput = {
  cardsOut: [ours(7, "$30"), ours(8, "$20")],
  cardsIn: [{ description: "TEST new card", price: "$65" }],
  direction: "we_pay",
  cash: "$15",
  cashMethod: "bank",
  toReseller: true,
};

describe("buildTradePreview", () => {
  it("shows the whole entry, and it balances", () => {
    const preview = buildTradePreview(trade, MICHIGAN);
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
    const preview = buildTradePreview({ ...trade, direction: "none", cash: "" }, MICHIGAN);
    expect(preview.canSave).toBe(false);
    expect(preview.problems).toContain("The new cards add up to $65.00, but our cards and the cash come to $50.00.");
  });

  // #271: our card cost $40 and counts for $100, with a collector.
  it.each([
    ["none", "", 10000, "They give you a card worth $100.00. Sales tax inside: $5.66. You make $54.34."],
    [
      "we_pay",
      "20",
      12000,
      "They give you a card worth $120.00, and you pay them $20.00. Sales tax inside: $5.66. You make $54.34.",
    ],
    [
      "they_pay",
      "20",
      8000,
      "They give you a card worth $80.00 and $20.00 in cash. Sales tax inside: $5.66. You make $54.34.",
    ],
  ] as const)("has the sales tax inside the trade value, cash: %s", (direction, cash, value, words) => {
    const card = { ...ours(7, "100").card, cost_cents: 4000 };
    const typed: TradeInput = {
      cardsOut: [{ card, credit: "100" }],
      cardsIn: [{ description: "TEST theirs", price: "" }],
      ...{ direction, cash, cashMethod: "show_cash", toReseller: false },
    };
    const known = { ...typed, cardsIn: withKnownValue(typed) };
    const preview = buildTradePreview(known, MICHIGAN);
    expect(preview.problems).toEqual([]);
    expect([preview.newCardsTotalCents, preview.taxCents, preview.profitCents]).toEqual([value, 566, 5434]);
    expect(preview.lines.reduce((sum, line) => sum + line.debitCents - line.creditCents, 0)).toBe(0);
    expect(describeTrade(known, preview)).toBe(words);
    expect(describeTrade(known, preview, true)).not.toContain("make");
  });

  it("calls it a sale when they pay as much as our cards are worth, and asks who it was with", () => {
    const { problems } = buildTradePreview({ ...trade, direction: "they_pay", cash: "50", toReseller: null }, MICHIGAN);
    expect(problems).toContain("They pay as much as our cards are worth, or more. That is a sale, not a trade.");
    expect(problems).toContain("Say who you traded with: a collector, or a store or dealer.");
  });

  it("asks for the credit of each card, and for a card", () => {
    expect(buildTradePreview({ ...trade, cardsOut: [ours(7, "")] }, MICHIGAN).problems).toContain(
      "CL-000007 needs what it counts for.",
    );
    expect(buildTradePreview({ ...trade, cardsOut: [] }, MICHIGAN).canSave).toBe(false);
  });

  it("takes one card's share of the cost out of a group", () => {
    expect(costLeavingCents(ours(7, "", 3).card)).toBe(333);
  });
});

describe("the value of what came in", () => {
  it("is filled in for one new card, and left alone once typed or with several", () => {
    const blank = { description: "TEST new card", price: "" };
    expect(withKnownValue({ ...trade, cardsIn: [blank] })[0].price).toBe("65.00");
    expect(withKnownValue({ ...trade, cardsOut: [], direction: "none", cash: "", cardsIn: [blank] })).toEqual([blank]);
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
    expect(request).toMatchObject({ cash_paid_cents: 1500, cash_received_cents: 0, cash_method: "bank" });
    expect(buildTradeRequest({ ...form, direction: "they_pay" }, true)).toMatchObject({
      cash_paid_cents: 0,
      cash_received_cents: 1500,
      to_reseller: true,
    });
    expect(request.store_id).toBeNull();
    expect([request.post_now, buildTradeRequest(form, false).post_now]).toEqual([true, false]);
  });
});
