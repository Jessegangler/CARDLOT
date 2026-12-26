import { describe, expect, it } from "vitest";
import { buildPartnerMoneyRequest } from "./partnerMoneyApi";
import { buildPartnerMoneyPreview, cardsNote, cardsValue, type PartnerMoneyInput } from "./partnerMoneyLogic";

const base: PartnerMoneyInput = {
  kind: "contribution",
  partner: "lucas",
  contributionType: "equipment",
  amount: "$120",
  note: "Amazon receipt",
  isApprover: false,
};

describe("buildPartnerMoneyPreview", () => {
  it("credits the partner's capital for a contribution", () => {
    const preview = buildPartnerMoneyPreview(base);
    expect(preview.canSave).toBe(true);
    expect(preview.lines.map((line) => line.account)).toEqual([
      "6140 Equipment and Tools",
      "3110 Capital Account - Lucas Shook",
    ]);
  });

  it("puts cash brought to a show in cash on hand, not the bank", () => {
    const preview = buildPartnerMoneyPreview({ ...base, contributionType: "cash_on_hand" });
    expect(preview.lines[0].account).toBe("1280 Cash-on-Hand");
  });

  it("needs to know how a contribution was valued", () => {
    expect(buildPartnerMoneyPreview({ ...base, note: " " }).canSave).toBe(false);
  });

  it("lets only Jesse record a draw, with the agreement note", () => {
    const draw = { ...base, kind: "draw" as const, partner: "jaren" as const, note: "All three agreed on the call" };
    expect(buildPartnerMoneyPreview(draw).problems).toContain("Only the approver can record a draw.");
    const approved = buildPartnerMoneyPreview({ ...draw, isApprover: true });
    expect(approved.canSave).toBe(true);
    expect(approved.lines[0].account).toBe("3220 Member Draws - Member 3");
  });

  it("pays a partner back out of 2220", () => {
    const preview = buildPartnerMoneyPreview({ ...base, kind: "pay_back", note: "" });
    expect(preview.canSave).toBe(true);
    expect(preview.lines[0].account).toBe("2220 Due to Member - Lucas");
  });
});

describe("a partner's own cards", () => {
  it("come into 1290 at what was paid and credit that partner's capital", () => {
    const cards = [
      { description: "TEST card", price: "$1,200" },
      { description: "TEST group", price: "30.50", count: "20" },
      { description: "TEST no price yet", price: "" },
    ];
    const amount = cardsValue(cards);
    const preview = buildPartnerMoneyPreview({ ...base, contributionType: "cards", amount, cards });
    expect(preview.amountCents).toBe(123050);
    expect(preview.lines).toEqual([
      { account: "1290 Card Inventory", debitCents: 120000, creditCents: 0 },
      { account: "1290 Card Inventory", debitCents: 3050, creditCents: 0 },
      { account: "3110 Capital Account - Lucas Shook", debitCents: 0, creditCents: 123050 },
    ]);
  });

  it("say in the entry's text that the value is what the partner paid", () => {
    expect(cardsNote(" TEST receipt ", "lucas")).toBe("What Lucas paid: TEST receipt");
  });
});

describe("buildPartnerMoneyRequest", () => {
  it("sends each kind to its endpoint with whole cents", () => {
    const contribution = buildPartnerMoneyRequest(base, "2026-12-21");
    expect(contribution.path).toBe("/api/bookkeeping/events/contribution");
    expect(contribution.body).toEqual({
      entry_date: "2026-12-21",
      partner: "lucas",
      contribution_type: "equipment",
      value_cents: 12000,
      how_valued: "Amazon receipt",
      post_now: false,
    });
    expect(buildPartnerMoneyRequest({ ...base, kind: "draw" }, "2026-12-21").body).toEqual({
      entry_date: "2026-12-21",
      partner: "lucas",
      amount_cents: 12000,
      agreement_note: "Amazon receipt",
    });
    expect(buildPartnerMoneyRequest({ ...base, kind: "pay_back" }, "2026-12-21").path).toBe(
      "/api/bookkeeping/events/pay-back",
    );
  });
});
