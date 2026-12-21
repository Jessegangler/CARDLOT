import { describe, expect, it } from "vitest";
import { buildPurchaseRequest } from "./purchaseApi";

const form = {
  entryDate: "2026-12-21",
  reference: " Purchase from Jake ",
  cards: [
    { description: " 2023 Prizm Wembanyama ", price: "$12.50" },
    { description: "2022 Topps Judge", price: "7.50" },
  ],
  receiptCardTotal: "$20.00",
  shippingPaid: "$3.00",
  salesTaxPaid: "",
  payment: "bank" as const,
  partner: "lucas" as const,
  personalChoice: null,
  vendorAcceptsResaleCertificate: false,
};

describe("buildPurchaseRequest", () => {
  it("sends whole cents and the field names the backend expects", () => {
    const request = buildPurchaseRequest(form);
    expect(request.cards).toEqual([
      { description: "2023 Prizm Wembanyama", price_cents: 1250, group_count: 1, sport: "", assigned_to: "" },
      { description: "2022 Topps Judge", price_cents: 750, group_count: 1, sport: "", assigned_to: "" },
    ]);
    expect(request.cards_total_cents).toBe(2000);
    expect(request.shipping_cents).toBe(300);
    expect(request.sales_tax_cents).toBe(0);
    expect(request.entry_date).toBe("2026-12-21");
    expect(request.reference).toBe("Purchase from Jake");
    expect(request.vendor_id).toBeNull();
    expect(request.post_now).toBe(false);
  });

  it("sends no partner unless a partner paid personally", () => {
    expect(buildPurchaseRequest(form).payment).toEqual({ method: "bank", partner: null, personal_choice: null });
    const partnerPaid = buildPurchaseRequest({ ...form, payment: "partner_personal", personalChoice: "pay_back" });
    expect(partnerPaid.payment).toEqual({ method: "partner_personal", partner: "lucas", personal_choice: "pay_back" });
  });

  it("sends a bulk-lot group's count as group_count", () => {
    const request = buildPurchaseRequest({
      ...form,
      cards: [{ description: "Base commons", price: "$20.00", count: "40" }],
    });
    expect(request.cards[0]).toEqual({
      description: "Base commons",
      price_cents: 2000,
      group_count: 40,
      sport: "",
      assigned_to: "",
    });
  });
});
