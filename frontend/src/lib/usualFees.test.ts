import { afterEach, expect, it } from "vitest";
import { feeText, keepsFee, readSaleFee } from "../features/inventory/sale/saleLogic";
import { checkSale, emptyDraft, toSend, type Draft } from "../features/inventory/showMode/saleLogic";
import { NO_TAX } from "./salesTax";
import { setUsualFees, usualFeeCents } from "./usualFees";

const READER = "account:12" as const;

afterEach(() => setUsualFees(undefined));

it("works out a percentage and a fixed amount to the cent, half a cent up", () => {
  setUsualFees({ [READER]: { percent: "2.6", fixed_cents: 10 }, paypal: { percent: "2.29", fixed_cents: 9 } });
  expect(usualFeeCents(READER, 10_000)).toBe(270);
  expect(usualFeeCents("paypal", 5_000)).toBe(124); // 114.5 and 9
  expect(usualFeeCents(READER, 5)).toBe(5); // never more than the buyer pays
  expect(usualFeeCents(READER, 0)).toBe(0);
  expect(usualFeeCents("venmo", 5_000)).toBeNull();
});

it("fills in the usual fee until someone types another, and asks for one that can't come later", () => {
  setUsualFees({ [READER]: { percent: "3", fixed_cents: 30 } });
  expect(feeText(READER, null, 10_000)).toBe("3.30");
  expect(feeText(READER, "2", 10_000)).toBe("2");
  expect(readSaleFee(READER, "", 10_000).problem).toMatch(/Type the fee/);
  expect(readSaleFee("paypal", "", 10_000)).toEqual({ cents: null, problem: "" });
  expect(keepsFee("account:13")).toBe(false);
});

it("sends the fee of a card reader with a sale at a show, and none for cash", () => {
  setUsualFees({ [READER]: { percent: "2.5", fixed_cents: 0 } });
  const card = { id: 7, count: 1, serial: "TEST-1", description: "TEST card", listed: false, cost_cents: 100 };
  const cards = [{ ...card, weight: 1, group_count: 1, paid: "", consignment: null, lowest_price_cents: 0 }];
  const draft: Draft = { ...emptyDraft(), cards, total: "40", payment: READER };
  expect(toSend(draft, NO_TAX).fee_cents).toBe(100);
  expect(toSend({ ...draft, fee: "1.10" }, NO_TAX).fee_cents).toBe(110);
  expect(checkSale({ ...draft, fee: "x" }, NO_TAX).problem).toMatch(/not a dollar amount/);
  expect(toSend({ ...draft, payment: "show_cash" }, NO_TAX).fee_cents).toBeNull();
});
