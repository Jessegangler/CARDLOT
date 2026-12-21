import { describe, expect, it } from "vitest";
import { buildTradeRequest } from "./tradeApi";
import { buildTradePreview } from "./tradeLogic";

const trade = {
  cardsOut: [
    { serial: "cl-000412", credit: "$30" },
    { serial: "CL-000201", credit: "$20" },
  ],
  cardsIn: [{ description: "2025 Bowman Chrome Konnor Griffin auto", price: "$65" }],
  cashPaid: "$15",
};

describe("buildTradePreview", () => {
  it("balances when new cards equal credit plus cash", () => {
    const preview = buildTradePreview(trade);
    expect(preview.canSave).toBe(true);
    expect(preview.creditTotalCents).toBe(5000);
    expect(preview.lines.map((line) => line.account)).toEqual([
      "4000 Sale of Goods",
      "4000 Sale of Goods",
      "1290 Card Inventory",
      "Business bank account",
    ]);
  });

  it("blocks Save when the new cards do not match credit plus cash", () => {
    const preview = buildTradePreview({ ...trade, cashPaid: "" });
    expect(preview.canSave).toBe(false);
    expect(preview.problems).toContain("New cards add up to $65.00 but credit plus cash is $50.00.");
  });

  it("blocks a bad or repeated serial number", () => {
    const twice = [trade.cardsOut[0], { serial: "CL-000412", credit: "$35" }];
    const repeated = buildTradePreview({ ...trade, cardsOut: twice });
    expect(repeated.problems).toContain("CL-000412 is listed twice.");
    const bad = buildTradePreview({ ...trade, cardsOut: [{ serial: "412", credit: "$50" }] });
    expect(bad.canSave).toBe(false);
  });
});

describe("buildTradeRequest", () => {
  it("sends card ids, whole cents and no store id", () => {
    const ids = new Map([
      ["CL-000412", 7],
      ["CL-000201", 8],
    ]);
    const request = buildTradeRequest({ ...trade, entryDate: "2026-12-21", reference: "Trade at Pastime" }, ids);
    expect(request.cards_out).toEqual([
      { card_id: 7, credit_cents: 3000 },
      { card_id: 8, credit_cents: 2000 },
    ]);
    expect(request.cards_in[0].price_cents).toBe(6500);
    expect(request.cash_paid_cents).toBe(1500);
    expect(request.store_id).toBeNull();
  });
});
