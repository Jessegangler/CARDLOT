import { describe, expect, it } from "vitest";
import { formatCents } from "../purchase/purchaseLogic";
import { buildTransferRequest, findCashAccounts } from "./showCashApi";
import { closeShow, describeDifference, transferAmountProblem } from "./showCashLogic";

describe("closeShow", () => {
  it("expects cash taken out minus cash spent, and reports over or short", () => {
    const result = closeShow({ takenOut: "$500", spent: "$320.50", counted: "$175.50" });
    expect(result.expectedLeftCents).toBe(17950);
    expect(result.differenceCents).toBe(-400);
    expect(describeDifference(result.differenceCents, formatCents)).toBe(
      "$4.00 short. Saving the count flags it for the approver.",
    );
  });

  it("flags spending more than was taken out", () => {
    expect(closeShow({ takenOut: "100", spent: "150", counted: "0" }).problems).toHaveLength(1);
  });
});

describe("transferAmountProblem", () => {
  it("blocks empty, zero and bad amounts", () => {
    expect(transferAmountProblem("")).toBe("Enter an amount above zero.");
    expect(transferAmountProblem("abc")).toBe("The amount is not a dollar amount.");
    expect(transferAmountProblem("$200")).toBeNull();
  });
});

describe("transfers", () => {
  const accounts = findCashAccounts([
    { id: 4, code: null, name: "JLJCARDLOT LLC", is_bank: true, active: true, business_bank: true },
    { id: 9, code: "1280", name: "Cash-on-Hand", is_bank: true, active: true },
  ]);

  it("says where to set the chart up when the books have no accounts yet", () => {
    expect(() => findCashAccounts([])).toThrow("Your chart of accounts isn't set up yet.");
  });

  it("takes cash out from the bank into cash on hand", () => {
    expect(buildTransferRequest("take_out", accounts, "2026-12-22", "$500")).toEqual({
      entry_date: "2026-12-22",
      from_account_id: 4,
      to_account_id: 9,
      amount_cents: 50000,
      post_now: false,
    });
  });

  it("deposits cash on hand back into the bank", () => {
    const request = buildTransferRequest("deposit", accounts, "2026-12-23", "175.50");
    expect([request.from_account_id, request.to_account_id, request.amount_cents]).toEqual([9, 4, 17550]);
  });
});
