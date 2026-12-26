import { describe, expect, it } from "vitest";
import { NO_TAX } from "../../../lib/salesTax";
import { MICHIGAN } from "../../../test/michiganTax";
import { buildDirectSaleRequest } from "./saleApi";
import type { CardRow } from "../cards/cardsApi";
import { buildSalePreview, fromPileOf, invoiceText, saleProfit, sellableCards, type SaleInput } from "./saleLogic";

const sale: SaleInput = {
  buyerName: "Mike from IG",
  buyerState: "mi",
  cards: [
    { cardId: 7, serial: "CL-000412", description: "2024 Topps Chrome Skenes RC", price: "$80" },
    { cardId: 8, serial: "CL-000201", description: "2022 Topps Judge", price: "$25.50" },
  ],
  shipping: "$5",
  tax: MICHIGAN,
};

describe("direct sale", () => {
  it("taxes a Michigan buyer 6% of the card prices, never the shipping", () => {
    const preview = buildSalePreview(sale);
    expect(preview.canSave).toBe(true);
    expect(preview.taxCents).toBe(633);
    expect(preview.totalCents).toBe(10550 + 500 + 633);
    expect(preview.invoice.map((line) => line.cents)).toEqual([8000, 2550, 500, 633]);
  });

  it("charges no tax to another state", () => {
    const preview = buildSalePreview({ ...sale, buyerState: "OH", tax: NO_TAX });
    expect([preview.taxCents, preview.invoice.length]).toEqual([0, 3]);
  });

  it("can't be saved before the server said what the tax is", () => {
    expect(buildSalePreview({ ...sale, tax: null }).canSave).toBe(false);
  });

  it("blocks Save without a buyer, a two-letter state or a price", () => {
    expect(buildSalePreview({ ...sale, buyerName: "" }).canSave).toBe(false);
    expect(buildSalePreview({ ...sale, buyerState: "Michigan" }).canSave).toBe(false);
    expect(buildSalePreview({ ...sale, cards: [{ ...sale.cards[0], price: "" }] }).canSave).toBe(false);
  });

  it("sells low-value cards by count, alone or with others", () => {
    const pile = { count: "5", price: "10", description: "" };
    const preview = buildSalePreview({ ...sale, cards: [], fromPile: pile });
    expect([preview.canSave, preview.taxCents, preview.totalCents]).toEqual([true, 60, 1560]);
    expect(preview.invoice[0]).toEqual({ label: "5 × Low-value cards", cents: 1000 });
    expect(buildSalePreview({ ...sale, fromPile: { ...pile, count: "0" } }).canSave).toBe(false);
    expect(buildDirectSaleRequest({ ...sale, fromPile: pile }, "venmo", "2026-12-21").from_pile).toEqual([
      { count: 5, price_cents: 1000, description: "" },
    ]);
  });

  it("sells from a pile with a name at its asking price, until someone types another one", () => {
    const box = { id: 7, name: "TEST dollar box", asking_price_cents: 150, cards: 50, cost_cents: 2000 };
    const picked = fromPileOf({ count: "4", price: "", description: "" }, "4", box);
    expect(picked).toEqual({ count: "4", price: "6.00", description: "TEST dollar box", pileId: 7 });
    const fromPile = { ...picked, price: "5" };
    expect(buildDirectSaleRequest({ ...sale, fromPile }, "venmo", "2026-12-21").from_pile).toEqual([
      { count: 4, price_cents: 500, description: "TEST dollar box", pile_id: 7 },
    ]);
    expect(fromPileOf(picked, "4", null)).toEqual({ count: "4", price: "", description: "", pileId: null });
  });

  it("sends card ids, whole cents and the state in capitals", () => {
    const request = buildDirectSaleRequest(sale, "venmo", "2026-12-21");
    expect(request.cards).toEqual([
      { card_id: 7, price_cents: 8000 },
      { card_id: 8, price_cents: 2550 },
    ]);
    expect(request.buyer_state).toBe("MI");
    expect(request.shipping_cents).toBe(500);
    expect(request.payment_method).toBe("venmo");
    expect(request.post_now).toBe(false);
  });

  it("books a cash sale in person, posted at once when Jesse saves it", () => {
    const request = buildDirectSaleRequest(sale, "show_cash", "2026-12-21", true);
    expect(request.payment_method).toBe("show_cash");
    expect(request.reference.startsWith("Cash sale to ")).toBe(true);
    expect(request.post_now).toBe(true);
  });
});

describe("cards ticked in the inventory (#272)", () => {
  const row = (id: number, status: CardRow["status"], more: Partial<CardRow> = {}) =>
    ({
      id,
      serial: `CL-00000${id}`,
      description: `TEST card ${id}`,
      status,
      cost_cents: 1000,
      group_count: 1,
      listed_price_cents: null,
      ...more,
    }) as CardRow;

  it("starts from the asking price, keeps the cost beside it, and names the cards that can't be sold", () => {
    const picked = sellableCards([
      row(1, "listed", { listed_price_cents: 123456 }),
      row(2, "hold", { cost_cents: 3000, group_count: 3 }),
      row(3, "sold"),
      row(4, "at_grader"),
    ]);
    expect(picked.cards.map((card) => [card.serial, card.price, card.costCents])).toEqual([
      ["CL-000001", "1,234.56", 1000],
      ["CL-000002", "", 1000],
    ]);
    expect(picked.leftOut).toEqual(["CL-000003", "CL-000004"]);
  });
});

describe("our profit and the fee (#272)", () => {
  const one = (more: Partial<SaleInput["cards"][number]> = {}): SaleInput => ({
    buyerName: "TEST Buyer",
    buyerState: "OH",
    cards: [{ cardId: 1, serial: "CL-000001", description: "TEST card", price: "50", costCents: 2000, ...more }],
    shipping: "",
    tax: NO_TAX,
  });

  it("takes off the cost and the fee, says when the fee isn't known, and never guesses one", () => {
    expect(saleProfit(one(), "paypal", "2", 5000, 0)).toEqual({ profitCents: 2800, feeCents: 200, feeProblem: "" });
    expect(saleProfit(one(), "paypal", "", 5000, 0)).toMatchObject({ profitCents: 3000, feeCents: null });
    expect(saleProfit(one(), "zelle", "2", 5000, 0).profitCents).toBe(3000);
    expect(saleProfit(one(), "venmo", "60", 5000, 0).feeProblem).toMatch(/more than the buyer pays/);
  });

  it("counts only our fee on someone else's card, and what low-value cards cost", () => {
    const consignment = { direction: "in" as const, name: "TEST", fee_basis_points: 2000, fee_per_card_cents: null };
    expect(saleProfit(one({ consignment }), "zelle", "", 5000, 0).profitCents).toBe(1000);
    const pile = { ...one(), fromPile: { count: "10", price: "10", description: "" } };
    expect(saleProfit(pile, "zelle", "", 6000, 100).profitCents).toBe(3000 + 900);
  });

  it("never puts the cost or the profit on the invoice", () => {
    const text = invoiceText(one(), buildSalePreview(one()), "paypal", "TEST Cards");
    expect(text).toContain("TEST card: $50.00\nTotal: $50.00");
    expect(text).not.toMatch(/cost|profit|fee/i);
  });
});
