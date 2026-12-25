import { describe, expect, it } from "vitest";
import {
  ACCOUNT_CARD_INVENTORY,
  ACCOUNT_SALES_TAX_PAID,
  ACCOUNT_SHIPPING,
  buildPurchasePreview,
  parseDollarsToCents,
  type PurchaseInput,
} from "./purchaseLogic";

const validPurchase: PurchaseInput = {
  cards: [
    { description: "2025 Topps Chrome - Jackson Holliday #88", price: "$6.00" },
    { description: "2024 Prizm - Caitlin Clark #22 Silver", price: "$22.00" },
  ],
  receiptCardTotal: "$28.00",
  shippingPaid: "$3.50",
  salesTaxPaid: "$1.68",
  payment: "bank",
  partner: "lucas",
  personalChoice: null,
  vendorAcceptsResaleCertificate: false,
};

describe("parseDollarsToCents", () => {
  it("reads dollars with or without a sign and commas", () => {
    expect(parseDollarsToCents("$1,250.5")).toBe(125050);
    expect(parseDollarsToCents("6")).toBe(600);
  });
  it("treats empty text as zero and bad text as null", () => {
    expect(parseDollarsToCents("")).toBe(0);
    expect(parseDollarsToCents("six")).toBeNull();
    expect(parseDollarsToCents("1.234")).toBeNull();
  });
});

describe("buildPurchasePreview", () => {
  it("balances: one inventory line per card, shipping, tax, and one credit for the payment", () => {
    const preview = buildPurchasePreview(validPurchase);
    expect(preview.canSave).toBe(true);
    const debits = preview.lines.reduce((sum, line) => sum + line.debitCents, 0);
    const credits = preview.lines.reduce((sum, line) => sum + line.creditCents, 0);
    expect(debits).toBe(credits);
    expect(credits).toBe(3318);
    expect(preview.lines.filter((line) => line.account === ACCOUNT_CARD_INVENTORY)).toHaveLength(2);
    expect(preview.lines.some((line) => line.account === ACCOUNT_SHIPPING && line.debitCents === 350)).toBe(true);
    expect(preview.lines.some((line) => line.account === ACCOUNT_SALES_TAX_PAID && line.debitCents === 168)).toBe(true);
  });

  it("blocks Save when card prices do not add up to the receipt", () => {
    const preview = buildPurchasePreview({ ...validPurchase, receiptCardTotal: "$30.00" });
    expect(preview.canSave).toBe(false);
    expect(preview.problems[0]).toContain("$28.00");
  });

  it("blocks Save for a card with no name or no price", () => {
    const preview = buildPurchasePreview({
      ...validPurchase,
      cards: [{ description: "", price: "" }],
      receiptCardTotal: "$0",
    });
    expect(preview.canSave).toBe(false);
    expect(preview.problems).toHaveLength(2);
  });

  it("warns, without blocking, when tax is paid to a vendor who accepts the resale certificate", () => {
    const preview = buildPurchasePreview({ ...validPurchase, vendorAcceptsResaleCertificate: true });
    expect(preview.canSave).toBe(true);
    expect(preview.warnings).toHaveLength(1);
  });

  it("flags a purchase a partner paid for personally and credits 2220", () => {
    const preview = buildPurchasePreview({ ...validPurchase, payment: "partner_personal", personalChoice: "pay_back" });
    expect(preview.canSave).toBe(true);
    expect(preview.warnings.some((warning) => warning.includes("approver"))).toBe(true);
    expect(preview.lines[preview.lines.length - 1].account).toBe("2220 Due to Member");
  });

  it("credits the partner's capital account when Jesse adds a personal payment to capital", () => {
    const preview = buildPurchasePreview({
      ...validPurchase,
      payment: "partner_personal",
      partner: "lucas",
      personalChoice: "add_to_capital",
    });
    expect(preview.lines[preview.lines.length - 1].account).toBe("3110 Capital Account - Lucas Shook");
  });

  it("books a bulk-lot group as one line with its count and cost per card", () => {
    const preview = buildPurchasePreview({
      ...validPurchase,
      cards: [
        { description: "2024 Bowman Chrome Skenes", price: "$40.00" },
        { description: "Base commons", price: "$10.00", count: "40" },
      ],
      receiptCardTotal: "$50.00",
    });
    expect(preview.canSave).toBe(true);
    expect(preview.lines[1].memo).toBe("Base commons (group of 40, $0.25 each)");
    expect(preview.lines[1].debitCents).toBe(1000);
  });

  it("blocks Save for a group count that is not a whole number", () => {
    const preview = buildPurchasePreview({
      ...validPurchase,
      cards: [{ description: "Base commons", price: "$20.00", count: "2.5" }],
      receiptCardTotal: "$20.00",
    });
    expect(preview.canSave).toBe(false);
  });

  it("blocks Save when a partner paid personally and pay back or capital is not picked", () => {
    const preview = buildPurchasePreview({ ...validPurchase, payment: "partner_personal", personalChoice: null });
    expect(preview.canSave).toBe(false);
  });
});
