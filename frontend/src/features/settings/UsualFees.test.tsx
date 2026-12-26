import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setPaymentAccounts } from "../../lib/moneyAccounts";
import { setUsualFees } from "../../lib/usualFees";
import * as businessApi from "./businessApi";
import { UsualFees } from "./UsualFees";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setPaymentAccounts([]);
  setUsualFees(undefined);
});

it("saves the fee of a card reader beside the ones that were there", async () => {
  setPaymentAccounts([{ payment: "account:12", name: "TEST reader", is_credit_card: false, active: true }]);
  setUsualFees({ paypal: { percent: "2.29", fixed_cents: 9 } });
  const save = vi.spyOn(businessApi, "saveUsualFees").mockResolvedValue({} as businessApi.Business);
  render(<UsualFees say={vi.fn()} reload={vi.fn()} />);
  expect(screen.queryByLabelText(/Zelle/)).toBeNull();

  fireEvent.change(screen.getByLabelText("Percentage TEST reader keeps"), { target: { value: "2.6" } });
  fireEvent.change(screen.getByLabelText("Fixed fee of TEST reader in dollars"), { target: { value: "0.10" } });
  fireEvent.click(screen.getByRole("button", { name: "Save the fees" }));

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      paypal: { percent: "2.29", fixed_cents: 9 },
      venmo: { percent: "0", fixed_cents: 0 },
      "account:12": { percent: "2.6", fixed_cents: 10 },
    }),
  );
});
