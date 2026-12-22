import { describe, expect, it } from "vitest";
import { buildGradingRequest } from "./gradingApi";
import { buildGradingPreview, dueNote, graderIn, splitEven, type GradingInput } from "./gradingLogic";

const input: GradingInput = {
  cards: [
    { cardId: 7, serial: "CL-000412", description: "Skenes RC" },
    { cardId: 8, serial: "CL-000201", description: "Judge" },
    { cardId: 9, serial: "CL-000300", description: "Wemby" },
  ],
  feePerCard: "$21.99",
  shippingAndInsurance: "$20.00",
  payment: "bank",
  partner: "lucas",
  personalChoice: null,
};

describe("grading", () => {
  it("splits shipping evenly, leftover cents to the first card, like the server", () => {
    expect(splitEven(2000, 3)).toEqual([668, 666, 666]);
  });

  it("adds the fee plus a share of shipping to each card's cost", () => {
    const preview = buildGradingPreview(input);
    expect(preview.canSave).toBe(true);
    expect(preview.addedCents).toEqual([2867, 2865, 2865]);
    expect(preview.totalCents).toBe(3 * 2199 + 2000);
    expect(preview.paidFrom).toBe("Business bank account");
  });

  it("blocks Save with no cards or no fee", () => {
    expect(buildGradingPreview({ ...input, cards: [] }).canSave).toBe(false);
    expect(buildGradingPreview({ ...input, feePerCard: "" }).canSave).toBe(false);
  });

  it("sends card ids and whole cents", () => {
    const request = buildGradingRequest(input, "2026-12-21", "PSA", "");
    expect(request.card_ids).toEqual([7, 8, 9]);
    expect(request.fee_per_card_cents).toBe(2199);
    expect(request.shipping_and_insurance_cents).toBe(2000);
    expect(request.reference).toBe("Grading: PSA");
    expect([request.grader, request.expected_return]).toEqual(["PSA", null]);
    expect(request.payment).toEqual({ method: "bank", partner: null, personal_choice: null });
  });

  it("says when cards are due, and how late they are", () => {
    const today = "2026-12-22";
    expect(dueNote("2026-12-21", today)).toEqual({ text: "1 day late", look: "late" });
    expect(dueNote("2026-12-22", today)).toEqual({ text: "Due today", look: "soon" });
    expect(dueNote("2026-12-29", today)).toEqual({ text: "Due in 7 days", look: "soon" });
    expect(dueNote("2027-01-15", today)).toEqual({ text: "Due in 24 days", look: "later" });
    expect(dueNote(null, today).look).toBe("none");
  });

  it("reads the grader out of an old entry", () => {
    expect([graderIn("Grading: SGC"), graderIn("TEST other words")]).toEqual(["SGC", "PSA"]);
  });
});
