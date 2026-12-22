import { describe, expect, it } from "vitest";
import { buildDirectSaleRequest } from "./saleApi";
import { buildSalePreview, saleTaxCents, type SaleInput } from "./saleLogic";

const sale: SaleInput = {
  buyerName: "Mike from IG",
  buyerState: "mi",
  cards: [
    { cardId: 7, serial: "CL-000412", description: "2024 Topps Chrome Skenes RC", price: "$80" },
    { cardId: 8, serial: "CL-000201", description: "2022 Topps Judge", price: "$25.50" },
  ],
  shipping: "$5",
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
    expect(saleTaxCents(10550, "OH")).toBe(0);
    expect(buildSalePreview({ ...sale, buyerState: "OH" }).invoice).toHaveLength(3);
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
